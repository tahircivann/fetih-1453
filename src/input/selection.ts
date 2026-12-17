import * as THREE from 'three';
import type { Command } from '../sim/commands';
import { isMeleeUnit, isSiegeUnit } from '../sim/content/units';
import { Faction } from '../sim/ecs/world';
import type { Simulation } from '../sim/simulation';
import type { UnitRenderer } from '../render/units';

export interface InputCallbacks {
  /** Komutu bir sonraki tick için kuyruğa koyar. */
  issue(command: Command): void;
  onOrder(x: number, z: number, faceX: number, faceZ: number): void;
  onAttack(targetSquad: number): void;
  onAttackWall?(wallId: number): void;
  /** Toplanma noktası kondu (işaretçi için). */
  onRally?(x: number, z: number): void;
  onSelectionChanged(): void;
  canUseGroups?(): boolean;
  onGroupFocus?(ids: readonly number[]): void;
}

const DRAG_PIXELS = 6;
/** Aynı türden ikinci tık bu süre içinde gelirse çift tık sayılır (ms). */
const DOUBLE_CLICK_MS = 400;
const SQUAD_SPACING = 8;

/**
 * Girdi adapter'ı: fare / klavyeyi domain komutlarına çevirir.
 * Sol tık / sürükle = seçim, sağ tık = hareket, sağ sürükle = yönlü hareket.
 */
export class SelectionController {
  readonly selected = new Set<number>();
  private groups = new Map<number, Set<number>>();
  private lastRecall: { slot: number; t: number } | null = null;

  get controlGroups(): ReadonlyMap<number, ReadonlySet<number>> {
    return this.groups;
  }

  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private v = new THREE.Vector3();
  private leftStart: { x: number; y: number } | null = null;
  private rightStart: { x: number; z: number; sx: number; sy: number } | null = null;
  private dragging = false;
  /** Son tekli tıkla seçilen takım ve zamanı (çift tık: ekrandaki aynı türün hepsi). */
  private lastClick: { id: number; t: number } | null = null;
  /** Ana bina (merkez) seçili mi: seçiliyken sağ tık toplanma noktası koyar. */
  hqSelected = false;

