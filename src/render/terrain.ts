import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameMap } from '../sim/map';
import { sampleHeight } from '../sim/map';
import { groundHeight, isCity, segDist, roadAmount, roadSegments, SKIRT, vnoise, type RoadSegment } from './ground';
import type { planVegetation } from './nature';
import { applyMasonry } from './masonry';

/** Arazi gölgelendiricisinin paylaşılan zamanı (bulut gölgeleri kayar). */
export const groundUniforms = { uTime: { value: 0 } };

const GLSL_NOISE = /* glsl */ `
float gh21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gvn(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(gh21(i), gh21(i + vec2(1.0, 0.0)), u.x), mix(gh21(i + vec2(0.0, 1.0)), gh21(i + vec2(1.0, 1.0)), u.x), u.y);
}
`;

// R: tekerlek izleri, G: bitki ve kaya diplerinde temas gölgesi.
// Yalnız harita yüklenirken hazırlanır, piksel başına tek doku okuması.
type PlantPlan = ReturnType<typeof planVegetation>;
function fieldDetail(map: GameMap, plan: PlantPlan) {
  const scale = 4;
  const w = map.width * scale, h = map.depth * scale;
  const pixels = new Uint8Array(w*h*2);
  function stamp(x0:number,z0:number,x1:number,z1:number,channel:number,weight:(x:number,z:number)=>number) {
    for (let j=Math.max(0, Math.floor(z0*scale)); j<Math.min(h,z1*scale); j++) {
      for (let i=Math.max(0, Math.floor(x0*scale)); i<Math.min(w,x1*scale); i++) {
        const k = (j*w+i)*2+channel;
        pixels[k] = Math.max(pixels[k], Math.round(weight((i+.5)/scale,(j+.5)/scale)*255));
      }
    }
  }
  for (const {ax,az,bx,bz} of roadSegments(map)) {
    stamp(Math.min(ax,bx)-2, Math.min(az,bz)-2, Math.max(ax,bx)+2, Math.max(az,bz)+2, 0, (x,z) => {
      const wobble = (vnoise(x*.15,z*.15)-.5)*1.6;
      const d = segDist(x+wobble,z+wobble*.6,ax,az,bx,bz);
      return 1-THREE.MathUtils.smoothstep(Math.abs(d-.71),.055,.27);
    });
  }
  function shade(x:number,z:number,r:number) {
    stamp(x-r,z-r,x+r,z+r,1,(px,pz) => {
      const v = Math.max(0, 1-((px-x)**2+(pz-z)**2)/(r*r));
      return v*v;
    });
  }
  for (const list of [plan.cypress,plan.olive,plan.pine,plan.bush]) {
    for (const t of list) shade(t.x,t.z,t.s*(list === plan.bush ? 1.24 : 1.88));
  }
  for (const f of map.features) if (f.kind === 'rock') shade(f.x,f.z,f.radius*1.72);
  const texture = new THREE.DataTexture(pixels,w,h,THREE.RGFormat);
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Zemin malzemesi: köşe rengi temel tonu verir, fragment gölgelendirici dünya koordinatında
 * çim dokusu, kuru lekeler, yol tekerlek izi, şehir taş döşemesi, ıslak kıyı ve kayan bulut gölgesi ekler.
 * aMask = (yol, şehir, ıslak).
 */
function groundMaterial(map: GameMap, plan?: PlantPlan): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 });
  const detail = plan && fieldDetail(map,plan);
  if (detail) {
    mat.defines = { ...mat.defines, FIELD_DETAIL: 1 };
    mat.addEventListener('dispose', () => detail.dispose());
  }
  mat.onBeforeCompile = (sh) => {
    if (detail) {
      sh.uniforms.uField = { value: detail };
      sh.uniforms.uExtent = { value: new THREE.Vector2(map.width,map.depth) };
    }
    sh.uniforms.uTime = groundUniforms.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aMask;\nvarying vec3 vMask;\nvarying vec3 vGPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvMask = aMask;\nvGPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform sampler2D uField;\nuniform vec2 uExtent;\nvarying vec3 vMask;\nvarying vec3 vGPos;\n' + GLSL_NOISE)
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        {
          vec2 p = vGPos.xz;
          float n1 = gvn(p * 0.07);
          float n2 = gvn(p * 0.55);
          float n3 = gvn(p * 2.3);
          float n4 = gvn(p * 8.0);
          vec3 col = diffuseColor.rgb;
          float grass = (1.0 - vMask.x) * (1.0 - vMask.y) * (1.0 - vMask.z);
          col *= 0.88 + 0.16 * n2 + 0.10 * n3 - 0.07 * n4;
          col = mix(col, col * vec3(1.13, 1.06, 0.78), grass * smoothstep(0.55, 0.8, n1) * 0.7);
          // Çayırda kuru yamalar ve yol kenarındaki düzensiz toprak geçişi.
          float patchMix = n1 * 0.48 + n2 * 0.34 + n3 * 0.18;
          col *= mix(vec3(1.0), mix(vec3(0.62,0.82,0.72),vec3(1.29,1.08,0.91),
            smoothstep(0.32,0.69,patchMix)),grass);
          float shoulder = 4.0 * vMask.x * (1.0 - vMask.x);
          col *= 1.0 + shoulder * (n3 * 0.38 + n4 * 0.2 - 0.34);
          col *= 0.96 + 0.08 * gvn(p * 23.0);
          col = mix(col, col * vec3(1.06, 1.08, 0.86), grass * smoothstep(0.7, 0.9, n4) * 0.5);
          // Yol: çakıl ve tekerlek izleri
          #ifdef FIELD_DETAIL
          vec2 detailMask = texture2D(uField, p / uExtent).rg;
          col *= 1.0 - detailMask.g * .49;
          float wear = vMask.x * (1.0 - vMask.y);
          col *= 1.0 + wear * (.24 * (n4-.5) - detailMask.r * (.19 + .18*n2));
          float grit = smoothstep(.72,.93,n4) * smoothstep(.26,.65,n3);
          col += vec3(.105,.081,.05) * grit * (shoulder + vMask.z);
          #endif
          // Şehir: kaydırmalı taş döşeme
          if (vMask.y > 0.01) {
            vec2 g = p / vec2(1.3, 0.85);
            g.x += step(1.0, mod(floor(g.y), 2.0)) * 0.5;
            vec2 cell = floor(g);
            vec2 f = fract(g);
            float m = min(min(f.x, 1.0 - f.x) * 1.3, min(f.y, 1.0 - f.y) * 0.85);
            float line = smoothstep(0.025, 0.07, m);
            vec3 paved = col * (0.82 + 0.3 * gh21(cell)) * mix(0.62, 1.0, line);
            col = mix(col, paved, vMask.y * (0.49 + 0.51 * vMask.x));
          }
          col *= 1.0 - vMask.z * 0.28;
          // Bulut gölgeleri
          vec2 cp = p + uTime * vec2(1.4, 0.6);
          float cl = gvn(cp * 0.011) * 0.65 + gvn(cp * 0.033) * 0.35;
          col *= mix(1.0, 0.8, smoothstep(0.52, 0.72, cl));
          diffuseColor.rgb = col;
        }`,
      );
  };
  return mat;
}

const C = {
  grass: new THREE.Color('#7b8d48'),
  lush: new THREE.Color('#5f7d3a'),
  dry: new THREE.Color('#a3975f'),
  mud: new THREE.Color('#5a4b35'),
  sand: new THREE.Color('#8f7d58'),
  road: new THREE.Color('#9d8461'),
  city: new THREE.Color('#a49577'),
  camp: new THREE.Color('#8c7a55'),
};

function groundColor(map: GameMap, roads: RoadSegment[], x: number, z: number, h: number, c: THREE.Color): [number, number, number] {
  const dRiver = Math.abs(z - map.riverZ(x));
  c.copy(C.grass).lerp(C.dry, Math.min(1, Math.max(0, h / 5)));
  c.lerp(C.lush, Math.max(0, 1 - dRiver / 14) * 0.8);
  let wet = 0;
  if (h < 0.15) {
    wet = Math.min(1, (0.15 - h) / 0.5);
    c.lerp(C.sand, Math.min(1, (0.15 - h) / 0.4));
    if (h < -0.5) c.lerp(C.mud, Math.min(1, (-0.5 - h) / 0.6));
  }
  const road = h > -0.3 ? roadAmount(map, roads, x, z) : 0;
  c.lerp(C.road, road);
  // Ordugâhlar: çiğnenmiş toprak
  for (const p of map.points) {
    if (p.baseOf === undefined) continue;
    const d = Math.hypot(x - p.x, z - p.z);
    c.lerp(C.camp, Math.max(0, 1 - d / 13) * 0.75);
  }
  const city = isCity(map, z) ? Math.min(1, (z - 103) / 2) : 0;
  if (city > 0) {
    // Bahçeler: şehirde yer yer çimen kalır
    const garden = Math.max(0, vnoise(x * 0.08, z * 0.08) - 0.55) * 2.2;
    c.lerp(C.city, city * (1 - Math.min(0.85, garden)) * (1 - road * 0.3));
  }
  return [road, city, wet];
}

function buildGround(geo: THREE.BufferGeometry, map: GameMap, height: (x: number, z: number) => number): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const mask = new Float32Array(pos.count * 3);
  const roads = roadSegments(map);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const h = height(x, z);
    pos.setY(i, h);
    const m = groundColor(map, roads, x, z, h, c);
    colors.set([c.r, c.g, c.b], i * 3);
    mask.set(m, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aMask', new THREE.BufferAttribute(mask, 3));
  geo.computeVertexNormals();
}

/** Oynanan arazi: sim'in yükseklik haritasından; zemine tıklama bu mesh'e yapılır. */
export function createTerrain(map: GameMap, plan?: PlantPlan): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(map.width, map.depth, map.width, map.depth);
  geo.rotateX(-Math.PI / 2);
  geo.translate(map.width / 2, 0, map.depth / 2);
  buildGround(geo, map, (x, z) => map.heights[Math.round(z) * (map.width + 1) + Math.round(x)]);
  const mesh = new THREE.Mesh(geo, groundMaterial(map,plan));
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return mesh;
}

/** Harita dışındaki dekor arazisi (tepeler, dere devamı); oynanan alanın altına 2 m taşar, biraz alçakta. */
export function createBackdropTerrain(map: GameMap): THREE.Mesh {
  const step = 2;
  const size = map.width + SKIRT * 2;
  const n = size / step;
  const full = new THREE.PlaneGeometry(size, size, n, n);
  full.rotateX(-Math.PI / 2);
  full.translate(map.width / 2, 0, map.depth / 2);
  // İçerideki üçgenleri at (oynanan arazi zaten orada)
  const pos = full.attributes.position as THREE.BufferAttribute;
  const idx = full.index!;
  const keep: number[] = [];
  const inside = (i: number) => {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    return x > 2 && x < map.width - 2 && z > 2 && z < map.depth - 2;
  };
  for (let t = 0; t < idx.count; t += 3) {
    const a = idx.getX(t);
    const b = idx.getX(t + 1);
    const c = idx.getX(t + 2);
    if (inside(a) && inside(b) && inside(c)) continue;
    keep.push(a, b, c);
  }
  full.setIndex(keep);
  buildGround(full, map, (x, z) => {
    const inMap = x >= 0 && x <= map.width && z >= 0 && z <= map.depth;
    return groundHeight(map, x, z) - (inMap ? 0.35 : 0);
  });
  const mesh = new THREE.Mesh(full, groundMaterial(map));
  mesh.receiveShadow = true;
  mesh.name = 'backdrop-terrain';
  return mesh;
}

/** Yıkılamaz duvarlar (harabeler), köprüler, bağ çitleri ve kayalar. */
export function createFeatures(map: GameMap): THREE.Group {
  const group = new THREE.Group();

  const stone = applyMasonry(new THREE.MeshStandardMaterial({ color: '#cfc3aa', roughness: 0.92 }));
  const plank = new THREE.MeshStandardMaterial({ color: '#7a5634', roughness: 0.85 });
  const wood = new THREE.MeshStandardMaterial({ color: '#6e4b2d', roughness: 0.85 });
  const vineMat = new THREE.MeshStandardMaterial({ color: '#4f6b2c', roughness: 1 });
  const rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true });

  // Çitler çok parçalı: tek geometride birleştirilir (draw call bütçesi)
  const fenceWood: THREE.BufferGeometry[] = [];
  const fenceVine: THREE.BufferGeometry[] = [];
  const placed = (g: THREE.BufferGeometry, x: number, y: number, z: number, rotY: number) =>
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY), new THREE.Vector3(1, 1, 1)));

  for (const f of map.features) {
    if (f.kind === 'wall') {
      if (f.destructible) continue; // WallRenderer çizer (hasar / moloz)
      const w = f.maxX - f.minX;
      const d = f.maxZ - f.minZ;
      const cx = (f.minX + f.maxX) / 2;
      const cz = (f.minZ + f.maxZ) / 2;
      const base = Math.min(
        sampleHeight(map, f.minX, f.minZ),
        sampleHeight(map, f.maxX, f.maxZ),
        sampleHeight(map, f.minX, f.maxZ),
        sampleHeight(map, f.maxX, f.minZ),
      );
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, f.height + 1, d), stone);
      wall.position.set(cx, base + (f.height + 1) / 2 - 1, cz);
      wall.castShadow = wall.receiveShadow = true;
      group.add(wall);
      if (f.height >= 4) {
        // Mazgallar
        const count = Math.floor(w / 1.6);
        for (let i = 0; i < count; i++) {
          const m = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, d), stone);
          m.position.set(f.minX + 0.8 + i * 1.6, base + f.height + 0.4, cz);
          m.castShadow = true;
          group.add(m);
        }
      }
    } else if (f.kind === 'bridge') {
      const w = f.maxX - f.minX;
      const d = f.maxZ - f.minZ;
      const cx = (f.minX + f.maxX) / 2;
      const cz = (f.minZ + f.maxZ) / 2;
      // Enine kalaslar (hafif farklı tonlar), altında kirişler ve kazıklar
      const planks: THREE.BufferGeometry[] = [];
      const beams: THREE.BufferGeometry[] = [];
      const tint = new THREE.Color();
      for (let z = f.minZ + 0.2, i = 0; z < f.maxZ - 0.1; z += 0.42, i++) {
        const g = placed(new THREE.BoxGeometry(w + (i % 3) * 0.12, 0.12, 0.38), cx + ((i * 37) % 5) * 0.03, 0.56, z, 0);
        tint.set('#7a5634').offsetHSL(0, 0, ((i * 53) % 7) * 0.012 - 0.04);
        const col = new Float32Array(g.attributes.position.count * 3);
        for (let k = 0; k < col.length; k += 3) col.set([tint.r, tint.g, tint.b], k);
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        planks.push(g);
      }
      for (const bx of [f.minX + 0.6, cx, f.maxX - 0.6]) beams.push(placed(new THREE.BoxGeometry(0.3, 0.3, d), bx, 0.35, cz, 0));
      for (let z = f.minZ + 2; z < f.maxZ - 1; z += 2.4) {
        for (const bx of [f.minX + 0.6, f.maxX - 0.6]) beams.push(placed(new THREE.CylinderGeometry(0.16, 0.18, 2.6, 6), bx, -0.9, z, 0));
      }
      for (const side of [f.minX + 0.12, f.maxX - 0.12]) {
        beams.push(placed(new THREE.BoxGeometry(0.14, 0.12, d), side, 1.25, cz, 0));
        for (let z = f.minZ + 0.3; z <= f.maxZ; z += 1.6) beams.push(placed(new THREE.BoxGeometry(0.14, 0.75, 0.14), side, 0.92, z, 0));
      }
      const deck = new THREE.Mesh(mergeGeometries(planks), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }));
      deck.castShadow = deck.receiveShadow = true;
      const frame = new THREE.Mesh(mergeGeometries(beams), plank);
      frame.castShadow = true;
      group.add(deck, frame);
    } else if (f.kind === 'fence') {
      const len = Math.hypot(f.bx - f.ax, f.bz - f.az);
      const angle = Math.atan2(f.bx - f.ax, f.bz - f.az);
      const posts = Math.ceil(len / 1.5);
      for (let i = 0; i <= posts; i++) {
        const t = i / posts;
        const x = f.ax + (f.bx - f.ax) * t;
        const z = f.az + (f.bz - f.az) * t;
        fenceWood.push(placed(new THREE.BoxGeometry(0.14, 1.1, 0.14), x, sampleHeight(map, x, z) + 0.55, z, 0));
        if (i < posts) {
          const nx = f.ax + (f.bx - f.ax) * ((i + 1) / posts);
          const nz = f.az + (f.bz - f.az) * ((i + 1) / posts);
          const mx = (x + nx) / 2;
          const mz = (z + nz) / 2;
          const h = sampleHeight(map, mx, mz);
          for (const y of [0.45, 0.85]) {
            fenceWood.push(placed(new THREE.BoxGeometry(0.06, 0.08, len / posts), mx, h + y, mz, angle));
          }
          // Asma yaprakları
          fenceVine.push(placed(new THREE.BoxGeometry(0.35, 0.6, len / posts), mx, h + 0.6, mz, angle));
        }
      }
    } else {
      const rock = new THREE.Mesh(rockGeometry(f.radius, f.x * 13.1 + f.z), rockMat);
      rock.position.set(f.x, sampleHeight(map, f.x, f.z) + f.radius * 0.35, f.z);
      rock.scale.set(1, 0.7, 1);
      rock.rotation.y = f.x * 1.7;
      rock.castShadow = rock.receiveShadow = true;
      group.add(rock);
    }
  }
  for (const [geos, mat] of [[fenceWood, wood], [fenceVine, vineMat]] as const) {
    if (!geos.length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(geos), mat);
    mesh.castShadow = true;
    group.add(mesh);
  }
  return group;
}

/** Pürüzlü kaya: köşeleri tohumlu oynatılmış ikosahedron, üstü yosunlu açık ton. */
function rockGeometry(radius: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(radius, 1);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const base = new THREE.Color('#857f74');
  const moss = new THREE.Color('#6f7a4a');
  const c = new THREE.Color();
  const jitter = new Map<string, number>();
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
    let k = jitter.get(key);
    if (k === undefined) {
      const s = Math.sin(seed + i * 12.9898) * 43758.5453;
      // Görünen kaya engel alanını aşmasın (askerler içine gömülmesin)
      k = 0.74 + (s - Math.floor(s)) * 0.24;
      jitter.set(key, k);
    }
    pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k, pos.getZ(i) * k);
    const up = pos.getY(i) / radius;
    c.copy(base).offsetHSL(0, 0, (k - 1) * 0.3).lerp(moss, Math.max(0, up - 0.3) * 0.8);
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
