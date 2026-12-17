import { distantHouse, distantWeapon } from './distance';
import { watchtower } from './camp';
import { gateArch, GATE_SPRING, oakLeaf, parapet } from './architecture';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { isSiegeUnit } from '../sim/content/units';
import { villageHouse } from './countryside';
import { garrisonHouse } from './backdrop';
import { isLowWall, isHouse, sampleHeight, type GameMap } from '../sim/map';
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
  private parts: { wall: WallSegment; body: THREE.Group; rubble: THREE.Group; mat: THREE.MeshStandardMaterial | null; trim: THREE.MeshStandardMaterial; hp: number; height: number }[] = [];
  /** Kapı kanatları (menteşe grupları) ve hedef açı. */
  private leaves: THREE.Group[] = [];
  private ladderMeshes = new Map<number, THREE.Group>();
  private ladderMat = new THREE.MeshStandardMaterial({ color: '#7a5532', roughness: 0.9 });
  /** Sur Ustalığı araştırıldı mı (demir kuşaklar eklendi). */
  private houses: {mesh: THREE.Mesh; normal: THREE.BufferGeometry; far: THREE.BufferGeometry}[] = [];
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
      const mat = f.timber || isLowWall(f) || isHouse(f) ? null : applyMasonry(new THREE.MeshStandardMaterial({ color: STONE.clone(), roughness: 0.95 }));
      const body = new THREE.Group();
      body.position.set(cx, base, cz);
      const trim = isHouse(f) || isLowWall(f)
        ? new THREE.Mesh(f.structure !== 'house' ? villageHouse(map, f, wall.id + 1453) : garrisonHouse(f, wall.id + 1453), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9 }))
        : f.timber ? watchtower() : parapet(f);
      if (isHouse(f)) this.houses.push({mesh:trim, normal:trim.geometry, far:distantHouse(f)});
      if (!mat) {
        trim.castShadow = trim.receiveShadow = true;
        trim.userData.wallId = wall.id;
        this.pickables.push(trim);
      } else if (f.gate) {
        this.buildGate(wall, body, mat, w, d);
      } else {
        const main = new THREE.Mesh(new THREE.BoxGeometry(w, f.height + 1, d), mat);
        main.position.y = (f.height + 1) / 2 - 1;
        main.castShadow = main.receiveShadow = true;
        main.userData.wallId = wall.id;
        body.add(main);
        this.pickables.push(main);
      }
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
      const chunks = rubble.children.map(child => {
        child.updateMatrix();
        return (child as THREE.Mesh).geometry.applyMatrix4(child.matrix);
      });
      rubble.clear();
      const debris = new THREE.Mesh(mergeGeometries(chunks)!, rubbleMat);
      debris.castShadow = debris.receiveShadow = true;
      rubble.add(debris);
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
      if (isLowWall(f) || isHouse(f) || f.owner !== 1 && f.owner !== undefined) continue;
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

  update(height = 0) {
    for (const h of this.houses) h.mesh.geometry = height > 76 ? h.far : h.normal;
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
      p.mat?.color.copy(STONE).lerp(STONE_DAMAGED, dmg);
      // Hasarlı sur hafifçe çöker
      p.body.scale.y = p.wall.feature.gate ? 1 : 1 - dmg * 0.3;
    }
    this.updateGate();
    this.updateLadders();
  }

  /** Kapı: kemer (üst kısım) ve içe doğru açılan iki ahşap kanat. */
  private buildGate(wall: WallSegment, body: THREE.Group, mat: THREE.MeshStandardMaterial, w: number, d: number) {
    const f = wall.feature;
    const lintel = new THREE.Mesh(gateArch(w, f.height, d), mat);
    lintel.castShadow = lintel.receiveShadow = true;
    lintel.userData.wallId = wall.id;
    body.add(lintel);
    this.pickables.push(lintel);
    const dir = f.insideDir ?? 1;
    for (const side of [-1, 1]) {
      // Menteşe kapının dış kenarında, dış yüzde
      const hinge = new THREE.Group();
      hinge.position.set((side * w) / 2, 0, (-dir * d) / 2 + dir * 0.3);
      const leaf = oakLeaf(w / 2, side);
      leaf.position.set((-side * w) / 4, GATE_SPRING / 2, 0);
      leaf.castShadow = true;
      leaf.userData.wallId = wall.id;
      hinge.add(leaf);
      hinge.rotation.y = f.open ? side * dir * Math.PI / 2 : 0;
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
      const target = g.feature.open ? side * dir * (Math.PI / 2) : 0;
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
/**
 * Grubun doğrudan çocuğu olan sabit parçaları malzemeye göre tek ağa birleştirir (çizim çağrısı azalır).
 * Alt gruplar (oynayan kol, sandık, sapan) olduğu gibi kalır.
 */
function mergeByMaterial(group: THREE.Object3D, into: THREE.Object3D) {
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  for (const o of [...group.children]) {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material)) continue;
    m.updateMatrix();
    const g = m.geometry.clone().applyMatrix4(m.matrix);
    const geo = g.index ? g.toNonIndexed() : g;
    geo.deleteAttribute('uv');
    (byMat.get(m.material) ?? byMat.set(m.material, []).get(m.material)!).push(geo);
    group.remove(m);
  }
  for (const [mat, geos] of byMat) {
    const merged = mergeGeometries(geos);
    if (merged) into.add(new THREE.Mesh(merged, mat));
  }
}

