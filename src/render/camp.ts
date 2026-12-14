import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameMap } from '../sim/map';
import { sampleHeight } from '../sim/map';
import { Mason } from './architecture';

const bark = '#613d29', oak = '#96633c', flax = '#d7ae6a', red = '#a22c29';

function timberMesh(m: Mason) {
  const mesh = new THREE.Mesh(mergeGeometries(m.parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }));
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** Ordugâhın dört çit bölümünü tek seferde çiz. */
export function palisades(map: GameMap) {
  const parts: THREE.BufferGeometry[] = [];
  for (const f of map.features) {
    if (f.kind !== 'wall' || !f.timber || f.tower) continue;
    const w = f.maxX - f.minX, d = f.maxZ - f.minZ;
    const length = Math.max(w, d);
    const x = (f.minX + f.maxX) / 2, z = (f.minZ + f.maxZ) / 2;
    const m = new Mason(parts, x, 0, z, w > d ? 0 : -Math.PI / 2);
    for (let i = 0; i < length * 3; i++) {
      const along = (i + 0.5) / 3 - length / 2;
      const y = sampleHeight(map, x + (w > d ? along : 0), z + (w > d ? 0 : along));
      const h = f.height + Math.sin(i * 7) * 0.12;
      m.add(new THREE.CylinderGeometry(0.15, 0.17, h + 0.4, 6), [bark, oak, '#795135'][i % 3], along, y + h / 2 - 0.2, 0);
      m.add(new THREE.ConeGeometry(0.15, 0.32, 6), '#bd9054', along, y + h + 0.16, 0);
      for (const dy of [0.45, 1.32]) m.box(bark, along, y + dy, 0.16, 0.36, 0.14, 0.1);
    }
  }
  return parts.length ? timberMesh(new Mason(parts)) : null;
}

/** Ahşap gözetleme kulesi. Hasar ve yıkım için her kule ayrı bir mesh. */
export function watchtower() {
  const m = new Mason([]);
  for (const sign of [-1, 1]) {
    for (const cross of [-1, 1]) {
      m.box(bark, sign * 1.45, 1.92, cross * 1.45, 0.29, 5.84, 0.29);
      m.add(new THREE.BoxGeometry(4.2, 0.16, 0.13).rotateZ(cross * 0.76), oak, 0, 1.55, sign * 1.5);
      m.add(new THREE.BoxGeometry(0.13, 0.16, 4.2).rotateX(cross * 0.76), oak, sign * 1.5, 1.55, 0);
    }
    for (const y of [0.28, 2.88, 3.98, 4.8]) {
      m.box(bark, 0, y, sign * 1.54, 3.55, 0.18, 0.16);
      m.box(bark, sign * 1.54, y, 0, 0.16, 0.18, 3.55);
    }
    for (let i = 0; i < 10; i++) {
      const x = (i - 4.5) * 0.34;
      const wood = i % 2 ? oak : '#ad7748';
      m.box(wood, x, 3.54, sign * 1.6, 0.32, 0.82, 0.11);
      m.box(wood, sign * 1.6, 3.54, x, 0.11, 0.82, 0.32);
    }
    m.box(red, 0, 3.45, sign * 1.72, 0.96, 1.15, 0.05);
    m.box(flax, 0, 2.98, sign * 1.76, 0.96, 0.08, 0.06);
    m.add(new THREE.OctahedronGeometry(0.27).scale(1, 1.4, 0.15), flax, 0, 3.54, sign * 1.76);
  }
  m.box(oak, 0, 3.04, 0, 3.66, 0.2, 3.66);
  m.box(bark, 0, 4.92, 0, 4.12, 0.18, 4.12);
  m.add(new THREE.ConeGeometry(2.94, 1.62, 4), '#873c30', 0, 5.81, 0, Math.PI / 4);
  m.add(new THREE.SphereGeometry(0.14, 8, 5), flax, 0, 6.62, 0);
  m.box(bark, 0, 7.07, 0, 0.08, 1.06, 0.08);
  m.box(red, 0.58, 7.26, 0, 1.14, 0.56, 0.07);
  return timberMesh(m);
}

/** Dilimli kumaş çatı, çift renkli saçak ve iki yönde giriş. */
export function commandTent() {
  const m = new Mason([]);
  const panels = 16, step = Math.PI * 2 / panels;
  m.add(new THREE.CylinderGeometry(2.94, 3.14, 3.34, panels), '#e6cc98', 0, 1.07, 0);
  for (let i = 0; i < panels; i++) {
    const theta = i * step;
    const panel = new Mason(m.parts, 0, 0, 0, theta);
    const color = i % 2 ? '#90252a' : '#bd4231';
    for (const [top, bottom, height, y] of [[0.15, 1.14, 1.34, 4.81], [1.14, 3.62, 1.4, 3.44]]) {
      panel.add(new THREE.CylinderGeometry(top, bottom, height, 1, 1, true, -step / 2, step), color, 0, y, 0);
    }
    panel.box(flax, 0, 2.73, 3.54, 1.42, 0.1, 0.12);
    panel.box(color, 0, 2.49, 3.52, 1.39, 0.38, 0.1);
    panel.add(new THREE.OctahedronGeometry(0.13).scale(1, 1.3, 0.4), flax, 0, 2.5, 3.59);
    if (i % 8 === 0) {
      panel.box('#38211e', 0, 0.95, 3.15, 1.48, 2.6, 0.09);
      for (const sign of [-1, 1]) {
        panel.add(new THREE.BoxGeometry(0.48, 2.94, 0.15).rotateZ(sign * 0.22), red, sign * 0.64, 1.11, 3.22);
      }
    } else {
      panel.box(red, 0, 0.98, 3.09, 0.14, 3.08, 0.14);
    }
  }
  m.add(new THREE.SphereGeometry(0.21, 8, 6), flax, 0, 5.5, 0);
  return timberMesh(m);
}
