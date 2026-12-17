import type { GameMap } from '../sim/map';
import { sampleHeight } from '../sim/map';

/**
 * Yalnız görsel zemin bilgisi: harita dışındaki dekor arazisi (yükseklik), yollar ve şehir alanı.
 * Sim'i etkilemez; render modülleri (arazi, su, bitki, dekor) ortak kullanır.
 */

/** Dekor arazisinin harita dışına taşma payı (m). */
export const SKIRT = 150;

const WALL_Z = 101;
export const DECK_Y = 0.62;

/** Surların önündeki sığ hendek, geçitlerin önünde kesilir. */
export function trenchDepth(map: GameMap, x: number, z: number) {
  if (map.front || !map.walledCity) return 0;
  const line = map.id === 'halic' ? 164 : 100;
  const d = Math.abs(z - line + 8);
  if (d > 2 || x < 5 || x > (map.seaX ?? map.width) - 5) return 0;
  return map.features.some(f => f.kind === 'wall' && f.gate && x > f.minX-5 && x < f.maxX+5)
    ? 0 : d === 0 ? .86 : d === 1 ? .42 : -.16;
}

export function renderMap(source: GameMap): GameMap {
  const heights = source.heights.slice();
  if (source.walledCity && !source.front) {
    const center = source.id === 'halic' ? 156 : 92;
    for (let z = center - 2; z <= center + 2; z++)
      for (let x = 0; x <= source.width; x++)
        heights[z * (source.width + 1) + x] -= trenchDepth(source, x, z);
  }
  for (const b of source.features) {
    if (b.kind !== 'bridge') continue;
    for (let z = b.minZ - 3; z <= b.maxZ + 3; z++) {
      for (let x = b.minX; x <= b.maxX; x++) {
        const i = z * (source.width + 1) + x;
        const t = Math.max(b.minZ - z, z - b.maxZ, 0) / 4;
        heights[i] = DECK_Y + (heights[i] - DECK_Y) * t;
      }
    }
  }
  return { ...source, heights };
}

function hash2(x: number, z: number): number {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Deterministik yumuşak değer gürültüsü (0..1). */
export function vnoise(x: number, z: number): number {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const tx = x - x0;
  const tz = z - z0;
  const sx = tx * tx * (3 - 2 * tx);
  const sz = tz * tz * (3 - 2 * tz);
  const a = hash2(x0, z0);
  const b = hash2(x0 + 1, z0);
  const c = hash2(x0, z0 + 1);
  const d = hash2(x0 + 1, z0 + 1);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}

/** Harita içinde sim yüksekliği, dışında tepeler ve dereyi sürdüren dekor arazisi. */
export function groundHeight(map: GameMap, x: number, z: number): number {
  if (x >= 0 && x <= map.width && z >= 0 && z <= map.depth) return sampleHeight(map, x, z);
  const cx = Math.min(map.width, Math.max(0, x));
  const cz = Math.min(map.depth, Math.max(0, z));
  const edge = sampleHeight(map, cx, cz);
  const out = Math.hypot(x - cx, z - cz);
  const t = Math.min(1, out / 40);
  const hills = vnoise(x * 0.03, z * 0.03) * 9 + vnoise(x * 0.09, z * 0.09) * 2.5 + out * 0.05;
  // Şehrin arkası (kuzey) düz kalsın: dekor evler oturacak
  const flat = z > map.depth ? 0.25 : 1;
  let h = edge * (1 - t) + hills * flat * t;
  // Deniz kıyısı: kıyının ötesinde dekor arazisi de denize iner
  if (map.seaX !== undefined && x > map.seaX - 2) h = Math.min(h, map.waterLevel - 0.6 - Math.min(6, (x - map.seaX) * 0.08));
  const dRiver = Math.abs(z - map.riverZ(x));
  if (x < 0 || x > map.width) {
    h *= Math.min(1, 0.25 + dRiver / 30);
    if (dRiver < map.riverHalfWidth + 1.5) {
      const k = Math.max(0, (dRiver - map.riverHalfWidth) / 1.5);
      h = h * k - 1.6 * (1 - k);
    }
  }
  return h;
}

export function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}

