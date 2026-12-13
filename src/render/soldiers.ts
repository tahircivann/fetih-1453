import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { UnitTypeId } from '../sim/content/units';

/**
 * Düşük poligonlu asker modelleri. Her birim türü tek bir birleşik geometridir; köşe renkleri
 * gömülüdür ve her köşe hangi uzva ait olduğunu (`aPart`) taşır. Uzuvlar vertex shader'da
 * döner (yürüme, nişan, darbe), böylece tüm askerler türü başına tek çizim çağrısıyla çizilir.
 *
 * Model +z'ye bakar. Sağ el (silah) +x, sol el (kalkan / yay) −x tarafındadır.
 */
const enum Part {
  Body = 0,
  Head = 1,
  LegL = 2,
  LegR = 3,
  ArmL = 4,
  ArmR = 5,
  /** Sağ eldeki nişan alınan silah (tüfek, arbalet): el bileğinden ayrıca döner. */
  ItemR = 6,
  /** Sol eldeki yay. */
  ItemL = 7,
  /** Yay kirişi: ortası çekişle geriye gerilir. */
  String = 8,
  /** Kirişe takılı ok: yalnız nişanda ve ok takılıyken görünür. */
  Arrow = 9,
}

const SHOULDER_Y = 1.42;
const HIP_Y = 0.92;
const HAND_Y = 0.88;
const ARM_X = 0.32;
/** Nişan pozunda kolun öne kalkış açısı (rad, negatif = öne). */
export const AIM_ANGLE = -1.35;

const SKIN = '#c99f78';
const BOOT = '#3a2a1c';
const WOOD = '#5c4128';
const DARK_WOOD = '#3e2b1a';
const STEEL = '#9a9fa6';
const GOLD = '#c9a640';
const WHITE_FELT = '#f1ece0';
const BRIGHT_STEEL = '#d4d9df';
const IRON = '#45464a';

type Geo = THREE.BufferGeometry;

/** Parçayı birleştirmeye hazırla: indekssiz, uv'siz, renk ve uzuv kimliği eklenmiş. */
function finish(g: Geo, color: THREE.ColorRepresentation, part: Part): Geo {
  const geo = g.index ? g.toNonIndexed() : g;
  geo.deleteAttribute('uv');
  const n = geo.getAttribute('position').count;
  const c = new THREE.Color(color);
  const col = new Float32Array(n * 3);
  const pa = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
    pa[i] = part;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aPart', new THREE.BufferAttribute(pa, 1));
  return geo;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, part: Part, rx = 0) => {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  return finish(g, color, part);
};
const cyl = (rt: number, rb: number, h: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, part: Part, seg = 8) => {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg);
  g.translate(x, y, z);
  return finish(g, color, part);
};
const sphere = (r: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, part: Part, half = false, sy = 1) => {
  const g = new THREE.SphereGeometry(r, 8, half ? 4 : 6, 0, Math.PI * 2, 0, half ? Math.PI / 2 : Math.PI);
  g.scale(1, sy, 1);
  g.translate(x, y, z);
  return finish(g, color, part);
};
const cone = (r: number, h: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, part: Part, seg = 8) => {
  const g = new THREE.ConeGeometry(r, h, seg);
  g.translate(x, y, z);
  return finish(g, color, part);
};
/** Önü +z'ye bakan disk (kalkan). */
const disk = (r: number, thick: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, part: Part, sx = 1, sy = 1) => {
  const g = new THREE.CylinderGeometry(r, r, thick, 12);
  g.rotateX(Math.PI / 2);
  g.scale(sx, sy, 1);
  g.translate(x, y, z);
  return finish(g, color, part);
};

/** El noktasına yerleştir: önce rx ile döndür (geometri +z ya da +y boyunca modellenir). */
function inHand(g: Geo, rx: number, side: 1 | -1, part: Part, color: THREE.ColorRepresentation): Geo {
  g.rotateX(rx);
  g.translate(side * ARM_X, HAND_Y, 0.05);
  return finish(g, color, part);
}

