import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { UnitTypeId, UnitType } from '../sim/content/units';

/**
 * Düşük poligonlu asker modelleri. Her birim türü tek bir birleşik geometridir; köşe renkleri
 * gömülüdür ve her köşe hangi uzva ait olduğunu (`aPart`) taşır. Uzuvlar vertex shader'da
 * döner (yürüme, nişan, darbe), böylece tüm askerler türü başına tek çizim çağrısıyla çizilir.
 *
 * Model +z'ye bakar. Sağ el (silah) +x, sol el (kalkan / yay) −x tarafındadır.
 */
const enum Part {
  Body = 0,
  Head = 1,
  LegL = 2,
  LegR = 3,
  ArmL = 4,
  ArmR = 5,
  /** Sağ eldeki nişan alınan silah (tüfek, arbalet): el bileğinden ayrıca döner. */
  ItemR = 6,
  /** Sol eldeki yay. */
  ItemL = 7,
  /** Yay kirişi: ortası çekişle geriye gerilir. */
  String = 8,
  /** Kirişe takılı ok: yalnız nişanda ve ok takılıyken görünür. */
  Arrow = 9,
}

const SHOULDER_Y = 1.42;
const HIP_Y = 0.92;
const HAND_Y = 0.88;
const ARM_X = 0.32;
/** Nişan pozunda kolun öne kalkış açısı (rad, negatif = öne). */
export const AIM_ANGLE = -1.35;

const SKIN = '#c99f78';
const BOOT = '#3a2a1c';
const WOOD = '#5c4128';
const DARK_WOOD = '#3e2b1a';
const STEEL = '#9a9fa6';
const GOLD = '#c9a640';
const WHITE_FELT = '#f1ece0';
const BRIGHT_STEEL = '#d4d9df';
const IRON = '#45464a';

type Geo = THREE.BufferGeometry;

/** Parçayı birleştirmeye hazırla: indekssiz, uv'siz, renk ve uzuv kimliği eklenmiş. */
function finish(g: Geo, color: THREE.ColorRepresentation, part: Part): Geo {
  const geo = g.index ? g.toNonIndexed() : g;
  geo.deleteAttribute('uv');
  const n = geo.getAttribute('position').count;
  const c = new THREE.Color(color);
  const col = new Float32Array(n * 3);
  const pa = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
    pa[i] = part;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aPart', new THREE.BufferAttribute(pa, 1));
  return geo;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, part: Part, rx = 0) => {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  return finish(g, color, part);
};
const cyl = (rt: number, rb: number, h: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, part: Part, seg = 8) => {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg);
  g.translate(x, y, z);
  return finish(g, color, part);
};
const sphere = (r: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, part: Part, half = false, sy = 1) => {
  const g = new THREE.SphereGeometry(r, 8, half ? 4 : 6, 0, Math.PI * 2, 0, half ? Math.PI / 2 : Math.PI);
  g.scale(1, sy, 1);
  g.translate(x, y, z);
  return finish(g, color, part);
};
const cone = (r: number, h: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, part: Part, seg = 8) => {
  const g = new THREE.ConeGeometry(r, h, seg);
  g.translate(x, y, z);
  return finish(g, color, part);
};
/** Önü +z'ye bakan disk (kalkan). */
const disk = (r: number, thick: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, part: Part, sx = 1, sy = 1) => {
  const g = new THREE.CylinderGeometry(r, r, thick, 12);
  g.rotateX(Math.PI / 2);
  g.scale(sx, sy, 1);
  g.translate(x, y, z);
  return finish(g, color, part);
};

/** El noktasına yerleştir: önce rx ile döndür (geometri +z ya da +y boyunca modellenir). */
function inHand(g: Geo, rx: number, side: 1 | -1, part: Part, color: THREE.ColorRepresentation): Geo {
  g.rotateX(rx);
  g.translate(side * ARM_X, HAND_Y, 0.05);
  return finish(g, color, part);
}

interface Look {
  /** Gövde (kaftan / tunik) */
  coat: string;
  /** Etek (kaftanın alt kısmı); yoksa pantolon görünür */
  skirt?: string;
  /** Etek boyu: kısa 0.6, uzun 0.42 (alt kenar yüksekliği) */
  skirtBottom?: number;
  legs: string;
  sleeves?: string;
  sash?: string;
  /** Gövde üstüne zırh (pul zırh) */
  armor?: string;
}

