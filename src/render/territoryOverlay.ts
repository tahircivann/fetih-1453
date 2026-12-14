import * as THREE from 'three';
import type { GameMap, StrategicPoint } from '../sim/map';
import { sampleHeight } from '../sim/map';
import type { PointState } from '../sim/systems/territory';
import type { Simulation } from '../sim/simulation';
import { OWNER_COLORS } from './points';

/**
 * Bölge alanı: her hücre en yakın sancak noktasına aittir (Voronoi). Hücre için bölge, sınırın öbür yanındaki
 * komşu bölge ve en yakın sınıra uzaklık (metre) tutulur. Render ve minimap ortak kullanır.
 */
export interface RegionField {
  res: number;
  w: number;
  h: number;
  region: Uint8Array;
  neighbor: Uint8Array;
  border: Float32Array;
}

export function regionField(map: GameMap, res: number): RegionField {
  const pts = map.points;
  const w = Math.round(map.width * res);
  const h = Math.round(map.depth * res);
  const region = new Uint8Array(w * h);
  const neighbor = new Uint8Array(w * h);
  const border = new Float32Array(w * h);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const x = (i + 0.5) / res;
      const z = (j + 0.5) / res;
      let a = 0;
      let da = Infinity;
      for (const p of pts) {
        const d = (p.x - x) ** 2 + (p.z - z) ** 2;
        if (d < da) {
          da = d;
          a = p.id;
        }
      }
      // İki nokta arasındaki sınır (orta dikme) uzaklığı: (|p−B|² − |p−A|²) / 2|A−B|
      let nb = a;
      let db = Infinity;
      for (const p of pts) {
        if (p.id === a) continue;
        const ab = Math.hypot(p.x - pts[a].x, p.z - pts[a].z);
        const d = ((p.x - x) ** 2 + (p.z - z) ** 2 - da) / (2 * ab);
        if (d < db) {
          db = d;
          nb = p.id;
        }
      }
      const k = j * w + i;
      region[k] = a;
      neighbor[k] = nb;
      border[k] = db;
    }
  }
  return { res, w, h, region, neighbor, border };
}

/** Bölge el değiştiriyor ya da çekişmeli mi (sınırı nabız gibi atar). */
export function regionPulsing(p: StrategicPoint, st: PointState): boolean {
  if (p.baseOf !== undefined) return false;
  if (st.contested === 2) return true;
  return st.contested >= 0 && (st.contested !== st.owner || Math.abs(st.progress) < 100);
}

const MAX_POINTS = 24;
const FADE_PER_SEC = 1.6;

const VERT = /* glsl */ `
#include <fog_pars_vertex>
varying vec2 vXZ;
void main() {
  vXZ = position.xz;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

/**
 * Her piksel için en yakın sancak noktası (bölge) ve en yakın sınıra uzaklık burada hesaplanır:
 * çizgi her yakınlıkta keskin, kenarları yumuşak (fwidth ile kenar yumuşatma).
 */
const FRAG = /* glsl */ `
#define MAX_POINTS ${MAX_POINTS}
uniform vec2 uPts[MAX_POINTS];
uniform vec3 uCol[MAX_POINTS];
uniform float uFill[MAX_POINTS];
uniform float uOwner[MAX_POINTS];
uniform float uPulse[MAX_POINTS];
uniform int uCount;
uniform float uTime;
varying vec2 vXZ;
#include <fog_pars_fragment>

