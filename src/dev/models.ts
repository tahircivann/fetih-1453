/**
 * Geliştirme sayfası (/models.html): tüm asker modelleri yan yana, poz düğmeleriyle.
 * Oyuna dahil değil; modelleri ve uzuv hareketlerini sahne kalabalığı olmadan incelemek için.
 */
import * as THREE from 'three';
import { UNIT_TYPES, type UnitTypeId } from '../sim/content/units';
import { Effects } from '../render/particles';
import { createSoldierModel, soldierTriangles } from '../render/soldiers';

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

const ids = Object.keys(UNIT_TYPES) as UnitTypeId[];
const models = ids.map((id, i) => {
  const m = createSoldierModel(id, 1);
  m.mesh.count = 1;
  const x = (i - (ids.length - 1) / 2) * 1.6;
  m.mesh.setMatrixAt(0, new THREE.Matrix4().makeTranslation(x, 0, 0));
  scene.add(m.mesh);
  const lbl = document.createElement('div');
  lbl.className = 'lbl';
  lbl.textContent = `${UNIT_TYPES[id].name} · ${soldierTriangles(id)}△`;
  document.body.appendChild(lbl);
  return { ...m, x, lbl, id };
});
const fx = new Effects();
scene.add(fx.group);

let pose: 'dur' | 'yürü' | 'koş' | 'nişan' | 'darbe' = 'dur';
let yaw = 0.25;
let spin = false;
const ui = document.getElementById('ui')!;
function renderUi() {
  ui.innerHTML =
    (['dur', 'yürü', 'koş', 'nişan', 'darbe'] as const).map((p) => `<button data-p="${p}" class="${p === pose ? 'on' : ''}">${p}</button>`).join('') +
    ` <button data-s class="${spin ? 'on' : ''}">döndür</button> <button data-fx="musket">tüfek dumanı</button><button data-fx="cannon">top</button><button data-fx="impact">düşüş</button><button data-fx="clash">kıvılcım</button>`;
}
ui.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (!b) return;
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
let last = performance.now();
const v = new THREE.Vector3();
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  t += dt;
  if (spin) yaw += dt * 0.25;
  camera.position.set(Math.sin(yaw) * 17, 3.6, Math.cos(yaw) * 17);
  camera.lookAt(0, 0.9, 0);
  const speed = pose === 'yürü' ? 1.6 : pose === 'koş' ? 3.2 : 0;
  for (const m of models) {
    const a = m.anim.array as Float32Array;
    a[0] = t * speed * 3.4;
    a[1] = Math.min(1, speed / 2.4);
    a[2] = pose === 'darbe' ? (t * 1.5) % 1 : -1;
    a[3] = pose === 'nişan' && m.aims ? 1 : 0;
    m.anim.needsUpdate = true;
    v.set(m.x, 2.3, 0).project(camera);
    m.lbl.style.left = `${(v.x * 0.5 + 0.5) * innerWidth}px`;
    m.lbl.style.top = `${(-v.y * 0.5 + 0.5) * innerHeight}px`;
  }
  fx.update(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
