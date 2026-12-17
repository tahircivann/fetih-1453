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
  /** Kırsal yapı türü (yalnız görünüş): yıkık duvar, ev, şapel, kule, ordugâh çiti. */
  style?: 'ruin' | 'house' | 'chapel' | 'tower' | 'palisade';
}

/** Görsel kır ögeleri (sim'i etkilemez; ağaç gövdeleri ayrıca engel ızgarasına işlenir). */
export interface MapTree {
  x: number;
  z: number;
  kind: 'olive' | 'cypress' | 'pine';
  s: number;
}
export interface MapField {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  kind: 'wheat' | 'plowed' | 'fallow';
}
export interface MapPier {
  /** Kıyıdaki başlangıç (x, z); iskele +x yönünde denize uzanır. */
  x: number;
  z: number;
  length: number;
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

export type MapId = 'lykos' | 'pelekanon' | 'halic';

export interface GameMap {
  front?: 'city' | 'field';
  id: MapId;
  name: string;
  /** Kuzeyde surla kapanan şehir var mı (kuşatma haritası). Yoksa iki taraf da açık arazide ordugâh kurar. */
  walledCity: boolean;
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
  /** Deniz kıyısı (x): harita dışındaki dekor arazisi bu x'in ötesinde denize iner. */
  seaX?: number;
  /** Kır dekoru (sursuz haritalar): ağaçlar, tarlalar, iskeleler. */
  trees?: MapTree[];
  fields?: MapField[];
  piers?: MapPier[];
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
    id: 'lykos', name: 'Lykos Vadisi', walledCity: true, width, depth, heights, blocked, losBlocked,
    cover: new Uint8Array(width * depth),
    coverDirX: new Float32Array(width * depth),
    coverDirZ: new Float32Array(width * depth),
    features, riverZ, riverHalfWidth: RIVER_HALF_WIDTH, waterLevel: -0.7,
    points,
  };
  addGroves(map);
  computeCover(map, fences);
  return map;
}

/** Haritalar: menüde seçilir; tarihçe ve taraf görevleri menüde gösterilir. */
export interface MapInfo {
  name: string;
  /** Kısa alt başlık (menü). */
  note: string;
  /** Tarihî arka plan (menüde harita seçilince). */
  story: string;
  /** Taraf kartları: [Osmanlı, Bizans] rol ve görev. */
  sides: [{ role: string; text: string }, { role: string; text: string }];
  create: () => GameMap;
}

export const MAPS: Record<MapId, MapInfo> = {
  lykos: {
    name: 'Lykos Vadisi',
    note: 'nehir, köprüler, Theodosius surları (kuşatma)',
    story: '1453 baharı. II. Mehmed\'in ordusu Konstantinopolis\'in kara surları önünde; Lykos deresinin vadisi iki ordunun arasında.',
    sides: [
      { role: 'Kuşatan taraf', text: 'Vadiyi ele geçir, Şahi Topu ile surda gedik aç, Yeniçeri ile şehre hücum et.' },
      { role: 'Savunan taraf', text: 'Surları ve kapıyı tut, mancınıkla kuşatma hattını dağıt, vadideki noktaları bırakma.' },
    ],
    create: () => createLykosValley(),
  },
  halic: {
    name: 'Haliç Kuşatması',
    note: '1453 · Büyük harita · İkmali kesilen kaynaklar %25 gelir sağlar.',
    story: '22 Nisan 1453. Osmanlı gemilerinin karadan Haliç’e indirilmesiyle Blahernai önündeki savunma hattı üzerindeki baskı artar.',
    sides: [
      { role: 'Kuşatma ordusu', text: 'Batı sırtını tut, kıyıdan ilerle ve sarayın ikmal yollarını kes.' },
      { role: 'Blahernai muhafızları', text: 'Üç geçitten çık, iskeleyi koru ve harabe meydanını geri al.' },
    ],
    create: () => createHalic(),
  },
  pelekanon: {
    name: 'Pelekanon',
    note: '1329 · tepe, köy ve sahil yolu; iki taraf için eşit meydan muharebesi',
    story:
      'Haziran 1329. İmparator III. Andronikos, Orhan Gazi\'nin kuşattığı İznik\'i kurtarmak için İzmit Körfezi kıyısından yürür. ' +
      'Osmanlılar Pelekanon tepelerinde onu karşılar: tepe, köy ve sahil yolu iki ordunun ortasındadır. Surlar yok; zafer, ortadaki üç noktayı tutanındır.',
    sides: [
      { role: 'Orhan Gazi\'nin ordusu', text: 'Tepeyi ve köyü tut, sahil yolunu kes; ortadaki hatta Bizans ordusunu kır.' },
      { role: 'III. Andronikos\'un ordusu', text: 'Sahil yolunu aç, köyü ve tepeyi al; İznik yolunu açmak için Osmanlı hattını yar.' },
    ],
    create: () => createPelekanon(),
  },
};

