import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameMap, MapPier, WallObstacle } from '../sim/map';
import { sampleHeight } from '../sim/map';
import { Rng } from '../sim/rng';
import { applyMasonry } from './masonry';

/**
 * Sursuz haritaların kır yapıları (yalnız görünüş; sim engelleri map.features'tan gelir):
 * yıkık taş duvarlar (kırık üst kenar, moloz, düşmüş kiriş), kiremit çatılı sıvalı köy evleri,
 * tuğla bantlı Bizans şapeli (apsis, yarısı çökmüş kubbe), harap gözetleme kulesi, ordugâh kazık çiti,
 * iskeleler ve kayıklar, ambar önünde saman yığınları.
 * Taş yüzeyler sur örgüsü malzemesiyle (yontma taş + tuğla hatıl) boyanır; parçalar türüne göre tek geometride birleşir.
 */

type Parts = THREE.BufferGeometry[];

function paint(g: THREE.BufferGeometry, color: THREE.ColorRepresentation): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  ng.deleteAttribute('uv');
  const c = new THREE.Color(color);
  const col = new Float32Array(ng.attributes.position.count * 3);
  for (let i = 0; i < col.length; i += 3) c.toArray(col, i);
  ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return ng;
}

/** Dünya koordinatında yerleştir: (x, y, z) konum, ry dönüş, eğim (rx, rz). */
function put(g: THREE.BufferGeometry, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0): THREE.BufferGeometry {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
    new THREE.Vector3(1, 1, 1),
  );
  return g.applyMatrix4(m);
}

const STONE = ['#c9bb9c', '#bcae90', '#d3c5a6', '#b4a585'];
const PLASTER = ['#e4d8bf', '#d8c7a4', '#ece2cd', '#d2bc98'];
const ROOF = ['#a4532f', '#b05f37', '#974a2b'];

function footBase(map: GameMap, f: WallObstacle) {
  return Math.min(
    sampleHeight(map, f.minX, f.minZ),
    sampleHeight(map, f.maxX, f.maxZ),
    sampleHeight(map, f.minX, f.maxZ),
    sampleHeight(map, f.maxX, f.minZ),
  );
}

/** Yıkık duvar: uzun eksen boyunca sütunlar, üst kenar kırık; dipte moloz, yanda düşmüş kiriş. */
function ruinWall(map: GameMap, f: WallObstacle, rng: Rng, stone: Parts, plain: Parts) {
  const w = f.maxX - f.minX;
  const d = f.maxZ - f.minZ;
  const alongX = w >= d;
  const L = Math.max(w, d);
  const T = Math.min(w, d) * 0.82;
  const y0 = footBase(map, f) - 0.6;
  const H = f.height + 0.6;
  let t = 0;
  // Kırık üst kenar: iki yumuşak tepe + gürültü, uçlar alçak
  const p1 = rng.range(0.15, 0.45);
  const p2 = rng.range(0.55, 0.9);
  while (t < L - 0.05) {
    const seg = Math.min(L - t, rng.range(0.45, 0.95));
    const u = (t + seg / 2) / L;
    const peak = Math.max(Math.exp(-((u - p1) ** 2) / 0.03), 0.85 * Math.exp(-((u - p2) ** 2) / 0.02));
    const h = H * (0.42 + 0.58 * peak) * rng.range(0.86, 1.04);
    const cx = alongX ? f.minX + t + seg / 2 : (f.minX + f.maxX) / 2;
    const cz = alongX ? (f.minZ + f.maxZ) / 2 : f.minZ + t + seg / 2;
    const g = new THREE.BoxGeometry(alongX ? seg + 0.02 : T, h, alongX ? T : seg + 0.02);
    stone.push(paint(put(g, cx, y0 + h / 2, cz), STONE[rng.int(0, STONE.length)]));
    // Üstte yerinden oynamış tek taşlar
    if (rng.next() < 0.35) {
      const s = rng.range(0.25, 0.45);
      stone.push(paint(put(new THREE.BoxGeometry(s * 1.4, s, s), cx + rng.range(-0.1, 0.1), y0 + h + s / 2 - 0.05, cz, rng.range(0, 3)), STONE[rng.int(0, STONE.length)]));
    }
    t += seg;
  }
  rubble(map, f, rng, stone, alongX, L);
  if (rng.next() < 0.7) {
    // Çökmüş çatıdan kalan kiriş: bir ucu duvarda, öbürü yerde
    const len = rng.range(2.4, 3.4);
    const ox = alongX ? f.minX + rng.range(1, w - 1) : f.maxX + 0.6;
    const oz = alongX ? f.maxZ + 0.6 : f.minZ + rng.range(1, d - 1);
    const ry = alongX ? rng.range(-0.4, 0.4) : Math.PI / 2 + rng.range(-0.4, 0.4);
    plain.push(paint(put(new THREE.BoxGeometry(0.18, 0.18, len), ox, sampleHeight(map, ox, oz) + 0.55, oz, ry, 0.42), '#4f3a28'));
  }
}

