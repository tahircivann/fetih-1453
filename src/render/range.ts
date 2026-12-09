import * as THREE from 'three';
import { isMeleeUnit } from '../sim/content/units';
import type { Squad } from '../sim/squad';
import type { Simulation } from '../sim/simulation';
import type { UnitRenderer } from './units';

const SEGMENTS = 128;
/** Halkanın içe doğru solan bandı (m). */
const FADE = 3.5;
const LIFT = 0.18;

/** Takımın etkin menzili: sur ya da kule üstünde uzar (sim ile aynı çarpan). */
export function effectiveRange(s: Squad): number {
  return s.type.range * s.rangeMul;
}

/**
 * Menzil halkası çiz: merkezde kesin çizgi, içe doğru solan bant; araziye oturur.
 * aEdge: 1 = çizgi, 0..1 = bant (alfa).
 */
function ringGeometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  // Her açı için 4 köşe: bant içi, bant dışı (= çizgi içi), çizgi dışı
  const n = SEGMENTS + 1;
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 4 * 3), 3));
  const alpha = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) alpha.set([0, 0.22, 0.9, 0.9], i * 4);
  g.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
  const idx: number[] = [];
  for (let i = 0; i < SEGMENTS; i++) {
    const a = i * 4;
    const b = (i + 1) * 4;
    // bant: 0-1, çizgi: 2-3
    idx.push(a, b, a + 1, a + 1, b, b + 1);
    idx.push(a + 2, b + 2, a + 3, a + 3, b + 2, b + 3);
  }
  g.setIndex(idx);
  return g;
}

function ringMaterial(color: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute float aAlpha;
      varying float vA;
      void main() {
        vA = aAlpha;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vA;
      void main() {
        gl_FragColor = vec4(uColor, vA * uOpacity);
        #include <colorspace_fragment>
      }`,
  });
}

interface Ring {
  mesh: THREE.Mesh;
  min: THREE.Mesh;
  x: number;
  z: number;
  r: number;
}

/**
 * Seçili menzilli takımların menzil halkası (top ve mancınıkta iç "ölü bölge" halkası da).
 * Yalnız görsel; sim'in mesafe ölçüsüyle aynı: takım merkezinden etkin menzil.
 */
export class RangeIndicator {
  readonly group = new THREE.Group();
  private rings = new Map<number, Ring>();
  private mat = ringMaterial('#f3d27a');
  private minMat = ringMaterial('#ff6a55');

  constructor(
    private sim: Simulation,
    private units: UnitRenderer,
  ) {
    this.group.name = 'range-indicator';
    this.group.renderOrder = 2;
  }

  private build(geo: THREE.BufferGeometry, cx: number, cz: number, r: number) {
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const radii = [Math.max(0, r - FADE), r - 0.1, r - 0.1, r + 0.12];
    for (let i = 0; i <= SEGMENTS; i++) {
      const a = (i / SEGMENTS) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      for (let k = 0; k < 4; k++) {
        const x = cx + c * radii[k];
        const z = cz + s * radii[k];
        pos.setXYZ(i * 4 + k, x, this.units.groundY(x, z) + LIFT, z);
      }
    }
    pos.needsUpdate = true;
    geo.computeBoundingSphere();
  }

  update(selected: ReadonlySet<number>) {
    const w = this.sim.world;
    const live = new Set<number>();
    for (const id of selected) {
      const s = this.sim.squads[id];
      if (!s || s.destroyed || isMeleeUnit(s.type)) continue;
      let x = 0;
      let z = 0;
      let n = 0;
      for (const e of s.members) {
        if (!w.alive[e]) continue;
        x += this.units.drawX[e];
        z += this.units.drawZ[e];
        n++;
      }
      if (!n) continue;
      x /= n;
      z /= n;
      live.add(id);
      const r = effectiveRange(s);
      let ring = this.rings.get(id);
      if (!ring) {
        const mesh = new THREE.Mesh(ringGeometry(), this.mat);
        const min = new THREE.Mesh(ringGeometry(), this.minMat);
        mesh.renderOrder = min.renderOrder = 2;
        mesh.frustumCulled = min.frustumCulled = false;
        this.group.add(mesh, min);
        ring = { mesh, min, x: NaN, z: NaN, r: -1 };
        this.rings.set(id, ring);
      }
      // Yalnız takım kıpırdayınca ya da menzil değişince (sura çıkma) yeniden kur
      if (Math.abs(ring.x - x) > 0.25 || Math.abs(ring.z - z) > 0.25 || ring.r !== r) {
        ring.x = x;
        ring.z = z;
        ring.r = r;
        this.build(ring.mesh.geometry, x, z, r);
        const minR = s.type.siege?.minRange ?? 0;
        ring.min.visible = minR > 0;
        if (minR > 0) this.build(ring.min.geometry, x, z, minR);
      }
    }
    for (const [id, ring] of this.rings) {
      if (live.has(id)) continue;
      this.group.remove(ring.mesh, ring.min);
      ring.mesh.geometry.dispose();
      ring.min.geometry.dispose();
      this.rings.delete(id);
    }
  }
}