interface Look {
  /** Gövde (kaftan / tunik) */
  coat: string;
  /** Etek (kaftanın alt kısmı); yoksa pantolon görünür */
  skirt?: string;
  /** Etek boyu: kısa 0.6, uzun 0.42 (alt kenar yüksekliği) */
  skirtBottom?: number;
  legs: string;
  sleeves?: string;
  sash?: string;
  /** Gövde üstüne zırh (pul zırh) */
  armor?: string;
}

/** İnsan gövdesi: bacaklar, gövde, kollar, eller, baş. */
function humanoid(l: Look): Geo[] {
  const parts: Geo[] = [];
  for (const [side, part] of [
    [-1, Part.LegL],
    [1, Part.LegR],
  ] as const) {
    parts.push(box(0.17, 0.78, 0.19, side * 0.11, HIP_Y - 0.4, 0, l.legs, part));
    parts.push(box(0.19, 0.14, 0.27, side * 0.11, 0.07, 0.04, BOOT, part));
  }
  parts.push(box(0.5, 0.58, 0.29, 0, 1.18, 0, l.coat, Part.Body));
  if (l.armor) parts.push(box(0.53, 0.42, 0.32, 0, 1.25, 0, l.armor, Part.Body));
  if (l.skirt) {
    const bottom = l.skirtBottom ?? 0.6;
    const top = 0.98;
    parts.push(cyl(0.24, 0.33, top - bottom, 0, (top + bottom) / 2, 0, l.skirt, Part.Body));
  }
  if (l.sash) parts.push(box(0.53, 0.09, 0.32, 0, 0.95, 0, l.sash, Part.Body));
  parts.push(box(0.16, 0.12, 0.16, 0, 1.52, 0, SKIN, Part.Head)); // boyun
  parts.push(sphere(0.135, 0, 1.66, 0.01, SKIN, Part.Head));
  for (const [side, part] of [
    [-1, Part.ArmL],
    [1, Part.ArmR],
  ] as const) {
    parts.push(box(0.13, 0.5, 0.15, side * ARM_X, SHOULDER_Y - 0.24, 0, l.sleeves ?? l.coat, part));
    parts.push(box(0.11, 0.11, 0.12, side * ARM_X, HAND_Y + 0.02, 0.02, SKIN, part));
  }
  return parts;
}

// --- Başlıklar ---
/** Yeniçeri börkü: uzun beyaz keçe, arkaya sarkan yatırma, önde kaşıklık. */
const bork = (): Geo[] => [
  cyl(0.15, 0.145, 0.42, 0, 1.92, -0.02, WHITE_FELT, Part.Head),
  box(0.22, 0.5, 0.04, 0, 1.78, -0.17, WHITE_FELT, Part.Head, 0.25),
  box(0.07, 0.16, 0.04, 0, 1.86, 0.14, GOLD, Part.Head),
  cyl(0.15, 0.15, 0.05, 0, 1.73, 0, GOLD, Part.Head),
];
const sarik = (cap: string): Geo[] => [
  sphere(0.15, 0, 1.76, 0, WHITE_FELT, Part.Head, false, 0.6),
  cone(0.08, 0.18, 0, 1.9, 0, cap, Part.Head),
];
const kulah = (color: string): Geo[] => [cone(0.14, 0.34, 0, 1.92, -0.01, color, Part.Head), cyl(0.145, 0.145, 0.05, 0, 1.76, 0, color, Part.Head)];
const helmet = (): Geo[] => [sphere(0.155, 0, 1.7, 0, STEEL, Part.Head, true), cone(0.03, 0.16, 0, 1.92, 0, STEEL, Part.Head), box(0.04, 0.14, 0.03, 0, 1.63, 0.15, STEEL, Part.Head)];
const leatherCap = (): Geo[] => [sphere(0.15, 0, 1.69, 0, '#6b4a2b', Part.Head, true)];
const clothCap = (color: string): Geo[] => [cyl(0.15, 0.15, 0.1, 0, 1.78, 0, color, Part.Head), sphere(0.15, 0, 1.82, 0, color, Part.Head, true, 0.5)];
const kettleHat = (): Geo[] => [cyl(0.27, 0.27, 0.025, 0, 1.75, 0, STEEL, Part.Head, 12), sphere(0.15, 0, 1.75, 0, STEEL, Part.Head, true)];