/** Duvar dibinde dökülmüş taşlar (iki yanda). */
function rubble(map: GameMap, f: WallObstacle, rng: Rng, stone: Parts, alongX: boolean, L: number) {
  const n = Math.round(L * 1.4);
  for (let i = 0; i < n; i++) {
    const side = rng.next() < 0.5 ? -1 : 1;
    const along = rng.range(0, L);
    const off = rng.range(0.3, 1.3) * side;
    const x = alongX ? f.minX + along : (side < 0 ? f.minX : f.maxX) + off * 0.6;
    const z = alongX ? (side < 0 ? f.minZ : f.maxZ) + off * 0.6 : f.minZ + along;
    const s = rng.range(0.14, 0.34);
    const g = new THREE.DodecahedronGeometry(s, 0);
    g.scale(1.3, 0.7, 1);
    stone.push(paint(put(g, x, sampleHeight(map, x, z) + s * 0.3, z, rng.range(0, 6), rng.range(0, 1)), STONE[rng.int(0, STONE.length)]));
  }
}

/** Kiremit çatılı, sıvalı köy evi: taş temel, köşe taşları, kapı ve kemerli pencereler, baca. */
export function villageHouse(map: GameMap, f: WallObstacle, seed: number) {
  const parts: Parts = [];
  if (f.style === 'house') house(map, f, new Rng(seed), parts, parts);
  else ruinWall(map, f, new Rng(seed), parts, parts);
  const geo = mergeGeometries(parts)!;
  geo.translate(-(f.minX + f.maxX) / 2, -footBase(map, f), -(f.minZ + f.maxZ) / 2);
  geo.computeVertexNormals();
  return geo;
}

