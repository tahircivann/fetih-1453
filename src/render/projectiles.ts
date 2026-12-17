import * as THREE from 'three';
import type { GameMap } from '../sim/map';
import { sampleHeight } from '../sim/map';
import { surfaceY } from './height';
import type { Simulation } from '../sim/simulation';
import type { Effects } from './particles';
import type { UnitTypeId } from '../sim/content/units';

const MAX_PROJECTILES = 512;

/**
 * Uçuştaki okları / cıvataları parabolik yay üzerinde, kurşunları kısa iz olarak çizer.
 * Tüfek atışlarında alev ve barut dumanı, ıskalayan mermide toz bırakır. Sim'in mermi listesini yalnızca okur.
 */
export class ProjectileRenderer {
  readonly group = new THREE.Group();
  private arrows: THREE.InstancedMesh;
  /** Rum Ateşi: alevli oklar. */
  private fireArrows: THREE.InstancedMesh;
  /** Keskin Oklar: gümüş uçlu, parlak oklar. */
  private sharpArrows: THREE.InstancedMesh;
  private tracers: THREE.InstancedMesh;
  /** Keskin Oklar: tüfekçinin daha uzun, sıcak renkli izi. */
  private hotTracers: THREE.InstancedMesh;
  private seen = 0;
  private landed = new Set<number>();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private dir = new THREE.Vector3();
  private fwd = new THREE.Vector3(0, 0, 1);

  constructor(
    private sim: Simulation,
    private map: GameMap,
    private fx: Effects,
  ) {
    const arrowGeo = new THREE.BoxGeometry(0.04, 0.04, 0.9);
    this.arrows = new THREE.InstancedMesh(arrowGeo, new THREE.MeshBasicMaterial({ color: '#3b2a1a' }), MAX_PROJECTILES);
    const tracerGeo = new THREE.BoxGeometry(0.05, 0.05, 1);
    this.tracers = new THREE.InstancedMesh(
      tracerGeo,
      new THREE.MeshBasicMaterial({ color: '#ffe7a0', transparent: true, opacity: 0.8 }),
      MAX_PROJECTILES,
    );
    this.fireArrows = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 0.07, 0.95), new THREE.MeshBasicMaterial({ color: '#ff9a3c' }), MAX_PROJECTILES);
    this.sharpArrows = new THREE.InstancedMesh(arrowGeo, new THREE.MeshBasicMaterial({ color: '#e6ecf2' }), MAX_PROJECTILES);
    this.hotTracers = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.08, 0.08, 1),
      new THREE.MeshBasicMaterial({ color: '#ffb04a', transparent: true, opacity: 0.95 }),
      MAX_PROJECTILES,
    );
    for (const mesh of [this.arrows, this.fireArrows, this.sharpArrows, this.tracers, this.hotTracers]) {
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.group.add(mesh);
    }
  }

  update(alpha: number, _dt: number) {
    const now = this.sim.tick + alpha;
    let arrows = 0;
    let fire = 0;
    let sharp = 0;
    let tracers = 0;
    let hot = 0;
    const tech = this.sim.tech;
    for (const pr of this.sim.combat.projectiles) {
      const shooter = pr.shooterSquad >= 0 ? this.sim.squads[pr.shooterSquad] : null;
      // Hasar teknolojisi o tarafın bu türdeki bütün atıcılarına anında işler: görünüş de öyle
      const boosted = !!shooter && tech.damageMul(shooter.faction, shooter.type.id as UnitTypeId) > 1;
      const flaming = boosted && shooter!.faction === 1;
      // Yeni tüfek atışı → namlu dumanı
      if (pr.id > this.seen && pr.kind === 'kursun' && this.sim.tactics.lit(pr.fromX, pr.fromZ)) {
        const len = Math.hypot(pr.toX - pr.fromX, pr.toZ - pr.fromZ) || 1;
        const dx = (pr.toX - pr.fromX) / len;
        const dz = (pr.toZ - pr.fromZ) / len;
        const mx = pr.fromX + dx * 0.95;
        const mz = pr.fromZ + dz * 0.95;
        this.fx.musket(mx, surfaceY(this.sim, this.map, pr.fromX, pr.fromZ) + 1.42, mz, dx, dz);
      }
      const t = THREE.MathUtils.clamp((now - pr.fireTick) / Math.max(1, pr.arriveTick - pr.fireTick), 0, 1);
      // Iskalayan mermi yere düştüğünde küçük toz
      if (t >= 1 && !pr.hit && !this.landed.has(pr.id)) {
        this.landed.add(pr.id);
        if (this.sim.tactics.lit(pr.toX, pr.toZ)) this.fx.hitDust(pr.toX, surfaceY(this.sim, this.map, pr.toX, pr.toZ), pr.toZ);
      }
      const x = pr.fromX + (pr.toX - pr.fromX) * t;
      const z = pr.fromZ + (pr.toZ - pr.fromZ) * t;
      if (!this.sim.tactics.lit(x, z)) continue;
      const dist = Math.hypot(pr.toX - pr.fromX, pr.toZ - pr.fromZ);
      const h0 = surfaceY(this.sim, this.map, pr.fromX, pr.fromZ) + 1.3;
      const h1 = surfaceY(this.sim, this.map, pr.toX, pr.toZ) + (pr.hit ? 1 : 0);
      if (pr.kind === 'kursun') {
        if (tracers >= MAX_PROJECTILES || hot >= MAX_PROJECTILES) continue;
        const y = h0 + (h1 - h0) * t;
        this.dir.set(pr.toX - pr.fromX, h1 - h0, pr.toZ - pr.fromZ).normalize();
        this.q.setFromUnitVectors(this.fwd, this.dir);
        this.p.set(x, y, z);
        this.s.set(1, 1, boosted ? 4 : 2.5);
        this.m.compose(this.p, this.q, this.s);
        if (boosted) this.hotTracers.setMatrixAt(hot++, this.m);
        else this.tracers.setMatrixAt(tracers++, this.m);
      } else {
        if (arrows >= MAX_PROJECTILES || fire >= MAX_PROJECTILES || sharp >= MAX_PROJECTILES) continue;
        // Parabolik yay: tepe yüksekliği mesafeyle artar
        const arc = pr.kind === 'ok' ? dist * 0.18 : dist * 0.05;
        const y = h0 + (h1 - h0) * t + arc * 4 * t * (1 - t);
        const dy = h1 - h0 + arc * 4 * (1 - 2 * t);
        this.dir.set(pr.toX - pr.fromX, dy, pr.toZ - pr.fromZ).normalize();
        this.q.setFromUnitVectors(this.fwd, this.dir);
        this.p.set(x, y, z);
        this.s.set(1, 1, pr.kind === 'civata' ? 0.6 : 1);
        this.m.compose(this.p, this.q, this.s);
        if (flaming) {
          this.fireArrows.setMatrixAt(fire++, this.m);
          // Alev: okun arkasında kısa ömürlü kıvılcım ve kor
          if (t < 1 && Math.random() < 0.6) this.fx.ember(x - this.dir.x * 0.4, y - this.dir.y * 0.4, z - this.dir.z * 0.4);
        } else if (boosted) this.sharpArrows.setMatrixAt(sharp++, this.m);
        else this.arrows.setMatrixAt(arrows++, this.m);
      }
    }
    const projs = this.sim.combat.projectiles;
    if (projs.length) this.seen = Math.max(this.seen, projs[projs.length - 1].id);
    this.arrows.count = arrows;
    this.fireArrows.count = fire;
    this.sharpArrows.count = sharp;
    this.tracers.count = tracers;
    this.hotTracers.count = hot;
    for (const mesh of [this.arrows, this.fireArrows, this.sharpArrows, this.tracers, this.hotTracers]) mesh.instanceMatrix.needsUpdate = true;
    if (this.landed.size > 2048) {
      const live = new Set(projs.map((p) => p.id));
      for (const id of this.landed) if (!live.has(id)) this.landed.delete(id);
    }
  }
}