void main() {
  vec2 p = vXZ;
  float da = 1e9;
  vec2 pa = vec2(0.0);
  vec3 col = vec3(1.0);
  float fill = 0.0;
  float owner = -1.0;
  float pulseA = 0.0;
  for (int i = 0; i < MAX_POINTS; i++) {
    if (i >= uCount) break;
    vec2 d = p - uPts[i];
    float dd = dot(d, d);
    if (dd < da) {
      da = dd;
      pa = uPts[i];
      col = uCol[i];
      fill = uFill[i];
      owner = uOwner[i];
      pulseA = uPulse[i];
    }
  }
  // En yakın sınır: komşu noktayla orta dikmeye uzaklık
  float db = 1e9;
  float ownerB = owner;
  float pulseB = 0.0;
  for (int i = 0; i < MAX_POINTS; i++) {
    if (i >= uCount) break;
    vec2 q = uPts[i];
    float ab = length(q - pa);
    if (ab < 0.01) continue;
    vec2 d = p - q;
    float dist = (dot(d, d) - da) / (2.0 * ab);
    if (dist < db) {
      db = dist;
      ownerB = uOwner[i];
      pulseB = uPulse[i];
    }
  }

  float pulse = max(pulseA, pulseB);
  float front = max(step(0.5, abs(owner - ownerB)), pulse);
  float aa = max(fwidth(db), 0.02);
  // İnce, keskin çekirdek çizgi + yumuşak ışıma; sınıra doğru hafifçe koyulaşan dolgu
  float core = 1.0 - smoothstep(0.14 - aa, 0.14 + aa, db);
  float glow = exp(-db / 0.85);
  float beat = mix(1.0, 0.55 + 0.45 * sin(uTime * 4.5), pulse);
  // Nötr bölgenin yanı yalnız soluk ince çizgi; sahipli bölge çizgisi kendi renginde, ışımalı
  float strength = mix(0.22, 1.0, fill) * beat * front;
  float lineA = (core * 0.9 + glow * 0.38 * fill) * strength;
  float fillA = fill * (0.045 + 0.09 * exp(-db / 5.0));
  vec3 lineCol = mix(col, vec3(1.0), core * 0.12 * fill);
  float alpha = max(fillA, lineA);
  vec3 rgb = mix(col, lineCol, lineA / max(alpha, 1e-4));
  gl_FragColor = vec4(rgb, alpha);
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

/**
 * Bölge sınırları: zemine yatırılmış yarı saydam katman. Her bölge sahibinin rengine çok hafif boyanır
 * (sınıra doğru biraz koyulaşır); farklı sahipli bölgelerin arasına, her yanda kendi renginde ince bir çizgi
 * ve yumuşak ışıma çekilir (aynı tarafın bölgeleri arasında çizgi yok: cephe hattı öne çıkar).
 * Bayrak el değiştirince renk yavaşça geçer; alınmakta olan bölgenin sınırı nabız gibi atar.
 */
export class TerritoryOverlay {
  readonly mesh: THREE.Mesh;
  private material: THREE.ShaderMaterial;
  /** Bölgelerin ekrandaki rengi ve dolgu ağırlığı (nötr 0, sahipli 1): hedefe doğru yavaşça kayar. */
  private shown: { color: THREE.Color; fill: number }[];
  private time = 0;

  constructor(
    private sim: Simulation,
    map: GameMap,
  ) {
    const pts = map.points.slice(0, MAX_POINTS);
    this.shown = pts.map((_, i) => ({ color: this.targetColor(i), fill: this.targetFill(i) }));
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          uPts: { value: Array.from({ length: MAX_POINTS }, (_, i) => new THREE.Vector2(pts[i]?.x ?? 0, pts[i]?.z ?? 0)) },
          uCol: { value: Array.from({ length: MAX_POINTS }, () => new THREE.Color()) },
          uFill: { value: new Array(MAX_POINTS).fill(0) },
          uOwner: { value: new Array(MAX_POINTS).fill(-1) },
          uPulse: { value: new Array(MAX_POINTS).fill(0) },
          uCount: { value: pts.length },
          uTime: { value: 0 },
        },
      ]),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      fog: true,
    });

    const geo = new THREE.PlaneGeometry(map.width, map.depth, map.width, map.depth).rotateX(-Math.PI / 2);
    geo.translate(map.width / 2, 0, map.depth / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let v = 0; v < pos.count; v++) pos.setY(v, sampleHeight(map, pos.getX(v), pos.getZ(v)) + 0.12);
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.renderOrder = 1;
    this.update(0);
  }

  private targetColor(i: number): THREE.Color {
    const st = this.sim.territory.state[i];
    return new THREE.Color(OWNER_COLORS[st.owner === -1 ? 2 : st.owner]);
  }

  private targetFill(i: number): number {
    return this.sim.territory.state[i].owner === -1 ? 0 : 1;
  }

  update(dt: number) {
    this.time += dt;
    const terr = this.sim.territory;
    const u = this.material.uniforms;
    const step = Math.min(1, dt * FADE_PER_SEC);
    for (let i = 0; i < this.shown.length; i++) {
      const s = this.shown[i];
      s.color.lerp(this.targetColor(i), step);
      s.fill += (this.targetFill(i) - s.fill) * step;
      (u.uCol.value as THREE.Color[])[i].copy(s.color);
      (u.uFill.value as number[])[i] = s.fill;
      (u.uOwner.value as number[])[i] = terr.state[i].owner;
      (u.uPulse.value as number[])[i] = regionPulsing(terr.points[i], terr.state[i]) ? 1 : 0;
    }
    u.uTime.value = this.time;
  }
}
