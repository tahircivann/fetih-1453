import * as T from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { abilities, calls, cost, leaders, specialType } from '../sim/commanders';
import { UNIT_TYPES, popCost, isMeleeUnit, type UnitTypeId, type UnitType } from '../sim/content/units';
import { createSoldierModel } from '../render/soldiers';
import { SiegeRenderer } from '../render/siege';

const el = (id: string) => document.getElementById(id)!;
const select = el('unit') as HTMLSelectElement;
const entries: { key: string; id: UnitTypeId; type: UnitType; info: string }[] = [];
for (const special of [true, false])
  for (const side of [0, 1]) {
    const group = document.createElement('optgroup');
    group.label = (side ? 'Bizans' : 'Osmanlı') + ' · ' + (special ? 'Özel' : 'Standart');
    const add = (key: string, id: UnitTypeId, type: UnitType, info = '') => {
      entries.push({ key, id, type, info });
      group.append(new Option(type.name, key));
    };
    if (special) {
      for (const l of leaders[side])
        l.skills.forEach((key, i) => {
          const id = calls[key];
          if (!id) return;
          const req = i % 2 ? ' · Önce ' + abilities[l.skills[i - 1]][0] : '';
          add(
            key,
            id,
            specialType(key, UNIT_TYPES[id]),
            `<b>${l.name} · ${cost(key, i)} KP</b>${req}<p>${abilities[key][1]} · Bekleme ${abilities[key][2]} sn</p>`,
          );
        });
    } else
      for (const id of Object.keys(UNIT_TYPES) as UnitTypeId[])
        if (UNIT_TYPES[id].faction === side) add(id, id, UNIT_TYPES[id]);
    select.append(group);
  }
