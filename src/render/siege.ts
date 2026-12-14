import { oakLeaf, parapet } from './architecture';
import * as THREE from 'three';
import { isSiegeUnit } from '../sim/content/units';
import { sampleHeight, type GameMap } from '../sim/map';
import { Rng } from '../sim/rng';
import type { Simulation } from '../sim/simulation';
import type { Effects } from './particles';
import type { Ladder } from '../sim/systems/rampart';
import type { WallSegment } from '../sim/systems/siege';
import { wallBase } from './height';
import { applyMasonry } from './masonry';

const STONE = new THREE.Color('#d2c6ae');
const STONE_DAMAGED = new THREE.Color('#6f675b');

/**
 * Yıkılabilir sur parçaları: hasar aldıkça kararır ve çatlar (alçalır), yıkılınca moloz yığınına döner.
 * Mesh'ler userData.wallId taşır: girdi adapter'ı sura tıklamayı buradan bulur.
 */
export class WallRenderer {
  readonly group = new THREE.Group();
  readonly pickables: THREE.Object3D[] = [];
  private parts: { wall: WallSegment; body: THREE.Group; rubble: THREE.Group; mat: THREE.MeshStandardMaterial; trim: THREE.MeshStandardMaterial; hp: number; height: number }[] = [];
  /** Kapı kanatları (menteşe grupları) ve hedef açı. */
  private leaves: THREE.Group[] = [];
  private ladderMeshes = new Map<number, THREE.Group>();
  private ladderMat = new THREE.MeshStandardMaterial({ color: '#7a5532', roughness: 0.9 });
  /** Sur Ustalığı araştırıldı mı (demir kuşaklar eklendi). */
  private reinforced = false;

  constructor(
    private sim: Simulation,
    private map: GameMap,
  ) {
    const rubbleMat = new THREE.MeshStandardMaterial({ color: '#8f8676', roughness: 1, flatShading: true });
    for (const wall of sim.siege.walls) {
      const f = wall.feature;
      const w = f.maxX - f.minX;
      const d = f.maxZ - f.minZ;
      const cx = (f.minX + f.maxX) / 2;
      const cz = (f.minZ + f.maxZ) / 2;
      const base = wallBase(map, f);
      const mat = applyMasonry(new THREE.MeshStandardMaterial({ color: STONE.clone(), roughness: 0.95 }));
      const body = new THREE.Group();
      body.position.set(cx, base, cz);
      if (f.gate) {
        this.buildGate(wall, body, mat, w, d);
      } else {
        const main = new THREE.Mesh(new THREE.BoxGeometry(w, f.height + 1, d), mat);
        main.position.y = (f.height + 1) / 2 - 1;
        main.castShadow = main.receiveShadow = true;
        main.userData.wallId = wall.id;
        body.add(main);
        this.pickables.push(main);
      }
      const trim = parapet(f);
      body.add(trim);
      this.group.add(body);

      // Moloz: tohumlu rastgele taş blokları (her makinede aynı görünür)
      const rubble = new THREE.Group();
      rubble.position.copy(body.position);
      const rng = new Rng(1000 + wall.id);
      const n = Math.round(w * 2.2);
      for (let i = 0; i < n; i++) {
        const s = rng.range(0.4, 1.2);
        const block = new THREE.Mesh(new THREE.BoxGeometry(s * 1.4, s * 0.8, s), rubbleMat);
        block.position.set(rng.range(-w / 2, w / 2), s * 0.3 + rng.range(0, 0.5), rng.range(-d, d));
        block.rotation.set(rng.range(-0.5, 0.5), rng.range(0, Math.PI), rng.range(-0.5, 0.5));
        block.castShadow = block.receiveShadow = true;
        rubble.add(block);
      }
      rubble.visible = false;
      this.group.add(rubble);
      this.parts.push({ wall, body, rubble, mat, trim: trim.material, hp: -1, height: f.height });
    }
  }

