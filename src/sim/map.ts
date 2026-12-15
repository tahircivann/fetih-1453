import { Rng } from './rng';

/** Harita: 1 m'lik hücrelerden oluşan ızgara + yükseklik haritası + engeller. Saf veri, Three.js'e bağımlı değil. */
export interface WallObstacle {
  structure?: 'house' | 'dome' | 'mill' | 'hay' | 'column';
  kind: 'wall';
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
  height: number;
  /** Kuşatma silahıyla yıkılabilir sur parçası. */
  destructible?: boolean;
  tower?: boolean;
  timber?: boolean;
  /** Kulede muhafız bulunduran taraf (kule ayakta oldukça çevresine ok atar). */
  owner?: number;
  /** Yıkıldı (moloz: geçilebilir, hafif örtü). */
  destroyed?: boolean;
  /** Şehir kapısı: sahibi açıp kapatır; kırılınca kalıcı olarak açık kalır. */
  gate?: boolean;
  /** Poterne: surdaki küçük yan kapı (ana kapıyla birlikte açılıp kapanır, daha az dayanır). */
  postern?: boolean;
  /** Kapı açık (geçilebilir). */
  open?: boolean;
  /** Surun iç (şehir) tarafı: +1 = z artan yön, −1 = z azalan yön. */
  insideDir?: number;
}

export interface RockObstacle {
  kind: 'rock';
  x: number;
  z: number;
  radius: number;
}

