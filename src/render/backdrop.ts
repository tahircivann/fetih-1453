import { Mason } from './architecture';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameMap, WallObstacle } from '../sim/map';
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

export function garrisonHouse(f: WallObstacle, seed: number) {
  const parts: THREE.BufferGeometry[] = [];
  house(parts, new Rng(seed), 0, 0, 0, true, f);
  const geo = mergeGeometries(parts)!;
  geo.computeVertexNormals();
  return geo;
}

function house(parts: THREE.BufferGeometry[], rng: Rng, x: number, z: number, y: number, near = true, lot?: WallObstacle) {
  const w = lot ? lot.maxX-lot.minX : rng.range(3, 6);
  const d = lot ? lot.maxZ-lot.minZ : rng.range(3, 5.5);
  const h = lot?.height ?? rng.range(2.6, 5.5);
  const ry = lot ? 0 : rng.int(0, 4) * (Math.PI / 2) + rng.range(-0.08, 0.08);
  const wall = new THREE.Color(PLASTER[rng.int(0, PLASTER.length)]).offsetHSL(0, 0, rng.range(-0.04, 0.03));
  const roof = new THREE.Color(ROOF[rng.int(0, ROOF.length)]).offsetHSL(0, 0, rng.range(-0.04, 0.04));
  parts.push(at(colored(new THREE.BoxGeometry(w, h + 1, d), wall), x, y + (h + 1) / 2 - 1, z, ry));
  const rise = rng.range(1.1, 1.8);
  const local = new Mason(parts,x,y,z,ry);
  // Dar evlerde kısa mahya, uzun cephelerde iki eğimli kiremit çatı.
  const ridge = w > 4.2 ? w*.33 : 0;
  const a = w*.56, b = d*.56;
  const vertices = [
    -a,0,b, a,0,b, a,0,-b, -a,0,-b, -ridge,rise,0, ridge,rise,0,
  ];
  const top = new THREE.BufferGeometry();
  top.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  top.setIndex(ridge ? [0,1,5,0,5,4,1,2,5,2,3,4,2,4,5,3,0,4] : [0,1,4,1,2,4,2,3,4,3,0,4]);
  top.computeVertexNormals();
  parts.push(at(colored(top,roof),x,y+h,z,ry));
  if (!near) return;
  if (lot) {
    // Kiremit sıraları ve bacalar sokağa bakan çatının eğimini izler.
    for (const side of [-1,1]) for (let i=1;i<5;i++) {
      const t=i/5;
      local.box(i%2 ? '#8e442e' : '#c07552', 0,h+rise*(1-t),side*b*t,2*(ridge*(1-t)+a*t),.048,.095);
    }
    const awning = ['#9b3930','#446b6b','#b87829','#805071'][rng.int(0,4)];
    for (const side of [-1,1]) {
      const shop = new Mason(parts,x,y,z,side>0?0:Math.PI);
      for (let i=-3;i<=3;i++) {
        const cloth = i%2 ? awning : '#e8d5a4';
        shop.add(new THREE.BoxGeometry(.61,.08,.91).rotateX(.3),cloth,i*.6,2.1,d/2+.38);
        shop.box(cloth,i*.6,1.88,d/2+.8,.6,.22,.07);
      }
      if (h > 4.5) {
        shop.box('#63351f',0,h-1.6,d/2+.24,4.7,.15,.59);
        shop.box('#80462d',0,h-1.07,d/2+.49,4.7,.11,.08);
        for (let j=-4;j<=4;j++) shop.box('#72422b',j*.56,h-1.35,d/2+.49,.08,.56,.08);
      }
      for (const k of [-1,1]) shop.box('#85573c',k*(w/2-.16),h/2,d/2,.22,h,.14);
    }
  }
  local.box('#623d2e',0,h-.08,0,w*1.12,.17,d*1.12);
  if (ridge) {
    local.box('#ba6846',0,h+rise,0,ridge*2+.18,.15,.18);
    local.box('#bd9977',w*.26,h+rise*.77,-d*.24,.48,rise,.48);
    local.box('#784736',w*.26,h+rise*1.27,-d*.24,.61,.18,.61);
  }
  if (h>4) local.box('#85573c',0,h-2,0,w+.12,.14,d+.12);
  for (const sign of [-1,1]) {
    const angle = sign<0 ? Math.PI : 0;
    for (const k of [-.24,.24]) {
      local.window(k*w,h-1.54,sign*(d/2+.025),.57,1.03,angle);
      local.window(sign*(w/2+.025),h-1.54,k*d,.53,.98,sign*Math.PI/2);
    }
    local.window(0,0,sign*(d/2+.025),.9,1.86,angle);
  }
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
  const drum = new Mason(parts,x,y,z);
  for (const level of [8.78,11.48]) {
    drum.add(new THREE.CylinderGeometry(4.99*s,5.08*s,.32*s,16),'#a5543c',0,level*s,0);
  }
  for (let i=0;i<16;i++) {
    const angle = (i+.5)*Math.PI/8;
    drum.window(Math.sin(angle)*4.77*s,9.42*s,Math.cos(angle)*4.77*s,.85*s,1.66*s,angle);
    const rib = new THREE.TorusGeometry(4.71*s,.065*s,4,10,Math.PI/2);
    drum.add(rib,'#bec2ba',0,11.6*s,0,angle);
  }
  drum.box('#cf9e43',0,17*s,0,.18*s,1.7*s,.18*s);
  drum.box('#cf9e43',0,17.26*s,0,1.15*s,.18*s,.18*s);
  for (let i=0;i<4;i++) {
    const facade = new Mason(parts,x,y,z,i*Math.PI/2);
    if (!i) facade.box('#b47550',0,8.75*s,0,14.4*s,.45*s,14.4*s);
    for (const k of [-5.7,-3.6,3.6,5.7]) {
      facade.window(k*s,3.45*s,7.035*s,1.06*s,2.52*s);
      facade.box('#eedabb',k*s,3.38*s,7.04*s,1.4*s,.2*s,.24*s);
    }
    for (const k of [-1.4,0,1.4]) facade.window(k*s,1.55*s,11.03*s,.79*s,3.2*s);
    facade.box('#ad5c40',0,5.78*s,8.5*s,5.36*s,.37*s,5.35*s);
  }
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    parts.push(at(colored(new THREE.BoxGeometry(5 * s, 6 * s, 5 * s), wall), x + dx * 8.5 * s, y + 3 * s, z + dz * 8.5 * s));
    parts.push(at(colored(new THREE.SphereGeometry(2.6 * s, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), lead), x + dx * 8.5 * s, y + 6 * s, z + dz * 8.5 * s));
  }
}

