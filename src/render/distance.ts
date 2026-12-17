import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Mason } from './architecture';
import type { WallObstacle } from '../sim/map';

export function distantHouse(f: WallObstacle) {
  const m = new Mason([]);
  const w = f.maxX - f.minX,
    d = f.maxZ - f.minZ,
    h = f.height;
  m.box('#d3bc94', 0, h / 2 - 0.5, 0, w, h + 1, d);
  m.box('#8a7762', 0, 0.35, 0, w + 0.12, 0.7, d + 0.12);
  m.add(new THREE.CylinderGeometry(1, 1, w, 3).rotateZ(Math.PI / 2).scale(1, 0.9, d / 1.73), '#c8ad84', 0, h + 0.43, 0);
  for (const sign of [-1, 1]) {
    const pitch = Math.atan2(1.35, d / 2);
    m.add(
      new THREE.BoxGeometry(w + 0.5, 0.2, Math.hypot(d / 2, 1.35) + 0.32).rotateX(sign * pitch),
      '#a94e31',
      0,
      h + 0.66,
      (sign * d) / 4,
    );
    m.box('#634331', 0, h - 0.1, (sign * d) / 2, w, 0.24, 0.13);
    m.box('#50392e', 0, 1.05, (sign * d) / 2, 1.1, 2.1, 0.12);
    for (const side of [-1, 1]) m.box('#443834', side * w * 0.32, h - 0.94, (sign * d) / 2, 0.67, 0.93, 0.12);
    m.box('#a87c52', sign * w * 0.29, h + 0.92, 0.5, 0.5, 1.85, 0.52);
    m.box('#743e2b', sign * w * 0.29, h + 1.86, 0.5, 0.65, 0.16, 0.66);
  }
  return mergeGeometries(m.parts)!;
}

export function distantWeapon(kind: string) {
  const m = new Mason([]);
  const wood = '#724829';
  m.box(wood, 0, 0.54, 0, 1.43, 0.34, 2.8);
  for (const side of [-1, 1]) {
    for (const z of [-0.85, 0.85]) {
      m.add(new THREE.CylinderGeometry(0.56, 0.56, 0.18, 8).rotateZ(Math.PI / 2), '#382b22', side * 0.83, 0.57, z);
      m.add(new THREE.CylinderGeometry(0.36, 0.36, 0.21, 8).rotateZ(Math.PI / 2), wood, side * 0.84, 0.57, z);
    }
    if (kind === 'manganon')
      for (const end of [-1, 1])
        m.add(new THREE.BoxGeometry(0.2, 2.65, 0.18).rotateX(end * 0.39), wood, side * 0.58, 1.75, -end * 0.48);
  }
  if (kind === 'manganon') {
    m.add(new THREE.BoxGeometry(0.23, 4.9, 0.2).rotateX(-0.82), wood, 0, 2.32, 0.56);
    m.box('#493224', 0, 1.16, 1.96, 1.14, 1.17, 0.92);
  } else {
    m.add(new THREE.CylinderGeometry(0.29, 0.39, 3.55, 10).rotateX(1.48), '#82643b', 0, 0.96, 0.4);
    m.add(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 8).rotateX(1.48), '#231910', 0, 1.12, 2.18);
  }
  const mesh = new THREE.Mesh(mergeGeometries(m.parts)!, new THREE.MeshStandardMaterial({ vertexColors: true }));
  mesh.castShadow = true;
  return mesh;
}