export interface RoadSegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

/** Vadinin ana yolları. Köprü, kapı ve sancaklar sabit, aralarındaki kıvrımlar kübik Bézier. */
export function roadSegments(map: GameMap): RoadSegment[] {
  const out: RoadSegment[] = [];
  type XY = [number, number];
  const point = (id: number): XY => [map.points[id].x, map.points[id].z];
  const path = (start: XY) => {
    let [ax, az] = start;
    function line([bx, bz]: XY) {
      if (ax !== bx || az !== bz) out.push({ ax, az, bx, bz });
      ax = bx;
      az = bz;
      return route;
    }
    function curve([x1, z1]: XY, [x2, z2]: XY, [x3, z3]: XY) {
      const x0 = ax, z0 = az;
      const length = Math.hypot(x1-x0,z1-z0) + Math.hypot(x2-x1,z2-z1) + Math.hypot(x3-x2,z3-z2);
      const n = Math.max(4, Math.ceil(length / 2));
      for (let i = 1; i <= n; i++) {
        const t = i / n, u = 1 - t;
        const a = u*u*u, b = 3*u*u*t, c = 3*u*t*t, d = t*t*t;
        line([a*x0+b*x1+c*x2+d*x3, a*z0+b*z1+c*z2+d*z3]);
      }
      return route;
    }
    const route = { line, curve };
    return route;
  };

  if (map.front === 'city') {
    for (const x of [20,42,64,86,108]) path([x,-8]).line([x,138]);
    for (const z of [24,44,64,84,104]) path([-8,z]).line([136,z]);
    return out;
  }
  if (map.front === 'field') {
    // Ova patikaları harman yerinde buluşur, diğer yarıda aynı kavisler ters yönde sürer.
    path([64,-16]).line(point(0)).curve([69,20],[60,26],point(4)).curve([65,47],[61,58],point(9));
    path(point(0)).curve([46,8],[28,12],point(3)).curve([25,30],[31,34],point(6)).curve([32,46],[28,50],point(7));
    path(point(0)).curve([76,6],[103,10],point(2)).curve([101,32],[99,34],point(5)).curve([93,52],[94,55],[96,64]);
    path(point(4)).curve([55,39],[46,42],point(6));
    path(point(4)).curve([74,41],[84,43],point(5));
    path(point(7)).curve([32,61],[39,67],point(9));
    path(point(7)).line([32,64]);
    for (const r of out.slice()) out.push({ax:128-r.ax,az:128-r.az,bx:128-r.bx,bz:128-r.bz});
    return out;
  }

  if (!map.walledCity || map.id === 'halic') {
    // Kır haritası: yollar noktalar arasında hafif kıvrılır, ordugâhlar harita dışına yol açar
    for (const p of map.points) {
      for (const id of p.links) {
        if (id < p.id) continue;
        const q = map.points[id];
        if (map.id === 'halic' && p.baseOf !== undefined) {
          // Ana yollar kapıların merkezlerinden geçer.
          const gateX = p.x + 32 * Math.sign(q.x - p.x);
          const gateZ = p.baseOf ? 165 : 27;
          out.push({ ax: p.x, az: p.z, bx: gateX, bz: gateZ },
            { ax: gateX, az: gateZ, bx: q.x, bz: q.z });
          continue;
        }
        const len = Math.hypot(q.x - p.x, q.z - p.z);
        const nx = -(q.z - p.z) / len;
        const nz = (q.x - p.x) / len;
        const amp = Math.min(3.2, len * 0.07) * (((p.id * 7 + id * 13) % 3) - 1 || 0.7);
        const n = Math.max(2, Math.ceil(len / 5));
        let px = p.x;
        let pz = p.z;
        for (let i = 1; i <= n; i++) {
          const t = i / n;
          const off = Math.sin(t * Math.PI) * amp + Math.sin(t * Math.PI * 2) * amp * 0.25;
          const x = p.x + (q.x - p.x) * t + nx * off;
          const z = p.z + (q.z - p.z) * t + nz * off;
          out.push({ ax: px, az: pz, bx: x, bz: z });
          px = x;
          pz = z;
        }
      }
    }
    const b0 = map.points.find((p) => p.baseOf === 0);
    const b1 = map.points.find((p) => p.baseOf === 1);
    if (b0) out.push({ ax: b0.x, az: b0.z, bx: b0.x + 4, bz: -60 });
    if (b1) out.push({ ax: b1.x, az: b1.z, bx: b1.x - 4, bz: map.depth + 60 });
    return out;
  }

  // Ordugâhtan iki yana ayrılan patikalar kuleden önce dışarı açılır.
  const east = path(point(0)).curve([54, 2], [24, 0], point(3))
    .curve([24, 36], [26, 42], point(6));
  const west = path(point(0)).curve([74, 2], [106, 0], point(2))
    .curve([103, 30], [103, 41], point(5));
  const center = path([68, -60]).line(point(0)).line([64, 18])
    .curve([64, 29], [60, 33], [63, 42]).curve([64, 45], [64, 48], point(4));

  // Girişler tabliyeye ve şehir kapılarına dik bağlanır.
  for (const [lane, id, north, district] of [[east, 7, 11, 14], [center, 9, 12, 1], [west, 8, 10, 13]] as const) {
    const [x] = point(id);
    const bridge = map.features.find(f => f.kind === 'bridge' && x >= f.minX && x <= f.maxX);
    const gate = map.features.find(f => f.kind === 'wall' && f.gate && x >= f.minX && x <= f.maxX);
    if (bridge?.kind !== 'bridge' || gate?.kind !== 'wall') continue;
    const gx = (gate.minX + gate.maxX) / 2;
    const [nx, nz] = point(north);
    lane.curve([x + (id === 8 ? 3 : id === 7 ? -2 : 0), 54], [x, bridge.minZ - 5], [x, bridge.minZ])
      .line([x, bridge.maxZ])
      .curve([x, bridge.maxZ + 6], [nx, nz - 5], point(north))
      .curve([nx, nz + 3], [gx, 95], [gx, 98])
      .line([gx, 104]).curve([gx, 107], [map.points[district].x, 109], point(district));
  }
  // Pazarın güneyindeki tek kavşak iki dükkân sırasını açık bırakır.
  path(point(6)).curve([39, 43], [51, 47], [64, 46.7])
    .curve([77, 46.4], [81, 39], point(5));
  path(point(11)).curve([41, 90], [51, 76], point(12)).curve([77, 76], [88, 90], point(10));
  path(point(14)).curve([42, 112], [49, 116], point(1)).curve([76, 116], [86, 112], point(13));
  return out;
}

/** Yol kenarları bitkiler ve çitler için aynı koridoru tanımlar. */
export function roadAmount(_map: GameMap, roads: RoadSegment[], x: number, z: number): number {
  let d = 2.4;
  for (const r of roads) {
    if (x < Math.min(r.ax, r.bx) - d || x > Math.max(r.ax, r.bx) + d ||
        z < Math.min(r.az, r.bz) - d || z > Math.max(r.az, r.bz) + d) continue;
    d = Math.min(d, segDist(x, z, r.ax, r.az, r.bx, r.bz));
    if (d <= 1.15) return 1;
  }
  return (2.4 - d) / 1.25;
}

/** Şehir içi (sur arkası): taş döşeli alanlar. */
export function isCity(map: GameMap, z: number): boolean {
  if (map.front) return map.front === 'city' || z > map.depth+18;
  return map.walledCity && z > (map.id === 'halic' ? 166 : WALL_Z + 2) && z < map.depth + SKIRT;
}
