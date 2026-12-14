import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { WallObstacle } from '../sim/map';

/** Yerel eksenlerde renkli cephe parçaları. Her yıkılabilir bölüm ayrı kalır. */
export class Mason {
  constructor(readonly parts: THREE.BufferGeometry[], private x=0, private y=0, private z=0, private yaw=0) {}

  add(g: THREE.BufferGeometry, color: string, x: number, y: number, z: number, rotation=0) {
    const geo = g.index ? g.toNonIndexed() : g;
    geo.deleteAttribute('uv');
    const rgb = new THREE.Color(color);
    const colors = new Float32Array(geo.attributes.position.count * 3);
    for (let i=0; i<colors.length; i+=3) rgb.toArray(colors, i);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.rotateY(rotation).translate(x,y,z).rotateY(this.yaw).translate(this.x,this.y,this.z);
    this.parts.push(geo);
  }

  box(color: string, x: number, y: number, z: number, w: number, h: number, d: number) {
    this.add(new THREE.BoxGeometry(w,h,d),color,x,y,z);
  }

  // Yuvarlak kemerli pencere, yerel +Z yönünde.
  window(x: number, y: number, z: number, w: number, h: number, angle=0) {
    const r = w/2;
    const shape = new THREE.Shape();
    shape.moveTo(-r,0);
    shape.lineTo(r,0);
    shape.lineTo(r,h-r);
    shape.absarc(0,h-r,r,0,Math.PI,false);
    shape.closePath();
    this.add(new THREE.ShapeGeometry(shape,3),'#332729',x,y,z,angle);
  }
}

// Aynı kemer profili açıklığı, taş sırasını ve kapı kanatlarını hizalar.
export const GATE_SPRING = 3.92;
export const GATE_RISE = 0.65;
export function gateHeight(t: number) {
  return GATE_SPRING + GATE_RISE * (1 - t * t);
}

export function gateArch(w: number, h: number, depth: number) {
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2, h);
  shape.lineTo(-w / 2, GATE_SPRING);
  shape.quadraticCurveTo(0, GATE_SPRING + 2 * GATE_RISE, w / 2, GATE_SPRING);
  shape.lineTo(w / 2, h);
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 24 })
    .translate(0, 0, -depth / 2);
}