export interface BridgeObstacle {
  kind: 'bridge';
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

/** Bağ çiti: geçilebilir, hafif örtü. */
export interface FenceFeature {
  kind: 'fence';
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

export type MapFeature = WallObstacle | RockObstacle | BridgeObstacle | FenceFeature;

export type PointKind = 'us' | 'asker' | 'akce' | 'barut' | 'zafer';

/** Sancak noktası (statik tanım). Durumu (sahip, ilerleme) bölge sisteminde tutulur. */
export interface StrategicPoint {
  id: number;
  name: string;
  kind: PointKind;
  x: number;
  z: number;
  /** İkmal ağı komşuları. */
  links: number[];
  /** Üs noktaları için sahip taraf (0 = Osmanlı, 1 = Bizans). */
  baseOf?: number;
  /** Güvenliyken yeni takımların kullanacağı ileri çıkış. */
  forwardExit?: { x: number; z: number };
}

export enum Cover {
  Yok = 0,
  Hafif = 1,
  Agir = 2,
}

/** Görüşü kesen duvar yüksekliği (m). Daha alçak duvarlar ağır örtü verir ama üstünden ateş edilir. */
export const LOS_WALL_HEIGHT = 3;

export interface GameMap {
  front?: 'city' | 'field';
  name: string;
  /** Hücre sayısı (1 hücre = 1 m). */
  width: number;
  depth: number;
  /** Köşe yükseklikleri: (width + 1) * (depth + 1). */
  heights: Float32Array;
  /** 1 = geçilemez hücre. */
  blocked: Uint8Array;
  /** 1 = görüş hattını keser (yüksek sur, kule). */
  losBlocked: Uint8Array;
  /** Hücre örtüsü: Cover.Yok / Hafif / Agir. */
  cover: Uint8Array;
  /** Örtünün koruduğu yön (örtüye doğru birim vektör); 0,0 = her yönden. */
  coverDirX: Float32Array;
  coverDirZ: Float32Array;
  features: MapFeature[];
  points: StrategicPoint[];
  /** Nehir merkez çizgisi: x'e göre z (render için). */
  riverZ: (x: number) => number;
  riverHalfWidth: number;
  waterLevel: number;
}

const RIVER_HALF_WIDTH = 2.6;
const SOUTH_BASE_Z = 12;
const NORTH_BASE_Z = 116;
const RIVER_BASE_Z = (SOUTH_BASE_Z + NORTH_BASE_Z) / 2;
const MARKET = { x: 64, z: 52 };
export const MARKET_STALLS = [-1, 1].map(side => {
  const x = MARKET.x + side * 8;
  return { kind: 'wall', minX: x - 1, maxX: x + 1, minZ: MARKET.z - 3, maxZ: MARKET.z + 3, height: 0.6 } as const;
});

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Tohumlu değer gürültüsü: köşe değerleri RNG'den, arası yumuşak interpolasyon. */
function makeValueNoise(rng: Rng, size: number): (x: number, z: number) => number {
  const grid = new Float32Array((size + 1) * (size + 1));
  for (let i = 0; i < grid.length; i++) grid[i] = rng.next();
  return (x: number, z: number) => {
    const fx = Math.max(0, Math.min(size - 1e-6, x));
    const fz = Math.max(0, Math.min(size - 1e-6, z));
    const x0 = Math.floor(fx);
    const z0 = Math.floor(fz);
    const tx = smooth(fx - x0);
    const tz = smooth(fz - z0);
    const a = grid[z0 * (size + 1) + x0];
    const b = grid[z0 * (size + 1) + x0 + 1];
    const c = grid[(z0 + 1) * (size + 1) + x0];
    const d = grid[(z0 + 1) * (size + 1) + x0 + 1];
    return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
  };
}

/** Prototip haritası: "Lykos Vadisi" — ortadan geçen dere, üç köprü (üç zafer noktası), kuzeyde surla kapanan şehir. */
export function createLykosValley(seed = 1453): GameMap {
  const width = 128;
  const depth = 128;
  const rng = new Rng(seed);
  const noiseA = makeValueNoise(rng, 8);
  const noiseB = makeValueNoise(rng, 16);

  const bridges: BridgeObstacle[] = [
    { kind: 'bridge', minX: 30, maxX: 35, minZ: 0, maxZ: 0 },
    { kind: 'bridge', minX: 92, maxX: 97, minZ: 0, maxZ: 0 },
    // Orta köprü: üçüncü zafer noktası, iki ordugâha da eşit uzaklıkta
    { kind: 'bridge', minX: 61, maxX: 67, minZ: 0, maxZ: 0 },
  ];
  // Köprü merkezlerinde dere tam orta hatta, aralarındaysa kıvrımlı.
  const centers = bridges.map(b => (b.minX + b.maxX) / 2);
  const riverZ = (x: number) => {
    let t = 1;
    for (const cx of centers) t = Math.min(t, Math.abs(cx - x) / 14);
    return RIVER_BASE_Z + t * t * (3 - 2 * t) * (Math.sin(x * 0.06) * 2.5 + Math.sin(x * 0.017 + 1.3) * 1.5);
  };
  for (const b of bridges) {
    const zc = riverZ((b.minX + b.maxX) / 2);
    b.minZ = Math.floor(zc - RIVER_HALF_WIDTH - 2);
    b.maxZ = Math.ceil(zc + RIVER_HALF_WIDTH + 2);
  }
  const onBridge = (x: number, z: number) =>
    bridges.some((b) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ);

  // Yükseklikler
  const heights = new Float32Array((width + 1) * (depth + 1));
  for (let z = 0; z <= depth; z++) {
    for (let x = 0; x <= width; x++) {
      let h = noiseA((x / width) * 8, (z / depth) * 8) * 3.5 + noiseB((x / width) * 16, (z / depth) * 16) * 0.8;
      const dRiver = Math.abs(z - riverZ(x));
      // Dereye doğru vadi
      h *= Math.min(1, 0.25 + dRiver / 30);
      if (!onBridge(x, z)) {
        if (dRiver < RIVER_HALF_WIDTH + 1.5) {
          const t = Math.max(0, (dRiver - RIVER_HALF_WIDTH) / 1.5);
          h = h * t + -1.6 * (1 - t);
        }
      } else {
        h = Math.max(h, 0.4);
      }
      heights[z * (width + 1) + x] = h;
    }
  }

  const features: MapFeature[] = [...bridges];
  const blocked = new Uint8Array(width * depth);

  // Dere: köprüler dışında geçilemez
  for (let z = 0; z < depth; z++) {
    for (let x = 0; x < width; x++) {
      const cx = x + 0.5;
      const cz = z + 0.5;
      if (Math.abs(cz - riverZ(cx)) < RIVER_HALF_WIDTH && !onBridge(cx, cz)) blocked[z * width + x] = 1;
    }
  }

  // Bizans suru: z = 100 hattında, haritayı baştan başa keser; ortada açık kapı, iki yanında kule.
  // 8 m'lik parçalar halinde: her biri kuşatma silahıyla ayrı ayrı yıkılabilir.
  const wallZ = 100;
  const walls: WallObstacle[] = [];
  const segment = (minX: number, maxX: number) =>
    walls.push({ kind: 'wall', minX, maxX, minZ: wallZ, maxZ: wallZ + 2, height: 5, destructible: true, insideDir: 1 });
  // Poterneler: Doğu ve Batı köprülerinin hizasında 4 m'lik yan kapılar (Bizans köprü başlarına kısa yoldan çıkar)
  const posterns: [number, number][] = [
    [31, 35],
    [93, 97],
  ];
  // [from, to] aralığını ~8 m'lik parçalara böler; poterne kenarlarında keser, 4 m'den kısa artığı komşuya katar
  const fill = (from: number, to: number) => {
    const cuts = [from, ...posterns.flat().filter((c) => c > from && c < to), to];
    for (let i = 0; i < cuts.length - 1; i++) {
      const a = cuts[i];
      const b = cuts[i + 1];
      if (posterns.some(([p0, p1]) => p0 === a && p1 === b)) continue;
      for (let x = a; x < b; ) {
        const end = b - (x + 8) < 4 ? b : x + 8;
        segment(x, end);
        x = end;
      }
    }
  };
  fill(70, width);
  fill(0, 54);
  for (const [minX, maxX] of posterns) {
    walls.push({ kind: 'wall', minX, maxX, minZ: wallZ, maxZ: wallZ + 2, height: 5, destructible: true, gate: true, postern: true, open: true, owner: 1, insideDir: 1 });
  }
  walls.push(
    // Kapı kuleleri
    { kind: 'wall', minX: 54, maxX: 58, minZ: wallZ - 1, maxZ: wallZ + 3, height: 7.5, destructible: true, tower: true, owner: 1, insideDir: 1 },
    { kind: 'wall', minX: 66, maxX: 70, minZ: wallZ - 1, maxZ: wallZ + 3, height: 7.5, destructible: true, tower: true, owner: 1, insideDir: 1 },
    // Şehir kapısı: başta açık
    { kind: 'wall', minX: 58, maxX: 66, minZ: wallZ, maxZ: wallZ + 2, height: 5, destructible: true, gate: true, open: true, owner: 1, insideDir: 1 },
  );
  walls.push(
    // Ev kalıntıları (güney)
    { kind: 'wall', minX: 44, maxX: 52, minZ: 30, maxZ: 31, height: 2.2 },
    { kind: 'wall', minX: 44, maxX: 45, minZ: 24, maxZ: 31, height: 2.2 },
    { kind: 'wall', minX: 76, maxX: 86, minZ: 36, maxZ: 37, height: 1.2 },
  );
  // İki dükkân sırası arasında sancak ve köprü yolu açık kalır.
  for (const stall of MARKET_STALLS) walls.push({ ...stall });
  // Ordugâhın önünde ortası ve yanları açık iki ahşap kanat.
  for (const side of [-1, 1]) {
    const x = 64 + side * 11;
    walls.push(
      { kind: 'wall', timber: true, minX: x - 2, maxX: x + 2, minZ: 13, maxZ: 17,
        height: 5, tower: true, destructible: true, owner: 0, insideDir: -1 },
      { kind: 'wall', timber: true, minX: 64 + side * 7 - 2, maxX: 64 + side * 7 + 2,
        minZ: 15, maxZ: 16, height: 1.8 },
      { kind: 'wall', timber: true, minX: x + side - 1, maxX: x + side,
        minZ: 7, maxZ: 13, height: 1.8 },
    );
  }
  features.push(...walls);
  const losBlocked = new Uint8Array(width * depth);
  for (const w of walls) {
    if (w.gate && w.open) continue;
    for (let z = w.minZ; z < w.maxZ; z++) {
      for (let x = w.minX; x < w.maxX; x++) {
        blocked[z * width + x] = 1;
        if (w.height >= LOS_WALL_HEIGHT) losBlocked[z * width + x] = 1;
      }
    }
  }

  // Bağ çitleri (hafif örtü, geçilebilir)
  const fences: FenceFeature[] = [
    { kind: 'fence', ax: 20, az: 40, bx: 38, bz: 40 },
    { kind: 'fence', ax: 58, az: 44, bx: 72, bz: 44 },
    { kind: 'fence', ax: 90, az: 42, bx: 108, bz: 42 },
    { kind: 'fence', ax: 24, az: 58, bx: 42, bz: 58 },
    { kind: 'fence', ax: 56, az: 58, bx: 74, bz: 58 },
    { kind: 'fence', ax: 86, az: 58, bx: 104, bz: 58 },
  ];
  features.push(...fences);

  // Kayalar (sancak noktalarının çevresi açık kalır: üste kaya düşmesin)
  const points = createPoints(riverZ);
  const ROCK_POINT_CLEARANCE = 9;
  for (let i = 0; i < 18; i++) {
    const x = rng.range(8, width - 8);
    const z = rng.range(8, depth - 8);
    const radius = rng.range(1, 2.4);
    if (Math.abs(z - riverZ(x)) < 8 || Math.abs(z - wallZ) < 6 || z < 18) continue;
    if (points.some((p) => Math.hypot(p.x - x, p.z - z) < ROCK_POINT_CLEARANCE + radius)) continue;
    features.push({ kind: 'rock', x, z, radius });
    const r = Math.ceil(radius);
    for (let gz = Math.floor(z) - r; gz <= Math.floor(z) + r; gz++) {
      for (let gx = Math.floor(x) - r; gx <= Math.floor(x) + r; gx++) {
        if (gx < 0 || gz < 0 || gx >= width || gz >= depth) continue;
        const dx = gx + 0.5 - x;
        const dz = gz + 0.5 - z;
        if (dx * dx + dz * dz <= radius * radius) blocked[gz * width + gx] = 1;
      }
    }
  }

  const map: GameMap = {
    name: 'Lykos Vadisi', width, depth, heights, blocked, losBlocked,
    cover: new Uint8Array(width * depth),
    coverDirX: new Float32Array(width * depth),
    coverDirZ: new Float32Array(width * depth),
    features, riverZ, riverHalfWidth: RIVER_HALF_WIDTH, waterLevel: -0.7,
    points,
  };
  computeCover(map, fences);
  return map;
}

/** Lykos Vadisi sancak noktaları ve ikmal ağı. */
function createPoints(riverZ: (x: number) => number): StrategicPoint[] {
  const defs: [string, PointKind, number, number][] = [
    ['Osmanlı Ordugâhı', 'us', 64, SOUTH_BASE_Z], // 0
    ['Bizans Sarayı', 'us', 64, NORTH_BASE_Z], // 1
    ['Değirmen', 'asker', 104, 22], // 2
    ['Çiftlik', 'asker', 24, 28], // 3
    ['Harabe Pazarı', 'akce', MARKET.x, MARKET.z], // 4
    ['Batı Cephaneliği', 'barut', 100, 48], // 5
    ['Doğu Bağları', 'akce', 28, 48], // 6
    // Üç zafer sancağı da iki karargâha eşit uzaklıkta.
    ['Doğu Köprüsü', 'zafer', 32.5, riverZ(32.5)], // 7
    ['Batı Köprüsü', 'zafer', 94.5, riverZ(94.5)], // 8
    ['Orta Köprü', 'zafer', 64, riverZ(64)], // 9
    // Sur önü bayrakları: dere ile sur arasında, köprülerin kuzeyinde
    ['Kuzey Bağları', 'akce', 98, 91], // 10
    ['Manastır', 'barut', 30, 91], // 11
    ['Sur Önü', 'akce', 64, 76], // 12
    ['Batı Mahallesi', 'asker', 96, 112], // 13
    ['Doğu Mahallesi', 'asker', 30, 112], // 14
  ];
  const links: [number, number][] = [
    [0, 2], [0, 3], [0, 4], [2, 5], [3, 6], [4, 5], [4, 6],
    [6, 7], [5, 8], [7, 9], [8, 9], [7, 11], [8, 10],
    [9, 12], [4, 9], [11, 12], [10, 12], [12, 1], [11, 14], [10, 13], [14, 1], [13, 1],
  ];
  const points: StrategicPoint[] = defs.map(([name, kind, x, z], id) => ({ id, name, kind, x, z, links: [] }));
  for (const [a, b] of links) {
    points[a].links.push(b);
    points[b].links.push(a);
  }
  points[0].baseOf = 0;
  points[0].forwardExit = { x: 64, z: 16 };
  points[1].baseOf = 1;
  return points;
}

/**
 * Örtü ızgarası: duvar ya da kayaya komşu geçilebilir hücre = ağır örtü (engelin olduğu yöne karşı);
 * çit hücreleri = hafif örtü (her yönden). Dere hücreleri örtü sayılmaz.
 */
export function computeCover(map: GameMap, fences: FenceFeature[]) {
  const { width, depth, blocked, cover, coverDirX, coverDirZ } = map;
  cover.fill(0);
  coverDirX.fill(0);
  coverDirZ.fill(0);
  const solid = new Uint8Array(width * depth);
  for (const f of map.features) {
    if (f.kind === 'wall' && !f.destroyed && !(f.gate && f.open)) {
      for (let z = f.minZ; z < f.maxZ; z++) for (let x = f.minX; x < f.maxX; x++) solid[z * width + x] = 1;
    } else if (f.kind === 'rock') {
      const r = Math.ceil(f.radius);
      for (let gz = Math.floor(f.z) - r; gz <= Math.floor(f.z) + r; gz++) {
        for (let gx = Math.floor(f.x) - r; gx <= Math.floor(f.x) + r; gx++) {
          if (gx >= 0 && gz >= 0 && gx < width && gz < depth && blocked[gz * width + gx]) solid[gz * width + gx] = 1;
        }
      }
    }
  }
  for (let z = 0; z < depth; z++) {
    for (let x = 0; x < width; x++) {
      const i = z * width + x;
      if (blocked[i]) continue;
      let dx = 0;
      let dz = 0;
      for (let oz = -1; oz <= 1; oz++) {
        for (let ox = -1; ox <= 1; ox++) {
          if (!ox && !oz) continue;
          const nx = x + ox;
          const nz = z + oz;
          if (nx < 0 || nz < 0 || nx >= width || nz >= depth) continue;
          if (solid[nz * width + nx]) {
            dx += ox;
            dz += oz;
          }
        }
      }
      const len = Math.hypot(dx, dz);
      if (len > 0) {
        cover[i] = Cover.Agir;
        coverDirX[i] = dx / len;
        coverDirZ[i] = dz / len;
      }
    }
  }
  // Moloz yığını: hafif örtü
  for (const f of map.features) {
    if (f.kind !== 'wall' || !f.destroyed) continue;
    for (let z = f.minZ; z < f.maxZ; z++) for (let x = f.minX; x < f.maxX; x++) if (!blocked[z * width + x]) cover[z * width + x] = Cover.Hafif;
  }
  for (const f of fences) {
    const steps = Math.ceil(Math.hypot(f.bx - f.ax, f.bz - f.az));
    for (let k = 0; k <= steps; k++) {
      const x = Math.floor(f.ax + ((f.bx - f.ax) * k) / steps);
      const z = Math.floor(f.az + ((f.bz - f.az) * k) / steps);
      for (const oz of [-1, 0]) {
        const i = (z + oz) * width + x;
        if (!blocked[i] && cover[i] === Cover.Yok) cover[i] = Cover.Hafif;
      }
    }
  }
}

/** Örtüyü haritadaki güncel engellere göre yeniden hesaplar (sur yıkılınca). */
export function recomputeCover(map: GameMap) {
  computeCover(map, map.features.filter((f): f is FenceFeature => f.kind === 'fence'));
}

/**
 * Simülasyonun değiştirebileceği harita durumunun kopyası (engeller, örtü, sur parçaları).
 * Yükseklik ve nokta tanımları paylaşılır. Aynı haritayla birden çok simülasyon çalışabilsin diye.
 */
export function cloneMapState(map: GameMap): GameMap {
  return {
    ...map,
    blocked: map.blocked.slice(),
    losBlocked: map.losBlocked.slice(),
    cover: map.cover.slice(),
    coverDirX: map.coverDirX.slice(),
    coverDirZ: map.coverDirZ.slice(),
    features: map.features.map((f) => ({ ...f })),
  };
}

/** Bir hücrenin, verilen yönden gelen ateşe karşı örtüsü. */
export function coverAgainst(map: GameMap, x: number, z: number, fromX: number, fromZ: number): Cover {
  const gx = Math.floor(x);
  const gz = Math.floor(z);
  if (gx < 0 || gz < 0 || gx >= map.width || gz >= map.depth) return Cover.Yok;
  const i = gz * map.width + gx;
  const c = map.cover[i] as Cover;
  if (c !== Cover.Agir) return c;
  const ax = fromX - x;
  const az = fromZ - z;
  const len = Math.hypot(ax, az) || 1;
  // Ateş, örtünün arkasından geliyorsa korumaz
  return (ax * map.coverDirX[i] + az * map.coverDirZ[i]) / len > 0.2 ? Cover.Agir : Cover.Yok;
}

/**
 * Görüş hattı: yalnızca yüksek sur ve kuleler keser.
 * skipA / skipB: uçlardaki bu kadar metre yok sayılır (sur üstündeki asker kendi surunun üstünden görür).
 */
export function hasLineOfSight(map: GameMap, ax: number, az: number, bx: number, bz: number, skipA = 0, skipB = 0): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  const steps = Math.ceil(len / 0.5);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (t * len < skipA || (1 - t) * len < skipB) continue;
    const gx = Math.floor(ax + dx * t);
    const gz = Math.floor(az + dz * t);
    if (gx < 0 || gz < 0 || gx >= map.width || gz >= map.depth) return false;
    if (map.losBlocked[gz * map.width + gx]) return false;
  }
  return true;
}