// --- Silahlar ---
/** Kılıç (hafif eğri): elde öne-aşağı. */
const sword = (): Geo[] => {
  const blade = new THREE.BoxGeometry(0.04, 0.05, 0.78);
  blade.translate(0, 0, 0.45);
  const guard = new THREE.BoxGeometry(0.16, 0.03, 0.03);
  guard.translate(0, 0, 0.05);
  return [inHand(blade, 0.55, 1, Part.ArmR, '#d9dde2'), inHand(guard, 0.55, 1, Part.ArmR, GOLD)];
};
/** Mızrak: öne-yukarı eğik, elle üçte birinden tutulur. */
const spear = (len = 2.5): Geo[] => {
  const shaft = new THREE.CylinderGeometry(0.022, 0.022, len, 5);
  shaft.translate(0, len * 0.3, 0);
  const tip = new THREE.ConeGeometry(0.045, 0.22, 5);
  tip.translate(0, len * 0.8 + 0.11, 0);
  return [inHand(shaft, 0.75, 1, Part.ArmR, WOOD), inHand(tip, 0.75, 1, Part.ArmR, STEEL)];
};
/** Tüfek: nişan pozunda yatay olacak biçimde modellenir; taşırken shader namluyu yukarı kaldırır. */
const musket = (): Geo[] => {
  const stock = new THREE.BoxGeometry(0.07, 0.09, 0.5);
  stock.translate(0, -0.01, -0.2);
  const barrel = new THREE.CylinderGeometry(0.022, 0.022, 1.0, 5);
  barrel.rotateX(Math.PI / 2);
  barrel.translate(0, 0.02, 0.45);
  return [inHand(stock, -AIM_ANGLE, 1, Part.ItemR, DARK_WOOD), inHand(barrel, -AIM_ANGLE, 1, Part.ItemR, '#55585c')];
};
const crossbow = (): Geo[] => {
  const stock = new THREE.BoxGeometry(0.07, 0.08, 0.75);
  stock.translate(0, 0, 0.15);
  const prod = new THREE.BoxGeometry(0.62, 0.04, 0.05);
  prod.translate(0, 0.02, 0.5);
  return [inHand(stock, -AIM_ANGLE, 1, Part.ItemR, WOOD), inHand(prod, -AIM_ANGLE, 1, Part.ItemR, '#4a4038')];
};
/** Yay: nişanda dikey olacak biçimde; iki kol ve kiriş. */
const bow = (): Geo[] => {
  const upper = new THREE.BoxGeometry(0.035, 0.62, 0.04);
  upper.rotateX(-0.28);
  upper.translate(0, 0.29, 0.06);
  const lower = new THREE.BoxGeometry(0.035, 0.62, 0.04);
  lower.rotateX(0.28);
  lower.translate(0, -0.29, 0.06);
  // Kiriş iki yarım: ortadaki uçları shader'da geriye çekilir (V biçimi)
  const sUp = new THREE.BoxGeometry(0.012, 0.575, 0.012);
  sUp.translate(0, 0.2875, -0.04);
  const sLo = new THREE.BoxGeometry(0.012, 0.575, 0.012);
  sLo.translate(0, -0.2875, -0.04);
  // Ok: kirişten öne, yayın yanından geçer
  const shaft = new THREE.BoxGeometry(0.018, 0.018, 0.75);
  shaft.translate(0.03, 0.02, 0.335);
  const head = new THREE.ConeGeometry(0.03, 0.09, 4);
  head.rotateX(Math.PI / 2);
  head.translate(0.03, 0.02, 0.75);
  const fletch = new THREE.BoxGeometry(0.008, 0.07, 0.12);
  fletch.translate(0.03, 0.02, 0.02);
  return [
    inHand(upper, -AIM_ANGLE, -1, Part.ItemL, DARK_WOOD),
    inHand(lower, -AIM_ANGLE, -1, Part.ItemL, DARK_WOOD),
    inHand(sUp, -AIM_ANGLE, -1, Part.String, '#e8e0cc'),
    inHand(sLo, -AIM_ANGLE, -1, Part.String, '#e8e0cc'),
    inHand(shaft, -AIM_ANGLE, -1, Part.Arrow, '#a08560'),
    inHand(head, -AIM_ANGLE, -1, Part.Arrow, STEEL),
    inHand(fletch, -AIM_ANGLE, -1, Part.Arrow, '#f2efe6'),
  ];
};
const quiver = (): Geo[] => {
  const g = new THREE.CylinderGeometry(0.07, 0.06, 0.55, 6);
  g.rotateZ(0.35);
  g.translate(0.1, 1.25, -0.2);
  const fl = new THREE.ConeGeometry(0.06, 0.12, 5);
  fl.translate(0.19, 1.58, -0.2);
  return [finish(g, '#6b4a2b', Part.Body), finish(fl, '#e8e0cc', Part.Body)];
};
/** Yuvarlak kalkan, sol kolda. */
const roundShield = (face: string, rim: string, r = 0.3): Geo[] => [
  disk(r + 0.03, 0.04, -ARM_X - 0.02, 1.05, 0.2, rim, Part.ArmL),
  disk(r, 0.05, -ARM_X - 0.02, 1.05, 0.215, face, Part.ArmL),
  sphere(0.06, -ARM_X - 0.02, 1.05, 0.25, GOLD, Part.ArmL),
];
/** Bizans oval kalkanı: mor zemin, altın kenar ve haç. */
const ovalShield = (): Geo[] => [
  disk(0.33, 0.04, -ARM_X - 0.04, 1.02, 0.2, GOLD, Part.ArmL, 1, 1.6),
  disk(0.3, 0.05, -ARM_X - 0.04, 1.02, 0.215, '#5e2a86', Part.ArmL, 1, 1.6),
  box(0.06, 0.7, 0.02, -ARM_X - 0.04, 1.02, 0.25, GOLD, Part.ArmL),
  box(0.4, 0.06, 0.02, -ARM_X - 0.04, 1.15, 0.25, GOLD, Part.ArmL),
];
/** Çelik Zırh teknolojisi: parlak çelik göğüslük, omuzluk ve altın kenar. */
const steelPlate = (): Geo[] => [
  box(0.55, 0.36, 0.34, 0, 1.26, 0, BRIGHT_STEEL, Part.Body),
  box(0.56, 0.04, 0.35, 0, 1.43, 0, GOLD, Part.Body),
  box(0.12, 0.2, 0.3, 0, 1.26, 0.02, '#e4e8ec', Part.Body),
  box(0.18, 0.12, 0.2, -ARM_X, SHOULDER_Y - 0.02, 0, BRIGHT_STEEL, Part.ArmL),
  box(0.18, 0.12, 0.2, ARM_X, SHOULDER_Y - 0.02, 0, BRIGHT_STEEL, Part.ArmR),
];
/** Demir Kalkanlar teknolojisi: kalkana demir çember, göbek ve çapraz kuşak. */
const ironRound = (r: number): Geo[] => [
  disk(r + 0.06, 0.035, -ARM_X - 0.02, 1.05, 0.19, IRON, Part.ArmL),
  box(0.05, r * 1.9, 0.02, -ARM_X - 0.02, 1.05, 0.245, IRON, Part.ArmL),
  box(r * 1.9, 0.05, 0.02, -ARM_X - 0.02, 1.05, 0.245, IRON, Part.ArmL),
  sphere(0.09, -ARM_X - 0.02, 1.05, 0.26, BRIGHT_STEEL, Part.ArmL),
];
const ironOval = (): Geo[] => [
  disk(0.37, 0.035, -ARM_X - 0.04, 1.02, 0.19, IRON, Part.ArmL, 1, 1.6),
  sphere(0.1, -ARM_X - 0.04, 1.05, 0.265, BRIGHT_STEEL, Part.ArmL),
  box(0.42, 0.05, 0.02, -ARM_X - 0.04, 0.78, 0.25, IRON, Part.ArmL),
  box(0.42, 0.05, 0.02, -ARM_X - 0.04, 1.32, 0.25, IRON, Part.ArmL),
];
const pavise = (): Geo[] => [box(0.55, 0.9, 0.05, 0, 1.15, -0.24, '#d8d2c4', Part.Body), box(0.1, 0.9, 0.06, 0, 1.15, -0.245, '#a33a3a', Part.Body), box(0.55, 0.1, 0.06, 0, 1.3, -0.245, '#a33a3a', Part.Body)];