function house(map: GameMap, f: WallObstacle, rng: Rng, stone: Parts, plain: Parts) {
  const w = f.maxX - f.minX;
  const d = f.maxZ - f.minZ;
  const cx = (f.minX + f.maxX) / 2;
  const cz = (f.minZ + f.maxZ) / 2;
  const y0 = footBase(map, f);
  const H = f.height;
  const plaster = PLASTER[rng.int(0, PLASTER.length)];
  // Taş temel (zemine gömülü) ve sıvalı gövde
  stone.push(paint(put(new THREE.BoxGeometry(w + 0.12, 1.2, d + 0.12), cx, y0 - 0.1, cz), '#b3a589'));
  plain.push(paint(put(new THREE.BoxGeometry(w, H - 0.5, d), cx, y0 + 0.5 + (H - 0.5) / 2, cz), plaster));
  // Köşe taşları (dönüşümlü)
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    for (let y = 0.5, i = 0; y < H - 0.2; y += 0.42, i++) {
      const a = i % 2 ? 0.55 : 0.3;
      const b = i % 2 ? 0.3 : 0.55;
      stone.push(paint(put(new THREE.BoxGeometry(a, 0.36, b), cx + sx * (w / 2 - a / 2 + 0.03), y0 + y + 0.18, cz + sz * (d / 2 - b / 2 + 0.03)), '#c2b292'));
    }
  }
  // Uzun cephe yönü; kapı orta hatta bakar (köye doğru)
  const alongX = w >= d;
  const L = alongX ? w : d;
  const S = alongX ? d : w;
  const toMid = Math.sign(map.depth / 2 - cz) || 1;
  const frontSign = alongX ? toMid : Math.sign(map.width / 2 - cx) || 1;
  const facade = (off: number, y: number, ww: number, hh: number, color: string, depth = 0.08) => {
    const g = new THREE.BoxGeometry(alongX ? ww : depth, hh, alongX ? depth : ww);
    const fx = alongX ? cx + off : cx + frontSign * (S / 2 + depth / 2 - 0.02);
    const fz = alongX ? cz + frontSign * (S / 2 + depth / 2 - 0.02) : cz + off;
    plain.push(paint(put(g, fx, y, fz), color));
  };
  const backFacade = (off: number, y: number, ww: number, hh: number, color: string) => {
    const g = new THREE.BoxGeometry(alongX ? ww : 0.08, hh, alongX ? 0.08 : ww);
    const fx = alongX ? cx + off : cx - frontSign * (S / 2 + 0.02);
    const fz = alongX ? cz - frontSign * (S / 2 + 0.02) : cz + off;
    plain.push(paint(put(g, fx, y, fz), color));
  };
  // Kapı (ahşap, taş söve) ve pencereler (kepenkli)
  const doorOff = rng.range(-L * 0.2, L * 0.2);
  facade(doorOff, y0 + 1.15, 1.3, 2.1, '#bfae8c', 0.1);
  facade(doorOff, y0 + 1.1, 1.0, 1.9, '#4e3523', 0.14);
  for (const off of [-L * 0.33, L * 0.33]) {
    if (Math.abs(off - doorOff) < 1.4) continue;
    facade(off, y0 + H * 0.62, 0.85, 0.95, '#2d2420', 0.1);
    facade(off - 0.62, y0 + H * 0.62, 0.36, 1.0, '#5d6b4a', 0.12);
    facade(off + 0.62, y0 + H * 0.62, 0.36, 1.0, '#5d6b4a', 0.12);
  }
  backFacade(rng.range(-L * 0.25, L * 0.25), y0 + H * 0.62, 0.7, 0.8, '#2d2420');
  // Saçak kirişi ve iki eğimli kiremit çatı (uzun eksen boyunca mahya)
  const top = y0 + H;
  plain.push(paint(put(new THREE.BoxGeometry(w + 0.5, 0.16, d + 0.5), cx, top, cz), '#5b3e2b'));
  const rise = S * 0.32;
  const ov = 0.45;
  const a = L / 2 + ov;
  const b = S / 2 + ov;
  const v = alongX
    ? [-a, 0, b, a, 0, b, a, 0, -b, -a, 0, -b, -a, rise, 0, a, rise, 0]
    : [b, 0, -a, b, 0, a, -b, 0, a, -b, 0, -a, 0, rise, -a, 0, rise, a];
  const roof = new THREE.BufferGeometry();
  roof.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  roof.setIndex(alongX ? [0, 1, 5, 0, 5, 4, 2, 3, 4, 2, 4, 5, 1, 2, 5, 3, 0, 4] : [0, 1, 5, 0, 5, 4, 2, 3, 4, 2, 4, 5, 1, 2, 5, 3, 0, 4]);
  roof.computeVertexNormals();
  const roofCol = ROOF[rng.int(0, ROOF.length)];
  plain.push(paint(put(roof, cx, top + 0.08, cz), roofCol));
  // Kiremit sıraları: çatı yüzeyinde ince çizgiler
  for (let i = 1; i < 5; i++) {
    const k = i / 5;
    const g = new THREE.BoxGeometry(alongX ? L + ov * 2 : 0.06, 0.05, alongX ? 0.06 : L + ov * 2);
    for (const side of [-1, 1]) {
      const off = side * b * (1 - k);
      plain.push(paint(put(g.clone(), alongX ? cx : cx + off, top + 0.1 + rise * k, alongX ? cz + off : cz), '#7e3a22'));
    }
  }
  // Mahya kiremitleri, baca
  plain.push(paint(put(new THREE.BoxGeometry(alongX ? L + ov * 2 : 0.22, 0.14, alongX ? 0.22 : L + ov * 2), cx, top + rise + 0.12, cz), '#8a4128'));
  const chx = alongX ? cx + L * 0.28 : cx - S * 0.15;
  const chz = alongX ? cz - S * 0.15 : cz + L * 0.28;
  stone.push(paint(put(new THREE.BoxGeometry(0.55, rise + 1, 0.55), chx, top + rise * 0.55 + 0.4, chz), '#b8a98a'));
  plain.push(paint(put(new THREE.BoxGeometry(0.7, 0.14, 0.7), chx, top + rise + 0.95, chz), '#6f4a34'));
}

