import * as THREE from 'three';
import type { GameMap } from '../sim/map';
import { sampleHeight } from '../sim/map';
import type { Simulation } from '../sim/simulation';
import { CAPTURE_RADIUS } from '../sim/systems/territory';

export const OWNER_COLORS = ['#8a1f2d', '#6a3d8f', '#bdb5a2'];

/** Sancak noktaları: direk + sahibinin renginde bayrak + yerde ele geçirme halkası. */
export class PointRenderer {
  readonly group = new THREE.Group();
  private flags: THREE.Mesh[] = [];
  private rings: THREE.Mesh[] = [];
  private progressRings: THREE.Mesh[] = [];
  private time = 0;

  constructor(
    private sim: Simulation,
    map: GameMap,
  ) {
    const poleMat = new THREE.MeshStandardMaterial({ color: '#5a4630', roughness: 0.8 });
    for (const p of map.points) {
      const base = p.baseOf !== undefined;
      const tall = base ? 9 : p.kind === 'zafer' ? 7 : 5;
      const y = sampleHeight(map, p.x, p.z);
      const g = new THREE.Group();
      g.position.set(p.x, y, p.z);

      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, tall, 6), poleMat);
      pole.position.y = tall / 2;
      pole.castShadow = true;
      g.add(pole);
      if (p.kind === 'zafer') {
        const finial = new THREE.Mesh(new THREE.SphereGeometry(0.25, 8, 6), new THREE.MeshStandardMaterial({ color: '#d8b34a', metalness: 0.6, roughness: 0.3 }));
        finial.position.y = tall + 0.2;
        g.add(finial);
      }
      const flagGeo = new THREE.PlaneGeometry(2.2, 1.3, 8, 1);
      flagGeo.translate(1.1, 0, 0);
      const flag = new THREE.Mesh(flagGeo, new THREE.MeshStandardMaterial({ color: OWNER_COLORS[2], side: THREE.DoubleSide, roughness: 0.9 }));
      flag.position.y = tall - 0.75;
      flag.castShadow = true;
      g.add(flag);
      this.flags.push(flag);

      // Halkaları bir kez araziye oturt. Köprüde suyun üstünde kesintisiz kalsın.
      const ringGeometry = (inner: number, outer: number) => {
        const geo = new THREE.RingGeometry(inner, outer, 96, 1, Math.PI / 2).rotateX(-Math.PI / 2);
        const pos = geo.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          const h = sampleHeight(map, p.x + pos.getX(i), p.z + pos.getZ(i));
          pos.setY(i, (p.kind === 'zafer' && !map.front ? Math.max(h, y) : h) - y);
        }
        return geo;
      };
      const ringMat = new THREE.MeshBasicMaterial({ color: OWNER_COLORS[2], transparent: true, opacity: 0.35, depthWrite: false });
      const ring = new THREE.Mesh(ringGeometry(CAPTURE_RADIUS - 0.25, CAPTURE_RADIUS), ringMat);
      ring.position.y = 0.15;
      ring.renderOrder = 1;
      g.add(ring);
      this.rings.push(ring);

      const prog = new THREE.Mesh(
        ringGeometry(CAPTURE_RADIUS - 0.7, CAPTURE_RADIUS - 0.3),
        new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.7, depthWrite: false }),
      );
      prog.visible = false;
      prog.position.y = 0.17;
      prog.renderOrder = 1;
      g.add(prog);
      this.progressRings.push(prog);

      this.group.add(g);
    }
  }

  update(dt: number) {
    this.time += dt;
    const terr = this.sim.territory;
    for (let i = 0; i < this.flags.length; i++) {
      const st = terr.state[i];
      const color = OWNER_COLORS[st.owner === -1 ? 2 : st.owner];
      (this.flags[i].material as THREE.MeshStandardMaterial).color.set(color);
      (this.rings[i].material as THREE.MeshBasicMaterial).color.set(color);
      (this.rings[i].material as THREE.MeshBasicMaterial).opacity = st.connected || st.owner === -1 ? 0.4 : 0.15;
      // Bayrak dalgalanması
      const pos = this.flags[i].geometry.attributes.position as THREE.BufferAttribute;
      for (let v = 0; v < pos.count; v++) {
        const x = pos.getX(v);
        pos.setZ(v, Math.sin(x * 2.2 - this.time * 4 + i) * 0.12 * x);
      }
      pos.needsUpdate = true;

      // Ele geçirme ilerlemesi: |progress| oranında yay
      const prog = this.progressRings[i];
      const frac = Math.abs(st.progress) / 100;
      const show = terr.points[i].baseOf === undefined && frac > 0.001 && frac < 0.999;
      prog.visible = show;
      if (show) {
        const total = prog.geometry.index!.count;
        const count = 6 * Math.ceil(total * frac / 6);
        prog.geometry.setDrawRange(total - count, count);
        (prog.material as THREE.MeshBasicMaterial).color.set(OWNER_COLORS[st.progress > 0 ? 0 : 1]);
      }
    }
  }
}