/** Birim türü → model parçaları ve shader ayarları. */
interface ModelSpec {
  parts: Geo[];
  /** Nişan alan birim (okçu, tüfekçi, arbaletli). */
  aims: boolean;
  /** Taşıma pozunda sağ el silahının nişan pozuna göre ek dönüşü (rad). */
  carryR: number;
  /** Taşıma pozunda sol el yayının ek dönüşü (rad). */
  carryL: number;
  /** Yaylı okçu: yan duruş ve ok çekme döngüsü. */
  bow?: boolean;
  /** Dolduran silah: atış döngüsünün bu aralığında silah yeniden nişana kalkar. */
  reload?: [number, number];
}

/** Teknolojiyle değişen türlere eklenen parçalar (zırh / kalkan yükseltmesi). */
function upgradeParts(id: UnitTypeId): Geo[] {
  switch (id) {
    case 'azap':
    case 'yeniceri':
      return steelPlate();
    case 'milis':
      return ironRound(0.27);
    case 'skutatos':
      return ironOval();
    default:
      return [];
  }
}

/** Bu türün teknolojiyle görünüşü değişiyor mu? */
export function hasUpgradeLook(id: UnitTypeId): boolean {
  return id === 'azap' || id === 'yeniceri' || id === 'milis' || id === 'skutatos';
}