function tent(parts: THREE.BufferGeometry[], rng: Rng, x: number, z: number, y: number, big: boolean, byz = false) {
  const r = big ? rng.range(3, 4) : rng.range(1.6, 2.2);
  const h = big ? rng.range(3.5, 4.5) : rng.range(2, 2.6);
  const accent = byz ? '#5e3a86' : '#b23a2c';
  const cloth = new THREE.Color(big ? (rng.next() < 0.5 ? accent : '#e9e0cc') : rng.next() < 0.75 ? '#e6dcc4' : '#c9a777').offsetHSL(0, 0, rng.range(-0.03, 0.03));
  const trim = new THREE.Color(byz ? '#4a2c6e' : '#9b2c22');
  if (big) {
    parts.push(at(colored(new THREE.CylinderGeometry(r, r, 1.6, 12), cloth), x, y + 0.8, z));
    parts.push(at(colored(new THREE.ConeGeometry(r * 1.08, h - 1.6, 12), cloth), x, y + 1.6 + (h - 1.6) / 2, z));
    parts.push(at(colored(new THREE.CylinderGeometry(r * 1.09, r * 1.09, 0.3, 12), trim), x, y + 1.65, z));
    parts.push(at(colored(new THREE.SphereGeometry(0.22, 6, 4), new THREE.Color('#d6b04a')), x, y + h + 0.1, z));
  } else {
    parts.push(at(colored(new THREE.ConeGeometry(r, h, 8), cloth), x, y + h / 2, z, rng.range(0, 1)));
  }
}

