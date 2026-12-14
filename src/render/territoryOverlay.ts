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

/** Bölge katmanının görünüm ayarları (sahada ve mini haritada); hepsi burada. Uzunluklar metre, saydamlık 0–1. */
export const TERRITORY_STYLE = {
  /** Sınır çizgisinin genişliği (çan eğrisi): ince, kenarı yumuşak. */
  lineWidth: 0.2,
  lineAlpha: 0.8,
  /** Çizgi ortasının beyaza açılması (sahipli tarafta). */
  lineLighten: 0.06,
  /** Çizginin iki yanına yayılan ışımanın genişliği ve saydamlığı. */
  glowWidth: 0.9,
  glowAlpha: 0.18,
  /** İki tarafın renginin sınırda birbirine karıştığı genişlik. */
  blendWidth: 0.4,
  /** Köşe yuvarlatma: cephe hattının kıvrıldığı köşeler bu ölçüde yumuşar (0'a yaklaştıkça sivri). */
  cornerRound: 1.5,
  /** Bölge içi dolgu: taban saydamlık + sınıra doğru ek koyulaşma (genişliği fillEdgeWidth). */
  fillAlpha: 0.02,
  fillEdgeAlpha: 0.04,
  fillEdgeWidth: 4,
  /** Alınmakta olan bölgenin sınır nabzı: hız (rad/sn) ve derinlik. */
  pulseSpeed: 4.5,
  pulseDepth: 0.45,
  /** Bayrak el değiştirince renk geçiş hızı (1/sn). */
  fadePerSec: 1.6,
  /** Mini harita: dolgu ve sınır saydamlığı (0–255), sınırın söndüğü uzaklık. */
  minimapFillAlpha: 30,
  minimapLineAlpha: 210,
  minimapLineWidth: 1.4,
};

const MAX_POINTS = 24;
/** GLSL ondalık sayısı. */
const f = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);
const S = TERRITORY_STYLE;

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
 * Taraflar (Osmanlı, Bizans, nötr) arasına çizgi çekilir; aynı tarafın bölgeleri arasında çizgi yok.
 * Pikselin kendi tarafına ve karşı tarafa (yumuşak) uzaklıkları farkının yarısı cephe hattına işaretli uzaklıktır:
 * sınırın iki yanında aynı hesaplanır, ışıma ve renk sınırın üstünden kesintisiz akar; köşeler yuvarlanır.
 */