function spec(id: UnitTypeId, upgraded = false): ModelSpec {
  const base = baseSpec(id);
  if (upgraded) base.parts.push(...upgradeParts(id));
  return base;
}

function baseSpec(id: UnitTypeId): ModelSpec {
  const OSM_RED = '#b0302a';
  const BYZ_PURPLE = '#5b2f86';
  switch (id) {
    case 'okcu':
      return { parts: [...humanoid({ coat: OSM_RED, skirt: '#8e2621', legs: '#5a3b2a', sash: GOLD }), ...sarik(OSM_RED), ...bow(), ...quiver()], aims: true, carryR: 0, carryL: AIM_ANGLE, bow: true };
    case 'tufekci':
      return { parts: [...humanoid({ coat: OSM_RED, skirt: '#2f3f66', skirtBottom: 0.5, legs: '#2f3f66', sash: GOLD }), ...bork(), ...musket()], aims: true, carryR: -2.55, carryL: 0, reload: [0.72, 0.9] };
    case 'azap':
      return { parts: [...humanoid({ coat: '#8c3a2a', legs: '#6b5540', sleeves: '#d8cdb5', sash: '#d8cdb5' }), ...kulah('#a8322b'), ...spear(), ...roundShield('#8a6a3c', '#5c4128')], aims: false, carryR: 0, carryL: 0 };
    case 'yeniceri':
      return { parts: [...humanoid({ coat: OSM_RED, skirt: OSM_RED, skirtBottom: 0.42, legs: '#2f3f66', sash: GOLD }), ...bork(), ...sword()], aims: false, carryR: 0, carryL: 0 };
    case 'sahi':
      return { parts: [...humanoid({ coat: '#9a3a2c', legs: '#6b5540', sleeves: '#cbb894', sash: '#cbb894' }), ...kulah('#a8322b')], aims: false, carryR: 0, carryL: 0 };
    case 'toksotes':
      return { parts: [...humanoid({ coat: BYZ_PURPLE, legs: '#4a3b30', skirt: '#4a2670', sash: '#8a6a3c' }), ...leatherCap(), ...bow(), ...quiver()], aims: true, carryR: 0, carryL: AIM_ANGLE, bow: true };
    case 'arbaletli':
      return { parts: [...humanoid({ coat: '#8a2f3a', legs: '#d8d2c4', armor: '#7c8086' }), ...kettleHat(), ...crossbow(), ...pavise()], aims: true, carryR: -0.9, carryL: 0, reload: [0.55, 0.8] };
    case 'milis':
      return { parts: [...humanoid({ coat: '#73648c', legs: '#5a4c3e', skirt: '#5f507a', sash: '#a89878' }), ...clothCap('#b9ad94'), ...spear(2.2), ...roundShield('#6a3d8f', '#3e2b1a', 0.27)], aims: false, carryR: 0, carryL: 0 };
    case 'skutatos':
      return { parts: [...humanoid({ coat: BYZ_PURPLE, legs: '#3e3048', skirt: BYZ_PURPLE, armor: '#868a90', sleeves: '#7c8086' }), ...helmet(), ...spear(2.6), ...ovalShield()], aims: false, carryR: 0, carryL: 0 };
    case 'hafifTop':
      return { parts: [...humanoid({ coat: '#8a2f3a', legs: '#4a3b30', sleeves: '#bfb39a', sash: '#a89878' }), ...clothCap('#6a3d8f')], aims: false, carryR: 0, carryL: 0 };
    case 'manganon':
    default:
      return { parts: [...humanoid({ coat: '#6e5a7e', legs: '#5a4c3e', sleeves: '#bfb39a', sash: '#a89878' }), ...clothCap('#bfb39a')], aims: false, carryR: 0, carryL: 0 };
  }
}