/** Bizans şapeli: tuğla bantlı taş gövde, doğuda yarım daire apsis, kasnak üstünde yarısı çökmüş kubbe. */
function chapel(map: GameMap, f: WallObstacle, rng: Rng, stone: Parts, plain: Parts) {
  const w = f.maxX - f.minX;
  const d = f.maxZ - f.minZ;
  const cx = (f.minX + f.maxX) / 2;
  const cz = (f.minZ + f.maxZ) / 2;
  const y0 = footBase(map, f) - 0.4;
  const H = f.height + 0.4;
  const T = 0.6;
  const wall = (x: number, z: number, ww: number, dd: number, h: number) =>
    stone.push(paint(put(new THREE.BoxGeometry(ww, h, dd), x, y0 + h / 2, z), STONE[rng.int(0, STONE.length)]));
  // Nef: uzun eksen z; batı (−x) cephesi kapılı, doğu (+x) apsis. Kuzey duvarın üstü kırık.
  const nefW = w - 1.6;
  wall(cx - w / 2 + T / 2 + 0.8, cz, T, d, H); // batı
  wall(cx + nefW / 2 - T / 2, cz - d / 2 + 1.3, T, 2.6, H); // doğu (apsis yanları)
  wall(cx + nefW / 2 - T / 2, cz + d / 2 - 1.3, T, 2.6, H);
  wall(cx - 0.8 + 0.8, cz - d / 2 + T / 2, nefW, T, H); // güney
  for (let x = -nefW / 2, i = 0; x < nefW / 2 - 0.05; x += 0.9, i++) {
    // Kuzey duvar: yer yer yıkık
    const h = H * (i === 2 || i === 3 ? rng.range(0.45, 0.6) : rng.range(0.85, 1));
    stone.push(paint(put(new THREE.BoxGeometry(0.92, h, T), cx + x + 0.45, y0 + h / 2, cz + d / 2 - T / 2), STONE[rng.int(0, STONE.length)]));
  }
  // Apsis: doğu duvarına bitişik yarım silindir ve yarım kubbe
  const ar = 1.25;
  const apse = new THREE.CylinderGeometry(ar, ar, H * 0.78, 14, 1, true, 0, Math.PI);
  stone.push(paint(put(apse, cx + nefW / 2, y0 + H * 0.39, cz), '#c4b596'));
  const semi = new THREE.SphereGeometry(ar, 14, 6, 0, Math.PI, 0, Math.PI / 2);
  plain.push(paint(put(semi, cx + nefW / 2, y0 + H * 0.78, cz), '#a85d3a'));
  // Kemerli pencereler ve kapı (koyu boşluklar)
  const dark = '#2a2220';
  for (const z of [cz - d * 0.22, cz + d * 0.22]) plain.push(paint(put(new THREE.BoxGeometry(0.1, 1.1, 0.5), cx - w / 2 + 0.8 - 0.02, y0 + H * 0.62, z), dark));
  plain.push(paint(put(new THREE.BoxGeometry(0.1, 2.0, 1.1), cx - w / 2 + 0.8 - 0.04, y0 + 1.4, cz), dark));
  plain.push(paint(put(new THREE.BoxGeometry(0.14, 0.25, 1.5), cx - w / 2 + 0.75, y0 + 2.5, cz), '#9a5b44'));
  for (const x of [-nefW * 0.25, nefW * 0.2]) plain.push(paint(put(new THREE.BoxGeometry(0.5, 1.0, 0.1), cx + x, y0 + H * 0.66, cz - d / 2 - 0.02), dark));
  // Çatı: güney yarıda kiremit, kuzey yarı çökmüş; ortada kasnak ve yarım kalmış kubbe
  const roof = new THREE.BoxGeometry(nefW + 0.3, 0.14, d / 2 + 0.2);
  plain.push(paint(put(roof, cx, y0 + H + 0.55, cz - d / 4, 0, -0.32), '#a4532f'));
  const drum = new THREE.CylinderGeometry(1.35, 1.45, 1.1, 16);
  stone.push(paint(put(drum, cx, y0 + H + 0.9, cz), '#c9bb9c'));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    plain.push(paint(put(new THREE.BoxGeometry(0.1, 0.55, 0.32), cx + Math.cos(a) * 1.4, y0 + H + 0.95, cz + Math.sin(a) * 1.4, -a), dark));
  }
  const dome = new THREE.SphereGeometry(1.4, 16, 8, Math.PI * 0.35, Math.PI * 1.3, 0, Math.PI / 2);
  plain.push(paint(put(dome, cx, y0 + H + 1.45, cz), '#a85d3a'));
  // Çökmüş kısmın molozu (kuzey dibinde)
  rubble(map, { ...f, minZ: f.maxZ - 0.6 }, rng, stone, true, w);
}

