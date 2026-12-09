import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameMap } from '../sim/map';
import { Rng } from '../sim/rng';
import { groundHeight } from './ground';

/**
 * Harita dışı dekor: kuzeyde surun ardındaki şehir (kiremit çatılı evler, kubbeli kiliseler),
 * güneyde Osmanlı ordugâhının çadırları. Oynanmaz; ufku doldurur ve iki tarafın nereden geldiğini anlatır.
 */

function colored(g: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  ng.deleteAttribute('uv');
  const n = ng.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([color.r, color.g, color.b], i * 3);
  ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return ng;
}

function at(g: THREE.BufferGeometry, x: number, y: number, z: number, ry = 0): THREE.BufferGeometry {
  return g.applyMatrix4(new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z));
}

const PLASTER = ['#e6dcc6', '#d9c9a8', '#efe7d6', '#cdb894', '#e2cfae'];
const ROOF = ['#a4532f', '#b4643a', '#94482a', '#a85d3a'];

function house(parts: THREE.BufferGeometry[], rng: Rng, x: number, z: number, y: number) {
  const w = rng.range(3, 6);
  const d = rng.range(3, 5.5);
  const h = rng.range(2.6, 5.5);
  const ry = rng.int(0, 4) * (Math.PI / 2) + rng.range(-0.08, 0.08);
  const wall = new THREE.Color(PLASTER[rng.int(0, PLASTER.length)]).offsetHSL(0, 0, rng.range(-0.04, 0.03));
  const roof = new THREE.Color(ROOF[rng.int(0, ROOF.length)]).offsetHSL(0, 0, rng.range(-0.04, 0.04));
  parts.push(at(colored(new THREE.BoxGeometry(w, h + 1, d), wall), x, y + (h + 1) / 2 - 1, z, ry));
  // Kırma çatı: dört yüzlü piramit, bina oranına ölçekli
  const r = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1).rotateY(Math.PI / 4);
  r.scale(w * 1.12, rng.range(1.1, 1.8), d * 1.12);
  parts.push(at(colored(r, roof), x, y + h + r.parameters.height * 0 + 0.6, z, ry));
}

function church(parts: THREE.BufferGeometry[], x: number, z: number, y: number, scale: number) {
  const wall = new THREE.Color('#ddcfb2');
  const brick = new THREE.Color('#b0714f');
  const lead = new THREE.Color('#8d969a');
  const s = scale;
  parts.push(at(colored(new THREE.BoxGeometry(14 * s, 9 * s, 14 * s), wall), x, y + 4.5 * s, z));
  parts.push(at(colored(new THREE.BoxGeometry(14.4 * s, 0.6 * s, 14.4 * s), brick), x, y + 6.5 * s, z));
  parts.push(at(colored(new THREE.CylinderGeometry(4.6 * s, 4.8 * s, 2.6 * s, 16), wall), x, y + 10.3 * s, z));
  parts.push(at(colored(new THREE.SphereGeometry(4.7 * s, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), lead), x, y + 11.6 * s, z));
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    parts.push(at(colored(new THREE.BoxGeometry(5 * s, 6 * s, 5 * s), wall), x + dx * 8.5 * s, y + 3 * s, z + dz * 8.5 * s));
    parts.push(at(colored(new THREE.SphereGeometry(2.6 * s, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), lead), x + dx * 8.5 * s, y + 6 * s, z + dz * 8.5 * s));
  }
}

function tent(parts: THREE.BufferGeometry[], rng: Rng, x: number, z: number, y: number, big: boolean) {
  const r = big ? rng.range(3, 4) : rng.range(1.6, 2.2);
  const h = big ? rng.range(3.5, 4.5) : rng.range(2, 2.6);
  const cloth = new THREE.Color(big ? (rng.next() < 0.5 ? '#b23a2c' : '#e9e0cc') : rng.next() < 0.75 ? '#e6dcc4' : '#c9a777').offsetHSL(0, 0, rng.range(-0.03, 0.03));
  const trim = new THREE.Color('#9b2c22');
  if (big) {
    parts.push(at(colored(new THREE.CylinderGeometry(r, r, 1.6, 12), cloth), x, y + 0.8, z));
    parts.push(at(colored(new THREE.ConeGeometry(r * 1.08, h - 1.6, 12), cloth), x, y + 1.6 + (h - 1.6) / 2, z));
    parts.push(at(colored(new THREE.CylinderGeometry(r * 1.09, r * 1.09, 0.3, 12), trim), x, y + 1.65, z));
    parts.push(at(colored(new THREE.SphereGeometry(0.22, 6, 4), new THREE.Color('#d6b04a')), x, y + h + 0.1, z));
  } else {
    parts.push(at(colored(new THREE.ConeGeometry(r, h, 8), cloth), x, y + h / 2, z, rng.range(0, 1)));
  }
}

export function createBackdrop(map: GameMap): THREE.Group {
  const group = new THREE.Group();
  group.name = 'backdrop';
  const rng = new Rng(1453);
  const parts: THREE.BufferGeometry[] = [];
  const W = map.width;
  const D = map.depth;

  // Şehir: kuzeyde, haritanın arkasında sık evler; ortada büyük kubbeli kilise, yanlarda küçükleri
  const churches: [number, number, number][] = [[W / 2 + 6, D + 48, 1.15], [W / 2 - 52, D + 30, 0.6], [W / 2 + 62, D + 36, 0.55]];
  for (const [x, z, s] of churches) church(parts, x, z, groundHeight(map, x, z), s);
  for (let z = D + 5; z < D + 140; z += 7) {
    for (let x = -70; x < W + 70; x += 7) {
      const hx = x + rng.range(-1.5, 1.5);
      const hz = z + rng.range(-1.5, 1.5);
      if (churches.some(([cx, cz, s]) => Math.abs(cx - hx) < 15 * s + 3 && Math.abs(cz - hz) < 15 * s + 3)) continue;
      // Uzaklaştıkça seyrekleşir; arada sokaklar
      if (rng.next() < (z - D) / 220 || (Math.round(x / 7) % 5 === 0 && rng.next() < 0.7)) continue;
      house(parts, rng, hx, hz, groundHeight(map, hx, hz));
    }
  }
  // Harita içinde surun arkası: kenarlarda birkaç ev (oyun alanını kapatmadan)
  for (let z = D - 8; z < D + 4; z += 6) {
    for (const x of [-3, -9, W + 3, W + 9]) {
      if (rng.next() < 0.3) continue;
      const hx = x + rng.range(-1, 1);
      house(parts, rng, hx, z, groundHeight(map, hx, z));
    }
  }

  // Osmanlı ordugâhı: güneyde çadır sıraları, ortada otağ
  const cx = map.points.find((p) => p.baseOf === 0)?.x ?? W / 2;
  for (let z = -10; z > -70; z -= 6) {
    for (let x = cx - 40; x <= cx + 40; x += 5.5) {
      if (Math.abs(x - cx - 4) < 4) continue; // ana yol
      if (rng.next() < 0.18 + (-z / 220)) continue;
      const tx = x + rng.range(-0.8, 0.8);
      const tz = z + rng.range(-0.8, 0.8);
      tent(parts, rng, tx, tz, groundHeight(map, tx, tz), false);
    }
  }
  for (const [x, z] of [[cx - 12, -16], [cx + 18, -20], [cx - 4, -34]]) tent(parts, rng, x, z, groundHeight(map, x, z), true);

  const geo = mergeGeometries(parts)!;
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return group;
}