  /** Sur Ustalığı: Bizans surlarına iki sıra demir kuşak ve kenet. */
  private reinforce() {
    const iron = new THREE.MeshStandardMaterial({ color: '#3d3e42', metalness: 0.65, roughness: 0.45 });
    const rivet = new THREE.MeshStandardMaterial({ color: '#8d9096', metalness: 0.8, roughness: 0.3 });
    for (const p of this.parts) {
      const f = p.wall.feature;
      if (f.owner !== 1 && f.owner !== undefined) continue;
      const w = f.maxX - f.minX;
      const d = f.maxZ - f.minZ;
      for (const k of f.gate ? [0.85] : [0.32, 0.68]) {
        const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.28, d + 0.08), iron);
        band.position.y = f.height * k;
        band.castShadow = true;
        p.body.add(band);
        for (let x = -w / 2 + 0.6; x < w / 2 - 0.3; x += 1.6) {
          for (const z of [-d / 2 - 0.05, d / 2 + 0.05]) {
            const r = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.06), rivet);
            r.position.set(x, f.height * k, z);
            p.body.add(r);
          }
        }
      }
    }
  }

  update() {
    if (!this.reinforced && this.sim.tech.has(1, 'surUstaligi')) {
      this.reinforced = true;
      this.reinforce();
    }
    for (const p of this.parts) {
      if (p.hp === p.wall.hp) continue;
      p.hp = p.wall.hp;
      const destroyed = !!p.wall.feature.destroyed;
      p.body.visible = !destroyed;
      p.rubble.visible = destroyed;
      if (destroyed) {
        for (const c of p.body.children) {
          const i = this.pickables.indexOf(c);
          if (i >= 0) this.pickables.splice(i, 1);
        }
        continue;
      }
      const dmg = 1 - p.wall.hp / p.wall.maxHp;
      p.trim.color.setScalar(1 - dmg * .68);
      p.mat.color.copy(STONE).lerp(STONE_DAMAGED, dmg);
      // Hasarlı sur hafifçe çöker
      p.body.scale.y = 1 - dmg * 0.3;
    }
    this.updateGate();
    this.updateLadders();
  }

  /** Kapı: kemer (üst kısım) ve içe doğru açılan iki ahşap kanat. */
  private buildGate(wall: WallSegment, body: THREE.Group, mat: THREE.MeshStandardMaterial, w: number, d: number) {
    const f = wall.feature;
    // Poterne daha alçak ve dar bir kemer
    const archH = f.postern ? 3 : 3.6;
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(w, f.height - archH + 0.2, d), mat);
    lintel.position.y = (archH + f.height) / 2;
    lintel.castShadow = lintel.receiveShadow = true;
    lintel.userData.wallId = wall.id;
    body.add(lintel);
    this.pickables.push(lintel);
    const dir = f.insideDir ?? 1;
    for (const side of [-1, 1]) {
      // Menteşe kapının dış kenarında, dış yüzde
      const hinge = new THREE.Group();
      hinge.position.set((side * w) / 2, 0, (-dir * d) / 2 + dir * 0.3);
      const leaf = oakLeaf(w / 2, archH);
      leaf.position.set((-side * w) / 4, archH / 2, 0);
      leaf.castShadow = true;
      leaf.userData.wallId = wall.id;
      hinge.add(leaf);
      hinge.userData.side = side;
      hinge.userData.wall = wall;
      body.add(hinge);
      this.pickables.push(leaf);
      this.leaves.push(hinge);
    }
  }

  private updateGate() {
    for (const hinge of this.leaves) {
      const g = hinge.userData.wall as WallSegment;
      if (g.feature.destroyed) continue;
      const dir = g.feature.insideDir ?? 1;
      const side = hinge.userData.side as number;
      // Açık: kanatlar şehre doğru 90° döner
      const target = g.feature.open ? side * dir * (Math.PI / 2) * 0.95 : 0;
      hinge.rotation.y += (target - hinge.rotation.y) * 0.12;
    }
  }

  private makeLadder(l: Ladder): THREE.Group {
    const f = this.sim.siege.walls[l.wallId].feature;
    const baseY = sampleHeight(this.map, l.x, l.z);
    const topY = wallBase(this.map, f) + f.height + 0.4;
    const faceZ = (f.insideDir ?? 1) > 0 ? f.minZ : f.maxZ;
    const length = Math.hypot(topY - baseY, faceZ - l.z);
    const g = new THREE.Group();
    for (const sx of [-0.35, 0.35]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, length, 0.1), this.ladderMat);
      rail.position.set(sx, length / 2, 0);
      rail.castShadow = true;
      g.add(rail);
    }
    for (let y = 0.4; y < length; y += 0.45) {
      const rung = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.06, 0.06), this.ladderMat);
      rung.position.set(0, y, 0);
      g.add(rung);
    }
    g.position.set(l.x, baseY, l.z);
    // Sura doğru yasla
    g.rotation.x = Math.atan2(faceZ - l.z, topY - baseY);
    return g;
  }

  private updateLadders() {
    const live = new Set<number>();
    for (const l of this.sim.rampart.ladders) {
      live.add(l.id);
      if (!this.ladderMeshes.has(l.id)) {
        const m = this.makeLadder(l);
        this.ladderMeshes.set(l.id, m);
        this.group.add(m);
      }
    }
    for (const [id, m] of this.ladderMeshes) {
      if (live.has(id)) continue;
      this.group.remove(m);
      this.ladderMeshes.delete(id);
    }
  }
}

