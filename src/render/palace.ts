import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Mason } from './architecture';
import { applyMasonry } from './masonry';

/** Surlarla aynı örgüde dört köşe burcu ve yükseltilmiş kabul salonu. */
export function imperialPalace() {
  const walls = new Mason([]);
  const trim = new Mason([]);
  const stone = '#d2c6ae', cap = '#ead9bc', base = '#988470';
  const gold = '#f6c361', cloth = '#602986', tile = '#a34530';
  walls.box(base, 0, 0, 0, 5.55, 0.65, 5.55);
  walls.box(stone, 0, 1.44, 0, 4.94, 2.64, 4.94);
  walls.box(stone, 0, 3.53, 0, 3.42, 2.05, 3.42);
  trim.box(cap, 0, 2.78, 0, 5.12, 0.18, 5.12);
  trim.box(base, 0, 4.48, 0, 3.6, 0.15, 3.6);
  trim.box(cap, 0, 4.59, 0, 3.78, 0.12, 3.78);
  function ridge(a: THREE.Vector3, b: THREE.Vector3, color: string) {
    const dir = b.clone().sub(a);
    const mid = a.clone().lerp(b, 0.5);
    const g = new THREE.CylinderGeometry(0.047, 0.047, dir.length(), 5);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
    trim.add(g, color, mid.x, mid.y, mid.z);
  }

  // Kiremit örtü, yükseltilmiş fener ve bakır başlık.
  const hip = (r: number, top: number, h: number, y: number, color: string) =>
    trim.add(new THREE.CylinderGeometry(top, r, h, 4), color, 0, y, 0, Math.PI / 4);
  hip(2.84, 1.15, 0.7, 5, tile);
  hip(1.26, 1.26, 0.1, 5.36, cap);
  walls.box(stone, 0, 5.65, 0, 1.55, 0.56, 1.55);
  hip(1.35, 1.35, 0.1, 5.95, gold);
  hip(1.4, 0.1, 0.57, 6.28, '#426261');
  trim.add(new THREE.OctahedronGeometry(0.13), gold, 0, 6.6, 0);

  for (let i = 0; i < 4; i++) {
    const yaw = i * Math.PI / 2;
    const wall = new Mason(walls.parts, 0, 0, 0, yaw);
    const face = new Mason(trim.parts, 0, 0, 0, yaw);
    const corner = (r: number, y: number) => new THREE.Vector3(r, y, r).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    ridge(corner(2, 4.65), corner(0.81, 5.35), '#db7950');
    ridge(corner(0.98, 6), corner(0.07, 6.565), gold);
    for (let row = 1; row < 6; row++) {
      const z = 2.01 - row * 0.197;
      face.box('#873928', 0, 4.65 + row * 0.116, z, 2 * z, 0.026, 0.025);
    }
    // Her turda bir kare burç ve iki dış yüzü.
    const c = 2.12;
    wall.box(stone, c, 1.83, c, 1.6, 3.9, 1.6);
    wall.box(base, c, 0.25, c, 1.78, 0.78, 1.78);
    face.box(base, c, 3.54, c, 1.74, 0.18, 1.74);
    face.box(cap, c, 3.72, c, 1.87, 0.2, 1.87);
    face.box('#77604d', c, 3.83, c, 1.63, 0.04, 1.63);
    for (const x of [-1, 0, 1]) for (const z of [-1, 0, 1]) {
      if (!x && !z) continue;
      face.box(stone, c + x * 0.7, 4.03, c + z * 0.7, 0.39, 0.44, 0.39);
      face.box(cap, c + x * 0.7, 4.28, c + z * 0.7, 0.45, 0.09, 0.45);
    }
    for (const side of [-1, 1]) {
      face.window(side * c, 2.9, 2.93, 0.22, 0.46);
      face.window(side * c, 0.78, 2.93, 0.15, 0.44);
      face.box(cap, side * c, 2.88, 2.96, 0.44, 0.09, 0.15);
      const banner = side * c;
      face.box(cloth, banner, 2.05, 2.95, 0.63, 1.48, 0.07);
      face.box(gold, banner, 2.8, 3, 0.81, 0.07, 0.1);
      face.box(gold, banner, 1.38, 3, 0.63, 0.06, 0.03);
      face.box(gold, banner, 2.12, 3, 0.07, 0.78, 0.03);
      face.box(gold, banner, 2.23, 3, 0.41, 0.07, 0.03);
    }
    // Kemerli ana kapı ve taş basamaklar.
    face.box(cap, 0, 1.24, 2.56, 1.56, 2.28, 0.25);
    face.window(0, 0.22, 2.7, 1.25, 2.04);
    face.box('#6d3926', 0, 0.96, 2.73, 1.14, 1.39, 0.04);
    face.box(gold, 0, 0.97, 2.76, 0.035, 1.38, 0.03);
    for (const y of [0.62, 1.39]) face.box('#352e29', 0, y, 2.77, 1.15, 0.09, 0.04);
    face.box(cap, 0, 0.09, 2.92, 1.73, 0.2, 0.65);
    face.box(stone, 0, 0.23, 2.83, 1.5, 0.15, 0.42);
    face.box(tile, 0, 2.42, 2.64, 1.86, 0.14, 0.63);
    for (const x of [-0.95, -0.48, 0, 0.48, 0.95]) {
      face.box(stone, x, 3.06, 2.34, 0.31, 0.42, 0.4);
      face.window(x, 3.4, 1.72, 0.31, 0.86);
    }
    face.box(cap, 0, 3.36, 1.76, 2.64, 0.11, 0.18);
    for (const x of [-0.35, 0, 0.35]) face.window(x, 5.48, 0.79, 0.19, 0.36);
  }

  // Tek çizim çağrısı. Tuğla sıraları kumaş, doğrama ve çatıya taşmaz.
  for (const part of [...walls.parts, ...trim.parts]) {
    const mask = new Float32Array(part.attributes.position.count);
    if (walls.parts.includes(part)) mask.fill(1);
    part.setAttribute('masonry', new THREE.BufferAttribute(mask, 1));
  }
  const palace = new THREE.Mesh(
    mergeGeometries([...walls.parts, ...trim.parts]),
    applyMasonry(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93 }), true),
  );
  palace.castShadow = palace.receiveShadow = true;
  return palace;
}
