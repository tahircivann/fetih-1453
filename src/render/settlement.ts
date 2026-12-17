import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Mason } from './architecture';
import { groundHeight, roadSegments, roadAmount } from './ground';
import type { GameMap } from '../sim/map';

const wood = '#663e25',
  plank = '#ad7946',
  ashlar = '#beaa8a',
  iron = '#393435';

function crate(m: Mason, x: number, z: number) {
  m.box(plank, x, 0.39, z, 1.15, 0.78, 0.85);
  for (const dx of [-0.44, 0.44]) m.box(iron, x + dx, 0.4, z, 0.075, 0.82, 0.9);
  m.add(new THREE.BoxGeometry(1.16, 0.09, 0.05).rotateZ(0.5), wood, x, 0.4, z + 0.44);
}

function store(m: Mason, port: boolean) {
  const w = port ? 8 : 5;
  m.box(ashlar, 0, -0.18, 0, w + 0.3, 1.1, 4.4);
  m.box(port ? '#c7af86' : '#9a6037', 0, 1.66, 0, w, 2.7, 4);
  for (const sign of [-1, 1]) {
    m.add(
      new THREE.BoxGeometry(w + 0.85, 0.2, 2.7).rotateX(sign * 0.48),
      port ? '#98442c' : '#61412d',
      0,
      3.54,
      sign * 1.14,
    );
    for (let x = -w / 2; x <= w / 2; x += w / 4) m.box(wood, x, 1.66, sign * 2, 0.17, 2.72, 0.2);
    for (const y of [0.5, 1.03, 1.56, 2.09, 2.62, 2.97]) m.box(wood, 0, y, sign * 2, w, 0.075, 0.09);
    m.box(iron, 0, 1.44, sign * 2.08, 1.8, 2.3, 0.09);
    for (let i = -3; i <= 3; i++) m.box(plank, i * 0.24, 1.44, sign * 2.15, 0.22, 2.24, 0.08);
    for (const y of [0.6, 2.25]) m.box(wood, 0, y, sign * 2.22, 1.8, 0.12, 0.08);
    m.box('#3e2418', sign * w * 0.31, 1.9, sign * 2.08, 0.76, 0.95, 0.1);
    m.box('#e5c595', sign * w * 0.31, 1.35, sign * 2.16, 0.96, 0.11, 0.25);
    for (const dir of [-1, 1])
      m.add(new THREE.BoxGeometry(0.12, 0.15, 2.43).rotateX(dir * 0.48), wood, (sign * w) / 2, 3.5, dir * 1.1);
  }
  m.box(wood, 0, 4.18, 0, w + 0.9, 0.16, 0.2);
  crate(m, w * 0.33, 2.83);
  crate(m, w * 0.33 - 1.24, 3.22);
}

function waterworks(m: Mason, fountain: boolean) {
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    m.add(new THREE.BoxGeometry(0.57, 0.63, 0.24), i % 2 ? ashlar : '#a79275', Math.sin(a), 0.28, Math.cos(a), a);
  }
  m.add(new THREE.CylinderGeometry(0.92, 0.9, 0.09, 12), '#468681', 0, 0.45, 0);
  if (fountain) {
    m.box(ashlar, 0, 1.15, -0.74, 2, 2.4, 0.62);
    m.box('#eee1bf', 0, 2.4, -0.74, 2.3, 0.18, 0.84);
    m.add(new THREE.TorusGeometry(0.35, 0.07, 5, 12), '#957746', 0, 1.7, -0.39);
    m.box('#b58d50', 0, 1.24, -0.22, 0.13, 0.14, 0.56);
    m.box('#9ed1c8', 0, 0.83, 0.03, 0.046, 0.8, 0.046);
  } else {
    for (const side of [-1, 1]) {
      m.box(wood, side, 1.26, 0, 0.12, 2.5, 0.15);
      m.add(new THREE.BoxGeometry(2.7, 0.1, 1.17).rotateX(side * 0.5), '#93432a', 0, 2.59, side * 0.5);
    }
    m.box(plank, 0, 1.8, 0, 2.63, 0.18, 0.18);
    m.box(wood, 0, 1.42, 0, 0.04, 0.76, 0.04);
    m.add(new THREE.CylinderGeometry(0.26, 0.2, 0.4, 8), wood, 0, 0.94, 0);
  }
}