export function isMapId(v: unknown): v is MapId {
  return typeof v === 'string' && Object.hasOwn(MAPS, v);
}

export function createMap(id: MapId | undefined): GameMap {
  return (MAPS[id ?? 'lykos'] ?? MAPS.lykos).create();
}

/**
 * "Pelekanon" (1329): sursuz meydan muharebesi. Harita z = D/2 çizgisine göre ayna (x, z) → (x, D−z):
 * güneyde Osmanlı, kuzeyde Bizans; yükseklik, engel, çit, kaya ve sancak noktaları iki taraf için aynı.
 * Üç zafer noktası tam orta hatta (iki ordugâha eşit uzaklıkta): batıda tepe, ortada köy, doğuda sahil yolu.
 * Doğu kenarı deniz (geçilmez). Her tarafın arkasında yalnız üç kaynak noktası: savaş ortadaki hatta olur.
 */
export function createPelekanon(seed = 1329): GameMap {
  const width = 128;
  const depth = 128;
  const rng = new Rng(seed);
  const noiseA = makeValueNoise(rng, 8);
  const noiseB = makeValueNoise(rng, 16);
  const mz = (z: number) => depth - z;
  const MID = depth / 2;
  /** Deniz kıyısı (x): ötesi su. */
  const SHORE = 115;

  const rawHeight = (x: number, z: number) => {
    let h = noiseA((x / width) * 8, (z / depth) * 8) * 1.8 + noiseB((x / width) * 16, (z / depth) * 16) * 0.5;
    // Pelekanon tepeleri: batıda orta hat boyunca uzanan sırt (zafer noktası tepesinde)
    const ridge = Math.hypot((x - 14) / 26, (z - MID) / 34);
    if (ridge < 1) h += 5.2 * smooth(1 - ridge);
    // Ordugâh arkalarında hafif yükselti
    const back = Math.min(z, depth - z);
    if (back < 14) h += (1 - back / 14) * 1.2;
    // Doğuda kıyı: sahil yolu düz, sonra kumsal ve deniz
    if (x > 96) h *= Math.max(0.2, 1 - (x - 96) / 14);
    if (x > SHORE - 5) h -= ((x - (SHORE - 5)) / 5) * 1.6;
    return h;
  };
  const heights = new Float32Array((width + 1) * (depth + 1));
  for (let z = 0; z <= depth; z++) {
    for (let x = 0; x <= width; x++) {
      heights[z * (width + 1) + x] = (rawHeight(x, z) + rawHeight(x, mz(z))) / 2;
    }
  }

  const features: MapFeature[] = [];
  const walls: WallObstacle[] = [];
  type Style = NonNullable<WallObstacle['style']>;
  /** Güney yarıya yapı koyar, aynasını kuzeye ekler. */
  const build = (style: Style, minX: number, maxX: number, minZ: number, maxZ: number, height: number) => {
    const w: WallObstacle = { kind: 'wall', minX, maxX, minZ, maxZ, height, style };
    walls.push(w, { ...w, minZ: depth - maxZ, maxZ: depth - minZ });
  };
  const ruin = (minX: number, maxX: number, minZ: number, maxZ: number, height = 2.2) => build('ruin', minX, maxX, minZ, maxZ, height);
  // Pelekanon köyü (orta hat, x≈60): batıda sağlam ev, doğuda çatısı çökmüş ev; meydan ve yollar açık
  build('house', 44, 51, 50, 56, 3.6);
  ruin(66, 73, 55, 56, 2.6);
  ruin(72, 73, 49, 56, 2.4);
  ruin(66, 69, 49, 50, 1.4);
  build('house', 76, 82, 46, 51, 3.2);
  // Köy şapeli (orta hatta, kendi aynası): tuğla bantlı Bizans şapeli, apsisi doğuda
  walls.push({ kind: 'wall', minX: 36, maxX: 42, minZ: 60, maxZ: 68, height: 4.5, style: 'chapel' });
  // Sahilde harap gözetleme kulesi
  build('tower', 106, 109, 50, 53, 5);
  // Çiftlik ambarı ve iskele evi
  build('house', 38, 44, 14, 19, 3.4);
  build('house', 105, 110, 11, 16, 3.2);
  // Ordugâh çiti (alçak taş temel ve kazık): önde yol için açıklık, köşelerde geçit; savunana örtü, baskını yavaşlatır
  build('palisade', 50, 59, 23, 24, 1.6);
  build('palisade', 69, 78, 23, 24, 1.6);
  build('palisade', 44, 45, 6, 16, 1.6);
  build('palisade', 83, 84, 6, 16, 1.6);
  features.push(...walls);

  // Bağ ve bahçe çitleri: ordugâhların önünde ve orta hattın yaklaşık 18 m gerisinde (geri çekilme hattı)
  const fenceHalf: FenceFeature[] = [
    { kind: 'fence', ax: 20, az: 40, bx: 38, bz: 40 },
    { kind: 'fence', ax: 76, az: 38, bx: 94, bz: 38 },
    { kind: 'fence', ax: 44, az: 46, bx: 56, bz: 46 },
    { kind: 'fence', ax: 82, az: 48, bx: 96, bz: 48 },
  ];
  const fences: FenceFeature[] = [];
  // Çit hücreleri az−1 ve az satırlarını kaplar: aynası D−az
  for (const f of fenceHalf) fences.push(f, { ...f, az: mz(f.az), bz: mz(f.bz) });
  features.push(...fences);

  const points = createPelekanonPoints();
  const ROCK_POINT_CLEARANCE = 9;
  for (let i = 0; i < 12; i++) {
    const x = rng.range(8, SHORE - 12);
    const z = rng.range(16, MID - 6);
    const radius = rng.range(1, 2.2);
    if (points.some((p) => Math.hypot(p.x - x, p.z - z) < ROCK_POINT_CLEARANCE + radius || Math.hypot(p.x - x, mz(p.z) - z) < ROCK_POINT_CLEARANCE + radius)) continue;
    if (walls.some((w) => x > w.minX - 4 - radius && x < w.maxX + 4 + radius && z > w.minZ - 4 - radius && z < w.maxZ + 4 + radius)) continue;
    features.push({ kind: 'rock', x, z, radius }, { kind: 'rock', x, z: mz(z), radius });
  }

  // Ağaçlar (güney yarı + aynası): tepe yamacında zeytinlik ve çam, köy ve şapel çevresinde servi, sahil arkasında zeytin.
  // Gövde hücresi geçilmez; yol, nokta, yapı ve bağ sıralarının üstüne konmaz.
  const trees: MapTree[] = [];
  const nearRoad = (x: number, z: number) =>
    points.some((p) => p.links.some((l) => {
      const q = points[l];
      const vx = q.x - p.x, vz = q.z - p.z;
      const t = Math.max(0, Math.min(1, ((x - p.x) * vx + (z - p.z) * vz) / (vx * vx + vz * vz)));
      return Math.hypot(x - (p.x + vx * t), z - (p.z + vz * t)) < 6.5;
    }));
  const treeOk = (x: number, z: number) =>
    z > 3 && z < MID - 2 && x > 1 && x < SHORE - 4 &&
    !points.some((p) => Math.hypot(p.x - x, p.z - z) < 10 || Math.hypot(p.x - x, mz(p.z) - z) < 10) &&
    !walls.some((w) => x > w.minX - 2.5 && x < w.maxX + 2.5 && z > w.minZ - 2.5 && z < w.maxZ + 2.5) &&
    !fenceHalf.some((f) => x > f.ax - 1 && x < f.bx + 1 && Math.abs(z - f.az) < 4.6) &&
    !features.some((f) => f.kind === 'rock' && Math.hypot(f.x - x, f.z - z) < f.radius + 2) &&
    !nearRoad(x, z) && !trees.some((t) => Math.hypot(t.x - x, t.z - z) < 2.6);
  const grove = (kind: MapTree['kind'], x0: number, x1: number, z0: number, z1: number, n: number, s0: number, s1: number) => {
    for (let i = 0; i < n * 4 && n > 0; i++) {
      const x = rng.range(x0, x1);
      const z = rng.range(z0, z1);
      if (!treeOk(x, z)) continue;
      trees.push({ x, z, kind, s: rng.range(s0, s1) });
      n--;
    }
  };
  grove('olive', 3, 16, 28, 52, 16, 0.85, 1.2);
  grove('pine', 1, 7, 44, 61, 7, 0.9, 1.3);
  grove('olive', 76, 96, 6, 16, 9, 0.8, 1.1);
  grove('olive', 100, 112, 30, 44, 7, 0.8, 1.1);
  for (const [x, z] of [[34, 56], [34, 53], [44, 58.5], [53, 50], [53, 53], [63, 52], [85, 54], [12, 20], [16, 18], [47, 14], [101, 9], [70, 30], [56, 30]] as const) {
    if (treeOk(x, z)) trees.push({ x, z, kind: 'cypress', s: rng.range(0.9, 1.25) });
  }
  const allTrees = trees.flatMap((t) => [t, { ...t, z: mz(t.z) }]);
  // Tarlalar ve iskeleler (yalnız görünüş)
  const fieldHalf: MapField[] = [
    { minX: 12, maxX: 36, minZ: 6, maxZ: 18, kind: 'wheat' },
    { minX: 40, maxX: 56, minZ: 26, maxZ: 33, kind: 'wheat' },
    { minX: 66, maxX: 80, minZ: 40, maxZ: 47, kind: 'plowed' },
    { minX: 84, maxX: 104, minZ: 28, maxZ: 35, kind: 'fallow' },
    { minX: 18, maxX: 34, minZ: 44, maxZ: 54, kind: 'plowed' },
  ];
  const fields = fieldHalf.flatMap((f) => [f, { ...f, minZ: mz(f.maxZ), maxZ: mz(f.minZ) }]);
  const piers: MapPier[] = [{ x: SHORE - 3, z: 20, length: 13 }, { x: SHORE - 3, z: mz(20), length: 13 }];

  const WATER = -0.7;
  const blocked = new Uint8Array(width * depth);
  const losBlocked = new Uint8Array(width * depth);
  // Deniz: hücre köşelerinin ortalaması su seviyesinin altındaysa geçilmez
  for (let z = 0; z < depth; z++) {
    for (let x = 0; x < width; x++) {
      const i = (zz: number, xx: number) => heights[zz * (width + 1) + xx];
      const avg = (i(z, x) + i(z, x + 1) + i(z + 1, x) + i(z + 1, x + 1)) / 4;
      if (avg < WATER + 0.15) blocked[z * width + x] = 1;
    }
  }
  for (const w of walls) {
    for (let z = w.minZ; z < w.maxZ; z++) {
      for (let x = w.minX; x < w.maxX; x++) {
        blocked[z * width + x] = 1;
        if (w.height >= LOS_WALL_HEIGHT) losBlocked[z * width + x] = 1;
      }
    }
  }
  for (const f of features) {
    if (f.kind !== 'rock') continue;
    const r = Math.ceil(f.radius);
    for (let gz = Math.floor(f.z) - r; gz <= Math.floor(f.z) + r; gz++) {
      for (let gx = Math.floor(f.x) - r; gx <= Math.floor(f.x) + r; gx++) {
        if (gx < 0 || gz < 0 || gx >= width || gz >= depth) continue;
        const dx = gx + 0.5 - f.x;
        const dz = gz + 0.5 - f.z;
        if (dx * dx + dz * dz <= f.radius * f.radius) blocked[gz * width + gx] = 1;
      }
    }
  }

  // Gövde hücresi: güney ağacının hücresi ve onun ayna hücresi (tam sayı konumda da birebir ayna)
  for (const t of trees) {
    const gx = Math.floor(t.x);
    const gz = Math.floor(t.z);
    blocked[gz * width + gx] = 1;
    blocked[(depth - 1 - gz) * width + gx] = 1;
  }

  const map: GameMap = {
    id: 'pelekanon', name: 'Pelekanon', walledCity: false, width, depth, heights, blocked, losBlocked,
    cover: new Uint8Array(width * depth),
    coverDirX: new Float32Array(width * depth),
    coverDirZ: new Float32Array(width * depth),
    // Dere yok; doğuda deniz (su seviyesinin altındaki zemin)
    features, riverZ: () => -1000, riverHalfWidth: 0, waterLevel: WATER, seaX: SHORE,
    points, trees: allTrees, fields, piers,
  };
  computeCover(map, fences);
  return map;
}

