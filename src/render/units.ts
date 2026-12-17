import { DETAIL_LIMIT, SoldierLod, type ViewFocus } from './soldierLod';
import * as THREE from 'three';
import { UNIT_TYPES, type UnitTypeId } from '../sim/content/units';
import type { GameMap } from '../sim/map';
import { isHouse, sampleHeight } from '../sim/map';
import { surfaceY, wallTopY } from './height';
import { TICK_DT, type Simulation } from '../sim/simulation';
import type { Effects } from './particles';
import { createSoldierModel, hasUpgradeLook, type SoldierModel } from './soldiers';

/** Hızı bu değeri aşan asker koşuyor sayılır: ayağından toz kalkar. */
const RUN_DUST_SPEED = 2.4;
/** Ölen asker 20 sn yerde yatar, sonra 10 sn içinde toprağa gömülür (sahne kalabalığı). */
const CORPSE_TICKS = 20 * 20;
const SINK_TICKS = 20 * 10;

/**
 * Askerleri birim türü başına bir InstancedMesh ile çizer. Uzuvlar (yürüme, nişan, darbe) shader'da
 * döner; düşüş ve dönüş CPU'da matrise yazılır, böylece gölgeler de doğru düşer.
 * Sim durumunu yalnızca okur; iki tick arası konumları ara değerlemeyle (interpolasyon) çizer.
 */
export class UnitRenderer {
  readonly group = new THREE.Group();
  private lod: SoldierLod;
  private uniforms = new Map<string, SoldierModel>();
  private distant = new Map<UnitTypeId, SoldierModel>();
  private detailed = new Map<SoldierModel, SoldierModel>();
  private models = new Map<UnitTypeId, SoldierModel>();
  /** Zırh / kalkan teknolojisinden sonra doğan askerlerin modeli. */
  private upgradedModels = new Map<UnitTypeId, SoldierModel>();
  /** Asker doğduğunda tarafının zırh teknolojisi var mıydı (can bonusu da yalnız onlara uygulanır). */
  private upgraded: Uint8Array;
  private ring: THREE.InstancedMesh;
  private heading: Float32Array;
  private phase: Float32Array;
  /** Gerçekten kat edilen yola göre yumuşatılmış hız: yerinde itilip kakılan asker yürüme/dönme animasyonu oynatmaz. */
  private moveSpeed: Float32Array;
  private aim: Float32Array;
  private lastStrikeSeen: Int32Array;
  private fallen: Uint8Array;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3(1, 1, 1);
  private up = new THREE.Vector3(0, 1, 0);
  private local = new THREE.Matrix4();
  private fall = new THREE.Quaternion();
  private xAxis = new THREE.Vector3(1, 0, 0);
  /** Ekran projeksiyonu için son çizilen konumlar. */
  readonly drawX: Float32Array;
  readonly drawY: Float32Array;
  readonly drawZ: Float32Array;