/** Top ve mancınık modelleri, gülle / taş yayları, düşüş tozları ve namlu dumanı. */
export class SiegeRenderer {
  readonly group = new THREE.Group();
  private guns = new Map<number, { root: THREE.Group; barrel: THREE.Object3D; kind: string; upgraded?: boolean }>();
  /** Atış kimliği → güllesi Kuşatma Ustası'ndan mı (isabette ateş topu). */
  private masterShots = new Set<number>();
  private balls: THREE.InstancedMesh;
  private seenShot = 0;
  private seenImpact = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();

  constructor(
    private sim: Simulation,
    private map: GameMap,
    private fx: Effects,
  ) {
    this.balls = new THREE.InstancedMesh(new THREE.SphereGeometry(0.28, 10, 8), new THREE.MeshStandardMaterial({ color: '#2c2a28', roughness: 0.6 }), 64);
    for (const mesh of [this.balls]) {
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.group.add(mesh);
    }
  }

  /** Kuşatma Ustası: namluya altın takviye halkaları ve ağız bileziği. */
  private gildBarrel(barrel: THREE.Object3D) {
    const gold = new THREE.MeshStandardMaterial({ color: '#f2c84e', metalness: 0.3, roughness: 0.35, emissive: '#4a3300' });
    for (const [z, r] of [[-1.5, 0.45], [-0.5, 0.42], [0.5, 0.39], [1.55, 0.37]] as const) {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.16, 16), gold);
      ring.rotation.x = Math.PI / 2;
      ring.position.z = z;
      ring.castShadow = true;
      barrel.add(ring);
    }
  }

  /**
   * Şakaloz: uzun ince, eskitilmiş tunç namlu; iki büyük parmaklı tekerlekli hafif kundak ve yere değen kuyruk.
   * Namlu ağzında ve kuyrukta kabarık bilezikler, kulplar (yunus) ve yan muylular.
   */
  private makeSakaloz(root: THREE.Group, wood: THREE.MeshStandardMaterial) {
    const bronze = new THREE.MeshStandardMaterial({ color: '#7d6a3c', metalness: 0.55, roughness: 0.55 });
    const patina = new THREE.MeshStandardMaterial({ color: '#56664a', metalness: 0.3, roughness: 0.7 });
    const iron = new THREE.MeshStandardMaterial({ color: '#3a3836', metalness: 0.5, roughness: 0.6 });
    // Kundak: iki yan tahta, arkada yere inen kuyruk
    for (const sx of [-0.22, 0.22]) {
      const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.32, 2.4), wood);
      cheek.position.set(sx, 0.55, -0.45);
      cheek.rotation.x = 0.2;
      root.add(cheek);
    }
    const trail = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.5), wood);
    trail.position.set(0, 0.12, -1.55);
    root.add(trail);
    // Dingil ve tekerlekler (jant + parmaklar + demir şerit)
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.15, 8), iron);
    axle.rotation.z = Math.PI / 2;
    axle.position.set(0, 0.55, 0.35);
    root.add(axle);
    for (const sx of [-0.5, 0.5]) {
      const wheel = new THREE.Group();
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.05, 6, 20), wood);
      rim.rotation.y = Math.PI / 2;
      wheel.add(rim);
      const tire = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.02, 4, 20), iron);
      tire.rotation.y = Math.PI / 2;
      wheel.add(tire);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.16, 10), wood);
      hub.rotation.z = Math.PI / 2;
      wheel.add(hub);
      for (let i = 0; i < 8; i++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.92, 0.04), wood);
        spoke.rotation.x = (i * Math.PI) / 8;
        wheel.add(spoke);
      }
      wheel.position.set(sx, 0.55, 0.35);
      root.add(wheel);
    }
    // Namlu: uzun ince tüp, ağızda kabarma, kuyrukta topuz, ortada yunus kulpları
    const barrel = new THREE.Group();
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.2, 2.6, 14), bronze);
    tube.rotation.x = Math.PI / 2;
    barrel.add(tube);
    const bands: [number, number, THREE.Material][] = [[1.25, 0.18, bronze], [0.6, 0.17, patina], [-0.2, 0.2, patina], [-1.2, 0.23, bronze]];
    for (const [z, r, mat] of bands) {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.1, 14), mat);
      band.rotation.x = Math.PI / 2;
      band.position.z = z;
      barrel.add(band);
    }
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), bronze);
    knob.position.z = -1.42;
    barrel.add(knob);
    for (const sx of [-0.1, 0.1]) {
      const dolphin = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.025, 6, 10, Math.PI), bronze);
      dolphin.position.set(sx, 0.17, 0.05);
      dolphin.rotation.y = Math.PI / 2;
      barrel.add(dolphin);
    }
    const trunnion = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.52, 8), bronze);
    trunnion.rotation.z = Math.PI / 2;
    barrel.add(trunnion);
    barrel.position.set(0, 0.78, 0.35);
    barrel.rotation.x = -0.06;
    root.add(barrel);
    root.traverse((o) => (o.castShadow = true));
    return { root, barrel, kind: 'sakaloz' };
  }

  private makeGun(kind: string) {
    const root = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: '#5a3d22', roughness: 0.9 });
    if (kind === 'sakaloz') return this.makeSakaloz(root, wood);
    if (kind === 'sahi' || kind === 'hafifTop') {
      // Hafif top: tekerlekli kundakta kısa, açık renk tunç namlu
      const light = kind === 'hafifTop';
      const k = light ? 0.55 : 1;
      const bronze = new THREE.MeshStandardMaterial({ color: light ? '#a8834a' : '#8a6a32', metalness: 0.6, roughness: 0.4 });
      const bed = new THREE.Mesh(new THREE.BoxGeometry(1.2 * k, 0.4 * k, 3.2 * k), wood);
      bed.position.y = light ? 0.45 : 0.3;
      root.add(bed);
      if (light) {
        for (const sx of [-0.45, 0.45]) {
          const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.12, 14), wood);
          wheel.rotation.z = Math.PI / 2;
          wheel.position.set(sx, 0.42, 0.2);
          root.add(wheel);
        }
      }
      const barrel = new THREE.Group();
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.32 * k, 0.42 * k, 3.6 * k, 14), bronze);
      tube.rotation.x = Math.PI / 2;
      barrel.add(tube);
      barrel.position.set(0, light ? 0.8 : 0.85, 0.3);
      barrel.rotation.x = -0.08;
      root.add(barrel);
      root.traverse((o) => (o.castShadow = true));
      return { root, barrel, kind };
    }
    // Mancınık: çerçeve + kol
    for (const sx of [-0.7, 0.7]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2.6, 0.2), wood);
      post.position.set(sx, 1.3, 0);
      root.add(post);
    }
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.25, 2.6), wood);
    base.position.y = 0.15;
    root.add(base);
    const arm = new THREE.Group();
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 4.2), wood);
    beam.position.z = -1.2;
    arm.add(beam);
    const weight = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.7, 0.7), new THREE.MeshStandardMaterial({ color: '#6d665c' }));
    weight.position.z = 0.9;
    arm.add(weight);
    arm.position.y = 2.5;
    arm.rotation.x = 0.5;
    root.add(arm);
    root.traverse((o) => (o.castShadow = true));
    return { root, barrel: arm, kind };
  }

  update(alpha: number, dt: number) {
    const sim = this.sim;
    const w = sim.world;
    const now = sim.tick + alpha;

    // Silah modelleri: mürettebatın ortasında, hedefe dönük
    for (const s of sim.squads) {
      if (!isSiegeUnit(s.type)) continue;
      let gun = this.guns.get(s.id);
      if (!gun) {
        gun = this.makeGun(s.type.id);
        this.guns.set(s.id, gun);
        this.group.add(gun.root);
      }
      let x = 0;
      let z = 0;
      let n = 0;
      for (const e of s.members) {
        if (!w.alive[e]) continue;
        x += w.prevX[e] + (w.posX[e] - w.prevX[e]) * alpha;
        z += w.prevZ[e] + (w.posZ[e] - w.prevZ[e]) * alpha;
        n++;
      }
      if (!n) {
        // Mürettebatsız silah sahada kalır (terk edilmiş), devrilmiş görünür
        gun.root.rotation.z = 0.35;
        continue;
      }
      x /= n;
      z /= n;
      if (gun.kind === 'sahi' && !gun.upgraded && sim.tech.has(s.faction, 'kusatmaUstasi')) {
        gun.upgraded = true;
        this.gildBarrel(gun.barrel);
      }
      let fx = s.faceX;
      let fz = s.faceZ;
      if (s.siegeWall >= 0 && sim.siege.isStanding(s.siegeWall)) {
        const [px, pz] = sim.siege.wallPoint(sim.siege.walls[s.siegeWall], x, z);
        fx = px - x;
        fz = pz - z;
      } else if (s.currentTarget >= 0 && !s.moving) {
        const t = sim.squads[s.currentTarget];
        const m = t.members.find((e) => w.alive[e]);
        if (m !== undefined) {
          fx = w.posX[m] - x;
          fz = w.posZ[m] - z;
        }
      }
      // Silah takımın önünde durur
      const len = Math.hypot(s.faceX, s.faceZ) || 1;
      const gx = x + (s.faceX / len) * 1.2;
      const gz = z + (s.faceZ / len) * 1.2;
      gun.root.position.set(gx, sampleHeight(this.map, gx, gz), gz);
      const target = Math.atan2(fx, fz);
      let diff = target - gun.root.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      gun.root.rotation.y += diff * Math.min(1, dt * 3);
      // Geri tepme / kol savurma
      const since = now - (sim.siege.lastFire.get(s.id) ?? -999);
      if (gun.kind !== 'manganon') {
        const k = since < 12 ? Math.sin((since / 12) * Math.PI) : 0;
        gun.barrel.position.z = 0.3 - k * 0.6;
      } else {
        gun.barrel.rotation.x = since < 10 ? 0.5 - (since / 10) * 2.2 : since < 60 ? -1.7 + ((since - 10) / 50) * 2.2 : 0.5;
      }
    }

    // Yeni atışlar: namlu dumanı
    for (const sh of sim.siege.shots) {
      if (sh.id <= this.seenShot) continue;
      this.seenShot = sh.id;
      if (sh.kind !== 'gulle') continue;
      if (sim.tech.has(sh.faction, 'kusatmaUstasi')) this.masterShots.add(sh.id);
      const len = Math.hypot(sh.toX - sh.fromX, sh.toZ - sh.fromZ) || 1;
      const dx = (sh.toX - sh.fromX) / len;
      const dz = (sh.toZ - sh.fromZ) / len;
      // Namlu ağzı: top gövdesi ekibin 1,2 m önünde, namlu ~2 m uzun
      const mx = sh.fromX + dx * 3;
      const mz = sh.fromZ + dz * 3;
      this.fx.cannon(mx, sampleHeight(this.map, mx, mz) + 0.9, mz, dx, dz);
    }
    // Düşüşler: toz bulutu (sur isabetinde daha büyük)
    for (const imp of sim.siege.impacts) {
      if (imp.id <= this.seenImpact) continue;
      this.seenImpact = imp.id;
      const y = sampleHeight(this.map, imp.x, imp.z) + (imp.wall ? 3 : 0.1);
      this.fx.impact(imp.x, y, imp.z, imp.wall);
      if (this.masterShots.delete(imp.id)) this.fx.fireball(imp.x, y, imp.z);
    }

    // Gülle / taş yayları
    let nb = 0;
    for (const sh of sim.siege.shots) {
      const t = Math.min(1, Math.max(0, (now - sh.fireTick) / (sh.arriveTick - sh.fireTick)));
      const x = sh.fromX + (sh.toX - sh.fromX) * t;
      const z = sh.fromZ + (sh.toZ - sh.fromZ) * t;
      const dist = Math.hypot(sh.toX - sh.fromX, sh.toZ - sh.fromZ);
      const y0 = sampleHeight(this.map, sh.fromX, sh.fromZ) + 1;
      const y1 = sampleHeight(this.map, sh.toX, sh.toZ) + (sh.wallHit ? 2.5 : 0.2);
      const peak = dist * (sh.indirect ? 0.35 : 0.06);
      const y = y0 + (y1 - y0) * t + peak * 4 * t * (1 - t);
      const size = sh.kind === 'tas' ? 1.6 : 1;
      this.m.compose(this.v.set(x, y, z), this.q.identity(), this.s.set(size, size, size));
      this.balls.setMatrixAt(nb++, this.m);
      if (nb >= 64) break;
    }
    this.balls.count = nb;
    this.balls.instanceMatrix.needsUpdate = true;

  }
}
