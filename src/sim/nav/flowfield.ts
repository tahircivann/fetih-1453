import type { GameMap } from '../map';

/** 8 yön: dx, dz, maliyet (tamsayı → deterministik). */
const DIRS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 10], [-1, 0, 10], [0, 1, 10], [0, -1, 10],
  [1, 1, 14], [1, -1, 14], [-1, 1, 14], [-1, -1, 14],
];
const INF = 0x7fffffff;
export const NO_DIR = 255;

export interface FlowField {
  targetX: number;
  targetZ: number;
  /** Hedefe tamsayı maliyet (INF = ulaşılamaz). */
  cost: Int32Array;
  /** Her hücre için DIRS indeksi veya NO_DIR. */
  dir: Uint8Array;
}

function canStep(map: GameMap, x: number, z: number, dx: number, dz: number): boolean {
  const nx = x + dx;
  const nz = z + dz;
  const w = map.width;
  if (nx < 0 || nz < 0 || nx >= w || nz >= map.depth) return false;
  if (map.blocked[nz * w + nx]) return false;
  // Çaprazda köşe kesmeyi engelle
  if (dx !== 0 && dz !== 0) {
    if (map.blocked[z * w + nx] || map.blocked[nz * w + x]) return false;
  }
  return true;
}

/**
 * Hücre başına geçilebilir komşu yönleri (bit d = DIRS[d]). Harita engelleri değişene kadar
 * tüm alanlar aynı maskeyi paylaşır; FlowFieldCache.clear() yeniler.
 */
export function stepMasks(map: GameMap): Uint8Array {
  const w = map.width;
  const masks = new Uint8Array(w * map.depth);
  for (let z = 0; z < map.depth; z++) {
    for (let x = 0; x < w; x++) {
      let m = 0;
      for (let d = 0; d < 8; d++) if (canStep(map, x, z, DIRS[d][0], DIRS[d][1])) m |= 1 << d;
      masks[z * w + x] = m;
    }
  }
  return masks;
}

const DIR_DX = DIRS.map((d) => d[0]);
const DIR_DZ = DIRS.map((d) => d[1]);
const DIR_COST = DIRS.map((d) => d[2]);
/** Dial kuyruğu: adım maliyeti en çok 14, dolayısıyla 15 kova halka olarak yeter. */
const BUCKETS = 15;

/**
 * Hedef hücreden tüm haritaya Dijkstra (tamsayı maliyetli kova kuyruğu); ardından her hücre en ucuz
 * komşusunu gösterir. Maliyetler kesin en kısa yol olduğu için sonuç işleme sırasından bağımsızdır (deterministik).
 */
export function buildFlowField(map: GameMap, targetX: number, targetZ: number, masks = stepMasks(map)): FlowField {
  const w = map.width;
  const n = w * map.depth;
  const cost = new Int32Array(n).fill(INF);
  const dir = new Uint8Array(n).fill(NO_DIR);
  const start = targetZ * w + targetX;
  cost[start] = 0;

  // Her kova bir yığın (dizi); halka indeksli
  const buckets: number[][] = Array.from({ length: BUCKETS }, () => []);
  buckets[0].push(start);
  let pending = 1;
  let c = 0;
  while (pending > 0) {
    const b = buckets[c % BUCKETS];
    while (b.length > 0) {
      const idx = b.pop()!;
      pending--;
      if (cost[idx] !== c) continue; // daha ucuza zaten işlendi
      const m = masks[idx];
      for (let d = 0; d < 8; d++) {
        if (!(m & (1 << d))) continue;
        const ni = idx + DIR_DZ[d] * w + DIR_DX[d];
        const nc = c + DIR_COST[d];
        if (nc < cost[ni]) {
          cost[ni] = nc;
          buckets[nc % BUCKETS].push(ni);
          pending++;
        }
      }
    }
    c++;
  }

  for (let idx = 0; idx < n; idx++) {
    if (cost[idx] === INF || idx === start) continue;
    const m = masks[idx];
    let best = cost[idx];
    let bestDir = NO_DIR;
    for (let d = 0; d < 8; d++) {
      if (!(m & (1 << d))) continue;
      const nc = cost[idx + DIR_DZ[d] * w + DIR_DX[d]];
      if (nc < best) {
        best = nc;
        bestDir = d;
      }
    }
    dir[idx] = bestDir;
  }

  return { targetX, targetZ, cost, dir };
}

/** Bir hücredeki akış yönü (normalize). Yön yoksa null. */
export function flowDirection(field: FlowField, map: GameMap, x: number, z: number): [number, number] | null {
  const gx = Math.floor(x);
  const gz = Math.floor(z);
  if (gx < 0 || gz < 0 || gx >= map.width || gz >= map.depth) return null;
  const d = field.dir[gz * map.width + gx];
  if (d === NO_DIR) return null;
  const [dx, dz] = DIRS[d];
  const inv = dx !== 0 && dz !== 0 ? Math.SQRT1_2 : 1;
  return [dx * inv, dz * inv];
}

export function isReachable(field: FlowField, map: GameMap, x: number, z: number): boolean {
  const gx = Math.floor(x);
  const gz = Math.floor(z);
  if (gx < 0 || gz < 0 || gx >= map.width || gz >= map.depth) return false;
  return field.cost[gz * map.width + gx] !== INF;
}

/** Engelli bir noktaya en yakın geçilebilir hücre merkezi (BFS halka araması). */
export function nearestWalkable(map: GameMap, x: number, z: number): [number, number] {
  const gx = Math.max(0, Math.min(map.width - 1, Math.floor(x)));
  const gz = Math.max(0, Math.min(map.depth - 1, Math.floor(z)));
  if (!map.blocked[gz * map.width + gx]) return [x, z];
  for (let r = 1; r < Math.max(map.width, map.depth); r++) {
    let best: [number, number] | null = null;
    let bestD = Infinity;
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const cx = gx + dx;
        const cz = gz + dz;
        if (cx < 0 || cz < 0 || cx >= map.width || cz >= map.depth) continue;
        if (map.blocked[cz * map.width + cx]) continue;
        const px = cx + 0.5;
        const pz = cz + 0.5;
        const d = (px - x) ** 2 + (pz - z) ** 2;
        if (d < bestD) {
          bestD = d;
          best = [px, pz];
        }
      }
    }
    if (best) return best;
  }
  return [x, z];
}

/** Hedef hücreye göre önbellekli flow field'lar (basit LRU). */
export class FlowFieldCache {
  private fields = new Map<number, FlowField>();
  private masks: Uint8Array;
  /** 128 alan ≈ 10 MB; büyük ordularda her takımın hedefi önbellekte kalsın. */
  constructor(private map: GameMap, private limit = 128) {
    this.masks = stepMasks(map);
  }

  /** Harita engelleri değişince (sur yıkıldı, kapı açıldı) tüm alanlar geçersiz. */
  clear() {
    this.fields.clear();
    this.masks = stepMasks(this.map);
  }

  get(targetX: number, targetZ: number): FlowField {
    const key = targetZ * this.map.width + targetX;
    const hit = this.fields.get(key);
    if (hit) {
      this.fields.delete(key);
      this.fields.set(key, hit);
      return hit;
    }
    const field = buildFlowField(this.map, targetX, targetZ, this.masks);
    this.fields.set(key, field);
    if (this.fields.size > this.limit) {
      const oldest = this.fields.keys().next().value as number;
      this.fields.delete(oldest);
    }
    return field;
  }
}