/** İnsan gövdesi: bacaklar, gövde, kollar, eller, baş. */
// Kesitler aşağıdan yukarıya. Renk geçişleri ve pile gölgeleri geometriye gömülür.
type Section = [y: number, width: number, depth: number, z?: number];
function tailored(part: Part, x: number, rings: Section[], colors: string[], n = 8, pleats = false) {
  const pos: number[] = [];
  const rgb: number[] = [];
  // Aynı halkadaki dikişleri renkleri karıştırmadan yumuşat.
  const groups: number[] = [];
  const sums = rings.map(() => Array.from({ length: n }, () => new THREE.Vector3())).flat();
  function vertex(row: number, i: number, color: THREE.Color) {
    const [y, w, d, z = 0] = rings[row];
    groups.push(row * n + (w === 0 ? 0 : i % n));
    const a = i * Math.PI * 2 / n;
    const inset = pleats && i % 2 !== 0;
    const r = inset ? 0.87 : 1;
    pos.push(x + Math.sin(a) * w * r, y, z + Math.cos(a) * d * r);
    const light = inset ? 0.53 : 1;
    rgb.push(color.r * light, color.g * light, color.b * light);
  }
  for (let j = 0; j < rings.length - 1; j++) {
    const color = new THREE.Color(colors[j]);
    for (let i = 0; i < n; i++) {
      vertex(j, i, color);
      vertex(j, i + 1, color);
      vertex(j + 1, i, color);
      if (rings[j + 1][1] > 0) {
        vertex(j + 1, i, color);
        vertex(j, i + 1, color);
        vertex(j + 1, i + 1, color);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  if (!pleats) {
    const normals = geo.getAttribute('normal');
    const v = new THREE.Vector3();
    groups.forEach((g, i) => sums[g].add(v.fromBufferAttribute(normals, i)));
    sums.forEach(sum => sum.normalize());
    groups.forEach((g, i) => normals.setXYZ(i, sums[g].x, sums[g].y, sums[g].z));
  }
  finish(geo, WHITE_FELT, part);
  geo.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
  return geo;
}

// Yakın plan için kıyafet işlemeleri ve yüz hatları. Tüm parçalar aynı ağda birleşir.
function portraitDetails(id: UnitTypeId, look: Look, compact: boolean): Geo[] {
  const B = Part.Body, H = Part.Head;
  const ottoman = ['azap','okcu','sahi','sakaloz','yeniceri','tufekci'].includes(id);
  const felt = id === 'yeniceri' || id === 'tufekci';
  const gold = ottoman ? '#e9b65b' : '#d1ae77';
  const hair = ottoman ? '#2c1b19' : '#513426';
  const ruby = look.armor ?? look.coat;
  const belt = ottoman ? '#16434a' : '#502e23';
  const parts: Geo[] = [];
  if (!ottoman) {
    // Omuzdan bele inen deri askı ve metal toka.
    parts.push(finish(new THREE.PlaneGeometry(.044,.54).rotateZ(-.69).translate(.012,1.259,.18),'#563625',B));
    oval(B,gold,[.12,1.387,.186],[.035,.035,.01]);
    if (look.armor) {
      for (let i=0;i<4;i++) {
        const y = 1.075 + i*.067;
        const w = .236 + i*.008;
        parts.push(tailored(B,0,[[y,w+.012,.178],[y+.011,w+.012,.178],[y+.067,w+.006,.171]],
          ['#4c515e',look.armor],12));
      }
    }
  }
  type XYZ = [number, number, number];
  function oval(part: Part, color: string, center: XYZ, size: XYZ, tilt = 0, yaw = 0) {
    parts.push(finish(new THREE.SphereGeometry(1, compact ? 6 : 7, compact ? 4 : 5).scale(...size)
      .rotateZ(tilt).rotateY(yaw).translate(...center), color, part));
  }
  function cord(part: Part, color: string, radius: number, points: XYZ[], steps = 5) {
    const path = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
    parts.push(finish(new THREE.TubeGeometry(path, steps, radius, compact ? 4 : 5), color, part));
  }
  parts.push(
    tailored(H,0,[[1.515,.03,.046,.069],[1.535,.067,.088,.044],[1.566,.093,.113,.029],
      [1.604,.107,.127,.018],[1.634,.117,.13,.014],[1.657,.114,.122,.012],
      [1.681,.117,.132,.011],[1.727,.122,.132,.008]],
      ['#945c43','#bd805b','#d5966c','#dda37b','#d39a72','#bf825c','#deab81'],20),
    tailored(H,0,[[1.605,.011,.014,.145],[1.615,.023,.02,.154],[1.63,.016,.022,.155],
      [1.677,.009,.012,.135]],['#a86349','#e2a479','#d69a72'],10),
    tailored(B,0,[[1.44,.125,.129],[1.505,.106,.106],[1.515,.105,.106]],
      [look.coat,gold],16),
    tailored(B,0,[[.922,.252,.199],[.94,.261,.203],[.95,.258,.2],[.98,.253,.194],
      [1.0,.251,.19],[1.01,.245,.184]],[belt,look.sash ?? gold,belt,belt,gold],22),
    tailored(H,0,[[1.713,.153,.153],[1.721,.157,.157],[1.744,.163,.163],[1.752,.16,.16]],
      [gold,ruby,gold],24),
  );
  oval(H,'#904c40',[0,1.565,.142],[.032,.005,.004]);
  if (felt) oval(H,gold,[0,1.917,.155],[.034,.046,.013]);
  if (felt) oval(H,'#12685e',[0,1.917,.17],[.018,.027,.009]);
  oval(B,gold,[0,.966,.208],[.063,.049,.015]);
  oval(B,'#136c65',[0,.966,.221],[.037,.028,.011]);
  for (const s of [-1,1]) {
    const arm = s < 0 ? Part.ArmL : Part.ArmR;
    oval(H,'#c78c66',[s*.114,1.623,.001],[.019,.039,.022]);
    oval(H,'#a5654e',[s*.126,1.624,.009],[.008,.022,.013]);
    oval(H,hair,[s*.108,1.678,.049],[.012,.045,.023],s*.06,s*.4);
    oval(H,'#693e2c',[s*.047,1.653,.126],[.027,.009,.007],s*.06,s*.42);
    oval(H,'#f3d9b8',[s*.047,1.652,.128],[.022,.006,.007],s*.06,s*.42);
    oval(H,'#271b14',[s*.045,1.652,.135],[.007,.007,.004]);
    cord(H,hair,.007,[[s*.019,1.671,.142],[s*.053,1.679,.129],[s*.082,1.673,.107]]);
    if (ottoman || id === 'milis') cord(H,hair,.012,[[s*.003,1.593,.149],[s*.025,1.594,.147],[s*.052,1.581,.131],[s*.072,1.58,.116]]);
    if (ottoman) cord(H,hair,.006,[[s*.046,1.577,.134],[s*.073,1.575,.111],[s*.086,1.589,.098]]);
    cord(B,gold,.009,[[s*.101,1.493,.062],[s*.084,1.447,.127],[s*.05,1.393,.162],[0,1.348,.175]]);
    if (ottoman) cord(B,'#691629',.011,[[s*.012,1.347,.17],[s*.012,1.2,.17],[s*.012,1.04,.17]]);
    if (felt) cord(H,gold,.006,[[s*.014,1.752,.161],[s*.049,1.797,.139],[s*.022,1.852,.137],[0,1.875,.134]]);
    for (let k=0;k<4;k++) {
      const y = 1.103+k*.069;
      if (ottoman) cord(B,gold,.005,[[0,y,.181],[s*.074,y+.003,.168],[s*.094,y+.013,.16],[s*.074,y+.018,.168],[0,y+.014,.181]]);
      oval(arm,'#bd805a',[s*.344,.889,.067-k*.026],[.023,.035,.016],s*.16);
    }
    parts.push(tailored(arm,s*.307,[[.954,.059,.069,.012],[.964,.065,.072,.01],
      [.993,.066,.074,.006],[1.002,.067,.073,.003]], [gold,'#143940',gold],12));
  }
  if (ottoman) for (let k=0;k<4;k++) oval(B,gold,[0,1.11+k*.069,.186],[.014,.014,.01]);
  return parts;
}

function dressedSoldier(id: UnitTypeId, detail: boolean, look: Look, compact = false): Geo[] {
  const felt = id === 'yeniceri' || id === 'tufekci';
  const hem = look.skirtBottom ?? (look.skirt ? .6 : .69);
  const sleeve = look.sleeves ?? look.coat;
  const body = Part.Body, head = Part.Head;
  const red = look.armor ?? look.coat, wine = felt ? '#77152a' : look.coat, braid = look.sash ?? '#ecbd61', ink = '#312022';
  const parts = [
    tailored(body, 0, [[hem,.34,.26],[hem+.03,.34,.26],[.92,.25,.19]], [look.skirt ? braid : wine, look.skirt ?? look.coat], detail ? 32 : 16, true),
    tailored(body, 0, [[.89,.25,.19],[.93,.26,.20],[1.01,.245,.18],[1.04,.23,.17],
      [1.35,.265,.17],[1.422,.26,.144],[1.498,.095,.095]], [wine, '#163b49', braid, red, red, wine],detail ? 20 : 8),
    box(.105,.078,.025,0,.965,.195,braid,body),
    box(.048,.044,.014,0,.965,.212,'#217878',body),
    cyl(.087,.096,.105,0,1.51,0,SKIN,head,6),
    ...(detail ? portraitDetails(id, look, compact) : [tailored(head,0,[[1.518,.045,.055,.067],[1.553,.085,.103,.035],
      [1.617,.115,.128,.019],[1.66,.116,.127,.013],[1.739,.124,.134,.009]],
      ['#a36b4e',SKIN,'#daa279','#e4b389'],12)]),
    ...(felt ? [tailored(head,0,[[1.708,.15,.15],[1.737,.16,.16],[1.77,.154,.154],[2.065,.145,.12,-.063],
      [2.105,.104,.09,-.08],[2.115,0,0,-.08]], [wine,braid,WHITE_FELT,WHITE_FELT,WHITE_FELT],detail ? 24 : 8),
    box(.202,.5,.047,0,1.8,-.196,'#dfd7c3',head,.13),
    detail ? box(.018,.138,.018,0,1.819,.146,GOLD,head,-.2) : box(.037,.184,.033,0,1.84,.139,GOLD,head,.22),
    finish(new THREE.OctahedronGeometry(.049).scale(.85,1.25,.48).translate(0,1.916,.129), braid,head)] : []),
    ...(detail ? [] : [finish(new THREE.OctahedronGeometry(.025).scale(.72,1.5,1).translate(0,1.632,.144),SKIN,head)]),
  ];
  for (let j=0; !detail && j<4; j++) {
    parts.push(box(.105-j*.012,.014,.012,0,1.13+j*.072,.175,braid,body));
  }
  for (const s of [-1,1]) {
    const arm = s < 0 ? Part.ArmL : Part.ArmR;
    const leg = s < 0 ? Part.LegL : Part.LegR;
    parts.push(
      tailored(arm,s*.307,[[.942,.054,.061,.014],[.972,.061,.064,.009],[1.005,.065,.069],
        [1.158,.075,.08,-.035],[1.21,.069,.074,-.028],[1.36,.091,.099],
        [1.432,.082,.086],[1.466,.056,.059],[1.48,0,0]], [wine,braid,sleeve,wine,sleeve,sleeve,sleeve,sleeve],detail ? 12 : 7),
      tailored(arm,s*.314,[[.838,.023,.032,.026],[.86,.047,.061,.026],
        [.917,.052,.065,.021],[.959,.043,.049,.015]], ['#aa704e',SKIN,SKIN],6),
      finish(new THREE.OctahedronGeometry(.032).scale(.7,1.26,.85).translate(s*.275,.91,.053),SKIN,arm),
      tailored(leg,s*.105,[[.08,.071,.074],[.155,.07,.078],[.3,.091,.096,-.01],
        [.345,.094,.1],[.38,.098,.103],[.915,.095,.104]], [BOOT,BOOT,BOOT,'#825033',look.legs],7),
      tailored(leg,s*.105,[[.004,.088,.153,.052],[.032,.089,.155,.052],
        [.085,.085,.146,.048],[.146,.069,.081],[.156,0,0]], ['#241b17',BOOT,'#523321',BOOT]),
      ...(detail ? [] : [finish(new THREE.OctahedronGeometry(.029).scale(.68,1.42,.84).translate(s*.116,1.628,.009),SKIN,head),
      finish(new THREE.PlaneGeometry(.052,.012).rotateZ(s*.17).rotateY(s*.39).translate(s*.047,1.68,.134),ink,head),
      finish(new THREE.PlaneGeometry(.034,.009).rotateY(s*.39).translate(s*.047,1.657,.134),'#503526',head),
      finish(new THREE.OctahedronGeometry(.02).scale(1.86,.69,.52).rotateZ(-s*.34).rotateY(s*.39).translate(s*.031,1.595,.14),ink,head),
      finish(new THREE.PlaneGeometry(.018,.182).rotateZ(-s*.52).rotateY(s*.3).rotateX(-.21).translate(s*.049,1.414,.15),braid,body)]),
    );
  }
  return parts;
}

function humanoid(l: Look): Geo[] {
  const parts: Geo[] = [];
  for (const [side, part] of [
    [-1, Part.LegL],
    [1, Part.LegR],
  ] as const) {
    parts.push(box(0.17, 0.78, 0.19, side * 0.11, HIP_Y - 0.4, 0, l.legs, part));
    parts.push(box(0.19, 0.14, 0.27, side * 0.11, 0.07, 0.04, BOOT, part));
  }
  parts.push(box(0.5, 0.58, 0.29, 0, 1.18, 0, l.coat, Part.Body));
  if (l.armor) parts.push(box(0.53, 0.42, 0.32, 0, 1.25, 0, l.armor, Part.Body));
  if (l.skirt) {
    const bottom = l.skirtBottom ?? 0.6;
    const top = 0.98;
    parts.push(cyl(0.24, 0.33, top - bottom, 0, (top + bottom) / 2, 0, l.skirt, Part.Body));
  }
  if (l.sash) parts.push(box(0.53, 0.09, 0.32, 0, 0.95, 0, l.sash, Part.Body));
  parts.push(box(0.16, 0.12, 0.16, 0, 1.52, 0, SKIN, Part.Head)); // boyun
  parts.push(sphere(0.135, 0, 1.66, 0.01, SKIN, Part.Head));
  for (const [side, part] of [
    [-1, Part.ArmL],
    [1, Part.ArmR],
  ] as const) {
    parts.push(box(0.13, 0.5, 0.15, side * ARM_X, SHOULDER_Y - 0.24, 0, l.sleeves ?? l.coat, part));
    parts.push(box(0.11, 0.11, 0.12, side * ARM_X, HAND_Y + 0.02, 0.02, SKIN, part));
  }
  return parts;
}

// --- Başlıklar ---
/** Yeniçeri börkü: uzun beyaz keçe, arkaya sarkan yatırma, önde kaşıklık. */
const bork = (): Geo[] => [
  cyl(0.15, 0.145, 0.42, 0, 1.92, -0.02, WHITE_FELT, Part.Head),
  box(0.22, 0.5, 0.04, 0, 1.78, -0.17, WHITE_FELT, Part.Head, 0.25),
  box(0.07, 0.16, 0.04, 0, 1.86, 0.14, GOLD, Part.Head),
  cyl(0.15, 0.15, 0.05, 0, 1.73, 0, GOLD, Part.Head),
];
const sarik = (cap: string): Geo[] => [
  sphere(0.15, 0, 1.76, 0, WHITE_FELT, Part.Head, false, 0.6),
  cone(0.08, 0.18, 0, 1.9, 0, cap, Part.Head),
];
const kulah = (color: string): Geo[] => [cone(0.14, 0.34, 0, 1.92, -0.01, color, Part.Head), cyl(0.145, 0.145, 0.05, 0, 1.76, 0, color, Part.Head)];
const helmet = (): Geo[] => [sphere(0.155, 0, 1.7, 0, STEEL, Part.Head, true), cone(0.03, 0.16, 0, 1.92, 0, STEEL, Part.Head), box(0.04, 0.14, 0.03, 0, 1.63, 0.15, STEEL, Part.Head)];
const leatherCap = (): Geo[] => [sphere(0.15, 0, 1.69, 0, '#6b4a2b', Part.Head, true)];
const clothCap = (color: string): Geo[] => [cyl(0.15, 0.15, 0.1, 0, 1.78, 0, color, Part.Head), sphere(0.15, 0, 1.82, 0, color, Part.Head, true, 0.5)];
const kettleHat = (): Geo[] => [cyl(0.27, 0.27, 0.025, 0, 1.75, 0, STEEL, Part.Head, 12), sphere(0.15, 0, 1.75, 0, STEEL, Part.Head, true)];

// --- Silahlar ---
/** Kılıç (hafif eğri): elde öne-aşağı. */
const sword = (): Geo[] => {
  const blade = new THREE.BoxGeometry(0.04, 0.05, 0.78);
  blade.translate(0, 0, 0.45);
  const guard = new THREE.BoxGeometry(0.16, 0.03, 0.03);
  guard.translate(0, 0, 0.05);
  return [inHand(blade, 0.55, 1, Part.ArmR, '#d9dde2'), inHand(guard, 0.55, 1, Part.ArmR, GOLD)];
};
/** Mızrak: öne-yukarı eğik, elle üçte birinden tutulur. */
const spear = (len = 2.5): Geo[] => {
  const shaft = new THREE.CylinderGeometry(0.022, 0.022, len, 5);
  shaft.translate(0, len * 0.3, 0);
  const tip = new THREE.ConeGeometry(0.045, 0.22, 5);
  tip.translate(0, len * 0.8 + 0.11, 0);
  return [inHand(shaft, 0.75, 1, Part.ArmR, WOOD), inHand(tip, 0.75, 1, Part.ArmR, STEEL)];
};
/** Tüfek: nişan pozunda yatay olacak biçimde modellenir; taşırken shader namluyu yukarı kaldırır. */
const musket = (): Geo[] => {
  const stock = new THREE.BoxGeometry(0.07, 0.09, 0.5);
  stock.translate(0, -0.01, -0.2);
  const barrel = new THREE.CylinderGeometry(0.022, 0.022, 1.0, 5);
  barrel.rotateX(Math.PI / 2);
  barrel.translate(0, 0.02, 0.45);
  return [inHand(stock, -AIM_ANGLE, 1, Part.ItemR, DARK_WOOD), inHand(barrel, -AIM_ANGLE, 1, Part.ItemR, '#55585c')];
};
const crossbow = (): Geo[] => {
  const stock = new THREE.BoxGeometry(0.07, 0.08, 0.75);
  stock.translate(0, 0, 0.15);
  const prod = new THREE.BoxGeometry(0.62, 0.04, 0.05);
  prod.translate(0, 0.02, 0.5);
  return [inHand(stock, -AIM_ANGLE, 1, Part.ItemR, WOOD), inHand(prod, -AIM_ANGLE, 1, Part.ItemR, '#4a4038')];
};
/** Yay: nişanda dikey olacak biçimde; iki kol ve kiriş. */
const bow = (): Geo[] => {
  const upper = new THREE.BoxGeometry(0.035, 0.62, 0.04);
  upper.rotateX(-0.28);
  upper.translate(0, 0.29, 0.06);
  const lower = new THREE.BoxGeometry(0.035, 0.62, 0.04);
  lower.rotateX(0.28);
  lower.translate(0, -0.29, 0.06);
  // Kiriş iki yarım: ortadaki uçları shader'da geriye çekilir (V biçimi)
  const sUp = new THREE.BoxGeometry(0.012, 0.575, 0.012);
  sUp.translate(0, 0.2875, -0.04);
  const sLo = new THREE.BoxGeometry(0.012, 0.575, 0.012);
  sLo.translate(0, -0.2875, -0.04);
  // Ok: kirişten öne, yayın yanından geçer
  const shaft = new THREE.BoxGeometry(0.018, 0.018, 0.75);
  shaft.translate(0.03, 0.02, 0.335);
  const head = new THREE.ConeGeometry(0.03, 0.09, 4);
  head.rotateX(Math.PI / 2);
  head.translate(0.03, 0.02, 0.75);
  const fletch = new THREE.BoxGeometry(0.008, 0.07, 0.12);
  fletch.translate(0.03, 0.02, 0.02);
  return [
    inHand(upper, -AIM_ANGLE, -1, Part.ItemL, DARK_WOOD),
    inHand(lower, -AIM_ANGLE, -1, Part.ItemL, DARK_WOOD),
    inHand(sUp, -AIM_ANGLE, -1, Part.String, '#e8e0cc'),
    inHand(sLo, -AIM_ANGLE, -1, Part.String, '#e8e0cc'),
    inHand(shaft, -AIM_ANGLE, -1, Part.Arrow, '#a08560'),
    inHand(head, -AIM_ANGLE, -1, Part.Arrow, STEEL),
    inHand(fletch, -AIM_ANGLE, -1, Part.Arrow, '#f2efe6'),
  ];
};
const quiver = (): Geo[] => {
  const g = new THREE.CylinderGeometry(0.07, 0.06, 0.55, 6);
  g.rotateZ(0.35);
  g.translate(0.1, 1.25, -0.2);
  const fl = new THREE.ConeGeometry(0.06, 0.12, 5);
  fl.translate(0.19, 1.58, -0.2);
  return [finish(g, '#6b4a2b', Part.Body), finish(fl, '#e8e0cc', Part.Body)];
};
/** Yuvarlak kalkan, sol kolda. */
const roundShield = (face: string, rim: string, r = 0.3): Geo[] => [
  disk(r + 0.03, 0.04, -ARM_X - 0.02, 1.05, 0.2, rim, Part.ArmL),
  disk(r, 0.05, -ARM_X - 0.02, 1.05, 0.215, face, Part.ArmL),
  sphere(0.06, -ARM_X - 0.02, 1.05, 0.25, GOLD, Part.ArmL),
];
/** Bizans oval kalkanı: mor zemin, altın kenar ve haç. */
const ovalShield = (): Geo[] => [
  disk(0.33, 0.04, -ARM_X - 0.04, 1.02, 0.2, GOLD, Part.ArmL, 1, 1.6),
  disk(0.3, 0.05, -ARM_X - 0.04, 1.02, 0.215, '#5e2a86', Part.ArmL, 1, 1.6),
  box(0.06, 0.7, 0.02, -ARM_X - 0.04, 1.02, 0.25, GOLD, Part.ArmL),
  box(0.4, 0.06, 0.02, -ARM_X - 0.04, 1.15, 0.25, GOLD, Part.ArmL),
];
/** Çelik Zırh teknolojisi: parlak çelik göğüslük, omuzluk ve altın kenar. */
const steelPlate = (): Geo[] => [
  box(0.55, 0.36, 0.34, 0, 1.26, 0, BRIGHT_STEEL, Part.Body),
  box(0.56, 0.04, 0.35, 0, 1.43, 0, GOLD, Part.Body),
  box(0.12, 0.2, 0.3, 0, 1.26, 0.02, '#e4e8ec', Part.Body),
  box(0.18, 0.12, 0.2, -ARM_X, SHOULDER_Y - 0.02, 0, BRIGHT_STEEL, Part.ArmL),
  box(0.18, 0.12, 0.2, ARM_X, SHOULDER_Y - 0.02, 0, BRIGHT_STEEL, Part.ArmR),
];
/** Demir Kalkanlar teknolojisi: kalkana demir çember, göbek ve çapraz kuşak. */
const ironRound = (r: number): Geo[] => [
  disk(r + 0.06, 0.035, -ARM_X - 0.02, 1.05, 0.19, IRON, Part.ArmL),
  box(0.05, r * 1.9, 0.02, -ARM_X - 0.02, 1.05, 0.245, IRON, Part.ArmL),
  box(r * 1.9, 0.05, 0.02, -ARM_X - 0.02, 1.05, 0.245, IRON, Part.ArmL),
  sphere(0.09, -ARM_X - 0.02, 1.05, 0.26, BRIGHT_STEEL, Part.ArmL),
];
const ironOval = (): Geo[] => [
  disk(0.37, 0.035, -ARM_X - 0.04, 1.02, 0.19, IRON, Part.ArmL, 1, 1.6),
  sphere(0.1, -ARM_X - 0.04, 1.05, 0.265, BRIGHT_STEEL, Part.ArmL),
  box(0.42, 0.05, 0.02, -ARM_X - 0.04, 0.78, 0.25, IRON, Part.ArmL),
  box(0.42, 0.05, 0.02, -ARM_X - 0.04, 1.32, 0.25, IRON, Part.ArmL),
];
const pavise = (): Geo[] => [box(0.55, 0.9, 0.05, 0, 1.15, -0.24, '#d8d2c4', Part.Body), box(0.1, 0.9, 0.06, 0, 1.15, -0.245, '#a33a3a', Part.Body), box(0.55, 0.1, 0.06, 0, 1.3, -0.245, '#a33a3a', Part.Body)];

/** Birim türü → model parçaları ve shader ayarları. */
interface ModelSpec {
  parts: Geo[];
  /** Nişan alan birim (okçu, tüfekçi, arbaletli). */
  aims: boolean;
  /** Taşıma pozunda sağ el silahının nişan pozuna göre ek dönüşü (rad). */
  carryR: number;
  /** Taşıma pozunda sol el yayının ek dönüşü (rad). */
  carryL: number;
  /** Yaylı okçu: yan duruş ve ok çekme döngüsü. */
  bow?: boolean;
  /** Dolduran silah: atış döngüsünün bu aralığında silah yeniden nişana kalkar. */
  reload?: [number, number];
}

/** Teknolojiyle değişen türlere eklenen parçalar (zırh / kalkan yükseltmesi). */
function upgradeParts(id: UnitTypeId): Geo[] {
  switch (id) {
    case 'azap':
    case 'yeniceri':
      return steelPlate();
    case 'milis':
      return ironRound(0.27);
    case 'skutatos':
      return ironOval();
    default:
      return [];
  }
}

/** Bu türün teknolojiyle görünüşü değişiyor mu? */
export function hasUpgradeLook(id: UnitTypeId): boolean {
  return id === 'azap' || id === 'yeniceri' || id === 'milis' || id === 'skutatos';
}

function spec(id: UnitTypeId, upgraded = false, detail = false): ModelSpec {
  const base = baseSpec(id, detail);
  if (upgraded) base.parts.push(...upgradeParts(id));
  return base;
}

function baseSpec(id: UnitTypeId, detail: boolean): ModelSpec {
  const uniform = (look: Look) => detail ? dressedSoldier(id, true, look) : humanoid(look);
  const OSM_RED = '#b0302a';
  const BYZ_PURPLE = '#5b2f86';
  switch (id) {
    case 'okcu':
      return { parts: [...uniform({ coat: OSM_RED, skirt: '#8e2621', legs: '#5a3b2a', sash: GOLD }), ...sarik(OSM_RED), ...bow(), ...quiver()], aims: true, carryR: 0, carryL: AIM_ANGLE, bow: true };
    case 'tufekci':
      return { parts: [...uniform({ coat: OSM_RED, skirt: '#2f3f66', skirtBottom: 0.5, legs: '#2f3f66', sash: GOLD }), ...(detail ? [] : bork()), ...musket()], aims: true, carryR: -2.55, carryL: 0, reload: [0.72, 0.9] };
    case 'azap':
      return { parts: [...uniform({ coat: '#8c3a2a', legs: '#6b5540', sleeves: '#d8cdb5', sash: '#d8cdb5' }), ...kulah('#a8322b'), ...spear(), ...roundShield('#8a6a3c', '#5c4128')], aims: false, carryR: 0, carryL: 0 };
    case 'yeniceri':
      return { parts: [...dressedSoldier(id, detail, {coat:'#b32531', legs:'#233449', skirtBottom:.43}), ...sword()], aims: false, carryR: 0, carryL: 0 };
    case 'sahi':
      return { parts: [...uniform({ coat: '#9a3a2c', legs: '#6b5540', sleeves: '#cbb894', sash: '#cbb894' }), ...kulah('#a8322b')], aims: false, carryR: 0, carryL: 0 };
    case 'sakaloz':
      // Topçu neferi: kısa kaftan, kuşak, kırmızı külah
      return { parts: [...uniform({ coat: '#8a2b2a', legs: '#3f4a5a', sleeves: '#d2c29c', sash: GOLD }), ...kulah('#9e2a2a')], aims: false, carryR: 0, carryL: 0 };
    case 'toksotes':
      return { parts: [...uniform({ coat: BYZ_PURPLE, legs: '#4a3b30', skirt: '#4a2670', sash: '#8a6a3c' }), ...leatherCap(), ...bow(), ...quiver()], aims: true, carryR: 0, carryL: AIM_ANGLE, bow: true };
    case 'arbaletli':
      return { parts: [...uniform({ coat: '#8a2f3a', legs: '#d8d2c4', armor: '#7c8086' }), ...kettleHat(), ...crossbow(), ...pavise()], aims: true, carryR: -0.9, carryL: 0, reload: [0.55, 0.8] };
    case 'milis':
      return { parts: [...uniform({ coat: '#73648c', legs: '#5a4c3e', skirt: '#5f507a', sash: '#a89878' }), ...clothCap('#b9ad94'), ...spear(2.2), ...roundShield('#6a3d8f', '#3e2b1a', 0.27)], aims: false, carryR: 0, carryL: 0 };
    case 'skutatos':
      return { parts: [...uniform({ coat: BYZ_PURPLE, legs: '#3e3048', skirt: BYZ_PURPLE, armor: '#868a90', sleeves: '#7c8086' }), ...helmet(), ...spear(2.6), ...ovalShield()], aims: false, carryR: 0, carryL: 0 };
    case 'hafifTop':
      return { parts: [...uniform({ coat: '#8a2f3a', legs: '#4a3b30', sleeves: '#bfb39a', sash: '#a89878' }), ...clothCap('#6a3d8f')], aims: false, carryR: 0, carryL: 0 };
    case 'manganon':
    default:
      return { parts: [...uniform({ coat: '#6e5a7e', legs: '#5a4c3e', sleeves: '#bfb39a', sash: '#a89878' }), ...clothCap('#bfb39a')], aims: false, carryR: 0, carryL: 0 };
  }
}

/**
 * Shader'a eklenen uzuv dönüşleri. aAnim = (adım fazı, yürüme miktarı, darbe, nişan 0–1).
 * Darbe: 0–1 yakın dövüş savuruşu; −1…−2 aralığı yaylı okçunun atış döngüsü (−1 − ilerleme).
 */
const ANIM_GLSL = /* glsl */ `
attribute float aPart;
attribute vec4 aAnim;
uniform float uCarryR;
uniform float uCarryL;
uniform float uBow;
mat3 rotX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
mat3 rotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
// Çekiş kolunun anahtar pozları (gövde çerçevesinde): x = eğim, y = sapma, z = kol boyu
const vec3 K_ANCHOR = vec3(-1.60, -1.67, 1.14); // kiriş yanakta, tam çekiş
const vec3 K_FOLLOW = vec3(-1.72, -2.55, 0.85); // bırakış: el geriye savrulur
const vec3 K_QUIVER = vec3(-2.48, -2.44, 0.80); // omuzdaki sadaktan ok
const vec3 K_NOCK   = vec3(-1.47, -1.20, 1.20); // oku yaya tak
const vec3 PULL_DIR = vec3(0.0, 0.976, -0.219); // yayın "geri" yönü, dinlenme çerçevesinde
vec3 drawKey(float p) {
  if (p < 0.10) return mix(K_ANCHOR, K_FOLLOW, smoothstep(0.0, 0.10, p));
  if (p < 0.35) return mix(K_FOLLOW, K_QUIVER, smoothstep(0.10, 0.35, p));
  if (p < 0.55) return mix(K_QUIVER, K_NOCK, smoothstep(0.35, 0.55, p));
  return mix(K_NOCK, K_ANCHOR, smoothstep(0.55, 0.85, p));
}
// Uzvun dönüşü: önce el bileğinde (silah taşıma pozu), sonra omuz / kalçada; S = kol boyu ölçeği,
// D = bilekten önce eklenen kayma (kiriş / ok çekişi), Y = yaylı okçunun gövde duruşu
void soldierPose(out mat3 R, out vec3 P, out mat3 R2, out vec3 P2, out float bob, out float S, out vec3 D, out mat3 Y) {
  float sw = sin(aAnim.x) * aAnim.y;
  float strike = aAnim.z >= 0.0 ? sin(aAnim.z * 3.14159) * 1.9 : 0.0;
  float draw = aAnim.z < -0.5 ? clamp(-aAnim.z - 1.0, 0.0, 1.0) : 1.0;
  float aim = aAnim.w;
  R = mat3(1.0); P = vec3(0.0); R2 = mat3(1.0); P2 = vec3(0.0); S = 1.0; D = vec3(0.0); Y = mat3(1.0);
  // Ağırlık aktarımı sırasında kalça alçalır.
  bob = .025 * aAnim.y - .115 * sw * sw;
  float bowAim = uBow * aim;
  // Yan duruş: sol omuz hedefe döner (bacaklar ve baş hariç)
  float stance = 0.7 * bowAim + .095 * sw * (1.0 - aim);
  if (aPart > 3.5 || aPart < 0.5) Y = rotY(stance);
  if (aPart > 1.5 && aPart < 3.5) {
    float side = aPart < 2.5 ? 1.0 : -1.0;
    P = vec3(0.0, ${HIP_Y.toFixed(2)}, 0.0);
    float hip = side * sw * .54;
    #ifdef NEAR_GAIT
      // Diz yalnız yerden kalkışta bükülür, baldır ve çizme aynı mafsalı izler.
      float lift = max(0.0, -side * cos(aAnim.x)) * aAnim.y;
      hip -= lift * .39;
      if (position.y < .46) {
        P2 = vec3(0., .46, 0.);
        R2 = rotX(lift * .96);
      }
    #endif
    R = rotX(hip);
  }
  else if (aPart > 3.5 && aPart < 4.5) {
    P = vec3(${(-ARM_X).toFixed(2)}, ${SHOULDER_Y.toFixed(2)}, 0.0);
    R = rotY(-stance) * rotX(-sw * 0.45 * (1.0 - aim) + aim * ${AIM_ANGLE.toFixed(2)});
  }
  else if (aPart > 4.5 && aPart < 5.5) {
    P = vec3(${ARM_X.toFixed(2)}, ${SHOULDER_Y.toFixed(2)}, 0.0);
    float pitch = sw * 0.45 * (1.0 - aim) + aim * ${AIM_ANGLE.toFixed(2)} - strike;
    if (uBow > 0.5) {
      vec3 k = drawKey(draw);
      R = rotY(k.y * aim) * rotX(mix(sw * 0.45 - strike, k.x, aim));
      S = mix(1.0, k.z, aim);
    } else R = rotX(pitch);
  }
  else if (aPart > 5.5 && aPart < 6.5) {
    P2 = vec3(${ARM_X.toFixed(2)}, ${HAND_Y.toFixed(2)}, 0.05); R2 = rotX(uCarryR * (1.0 - aim));
    P = vec3(${ARM_X.toFixed(2)}, ${SHOULDER_Y.toFixed(2)}, 0.0); R = rotX(sw * 0.45 * (1.0 - aim) + aim * ${AIM_ANGLE.toFixed(2)});
  }
  else if (aPart > 6.5) {
    P2 = vec3(${(-ARM_X).toFixed(2)}, ${HAND_Y.toFixed(2)}, 0.05); R2 = rotX(uCarryL * (1.0 - aim));
    P = vec3(${(-ARM_X).toFixed(2)}, ${SHOULDER_Y.toFixed(2)}, 0.0);
    R = rotY(-stance) * rotX(-sw * 0.45 * (1.0 - aim) + aim * ${AIM_ANGLE.toFixed(2)});
    // Çekiş: kiriş ortası ve ok, el kirişi yakaladıktan sonra yanağa kadar geri gelir
    float pull = draw < 0.55 ? 0.0 : smoothstep(0.55, 0.85, draw) * bowAim * 0.6;
    if (aPart > 8.5) {
      // Ok yalnız kirişe takılıyken: bırakınca kaybolur, sadaktan sonra yeniden belirir
      float nocked = step(0.45, draw) * step(0.5, bowAim);
      D = PULL_DIR * pull;
      S = nocked;
    } else if (aPart > 7.5) {
      D = PULL_DIR * pull;
      S = -1.0; // kiriş: ağırlık konumdan hesaplanır
    }
  }
}
`;

function patch(shader: THREE.WebGLProgramParametersWithUniforms, s: ModelSpec, normals: boolean, id: UnitTypeId) {
  shader.uniforms.uCarryR = { value: s.carryR };
  shader.uniforms.uCarryL = { value: s.carryL };
  shader.uniforms.uBow = { value: s.bow ? 1 : 0 };
  shader.vertexShader = ANIM_GLSL + shader.vertexShader;
  const pose = `
       mat3 sR; vec3 sP; mat3 sR2; vec3 sP2; float sBob; float sS; vec3 sD; mat3 sY;
       soldierPose(sR, sP, sR2, sP2, sBob, sS, sD, sY);`;
  // Konum: kiriş/ok kayması → bilek → kol boyu → omuz → gövde duruşu
  const move = `
       {
         vec3 t = transformed;
         ${id === 'yeniceri' || id === 'tufekci' ? `
         // Adım açıldıkça kaftanın ön ve arka eteklerini kaldır.
         if (aPart < 0.5 && t.y < 0.92) {
           float stride = abs(sin(aAnim.x) * aAnim.y);
           float hem = (0.92 - t.y) * stride;
           t.z += clamp(t.z * 9.0, -1.0, 1.0) * hem * 0.52;
           t.y += hem * 0.22;
         }` : ''}
         if (aPart > 7.5) {
           float wgt = sS < -0.5 ? 1.0 - clamp(length(t - sP2) / 0.6, 0.0, 1.0) : 1.0;
           t += sD * wgt;
           if (sS > -0.5 && sS < 0.5) t = sP2;
         }
         vec3 l = sR2 * (t - sP2) + sP2 - sP;
         if (aPart > 4.5 && aPart < 5.5) l.y *= sS;
         transformed = sY * (sR * l + sP);
         transformed.y += sBob;
       }`;
  if (normals) {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <beginnormal_vertex>',
      `#include <beginnormal_vertex>${pose}
       objectNormal = sY * (sR * (sR2 * objectNormal));`,
    );
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>${move}`);
  } else {
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>${pose}${move}`);
  }
}

export interface SoldierModel {
  mesh: THREE.InstancedMesh;
  anim: THREE.InstancedBufferAttribute;
  aims: boolean;
  bow: boolean;
  reload: [number, number] | null;
}

/** Birim türünün asker modelini, `capacity` örnek kapasiteli InstancedMesh olarak kur. */
type Uniform = NonNullable<UnitType['uniform']>;

function specialSoldier(id: UnitTypeId, uniform: Uniform, detail: boolean, upgraded: boolean, far: boolean): ModelSpec {
  const H = Part.Head,
    B = Part.Body,
    L = Part.ArmL,
    R = Part.ArmR;
  const gold = '#efc361',
    crimson = '#971c31',
    plum = '#562363',
    indigo = '#173150',
    leather = '#693c25';
  const look: Look =
    uniform === 'miners'
      ? { coat: '#82402b', legs: '#443631', sleeves: '#d8ba88', skirtBottom: 0.64, sash: '#c18c51' }
      : uniform === 'guards'
        ? {
            coat: plum,
            armor: '#778496',
            sleeves: '#432052',
            legs: '#302138',
            skirt: plum,
            skirtBottom: 0.52,
            sash: gold,
          }
        : { coat: indigo, legs: '#263648', skirt: crimson, skirtBottom: 0.42, sleeves: crimson, sash: gold };
  const parts = far ? distantSoldier(id, look.coat, true) : dressedSoldier(id, detail, look, true);
  const add = (...g: Geo[]) => parts.push(...g);
  if (uniform === 'miners') {
    // Leather apron, wrapped cap and a timber-handled pick.
    add(
      box(0.285, 0.51, 0.035, 0, 0.817, 0.22, leather, B, 0.14),
      cyl(0.112, 0.177, 0.16, 0, 1.8, 0, crimson, H, 8),
      cyl(0.18, 0.17, 0.082, 0, 1.76, 0, '#e1cba5', H, 8),
      box(0.32, 0.33, 0.2, 0, 1.262, -0.242, leather, B),
      inHand(new THREE.CylinderGeometry(0.023, 0.026, 1.06, 6).translate(0, 0.15, 0), 0.78, 1, R, WOOD),
      inHand(new THREE.BoxGeometry(0.091, 0.09, 0.19).translate(0, 0.625, 0).rotateY(1.15), 0.78, 1, R, IRON),
      inHand(
        new THREE.ConeGeometry(0.062, 0.295, 5).rotateX(1.82).translate(0, 0.59, 0.22).rotateY(1.15),
        0.78,
        1,
        R,
        STEEL,
      ),
    );
    if (!far) {
      add(
        inHand(new THREE.BoxGeometry(0.09, 0.041, 0.19).translate(0, 0.627, -0.169).rotateY(1.15), 0.78, 1, R, STEEL),
        box(0.32, 0.104, 0.23, 0, 1.37, -0.25, '#996240', B),
        tailored(
          H,
          0,
          [
            [1.754, 0.18, 0.18],
            [1.787, 0.184, 0.185],
            [1.82, 0.149, 0.154],
          ],
          ['#b89468', '#f3dfb9'],
          12,
        ),
      );
      // Small caged lantern hangs from the left hand.
      add(
        cyl(0.067, 0.067, 0.14, -0.32, 0.68, 0.05, '#ffb445', L, 6),
        cone(0.098, 0.082, -0.32, 0.784, 0.05, IRON, L),
        cyl(0.09, 0.09, 0.035, -0.32, 0.599, 0.05, IRON, L, 6),
        box(0.018, 0.09, 0.018, -0.32, 0.834, 0.05, IRON, L),
      );
      for (const s of [-1, 1]) {
        add(
          box(0.043, 0.393, 0.028, 0.144 * s, 1.265, 0.155, leather, B),
          box(0.043, 0.34, 0.023, s * 0.104, 1.26, -0.37, DARK_WOOD, B),
        );
        if (detail)
          for (const d of [-1, 1]) add(box(0.012, 0.16, 0.012, -0.32 + s * 0.049, 0.68, 0.05 + d * 0.045, IRON, L));
      }
      if (detail) {
        add(
          box(0.195, 0.126, 0.04, 0, 0.807, 0.259, '#48291d', B, 0.14),
          box(0.05, 0.037, 0.014, 0, 0.824, 0.284, GOLD, B),
        );
        for (let j = 0; j < 3; j++)
          add(
            finish(new THREE.TorusGeometry(0.106, 0.022, 5, 14).translate(0, 1.198, -0.399 - j * 0.03), '#bc905a', B),
          );
      }
    }
  } else if (uniform === 'guards') {
    add(
      ...(far
        ? [inHand(new THREE.BoxGeometry(0.044, 2.1, 0.044).translate(0, 0.59, 0), 0.75, 1, R, WOOD)]
        : spear(2.26)),
      disk(0.317, 0.066, -0.384, 1.024, 0.216, gold, L, 1, 1.46),
      disk(0.294, 0.058, -0.384, 1.024, 0.23, plum, L, 1, 1.46),
      box(0.047, 0.683, 0.016, -0.384, 1.024, 0.264, gold, L),
      box(0.402, 0.048, 0.016, -0.384, 1.115, 0.264, gold, L),
      tailored(
        H,
        0,
        [
          [1.735, 0.164, 0.166],
          [1.81, 0.15, 0.147],
          [1.915, 0.038, 0.045],
          [1.93, 0, 0],
        ],
        ['#657181', STEEL, gold],
        detail ? 16 : 7,
      ),
      tailored(
        H,
        0,
        [
          [1.88, 0.043, 0.039],
          [2.02, 0.072, 0.126, -0.048],
          [2.103, 0, 0, -0.204],
        ],
        [crimson, '#c63542'],
        6,
      ),
    );
    if (!far) {
      add(
        box(0.027, 0.155, 0.029, 0, 1.67, 0.164, gold, H),
        tailored(
          B,
          0,
          [
            [0.423, 0.377, 0.067, -0.286],
            [0.456, 0.376, 0.068, -0.286],
            [1.39, 0.264, 0.07, -0.135],
            [1.472, 0.155, 0.08, -0.088],
          ],
          [gold, plum, plum],
          12,
          true,
        ),
      );
      if (detail) {
        add(disk(0.075, 0.03, -0.384, 1.115, 0.282, gold, L), disk(0.049, 0.04, -0.384, 1.115, 0.29, crimson, L));
        for (const s of [-1, 1])
          for (const y of [0.887, 1.24]) {
            const x = -0.384 + s * 0.123;
            add(finish(new THREE.OctahedronGeometry(0.046).scale(0.85, 1.4, 0.28).translate(x, y, 0.267), gold, L));
          }
        for (let j = 0; j < 16; j++) {
          const a = (j * Math.PI) / 8;
          add(
            finish(
              new THREE.OctahedronGeometry(0.016).translate(
                -0.384 + 0.268 * Math.sin(a),
                1.024 + 0.39 * Math.cos(a),
                0.263,
              ),
              gold,
              L,
            ),
          );
        }
      }
    }
  } else {
    // Gilded buckler and a curved, tapered kilij.
    add(
      disk(0.218, 0.044, -0.36, 1.025, 0.183, gold, L),
      disk(0.192, 0.04, -0.36, 1.025, 0.196, indigo, L),
      box(0.183, 0.033, 0.04, 0.32, 0.858, 0.139, gold, R),
      tailored(
        H,
        0,
        [
          [1.906, 0.013, 0.014, 0.156],
          [2.11, 0.042, 0.022, 0.097],
          [2.238, 0.034, 0.02, 0.018],
          [2.29, 0, 0, -0.065],
        ],
        [gold, crimson, crimson],
        6,
      ),
    );
    const blade = tailored(
      R,
      0,
      [
        [0, 0.014, 0.025],
        [0.43, 0.014, 0.026],
        [0.67, 0.012, 0.041, -0.027],
        [0.81, 0.009, 0.032, -0.065],
        [0.912, 0, 0, -0.132],
      ],
      [STEEL, BRIGHT_STEEL, BRIGHT_STEEL, STEEL],
      4,
    );
    blade.rotateX(1.94).rotateY(0.31).translate(0.32, 0.855, 0.14);
    add(blade);
    if (!far) {
      add(
        disk(0.082, 0.045, -0.36, 1.025, 0.219, gold, L),
        box(0.028, 0.073, 0.191, 0.32, 0.891, 0.021, leather, R, 0.37),
      );
      if (detail) {
        add(sphere(0.052, -0.36, 1.025, 0.248, STEEL, L), box(0.02, 0.308, 0.018, 0, 1.194, 0.189, gold, B));
        for (let i = 0; i < 12; i++) {
          const a = (i * Math.PI) / 6;
          add(
            finish(
              new THREE.OctahedronGeometry(0.029)
                .scale(0.52, 1.48, 0.42)
                .rotateZ(-a)
                .translate(-0.36 + 0.137 * Math.sin(a), 1.025 + 0.137 * Math.cos(a), 0.222),
              gold,
              L,
            ),
          );
        }
      }
    }
  }
  if (uniform !== 'miners' && !far) {
    for (const s of [-1, 1]) {
      add(
        tailored(
          s < 0 ? L : R,
          s * 0.302,
          [
            [1.314, 0.111, 0.14],
            [1.34, 0.112, 0.14],
            [1.428, 0.109, 0.13],
            [1.476, 0.076, 0.085],
            [1.498, 0, 0],
          ],
          [gold, upgraded ? BRIGHT_STEEL : IRON, STEEL, gold],
          detail ? 12 : 6,
        ),
      );
    }
  }
  return { parts, aims: false, carryR: 0, carryL: 0 };
}
function distantSoldier(id:UnitTypeId, color?:string, custom=false) {
  const ottoman = ['azap','yeniceri','okcu','tufekci','sahi','sakaloz'].includes(id);
  const coat = color ?? (ottoman ? '#a93727' : '#634588');
  const parts = [
    cyl(.24,.29,.88,0,1.03,0,coat,Part.Body,6),
    cyl(.28,.28,.09,0,1.03,0,GOLD,Part.Body,6),
    cyl(.15,.15,.29,0,1.63,0,SKIN,Part.Head,6),
    cyl(.1,.2,id === 'yeniceri' ? .42 : .23,0,1.83,0,ottoman?'#e4d7b6':IRON,Part.Head,7),
  ];
  for (const sign of [-1,1]) {
    parts.push(box(.19,.85,.23,sign*.13,.47,0,'#40322c',sign<0?Part.LegL:Part.LegR));
    parts.push(box(.15,.62,.18,sign*.3,1.17,0,coat,sign<0?Part.ArmL:Part.ArmR));
  }
  if(custom) return parts;
  if(['milis','azap','skutatos','yeniceri'].includes(id)) {
    parts.push(inHand(new THREE.CylinderGeometry(.31,.31,.09,8),Math.PI/2,-1,Part.ArmL,IRON));
    parts.push(inHand(new THREE.BoxGeometry(.06,2.35,.06),.25,1,Part.ArmR,'#704626'));
  } else if(id==='okcu'||id==='toksotes') parts.push(...bow());
  else if(id==='arbaletli'||id==='tufekci') parts.push(inHand(new THREE.BoxGeometry(.1,.13,1.4),0,1,Part.ItemR,IRON));
  return parts;
}

export function createSoldierModel(id: UnitTypeId, capacity: number, upgraded = false, detail = false, far = false, uniform?: Uniform): SoldierModel {
  const s = uniform ? specialSoldier(id, uniform, detail, upgraded, far) : spec(id, upgraded, detail);
  if (far && !uniform) {
    for(const part of s.parts) part.dispose();
    s.parts = distantSoldier(id);
  }
  // Animasyon öncesi eş konum, normal, renk ve uzuv kimliğine sahip köşeleri paylaş.
  const raw = mergeGeometries(s.parts, false)!;
  const geo = mergeVertices(raw, 1e-5);
  raw.dispose();
  for (const p of s.parts) p.dispose();
  geo.computeBoundingSphere();
  const anim = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aAnim', anim);

  // Zırhlı varyant biraz metalik: çelik güneşte parlasın
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: upgraded ? 0.6 : 0.85, metalness: upgraded ? 0.25 : 0.05 });
  if (detail) mat.defines = { ...mat.defines, NEAR_GAIT: 1 };
  mat.onBeforeCompile = (sh) => patch(sh, s, true, id);
  mat.customProgramCacheKey = () => `soldier-${id}`;
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  if (detail) depth.defines = { NEAR_GAIT: 1 };
  depth.onBeforeCompile = (sh) => patch(sh, s, false, id);
  depth.customProgramCacheKey = () => `soldier-depth-${id}`;

  const mesh = new THREE.InstancedMesh(geo, mat, capacity);
  mesh.customDepthMaterial = depth;
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  return { mesh, anim, aims: s.aims, bow: !!s.bow, reload: s.reload ?? null };
}

/** Model üçgen sayısı (bütçe denetimi için). */
export function soldierTriangles(id: UnitTypeId): number {
  const s = spec(id);
  const geo = mergeGeometries(s.parts, false)!;
  const n = geo.getAttribute('position').count / 3;
  geo.dispose();
  return n;
}
