import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { isBlocked, type GameMap } from '../sim/map';
import { Rng } from '../sim/rng';
import { groundHeight, roadAmount, roadSegments, SKIRT, vnoise } from './ground';
import { groundUniforms } from './terrain';

// --- Geometri yardımcıları ---

function paint(g: THREE.BufferGeometry, color: string, jitter = 0, seed = 0): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  const n = ng.attributes.position.count;
  const col = new Float32Array(n * 3);
  const base = new THREE.Color(color);
  ng.computeBoundingBox();
  const bounds = ng.boundingBox!;
  const pos = ng.attributes.position;
  // Aynı konumdaki üçgen köşeleri aynı miktarda kaydırarak yaprak siluetini kır.
  for (let i = 0; seed && i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const bend = Math.sin(4*x + 7*y + 3*z + seed);
    pos.setXYZ(i, x + .087*bend, y + .09*Math.cos(5*z - 3*x + seed), z - .065*bend);
  }
  const c = new THREE.Color();
  for (let i = 0; i < n; i += 3) {
    const s = Math.sin(seed * 7.13 + i * 0.731) * 43758.5453;
    c.copy(base).offsetHSL(0, 0, ((s - Math.floor(s)) - 0.5) * jitter);
    for (let k = 0; k < 3; k++) {
      const t = THREE.MathUtils.smoothstep(pos.getY(i+k), bounds.min.y, bounds.max.y);
      const light = seed ? .63 + 1.04*t : .62 + .5*t;
      const j = (i+k)*3;
      col[j] = c.r * light * (.88 + .25*t);
      col[j+1] = c.g * light;
      col[j+2] = c.b * light * (1.24 - .26*t);
    }
  }
  ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
  ng.deleteAttribute('uv');
  return ng;
}

function xf(g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  return g.applyMatrix4(
    new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)),
  );
}

function finish(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  return g;
}

/** Servi: ince uzun, koyu yeşil, sivri. */
function cypressGeometry(): THREE.BufferGeometry {
  const prof = [
    [0.0, 0.7], [0.45, 1.0], [0.6, 1.9], [0.62, 3.0], [0.52, 4.4], [0.34, 5.8], [0.14, 6.8], [0.0, 7.3],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  return finish([
    paint(new THREE.CylinderGeometry(0.1, 0.14, 1.0, 5).translate(0, 0.5, 0), '#5a4632'),
    paint(new THREE.LatheGeometry(prof, 7), '#396247', 0.08, 1),
  ]);
}

/** Zeytin: eğri gövde, gümüşi yeşil yumru tepe. */
function oliveGeometry(): THREE.BufferGeometry {
  return finish([
    paint(xf(new THREE.CylinderGeometry(0.14, 0.24, 1.6, 5).translate(0, 0.8, 0), 0, 0, 0, 0, 0, 0.25), '#6b5b48'),
    paint(xf(new THREE.CylinderGeometry(0.08, 0.13, 1.1, 5).translate(0, 0.55, 0), -0.25, 1.3, 0, 0, 0, -0.6), '#6b5b48'),
    paint(xf(new THREE.IcosahedronGeometry(1.15, 0), -0.1, 2.3, 0, 0, 0, 0, 1, 0.72, 1), '#8c9969', 0.14, 2),
    paint(xf(new THREE.IcosahedronGeometry(0.9, 0), 0.75, 2.0, 0.35, 0.4, 0, 0, 1, 0.7, 1), '#788858', 0.14, 3),
    paint(xf(new THREE.IcosahedronGeometry(0.8, 0), -0.7, 1.9, -0.4, 0, 0.6, 0, 1, 0.7, 1), '#7b906b', 0.14, 4),
  ]);
}

/** Fıstık çamı: uzun çıplak gövde, yassı geniş şemsiye tepe. */
function pineGeometry(): THREE.BufferGeometry {
  return finish([
    paint(xf(new THREE.CylinderGeometry(0.13, 0.22, 5.4, 6).translate(0, 2.7, 0), 0, 0, 0, 0, 0, 0.08), '#5e4632'),
    // Beş örtüşen dal kümesi, toplam 100 üçgen.
    paint(xf(new THREE.IcosahedronGeometry(1), -.42, 5.86, 0, 0, .35, 0, 1.92, 1.02, 1.76), '#597737', .1, 5),
    paint(xf(new THREE.IcosahedronGeometry(1), -1.55, 5.25, .48, 0, .9, .18, 1.6, .84, 1.36), '#3b6036', .09, 6),
    paint(xf(new THREE.IcosahedronGeometry(1), .78, 5.42, .62, 0, -.2, -.15, 1.68, .86, 1.52), '#4a713c', .12, 9),
    paint(xf(new THREE.IcosahedronGeometry(1), .33, 5.3, -1.04, 0, .5, 0, 1.65, .82, 1.31), '#42643a', .1, 10),
    paint(xf(new THREE.IcosahedronGeometry(1), -.98, 5.05, -.74, 0, -.32, 0, 1.53, .78, 1.36), '#385830', .09, 11),
  ]);
}

/** Çalı. */
function bushGeometry(): THREE.BufferGeometry {
  return finish([
    paint(xf(new THREE.IcosahedronGeometry(0.75, 0), 0, 0.4, 0, 0, 0, 0, 1, 0.75, 1), '#587638', 0.11, 7),
    paint(xf(new THREE.IcosahedronGeometry(0.5, 0), 0.5, 0.3, 0.2, 0.3, 0, 0, 1, 0.7, 1), '#819345', 0.13, 8),
  ]);
}

/** Çim öbeği: birkaç ince yaprak. */
function tuftGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const blades = 6;
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2 + i;
    const r = 0.06 + (i % 3) * 0.09;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const h = 0.26 + (i % 4) * 0.095;
    const lean = .18 + .09 * (i % 3);
    const px = -Math.sin(a) * 0.059;
    const pz = Math.cos(a) * 0.059;
    pos.push(x - px, 0, z - pz, x + px, 0, z + pz, x * (1 + lean * 4), h, z * (1 + lean * 4));
    col.push(.065, .117, .027, .095, .14, .04);
    if (i % 3 === 0) col.push(.83, .61, .22);
    else col.push(.38, .52, .12);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  // Zemin gibi aydınlansın (ince yapraklar yandan bakınca kararmasın)
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  return g;
}