/** Harap gözetleme kulesi: taş gövde, kırık üst, mazgal yarıkları, ahşap kapı. */
function tower(map: GameMap, f: WallObstacle, rng: Rng, stone: Parts, plain: Parts) {
  const w = f.maxX - f.minX;
  const d = f.maxZ - f.minZ;
  const cx = (f.minX + f.maxX) / 2;
  const cz = (f.minZ + f.maxZ) / 2;
  const y0 = footBase(map, f) - 0.5;
  const H = f.height + 0.5;
  stone.push(paint(put(new THREE.BoxGeometry(w + 0.3, 1.1, d + 0.3), cx, y0 + 0.55, cz), '#b0a184'));
  stone.push(paint(put(new THREE.BoxGeometry(w, H * 0.8, d), cx, y0 + H * 0.4, cz), '#c6b899'));
  // Kırık taç: köşelerde farklı yükseklikte dişler
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const h = H * rng.range(0.12, 0.32);
    stone.push(paint(put(new THREE.BoxGeometry(w * 0.42, h, d * 0.42), cx + sx * w * 0.29, y0 + H * 0.8 + h / 2, cz + sz * d * 0.29), STONE[rng.int(0, STONE.length)]));
  }
  for (const y of [H * 0.35, H * 0.6]) {
    plain.push(paint(put(new THREE.BoxGeometry(0.16, 0.7, 0.1), cx, y0 + y, cz - d / 2 - 0.02), '#2a2220'));
    plain.push(paint(put(new THREE.BoxGeometry(0.1, 0.7, 0.16), cx - w / 2 - 0.02, y0 + y, cz), '#2a2220'));
  }
  plain.push(paint(put(new THREE.BoxGeometry(0.1, 1.7, 0.9), cx + w / 2 + 0.03, y0 + 1.35, cz), '#4e3523'));
  rubble(map, f, rng, stone, w >= d, Math.max(w, d) + 1);
}