/** Fare çevresindeki örtüyü gösterir: yeşil = ağır, sarı = hafif. */
export class CoverOverlay {
  readonly mesh: THREE.InstancedMesh;
  private m = new THREE.Matrix4();
  private c = new THREE.Color();
  private readonly radius = 7;

  constructor(private map: GameMap) {
    const geo = new THREE.PlaneGeometry(0.7, 0.7).rotateX(-Math.PI / 2);
    const cap = (this.radius * 2 + 1) ** 2;
    this.mesh = new THREE.InstancedMesh(
      geo,
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, depthWrite: false }),
      cap,
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.count = 0;
  }

  show(x: number, z: number, visible: boolean) {
    if (!visible) {
      this.mesh.count = 0;
      return;
    }
    const gx = Math.floor(x);
    const gz = Math.floor(z);
    let n = 0;
    for (let oz = -this.radius; oz <= this.radius; oz++) {
      for (let ox = -this.radius; ox <= this.radius; ox++) {
        if (ox * ox + oz * oz > this.radius * this.radius) continue;
        const cx = gx + ox;
        const cz = gz + oz;
        if (cx < 0 || cz < 0 || cx >= this.map.width || cz >= this.map.depth) continue;
        const cover = this.map.cover[cz * this.map.width + cx];
        if (!cover) continue;
        const px = cx + 0.5;
        const pz = cz + 0.5;
        this.m.makeTranslation(px, sampleHeight(this.map, px, pz) + 0.12, pz);
        this.mesh.setMatrixAt(n, this.m);
        this.mesh.setColorAt(n, this.c.set(cover === 2 ? '#3fbf5a' : '#e5c545'));
        n++;
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