/**
 * Shader'a eklenen uzuv dönüşleri. aAnim = (adım fazı, yürüme miktarı, darbe, nişan 0–1).
 * Darbe: 0–1 yakın dövüş savuruşu; −1…−2 aralığı yaylı okçunun atış döngüsü (−1 − ilerleme).
 */
const ANIM_GLSL = /* glsl */ `
attribute float aPart;
attribute vec4 aAnim;
uniform float uCarryR;
uniform float uCarryL;
uniform float uBow;
mat3 rotX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
mat3 rotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
// Çekiş kolunun anahtar pozları (gövde çerçevesinde): x = eğim, y = sapma, z = kol boyu
const vec3 K_ANCHOR = vec3(-1.60, -1.67, 1.14); // kiriş yanakta, tam çekiş
const vec3 K_FOLLOW = vec3(-1.72, -2.55, 0.85); // bırakış: el geriye savrulur
const vec3 K_QUIVER = vec3(-2.48, -2.44, 0.80); // omuzdaki sadaktan ok
const vec3 K_NOCK   = vec3(-1.47, -1.20, 1.20); // oku yaya tak
const vec3 PULL_DIR = vec3(0.0, 0.976, -0.219); // yayın "geri" yönü, dinlenme çerçevesinde
vec3 drawKey(float p) {
  if (p < 0.10) return mix(K_ANCHOR, K_FOLLOW, smoothstep(0.0, 0.10, p));
  if (p < 0.35) return mix(K_FOLLOW, K_QUIVER, smoothstep(0.10, 0.35, p));
  if (p < 0.55) return mix(K_QUIVER, K_NOCK, smoothstep(0.35, 0.55, p));
  return mix(K_NOCK, K_ANCHOR, smoothstep(0.55, 0.85, p));
}
// Uzvun dönüşü: önce el bileğinde (silah taşıma pozu), sonra omuz / kalçada; S = kol boyu ölçeği,
// D = bilekten önce eklenen kayma (kiriş / ok çekişi), Y = yaylı okçunun gövde duruşu
void soldierPose(out mat3 R, out vec3 P, out mat3 R2, out vec3 P2, out float bob, out float S, out vec3 D, out mat3 Y) {
  float sw = sin(aAnim.x) * aAnim.y;
  float strike = aAnim.z >= 0.0 ? sin(aAnim.z * 3.14159) * 1.9 : 0.0;
  float draw = aAnim.z < -0.5 ? clamp(-aAnim.z - 1.0, 0.0, 1.0) : 1.0;
  float aim = aAnim.w;
  R = mat3(1.0); P = vec3(0.0); R2 = mat3(1.0); P2 = vec3(0.0); S = 1.0; D = vec3(0.0); Y = mat3(1.0);
  bob = abs(sin(aAnim.x)) * 0.05 * aAnim.y;
  float bowAim = uBow * aim;
  // Yan duruş: sol omuz hedefe döner (bacaklar ve baş hariç)
  float stance = 0.7 * bowAim;
  if (aPart > 3.5 || aPart < 0.5) Y = rotY(stance);
  if (aPart > 1.5 && aPart < 2.5) { P = vec3(0.0, ${HIP_Y.toFixed(2)}, 0.0); R = rotX(sw * 0.7); }
  else if (aPart > 2.5 && aPart < 3.5) { P = vec3(0.0, ${HIP_Y.toFixed(2)}, 0.0); R = rotX(-sw * 0.7); }
  else if (aPart > 3.5 && aPart < 4.5) {
    P = vec3(${(-ARM_X).toFixed(2)}, ${SHOULDER_Y.toFixed(2)}, 0.0);
    R = rotY(-stance) * rotX(-sw * 0.45 * (1.0 - aim) + aim * ${AIM_ANGLE.toFixed(2)});
  }
  else if (aPart > 4.5 && aPart < 5.5) {
    P = vec3(${ARM_X.toFixed(2)}, ${SHOULDER_Y.toFixed(2)}, 0.0);
    float pitch = sw * 0.45 * (1.0 - aim) + aim * ${AIM_ANGLE.toFixed(2)} - strike;
    if (uBow > 0.5) {
      vec3 k = drawKey(draw);
      R = rotY(k.y * aim) * rotX(mix(sw * 0.45 - strike, k.x, aim));
      S = mix(1.0, k.z, aim);
    } else R = rotX(pitch);
  }
  else if (aPart > 5.5 && aPart < 6.5) {
    P2 = vec3(${ARM_X.toFixed(2)}, ${HAND_Y.toFixed(2)}, 0.05); R2 = rotX(uCarryR * (1.0 - aim));
    P = vec3(${ARM_X.toFixed(2)}, ${SHOULDER_Y.toFixed(2)}, 0.0); R = rotX(sw * 0.45 * (1.0 - aim) + aim * ${AIM_ANGLE.toFixed(2)});
  }
  else if (aPart > 6.5) {
    P2 = vec3(${(-ARM_X).toFixed(2)}, ${HAND_Y.toFixed(2)}, 0.05); R2 = rotX(uCarryL * (1.0 - aim));
    P = vec3(${(-ARM_X).toFixed(2)}, ${SHOULDER_Y.toFixed(2)}, 0.0);
    R = rotY(-stance) * rotX(-sw * 0.45 * (1.0 - aim) + aim * ${AIM_ANGLE.toFixed(2)});
    // Çekiş: kiriş ortası ve ok, el kirişi yakaladıktan sonra yanağa kadar geri gelir
    float pull = draw < 0.55 ? 0.0 : smoothstep(0.55, 0.85, draw) * bowAim * 0.6;
    if (aPart > 8.5) {
      // Ok yalnız kirişe takılıyken: bırakınca kaybolur, sadaktan sonra yeniden belirir
      float nocked = step(0.45, draw) * step(0.5, bowAim);
      D = PULL_DIR * pull;
      S = nocked;
    } else if (aPart > 7.5) {
      D = PULL_DIR * pull;
      S = -1.0; // kiriş: ağırlık konumdan hesaplanır
    }
  }
}
`;