/** Ordugâh çiti: alçak taş temel üstünde sivri kazıklar ve çapraz destekler. */
function palisade(map: GameMap, f: WallObstacle, rng: Rng, stone: Parts, plain: Parts) {
  const w = f.maxX - f.minX;
  const d = f.maxZ - f.minZ;
  const alongX = w >= d;
  const L = Math.max(w, d);
  const y0 = footBase(map, f);
  const cx = (f.minX + f.maxX) / 2;
  const cz = (f.minZ + f.maxZ) / 2;
  stone.push(paint(put(new THREE.BoxGeometry(alongX ? L : 0.9, 0.8, alongX ? 0.9 : L), cx, y0 + 0.05, cz), '#a99a7e'));
  for (let t = 0.2; t < L - 0.1; t += 0.32) {
    const x = alongX ? f.minX + t : cx + rng.range(-0.06, 0.06);
    const z = alongX ? cz + rng.range(-0.06, 0.06) : f.minZ + t;
    const h = rng.range(1.5, 1.95);
    const lean = rng.range(-0.06, 0.06);
    const shade = new THREE.Color('#6b4b2e').offsetHSL(0, 0, rng.range(-0.05, 0.04));
    plain.push(paint(put(new THREE.CylinderGeometry(0.12, 0.13, h, 6), x, y0 + 0.4 + h / 2, z, 0, alongX ? lean : 0, alongX ? 0 : lean), shade));
    plain.push(paint(put(new THREE.ConeGeometry(0.12, 0.32, 6), x, y0 + 0.4 + h + 0.16, z), shade));
  }
  for (const y of [0.85, 1.5]) {
    plain.push(paint(put(new THREE.BoxGeometry(alongX ? L : 0.1, 0.1, alongX ? 0.1 : L), cx + (alongX ? 0 : 0.16), y0 + y, cz + (alongX ? 0.16 : 0)), '#5a3d25'));
  }
}

/** Ahşap iskele: kazıklar, döşeme, bağlama babaları; yanında iki kayık. */
function pier(map: GameMap, p: MapPier, rng: Rng, plain: Parts) {
  const deckY = map.waterLevel + 0.9;
  for (let x = p.x; x < p.x + p.length; x += 0.45) {
    const tint = new THREE.Color('#7a5634').offsetHSL(0, 0, rng.range(-0.05, 0.03));
    plain.push(paint(put(new THREE.BoxGeometry(0.4, 0.1, 2.2 + rng.range(-0.08, 0.08)), x, deckY, p.z), tint));
  }
  for (let x = p.x + 0.5; x < p.x + p.length; x += 2.4) {
    for (const s of [-1, 1]) plain.push(paint(put(new THREE.CylinderGeometry(0.13, 0.15, 3.2, 6), x, deckY - 1.4, p.z + s * 1.0), '#4e3a28'));
  }
  for (const x of [p.x + p.length * 0.45, p.x + p.length - 0.4]) {
    for (const s of [-1, 1]) plain.push(paint(put(new THREE.CylinderGeometry(0.1, 0.12, 0.45, 6), x, deckY + 0.28, p.z + s * 0.95), '#3c2c1f'));
  }
  // Kayıklar: iskelenin iki yanında
  for (const [ox, oz, ry] of [[p.length * 0.55, 2.6, 0.12], [p.length * 0.85, -2.7, -0.2]] as const) {
    if ((p.z > map.depth / 2) === (oz > 0)) continue;
    boat(p.x + ox, map.waterLevel + 0.05, p.z + oz, Math.PI / 2 + ry, rng, plain);
  }
}

function boat(x: number, y: number, z: number, ry: number, rng: Rng, plain: Parts) {
  const hull = new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
  hull.scale(0.85, 0.55, 2.4);
  const col = new THREE.Color(rng.next() < 0.5 ? '#5c4630' : '#6e5235');
  plain.push(paint(put(hull, x, y + 0.42, z, ry), col));
  const rim = new THREE.TorusGeometry(1, 0.05, 4, 16);
  rim.rotateX(Math.PI / 2);
  rim.scale(0.85, 1, 2.4);
  plain.push(paint(put(rim, x, y + 0.42, z, ry), '#3a2a1c'));
  // Oturaklar, direk ve sarılı yelken
  for (const k of [-0.7, 0.4]) {
    const sx = x + Math.sin(ry) * k;
    const sz = z + Math.cos(ry) * k;
    plain.push(paint(put(new THREE.BoxGeometry(1.4, 0.06, 0.22), sx, y + 0.3, sz, ry), '#8a6a45'));
  }
  plain.push(paint(put(new THREE.CylinderGeometry(0.05, 0.06, 3, 6), x, y + 1.8, z, ry), '#4a3624'));
  plain.push(paint(put(new THREE.CylinderGeometry(0.14, 0.14, 1.6, 6), x, y + 2.7, z, ry, 0, Math.PI / 2), '#d8ccb0'));
}


