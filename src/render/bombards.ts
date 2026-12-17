import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Mason } from './architecture';

export type Bombard = 'sahi' | 'great' | 'hafifTop';
export type Detail = 'near' | 'mid' | 'far';
type Profile = [number, number][];

// Lathe coordinates are axial distance and radius. The inside turns back
// toward the breech, leaving an actual recess behind the muzzle.
function turning(points: Profile, n: number) {
  return new T.LatheGeometry(
    points.map(([z, r]) => new T.Vector2(r, z)),
    n,
  ).rotateX(Math.PI / 2);
}

export function castBombard(kind: Bombard, detail: Detail) {
  const light = kind === 'hafifTop',
    royal = kind === 'great';
  const near = detail === 'near',
    far = detail === 'far';
  const n = near ? 36 : far ? 10 : 18;
  const b = new Mason([]),
    c = new Mason([]);
  const iron = '#343333',
    edge = '#605c53',
    oak = light ? '#804724' : '#714126',
    heart = '#452717',
    brass = royal ? '#edbd5b' : '#c5944d';
  const bronze = light ? '#776046' : royal ? '#695032' : '#866338';
  const length = light ? 0.58 : royal ? 1.07 : 1;
  const radius = light ? 0.5 : royal ? 1.16 : 1;
  const band = (z: number, r: number, w: number, color: string) => {
    const a = w / 2;
    b.add(
      turning(
        [
          [-a, r - 0.024],
          [-a * 0.66, r],
          [a * 0.66, r],
          [a, r - 0.024],
        ],
        n,
      ),
      color,
      0,
      0,
      z,
    );
  };
  const tube: Profile = far
    ? [
        [-1.8, 0],
        [-1.7, 0.42],
        [1.55, 0.345],
        [1.8, 0.4],
        [1.8, 0.25],
      ]
    : [
        [-1.85, 0],
        [-1.83, 0.24],
        [-1.76, 0.39],
        [-1.69, 0.43],
        [-1.52, 0.43],
        [-0.65, 0.397],
        [-0.55, 0.421],
        [-0.29, 0.421],
        [-0.22, 0.39],
        [1.35, 0.336],
        [1.56, 0.36],
        [1.64, 0.4],
        [1.77, 0.4],
        [1.8, 0.375],
        [1.8, 0.266],
      ];
  b.add(turning(tube, n), bronze, 0, 0, 0);
  b.add(
    turning(
      [
        [1.8, far ? 0.25 : 0.266],
        [1.76, 0.245],
        [0.83, 0.245],
        [0.83, 0],
      ],
      n,
    ),
    '#160f0c',
    0,
    0,
    0,
  );
  if (!far) {
    band(1.71, 0.416, 0.1, brass);
    band(-0.42, 0.451, 0.19, royal ? brass : '#54422c');
    for (const [z, r] of [
      [-1.56, 0.451],
      [-0.63, 0.425],
      [0.31, 0.397],
      [1.37, 0.357],
    ])
      band(z, r, 0.072, brass);
    if (near) {
      for (const [z, r] of [
        [-1.43, 0.44],
        [-0.73, 0.42],
        [-0.21, 0.41],
        [0.41, 0.386],
        [1.27, 0.35],
        [1.57, 0.385],
      ])
        band(z, r, 0.036, '#473924');
      // Cast lifting eyes and touch hole.
      for (const z of [-1.12, 0.64]) {
        const y = z < 0 ? 0.396 : 0.34;
        b.add(new T.TorusGeometry(0.117, 0.028, 6, 16).rotateY(Math.PI / 2), bronze, 0, y + 0.045, z);
        for (const dz of [-0.11, 0.11]) b.box(brass, 0, y + 0.017, z + dz, 0.115, 0.06, 0.105);
      }
      b.add(new T.CylinderGeometry(0.056, 0.067, 0.05, 12), brass, 0, 0.435, -1.64);
      b.add(new T.CylinderGeometry(0.027, 0.027, 0.01, 10), iron, 0, 0.46, -1.64);
      for (const z of royal ? [-0.42, 1.05, -1.32] : [-0.42]) {
        const r = z < -1 ? 0.421 : z > 0 ? 0.35 : 0.453;
        for (let i = 0; i < 20; i++) {
          const a = (i * Math.PI) / 10;
          b.add(
            new T.OctahedronGeometry(royal ? 0.066 : 0.044).scale(1, 0.32, 1).rotateZ(-a),
            z === -0.42 && royal ? iron : brass,
            r * Math.sin(a),
            r * Math.cos(a),
            z,
          );
        }
      }
    }
  }
  const y = light ? 0.86 : royal ? 0.99 : 0.91;
  const bolt = (x: number, y: number, z: number) =>
    c.add(new T.CylinderGeometry(0.036, 0.036, 0.035, 6).rotateZ(Math.PI / 2), edge, x, y, z);
  if (light) {
    // Two open spoked wheels with iron tyres, a common axle and a trailing stock.
    c.box(iron, 0, 0.58, 0.24, 1.65, 0.13, 0.15);
    for (const side of [-1, 1]) {
      const x = side * 0.685;
      const wheel = (r: number, w: number, d: number, color: string) => {
        const a = d / 2;
        c.add(
          turning(
            [
              [-a, r - w],
              [-a, r],
              [a, r],
              [a, r - w],
              [-a, r - w],
            ],
            near ? 28 : far ? 8 : 14,
          ).rotateY(Math.PI / 2),
          color,
          x,
          0.58,
          0.24,
        );
      };
      wheel(0.58, 0.095, 0.13, far ? iron : oak);
      if (!far) wheel(0.59, 0.025, 0.145, iron);
      const spokes = far ? 3 : 6;
      for (let i = 0; i < spokes; i++)
        c.add(
          new T.BoxGeometry(0.061, 1, 0.054).rotateX((i * Math.PI) / spokes),
          near && i % 2 ? '#a46736' : oak,
          x,
          0.58,
          0.24,
        );
      c.add(new T.CylinderGeometry(0.13, 0.13, 0.26, far ? 6 : 14).rotateZ(Math.PI / 2), heart, x, 0.58, 0.24);
      if (!far)
        c.add(new T.CylinderGeometry(0.085, 0.085, 0.044, 10).rotateZ(Math.PI / 2), brass, side * 0.824, 0.58, 0.24);
      c.add(new T.BoxGeometry(0.135, 0.21, 2.38).rotateX(-0.286), oak, side * 0.303, 0.414, -0.59);
      c.box(heart, side * 0.303, 0.75, 0.22, 0.155, 0.31, 0.76);
      if (!far) {
        c.box(iron, side * 0.303, 0.91, 0.26, 0.17, 0.055, 0.23);
        c.box('#552b4f', side * 0.384, 0.737, 0.22, 0.014, 0.132, 0.7);
        if (near) {
          for (const z of [-0.08, 0.1, 0.33, 0.52]) bolt(side * 0.4, 0.74, z);
          for (let i = 0; i < 12; i++) {
            const a = (i * Math.PI) / 6;
            bolt(side * 0.755, 0.58 + 0.53 * Math.cos(a), 0.24 + 0.53 * Math.sin(a));
          }
        }
      }
    }
    for (const z of [-1.65, -0.84, 0.5]) c.box(z < -1 ? iron : oak, 0, 0.414 + (z + 0.59) * 0.294, z, 0.76, 0.14, 0.16);
    if (near) c.add(new T.TorusGeometry(0.102, 0.026, 6, 16).rotateX(Math.PI / 2), iron, 0, 0.105, -1.8);
  } else {
    // Heavy bombard on a braced oak sled, with transverse sleepers and straps.
    for (const z of far ? [-1.23, 1.23] : [-1.3, -0.54, 0.34, 1.22]) c.box(heart, 0, 0.102, z, 1.68, 0.204, 0.28);
    c.box(oak, 0, 0.34, 0, 1.21, 0.31, 3.16);
    for (const side of [-1, 1]) {
      c.box(oak, side * 0.495, 0.635, 0.04, 0.27, 0.325, 3.21);
      c.box(heart, side * 0.646, 0.38, 0.04, 0.102, 0.31, 3.26);
      if (!far) {
        c.box(royal ? '#842122' : '#985d32', side * 0.634, 0.664, 0.04, 0.025, 0.116, 3.12);
        for (const z of [-1.3, -0.54, 0.34, 1.22]) {
          c.box(iron, side * 0.683, 0.493, z, 0.105, 0.615, 0.125);
          c.box(edge, side * 0.522, 0.802, z, 0.425, 0.04, 0.126);
          if (near) {
            for (const h of [0.3, 0.665]) bolt(side * 0.75, h, z);
            c.add(new T.BoxGeometry(0.142, 0.73, 0.147).rotateZ(side * 0.36), oak, side * 0.755, 0.44, z + 0.17);
          }
        }
        if (near)
          for (const z of [-1.04, -0.83, 0.73, 0.94]) {
            c.box('#bd925d', side * 0.49, 0.811, z, 0.29, 0.03, 0.046);
            c.box('#ad7e46', side * 0.697, 0.5, z, 0.031, 0.61, 0.046);
          }
      }
    }
    c.box(heart, 0, 0.685, -1.607, 1.41, 0.81, 0.175);
  }
  const tubeGeo = mergeGeometries(b.parts)!.scale(radius, radius, length);
  const bedGeo = mergeGeometries(c.parts)!;
  return { tubeGeo, bedGeo, y };
}

export function makeBombard(kind: Bombard, cache = new Map<string, ReturnType<typeof castBombard>>()) {
  const root = new T.Group();
  const get = (level: Detail) => {
    const key = kind + level;
    if (!cache.has(key)) cache.set(key, castBombard(kind, level));
    return cache.get(key)!;
  };
  const initial = get('near');
  const barrel = new T.Mesh(
    initial.tubeGeo,
    new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.39, roughness: 0.43 }),
  );
  const carriage = new T.Mesh(initial.bedGeo, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 }));
  barrel.position.set(0, initial.y, 0.3);
  barrel.rotation.x = -0.08;
  barrel.castShadow = carriage.castShadow = true;
  root.add(barrel, carriage);
  let level: Detail = 'near';
  root.userData.detail = (height: number) => {
    const next = height > 76 ? 'far' : height > 34 ? 'mid' : 'near';
    if (next === level) return;
    level = next;
    const pair = get(level);
    barrel.geometry = pair.tubeGeo;
    carriage.geometry = pair.bedGeo;
  };
  return { root, barrel, carriage, kind: kind === 'great' ? 'sahi' : kind };
}