function patch(shader: THREE.WebGLProgramParametersWithUniforms, s: ModelSpec, normals: boolean) {
  shader.uniforms.uCarryR = { value: s.carryR };
  shader.uniforms.uCarryL = { value: s.carryL };
  shader.uniforms.uBow = { value: s.bow ? 1 : 0 };
  shader.vertexShader = ANIM_GLSL + shader.vertexShader;
  const pose = `
       mat3 sR; vec3 sP; mat3 sR2; vec3 sP2; float sBob; float sS; vec3 sD; mat3 sY;
       soldierPose(sR, sP, sR2, sP2, sBob, sS, sD, sY);`;
  // Konum: kiriş/ok kayması → bilek → kol boyu → omuz → gövde duruşu
  const move = `
       {
         vec3 t = transformed;
         if (aPart > 7.5) {
           float wgt = sS < -0.5 ? 1.0 - clamp(length(t - sP2) / 0.6, 0.0, 1.0) : 1.0;
           t += sD * wgt;
           if (sS > -0.5 && sS < 0.5) t = sP2;
         }
         vec3 l = sR2 * (t - sP2) + sP2 - sP;
         if (aPart > 4.5 && aPart < 5.5) l.y *= sS;
         transformed = sY * (sR * l + sP);
         transformed.y += sBob;
       }`;
  if (normals) {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <beginnormal_vertex>',
      `#include <beginnormal_vertex>${pose}
       objectNormal = sY * (sR * (sR2 * objectNormal));`,
    );
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>${move}`);
  } else {
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>${pose}${move}`);
  }
}