export function parapet(f: WallObstacle) {
  const b = new Mason([]);
  const w = f.maxX-f.minX, d = f.maxZ-f.minZ, h = f.height;
  const stone = '#cfbea1', cap = '#ead9bc', shade = '#8d7259';
  const face = -(f.insideDir ?? 1);
  const tooth = (x:number,z:number,a:number,c:number) => {
    b.box(stone,x,h+.4,z,a,.81,c);
    b.box(cap,x,h+.85,z,a+.08,.12,c+.08);
  };
  const n = Math.max(2,Math.round(w/1.6));
  for (let i=0;i<n;i++) {
    const x = w*((i+.5)/n-.5);
    tooth(x,face*(d/2-.2),.8,.4);
    if (f.tower) tooth(x,-face*(d/2-.2),.8,.4);
  }
  for (const side of [-1,1]) {
    const z = side*d/2;
    b.box(shade,0,h-.31,z,w,.16,.22);
    b.box(cap,0,h-.13,z,w,.19,.34);
    if (f.tower) {
      tooth(side*(w/2-.2),0,.4,.85);
      b.box(cap,side*w/2,h-.13,0,.32,.19,d);
      b.box(stone,0,.36,z,w,.76,.38);
      b.box(cap,0,1,z,w,.18,.26);
      for (let i=0;i<6;i++) b.box(stone,(i-2.5)*.64,h-.48,z,.29,.42,.3);
      for (const x of [-1.23,1.23]) {
        for (const y of [2.05,5.08]) {
          b.window(x,y,z+side*.025,.38,1.14,side<0 ? Math.PI : 0);
          b.box(cap,x,y-.06,z,.64,.12,.19);
        }
      }
      // Altın bordürlü imparatorluk sancağı.
      b.box('#493029',0,6.83,z+side*.17,1.86,.1,.12);
      b.box('#662047',0,5.13,z+side*.16,1.38,3.35,.055);
      for (const x of [-.61,.61]) b.box('#d49147',x,5.13,z+side*.2,.05,3.35,.025);
      b.box('#f5c769',0,5.35,z+side*.2,.135,1.88,.04);
      b.box('#f5c769',0,5.62,z+side*.2,.94,.13,.04);
      b.box('#dfa756',0,3.57,z+side*.2,1.38,.13,.04);
    } else if (f.gate) {
      for (const sign of [-1, 1]) {
        const x = sign * (w / 2 - .08);
        b.box(shade, x, 1.86, z, .18, 3.95, .24);
        for (let j = 0; j < 8; j++) b.box(j % 2 ? stone : cap, x, j * .5 + .18, z, .24, .47, .32);
        b.box(cap, x, 3.83, z, .42, .16, .46);
      }
      for (let i=-7;i<=7;i++) {
        const t = i/7.5;
        const rise = GATE_RISE;
        const block = new THREE.BoxGeometry(w/15*.96,i===0 ? .56 : .36,.24);
        block.rotateZ(Math.atan(-4*rise*t/w));
        b.add(block,i===0 ? cap : i%2 ? '#a9593e' : stone,t*w/2,gateHeight(t)+.14,z);
      }
    } else {
      b.box(stone,0,.28,z,w,.68,.22);
      b.box(cap,0,.68,z,w,.13,.33);
      // Kademeli sur parçalarının birleşimlerini taş payandalarla belirginleştir.
      const edge = w/2 - .32;
      b.box(shade,edge,2.1,z,.64,5.25,.44);
      for (let j = 0; j < 11; j++) {
        b.box(j % 3 === 0 ? '#b7a284' : stone,edge,j*.46-.12,z,.62,.44,.49);
      }
      b.box(cap,edge,h-.32,z,.82,.22,.62);
      b.box(cap,edge,.75,z,.8,.2,.6);
    }
  }
  const mesh = new THREE.Mesh(mergeGeometries(b.parts)!,new THREE.MeshStandardMaterial({vertexColors:true,roughness:.96}));
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** Tek ağda farklı tonlu meşe tahtalar, metal şeritler ve perçinler. */
export function oakLeaf(width: number, side: number) {
  const height = GATE_SPRING;
  const b = new Mason([]);
  const n = Math.round(width / .4);
  const wood = ['#805034','#744228','#905a36','#7d4729'];
  b.box('#382317',0,0,0,width,height,.29);
  for (let i=0;i<n;i++) {
    const x = (i+.5)*width/n-width/2;
    const top = gateHeight(.5 + side*x/width);
    b.box(wood[i%4],x,(top-height)/2,0,width/n-.025,top,.35);
  }
  for (const y of [.32, height*.52, height-.32]) {
    b.box('#423d39',0,y-height/2,0,width,.19,.4);
    for (let i=0;i<n;i+=2) {
      b.box('#bd9056',(i+.5)*width/n-width/2,y-height/2,0,.074,.074,.43);
    }
  }
  // Kanatların birleşiminde dikme ve iki yüzde bronz halka.
  const seam = -side * (width/2 - .09);
  b.box('#4e301e',seam,.28,0,.15,height+.55,.37);
  for (const face of [-1, 1]) {
    const x = seam + side * .24;
    b.box('#3d3330', x, -.28, face*.19, .23, .32, .06);
    b.add(new THREE.TorusGeometry(.14,.032,5,12), '#c5934a',x,-.4,face*.25);
    b.add(new THREE.SphereGeometry(.065,7,5), '#e0b56c',x,-.26,face*.24);
  }
  const mesh = new THREE.Mesh(mergeGeometries(b.parts)!, new THREE.MeshStandardMaterial({vertexColors:true,roughness:.8}));
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
