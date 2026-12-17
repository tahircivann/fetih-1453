import { isMeleeUnit, isSiegeUnit } from '../content/units';
import type { World } from '../ecs/world';
import type { DomainEvent } from '../events';
import { Cover, recomputeCover, type GameMap, type WallObstacle } from '../map';
import { nearestWalkable } from '../nav/flowfield';
import type { Squad } from '../squad';
import type { SiegeSystem, WallSegment } from './siege';

/** Surun dış yüzüne dayanmış merdiven. */
import { isLowWall, isHouse } from '../map';

export interface Ladder {
  id: number;
  wallId: number;
  squadId: number;
  faction: number;
  /** Dipteki (dış taraf) ve üstteki uç. */
  x: number;
  z: number;
  topX: number;
  topZ: number;
}

/** Simülasyonun takım hareket emirleri (sur sistemi takımı yürütmek için kullanır). */
export interface SquadOrders {
  orderMove(squad: Squad, x: number, z: number, faceX: number, faceZ: number): void;
  centroid(squad: Squad): [number, number];
  kill(squad: Squad, e: number): void;
}

/** Merdiven dayama süresi (tick). */
export const LADDER_PLANT_TICKS = 100;
/** Merdivenden bir askerin çıkma aralığı; tepe tutuluyorsa daha yavaş. */
const CLIMB_TICKS = 15;
const CLIMB_TICKS_CONTESTED = 40;
/** Merdiven başını tutan düşman bu yakınlıktaysa çıkış yavaşlar. */
const LADDER_TOP_GUARD = 2.2;
/** Sur içinden merdivenle (basamak) çıkış süresi. */
const STAIRS_TICKS = 40;
const ARRIVE_DIST = 3.5;
const FOOT_OFFSET = 2;
/** Sur yıkılınca düşen askere hasar ve takıma moral kaybı. */
const FALL_DAMAGE = 30;
const FALL_MORALE = 20;
/** Sur üstünde menzil çarpanı. */
const WALL_RANGE_MUL = 1.05;
const TOWER_RANGE_MUL = 1.1;
/** Kapıyı elle zorlayan yakın dövüş piyadesinin hasar oranı (darbe hasarına göre). */
const BATTER_MUL = 0.4;
const BATTER_REACH = 2.4;
const BATTER_APPLY_TICKS = 20;
/** Yürüyüş yolunun kenar payları: dışta mazgal sırası, içte korkuluk payı (m). */
const WALKWAY_OUTER = 0.5;
const WALKWAY_INNER = 0.2;

/**
 * Sur savunması: şehir kapısı, sur üstü mevziler ve merdivenle tırmanma.
 * Sur üstündeki asker yerdekilerle göğüs göğüse dövüşemez, dış taraftan gelen ateşe karşı ağır örtüdedir,
 * daha uzağa atar ve kendi surunun üstünden görür. Parça yıkılırsa üstündekiler düşer.
 */
export class RampartSystem {
  readonly ladders: Ladder[] = [];
  /** Ana kapının kuşatma sistemindeki parça kimliği (−1 = kapı yok). */
  readonly gateId: number;
  /** Tüm kapılar: ana kapı ve poterneler (birlikte açılıp kapanır, hepsi zorlanabilir). */
  readonly gateIds: number[];
  private nextLadder = 1;
  private batterAcc = new Map<number, number>();

  constructor(
    private map: GameMap,
    private siege: SiegeSystem,
    private onMapChanged: () => void,
  ) {
    this.gateId = siege.walls.find((w) => w.feature.gate && !w.feature.postern)?.id ?? -1;
    this.gateIds = siege.walls.filter((w) => w.feature.gate).map((w) => w.id);
  }

  /** Parça bir kapı mı (ana kapı ya da poterne)? */
  isGate(wallId: number): boolean {
    return this.gateIds.includes(wallId);
  }