export interface SoldierModel {
  mesh: THREE.InstancedMesh;
  anim: THREE.InstancedBufferAttribute;
  aims: boolean;
  bow: boolean;
  reload: [number, number] | null;
}

/** Birim türünün asker modelini, `capacity` örnek kapasiteli InstancedMesh olarak kur. */
export function createSoldierModel(id: UnitTypeId, capacity: number, upgraded = false): SoldierModel {
  const s = spec(id, upgraded);
  const geo = mergeGeometries(s.parts, false)!;
  for (const p of s.parts) p.dispose();
  geo.computeBoundingSphere();
  const anim = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aAnim', anim);

  // Zırhlı varyant biraz metalik: çelik güneşte parlasın
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: upgraded ? 0.6 : 0.85, metalness: upgraded ? 0.25 : 0.05 });
  mat.onBeforeCompile = (sh) => patch(sh, s, true);
  mat.customProgramCacheKey = () => `soldier-${id}`;
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = (sh) => patch(sh, s, false);
  depth.customProgramCacheKey = () => `soldier-depth-${id}`;

  const mesh = new THREE.InstancedMesh(geo, mat, capacity);
  mesh.customDepthMaterial = depth;
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  return { mesh, anim, aims: s.aims, bow: !!s.bow, reload: s.reload ?? null };
}

/** Model üçgen sayısı (bütçe denetimi için). */
export function soldierTriangles(id: UnitTypeId): number {
  const s = spec(id);
  const geo = mergeGeometries(s.parts, false)!;
  const n = geo.getAttribute('position').count / 3;
  geo.dispose();
  return n;
}