/** Pelekanon sancak noktaları: orta hatta üç zafer noktası, her tarafın arkasında üç kaynak noktası. */
function createPelekanonPoints(): StrategicPoint[] {
  const D = 128;
  const MID = D / 2;
  const defs: [string, PointKind, number, number][] = [
    ['Osmanlı Ordugâhı', 'us', 64, 6], // 0
    ['Bizans Ordugâhı', 'us', 64, D - 6], // 1
    // Orta hat: iki ordugâha eşit uzaklıkta
    ['Pelekanon Tepesi', 'zafer', 20, MID], // 2
    ['Pelekanon Köyü', 'zafer', 60, MID], // 3
    ['Sahil Yolu', 'zafer', 102, MID], // 4
    // Osmanlı arkası
    ['Dakibyza Çiftliği', 'asker', 30, 26], // 5
    ['Kireç Ocağı', 'barut', 62, 36], // 6
    ['Eskihisar İskelesi', 'akce', 100, 26], // 7
    // Bizans arkası (aynası)
    ['Rhitzion Çiftliği', 'asker', 30, D - 26], // 8
    ['Manastır Atölyesi', 'barut', 62, D - 36], // 9
    ['Philokrene İskelesi', 'akce', 100, D - 26], // 10
  ];
  const links: [number, number][] = [
    [0, 5], [0, 6], [0, 7], [5, 2], [6, 3], [7, 4],
    [1, 8], [1, 9], [1, 10], [8, 2], [9, 3], [10, 4],
    [2, 3], [3, 4],
  ];
  const points: StrategicPoint[] = defs.map(([name, kind, x, z], id) => ({ id, name, kind, x, z, links: [] }));
  for (const [a, b] of links) {
    points[a].links.push(b);
    points[b].links.push(a);
  }
  points[0].baseOf = 0;
  points[1].baseOf = 1;
  return points;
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
export function addGroves(map: GameMap) {
  if (map.trees?.length || map.front === 'city') return;
  map.trees = [];
  const centers = map.front === 'field' ? [[15, 41], [110, 53], [41, 28]] : [[15, 42], [86, 50], [44, 34]];
  for (const [cx, cz] of centers) {
    for (const [dx, dz] of [[-3, -2], [0, -3], [3, -1], [2, 3], [-3, 2]]) {
      const x = cx + dx, z = cz + dz;
      const oppositeX = map.width - x, oppositeZ = map.depth - z;
      if (map.blocked[z * map.width + x] || map.blocked[oppositeZ * map.width + oppositeX]) continue;
      map.trees.push({ x, z, kind: 'pine', s: .95 }, { x: oppositeX, z: oppositeZ, kind: 'pine', s: .95 });
    }
  }
}

export function isLowWall(f: WallObstacle) {
  return f.style === 'ruin' || (!f.style && !f.structure && !f.timber && !f.gate && !f.tower &&
    f.height >= 1 && f.height <= 2.6 && Math.min(f.maxX - f.minX, f.maxZ - f.minZ) <= 2);
}

export function isHouse(f: WallObstacle) {
  return f.style === 'house' || f.structure === 'house';
}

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

/** Blahernai önündeki sırtlar ve Haliç. Kuzeyde üç geçitli savunma hattı. */
export function createHalic(seed = 1453): GameMap {
  const width = 224,
    depth = 192,
    seaX = 196;
  const rng = new Rng(seed);
  const noise = makeValueNoise(rng, 16);
  const heights = new Float32Array((width + 1) * (depth + 1));
  const blocked = new Uint8Array(width * depth);
  const losBlocked = new Uint8Array(width * depth);
  const features: MapFeature[] = [];
  const trees: MapTree[] = [];
  const fields: MapField[] = [];
  const points: StrategicPoint[] = [];
  function point(name: string, kind: PointKind, x: number, z: number, baseOf?: number) {
    points.push({ name, kind, x, z, id: points.length, links: [], baseOf });
  }
  point('Osmanlı Ordugâhı', 'us', 100, 12, 0);
  point('Blahernai Sarayı', 'us', 100, 180, 1);
  point('Batı Sırtı', 'zafer', 30, 96);
  point('Harabe Meydanı', 'zafer', 100, 96);
  point('Haliç İskelesi', 'zafer', 176, 96);
  const link = (a: number, b: number) => {
    points[a].links.push(b);
    points[b].links.push(a);
  };
  for (const f of [0, 1]) {
    const z = (v: number) => (f ? depth - v : v);
    const start = points.length;
    point(f ? 'Muhafız Kışlası' : 'Akıncı Kampı', 'asker', 48, z(44));
    point(f ? 'Saray Pazarı' : 'Ordu Pazarı', 'akce', 100, z(40));
    point(f ? 'Liman Deposu' : 'Barut İskelesi', 'barut', 152, z(44));
    point(f ? 'Batı Deposu' : 'Topçu Mevzisi', 'barut', 28, z(70));
    point(f ? 'Bizans Bağları' : 'İleri Karakol', 'asker', 100, z(68));
    point(f ? 'Balıkçı Hanı' : 'Kıyı Pazarı', 'akce', 173, z(70));
    for (let i = 0; i < 3; i++) {
      link(f, start + i);
      link(start + i, start + i + 3);
      link(start + i + 3, 2 + i);
    }
    link(start, start + 1);
    link(start + 1, start + 2);
    for (const [x, v] of [
      [47, 79],
      [66, 45],
      [116, 73],
      [141, 55],
      [156, 80],
      [15, 26],
    ]) {
      fields.push({
        minX: x,
        maxX: x + 14,
        minZ: Math.min(z(v), z(v + 8)),
        maxZ: Math.max(z(v), z(v + 8)),
        kind: x % 2 ? 'wheat' : 'plowed',
      });
    }
  }
  link(2, 3);
  link(3, 4);
  for (let z = 0; z <= depth; z++)
    for (let x = 0; x <= width; x++) {
      const v = Math.min(z, depth - z);
      const hill = Math.max(0, 1 - Math.hypot((x - 26) / 44, (v - 96) / 46));
      const shore = seaX - 3 * Math.cos(v * 0.13);
      const h = hill * 5.7 + noise((x / width) * 16, (v / depth) * 16) * 1.3;
      heights[z * (width + 1) + x] = x > shore - 6 ? Math.max(-3, (shore - x) * 0.25 - 0.8) : h;
      if (x < width && z < depth && x >= Math.floor(shore)) blocked[z * width + x] = 1;
    }
  function structure(w: WallObstacle) {
    features.push(w);
    if (w.open) return;
    for (let x = w.minX; x < w.maxX; x++)
      for (let z = w.minZ; z < w.maxZ; z++) {
        blocked[z * width + x] = 1;
        if (w.height >= LOS_WALL_HEIGHT) losBlocked[z * width + x] = 1;
      }
  }
  // Geçitler üç ikmal yolunun üsse yaklaştığı yerlerde.
  for (let x = 0; x < 192; x += 8) {
    const gate = [64, 96, 128].includes(x);
    const tower = [56, 72, 88, 104, 120, 136].includes(x);
    structure({
      kind: 'wall',
      minX: x,
      maxX: x + 8,
      minZ: tower ? 163 : 164,
      maxZ: tower ? 167 : 166,
      height: tower ? 7 : 5,
      gate,
      postern: gate && x !== 96,
      open: gate,
      tower,
      insideDir: 1,
      owner: 1,
      destructible: true,
    });
  }
  for (const [x, z, w, d, style] of [
    [74, 79, 7, 5, 'house'],
    [110, 83, 7, 5, 'house'],
    [81, 90, 8, 2, 'ruin'],
    [88, 84, 2, 7, 'ruin'],
    [122, 89, 6, 6, 'chapel'],
    [158, 86, 5, 5, 'tower'],
    [182, 68, 6, 5, 'house'],
    [179, 47, 7, 5, 'house'],
    [52, 65, 6, 6, 'tower'],
    [68, 54, 9, 2, 'ruin'],
    [132, 61, 7, 6, 'house'],
    [10, 76, 6, 4, 'ruin'],
  ] as const) {
    for (const v of [z, depth - z - d])
      structure({
        kind: 'wall',
        minX: x,
        maxX: x + w,
        minZ: v,
        maxZ: v + d,
        style,
        height: style === 'ruin' ? 2 : style === 'tower' ? 5 : 3.6,
      });
  }
  const fences: FenceFeature[] = [];
  for (const [x, z] of [
    [15, 88],
    [35, 85],
    [61, 90],
    [102, 86],
    [141, 89],
    [180, 85],
    [113, 58],
    [71, 66],
  ]) {
    for (const v of [z, depth - z]) fences.push({ kind: 'fence', ax: x, az: v, bx: x + 8, bz: v });
  }
  features.push(...fences);
  for (const [cx, cz, n] of [
    [10, 55, 32],
    [56, 81, 20],
    [39, 22, 18],
    [76, 68, 14],
    [128, 43, 20],
    [152, 73, 11],
    [18, 87, 9],
  ]) {
    for (let i = 0; i < n; i++) {
      const x = rng.range(cx - 8, cx + 8),
        z = rng.range(cz - 7, cz + 7);
      if (points.some((p) => Math.hypot(p.x - x, p.z - z) < 9)) continue;
      const v = depth - z;
      const cell = (y: number) => Math.floor(y) * width + Math.floor(x);
      if (blocked[cell(z)] || blocked[cell(v)]) continue;
      const s = rng.range(0.75, 1.3);
      for (const row of [z, v]) {
        trees.push({ x, z: row, kind: cx < 60 ? 'pine' : 'olive', s });
        blocked[cell(row)] = 1;
      }
    }
  }
  const map: GameMap = {
    id: 'halic',
    name: 'Haliç Kuşatması',
    width,
    depth,
    seaX,
    heights,
    blocked,
    losBlocked,
    walledCity: true,
    riverZ: () => -1000,
    riverHalfWidth: 0,
    waterLevel: -0.7,
    features,
    points,
    trees,
    fields,
    piers: [44, 90, 102, 148].map((z) => ({ x: seaX - 6, z, length: 18 })),
    cover: new Uint8Array(width * depth),
    coverDirX: new Float32Array(width * depth),
    coverDirZ: new Float32Array(width * depth),
  };
  computeCover(map, fences);
  return map;
}
