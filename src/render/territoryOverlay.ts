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
  cornerRound: 4,
  /** Bölge içi dolgu: taban saydamlık + sınıra doğru ek koyulaşma (genişliği fillEdgeWidth). */
  fillAlpha: 0.02,
  fillEdgeAlpha: 0.04,
  fillEdgeWidth: 4,
  /** Alınmakta olan bölgenin sınır nabzı: hız (rad/sn) ve derinlik. */
  pulseSpeed: 4.5,
  pulseDepth: 0.45,
  /** Bayrak el değiştirince sınırın kayma süresi (sn): önce eski taraf geri çekilir, sonra yeni taraf yayılır. */
  moveSeconds: 1.6,
  /** Geri çekilen/yayılan bayrağın etkisinin söndüğü uzaklık (m): bayraklar arası uzaklıktan büyük olmalı. */
  moveReach: 60,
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
// Her bayrağın taraflara aitliği (x nötr, y Osmanlı, z Bizans; 0–1, el değiştirirken kayar)
uniform vec3 uW[MAX_POINTS];
// Taraf renkleri (nötr, Osmanlı, Bizans)
uniform vec3 uGc[3];
uniform float uPulse[MAX_POINTS];
uniform int uCount;
uniform float uTime;
varying vec2 vXZ;
#include <fog_pars_fragment>

void main() {
  vec2 p = vXZ;
  float k = ${f(S.cornerRound)};
  // Üç taraf (nötr, Osmanlı, Bizans: x, y, z bileşenleri) için yumuşak (log-toplam-üs) uzaklık. Pikselin tarafı ve
  // karşı taraf bu yumuşak uzaklıklardan seçilir: sınırın iki yanında ve üç tarafın birleştiği noktalarda değer
  // kesintisiz kalır (kopuk çizgi parçası, çentik olmaz).
  vec3 dm = vec3(1e9);
  float dAny = 1e9;
  for (int i = 0; i < MAX_POINTS; i++) {
    if (i >= uCount) break;
    float d = length(p - uPts[i]);
    // Aitlik azaldıkça bayrak o taraf için uzaklaşmış sayılır: bölgesi küçülür ve söner (sınır kayar)
    vec3 W = uW[i];
    vec3 off = step(W, vec3(0.001));
    // mix(1e9, d, m) kullanma: 32 bitte d 64 m'lik adımlara yuvarlanıyor, ince çizgi bırakıyordu
    dm = min(dm, vec3(d) + (1.0 - W) * ${f(S.moveReach)} + off * 1e9);
    dAny = min(dAny, d);
  }
  vec3 sw = vec3(0.0), gx = vec3(0.0), gz = vec3(0.0);
  float sAny = 0.0, fillHere = 0.0, pulse = 0.0;
  vec3 cFill = vec3(0.0);
  for (int i = 0; i < MAX_POINTS; i++) {
    if (i >= uCount) break;
    float d = length(p - uPts[i]);
    vec3 W = uW[i];
    vec3 dE = vec3(d) + (1.0 - W) * ${f(S.moveReach)};
    // Üs sıfırın altına inmesin: başka tarafın bileşeninde taşma (sonsuz × 0 = NaN) kesik beyaz çizgi bırakıyordu
    vec3 w = (vec3(1.0) - step(W, vec3(0.001))) * exp(-max(dE - dm, vec3(0.0)) / k);
    vec2 u = (p - uPts[i]) / max(d, 1e-3);
    sw += w; gx += w * u.x; gz += w * u.y;
    float wa = exp(-(d - dAny) / k);
    float fi = W.y + W.z;
    sAny += wa; fillHere += wa * fi; pulse += wa * uPulse[i];
    cFill += wa * (W.y * uGc[1] + W.z * uGc[2]);
  }
  cFill /= max(fillHere, 1e-6);
  fillHere /= sAny; pulse /= sAny;
  vec3 has = step(vec3(1e-20), sw);
  vec3 D = mix(vec3(1e9), dm - k * log(max(sw, vec3(1e-20))), has);
  // En yakın taraf (e1) ve en yakın karşı taraf (e2), tek sıcak vektör
  vec3 e1 = D.x <= D.y && D.x <= D.z ? vec3(1.0, 0.0, 0.0) : (D.y <= D.z ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0));
  // Karşı taraf: kalan iki taraf yumuşak karışımla (en yakını seçmek, ikisi eşit uzaklıktayken renkte ve eğimde
  // sıçrama yapıyor, nötr alanın ortasında kesik çizgi bırakıyordu)
  vec3 Dm = D + e1 * 1e10;
  float D2 = min(Dm.x, min(Dm.y, Dm.z));
  if (D2 > 1e8) discard;
  vec3 w2 = (vec3(1.0) - e1) * has * exp(-(Dm - vec3(D2)) / k);
  float w2s = w2.x + w2.y + w2.z;
  w2 /= w2s;
  float dOwn = dot(D, e1);
  // Uzaklık en yakın karşı tarafınki (zaten kesintisiz); yumuşak karışım yalnız eğim ve renk için. Karışımı
  // uzaklığa da katmak sınırı iki yanda da içeri çekip çizgiyi ikiye bölüyor, arada boşluk bırakıyordu
  float dOth = D2;
  vec3 swn = max(sw, vec3(1e-20));
  vec3 cOwn = uGc[0] * e1.x + uGc[1] * e1.y + uGc[2] * e1.z;
  vec3 cOth = uGc[0] * w2.x + uGc[1] * w2.y + uGc[2] * w2.z;
  // Nötr tarafın dolgusu 0, sahiplilerinki 1
  float fOwn = e1.y + e1.z;
  float fOth = w2.y + w2.z;
  float s = 0.5 * (dOth - dOwn);
  // Metreye çevir: yumuşak uzaklıkların eğimi (ağırlıklı yön ortalaması)
  vec2 gOwn = vec2(dot(gx, e1), dot(gz, e1)) / dot(swn, e1);
  vec2 gOth = vec2(dot(gx / swn, w2), dot(gz / swn, w2));
  s /= max(0.5 * length(gOth - gOwn), 0.25);

  // Kenar yumuşatma: ekran ölçeğine göre, ama sıçramada çizgiyi şişirmesin diye sınırlı
  float lw = max(${f(S.lineWidth)}, min(1.5 * fwidth(s), 4.0 * ${f(S.lineWidth)}));
  float x = s / lw;
  float line = exp(-x * x);
  float glow = exp(-abs(s) / ${f(S.glowWidth)});
  // İki tarafın rengi sınırın ortasında karışır; nötrle sınırda çizgi sahipli tarafın renginde
  float side = smoothstep(-${f(S.blendWidth)}, ${f(S.blendWidth)}, s);
  float wo = (fOwn + 0.001) * side;
  float wt = (fOth + 0.001) * (1.0 - side);
  vec3 edgeCol = (cOwn * wo + cOth * wt) / (wo + wt);
  float beat = mix(1.0, 1.0 - ${f(S.pulseDepth)} + ${f(S.pulseDepth)} * sin(uTime * ${f(S.pulseSpeed)}), pulse);
  float lineA = (line * ${f(S.lineAlpha)} + glow * ${f(S.glowAlpha)}) * beat * max(fOwn, fOth);
  vec3 lineCol = mix(edgeCol, vec3(1.0), line * ${f(S.lineLighten)});

  // Bölge içi hafif dolgu: yalnız sahipli bölgede (nötrde sıfır), cephede sıfırdan başlayıp içeri doğru belirir
  // Dolgu rengi yalnız sahipli bayraklardan (nötrün açık rengi sınırda beyazımsı bant bırakmasın)
  vec3 colHere = cFill;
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
 * Bayrak el değiştirince sınır kayarak yeni yerine gider: önce eski tarafın bölgesi küçülüp söner, sonra yeni
 * tarafınki bayraktan dışa doğru yayılır. Alınmakta olan bölgenin sınırı nabız gibi atar.
 */