  constructor(
    private sim: Simulation,
    private map: GameMap,
    private fx?: Effects,
  ) {
    const cap = sim.world.capacity;
    this.lod = new SoldierLod(cap);
    this.heading = new Float32Array(cap);
    this.phase = new Float32Array(cap);
    this.moveSpeed = new Float32Array(cap);
    this.aim = new Float32Array(cap);
    this.lastStrikeSeen = new Int32Array(cap).fill(-1);
    this.fallen = new Uint8Array(cap);
    this.upgraded = new Uint8Array(cap);
    this.drawX = new Float32Array(cap);
    this.drawY = new Float32Array(cap);
    this.drawZ = new Float32Array(cap);

    for (const id of Object.keys(UNIT_TYPES) as UnitTypeId[]) {
      const model = createSoldierModel(id, cap);
      this.models.set(id, model);
      this.group.add(model.mesh);
      if (hasUpgradeLook(id)) {
        const up = createSoldierModel(id, cap, true);
        this.upgradedModels.set(id, up);
        this.group.add(up.mesh);
      }
    }
    const ringGeo = new THREE.RingGeometry(0.42, 0.55, 20);
    ringGeo.rotateX(-Math.PI / 2);
    this.ring = new THREE.InstancedMesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: '#f5d76e', transparent: true, opacity: 0.9, depthWrite: false }),
      cap,
    );
    this.ring.frustumCulled = false;
    this.ring.renderOrder = 2;
    this.group.add(this.ring);
  }

  private initialized = 0;

  /** Yeni doğan (üretilen) askerlere başlangıç yönü ve adım fazı ver. */
  private initNew() {
    const w = this.sim.world;
    for (let e = this.initialized; e < w.count; e++) {
      const sq = this.sim.squads[w.squad[e]];
      this.heading[e] = Math.atan2(sq.faceX, sq.faceZ);
      this.phase[e] = (e * 2.399) % (Math.PI * 2); // askerler aynı adımla yürümesin
      this.upgraded[e] = this.sim.tech.hpMul(sq.faction, sq.type.id as UnitTypeId) > 1 ? 1 : 0;
    }
    this.initialized = w.count;
  }

  groundY(x: number, z: number): number {
    return surfaceY(this.sim, this.map, x, z);
  }

  update(alpha: number, selected: ReadonlySet<number>, dt: number, view?: ViewFocus) {
    this.initNew();
    const w = this.sim.world;
    const now = this.sim.tick + alpha;
    for (const model of this.models.values()) model.mesh.count = 0;
    for (const model of this.upgradedModels.values()) model.mesh.count = 0;
    this.lod.update(view, w);
    for (const model of this.uniforms.values()) model.mesh.count = 0;
    for (const model of this.distant.values()) model.mesh.count = 0;
    for (const model of this.detailed.values()) model.mesh.count = 0;
    let rings = 0;
    for (let e = 0; e < w.count; e++) {
      const x = w.prevX[e] + (w.posX[e] - w.prevX[e]) * alpha;
      const z = w.prevZ[e] + (w.posZ[e] - w.prevZ[e]) * alpha;
      let y = w.onWall[e] >= 0 ? wallTopY(this.sim, this.map, w.onWall[e]) : sampleHeight(this.map, x, z);
      this.drawX[e] = x;
      this.drawY[e] = y;
      this.drawZ[e] = z;
      const sq = this.sim.squads[w.squad[e]];
      if (!this.sim.tactics.visible(sq)) continue;
      if (w.onWall[e] >= 0 && isHouse(this.sim.siege.walls[w.onWall[e]].feature)) continue;
      const id = sq.type.id as UnitTypeId;
      const upgrade = this.upgraded[e] ? this.upgradedModels.get(id) : undefined;
      let model = upgrade ?? this.models.get(id)!;
      if (sq.type.uniform) {
        const far = !!view && view.height > 76;
        const near = !far && this.lod.active.has(e);
        const key = sq.type.uniform + (far ? 'far' : near ? 'near' : 'mid') + (upgrade && !far ? '+' : '');
        let special = this.uniforms.get(key);
        if (!special) {
          special = createSoldierModel(id, near ? DETAIL_LIMIT : w.capacity, !!upgrade && !far, near, far, sq.type.uniform);
          this.uniforms.set(key, special);
          this.group.add(special.mesh);
        }
        model = special;
      } else if (view && view.height > 76) {
        let far = this.distant.get(id);
        if (!far) {
          far = createSoldierModel(id, w.capacity, false, false, true);
          far.mesh.count = 0;
          this.distant.set(id, far);
          this.group.add(far.mesh);
        }
        model = far;
      } else if (this.lod.active.has(e)) {
        let near = this.detailed.get(model);
        if (!near) {
          near = createSoldierModel(id, DETAIL_LIMIT, !!upgrade, true);
          near.mesh.count = 0;
          this.detailed.set(model, near);
          this.group.add(near.mesh);
        }
        model = near;
      }

      // Yön: hareket ediyorsa hız yönü, duruyorsa takımın bakış yönü (yakın dövüşte rakibe)
      // Yön ve adım: son tikte gerçekten alınan yol (hız vektörü değil), yumuşatılmış
      const vx = (w.posX[e] - w.prevX[e]) / TICK_DT;
      const vz = (w.posZ[e] - w.prevZ[e]) / TICK_DT;
      const raw = Math.min(Math.hypot(vx, vz), Math.hypot(w.velX[e], w.velZ[e]) + 0.2);
      this.moveSpeed[e] += (raw - this.moveSpeed[e]) * Math.min(1, dt * 6);
      const speed = this.moveSpeed[e];
      let walk = 0;
      let strike = -1;
      let cycle = 1;
      if (w.alive[e]) {
        const mt = w.meleeTarget[e];
        let want = Math.atan2(sq.faceX, sq.faceZ);
        if (speed > 0.7 && Math.hypot(vx, vz) > 0.5) want = Math.atan2(vx, vz);
        else if (mt >= 0 && w.alive[mt]) want = Math.atan2(w.posX[mt] - x, w.posZ[mt] - z);
        else if (model.aims && sq.currentTarget >= 0) {
          const t = this.sim.squads[sq.currentTarget];
          const v = t.members.find((m) => w.alive[m]);
          if (v !== undefined) want = Math.atan2(w.posX[v] - x, w.posZ[v] - z);
        }
        let diff = want - this.heading[e];
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        this.heading[e] += diff * Math.min(1, dt * 8);

        // Adım: hızla orantılı faz, kollar ve bacaklar sallanır
        walk = Math.min(1, speed / 2.4);
        const previous = this.phase[e];
        this.phase[e] += speed * dt * 3.4;
        // Nişan: menzilli birim hedefe ateş ederken durur ve silahını kaldırır
        const aiming = model.aims && sq.currentTarget >= 0 && speed < 0.6 && !(mt >= 0 && w.alive[mt]) && sq.moraleState !== 'bozgun';
        this.aim[e] += ((aiming ? 1 : 0) - this.aim[e]) * Math.min(1, dt * 5);
        // Atış döngüsü: 0 = az önce attı, 1 = yeniden hazır (silahın bekleme süresinden)
        const full = 'cooldown' in sq.type ? sq.type.cooldown : 0;
        cycle = full > 0 ? Math.min(1, Math.max(0, 1 - w.cooldown[e] / full)) : 1;
        // Darbe: son vuruştan sonraki 8 tik boyunca kol savrulur
        const since = now - w.lastStrike[e];
        if (since >= 0 && since < 8) strike = since / 8;
        if (w.lastStrike[e] !== this.lastStrikeSeen[e]) {
          if (this.lastStrikeSeen[e] >= 0 && this.fx && mt >= 0) {
            this.fx.clash((x + w.posX[mt]) / 2, y + 1.1, (z + w.posZ[mt]) / 2);
          }
          this.lastStrikeSeen[e] = w.lastStrike[e];
        }
        if (this.fx && speed > RUN_DUST_SPEED && w.onWall[e] < 0 && (!view || view.height < 72)) {
          // Fazın iki uç noktasında ayak yere basar.
          const step = Math.floor(this.phase[e] / Math.PI + .5);
          if (step !== Math.floor(previous / Math.PI + .5)) {
            const side = step % 2 ? .11 : -.11;
            const angle = this.heading[e];
            this.fx.footDust(x + side * Math.cos(angle), y, z - side * Math.sin(angle), vx, vz);
          }
        }
      } else {
        this.aim[e] = 0;
      }

      this.q.setFromAxisAngle(this.up, this.heading[e]);
      if (!w.alive[e]) {
        const dead = now - w.diedAt[e];
        if (dead > CORPSE_TICKS + SINK_TICKS) continue; // gömüldü
        // Düşüş: 0,5 sn içinde yere yatar; sonra yavaşça toprağa gömülür
        const t = Math.min(1, dead / 10);
        this.fall.setFromAxisAngle(this.xAxis, -t * t * Math.PI * 0.5);
        this.q.multiply(this.fall);
        if (dead > CORPSE_TICKS) y -= ((dead - CORPSE_TICKS) / SINK_TICKS) * 0.45;
        if (!this.fallen[e] && t >= 1) {
          this.fallen[e] = 1;
          if (this.fx && dead < 40) this.fx.fallDust(x, y, z);
        }
      }
      this.p.set(x, y, z);
      this.m.compose(this.p, this.q, this.s);
      const i = model.mesh.count++;
      model.mesh.setMatrixAt(i, this.m);
      const a = model.anim.array as Float32Array;
      a[i * 4] = this.phase[e];
      a[i * 4 + 1] = walk;
      // Yaylı okçu döngüyü darbe kanalında taşır; dolduran silah döngü bitene dek nişanı indirir
      a[i * 4 + 2] = model.bow && strike < 0 ? -1 - cycle : strike;
      a[i * 4 + 3] = model.reload ? this.aim[e] * smoothstep(model.reload[0], model.reload[1], cycle) : this.aim[e];

      if (w.alive[e] && selected.has(w.squad[e])) {
        this.local.makeTranslation(x, y + 0.05, z);
        this.ring.setMatrixAt(rings++, this.local);
      }
    }
    for (const model of [...this.models.values(), ...this.upgradedModels.values(), ...this.detailed.values(), ...this.distant.values(), ...this.uniforms.values()]) {
      model.mesh.visible = model.mesh.count > 0;
      if (!model.mesh.visible) continue;
      const matrices = model.mesh.instanceMatrix;
      matrices.clearUpdateRanges();
      matrices.addUpdateRange(0, model.mesh.count * 16);
      model.anim.clearUpdateRanges();
      model.anim.addUpdateRange(0, model.mesh.count * 4);
      matrices.needsUpdate = true;
      model.anim.needsUpdate = true;
    }
    this.ring.count = rings;
    this.ring.instanceMatrix.needsUpdate = true;
  }
}