/** Kadırga: uzun gövde, pruva mahmuzu, iki yanda kürekler, kıç kasarası, kısa direk ve fora edilmiş yelken. */
function galley(map: GameMap, x: number, z: number, ry: number, _rng: Rng, plain: Parts, sail = '#e8dcc0', hullCol = '#4a3524') {
  const y = map.waterLevel + 0.05;
  const hull = new THREE.SphereGeometry(1, 12, 4, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
  hull.scale(1.5, 0.9, 6.5);
  plain.push(paint(put(hull, x, y + 0.75, z, ry), hullCol));
  const deck = new THREE.BoxGeometry(2.3, 0.12, 9.6);
  plain.push(paint(put(deck, x, y + 0.72, z, ry), '#8a6a45'));
  const rim = new THREE.BoxGeometry(0.14, 0.5, 9.4);
  for (const sd of [-1, 1]) plain.push(paint(put(rim.clone(), x + Math.cos(ry) * sd * 1.15, y + 0.95, z - Math.sin(ry) * sd * 1.15, ry), '#3a2a1c'));
  // Kıç kasarası ve pruva mahmuzu
  const lx = (d: number, sd = 0) => [x + Math.sin(ry) * d + Math.cos(ry) * sd, z + Math.cos(ry) * d - Math.sin(ry) * sd] as const;
  const [ax, az] = lx(-3.6);
  plain.push(paint(put(new THREE.BoxGeometry(2.0, 0.9, 2.0), ax, y + 1.25, az, ry), '#5c4630'));
  const [bx, bz] = lx(6.3);
  plain.push(paint(put(new THREE.ConeGeometry(0.22, 2.2, 6), bx, y + 0.95, bz, ry, Math.PI / 2 + 0.1), '#2e2218'));
  // Küreklier
  for (let d = -3; d <= 3.4; d += 0.9) for (const sd of [-1, 1]) {
    const [ox, oz] = lx(d, sd * 1.5);
    plain.push(paint(put(new THREE.BoxGeometry(0.06, 0.05, 1.9), ox, y + 0.55, oz, ry + sd * 0.9, 0, sd * 0.25), '#6e5235'));
  }
  // Direk, seren ve yelken
  const [mx, mz] = lx(0.6);
  plain.push(paint(put(new THREE.CylinderGeometry(0.09, 0.12, 5.4, 6), mx, y + 3.3, mz, ry), '#4a3624'));
  plain.push(paint(put(new THREE.CylinderGeometry(0.06, 0.06, 6.2, 6), mx, y + 4.7, mz, ry, 0, 0.35), '#4a3624'));
  const sailG = new THREE.PlaneGeometry(4.2, 3.1, 1, 1);
  sailG.rotateY(Math.PI / 2);
  const sg = paint(put(sailG, mx, y + 4.1, mz, ry, 0, 0.18), sail);
  plain.push(sg);
  const back = new THREE.PlaneGeometry(4.2, 3.1, 1, 1);
  back.rotateY(-Math.PI / 2);
  plain.push(paint(put(back, mx, y + 4.1, mz, ry, 0, 0.18), sail));
  // Flama
  const [fx, fz] = lx(0.6);
  plain.push(paint(put(new THREE.BoxGeometry(0.04, 0.4, 1.2), fx, y + 6.2, fz, ry), '#b0332a'));
}

/** Açık denizde balıkçı kayıkları, gemiler ve kıyıya yakın kayalıklar; iki yarıda ayna. */
function seascape(map: GameMap, rng: Rng, plain: Parts, stone: Parts) {
  const S = map.seaX!;
  const D = map.depth;
  const place = (fn: (z: number, k: number) => void, zs: number[]) => zs.forEach((z, i) => { fn(z, 1); fn(D - z, -1); void i; });
  // Gemiler: uzak, iki yarıda; Osmanlı tarafı kırmızı, Bizans tarafı mor sancaklı yelken
  const ships: Array<[number, number, number]> = [[S + 26, 18, 0.1], [S + 44, 40, -0.15], [S + 20, 50, 0.05]];
  for (const [x, z, r] of ships) {
    galley(map, x, z, r, rng, plain, '#efe3c6');
    galley(map, x, D - z, Math.PI - r, rng, plain, '#e3d7ee', '#3f3250');
  }
  // Balıkçı kayıkları
  for (const [dx, z] of [[10, 8], [15, 31], [16, 42], [14, 56]] as const) {
    boat(S + dx, map.waterLevel + 0.05, z, rng.range(0, 3), rng, plain);
    boat(S + dx, map.waterLevel + 0.05, D - z, rng.range(0, 3), rng, plain);
  }
  // Kıyı kayalıkları ve sığlıkta taşlar
  place((z) => {
    for (let i = 0; i < 4; i++) {
      const x = S + rng.range(2, 8);
      const zz = z + rng.range(-3, 3);
      const r = rng.range(0.5, 1.2);
      const g = new THREE.DodecahedronGeometry(r, 0);
      g.scale(1.3, 0.8, 1);
      stone.push(paint(put(g, x, map.waterLevel + r * 0.25, zz, rng.range(0, 6)), '#8f8470'));
    }
  }, [6, 24, 34, 52]);
}

/** Ambar önünde saman yığınları ve odun istifi. */
function farmyard(map: GameMap, f: WallObstacle, rng: Rng, plain: Parts) {
  const cx = (f.minX + f.maxX) / 2;
  const fz = Math.sign(map.depth / 2 - (f.minZ + f.maxZ) / 2);
  const z = (fz > 0 ? f.maxZ : f.minZ) + fz * 1.8;
  for (const dx of [-1.6, 1.4]) {
    const x = cx + dx + rng.range(-0.3, 0.3);
    const y = sampleHeight(map, x, z);
    const r = rng.range(0.7, 0.9);
    plain.push(paint(put(new THREE.CylinderGeometry(r, r * 1.05, 1.1, 10), x, y + 0.55, z), '#c7a24c'));
    plain.push(paint(put(new THREE.ConeGeometry(r * 1.05, 0.8, 10), x, y + 1.5, z), '#b89242'));
  }
}

export function createCountryside(map: GameMap): THREE.Group {
  const group = new THREE.Group();
  group.name = 'countryside';
  const rng = new Rng(1329);
  const stone: Parts = [];
  const plain: Parts = [];
  for (const f of map.features) {
    if (f.kind !== 'wall' || !f.style) continue;
    if (f.style === 'ruin') continue;
    else if (f.style === 'house') {
      // Seçilebilir evler WallRenderer içinde çizilir.
      if (f.minZ < 24 || f.maxZ > map.depth - 24) farmyard(map, f, rng, plain);
    } else if (f.style === 'chapel') chapel(map, f, rng, stone, plain);
    else if (f.style === 'tower') tower(map, f, rng, stone, plain);
    else if (f.style === 'palisade') palisade(map, f, rng, stone, plain);
  }
  for (const p of map.piers ?? []) pier(map, p, rng, plain);
  if (map.seaX !== undefined) seascape(map, rng, plain, stone);
  const mesh = (parts: Parts, mat: THREE.Material) => {
    if (!parts.length) return;
    const geo = mergeGeometries(parts)!;
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  };
  mesh(stone, applyMasonry(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93 })));
  mesh(plain, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, flatShading: true }));
  return group;
}
