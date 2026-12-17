import * as THREE from 'three';
import { isHouse, sampleHeight, type GameMap } from '../sim/map';
import type { Simulation } from '../sim/simulation';
import type { Effects } from './particles';
import { wallBase } from './height';

/** Her isabet için ayrı mesh yerine tek, sınırlı bir iz havuzu. */
export class Battlefield {
  readonly marks: THREE.Mesh;
  private seen = -1;
  private cursor = 0;
  private nextFire = 0;
  private vertices = new THREE.BufferAttribute(new Float32Array(40 * 12 * 9 * 3), 3);
  constructor(private map: GameMap) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', this.vertices);
    const colors = new Float32Array(this.vertices.count * 3);
    const palette = ['#231c17', '#573c28', '#573c28', '#573c28', '#99704b', '#573c28', '#99704b', '#99704b', '#573c28'];
    for (let i = 0; i < this.vertices.count; i++) new THREE.Color(palette[i % 9]).toArray(colors, i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setDrawRange(0, 0);
    this.marks = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    this.marks.frustumCulled = false;
  }

  private crater(x: number, z: number) {
    const start = (this.cursor++ % 40) * 108;
    let i = start;
    const point = (k: number, r: number) => {
      const a = (k * Math.PI) / 6;
      const scale = r * (1 + 0.11 * Math.sin(5 * a + x));
      const px = x + Math.sin(a) * scale,
        pz = z + Math.cos(a) * scale;
      this.vertices.setXYZ(i++, px, sampleHeight(this.map, px, pz) + (r === 0.82 ? 0.16 : 0.045), pz);
    };
    for (let j = 0; j < 12; j++) {
      point(j, 0);
      point(j, 0.82);
      point(j + 1, 0.82);
      point(j, 0.82);
      point(j, 1.14);
      point(j + 1, 0.82);
      point(j, 1.14);
      point(j + 1, 1.14);
      point(j + 1, 0.82);
    }
    this.vertices.needsUpdate = true;
    this.marks.geometry.setDrawRange(0, Math.min(this.cursor, 40) * 108);
  }

  update(sim: Simulation, fx: Effects) {
    for (const hit of sim.siege.impacts) {
      if (hit.id <= this.seen) continue;
      this.seen = hit.id;
      if (
        !hit.wall &&
        sim.tactics.lit(hit.x, hit.z) &&
        sampleHeight(this.map, hit.x, hit.z) > this.map.waterLevel + 0.1
      )
        this.crater(hit.x, hit.z);
    }
    if (sim.tick < this.nextFire) return;
    this.nextFire = sim.tick + 3;
    for (const wall of sim.siege.walls) {
      const f = wall.feature;
      if (!isHouse(f) || f.destroyed || wall.hp > wall.maxHp * 0.55) continue;
      const x = (f.minX + f.maxX) / 2,
        z = (f.minZ + f.maxZ) / 2;
      if (!sim.tactics.lit(x, z)) continue;
      const y = wallBase(this.map, f) + (f.height + 1.4) * (0.7 + (0.3 * wall.hp) / wall.maxHp);
      fx.roofFire(x + Math.sin(sim.tick * 0.37) * 1.3, y, z);
    }
  }
}