  /** Tarafın ayakta duran kapıları (ana kapı önce). */
  standingGates(faction: number): WallSegment[] {
    return this.gateIds.map((id) => this.siege.walls[id]).filter((g) => !g.feature.destroyed && g.feature.owner === faction);
  }

  // --- Kapı ---

  gate(): WallSegment | null {
    return this.gateId >= 0 ? this.siege.walls[this.gateId] : null;
  }

  /** Kapı geçilebilir mi (açık ya da kırık). */
  isGateOpen(): boolean {
    const g = this.gate();
    return !g || !!g.feature.destroyed || !!g.feature.open;
  }

  /**
   * Kapıları (ana kapı ve poterneler) birlikte aç / kapat. Ağzında asker olan kapı açık kalır,
   * diğerleri yine kapanır. Hiçbiri değişmezse ya da biri dolu kaldıysa nedeni döner.
   */
  setGate(world: World, faction: number, open: boolean, tick: number, events: DomainEvent[], wallId?: number): string | null {
    const ids = wallId === undefined ? this.gateIds : this.gateIds.filter((id) => id === wallId);
    if (!ids.length) return 'kapı yok';
    const gates = ids.map((id) => this.siege.walls[id]).filter((g) => !g.feature.destroyed);
    if (!gates.length) return 'kapı kırık';
    const own = gates.filter((g) => g.feature.owner === faction);
    if (!own.length) return 'kapı bizim değil';
    let changed = false;
    let busy = false;
    const { width } = this.map;
    for (const g of own) {
      const f = g.feature;
      if (!!f.open === open) continue;
      if (!open && this.mouthBusy(world, f)) {
        busy = true;
        continue;
      }
      f.open = open;
      for (let z = f.minZ; z < f.maxZ; z++) {
        for (let x = f.minX; x < f.maxX; x++) {
          this.map.blocked[z * width + x] = open ? 0 : 1;
          this.map.losBlocked[z * width + x] = open ? 0 : 1;
        }
      }
      changed = true;
    }
    if (changed) {
      recomputeCover(this.map);
      this.onMapChanged();
      events.push({ kind: 'KapiDurumu', tick, faction, open });
    }
    return busy ? 'kapı ağzı dolu' : null;
  }

  /** Kapı ağzında (yerde) asker var mı: varken kapanmaz. */
  private mouthBusy(world: World, f: WallSegment['feature']): boolean {
    for (let e = 0; e < world.count; e++) {
      if (!world.alive[e] || world.onWall[e] >= 0) continue;
      const x = world.posX[e];
      const z = world.posZ[e];
      if (x >= f.minX - 0.6 && x <= f.maxX + 0.6 && z >= f.minZ - 0.6 && z <= f.maxZ + 0.6) return true;
    }
    return false;
  }

  // --- Sur geometrisi ---

  /** Mevzi tutulabilen parça mı (ayakta, kapı değil). */
  canPost(wallId: number): boolean {
    const w = this.siege.walls[wallId];
    return !!w && !isLowWall(w.feature) && !w.feature.destroyed && !w.feature.timber && !w.feature.gate;
  }

  /** Noktanın üstünde durduğu mevzi parçası (−1 = yok). Sur üstü yürüyüşü için. */
  topAt(x: number, z: number): number {
    for (const w of this.siege.walls) {
      const f = w.feature;
      if (isLowWall(f) || f.destroyed || f.timber || f.gate) continue;
      if (x >= f.minX + 0.2 && x <= f.maxX - 0.2 && z >= f.minZ + 0.2 && z <= f.maxZ - 0.2) return w.id;
    }
    return -1;
  }