export function settlement(map: GameMap) {
  const parts: THREE.BufferGeometry[] = [];
  const roads = roadSegments(map);
  const used: number[][] = [];
  function place(x: number, z: number, r: number, build: (m: Mason) => void) {
    for (let radius = 0; radius <= 15; radius += 2)
      for (let i = 0; i < (radius ? 12 : 1); i++) {
        const px = Math.round(x + radius * Math.cos((i * Math.PI) / 6)),
          pz = Math.round(z + radius * Math.sin((i * Math.PI) / 6));
        if (px < r || px > (map.seaX ?? map.width) - r - 2 || pz < r || pz > map.depth - r) continue;
        if (
          used.some(([a, b, d]) => Math.hypot(a - px, b - pz) < r + d) ||
          map.points.some((p) => Math.hypot(p.x - px, p.z - pz) < r + 7)
        )
          continue;
        const y = groundHeight(map, px, pz);
        let clear = y > map.waterLevel + 0.3;
        for (let j = pz - r; clear && j <= pz + r; j++)
          for (let k = px - r; k <= px + r; k++) {
            if (
              map.blocked[j * map.width + k] ||
              roadAmount(map, roads, k, j) > 0.2 ||
              Math.abs(groundHeight(map, k, j) - y) > 0.6
            ) {
              clear = false;
              break;
            }
          }
        if (!clear) continue;
        used.push([px, pz, r]);
        build(new Mason(parts, px, y, pz, pz > map.depth / 2 ? Math.PI : 0));
        return;
      }
  }
  const base = map.points.find((p) => p.baseOf === 0)!;
  if (map.front !== 'city') {
    const x = base.x - 16;
    store(new Mason(parts, x, groundHeight(map, x, -4), -4), false);
  }
  // Depo ve rıhtım, su üstünde iskeleye bitişik durur.
  for (const pier of map.piers ?? []) {
    const north = pier.z > map.depth / 2;
    const z = pier.z + (north ? 4.65 : -4.65);
    const m = new Mason(parts, pier.x + pier.length - 5, map.waterLevel + 0.94, z, north ? Math.PI : 0);
    m.box(wood, 0, -0.17, 0, 9.7, 0.32, 7.4);
    for (const x of [-4.5, -1.5, 1.5, 4.5])
      for (const side of [-1, 1]) m.add(new THREE.CylinderGeometry(0.17, 0.22, 3.8, 6), wood, x, -1.7, side * 3.35);
    store(m, true);
  }
  for (const p of map.points) {
    if (p.kind === 'akce') place(p.x + 8, p.z, 2, (m) => waterworks(m, p.z > map.depth / 2));
    if (p.kind === 'barut')
      place(p.x - 7, p.z, 2, (m) => {
        crate(m, 0, 0);
        crate(m, 1.25, 0.25);
      });
    if (p.kind === 'zafer')
      place(p.x + 6, p.z - 4, 2, (m) => {
        m.add(new THREE.CylinderGeometry(0.51, 0.48, 0.12, 10).rotateX(0.18), '#853622', 0, 0.12, 0);
        m.add(new THREE.TorusGeometry(0.48, 0.04, 4, 12).rotateX(Math.PI / 2 + 0.18), iron, 0, 0.18, 0);
        m.add(new THREE.BoxGeometry(0.06, 0.06, 1.55), wood, 0.73, 0.11, 0.3, 0.75);
        m.add(new THREE.ConeGeometry(0.1, 0.36, 5).rotateX(Math.PI / 2), '#8f9388', 1.33, 0.12, 0.94, 0.75);
        m.add(new THREE.BoxGeometry(0.13, 0.05, 0.82), '#adb0a3', -0.85, 0.09, 0.5, -0.4);
        m.box('#ba8849', -1, 0.12, 0.84, 0.48, 0.08, 0.08);
      });
  }
  if (!parts.length) return new THREE.Group();
  const mesh = new THREE.Mesh(
    mergeGeometries(parts)!,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }),
  );
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