/** Mancınık kolu: kurulu (uzun uç arkada, aşağıda) ve atış sonu (uzun uç önde, yukarıda) açıları (rad). */
const MANGANON_REST = -0.5;
const MANGANON_FIRE = 1.95;

/** Mürettebat noktaları duvarı geçmese bile takımın 3B modeli taşabilir.
 * Yalnızca çizim konumunu sınırla. Geçitlerde modeli yol doğrultusunda tut.
 */
function placeModel(root: THREE.Group, kind: string, walls: WallSegment[], map: GameMap,
  x: number, z: number, fx: number, fz: number, yaw: number) {
  const large = kind === 'manganon';
  const half = large ? 1.56 : 0.8;
  const front = large ? 2.55 : 2.25;
  const back = large ? 4.7 : 2.05;
  const len = Math.hypot(fx, fz) || 1;
  let gx = x + fx / len * 1.2;
  let gz = z + fz / len * 1.2;
  let passage = false;
  for (const { feature: f } of walls) {
    if (f.timber || !(f.destroyed || (f.gate && f.open))) continue;
    const dist = Math.abs(z - (f.minZ + f.maxZ) / 2);
    if (dist > 11 || x < f.minX - 0.5 || x > f.maxX + 0.5) continue;
    const blend = 1 - THREE.MathUtils.smoothstep(dist, 8, 11);
    const center = (f.minX + f.maxX) / 2;
    const room = Math.max(0, (f.maxX - f.minX) / 2 - half - 0.4);
    const lane = THREE.MathUtils.clamp(x, center - room, center + room);
    gx += (lane - gx) * blend;
    gz += (z - gz) * blend;
    // Geçiş sürerken yönü kilitle, dar kemerde yana dönme.
    const axis = root.userData.passageYaw ?? Math.round(yaw / Math.PI) * Math.PI;
    if (dist <= 8) root.userData.passageYaw = axis;
    yaw += Math.atan2(Math.sin(axis - yaw), Math.cos(axis - yaw)) * blend;
    passage = true;
    break;
  }
  if (!passage) delete root.userData.passageYaw;

  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  const xPad = half * Math.abs(cos) + 0.3;
  const zPad = half * Math.abs(sin) + 0.45;
  const left = gx - xPad + Math.min(-back * sin, front * sin);
  const right = gx + xPad + Math.max(-back * sin, front * sin);
  const near = zPad + Math.max(back * cos, -front * cos);
  const far = zPad + Math.max(-back * cos, front * cos);
  for (const { feature: f } of walls) {
    if (f.timber || f.destroyed || (f.gate && f.open) || right <= f.minX || left >= f.maxX) continue;
    if (z >= (f.minZ + f.maxZ) / 2) gz = Math.max(gz, f.maxZ + near);
    else gz = Math.min(gz, f.minZ - far);
  }
  root.position.set(gx, sampleHeight(map, gx, gz), gz);
  root.rotation.y = yaw;
  return passage;
}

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
  private static makeSakaloz(root: THREE.Group, wood: THREE.MeshStandardMaterial) {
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

  static makeGun(kind: string) {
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
    return this.makeManganon(root, wood);
  }

  /**
   * Mancınık: karşı ağırlıklı Bizans mancınığı (ön yön +z).
   * Kızak çatkı, iki yanda A-dikmeler ve payandalar, üstte demir mil; mil üstünde sivrilen kol,
   * kısa ucunda menteşeli taş sandığı, uzun ucunda ipli sapan. Arkada çarklı vinç, yanda taş yığını,
   * dikme başında mor Bizans flaması. Kol, sandık ve sapan userData ile güncellemede oynatılır.
   */
  private static makeManganon(root: THREE.Group, wood: THREE.MeshStandardMaterial) {
    const dark = new THREE.MeshStandardMaterial({ color: '#4a3119', roughness: 0.95 });
    const iron = new THREE.MeshStandardMaterial({ color: '#3b3a38', metalness: 0.55, roughness: 0.55 });
    const rope = new THREE.MeshStandardMaterial({ color: '#b39a6a', roughness: 1 });
    const stone = new THREE.MeshStandardMaterial({ color: '#8d877c', roughness: 0.95, flatShading: true });
    const leather = new THREE.MeshStandardMaterial({ color: '#6b4426', roughness: 0.9 });
    const purple = new THREE.MeshStandardMaterial({ color: '#6a3d8f', roughness: 0.8, side: THREE.DoubleSide });
    const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = root) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      b.position.set(x, y, z);
      parent.add(b);
      return b;
    };
    /** İki nokta arasına kare kesitli kiriş. */
    const beam = (a: THREE.Vector3, b: THREE.Vector3, t: number, m: THREE.Material, parent: THREE.Object3D = root) => {
      const d = new THREE.Vector3().subVectors(b, a);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(t, d.length(), t), m);
      mesh.position.copy(a).addScaledVector(d, 0.5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
      parent.add(mesh);
      return mesh;
    };
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const PIVOT_Y = 2.9;
    const HALF = 0.62;

    // Kızak çatkı: iki uzun kiriş, uçlarda ve ortada traversler, kirişlerin ucu yukarı kalkık
    for (const sx of [-HALF, HALF]) {
      box(0.22, 0.22, 4.2, wood, sx, 0.13, 0);
      beam(V(sx, 0.13, 2.05), V(sx, 0.32, 2.35), 0.2, wood);
    }
    for (const z of [-1.9, -0.2, 1.9]) box(HALF * 2 + 0.3, 0.18, 0.22, dark, 0, 0.3, z);
    // Dikmeler: her yanda öne ve arkaya açılan A, mil yatağında birleşir; dış payandalar
    for (const sx of [-HALF, HALF]) {
      const top = V(sx, PIVOT_Y, 0);
      beam(V(sx, 0.25, -1.25), top, 0.2, wood);
      beam(V(sx, 0.25, 1.25), top, 0.2, wood);
      beam(V(sx * 1.9, 0.15, 0), V(sx, 1.9, 0), 0.14, dark);
      beam(V(sx, 1.15, -0.85), V(sx, 1.15, 0.85), 0.14, dark); // ara kuşak
      box(0.3, 0.3, 0.36, dark, sx, PIVOT_Y, 0); // mil yatağı
      for (const y of [PIVOT_Y - 0.12, PIVOT_Y + 0.12]) box(0.33, 0.04, 0.39, iron, sx, y, 0); // demir kuşak
    }
    // Üst bağ kirişi ve ayakların yere bastığı kazıklar
    beam(V(-HALF, PIVOT_Y + 0.25, -0.35), V(HALF, PIVOT_Y + 0.25, -0.35), 0.14, dark);
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, HALF * 2 + 0.5, 10), iron);
    axle.rotation.z = Math.PI / 2;
    axle.position.y = PIVOT_Y;
    root.add(axle);

    // Vinç: arka traversin üstünde iki çatal, mil, iki yanda dört kollu çark; kola giden halat
    for (const sx of [-0.4, 0.4]) beam(V(sx, 0.3, -1.95), V(sx, 0.95, -1.95), 0.12, dark);
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.95, 10), wood);
    drum.rotation.z = Math.PI / 2;
    drum.position.set(0, 0.9, -1.95);
    root.add(drum);
    const ropeWrap = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.4, 10), rope);
    ropeWrap.rotation.z = Math.PI / 2;
    ropeWrap.position.copy(drum.position);
    root.add(ropeWrap);
    for (const sx of [-0.55, 0.55]) {
      const wheel = new THREE.Group();
      wheel.position.set(sx, 0.9, -1.95);
      for (let i = 0; i < 4; i++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.0, 0.05), wood);
        spoke.rotation.x = (i * Math.PI) / 4;
        wheel.add(spoke);
      }
      root.add(wheel);
    }

    // Kol: mil etrafında döner; uzun uç -z (sapan), kısa uç +z (sandık). Uca doğru incelir.
    const arm = new THREE.Group();
    arm.position.y = PIVOT_Y;
    const LONG = 4.4;
    const SHORT = 1.15;
    const armGeo = new THREE.CylinderGeometry(0.07, 0.15, LONG + SHORT, 8, 1);
    armGeo.rotateX(Math.PI / 2);
    armGeo.translate(0, 0, (SHORT - LONG) / 2);
    const armMesh = new THREE.Mesh(armGeo, wood);
    armMesh.scale.set(1, 1.35, 1); // yassı kesit
    arm.add(armMesh);
    // Demir bilezikler ve ip sargıları
    for (const z of [0.95, 0.25, -0.25, -1.4]) {
      const r = 0.16 - (Math.max(0, -z) / LONG) * 0.08;
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.07, 10), z > 0 ? iron : rope);
      ring.rotation.x = Math.PI / 2;
      ring.position.z = z;
      ring.scale.set(1, 1, 1.35);
      arm.add(ring);
    }
    // Kısa uçta çatal ve menteşe pimi
    box(0.36, 0.1, 0.2, iron, 0, 0, SHORT);
    // Menteşeli taş sandığı: pimden sarkar, dünyaya göre hep dik durur
    const bucket = new THREE.Group();
    bucket.position.z = SHORT;
    for (const sx of [-0.2, 0.2]) beam(V(sx, 0, 0), V(sx * 1.6, -0.6, 0), 0.06, iron, bucket);
    const crate = new THREE.Group();
    crate.position.y = -0.95;
    box(0.8, 0.06, 0.7, dark, 0, -0.32, 0, crate);
    for (const [w, d, x, z] of [[0.8, 0.06, 0, 0.32], [0.8, 0.06, 0, -0.32], [0.06, 0.7, 0.37, 0], [0.06, 0.7, -0.37, 0]] as const) {
      box(w, 0.62, d, wood, x, 0, z, crate);
    }
    for (const y of [-0.22, 0.22]) {
      box(0.84, 0.05, 0.74, iron, 0, y, 0, crate).scale.set(1, 1, 1);
    }
    // Sandığın üstünden taşan taşlar
    const rock = new THREE.IcosahedronGeometry(0.17, 0);
    for (const [x, z, sc] of [[-0.18, -0.12, 1], [0.15, -0.1, 0.9], [0, 0.14, 1.1], [-0.16, 0.16, 0.8], [0.17, 0.15, 0.85]] as const) {
      const r = new THREE.Mesh(rock, stone);
      r.position.set(x, 0.32, z);
      r.scale.setScalar(sc);
      r.rotation.set(x * 9, z * 7, x * z * 20);
      crate.add(r);
    }
    bucket.add(crate);
    arm.add(bucket);
    // Sapan: uzun ucun ucundaki kancadan sarkan iki ip ve deri kese (içinde taş)
    const sling = new THREE.Group();
    sling.position.z = -LONG;
    box(0.05, 0.05, 0.22, iron, 0, 0, 0.05, arm).position.z = -LONG + 0.05; // uç kancası
    for (const sx of [-0.09, 0.09]) beam(V(0, 0, 0), V(sx, -0.62, 0), 0.025, rope, sling);
    const pouch = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 5, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), leather);
    pouch.position.y = -0.58;
    pouch.rotation.x = Math.PI;
    sling.add(pouch);
    const shot = new THREE.Mesh(rock, stone);
    shot.position.y = -0.66;
    shot.scale.setScalar(1.05);
    sling.add(shot);
    arm.add(sling);
    // Vinç halatı: kolun uzun ucuna (kurulu dururken gergin görünür)
    arm.userData.hang = [bucket, sling];
    arm.userData.shot = shot;
    root.add(arm);

    // Dikme başında mor Bizans flaması
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.2, 6), dark);
    pole.position.set(HALF, PIVOT_Y + 0.49, 0.12);
    root.add(pole);
    const flagGeo = new THREE.BufferGeometry();
    flagGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, -0.38, 0, 0, -0.19, 0.7], 3));
    flagGeo.computeVertexNormals();
    const flag = new THREE.Mesh(flagGeo, purple);
    flag.position.set(HALF, PIVOT_Y + 1.06, 0.12);
    root.add(flag);

    // Yanda yedek taş yığını
    for (const [x, z, sc] of [[1.35, -0.9, 1.3], [1.6, -0.7, 1.1], [1.45, -0.55, 1.2], [1.5, -0.75, 1], [1.62, -1.0, 0.9]] as const) {
      const r = new THREE.Mesh(rock, stone);
      r.position.set(x - 0.35, 0.18 + (sc > 1.15 ? 0 : 0.17), z);
      r.scale.setScalar(sc * 1.3);
      r.rotation.set(x * 5, z * 3, 0);
      root.add(r);
    }

    mergeByMaterial(root, root);
    mergeByMaterial(arm, arm);
    mergeByMaterial(crate, crate);
    root.traverse((o) => (o.castShadow = true));
    arm.rotation.x = MANGANON_REST;
    SiegeRenderer.hangLevel(arm);
    return { root, barrel: arm, kind: 'manganon' };
  }

  /** Sandık ve sapan kol dönerken dünyaya göre dik sarkar. */
  private static hangLevel(arm: THREE.Object3D) {
    for (const h of arm.userData.hang as THREE.Object3D[]) h.rotation.x = -arm.rotation.x;
  }

  update(alpha: number, dt: number, height = 0) {
    const sim = this.sim;
    const w = sim.world;
    const now = sim.tick + alpha;

    // Silah modelleri: mürettebatın ortasında, hedefe dönük
    for (const s of sim.squads) {
      if (!isSiegeUnit(s.type)) continue;
      let gun = this.guns.get(s.id);
      if (!gun) {
        gun = SiegeRenderer.makeGun(s.type.id);
        gun.root.rotation.y = Math.atan2(s.faceX, s.faceZ);
        this.guns.set(s.id, gun);
        this.group.add(gun.root);
      }
      if (gun.kind === 'manganon' || gun.kind === 'sakaloz') {
        if (!gun.root.userData.far) {
          const proxy = distantWeapon(gun.kind);
          gun.root.userData.far = proxy;
          gun.root.add(proxy);
        }
        for(const child of gun.root.children) child.visible = (height > 76) === (child === gun.root.userData.far);
      }
      const wreck = sim.tactics.wrecks.get(s.id);
      gun.root.visible = wreck ? !wreck.taken && sim.tactics.lit(wreck.x, wreck.z) : sim.tactics.visible(s);
      if (wreck) gun.root.position.set(wreck.x, sampleHeight(this.map, wreck.x, wreck.z), wreck.z);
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
      const target = Math.atan2(fx, fz);
      const current = gun.root.rotation.y;
      const diff = Math.atan2(Math.sin(target - current), Math.cos(target - current));
      const yaw = current + diff * Math.min(1, dt * 3);
      const passage = placeModel(gun.root, gun.kind, sim.siege.walls, this.map, x, z, s.faceX, s.faceZ, yaw);
      // Geri tepme / kol savurma
      const since = now - (sim.siege.lastFire.get(s.id) ?? -999);
      if (gun.kind !== 'manganon') {
        const k = since < 12 ? Math.sin((since / 12) * Math.PI) : 0;
        gun.barrel.position.z = 0.3 - k * 0.6;
      } else {
        // Atış: ağırlık düşer, uzun kol öne ve yukarı savrulur (0,5 sn); sonra vinçle yavaşça geri kurulur (2,5 sn)
        const swing = MANGANON_FIRE - MANGANON_REST;
        let a = MANGANON_REST;
        if (since < 10) {
          const t = since / 10;
          a = MANGANON_REST + swing * t * t;
        } else if (since < 60) {
          const t = (since - 10) / 50;
          a = MANGANON_FIRE - swing * (t * t * (3 - 2 * t));
        }
        gun.barrel.rotation.x = passage ? MANGANON_REST : a;
        SiegeRenderer.hangLevel(gun.barrel);
        // Taş, atıştan sonra sapanda yok; kol kurulunca yeniden konur
        (gun.barrel.userData.shot as THREE.Object3D).visible = !(since >= 7 && since < 55);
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
      if (sim.tactics.lit(mx, mz)) this.fx.cannon(mx, sampleHeight(this.map, mx, mz) + 0.9, mz, dx, dz);
    }
    // Düşüşler: toz bulutu (sur isabetinde daha büyük)
    for (const imp of sim.siege.impacts) {
      if (imp.id <= this.seenImpact) continue;
      this.seenImpact = imp.id;
      const y = sampleHeight(this.map, imp.x, imp.z) + (imp.wall ? 3 : 0.1);
      if (sim.tactics.lit(imp.x, imp.z)) this.fx.impact(imp.x, y, imp.z, imp.wall);
      if (this.masterShots.delete(imp.id) && sim.tactics.lit(imp.x, imp.z)) this.fx.fireball(imp.x, y, imp.z);
    }

    // Gülle / taş yayları
    let nb = 0;
    for (const sh of sim.siege.shots) {
      const t = Math.min(1, Math.max(0, (now - sh.fireTick) / (sh.arriveTick - sh.fireTick)));
      const x = sh.fromX + (sh.toX - sh.fromX) * t;
      const z = sh.fromZ + (sh.toZ - sh.fromZ) * t;
      if (!sim.tactics.lit(x, z)) continue;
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