const stage = el('stage');
const renderer = new T.WebGLRenderer({ alpha: true, antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
stage.append(renderer.domElement);
const scene = new T.Scene();
const camera = new T.PerspectiveCamera(36, 1, 0.02, 150);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enablePan = false;
controls.maxPolarAngle = Math.PI * 0.49;
const sun = new T.DirectionalLight('#fff0d6', 2.4);
sun.position.set(5, 9, 6);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
const rim = new T.DirectionalLight('#ffdb98', 2.2);
rim.position.set(-4, 4, -5);
scene.add(sun, rim, new T.HemisphereLight('#fffafa', '#dac4ac', 1.45));
const plinth = new T.Mesh(new T.CylinderGeometry(1, 1.04, 0.12, 80), new T.MeshStandardMaterial({ color: '#54483a' }));
plinth.receiveShadow = true;
plinth.position.y = -0.065;
const ring = new T.Mesh(new T.RingGeometry(0.94, 0.955, 80), new T.MeshBasicMaterial({ color: '#d2a55c' }));
ring.rotation.x = -Math.PI / 2;
ring.position.y = -0.004;
scene.add(plinth, ring);
let current: T.Object3D;
let soldier: ReturnType<typeof createSoldierModel> | undefined;
let targetY = 1, radius = 1,
  walking = false,
  phase = 0;
function reset() {
  const distance = (radius * 3.65) / Math.min(1, camera.aspect);
  controls.minDistance = radius * 0.6;
  controls.maxDistance = distance * 2;
  controls.target.set(0, targetY, 0);
  camera.position
    .copy(controls.target)
    .addScaledVector(new T.Vector3(soldier ? -0.37 : 0.8, soldier ? 0.16 : 0.39, 1).normalize(), distance);
  controls.update();
}
function resize() {
  const { clientWidth: w, clientHeight: h } = stage;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  reset();
}
new ResizeObserver(resize).observe(stage);
function show() {
  const { id, key, type: t, info } = entries[select.selectedIndex];
  history.replaceState(null, '', '#' + key);
  if (current) {
    scene.remove(current);
    current.traverse((obj) => {
      if (obj instanceof T.Mesh) {
        obj.geometry.dispose();
          obj.customDepthMaterial?.dispose();
        for (const mat of [obj.material].flat()) mat.dispose();
        if (obj instanceof T.InstancedMesh) obj.dispose();
      }
    });
  }
  soldier = undefined;
  walking = false;
  if (t.siege) {
    current = SiegeRenderer.makeGun(key === 'great' ? 'great' : id).root;
    const bounds = new T.Box3().setFromObject(current);
    const center = bounds.getCenter(new T.Vector3());
    current.position.sub(new T.Vector3(center.x, bounds.min.y, center.z));
    const size = bounds.getSize(new T.Vector3());
    targetY = size.y * 0.5;
    radius = Math.max(size.x, size.y, size.z) * 0.58;
  } else {
    soldier = createSoldierModel(id, 1, false, true, false, t.uniform);
    soldier.mesh.count = 1;
    soldier.mesh.setMatrixAt(0, new T.Matrix4());
    current = soldier.mesh;
    radius = 1.38; targetY = 1.17;
  }
  scene.add(current);
  for (const o of [plinth, ring]) o.scale.set(radius, 1, radius);
  ring.scale.setScalar(radius);
  let triangles = 0;
  current.traverseVisible((obj) => {
    if (obj instanceof T.Mesh) {
      obj.castShadow = true;
      triangles += (obj.geometry.index?.count ?? obj.geometry.attributes.position.count) / 3;
    }
  });
  el('count').textContent = `${select.selectedIndex + 1} / ${entries.length} · ${triangles.toLocaleString('tr')} üçgen`;
  el('pose').hidden = !soldier;
  el('pose').textContent = 'Yürü';
  const stats = {
    Takım: t.size,
    Nüfus: popCost(t),
    'Kişi başı can': t.hp,
    'Menzil (m)': t.range,
    ...(t.siege
      ? { 'Sur hasarı': t.siege.wallDamage, 'Alan hasarı': t.siege.splashDamage }
      : {
          'Yakın hasar': t.melee.damage,
          ...(isMeleeUnit(t) ? { Zırh: t.armor === 'agir' ? 'Ağır' : t.armor } : { 'Atış hasarı': t.damage }),
        }),
  };
  document.querySelector('article')!.innerHTML =
    `<div id="tag">${t.faction ? 'Bizans' : 'Osmanlı'} · ${info ? 'Komutan birliği' : 'Standart birlik'}</div><h1>${t.name}</h1>${info}<div id="stats">${Object.entries(
      stats,
    )
      .map(([k, v]) => `<div>${k}<strong>${v.toLocaleString('tr')}</strong></div>`)
      .join('')}</div>${
      info
        ? `<p>${key === 'great' || t.uniform ? 'Temel birlik' : 'Ortak model'} · ${UNIT_TYPES[id].name}</p><button data-base>Temel birimi gör</button>`
        : `<p>Bu modeli kullanan özel birlikler</p>${
            entries
              .filter((e) => e.id === id && e.info)
              .map((e) => `<button data-special="${e.key}">${e.type.name}</button>`)
              .join(' ') || 'Yok'
          }`
    }`;
  document.querySelectorAll<HTMLButtonElement>('article button').forEach(
    (b) =>
      (b.onclick = () => {
        select.value = b.dataset.special ?? id;
        show();
      }),
  );
  resize();
}
select.onchange = show;
for (const step of [-1, 1])
  el(step < 0 ? 'prev' : 'next').onclick = () => {
    select.selectedIndex = (select.selectedIndex + step + entries.length) % entries.length;
    show();
  };
el('spin').onclick = () => {
  controls.autoRotate = !controls.autoRotate;
  el('spin').setAttribute('aria-pressed', String(controls.autoRotate));
};
el('pose').onclick = () => {
  walking = !walking;
  el('pose').textContent = walking ? 'Dur' : 'Yürü';
};
el('reset').onclick = () => {
  if (controls.autoRotate) el('spin').click();
  if (walking) el('pose').click();
  reset();
};
select.value = entries.find((e) => e.key === location.hash.slice(1))?.key ?? 'great';
show();
let last = 0;
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  controls.update(dt);
  if (soldier) {
    if (walking) phase += dt * 5.4;
    soldier.anim.array.set([phase, walking ? 0.7 : 0, -1, 0]);
    soldier.anim.needsUpdate = true;
  }
  renderer.render(scene, camera);
});