export class TerritoryOverlay {
  readonly mesh: THREE.Mesh;
  private material: THREE.ShaderMaterial;
  /** Her bayrağın ekrandaki taraf aitliği [nötr, Osmanlı, Bizans] (0–1): hedefe doğru kayar. */
  private shown: number[][];
  private time = 0;

  constructor(
    private sim: Simulation,
    map: GameMap,
  ) {
    const pts = map.points.slice(0, MAX_POINTS);
    this.shown = pts.map((_, i) => [0, 1, 2].map((g) => (g === this.targetGroup(i) ? 1 : 0)));
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          uPts: { value: Array.from({ length: MAX_POINTS }, (_, i) => new THREE.Vector2(pts[i]?.x ?? 0, pts[i]?.z ?? 0)) },
          uW: { value: Array.from({ length: MAX_POINTS }, () => new THREE.Vector3()) },
          uGc: { value: [OWNER_COLORS[2], OWNER_COLORS[0], OWNER_COLORS[1]].map((c) => new THREE.Color(c)) },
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

  /** Hedef taraf indisi: 0 nötr, 1 Osmanlı, 2 Bizans. */
  private targetGroup(i: number): number {
    return this.sim.territory.state[i].owner + 1;
  }

  update(dt: number) {
    this.time += dt;
    const terr = this.sim.territory;
    const u = this.material.uniforms;
    // Yarı sürede eski taraf geri çekilir, kalan yarıda yeni taraf yayılır (ikisi aynı anda değil: arada boşluk ya
    // da çakışma olmaz)
    const step = (2 * dt) / S.moveSeconds;
    const ease = (x: number) => x * x * (3 - 2 * x);
    for (let i = 0; i < this.shown.length; i++) {
      const w = this.shown[i];
      const tg = this.targetGroup(i);
      let retreating = false;
      for (let g = 0; g < 3; g++) {
        if (g === tg || w[g] <= 0) continue;
        w[g] = Math.max(0, w[g] - step);
        retreating = true;
      }
      if (!retreating) w[tg] = Math.min(1, w[tg] + step);
      (u.uW.value as THREE.Vector3[])[i].set(ease(w[0]), ease(w[1]), ease(w[2]));
      (u.uPulse.value as number[])[i] = regionPulsing(terr.points[i], terr.state[i]) ? 1 : 0;
    }
    u.uTime.value = this.time;
  }
}