  constructor(
    private dom: HTMLCanvasElement,
    private box: HTMLDivElement,
    private camera: THREE.PerspectiveCamera,
    private terrain: THREE.Mesh,
    private sim: Simulation,
    private units: UnitRenderer,
    private cb: InputCallbacks,
    private playerFaction: Faction = Faction.Osmanli,
    private wallMeshes: THREE.Object3D[] = [],
    /** Oyuncunun ana binası (tıklayınca seçilir). */
    private hqMesh: THREE.Object3D | null = null,
  ) {
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    dom.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'touch') this.onDown(e); });
    window.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') this.onMove(e); });
    window.addEventListener('pointerup', (e) => { if (e.pointerType !== 'touch') this.onUp(e); });
    window.addEventListener('keydown', (e) => this.onKey(e));
  }

  /** Ekran noktasından araziye ışın. */
  pickGround(clientX: number, clientY: number): THREE.Vector3 | null {
    const r = this.dom.getBoundingClientRect();
    this.ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hit = this.raycaster.intersectObject(this.terrain, false)[0];
    return hit ? hit.point.clone() : null;
  }

  /** Seçili kuşatma takımları. */
  private siegeSelected(): number[] {
    return [...this.selected].filter((id) => isSiegeUnit(this.sim.squads[id].type));
  }

  /** Seçili piyade (kuşatma silahı olmayan) takımları. */
  private infantrySelected(): number[] {
    return [...this.selected].filter((id) => !isSiegeUnit(this.sim.squads[id].type));
  }

  /** Sura sağ tık: kuşatma silahı döver; piyade kapıyı zorlar (yakın dövüş) ya da sura çıkar. */
  private wallOrder(wall: number): boolean {
    const target = this.sim.siege.walls[wall].feature;
    if (target.timber && target.owner === this.playerFaction) return false;
    const siege = this.siegeSelected();
    const inf = this.infantrySelected();
    const isGate = this.sim.rampart.isGate(wall);
    let issued = false;
    if (siege.length) {
      this.cb.issue({ kind: 'attackWall', squadIds: siege, wallId: wall });
      issued = true;
    }
    if (inf.length && isGate) {
      const melee = inf.filter((id) => isMeleeUnit(this.sim.squads[id].type));
      if (melee.length) {
        this.cb.issue({ kind: 'attackWall', squadIds: melee, wallId: wall });
        issued = true;
      }
    } else if (inf.length && this.sim.rampart.canPost(wall)) {
      // Takım başına bir parça: tıklanan ve yanındakiler (aynı parçaya iki dost takım çıkamaz)
      inf.forEach((id) => this.cb.issue({ kind: 'mountWall', squadIds: [id], wallId: wall }));
      issued = true;
    }
    if (issued) this.cb.onAttackWall?.(wall);
    return issued;
  }

  /** İmlecin altındaki ayakta sur parçası (yoksa -1). */
  wallAt(clientX: number, clientY: number): number {
    const r = this.dom.getBoundingClientRect();
    this.ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hit = this.raycaster.intersectObjects(this.wallMeshes, false)[0];
    if (hit && typeof hit.object.userData.wallId === 'number' && this.sim.siege.isStanding(hit.object.userData.wallId)) return hit.object.userData.wallId;
    return -1;
  }

  /** İmleç oyuncunun ayakta ana binasının üstünde mi? */
  hqAt(clientX: number, clientY: number): boolean {
    if (!this.hqMesh || !this.hqMesh.visible || this.sim.hq.hp[this.playerFaction] <= 0) return false;
    const r = this.dom.getBoundingClientRect();
    this.ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    return this.raycaster.intersectObject(this.hqMesh, true).length > 0;
  }

  clearSelection() {
    this.lastRecall = this.lastClick = null;
    this.selected.clear();
    this.hqSelected = false;
    this.cb.onSelectionChanged();
  }

  tap(clientX: number, clientY: number) {
    // Yakın çatışmada parmağın altındaki en yakın askerin tarafı belirleyicidir.
    const target = this.squadAt(clientX, clientY, this.selected.size ? 'either' : 'own');
    const command = (this.selected.size || this.hqSelected)
      && (target < 0 ? !this.hqAt(clientX, clientY) : !this.ownSquad(target));
    const event = { clientX, clientY, button: command ? 2 : 0, shiftKey: false };
    this.onDown(event);
    this.onUp(event);
  }

  private onDown(e: Pick<PointerEvent, 'button' | 'clientX' | 'clientY'>) {
    if (e.button === 0) {
      this.leftStart = { x: e.clientX, y: e.clientY };
      this.dragging = false;
    } else if (e.button === 2) {
      const p = this.pickGround(e.clientX, e.clientY);
      if (p) this.rightStart = { x: p.x, z: p.z, sx: e.clientX, sy: e.clientY };
    }
  }

  private onMove(e: PointerEvent) {
    let cursor = 'default';
    if (!this.selected.size) {
      if (this.hqSelected) cursor = 'cell'; // sağ tık: toplanma noktası
      else if (this.hqAt(e.clientX, e.clientY)) cursor = 'pointer';
    } else {
      if (this.enemyAt(e.clientX, e.clientY) >= 0) cursor = 'crosshair';
      else {
        const wall = this.wallAt(e.clientX, e.clientY);
        if (wall >= 0) {
          if (this.siegeSelected().length || this.sim.rampart.isGate(wall)) cursor = 'crosshair';
          else if (this.sim.rampart.canPost(wall)) cursor = 'n-resize'; // sura çık
        }
      }
    }
    this.dom.style.cursor = cursor;
    if (!this.leftStart) return;
    const dx = e.clientX - this.leftStart.x;
    const dy = e.clientY - this.leftStart.y;
    if (!this.dragging && Math.hypot(dx, dy) > DRAG_PIXELS) this.dragging = true;
    if (this.dragging) {
      const b = this.box;
      b.style.display = 'block';
      b.style.left = `${Math.min(e.clientX, this.leftStart.x)}px`;
      b.style.top = `${Math.min(e.clientY, this.leftStart.y)}px`;
      b.style.width = `${Math.abs(dx)}px`;
      b.style.height = `${Math.abs(dy)}px`;
    }
  }

  private onUp(e: Pick<PointerEvent, 'button' | 'clientX' | 'clientY' | 'shiftKey'>) {
    if (e.button === 0 && this.leftStart) {
      this.lastRecall = null;
      if (!e.shiftKey) this.selected.clear();
      if (this.dragging) {
        this.selectInBox(this.leftStart.x, this.leftStart.y, e.clientX, e.clientY);
        this.lastClick = null;
        this.hqSelected = false;
      } else {
        const hit = this.squadAt(e.clientX, e.clientY);
        if (hit >= 0) this.selected.add(hit);
        // Takım yoksa ana binaya tık: merkezi seç
        this.hqSelected = hit < 0 && this.selected.size === 0 && this.hqAt(e.clientX, e.clientY);
        const now = performance.now();
        const prev = this.lastClick;
        if (!e.shiftKey && hit >= 0 && prev && now - prev.t < DOUBLE_CLICK_MS && this.sim.squads[prev.id].type.id === this.sim.squads[hit].type.id) {
          this.selectSameTypeOnScreen(this.sim.squads[hit].type.id);
          this.lastClick = null;
        } else {
          this.lastClick = !e.shiftKey && hit >= 0 ? { id: hit, t: now } : null;
        }
      }
      this.box.style.display = 'none';
      this.leftStart = null;
      this.dragging = false;
      this.cb.onSelectionChanged();
    } else if (e.button === 2 && this.rightStart) {
      const start = this.rightStart;
      this.rightStart = null;
      if (this.selected.size === 0) {
        if (this.hqSelected) {
          const p = this.pickGround(e.clientX, e.clientY) ?? { x: start.x, z: start.z };
          this.cb.issue({ kind: 'rally', faction: this.playerFaction, x: p.x, z: p.z });
          this.cb.onRally?.(p.x, p.z);
        }
        return;
      }
      const end = this.pickGround(e.clientX, e.clientY);
      let faceX = 0;
      let faceZ = 0;
      const dragged = Math.hypot(e.clientX - start.sx, e.clientY - start.sy) > DRAG_PIXELS * 2;
      if (!dragged) {
        const enemy = this.enemyAt(e.clientX, e.clientY);
        // Kuşatma silahı seçiliyse sur önceliklidir; piyade için önce düşman
        const wall = this.wallAt(e.clientX, e.clientY);
        if (wall >= 0 && (this.siegeSelected().length || enemy < 0) && this.wallOrder(wall)) return;
        if (enemy >= 0) {
          this.cb.issue({ kind: 'attack', squadIds: [...this.selected], targetId: enemy });
          this.cb.onAttack(enemy);
          return;
        }
      }
      if (end && dragged && Math.hypot(end.x - start.x, end.z - start.z) > 1.5) {
        faceX = end.x - start.x;
        faceZ = end.z - start.z;
      }
      this.orderMove(start.x, start.z, faceX, faceZ);
    }
  }

  private ownSquad(id: number) {
    const s = this.sim.squads[id];
    return !!s && s.faction === this.playerFaction && !s.destroyed;
  }

  /** İmlecin altındaki düşman takımı (yoksa -1). */
  enemyAt(x: number, y: number): number {
    return this.squadAt(x, y, 'enemy');
  }

  selectCard(id: number, toggle: boolean) {
    if (!this.ownSquad(id)) return;
    this.hqSelected = false;
    if (!toggle) this.selected.clear();
    if (this.selected.has(id)) this.selected.delete(id);
    else this.selected.add(id);
    this.lastRecall = null;
    this.cb.onSelectionChanged();
  }

  /** Gruplar o anki seçimin bağımsız kopyalarıdır. Bir takım birden çok grupta olabilir. */
  useGroup(slot: number, action: 'save' | 'recall' | 'clear') {
    if (this.cb.canUseGroups?.() === false) return;
    if (!Number.isInteger(slot) || slot < 1 || slot > 9) return;
    const previous = this.lastRecall;
    this.lastRecall = null;
    if (action === 'clear') {
      if (!this.groups.delete(slot)) return;
    } else if (action === 'save') {
      const members = new Set([...this.selected].filter(id => this.ownSquad(id)));
      if (!members.size) return;
      this.groups.set(slot, members);
    } else {
      const members = this.groups.get(slot);
      if (!members) return;
      const ids = [...members].filter(id => this.ownSquad(id));
      if (!ids.length) return;
      this.hqSelected = false;
      this.lastClick = null;
      this.selected.clear();
      for (const id of ids) this.selected.add(id);
      const t = performance.now();
      if (previous?.slot === slot && t - previous.t < DOUBLE_CLICK_MS) this.cb.onGroupFocus?.(ids);
      else this.lastRecall = { slot, t };
    }
    this.cb.onSelectionChanged();
  }

  /** Kaybedilen takımları seçimden ve kayıtlı gruplardan çıkarır. */
  prune() {
    let changed = false;
    for (const id of this.selected) {
      if (!this.ownSquad(id)) {
        this.selected.delete(id);
        changed = true;
      }
    }
    for (const [slot, members] of this.groups) {
      for (const id of members) {
        if (!this.ownSquad(id)) {
          members.delete(id);
          changed = true;
        }
      }
      if (!members.size) this.groups.delete(slot);
    }
    if (changed) this.cb.onSelectionChanged();
  }

  private project(e: number): { x: number; y: number; visible: boolean } {
    this.v.set(this.units.drawX[e], this.units.drawY[e] + 0.9, this.units.drawZ[e]).project(this.camera);
    const r = this.dom.getBoundingClientRect();
    return {
      x: r.left + ((this.v.x + 1) / 2) * r.width,
      y: r.top + ((1 - this.v.y) / 2) * r.height,
      visible: this.v.z < 1,
    };
  }

  private selectInBox(x0: number, y0: number, x1: number, y1: number) {
    const minX = Math.min(x0, x1);
    const maxX = Math.max(x0, x1);
    const minY = Math.min(y0, y1);
    const maxY = Math.max(y0, y1);
    const w = this.sim.world;
    for (let e = 0; e < w.count; e++) {
      if (!w.alive[e] || !this.ownSquad(w.squad[e])) continue;
      const p = this.project(e);
      if (p.visible && p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY) this.selected.add(w.squad[e]);
    }
  }

  /** Ekranda görünen, verilen türdeki tüm kendi takımlarını seçime ekler. */
  selectSameTypeOnScreen(typeId: string) {
    const r = this.dom.getBoundingClientRect();
    const w = this.sim.world;
    for (let e = 0; e < w.count; e++) {
      if (!w.alive[e] || !this.ownSquad(w.squad[e])) continue;
      const sq = this.sim.squads[w.squad[e]];
      if (sq.type.id !== typeId || this.selected.has(sq.id)) continue;
      const p = this.project(e);
      if (p.visible && p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom) this.selected.add(sq.id);
    }
  }

  /** İmlece en yakın askerin takımını döndürür, isabet yoksa −1. */
  private squadAt(x: number, y: number, side: 'own' | 'enemy' | 'either' = 'own'): number {
    const w = this.sim.world;
    let best = -1;
    let bestD = side === 'enemy' ? 30 : 28;
    for (let e = 0; e < w.count; e++) {
      if (!w.alive[e] || !this.sim.tactics.visible(this.sim.squads[w.squad[e]])) continue;
      const sq = this.sim.squads[w.squad[e]];
      if (sq.destroyed || (side !== 'either' && (sq.faction === this.playerFaction) !== (side === 'own'))) continue;
      const p = this.project(e);
      const d = Math.hypot(p.x - x, p.y - y);
      if (p.visible && d < bestD) {
        bestD = d;
        best = sq.id;
      }
    }
    return best;
  }

  /** Birden fazla takım: hedef hattına yan yana dizilir. */
  private orderMove(x: number, z: number, faceX: number, faceZ: number) {
    const ids = [...this.selected].filter((id) => this.sim.canCommand(this.sim.squads[id])).sort((a, b) => a - b);
    if (!ids.length) return;
    let fx = faceX;
    let fz = faceZ;
    if (Math.hypot(fx, fz) < 1e-6) {
      // Seçili takımların merkezinden hedefe doğru
      let cx = 0;
      let cz = 0;
      let n = 0;
      for (const id of ids) {
        for (const m of this.sim.squads[id].members) {
          cx += this.sim.world.posX[m];
          cz += this.sim.world.posZ[m];
          n++;
        }
      }
      fx = x - cx / n;
      fz = z - cz / n;
    }
    const len = Math.hypot(fx, fz) || 1;
    fx /= len;
    fz /= len;
    const rx = -fz;
    const rz = fx;
    ids.forEach((id, i) => {
      const off = (i - (ids.length - 1) / 2) * SQUAD_SPACING;
      const tx = x + rx * off;
      const tz = z + rz * off;
      this.cb.issue({ kind: 'move', squadIds: [id], x: tx, z: tz, faceX: fx, faceZ: fz });
    });
    this.cb.onOrder(x, z, fx, fz);
  }

  private onKey(e: KeyboardEvent) {
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
    if (digit) {
      if (e.defaultPrevented || e.altKey || e.repeat || e.isComposing) return;
      const target = e.target as HTMLElement | null;
      if (target?.isContentEditable || target?.matches?.('input, textarea, select')) return;
      e.preventDefault();
      this.useGroup(Number(digit[1]), e.shiftKey || e.ctrlKey || e.metaKey ? 'save' : 'recall');
    } else if (e.code === 'KeyK') {
      // Kapıyı aç / kapat (ana kapı ve poterneler birlikte; yalnızca sahibi)
      const gate = this.sim.rampart.standingGates(this.playerFaction)[0];
      if (gate) this.cb.issue({ kind: 'gate', faction: this.playerFaction, open: !gate.feature.open });
    } else if (e.code === 'KeyR' && this.selected.size) {
      this.cb.issue({ kind: 'retreat', squadIds: [...this.selected] });
    } else if (e.code === 'KeyH' && this.selected.size) {
      this.cb.issue({ kind: 'stop', squadIds: [...this.selected] });
    } else if (e.code === 'Escape') {
      this.clearSelection();
    }
  }
}