  /**
   * Sur üstü yürüyüş yolu: ayakta parçalar ve kapının üstü (mevzi tutulamaz ama geçilir).
   * Parça eklemlerinde kopukluk yok; dış kenardaki mazgal sırası yola dahil değil.
   */
  walkwayAt(x: number, z: number): number {
    for (const w of this.siege.walls) {
      const f = w.feature;
      if (f.destroyed || f.timber || (!isHouse(f) && f.height < 4)) continue;
      const out = f.insideDir ?? 1;
      const zMin = f.minZ + (out > 0 ? WALKWAY_OUTER : WALKWAY_INNER);
      const zMax = f.maxZ - (out > 0 ? WALKWAY_INNER : WALKWAY_OUTER);
      if (x >= f.minX - 0.05 && x <= f.maxX + 0.05 && z >= zMin && z <= zMax) return w.id;
    }
    return -1;
  }

  /** İki parça arasında sur üstünden kesintisiz yol var mı (yıkık parça ya da boşluk yok). */
  connectedOnTop(a: number, b: number): boolean {
    const wa = this.siege.walls[a];
    if (wa && isHouse(wa.feature)) return false;
    const wb = this.siege.walls[b];
    if (!wa || !wb || isHouse(wb.feature) || wa.feature.destroyed || wb.feature.destroyed) return false;
    const z = (wa.feature.minZ + wa.feature.maxZ) / 2;
    const x0 = (wa.feature.minX + wa.feature.maxX) / 2;
    const x1 = (wb.feature.minX + wb.feature.maxX) / 2;
    if (Math.abs((wb.feature.minZ + wb.feature.maxZ) / 2 - z) > 1.5) return false;
    const steps = Math.ceil(Math.abs(x1 - x0) / 0.5);
    for (let i = 0; i <= steps; i++) {
      if (this.walkwayAt(x0 + ((x1 - x0) * i) / Math.max(1, steps), z) < 0) return false;
    }
    return true;
  }

  /** Surda tutan takımı sur üstünden yürüterek başka parçaya geçir. Reddedilirse nedeni döner. */
  repost(world: World, squads: Squad[], squad: Squad, wallId: number): string | null {
    if (!this.canPost(wallId)) return this.siege.walls[wallId]?.feature.gate ? 'kapının üstüne çıkılmaz' : 'sur yıkık';
    if (this.occupant(squads, wallId, squad.faction, squad.id)) return 'mevzi dolu';
    const wall = this.siege.walls[wallId];
    squad.post = wallId;
    squad.postPhase = 'held';
    squad.attackTarget = -1;
    const [cx, cz] = this.centroidOnTop(world, squad);
    this.hold(world, squad, wall, this.isInside(wall, cx, cz) || squad.postMode === 'stairs');
    return null;
  }

  private centroidOnTop(world: World, s: Squad): [number, number] {
    let x = 0;
    let z = 0;
    let n = 0;
    for (const e of s.members) {
      if (!world.alive[e]) continue;
      x += world.posX[e];
      z += world.posZ[e];
      n++;
    }
    return n ? [x / n, z / n] : [0, 0];
  }

  /** Sur içinden çıkılan basamağın üstü: iç kenarda, takımın dibe vardığı yerin hizasında. */
  stairTop(wall: WallSegment, x: number): [number, number] {
    const f = wall.feature;
    const tx = Math.max(f.minX + 0.6, Math.min(f.maxX - 0.6, x));
    const tz = (f.insideDir ?? 1) > 0 ? f.maxZ - WALKWAY_INNER - 0.1 : f.minZ + WALKWAY_INNER + 0.1;
    return [tx, tz];
  }

  /** Nokta surun iç tarafında mı. */
  isInside(wall: WallSegment, _x: number, z: number): boolean {
    const f = wall.feature;
    return (z - (f.minZ + f.maxZ) / 2) * (f.insideDir ?? 1) >= 0;
  }

  /** Surun dibindeki nokta (iç ya da dış taraf). */
  footPoint(wall: WallSegment, inside: boolean, x?: number): [number, number] {
    const f = wall.feature;
    const dir = (f.insideDir ?? 1) * (inside ? 1 : -1);
    const fx = x === undefined ? (f.minX + f.maxX) / 2 : Math.max(f.minX + 0.8, Math.min(f.maxX - 0.8, x));
    const fz = dir > 0 ? f.maxZ + FOOT_OFFSET : f.minZ - FOOT_OFFSET;
    return [fx, fz];
  }

