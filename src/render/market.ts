import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MARKET_STALLS, sampleHeight, type GameMap } from '../sim/map';
import { Mason } from './architecture';

/** Tezgâh ve araba parçaları aynı taş temeller üzerinde, tek çizim çağrısında. */
export function ruinedMarket(map: GameMap) {
  const parts: THREE.BufferGeometry[] = [];
  const timber = '#65402a', oak = '#ae7945', linen = '#e5c992';
  for (const [index, stall] of MARKET_STALLS.entries()) {
    const { minX, maxX, minZ, maxZ, height } = stall;
    const side = index === 0 ? -1 : 1;
    const x = (minX + maxX) / 2, z = (minZ + maxZ) / 2;
    const floor = Math.min(...[minX, maxX].flatMap(px => [minZ, maxZ].map(pz => sampleHeight(map, px, pz)))) + height;
    const m = new Mason(parts, x, floor, z, -side * Math.PI / 2);
    // Kırık arka duvar, kademeli taş sıraları ve eğik kiriş.
    for (let row = 0; row < 6; row++) {
      for (let i = 0; i < 7; i++) {
        if (row >= [6, 5, 3, 2, 1, 1, 2][i]) continue;
        m.box(['#b9a284', '#957e68', '#ceba97'][(row + i) % 3],
          -2.55 + i * 0.8 + (row % 2) * 0.25, 0.21 + row * 0.43, -0.74, 0.78, 0.42, 0.5);
      }
    }
    m.add(new THREE.BoxGeometry(2.6, 0.17, 0.18).rotateZ(-0.49), timber, -0.25, 1.53, -0.55);
    for (const px of [-2.7, -0.3]) {
      m.box(timber, px, 1.03, 0.72, 0.13, 2.06, 0.13);
      m.box(oak, px, 0.39, 0.1, 0.15, 0.78, 0.16);
    }
    m.box(timber, -1.5, 2.04, 0.72, 2.92, 0.14, 0.15);
    m.box(oak, -1.5, 0.82, 0.26, 2.8, 0.12, 0.95);
    for (let i = 0; i < 8; i++) {
      const px = -2.9 + (i + 0.5) * 0.35;
      const color = i % 2 ? linen : side < 0 ? '#943e2a' : '#387772';
      if (i === 6 && side > 0) continue;
      m.add(new THREE.BoxGeometry(0.35, 0.055, 1.95).rotateX(0.28), color, px, 2.31, 0.04);
      m.box(color, px, 1.93, 0.97, 0.35, i === 2 ? 0.14 : 0.29, 0.05);
    }
    for (let i = 0; i < 3; i++) {
      m.add(new THREE.CylinderGeometry(0.14, 0.21, 0.42, 8), '#b05f37', -2.42 + i * 0.45, 1.09, 0.32);
    }
    // Terk edilmiş iki tekerli yük arabası.
    m.box(timber, 1.75, 0.57, 0.15, 1.84, 0.14, 1.06);
    for (const sign of [-1, 1]) {
      m.box(oak, 1.04, 0.43, 0.15 + sign * 0.39, 2.77, 0.09, 0.1);
      for (let i = 0; i < 3; i++) m.box(oak, 1.75, 0.72 + i * 0.18, 0.15 + sign * 0.5, 1.84, 0.15, 0.09);
      const wz = 0.15 + sign * 0.68;
      m.add(new THREE.TorusGeometry(0.46, 0.06, 5, 14), timber, 1.8, 0.52, wz);
      for (let i = 0; i < 4; i++) {
        m.add(new THREE.BoxGeometry(0.9, 0.055, 0.055).rotateZ(i * Math.PI / 4), oak, 1.8, 0.52, wz);
      }
      m.add(new THREE.DodecahedronGeometry(0.39), linen, 1.75 + sign * 0.41, 0.97, 0.15);
    }
  }
  const mesh = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94 }));
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
