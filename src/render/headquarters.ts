import { commandTent } from './camp';
import * as THREE from 'three';
import type { GameMap } from '../sim/map';
import { sampleHeight } from '../sim/map';
import type { Simulation } from '../sim/simulation';
import { HQ_MAX_HP } from '../sim/systems/headquarters';

const FACTION_COLORS = ['#b0302a', '#6a3d8f'];
const DAMAGE_COLOR = new THREE.Color('#1a1a1a');
const RALLY_DOTS = 120;
const RALLY_DOT_GAP = 2.2;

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
      if (f === 0) {
        const tent = commandTent();
        this.mats.push(tent.material);
        g.add(tent);
      } else {
        const wallMat = new THREE.MeshStandardMaterial({ color: '#8a7b6a', roughness: 0.9 });
        const roofMat = new THREE.MeshStandardMaterial({ color: baseColor, roughness: 0.7 });
        this.mats.push(wallMat);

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
      }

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

  /** Bir tarafın ana binası (tıklama için). */
  building(faction: number): THREE.Group {
    return this.buildings[faction];
  }

  private selRing?: THREE.Mesh;
  private rallyFlag?: THREE.Group;
  /** Üsten sancağa yerde yürüyen altın noktalar (WebGL çizgisi her sistemde görünmediği için). */
  private rallyDots?: THREE.InstancedMesh;
  private dotM = new THREE.Matrix4();

  /**
   * Oyuncunun merkez seçimi ve toplanma noktası: seçiliyken binanın çevresinde altın halka;
   * toplanma noktasında taraf renginde sancak, merkez seçiliyken üsten oraya kesik çizgi.
   */
  updateRally(map: GameMap, faction: number, selected: boolean, time: number) {
    const hq = this.sim.hq;
    if (!this.selRing) {
      const mat = new THREE.MeshBasicMaterial({ color: '#f2c867', transparent: true, opacity: 0.85, depthWrite: false });
      this.selRing = new THREE.Mesh(new THREE.RingGeometry(4.3, 4.8, 48).rotateX(-Math.PI / 2), mat);
      this.selRing.renderOrder = 2;
      this.group.add(this.selRing);

      const color = new THREE.Color(FACTION_COLORS[faction]);
      const flag = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 3.2, 6), new THREE.MeshStandardMaterial({ color: '#5a4630' }));
      pole.position.y = 1.6;
      const clothGeo = new THREE.PlaneGeometry(1.3, 0.8);
      clothGeo.translate(0.65, 0, 0);
      const cloth = new THREE.Mesh(clothGeo, new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: 0.8, emissive: color, emissiveIntensity: 0.25 }));
      cloth.position.y = 2.75;
      cloth.name = 'cloth';
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(1.1, 1.45, 32).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: '#f2c867', transparent: true, opacity: 0.8, depthWrite: false }),
      );
      ring.position.y = 0.06;
      flag.add(pole, cloth, ring);
      flag.scale.setScalar(1.7);
      this.rallyFlag = flag;
      this.group.add(flag);

      this.rallyDots = new THREE.InstancedMesh(
        new THREE.CircleGeometry(0.32, 10).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: '#ffd77a', transparent: true, opacity: 0.9, depthWrite: false }),
        RALLY_DOTS,
      );
      this.rallyDots.frustumCulled = false;
      this.rallyDots.renderOrder = 3;
      this.group.add(this.rallyDots);
    }
    const alive = hq.hp[faction] > 0;
    const hx = hq.x[faction];
    const hz = hq.z[faction];
    this.selRing.visible = selected && alive;
    if (this.selRing.visible) {
      this.selRing.position.set(hx, sampleHeight(map, hx, hz) + 0.08, hz);
      (this.selRing.material as THREE.MeshBasicMaterial).opacity = 0.65 + 0.25 * Math.sin(time * 4);
    }
    const r = this.sim.rally[faction];
    this.rallyFlag!.visible = !!r && alive;
    this.rallyDots!.visible = !!r && alive && selected;
    if (!r || !alive) return;
    const ry = sampleHeight(map, r.x, r.z);
    this.rallyFlag!.position.set(r.x, ry, r.z);
    const cloth = this.rallyFlag!.getObjectByName('cloth')!;
    cloth.rotation.y = Math.sin(time * 2.2) * 0.25;
    if (this.rallyDots!.visible) {
      // Noktalar binanın kenarından sancağa, zamanla sancağa doğru kayar
      const dx = r.x - hx;
      const dz = r.z - hz;
      const len = Math.hypot(dx, dz);
      const start = 4.5;
      const shift = (time * 2.5) % RALLY_DOT_GAP;
      let n = 0;
      for (let d = start + shift; d < len - 1.5 && n < RALLY_DOTS; d += RALLY_DOT_GAP) {
        const x = hx + (dx / len) * d;
        const z = hz + (dz / len) * d;
        this.dotM.makeTranslation(x, sampleHeight(map, x, z) + 0.12, z);
        this.rallyDots!.setMatrixAt(n++, this.dotM);
      }
      this.rallyDots!.count = n;
      this.rallyDots!.instanceMatrix.needsUpdate = true;
    }
  }

  update(_dt: number) {
    const hq = this.sim.hq;
    for (let f = 0; f < 2; f++) {
      const pct = hq.hp[f] / HQ_MAX_HP;
      const wallMat = this.mats[f];
      const baseTone = new THREE.Color(f === 0 ? '#ffffff' : '#8a7b6a');
      wallMat.color.copy(baseTone).lerp(DAMAGE_COLOR, 1 - pct);

      if (pct <= 0) {
        this.buildings[f].visible = false;
      }
    }
  }
}