  /** Sur üstündeki hedefin, verilen yerden gelen ateşe karşı örtüsü: dışarıdan mazgallar korur. */
  wallCover(wallId: number, fromX: number, fromZ: number, shooterOnWall: boolean): Cover {
    if (isHouse(this.siege.walls[wallId].feature)) return Cover.Agir;
    if (shooterOnWall) return Cover.Hafif;
    const w = this.siege.walls[wallId];
    if (!w) return Cover.Yok;
    return this.isInside(w, fromX, fromZ) ? Cover.Yok : Cover.Agir;
  }

  /** Sur üstünde, n asker için yerleşim noktaları. */
  topSlots(wall: WallObstacle, n: number): [number, number][] {
    const out: [number, number][] = [];
    const w = wall.maxX - wall.minX;
    const d = wall.maxZ - wall.minZ;
    if (wall.tower) {
      const per = Math.max(1, Math.ceil(Math.sqrt(n)));
      for (let i = 0; i < n; i++) {
        const c = i % per;
        const r = Math.floor(i / per);
        out.push([wall.minX + ((c + 0.5) * w) / per, wall.minZ + ((r + 0.5) * d) / per]);
      }
      return out;
    }
    const alongX = w >= d;
    const len = alongX ? w : d;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const side = n > 4 ? (i % 2 ? 0.4 : -0.4) : 0;
      if (alongX) out.push([wall.minX + t * len, (wall.minZ + wall.maxZ) / 2 + side]);
      else out.push([(wall.minX + wall.maxX) / 2 + side, wall.minZ + t * len]);
    }
    return out;
  }

  /** Bu parçada mevzi tutan (ya da tutmaya giden) aynı taraftan başka takım. */
  occupant(squads: Squad[], wallId: number, faction: number, except: number): Squad | null {
    return squads.find((s) => s.id !== except && !s.destroyed && s.faction === faction && s.post === wallId) ?? null;
  }

  // --- Emirler ---

  /** Sura çık emri. Reddedilirse nedeni döner. */
  mount(squads: Squad[], squad: Squad, wallId: number, orders: SquadOrders): string | null {
    if (isSiegeUnit(squad.type)) return 'kuşatma silahı sura çıkamaz';
    if (!this.canPost(wallId)) return this.siege.walls[wallId]?.feature.gate ? 'kapının üstüne çıkılmaz' : 'sur yıkık';
    const wall = this.siege.walls[wallId];
    const [cx, cz] = orders.centroid(squad);
    const building = isHouse(wall.feature);
    if (building && this.occupant(squads, wallId, 1 - squad.faction, squad.id)) return 'bina düşmanın elinde';
    const inside = building || this.isInside(wall, cx, cz);
    if (inside) {
      if (this.occupant(squads, wallId, squad.faction, squad.id)) return 'mevzi dolu';
    } else {
      if (!isMeleeUnit(squad.type)) return 'merdivenle yalnızca yakın dövüş piyadesi çıkar';
      if (wall.feature.tower) return 'kuleye merdiven dayanmaz';
    }
    squad.post = wallId;
    squad.postMode = inside ? 'stairs' : 'ladder';
    squad.postPhase = 'approach';
    squad.postTimer = 0;
    squad.attackTarget = -1;
    const [fx, fz] = this.footPoint(wall, inside, inside ? cx : undefined);
    const f = wall.feature;
    orders.orderMove(squad, fx, fz, (f.minX + f.maxX) / 2 - fx, (f.minZ + f.maxZ) / 2 - fz);
    return null;
  }

  /** Mevziden in: sur üstündeki askerler hedefin bulunduğu taraftaki dibe iner. */
  leave(world: World, squad: Squad, towardX: number, towardZ: number) {
    for (const e of squad.members) {
      if (!world.alive[e] || world.onWall[e] < 0) continue;
      this.dropDown(world, e, this.siege.walls[world.onWall[e]], towardX, towardZ);
    }
    this.removeLadder(squad.id);
    squad.post = -1;
    squad.postMode = 'none';
    squad.postPhase = 'approach';
    squad.postTimer = 0;
    squad.rangeMul = 1;
  }

  private dropDown(world: World, e: number, wall: WallSegment, towardX: number, towardZ: number) {
    const [fx, fz] = this.footPoint(wall, this.isInside(wall, towardX, towardZ), world.posX[e]);
    const [x, z] = nearestWalkable(this.map, fx, fz);
    world.posX[e] = world.prevX[e] = x;
    world.posZ[e] = world.prevZ[e] = z;
    world.velX[e] = world.velZ[e] = 0;
    world.onWall[e] = -1;
    world.meleeTarget[e] = -1;
  }

  private putOnTop(world: World, e: number, wallId: number, x: number, z: number) {
    world.posX[e] = world.prevX[e] = x;
    world.posZ[e] = world.prevZ[e] = z;
    world.velX[e] = world.velZ[e] = 0;
    world.onWall[e] = wallId;
    world.meleeTarget[e] = -1;
  }

  private removeLadder(squadId: number) {
    const i = this.ladders.findIndex((l) => l.squadId === squadId);
    if (i >= 0) this.ladders.splice(i, 1);
  }

  // --- Güncelleme ---

  update(world: World, squads: Squad[], tick: number, events: DomainEvent[], orders: SquadOrders) {
    this.handleFalls(world, squads, tick, events, orders);
    for (const s of squads) {
      if (s.destroyed) {
        if (s.post >= 0) this.leave(world, s, s.homeX, s.homeZ);
        continue;
      }
      if (s.post < 0) continue;
      if (s.moraleState === 'bozgun') {
        this.leave(world, s, s.homeX, s.homeZ);
        continue;
      }
      const wall = this.siege.walls[s.post];
      if (s.postMode === 'stairs') this.updateStairs(world, s, wall, tick, events, orders);
      else this.updateLadder(world, squads, s, wall, tick, events, orders);
    }
    this.batter(world, squads, tick, events);
  }

  /** Yıkılan parçanın üstündekiler düşer. */
  private handleFalls(world: World, squads: Squad[], tick: number, events: DomainEvent[], orders: SquadOrders) {
    const fell = new Map<number, number>();
    for (let e = 0; e < world.count; e++) {
      if (!world.alive[e] || world.onWall[e] < 0) continue;
      const wall = this.siege.walls[world.onWall[e]];
      if (!wall.feature.destroyed) continue;
      const s = squads[world.squad[e]];
      const [x, z] = nearestWalkable(this.map, world.posX[e], world.posZ[e]);
      world.posX[e] = world.prevX[e] = x;
      world.posZ[e] = world.prevZ[e] = z;
      world.onWall[e] = -1;
      world.meleeTarget[e] = -1;
      fell.set(s.id, (fell.get(s.id) ?? 0) + 1);
      // Surdan düşme: suru yıkan karşı tarafa yazılır
      const owner = 1 - s.faction;
      world.stats.damage(owner, 'sur', s.faction, s.type.id, FALL_DAMAGE, world.hp[e]);
      world.hp[e] -= FALL_DAMAGE;
      if (world.hp[e] <= 0) {
        world.stats.kill(owner, 'sur');
        orders.kill(s, e);
      }
    }
    for (const [id, count] of fell) {
      const s = squads[id];
      s.morale = Math.max(0, s.morale - FALL_MORALE);
      s.lastSuppressedTick = tick;
      events.push({ kind: 'SurdanDustu', tick, squadId: id, count });
    }
    for (const s of squads) {
      if (s.post >= 0 && this.siege.walls[s.post].feature.destroyed) {
        const [cx, cz] = orders.centroid(s);
        this.leave(world, s, cx, cz);
      }
    }
  }

  private alive(world: World, s: Squad): number[] {
    return s.members.filter((e) => world.alive[e]);
  }

  /** Takımın sur üstü yerleşimini ve yerdeki üyelerinin toplanma noktasını (dip) ayarla. */
  private hold(world: World, s: Squad, wall: WallSegment, inside: boolean) {
    const f = wall.feature;
    const members = this.alive(world, s);
    const slots = this.topSlots(f, Math.max(1, members.length));
    s.slotX = slots.map((p) => p[0]);
    s.slotZ = slots.map((p) => p[1]);
    members.forEach((e, i) => (world.slot[e] = i));
    const [fx, fz] = this.footPoint(wall, inside);
    s.goalX = fx;
    s.goalZ = fz;
    s.flowCellX = Math.floor(fx);
    s.flowCellZ = Math.floor(fz);
    s.moving = false;
    // Dışarıya bak
    s.faceX = 0;
    s.faceZ = -(f.insideDir ?? 1);
    s.rangeMul = f.tower ? TOWER_RANGE_MUL : WALL_RANGE_MUL;
  }

  private updateStairs(world: World, s: Squad, wall: WallSegment, tick: number, events: DomainEvent[], orders: SquadOrders) {
    const [fx, fz] = this.footPoint(wall, true);
    if (s.postPhase === 'approach') {
      const [cx, cz] = orders.centroid(s);
      if (!s.moving || Math.hypot(cx - fx, cz - fz) < ARRIVE_DIST + 2) {
        s.postPhase = 'prepare';
        s.postTimer = STAIRS_TICKS;
      }
      return;
    }
    if (s.postPhase === 'prepare') {
      if (--s.postTimer > 0) return;
      s.postPhase = 'held';
      this.hold(world, s, wall, true);
      const members = this.alive(world, s);
      // Basamağın başına çıkar; yerlerine sur üstünden yürürler
      members.forEach((e, i) => {
        if (Math.hypot(world.posX[e] - fx, world.posZ[e] - fz) >= 9) return;
        const [sx, sz] = this.stairTop(wall, world.posX[e] + (i - (members.length - 1) / 2) * 0.7);
        this.putOnTop(world, e, wall.id, sx, sz);
      });
      events.push({ kind: 'SuraCikti', tick, squadId: s.id, wallId: wall.id });
      return;
    }
    // Tutuluyor: yerleşimi tazele, dipte bekleyen (ör. yeni takviye) askerleri yukarı al
    if ((tick + s.id) % 10 === 0) this.hold(world, s, wall, true);
    for (const e of this.alive(world, s)) {
      if (world.onWall[e] >= 0) continue;
      if (Math.hypot(world.posX[e] - fx, world.posZ[e] - fz) < 2.5) {
        const [sx, sz] = this.stairTop(wall, world.posX[e]);
        this.putOnTop(world, e, wall.id, sx, sz);
      }
    }
  }

  private updateLadder(world: World, squads: Squad[], s: Squad, wall: WallSegment, tick: number, events: DomainEvent[], orders: SquadOrders) {
    const f = wall.feature;
    const [bx, bz] = this.footPoint(wall, false);
    if (s.postPhase === 'approach') {
      const [cx, cz] = orders.centroid(s);
      if (!s.moving || Math.hypot(cx - bx, cz - bz) < ARRIVE_DIST) {
        s.postPhase = 'prepare';
        s.postTimer = LADDER_PLANT_TICKS;
      }
      return;
    }
    if (s.postPhase === 'prepare') {
      // Parçada düşman mevzisi varsa merdiven dayamak iki kat sürer (itip düşürüyorlar)
      const defended = squads.some((o) => !o.destroyed && o.faction !== s.faction && o.post === wall.id && o.postPhase === 'held');
      if (defended && tick % 2) return;
      if (--s.postTimer > 0) return;
      s.postPhase = 'climb';
      s.postTimer = 0;
      const topZ = (f.minZ + f.maxZ) / 2;
      // Merdivenin dibi surun dış yüzünde
      const baseZ = (f.insideDir ?? 1) > 0 ? f.minZ - 0.6 : f.maxZ + 0.6;
      this.ladders.push({ id: this.nextLadder++, wallId: wall.id, squadId: s.id, faction: s.faction, x: bx, z: baseZ, topX: bx, topZ });
      events.push({ kind: 'MerdivenDayandi', tick, squadId: s.id, wallId: wall.id });
      return;
    }
    const ladder = this.ladders.find((l) => l.squadId === s.id);
    if (!ladder) {
      s.postPhase = 'prepare';
      s.postTimer = LADDER_PLANT_TICKS;
      return;
    }
    if ((tick + s.id) % 10 === 0 || s.slotX.length === 0) this.hold(world, s, wall, false);
    // Tırmanış: dipteki askerler sırayla çıkar
    const members = this.alive(world, s);
    const ground = members.filter((e) => world.onWall[e] < 0);
    if (ground.length) {
      if (--s.postTimer <= 0) {
        let guarded = false;
        for (let e = 0; e < world.count && !guarded; e++) {
          if (!world.alive[e] || world.onWall[e] < 0 || world.faction[e] === s.faction) continue;
          if (Math.hypot(world.posX[e] - ladder.topX, world.posZ[e] - ladder.topZ) < LADDER_TOP_GUARD) guarded = true;
        }
        let best = -1;
        let bestD = 6;
        for (const e of ground) {
          const d = Math.hypot(world.posX[e] - ladder.x, world.posZ[e] - ladder.z);
          if (d < bestD) {
            bestD = d;
            best = e;
          }
        }
        if (best >= 0) {
          this.putOnTop(world, best, wall.id, ladder.topX, ladder.topZ);
          s.postTimer = guarded ? CLIMB_TICKS_CONTESTED : CLIMB_TICKS;
        }
      }
    } else if (s.postPhase === 'climb') {
      s.postPhase = 'held';
      events.push({ kind: 'SuraCikti', tick, squadId: s.id, wallId: wall.id });
    }
  }

  /** Kapıyı zorlayan yakın dövüş takımları: dipteki her asker kapıya hasar verir (ana kapı ya da poterne). */
  private batter(world: World, squads: Squad[], tick: number, events: DomainEvent[]) {
    for (const id of this.gateIds) this.batterGate(world, squads, this.siege.walls[id], tick, events);
  }

  private batterGate(world: World, squads: Squad[], g: WallSegment, tick: number, events: DomainEvent[]) {
    if (g.feature.destroyed) return;
    const f = g.feature;
    let acc = this.batterAcc.get(g.id) ?? 0;
    for (const s of squads) {
      if (s.destroyed || s.siegeWall !== g.id || !isMeleeUnit(s.type) || s.moraleState === 'bozgun') continue;
      const m = s.type.melee;
      for (const e of s.members) {
        if (!world.alive[e] || world.onWall[e] >= 0) continue;
        const x = world.posX[e];
        const z = world.posZ[e];
        const dx = Math.max(f.minX - x, 0, x - f.maxX);
        const dz = Math.max(f.minZ - z, 0, z - f.maxZ);
        if (Math.hypot(dx, dz) <= BATTER_REACH) acc += (m.damage / m.cooldown) * BATTER_MUL;
      }
    }
    if (tick % BATTER_APPLY_TICKS === 0 && acc > 0) {
      this.siege.damageWall(g, acc, tick, events);
      acc = 0;
    }
    this.batterAcc.set(g.id, acc);
  }
}
