import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Mason } from './architecture';

/** Bizans yönetim sarayı. Tek malzeme, gövde ve süslemeler aynı hasar tonunu alır. */
export function imperialPalace() {
  const m = new Mason([]);
  const ivory = '#f2d8ab',
    stone = '#cfac89',
    brick = '#944535',
    gold = '#edb955';
  const slate = '#35485c',
    tile = '#b04d38',
    purple = '#652980';
  const oct = Math.PI / 8;
  m.box('#917865', 0, 0, 0, 5.38, 0.62, 5.38);
  m.box(stone, 0, 1.55, 0, 4.86, 2.7, 4.86);
  for (const y of [0.48, 1.72, 1.91, 2.68]) m.box(brick, 0, y, 0, 4.95, 0.1, 4.95);
  m.box(ivory, 0, 2.81, 0, 5.16, 0.18, 5.16);
  m.add(new THREE.CylinderGeometry(2.18, 3.78, 0.68, 4), tile, 0, 3.23, 0, Math.PI / 4);

  for (let i = 0; i < 4; i++) {
    const face = new Mason(m.parts, 0, 0, 0, (i * Math.PI) / 2);
    face.box(ivory, 0, 1.43, 2.56, 1.76, 2.3, 0.42);
    face.window(0, 0.28, 2.78, 1.26, 2);
    face.box('#69362a', 0, 0.95, 2.81, 1.08, 1.24, 0.05);
    face.box(gold, 0, 0.95, 2.85, 0.045, 1.22, 0.04);
    face.box(tile, 0, 2.6, 2.62, 2.05, 0.16, 0.86);
    face.box(ivory, 0, 0.13, 2.97, 1.82, 0.26, 0.62);
    face.box(stone, 0, 0.26, 2.87, 1.54, 0.16, 0.44);
    for (const side of [-1, 1]) {
      face.box(stone, side * 0.75, 1.4, 2.81, 0.18, 2.23, 0.22);
      face.box(purple, side * 1.22, 1.91, 2.52, 0.48, 1.49, 0.08);
      face.box(gold, side * 1.22, 1.27, 2.57, 0.48, 0.07, 0.03);
      face.add(new THREE.OctahedronGeometry(0.17).scale(1, 1.58, 0.22), gold, side * 1.22, 1.98, 2.58);
    }
    const tower = face;
    for (const [y, h, r, color] of [
      [1.62, 3.54, 0.85, stone],
      [0.42, 0.24, 0.92, ivory],
      [2.5, 0.16, 0.89, brick],
      [3.32, 0.22, 0.94, ivory],
    ] as const)
      tower.add(new THREE.CylinderGeometry(r, r, h, 8), color, 2.07, y, 2.07, oct);
    for (let j = 0; j < 8; j++) {
      const a = j * 2 * oct;
      tower.window(2.07 + 0.8 * Math.sin(a), 2.66, 2.07 + 0.8 * Math.cos(a), 0.24, 0.5, a);
    }
    tower.add(new THREE.ConeGeometry(1.05, 1, 8), slate, 2.07, 3.93, 2.07, oct);
    tower.add(new THREE.OctahedronGeometry(0.13), gold, 2.07, 4.44, 2.07);
  }

  // On altı kemerli kasnak ve bakır kubbenin yaldızlı dilimleri.
  for (const [y, h, r, color] of [
    [3.48, 0.21, 1.88, ivory],
    [3.95, 0.84, 1.68, brick],
    [4.4, 0.15, 1.83, gold],
  ] as const)
    m.add(new THREE.CylinderGeometry(r, r, h, 16), color, 0, y, 0, oct / 2);
  for (let i = 0; i < 16; i++) {
    const panel = new Mason(m.parts, 0, 0, 0, i * oct);
    panel.window(0, 3.6, 1.66, 0.33, 0.62);
    panel.box(ivory, 0.32, 3.95, 1.65, 0.105, 0.77, 0.1);
    panel.add(
      new THREE.SphereGeometry(1.83, 2, 7, Math.PI / 2 - oct / 2, oct, 0, Math.PI / 2).scale(1, 0.68, 1),
      i % 2 ? '#447680' : '#396573',
      0,
      4.47,
      0,
    );
    panel.add(
      new THREE.TorusGeometry(1.835, 0.028, 4, 8, Math.PI / 2).rotateY(-Math.PI / 2 + oct / 2).scale(1, 0.68, 1),
      gold,
      0,
      4.47,
      0,
    );
  }
  m.add(new THREE.SphereGeometry(0.21, 10, 6), gold, 0, 5.75, 0);
  const palace = new THREE.Mesh(
    mergeGeometries(m.parts),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.83 }),
  );
  palace.castShadow = palace.receiveShadow = true;
  return palace;
}
