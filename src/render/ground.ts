import type { GameMap } from '../sim/map';
import { sampleHeight } from '../sim/map';

/**
 * Yalnız görsel zemin bilgisi: harita dışındaki dekor arazisi (yükseklik), yollar ve şehir alanı.
 * Sim'i etkilemez; render modülleri (arazi, su, bitki, dekor) ortak kullanır.
 */

/** Dekor arazisinin harita dışına taşma payı (m). */
export const SKIRT = 150;

const WALL_Z = 101;
const GATE_MIN_X = 55;
const GATE_MAX_X = 69;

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

/** İkmal ağı boyunca toprak yollar (sancak noktalarını birbirine bağlar). */
export function roadSegments(map: GameMap): RoadSegment[] {
  const out: RoadSegment[] = [];
  for (const p of map.points) {
    for (const id of p.links) {
      if (id < p.id) continue;
      const q = map.points[id];
      out.push({ ax: p.x, az: p.z, bx: q.x, bz: q.z });
    }
  }
  // Ordugâhtan harita dışına uzanan yollar
  const base0 = map.points.find((p) => p.baseOf === 0);
  if (base0) out.push({ ax: base0.x, az: base0.z, bx: base0.x + 4, bz: -60 });
  return out;
}

/** Yol yoğunluğu 0..1 (kenarlar yumuşak, hafif kıvrımlı). Surun içinden kapı dışında geçmez. */
export function roadAmount(_map: GameMap, roads: RoadSegment[], x: number, z: number): number {
  if (Math.abs(z - WALL_Z) < 3 && (x < GATE_MIN_X || x > GATE_MAX_X)) return 0;
  const wobble = (vnoise(x * 0.15, z * 0.15) - 0.5) * 1.6;
  let d = Infinity;
  for (const r of roads) d = Math.min(d, segDist(x + wobble, z + wobble * 0.6, r.ax, r.az, r.bx, r.bz));
  return 1 - Math.min(1, Math.max(0, (d - 0.9) / 1.1));
}

/** Şehir içi (sur arkası): taş döşeli alanlar. */
export function isCity(map: GameMap, z: number): boolean {
  return z > WALL_Z + 2 && z < map.depth + SKIRT;
}
