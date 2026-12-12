import * as THREE from 'three';
import type { GameMap } from '../sim/map';
import { sampleHeight } from '../sim/map';
import type { Simulation } from '../sim/simulation';
import { HQ_MAX_HP } from '../sim/systems/headquarters';

const FACTION_COLORS = ['#b0302a', '#6a3d8f'];
const DAMAGE_COLOR = new THREE.Color('#1a1a1a');

export class HQRenderer {
  readonly group = new THREE.Group();
  private buildings: THREE.Group[] = [];
  private mats: THREE.MeshStandardMaterial[] = [];

  constructor(private sim: Simulation, map: GameMap) {
    for (let f = 0; f < 2; f++) {
      const hq = sim.hq;
      const y = sampleHeight(map, hq.x[f], hq.z[f]);
      const g = new THREE.Group();
      g.position.set(hq.x[f], y, hq.z[f]);

      const baseColor = new THREE.Color(FACTION_COLORS[f]);
      const wallMat = new THREE.MeshStandardMaterial({ color: '#8a7b6a', roughness: 0.9 });
      const roofMat = new THREE.MeshStandardMaterial({ color: baseColor, roughness: 0.7 });
      this.mats.push(wallMat, roofMat);

      const base = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 4), wallMat);
      base.position.y = 1.5;
      base.castShadow = true;
      base.receiveShadow = true;
      g.add(base);

      const roof = new THREE.Mesh(new THREE.ConeGeometry(3.5, 2.5, 4), roofMat);
      roof.position.y = 4.25;
      roof.rotation.y = Math.PI / 4;
      roof.castShadow = true;
      g.add(roof);

      const poleGeo = new THREE.CylinderGeometry(0.06, 0.06, 2, 4);
      const poleMat = new THREE.MeshStandardMaterial({ color: '#5a4630' });
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.y = 6.25;
      g.add(pole);

      const flagGeo = new THREE.PlaneGeometry(1.6, 0.9, 6, 1);
      flagGeo.translate(0.8, 0, 0);
      const flag = new THREE.Mesh(flagGeo, new THREE.MeshStandardMaterial({ color: baseColor, side: THREE.DoubleSide, roughness: 0.9 }));
      flag.position.y = 6.8;
      flag.castShadow = true;
      g.add(flag);

      this.group.add(g);
      this.buildings.push(g);
    }
  }

  update(_dt: number) {
    const hq = this.sim.hq;
    for (let f = 0; f < 2; f++) {
      const pct = hq.hp[f] / HQ_MAX_HP;
      const wallMat = this.mats[f * 2];
      const baseTone = new THREE.Color('#8a7b6a');
      wallMat.color.copy(baseTone).lerp(DAMAGE_COLOR, 1 - pct);

      if (pct <= 0) {
        this.buildings[f].visible = false;
      }
    }
  }
}