export function createBackdrop(map: GameMap, rotors: THREE.Mesh[] = [], compact = false): THREE.Group {
  const group = new THREE.Group();
  group.name = 'backdrop';
  const rng = new Rng(1453);
  const parts: THREE.BufferGeometry[] = [];
  const W = map.width;
  const D = map.depth;

  supplyProps(map, parts);
  if (map.front) addFrontScenery(map,parts,group,rng,rotors);
  // Şehir: kuzeyde, haritanın arkasında sık evler; ortada büyük kubbeli kilise, yanlarda küçükleri
  const churches: [number, number, number][] = [[W / 2 + 6, D + 48, 1.15], [W / 2 - 52, D + 30, 0.6], [W / 2 + 62, D + 36, 0.55]];
  if (map.walledCity) for (const [x, z, s] of churches) church(parts, x, z, groundHeight(map, x, z), s);
  const margin = compact ? 28 : 70;
  for (let z = D + (map.front === 'field' ? 27 : 5); map.walledCity && z < D + (compact ? 54 : map.front ? 80 : 140); z += 7) {
    for (let x = -margin; x < W + margin; x += 7) {
      const hx = x + rng.range(-1.5, 1.5);
      const hz = z + rng.range(-1.5, 1.5);
      if (churches.some(([cx, cz, s]) => Math.abs(cx - hx) < 15 * s + 3 && Math.abs(cz - hz) < 15 * s + 3)) continue;
      // Uzaklaştıkça seyrekleşir; arada sokaklar
      if (rng.next() < (z - D) / 220 || (Math.round(x / 7) % 5 === 0 && rng.next() < 0.7)) continue;
      house(parts, rng, hx, hz, groundHeight(map, hx, hz), hz < D+(map.front ? 18 : 57));
    }
  }
  // Harita içinde surun arkası: kenarlarda birkaç ev (oyun alanını kapatmadan)
  for (let z = map.front === 'city' ? 0 : D - 8; map.walledCity && z < D + 4; z += 6) {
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
  // Sursuz harita: kuzeyde Bizans ordugâhı (Osmanlı'nınkinin aynası; mor-beyaz çadırlar)
  if (!map.walledCity) {
    const bx = map.points.find((p) => p.baseOf === 1)?.x ?? W / 2;
    for (let z = D + 10; z < D + 70; z += 6) {
      for (let x = bx - 40; x <= bx + 40; x += 5.5) {
        if (Math.abs(x - bx + 4) < 4) continue;
        if (rng.next() < 0.18 + (z - D) / 220) continue;
        const tx = x + rng.range(-0.8, 0.8);
        const tz = z + rng.range(-0.8, 0.8);
        tent(parts, rng, tx, tz, groundHeight(map, tx, tz), false, true);
      }
    }
    for (const [x, z] of [[bx + 12, D + 16], [bx - 18, D + 20], [bx + 4, D + 34]]) tent(parts, rng, x, z, groundHeight(map, x, z), true, true);
  }

  const geo = mergeGeometries(parts)!;
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return group;
}

/** Cepheye özgü yapılar da uzaktaki dekorla aynı çizim çağrısına katılır. */
function addFrontScenery(map: GameMap, parts: THREE.BufferGeometry[], group: THREE.Group, rng: Rng, rotors: THREE.Mesh[]) {
  const marble = '#f2dcad', ochre = '#bc8842', wine = '#8b3c2a';
  const city = map.front === 'city';
  for (const f of map.features) {
    if (f.kind !== 'wall' || !f.structure) continue;
    const x = (f.minX+f.maxX)/2, z = (f.minZ+f.maxZ)/2, y = groundHeight(map,x,z);
    const m = new Mason(parts,x,y,z);
    if (f.structure === 'house') {
      // Ev gövdesini yıkım ve seçim için WallRenderer çizer.
      if (f.maxZ-f.minZ === 6 && f.height < 4.5) {
        // Servi çiftleri yalnız avlunun kenarında, geçitlerin dışında.
        for (const side of [-1,1]) {
          m.add(new THREE.CylinderGeometry(.61,.5,.75,7),wine,side*3.23,.37,3.21);
          m.add(new THREE.ConeGeometry(.83,4.9,7),'#294e35',side*3.23,3.07,3.21);
        }
      }
    }
    if (f.structure === 'dome') {
      church(parts,x,z,y,.45);
      m.box('#d6b688',0,.12,0,10,.26,10);
      for (const dx of [-4,4]) for (const dz of [-4,4])
        m.add(new THREE.ConeGeometry(.63,4.4,6),'#355331',dx,2.4,dz);
    }
    if (f.structure === 'column') {
      m.box(marble,0,.32,0,2,.64,2);
      m.add(new THREE.CylinderGeometry(.42,.54,3.8,10),'#a95747',0,2.42,0);
      m.box(marble,0,4.3,0,1.52,.38,1.52);
      m.add(new THREE.OctahedronGeometry(.63),ochre,0,4.98,0);
      for (const dy of [.8,3.93]) m.add(new THREE.CylinderGeometry(.6,.64,.24,10),ochre,0,dy,0);
    }
    if (f.structure === 'hay') {
      for (const dx of [-1,1]) for (const dz of [-.7,.7]) {
        m.box(rng.next()>.5?'#ce9843':'#dcb859',dx,.48,dz,1.95,1.34,1.35);
        for (const k of [-.5,.5]) m.box('#986931',dx+k,.48,dz,.085,1.38,1.38);
      }
      m.box('#e0b355',0,1.49,0,3.4,.74,1.64);
    }
    if (f.structure === 'mill') {
      m.add(new THREE.CylinderGeometry(2.15,3,7,12),'#ead7ad',0,2.8,0);
      m.add(new THREE.ConeGeometry(2.64,2.8,12),wine,0,7.65,0);
      for (let i=0;i<8;i++) {
        const a=i*Math.PI/4;
        m.window(Math.sin(a)*2.5,3.95,Math.cos(a)*2.5,.64,1,a);
      }
      m.window(0,0,2.96,1.28,2.4);
      m.add(new THREE.CylinderGeometry(2.4,2.4,.26,12),'#693d27',0,6.1,0);
      const sails: THREE.BufferGeometry[] = [];
      const mill = new Mason(sails);
      mill.add(new THREE.CylinderGeometry(.32,.32,1.6,8).rotateX(Math.PI/2),'#512d1a',0,0,-.52);
      for (let i=0;i<6;i++) {
        const a=i*Math.PI/3;
        const blade = (w:number,h:number,r:number,side:number,color:string) =>
          mill.add(new THREE.BoxGeometry(w,h,.09).translate(side,r,0).rotateZ(a),color,0,0,0);
        blade(.12,4,2,0,'#5b402c');
        blade(.79,2.47,2.68,.46,'#fff0c5');
        blade(.82,.18,3.66,.46,wine);
      }
      const mesh = new THREE.Mesh(mergeGeometries(sails), new THREE.MeshStandardMaterial({vertexColors:true}));
      mesh.position.set(x,y+5.23,z+3.06);
      mesh.castShadow = true;
      rotors.push(mesh);
      group.add(mesh);
    }
  }
  if (city) {
    for (const p of map.points.filter(p=>p.kind==='zafer')) {
      const m = new Mason(parts,p.x,.625,p.z);
      for (const [radius, band, color] of [[5.47,.24,wine],[5.16,.11,ochre],[3.86,.19,marble],[1.32,.26,wine]] as const)
        m.add(new THREE.RingGeometry(radius-band,radius,48).rotateX(-Math.PI/2),color,0,0,0);
      for (let i=0;i<16;i++) {
        const a=i*Math.PI/8;
        m.add(new THREE.BoxGeometry(.59,.024,.59),i%2?ochre:wine,Math.sin(a)*4.55,0,Math.cos(a)*4.55,a+Math.PI/4);
      }
    }
  }
  // Aynı surların kırık iç cephesi veya ovanın ötesindeki sağlam dış cephesi.
  const wz = city ? -6 : map.depth+17;
  for (let x=-40;x<=168;x+=8) {
    if (city && Math.abs(x-64)<10) continue;
    const m = new Mason(parts,x,groundHeight(map,x,wz),wz);
    const tower = x%32===16;
    const h = tower ? 9 : 6;
    const d = tower ? 5 : 2;
    m.box('#cabb9d',0,h/2-1,0,8,h+2,d);
    for(const level of [2.4,4.7]) m.box('#a66341',0,level,0,8,.27,d+.06);
    for(let i=0;i<5;i++) m.box('#e5d6b6',i*1.6-3.2,h+.4,0,.89,.84,d);
  }
}

/** Renkleri sancak gelirleriyle aynı olan küçük ikmal objeleri, tek birleşik dekor ağına eklenir. */
function supplyProps(map: GameMap, parts: THREE.BufferGeometry[]) {
  for (const p of map.points) {
    if (p.kind === 'us' || p.kind === 'zafer') continue;
    const m = new Mason(parts, p.x, groundHeight(map, p.x, p.z), p.z, p.z < map.depth/2 ? 0 : Math.PI);
    if (p.kind === 'akce') {
      m.box('#784125', .95, .29, 0, 1.53, .86, 1.04);
      m.box('#502e1f', .95, .74, 0, 1.54, .12, 1.06);
      m.add(new THREE.BoxGeometry(1.53,.81,.11).rotateX(-.32), '#a0612b', .95, 1.08, .58);
      for (const x of [.41, 1.5]) m.box('#e4aa45', x, .38, 0, .13, .86, 1.08);
      for (let i=0; i<6; i++)
        m.add(new THREE.CylinderGeometry(.19,.2,.17 + .14*(i%3),8),'#ffda55', .51+(i%3)*.44, .85, i<3 ? .23 : -.23);
    } else if (p.kind === 'barut') {
      for (const [x,z,r] of [[.72,0,.58],[-.65,.25,.49],[.15,.88,.4]]) {
        m.add(new THREE.CylinderGeometry(r*.89,r,2.38*r,9),'#964326',x,r,z);
        for (const y of [.23,1.76]) m.add(new THREE.CylinderGeometry(r,r,.24*r,9),'#352d29',x,y*r,z);
        m.add(new THREE.CylinderGeometry(r*.88,r*.88,.09,9),'#ff9551',x,2.19*r,z);
      }
    } else {
      // Yeşil toplanma çadırı
      for (const side of [-1,1]) {
        m.add(new THREE.BoxGeometry(1.81,.12,1.97).rotateZ(-side*.96),'#318265',1+side*.51,.69,0);
        for (const z of [-.95,.95])
          m.add(new THREE.BoxGeometry(1.82,.14,.12).rotateZ(-side*.96),'#e1d3a6',1+side*.51,.7,z);
      }
      m.box('#6f4a32',1,1.48,0,.15,.13,2.25);
    }
  }
}