/**
 * Düz atış yolu: a'dan b'ye giden çizgideki ilk görüş engeli (ayakta sur, kapalı kapı).
 * Engelden hemen önceki açık noktayı döner; yol açıksa (gedik, açık kapı) null.
 */
export function firstObstruction(map: GameMap, ax: number, az: number, bx: number, bz: number): [number, number] | null {
  const dx = bx - ax;
  const dz = bz - az;
  const steps = Math.ceil(Math.hypot(dx, dz) / 0.5);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const gx = Math.floor(ax + dx * t);
    const gz = Math.floor(az + dz * t);
    if (gx < 0 || gz < 0 || gx >= map.width || gz >= map.depth) return null;
    if (map.losBlocked[gz * map.width + gx]) {
      const back = (i - 1) / steps;
      return [ax + dx * back, az + dz * back];
    }
  }
  return null;
}

/** Bilinear yükseklik örnekleme (render ve sim ortak kullanır). */
export function sampleHeight(map: GameMap, x: number, z: number): number {
  const fx = Math.max(0, Math.min(map.width - 1e-6, x));
  const fz = Math.max(0, Math.min(map.depth - 1e-6, z));
  const x0 = Math.floor(fx);
  const z0 = Math.floor(fz);
  const tx = fx - x0;
  const tz = fz - z0;
  const w = map.width + 1;
  const a = map.heights[z0 * w + x0];
  const b = map.heights[z0 * w + x0 + 1];
  const c = map.heights[(z0 + 1) * w + x0];
  const d = map.heights[(z0 + 1) * w + x0 + 1];
  return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
}

export function isBlocked(map: GameMap, x: number, z: number): boolean {
  const gx = Math.floor(x);
  const gz = Math.floor(z);
  if (gx < 0 || gz < 0 || gx >= map.width || gz >= map.depth) return true;
  return map.blocked[gz * map.width + gx] === 1;
}