/** Yapraklara rüzgâr: yükseldikçe artan, ağaçtan ağaca faz kayan hafif salınım. */
function swayMaterial(strength: number, opts: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true, ...opts });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = groundUniforms.uTime;
    if (opts.side === THREE.DoubleSide) {
      // İnce yaprakların arka yüzü de üstten ışık alsın.
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>',
        '#include <normal_fragment_begin>\nnormal *= faceDirection;');
    }
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vec3 ip = instanceMatrix[3].xyz;
          float ph = uTime * 1.3 + ip.x * 0.35 + ip.z * 0.21;
          float k = transformed.y * transformed.y * ${strength.toFixed(4)};
          transformed.x += sin(ph) * k;
          transformed.z += cos(ph * 0.8) * k * 0.6;
        }`,
      );
  };
  if (opts.side === THREE.DoubleSide) mat.forceSinglePass = true;
  mat.customProgramCacheKey = () => `sway${strength}`;
  return mat;
}

interface Placement {
  x: number;
  z: number;
  s: number;
  r: number;
  tint: number;
}

/** Ağaç / çalı / çim yerleşimi: harita kenarları, kaya çevreleri, dere boyları ve dekor arazisi. */
export function planVegetation(map: GameMap, compact = false) {
  const rng = new Rng(4242);
  const roads = roadSegments(map);
  const W = map.width;
  const D = map.depth;
  const out = { cypress: [] as Placement[], olive: [] as Placement[], pine: [] as Placement[], bush: [] as Placement[], tuft: [] as Placement[] };
  const rocks = map.features.filter((f) => f.kind === 'rock');
  const bridges = map.features.filter((f) => f.kind === 'bridge');
  const fences = map.features.filter((f) => f.kind === 'fence');

  const wet = (x: number, z: number) => Math.abs(z - map.riverZ(x)) < map.riverHalfWidth + 2.2 || groundHeight(map, x, z) < 0.05;
  const inMap = (x: number, z: number) => x >= 0 && x <= W && z >= 0 && z <= D;
  const cityBackdrop = (x: number, z: number) => map.walledCity && z > D + 2 && x > -70 && x < W + 70;
  // Ordugâhlar: güneyde Osmanlı; sursuz haritada kuzeyde de Bizans
  const camp = (x: number, z: number) =>
    x > 18 && x < W - 18 && ((z < -3 && z > -70) || (!map.walledCity && z > D + 3 && z < D + 70));

  /** Oyun alanında savaşı kapatmayacak yerler. */
  const inMapOk = (x: number, z: number) => {
    if (isBlocked(map, x, z)) return false;
    if (!map.front && map.walledCity && Math.abs(z - 101) < 4.5) return false;
    if (map.points.some((p) => Math.hypot(p.x - x, p.z - z) < 11)) return false;
    if (bridges.some((b) => x > b.minX - 7 && x < b.maxX + 7 && z > b.minZ - 7 && z < b.maxZ + 7)) return false;
    if (fences.some((f) => x > Math.min(f.ax, f.bx) - 1 && x < Math.max(f.ax, f.bx) + 1 && Math.abs(z - f.az) < 6)) return false;
    return roadAmount(map, roads, x, z) < 0.02;
  };

  const push = (list: Placement[], x: number, z: number, s: number) => list.push({ x, z, s, r: rng.range(0, Math.PI * 2), tint: rng.range(-1, 1) });

  // Ağaçlar: titreşimli ızgara
  const step = 3;
  const extent = compact ? Math.min(45, SKIRT) : SKIRT;
  for (let gz = -extent; gz < D + extent; gz += step) {
    for (let gx = -extent; gx < W + extent; gx += step) {
      const x = gx + rng.range(0, step);
      const z = gz + rng.range(0, step);
      const roll = rng.next();
      const kind = rng.next();
      if (wet(x, z) || camp(x, z)) continue;
      if (inMap(x, z)) {
        const margin = Math.min(x, W - x, z, D - z);
        const nearRock = rocks.some((r) => r.kind === 'rock' && Math.hypot(r.x - x, r.z - z) < r.radius + 3);
        const bank = Math.abs(Math.abs(z - map.riverZ(x)) - (map.riverHalfWidth + 4)) < 1.6;
        let p = 0;
        if (margin < 7) p = 0.28;
        if (nearRock) p = 0.35;
        if (bank) p = Math.max(p, 0.1);
        if (map.walledCity && z > 104 && margin < 9) p = 0.3;
        if (roll > p || !inMapOk(x, z)) continue;
        // Harita kenarından içeride yalnız çalı: askerler ağaç gövdelerinin içinden geçmesin
        if ((bank && !nearRock) || margin >= 3) push(out.bush, x, z, rng.range(0.7, 1.1));
        else if (kind < 0.45) push(out.cypress, x, z, rng.range(0.75, 1.15));
        else if (kind < 0.7) push(out.bush, x, z, rng.range(0.8, 1.4));
        else push(out.olive, x, z, rng.range(0.8, 1.1));
        continue;
      }
      if (cityBackdrop(x, z)) {
        // Evlerin arasında servi kümeleri
        if (roll < 0.06) push(out.cypress, x, z, rng.range(0.9, 1.3));
        continue;
      }
      const clump = vnoise(x * 0.035, z * 0.035);
      const grove = vnoise(x * 0.012 + 50, z * 0.012);
      const p = 0.08 + Math.max(0, clump - 0.45) * 1.4;
      if (roll > p) continue;
      if (grove > 0.55) push(out.olive, x, z, rng.range(0.85, 1.25));
      else if (kind < 0.35) push(out.cypress, x, z, rng.range(0.85, 1.35));
      else if (kind < 0.75) push(out.pine, x, z, rng.range(0.8, 1.25));
      else push(out.bush, x, z, rng.range(1, 1.8));
    }
  }

  // Haritanın kendi ağaçları (sursuz haritalar: zeytinlik, servi, çam; gövdeleri sim'de engel)
  for (const t of map.trees ?? []) push(t.kind === 'olive' ? out.olive : t.kind === 'cypress' ? out.cypress : out.pine, t.x, t.z, t.s);

  // Çim öbekleri: yoldan, sudan, şehirden uzak
  if (map.front === 'city') return out;
  for (let i = 0; i < (compact ? 4800 : 14000); i++) {
    const x = rng.range(-30, W + 30);
    const z = rng.range(-30, map.front ? D : Math.min(D, 100));
    if (wet(x, z) || camp(x, z)) continue;
    if (vnoise(x * 0.2, z * 0.2) < 0.42) continue;
    if (inMap(x, z) && (isBlocked(map, x, z) || roadAmount(map, roads, x, z) > 0.1)) continue;
    push(out.tuft, x, z, rng.range(0.7, 1.5));
  }
  return out;
}

/** Bağ sıraları: çitlerin iki yanında asma kütükleri ve tel hattı. */
function vineRows(map: GameMap): THREE.BufferGeometry | null {
  const roads = roadSegments(map);
  const parts: THREE.BufferGeometry[] = [];
  const rng = new Rng(77);
  for (const f of map.features) {
    if (f.kind !== 'fence') continue;
    const x0 = Math.min(f.ax, f.bx) + 1;
    const x1 = Math.max(f.ax, f.bx) - 1;
    for (const off of [-1.8, -3.3, 1.8, 3.3]) {
      const z = f.az + off;
      for (let x = x0; x < x1; x += 1.1) {
        if (roadAmount(map, roads, x, z) > 0.05 || isBlocked(map, x, z)) continue;
        const y = groundHeight(map, x, z);
        parts.push(paint(xf(new THREE.BoxGeometry(0.06, 0.55, 0.06), x, y + 0.27, z), '#5b4330'));
        const h = rng.range(0.5, 0.8);
        parts.push(paint(xf(new THREE.IcosahedronGeometry(0.42, 0), x + rng.range(-0.15, 0.15), y + 0.36, z, 0, rng.range(0, 3), 0, 1.2, h * 0.7, 0.7), rng.next() < 0.5 ? '#557232' : '#4a6629', 0.15, x));
      }
    }
  }
  return parts.length ? finish(parts) : null;
}

/** Bütün bitki örtüsü tek grupta; her tür tek çizim çağrısı (InstancedMesh). */
export function createNature(map: GameMap, plan = planVegetation(map)): THREE.Group {
  const group = new THREE.Group();
  group.name = 'nature';

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const c = new THREE.Color();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, list: Placement[], shadow: boolean, tintAmt: number) => {
    if (!list.length) return;
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((p, i) => {
      q.setFromAxisAngle(up, p.r);
      m.compose(new THREE.Vector3(p.x, groundHeight(map, p.x, p.z) - 0.05, p.z), q, new THREE.Vector3(p.s, p.s * (0.92 + (p.tint + 1) * 0.08), p.s));
      mesh.setMatrixAt(i, m);
      c.setRGB(1, 1, 1).offsetHSL(p.tint * 0.015, 0, p.tint * tintAmt);
      if (list === plan.tuft || list === plan.bush) {
        const bank = Math.abs(p.z - map.riverZ(p.x)) - map.riverHalfWidth;
        const dry = THREE.MathUtils.smoothstep(bank, 2, 12) * vnoise(p.x*.17, p.z*.17);
        c.setRGB(.53 + dry*.97, .87 + p.tint*.13, .88 - dry*.38);
        if (list === plan.tuft && bank < 4.5) {
          m.scale(new THREE.Vector3(.84, 1.62, .84));
          mesh.setMatrixAt(i, m);
        }
      }
      mesh.setColorAt(i, c);
    });
    if (list === plan.cypress || list === plan.olive || list === plan.pine) {
      const pine = list === plan.pine;
      const cypress = list === plan.cypress;
      const trunk = pine ? 5.2 : 1.5;
      const crown = cypress
        ? paint(new THREE.ConeGeometry(.83,6.6,7).translate(0,4,0),'#396247')
        : paint(xf(new THREE.IcosahedronGeometry(1),0,pine?5.55:2.24,0,0,0,0,
            pine?3.2:1.75,pine?1.37:.97,pine?2.68:1.52),pine?'#486933':'#889969',.12);
      mesh.userData.normalTree = geo;
      mesh.userData.distantTree = finish([
        paint(new THREE.CylinderGeometry(.13,.21,trunk,5).translate(0,trunk/2,0),'#5a4432'), crown
      ]);
    }
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  };
  add(cypressGeometry(), swayMaterial(0.0009), plan.cypress, true, 0.08);
  add(oliveGeometry(), swayMaterial(0.004), plan.olive, true, 0.1);
  add(pineGeometry(), swayMaterial(0.0012), plan.pine, true, 0.08);
  add(bushGeometry(), swayMaterial(0.02), plan.bush, true, 0.12);
  add(tuftGeometry(), swayMaterial(0.5, { flatShading: false, side: THREE.DoubleSide }), plan.tuft, false, 0.15);
  const vines = vineRows(map);
  if (vines) {
    const mesh = new THREE.Mesh(vines, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }));
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}
