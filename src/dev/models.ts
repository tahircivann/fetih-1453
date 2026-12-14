/**
 * Geliştirme sayfası (/models.html): tüm asker modelleri yan yana, poz düğmeleriyle.
 * Oyuna dahil değil; modelleri ve uzuv hareketlerini sahne kalabalığı olmadan incelemek için.
 */
import * as THREE from 'three';
import { UNIT_TYPES, type UnitTypeId } from '../sim/content/units';
import { Effects } from '../render/particles';
import { createSoldierModel } from '../render/soldiers';
import { SiegeRenderer } from '../render/siege';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#c9d6dc');
scene.add(new THREE.HemisphereLight('#eef4ff', '#6b5a3e', 0.9));
const sun = new THREE.DirectionalLight('#fff1d6', 2.2);
sun.position.set(8, 14, 10);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16 });
scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: '#8f9a5a', roughness: 1 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);

const allIds = Object.keys(UNIT_TYPES) as UnitTypeId[];
const focusId = allIds.find(id => id === location.hash.slice(1));
const closeUp = !!focusId;
addEventListener('hashchange', () => location.reload());
const ids: UnitTypeId[] = focusId ? [focusId] : allIds;
let detailed = true;
let portrait = false;
const models = (closeUp ? ids.concat(ids) : ids).map((id, i) => {
  const high = !closeUp || i === 0;
  const m = createSoldierModel(id, 1, false, high);
  m.mesh.count = 1;
  const x = closeUp ? 0 : (i - (ids.length - 1) / 2) * 1.6;
  m.mesh.setMatrixAt(0, new THREE.Matrix4().makeTranslation(x, 0, 0));
  scene.add(m.mesh);
  const lbl = document.createElement('div');
  lbl.className = 'lbl';
  lbl.textContent = `${UNIT_TYPES[id].name} · ${m.mesh.geometry.index!.count / 3}△`;
  document.body.appendChild(lbl);
  return { ...m, x, lbl, id, high };
});
const fx = new Effects();
scene.add(fx.group);

// Kuşatma makinesi (?gun=manganon|sahi|hafifTop|sakaloz): oyundaki modelin aynısı, yanında ölçek için asker
const gunKind = new URLSearchParams(location.search).get('gun');
let gun: { root: THREE.Group; barrel: THREE.Object3D } | null = null;
if (gunKind) {
  const sr = new SiegeRenderer({} as never, {} as never, {} as never) as unknown as { makeGun(k: string): typeof gun };
  gun = sr.makeGun(gunKind)!;
  scene.add(gun.root);
  for (const m of models) {
    m.mesh.visible = false;
    m.lbl.hidden = true;
  }
  let tris = 0;
  gun.root.traverse((o) => {
    const g = (o as THREE.Mesh).geometry;
    if (g) tris += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
  });
  const lbl = document.createElement('div');
  lbl.className = 'lbl';
  lbl.style.cssText = 'left:50%;top:92%';
  lbl.textContent = `${UNIT_TYPES[gunKind as UnitTypeId]?.name ?? gunKind} · ${tris}△`;
  document.body.appendChild(lbl);
}
Object.assign(window, { gun });

let pose: 'dur' | 'yürü' | 'koş' | 'nişan' | 'darbe' = 'dur';
const running = new URLSearchParams(location.search).get('pose') === 'run';
if (running) pose = 'koş';
let yaw = running ? 1.12 : 0.25;
let spin = false;
const ui = document.getElementById('ui')!;
function renderUi() {
  ui.style.zIndex = "1";
  ui.innerHTML =
    `<select aria-label="Birim" style="padding:5px;color:#ffe9bc;background:#372217;border-radius:4px">
      <option value="">Tüm modeller</option>
      ${allIds.map(id => `<option value="${id}" ${focusId === id ? 'selected' : ''}>${UNIT_TYPES[id].name}</option>`).join('')}
    </select>` +
    (closeUp ? `<button data-detail class="${detailed ? 'on' : ''}">Detaylı</button><button data-original class="${!detailed ? 'on' : ''}">Önceki</button><button data-zoom>${portrait ? 'Tam boy' : 'Portre'}</button>` : '') +
    (['dur', 'yürü', 'koş', 'nişan', 'darbe'] as const).map((p) => `<button data-p="${p}" class="${p === pose ? 'on' : ''}">${p}</button>`).join('') +
    ` <button data-s class="${spin ? 'on' : ''}">döndür</button> <button data-fx="musket">tüfek dumanı</button><button data-fx="cannon">top</button><button data-fx="impact">düşüş</button><button data-fx="clash">kıvılcım</button>`;
  if (closeUp) ui.querySelectorAll("[data-fx]").forEach(button => button.remove());
}
ui.addEventListener('change', e => {
  if (e.target instanceof HTMLSelectElement) location.hash = e.target.value;
});
ui.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (!b) return;
  if (b.hasAttribute('data-detail')) detailed = true;
  if (b.hasAttribute('data-original')) detailed = false;
  if (b.hasAttribute('data-zoom')) portrait = !portrait;
  if (b.dataset.p) pose = b.dataset.p as typeof pose;
  if (b.hasAttribute('data-s')) spin = !spin;
  if (b.dataset.fx === 'musket') fx.musket(0, 1.42, 1, 0, 1);
  if (b.dataset.fx === 'cannon') fx.cannon(0, 0.9, 2, 0, 1);
  if (b.dataset.fx === 'impact') fx.impact(0, 0, 5, false);
  if (b.dataset.fx === 'clash') fx.clash(0, 1.1, 1);
  renderUi();
});
renderUi();

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
Object.assign(window, { setYaw: (y: number) => (yaw = y), fx });
resize();

let t = 0;
let phase = 0;
let last = performance.now();
const v = new THREE.Vector3();
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  t += dt;
  if (spin) yaw += dt * 0.25;
  if (gun) {
    camera.position.set(Math.sin(yaw) * 11, 5, Math.cos(yaw) * 11);
    camera.lookAt(0, 2, 0);
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
    return;
  }
  const radius = portrait ? 1.65 : closeUp ? Math.max(4.1, 2.8 / camera.aspect) : 17;
  camera.position.set(Math.sin(yaw) * radius, portrait ? 1.67 : closeUp ? 1.52 : 3.6, Math.cos(yaw) * radius);
  camera.lookAt(0, portrait ? 1.685 : closeUp ? 1.14 : 0.9, 0);
  const speed = pose === 'yürü' ? 1.6 : pose === 'koş' ? 3.2 : 0;
  const lastStep = Math.floor(phase / Math.PI + .5);
  phase += dt * speed * 3.4;
  const step = Math.floor(phase / Math.PI + .5);
  if (closeUp && speed > 2.4 && step !== lastStep) fx.footDust(step % 2 ? .11 : -.11, 0, 0, 0, speed);
  for (const m of models) {
    m.mesh.visible = m.high === detailed;
    m.lbl.hidden = !m.mesh.visible;
    if (!m.mesh.visible) continue;
    const a = m.anim.array as Float32Array;
    a[0] = phase;
    a[1] = Math.min(1, speed / 2.4);
    a[2] = pose === 'darbe' ? (t * 1.5) % 1 : -1;
    a[3] = pose === 'nişan' && m.aims ? 1 : 0;
    m.anim.needsUpdate = true;
    v.set(m.x, 2.3, 0).project(camera);
    m.lbl.style.left = `${(v.x * 0.5 + 0.5) * innerWidth}px`;
    m.lbl.style.top = portrait ? "91%" : `${(-v.y * 0.5 + 0.5) * innerHeight}px`;
  }
  fx.update(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
