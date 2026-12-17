import {
  addGroves,
  computeCover,
  createLykosValley,
  LOS_WALL_HEIGHT,
  type GameMap,
  type WallObstacle,
  type StrategicPoint,
  type PointKind,
} from './map';
import { fronts, type Front } from './campaign';

/** Her sancağın, örtünün ve görüş engelinin merkez etrafında bir eşi var. */
export function createFront(front: Front): GameMap {
  if (front === 'valley') return createLykosValley();
  const city = front === 'city';
  const n = 128;
  const cells = n * n;
  const points: StrategicPoint[] = [];
  const map: GameMap = {
    // Sefer cepheleri Lykos kurallarıyla (gelir, yapay zekâ, ordugâh savunması) oynanır; sur yoksa da "surlu" sayılır
    id: 'lykos',
    walledCity: true,
    front,
    name: fronts[front].name,
    width: n,
    depth: n,
    points,
    features: [],
    blocked: new Uint8Array(cells),
    losBlocked: new Uint8Array(cells),
    heights: new Float32Array((n + 1) ** 2),
    cover: new Uint8Array(cells),
    coverDirX: new Float32Array(cells),
    coverDirZ: new Float32Array(cells),
    riverZ: () => -500,
    riverHalfWidth: 0,
    waterLevel: -5,
  };
  for (let z = 0; z <= n; z++)
    for (let x = 0; x <= n; x++) {
      const a = x - 64,
        b = z - 64;
      map.heights[z * (n + 1) + x] = city
        ? 0.6
        : 1.65 + 0.72 * Math.cos(a * 0.092 + b * 0.064) + 0.55 * Math.cos(b * 0.14 - a * 0.036);
    }

  function point(name: string, kind: PointKind, x: number, z: number) {
    points.push({ id: points.length, name, kind, x, z, links: [] });
  }
  point(city ? 'Gedikli Kapı' : 'Osmanlı Otağı', 'us', 64, 8);
  point(city ? 'Saray Avlusu' : 'Bizans Karargâhı', 'us', 64, 120);
  points[0].baseOf = 0;
  points[1].baseOf = 1;
  const lane = city ? 20 : 26;
  const names = city
    ? ['Lonca', 'Kervansaray', 'Bakırcılar', 'Mahzen', 'Kumaşçılar', 'Darphane', 'Sarnıç', 'Sahaflar', 'Kışla', 'Liman']
    : [
        'Çoban Obası',
        'Bağ Evi',
        'At Pazarı',
        'Erzak Yolu',
        'Han',
        'Kervan Yolu',
        'Kuzey Deposu',
        'Tüccar Hanı',
        'Çiftlik',
        'Köy',
      ];
  point(names[0], 'asker', 128 - lane, 24);
  point(names[1], 'asker', lane, 24);
  point(names[2], 'akce', 64, city ? 44 : 39);
  point(names[3], 'barut', city ? 108 : 97, city ? 44 : 46);
  point(names[4], 'akce', city ? 20 : 33, city ? 44 : 40);
  point(city ? 'Boğa Forumu' : 'Güney Sırtı', 'zafer', city ? 20 : 26, city ? 64 : 57);
  point(city ? 'Altın Meydan' : 'Kuzey Sırtı', 'zafer', city ? 108 : 102, city ? 64 : 71);
  point(city ? 'Konstantin Forumu' : 'Harman Yeri', 'zafer', 64, 64);
  for (const id of [6, 5, 4, 3, 2]) {
    const p = points[id];
    point(names[points.length - 5], p.kind, 128 - p.x, 128 - p.z);
  }
  for (const [a, b] of [
    [0, 2],
    [0, 3],
    [0, 4],
    [2, 5],
    [3, 6],
    [4, 5],
    [4, 6],
    [6, 7],
    [5, 8],
    [4, 9],
    [7, 9],
    [8, 9],
    [1, 13],
    [1, 14],
    [1, 12],
    [13, 10],
    [14, 11],
    [12, 10],
    [12, 11],
    [10, 8],
    [11, 7],
    [12, 9],
  ]) {
    points[a].links.push(b);
    points[b].links.push(a);
  }

  function pair(x: number, z: number, w: number, d: number, height: number, structure?: WallObstacle['structure']) {
    for (const [minX, minZ] of [
      [x, z],
      [n - x - w, n - z - d],
    ]) {
      map.features.push({ kind: 'wall', minX, minZ, maxX: minX + w, maxZ: minZ + d, height, structure });
      for (let i = minX; i < minX + w; i++)
        for (let j = minZ; j < minZ + d; j++) {
          map.blocked[j * n + i] = 1;
          if (height >= LOS_WALL_HEIGHT) map.losBlocked[j * n + i] = 1;
        }
    }
  }
  if (city) {
    // Mese boyunca avlular ve arka sokaklar, iki yanda kubbeli yapılar.
    for (const x of [5, 28, 48, 73, 93, 116]) {
      for (const z of [11, 31, 51]) {
        if (z === 11 && (x === 48 || x === 73)) continue;
        if (z === 31 && (x === 28 || x === 93)) {
          pair(x - 1, z - 2, 10, 10, 7, 'dome');
        } else {
          pair(x, z, 7, 6, 3.8 + ((x + z) % 3) * 0.51, 'house');
          if (x === 5 || x === 116) pair(x, z - 5, 7, 4, 3.2, 'house');
          else pair(x + 8, z + 1, 1, 6, 1.35);
        }
      }
    }
    for (const x of [5, 29, 49, 77, 97, 121]) pair(x, 60, 2, 2, 4.4, 'column');
    for (const x of [31, 76]) pair(x, 15, 7, 1, 1.2);
    for (const x of [10, 74]) pair(x, 38, 5, 1, 1.2);
  } else {
    pair(13, 45, 6, 6, 6, 'mill');
    pair(80, 30, 6, 6, 6, 'mill');
    for (const [x, z] of [
      [48, 23],
      [10, 59],
      [111, 35],
      [74, 47],
      [42, 48],
      [87, 58],
    ])
      pair(x, z, 4, 3, 1.8, 'hay');
    for (const [x, z, w] of [
      [45, 57, 9],
      [7, 31, 9],
      [100, 56, 9],
      [73, 35, 7],
    ])
      pair(x, z, w, 1, 1.25);
    for (const [ax, bx, z] of [
      [33, 50, 32],
      [77, 91, 16],
      [49, 59, 48],
      [74, 84, 54],
      [10, 19, 17],
    ]) {
      map.features.push({ kind: 'fence', ax, bx, az: z, bz: z }, { kind: 'fence', ax: n - bx, bx: n - ax, az: n - z, bz: n - z });
    }
  }
  computeCover(
    map,
    map.features.filter((f) => f.kind === 'fence'),
  );
  addGroves(map);
  return map;
}