const FRAG = /* glsl */ `
#define MAX_POINTS ${MAX_POINTS}
uniform vec2 uPts[MAX_POINTS];
uniform vec3 uCol[MAX_POINTS];
uniform float uFill[MAX_POINTS];
uniform float uGroup[MAX_POINTS];
uniform float uPulse[MAX_POINTS];
uniform int uCount;
uniform float uTime;
varying vec2 vXZ;
#include <fog_pars_fragment>

void main() {
  vec2 p = vXZ;
  float k = ${f(S.cornerRound)};
  // Taraflar: Osmanlı, Bizans ve nötr (−1) ayrı gruplar; pikselin grubu en yakın bayrağınki
  float dOwn = 1e9;
  float grp = -99.0;
  float dAny = 1e9;
  for (int i = 0; i < MAX_POINTS; i++) {
    if (i >= uCount) break;
    float d = length(p - uPts[i]);
    dAny = min(dAny, d);
    if (d < dOwn) { dOwn = d; grp = uGroup[i]; }
  }
  float dOth = 1e9;
  for (int i = 0; i < MAX_POINTS; i++) {
    if (i >= uCount) break;
    if (abs(uGroup[i] - grp) < 0.5) continue;
    float d = length(p - uPts[i]);
    dOth = min(dOth, d);
  }
  if (dOth > 1e8) discard;

  // Yumuşak (log-toplam-üs) taraf uzaklıkları ve renkleri; dolgu ve nabız tüm bayraklardan yumuşak ağırlıkla
  float sOwn = 0.0, sOth = 0.0, sAny = 0.0, fillHere = 0.0, pulse = 0.0;
  vec3 cOwn = vec3(0.0), cOth = vec3(0.0);
  float fOwn = 0.0, fOth = 0.0;
  vec2 gOwn = vec2(0.0), gOth = vec2(0.0);
  for (int i = 0; i < MAX_POINTS; i++) {
    if (i >= uCount) break;
    float d = length(p - uPts[i]);
    float wa = exp(-(d - dAny) / k);
    sAny += wa; fillHere += wa * uFill[i]; pulse += wa * uPulse[i];
    vec2 u = (p - uPts[i]) / max(d, 1e-3);
    if (abs(uGroup[i] - grp) < 0.5) {
      float w = exp(-(d - dOwn) / k);
      sOwn += w; cOwn += w * uCol[i]; fOwn += w * uFill[i]; gOwn += w * u;
    } else {
      float w = exp(-(d - dOth) / k);
      sOth += w; cOth += w * uCol[i]; fOth += w * uFill[i]; gOth += w * u;
    }
  }
  cOwn /= sOwn; cOth /= sOth; fOwn /= sOwn; fOth /= sOth;
  fillHere /= sAny; pulse /= sAny;
  float s = 0.5 * ((dOth - k * log(sOth)) - (dOwn - k * log(sOwn)));
  // Metreye çevir: yumuşak uzaklıkların eğimi (ağırlıklı yön ortalaması) her yerde sürekli; tek bir en yakın
  // bayrağın yönünü kullanmak bölge geçişlerinde sıçrama yapıp hayalet çizgi bırakıyordu
  float g = 0.5 * length(gOth / sOth - gOwn / sOwn);
  s /= max(g, 0.25);

  float lw = max(${f(S.lineWidth)}, 1.5 * fwidth(s));
  float x = s / lw;
  float line = exp(-x * x);
  float glow = exp(-abs(s) / ${f(S.glowWidth)});
  // İki tarafın rengi sınırın ortasında karışır; nötrle sınırda çizgi sahipli tarafın renginde
  float side = smoothstep(-${f(S.blendWidth)}, ${f(S.blendWidth)}, s);
  float wo = (fOwn + 0.001) * side;
  float wt = (fOth + 0.001) * (1.0 - side);
  vec3 edgeCol = (cOwn * wo + cOth * wt) / (wo + wt);
  float beat = mix(1.0, 1.0 - ${f(S.pulseDepth)} + ${f(S.pulseDepth)} * sin(uTime * ${f(S.pulseSpeed)}), pulse);
  float lineA = (line * ${f(S.lineAlpha)} + glow * ${f(S.glowAlpha)}) * beat;
  vec3 lineCol = mix(edgeCol, vec3(1.0), line * ${f(S.lineLighten)});

  // Bölge içi hafif dolgu: yalnız sahipli bölgede (nötrde sıfır), cephede sıfırdan başlayıp içeri doğru belirir
  vec3 colHere = cOwn;
  float fillA = fillHere * (${f(S.fillAlpha)} + ${f(S.fillEdgeAlpha)} * exp(-abs(s) / ${f(S.fillEdgeWidth)})) * smoothstep(0.0, 4.0 * lw, abs(s));
  float alpha = max(fillA, lineA);
  if (alpha < 0.002) discard;
  vec3 rgb = mix(colHere, lineCol, lineA / alpha);
  gl_FragColor = vec4(rgb, alpha);
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

/**
 * Bölge sınırları: zemine yatırılmış yarı saydam katman. Sahipli bölgeler sahibinin rengine çok hafif boyanır;
 * farklı tarafların (nötr dahil) arasına ince, yumuşak kenarlı bir çizgi ve iki yana sönen ışıma çekilir.
 * Nötrle sınırın çizgisi sahipli tarafın renginde.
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
          uGroup: { value: new Array(MAX_POINTS).fill(-1) },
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
    const step = Math.min(1, dt * S.fadePerSec);
    for (let i = 0; i < this.shown.length; i++) {
      const s = this.shown[i];
      s.color.lerp(this.targetColor(i), step);
      s.fill += (this.targetFill(i) - s.fill) * step;
      (u.uCol.value as THREE.Color[])[i].copy(s.color);
      (u.uFill.value as number[])[i] = s.fill;
      // Taraf (nötr −1 de ayrı bir grup)
      (u.uGroup.value as number[])[i] = terr.state[i].owner;
      (u.uPulse.value as number[])[i] = regionPulsing(terr.points[i], terr.state[i]) ? 1 : 0;
    }
    u.uTime.value = this.time;
  }
}