/** Hareket emri işaretçisi: hedefte beliren ve sönen halka + yön oku. */
export class OrderMarkers {
  readonly group = new THREE.Group();
  private items: { mesh: THREE.Object3D; life: number }[] = [];
  private ringGeo = new THREE.RingGeometry(0.9, 1.15, 32).rotateX(-Math.PI / 2);
  private arrowGeo = new THREE.ConeGeometry(0.45, 1.2, 3).rotateX(Math.PI / 2);

  constructor(private map: GameMap) {}

  spawn(x: number, z: number, faceX: number, faceZ: number, color = '#7cd67c') {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false });
    const g = new THREE.Group();
    g.add(new THREE.Mesh(this.ringGeo, mat));
    if (faceX || faceZ) {
      const arrow = new THREE.Mesh(this.arrowGeo, mat);
      arrow.position.set(0, 0.3, 1.9);
      g.add(arrow);
    }
    g.position.set(x, sampleHeight(this.map, x, z) + 0.08, z);
    g.rotation.y = Math.atan2(faceX, faceZ);
    this.group.add(g);
    this.items.push({ mesh: g, life: 1 });
  }

  update(dt: number) {
    for (const it of this.items) {
      it.life -= dt * 0.8;
      const mat = ((it.mesh.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial);
      mat.opacity = Math.max(0, it.life);
      it.mesh.scale.setScalar(1 + (1 - it.life) * 0.4);
    }
    const dead = this.items.filter((i) => i.life <= 0);
    for (const d of dead) this.group.remove(d.mesh);
    this.items = this.items.filter((i) => i.life > 0);
  }
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
