import { DEFAULT_RULES, isRules } from './sim/content/rules';
import { storageLimits } from './sim/systems/economy';
import { commanderPanel } from './ui/commander';
import { cameraMix } from './audio/spatial';
import { sampleHeight } from './sim/map';
import type { Effect } from './audio/foley';
import { mountSoundTestPanel } from './ui/soundTest';
import { balanceSummary, closeBalance, openBalance, syncBalance } from './ui/balancePanel';
import type { Balance } from './sim/content/balance';
import '@fontsource/cinzel/600.css';
import '@fontsource/cinzel/700.css';
import * as THREE from 'three';
import { supplyLinks, supplyCuts } from './sim/supply';
import { SimpleAi } from './ai/simpleAi';
import { bindTouch } from './input/touch';
import { SelectionController } from './input/selection';
import { RtsCamera } from './render/camera';
import { TerritoryOverlay } from './render/territoryOverlay';
import { PointRenderer } from './render/points';
import { Effects } from './render/particles';
import { CoverOverlay, ProjectileRenderer } from './render/projectiles';
import { SiegeRenderer, WallRenderer } from './render/siege';
import { fogMap, createBackdropTerrain, createFeatures, createTerrain, groundUniforms } from './render/terrain';
import { settlement } from './render/settlement';
import { Battlefield } from './render/battlefield';
import { Water } from './render/water';
import { RangeIndicator } from './render/range';
import { createSky } from './render/sky';
import { createNature, planVegetation } from './render/nature';
import { createBackdrop } from './render/backdrop';
import { createCountryside } from './render/countryside';
import { OrderMarkers, UnitRenderer } from './render/units';
import { HQRenderer } from './render/headquarters';
import type { DomainEvent } from './sim/events';
import { renderMap } from './render/ground';
import { createFront } from './sim/fronts';
import { frontAt, isActiveSeries, type Side } from './sim/campaign';
import './ui/fronts.css';
import { createMap, MAPS, type MapId } from './sim/map';
import { setupStandardMatch } from './sim/scenario';
import { LocalCommandQueue, Simulation, TICK_DT } from './sim/simulation';
import { versionText } from './version';
import { initAudio, notify, stopMusic, playEffect, updateVoices, startMusic, isMusicPlaying } from './audio/engine';
import { Hud } from './ui/hud';
import { ICONS } from './ui/icons';
import { SquadLabels } from './ui/labels';
import { Minimap } from './ui/minimap';
import { isPopCap } from './sim/content/population';
import { fullscreenButton } from './ui/fullscreen';
import { Arrival } from './ui/arrival';
import { Menu } from './ui/menu';
import { HASH_EVERY, NetCommandQueue, type NetClient, type OnlineEvent, type PauseState } from './net/online';
import { PeerGuest, PeerHost } from './net/peer';
import { setSfxVolume, setMusicVolume, setMuted, setMutedEffects } from './audio/engine';
import { DIFFICULTIES, QUALITY_PRESETS, SettingsStore, loadMatch, saveMatch, type MatchConfig } from './ui/settings';
import { mountDuelPanel, parseDuel, setupDuel } from './dev/duelPanel';

// --- Maç kurulumu: ana menüden seçilen (oturumda saklı) ya da adres satırından (?basla, ?izle, ?taraf=1) ---
const params = new URLSearchParams(location.search);
const settings = new SettingsStore();
/** Geliştirici düellosu (?duello=okcu:toksotes&mesafe=40&tohum=1): iki takım açık arazide, yapay zekâ yok. */
const duelCfg = parseDuel(params);
let match: MatchConfig | null = duelCfg ? null : loadMatch();
if (!duelCfg && (!match || (!match.online && params.has('cephe'))) && (params.has('basla') || params.has('izle') || params.has('taraf'))) {
  const wins: Side[] = params.get('cephe') === 'sehir' ? [0] : params.get('cephe') === 'ova' ? [1] : [];
  match = { wins, faction: params.get('taraf') === '1' ? 1 : 0, difficulty: 'normal', watch: params.has('izle') };
}
// Adres satırından harita (?harita=pelekanon) kayıtlı maçın haritasını geçersiz kılar
const urlMap = params.get('harita');
if (match && !match.online && urlMap && Object.hasOwn(MAPS, urlMap)) match = { ...match, map: urlMap as MapId };
/** Açılış ekranı: maç seçilmedi → arka planda iki yapay zekâ savaşır, üstte ana menü. */
const titleMode = !match && !duelCfg;
const PLAYER = match?.faction ?? 0;
const AI_FACTION = 1 - PLAYER;
/** Çevrim içi maç: iki taraf da insan; emirler sunucudan turlar hâlinde gelir. */
const onlineCfg = match?.online ?? null;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
let entering = !reduceMotion && !duelCfg && !params.has('ses') && (!onlineCfg || !!match?.arrival);
let arrival: Arrival | undefined;
let onlinePause: PauseState | null = null;
// Geçiş yalnız yeni turda oynar. Yeniden bağlanan oyuncu doğrudan maça yetişir.
if (onlineCfg && match?.arrival) saveMatch({ ...match, arrival: false });

function depart(replace = true) {
  if (document.body.classList.contains('departing')) return;
  document.body.classList.add('departing');
  // Oda sahibi ayrılmadan önce karşı uç geçiş iletisini alabilsin.
  const delay = !reduceMotion || onlineCfg?.host ? 360 : 0;
  window.setTimeout(() => replace ? location.replace(location.pathname) : location.assign(location.pathname), delay);
}

// --- Domain ---
const wins = match?.wins ?? [];
// Tek maçlık harita (Pelekanon) seferin dışında kalır; varsayılan sefer cepheleri skora göre seçilir
const skirmish = !duelCfg && match?.map && match.map !== 'lykos' ? match.map : null;
const sourceMap = skirmish ? createMap(skirmish) : createFront(frontAt(wins));
const map = renderMap(sourceMap);
const village = settlement(map);
const queue = new LocalCommandQueue();
const listeners: ((e: DomainEvent) => void)[] = [];
const net = onlineCfg ? new NetCommandQueue((id) => sim.squads[id]?.faction ?? -1) : null;
const sim: Simulation = duelCfg
  ? new Simulation(sourceMap, queue, { publish: (e) => listeners.forEach((l) => l(e)) }, 256, duelCfg.seed)
  : new Simulation(sourceMap, net ?? queue, { publish: (e) => listeners.forEach((l) => l(e)) });

const duel = duelCfg ? setupDuel(sim, queue, duelCfg) : null;
const rules = isRules(match?.rules) ? match.rules : DEFAULT_RULES;
if (!duel) {
  sim.tactics.fog = rules.fog;
  sim.economy.resourceCap = storageLimits(rules.storage);
}
if (isPopCap(match?.popCap)) sim.economy.popCap = match.popCap;
const preset = onlineCfg?.balance ?? match?.balance;
if (preset) sim.setBalance(preset);
if (!duel) setupStandardMatch(sim);
if (match && !match.watch && !onlineCfg) sim.economy.factions[AI_FACTION].incomeMul = DIFFICULTIES[match.difficulty].incomeMul;
const ai = new SimpleAi(sim, AI_FACTION, (cmd) => queue.push(cmd, sim.tick + 1));
// İzleme modu (?izle ya da HUD düğmesi): oyuncunun tarafını da yapay zekâ yönetir
const playerAi = new SimpleAi(sim, PLAYER, (cmd) => queue.push(cmd, sim.tick + 1));
let spectating = titleMode || !!match?.watch || !!duel;
let speed = match?.watch ? 2 : 1;
let paused = false;
/** Oyuncu emirleri: izlerken (yapay zekâyla çakışmasın) ve duraklatılmışken yutulur. */
const playerIssue = (cmd: Parameters<typeof queue.push>[0]) => {
  if (entering || onlinePause || sim.winner >= 0 || (onlineCfg && !onlineState.clock)) return;
  if (onlineCfg) onlineClient?.send({ t: 'cmd', c: cmd });
  else if (!spectating && !paused) queue.push(cmd, sim.tick + 1);
};

// --- Çevrim içi bağlantı ---
const onlineState = { started: false, clock: false, peerConnected: true, desync: -1, error: '' };
const onlineClient: NetClient | null = onlineCfg
  ? onlineCfg.host
    ? new PeerHost({ resumeCode: onlineCfg.room })
    : new PeerGuest(onlineCfg.room, true)
  : null;
if (onlineClient && onlineCfg && net) {
  onlineClient.onOpen = () => {
    if (!entering) onlineClient.send({ t: 'rejoin', room: onlineCfg.room, token: onlineCfg.token, rules, popCap: sim.economy.popCap, map: match?.map ?? 'lykos', round: wins.length, balance: onlineCfg.balance });
  };
  onlineClient.onEvent = (e: OnlineEvent) => {
    if (e.t === 'next' && match) {
      if (!isActiveSeries(e.wins) || e.wins.length <= wins.length) {
        onlineState.error = 'Sefer skoru odayla eşleşmiyor.';
        renderWatch();
        return;
      }
      saveMatch({ ...match, arrival: true, wins: e.wins, online: { ...onlineCfg, balance: e.balance } });
      depart();
      return;
    }
    if (e.t === 'waiting' && e.faction === PLAYER) hud.waitForOpponent();
    if (e.t === 'welcome') {
      onlineState.error = '';
      for (const turn of e.history) net.receive(turn);
    }
    else if (e.t === 'turn') net.receive(e);
    else if (e.t === 'pause') onlinePause = e.state;
    else if (e.t === 'clock') {
      onlineState.clock = e.running;
      if (e.running) onlineState.started = true;
    }
    else if (e.t === 'room') onlineState.peerConnected = e.players.length === 2 && e.players.every((p) => p.connected);
    else if (e.t === 'desync') onlineState.desync = e.tick;
    else if (e.t === 'error') {
      onlineState.error = e.reason;
      if (sim.winner >= 0) hud.retryNext(e.reason);
    } else if (e.t === 'closed') {
      onlineState.clock = false;
      hud.retryNext('Bağlantı bekleniyor');
    }
    renderWatch();
    renderPause();
  };
}

// --- Render adapter'ı ---
const canvas = document.getElementById('game') as HTMLCanvasElement;
const compact = matchMedia('(pointer: coarse)').matches;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !compact });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, compact ? 1 : 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const HAZE = new THREE.Color('#dfdfd5');
scene.background = HAZE;
const haze = new THREE.Fog(HAZE, 40, 200);
scene.fog = haze;
// Yakın planı net tut, kamera uzaklaşınca pus da vadiden çekilsin.
function updateHaze(height: number) {
  haze.near = 6 + height * 1.08;
  haze.far = haze.near + 117 + height * .78;
}
scene.add(new THREE.HemisphereLight('#cbe0ff', '#978270', 1.32));
const sun = new THREE.DirectionalLight('#ffdfaf', 3.32);
sun.position.set(map.width / 2 - 81, 66, map.depth / 2 - 26);
sun.target.position.set(map.width / 2, 0, map.depth / 2);
sun.castShadow = true;
sun.shadow.normalBias = 0.045;
sun.shadow.bias = -0.00008;
sun.shadow.mapSize.set(2048, 2048);
const sc = sun.shadow.camera;
sc.left = sc.bottom = -90;
sc.right = sc.top = 90;
sc.far = 300;
scene.add(sun, sun.target);

const vegetation = planVegetation(map, compact);
const tactics = sim.tactics;
const fog = new THREE.DataTexture(new Uint8Array(tactics.width * tactics.depth), tactics.width, tactics.depth, THREE.RedFormat);
fog.magFilter = fog.minFilter = THREE.LinearFilter;
fogMap.value = fog;
let fogRevision = -1;
function updateFog() {
  const viewer = spectating || !tactics.fog ? -1 : PLAYER;
  if (viewer === tactics.viewer && fogRevision === tactics.revision) return;
  tactics.viewer = viewer;
  fogRevision = tactics.revision;
  if (viewer < 0 || !tactics.enabled || !fogRevision) fog.image.data.fill(255);
  else fog.image.data.set(tactics.sight[viewer]);
  fog.needsUpdate = true;
}
updateFog();
const terrain = createTerrain(map, vegetation);
const sunDir = sun.position.clone().sub(sun.target.position).normalize();
const water = map.riverHalfWidth || map.seaX !== undefined ? new Water(map, sunDir) : null;
if (water) scene.add(water.mesh);
const rotors: THREE.Mesh[] = [];
const nature = createNature(map, vegetation);
scene.add(createSky(HAZE, sunDir), terrain, createBackdropTerrain(map), createFeatures(map), nature, createBackdrop(map, rotors, compact));
if (map.seaX !== undefined) scene.add(createCountryside(map));
const points = new PointRenderer(sim, map);
scene.add(points.group);
const territoryOverlay = new TerritoryOverlay(sim, map);
scene.add(territoryOverlay.mesh);
const hqRenderer = new HQRenderer(sim, map);
scene.add(hqRenderer.group);
const effects = new Effects();
const battlefield = new Battlefield(map);
scene.add(effects.group, battlefield.marks, village);
const units = new UnitRenderer(sim, map, effects);
scene.add(units.group);
const markers = new OrderMarkers(map);
scene.add(markers.group);
const projectiles = new ProjectileRenderer(sim, map, effects);
scene.add(projectiles.group);
const walls = new WallRenderer(sim, map);
scene.add(walls.group);
const siegeFx = new SiegeRenderer(sim, map, effects);
scene.add(siegeFx.group);
// Örtü sim'in kendi harita kopyasından okunur: yıkılan sur molozu da görünsün
const coverOverlay = new CoverOverlay(sim.map);
scene.add(coverOverlay.mesh);

const rts = new RtsCamera(canvas, { width: map.width, depth: map.depth });
rts.height = 60;
const home = sim.base(PLAYER);
// Alt komuta şeridi ekranın altını kapatır: merkez ekranın ortasına yakın açılsın
rts.lookAt(home.x, home.z + (PLAYER === 0 ? 9 : -9));
if (PLAYER === 1) rts.yaw = 0;
if (duel) {
  // Dövüşü ortala, mesafe arttıkça uzaklaş (panel küçültülebilir)
  rts.height = Math.max(50, duel.cfg.dist * 1.6);
  rts.lookAt(64, 84);
}
if (titleMode) {
  rts.enabled = false;
  rts.height = 78;
  rts.lookAt(map.width / 2, map.depth / 2);
}

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  rts.resize(window.innerWidth, window.innerHeight);
}
window.addEventListener('resize', resize);
resize();

// Sürüm etiketi: hata bildirirken hangi derlemenin oynandığı görünsün
const buildInfo = document.createElement('div');
buildInfo.className = 'buildinfo';
buildInfo.textContent = versionText();
document.body.append(buildInfo);

// --- HUD ve girdi adapter'ları ---
const hudRoot = document.getElementById('hud')!;
const hud = new Hud(
  hudRoot,
  sim,
  PLAYER,
  (unitType) => playerIssue({ kind: 'produce', faction: PLAYER, unitType }),
  () => {
    if (selection.selected.size) playerIssue({ kind: 'reinforce', squadIds: [...selection.selected] });
  },
  (techId) => playerIssue({ kind: 'research', faction: PLAYER, techId }),
  () => {
    if (selection.selected.size) playerIssue({ kind: 'retreat', squadIds: [...selection.selected] });
  },
  (good) => playerIssue({ kind: 'trade', faction: PLAYER, good }),
  (unitType) => playerIssue({ kind: 'cancelProduce', faction: PLAYER, unitType }),
);
function applyBalance(balance: Balance) {
  sim.setBalance(balance);
  hud.refreshBalance();
  syncBalance(sim.balance);
  renderWatch();
}
if (net) net.onBalance = applyBalance;

// İzleme paneli: kumandayı yapay zekâya bırak / geri al, hız
const watch = document.createElement('div');
watch.className = 'panel watch';
hudRoot.appendChild(watch);
const fullscreen = fullscreenButton();
if (titleMode) document.body.append(fullscreen);
const commander = !titleMode && !duelCfg ? commanderPanel(sim,PLAYER,playerIssue) : null;
function placeFullscreen() {
  if (commander) watch.querySelector('[data-pause]')?.after(commander.button);
  if (!titleMode) watch.querySelector('[data-pause]')?.after(fullscreen);
}
const pauseButton = '<button data-pause title="Duraklat (P)" aria-label="Duraklat">Ⅱ</button>';
function renderWatch() {
  if (onlineCfg) return renderOnlineStatus();
  hud.spectating = spectating;
  document.body.classList.toggle('spectating', spectating);
  watch.innerHTML = spectating
    ? `${pauseButton}${ICONS.goz}<b>İzleme modu</b><span class="muted">iki taraf da yapay zekâ</span><span class="speeds">${[1, 2, 4, 8]
        .map((s) => `<button data-speed="${s}" class="${s === speed ? 'on' : ''}">${s}×</button>`)
        .join('')}</span><button data-toggle>Kumandayı al <kbd>İ</kbd></button>`
    : `${pauseButton}<button data-toggle>${ICONS.goz} Yapay zekâya bırak, izle <kbd>İ</kbd></button>${balanceButton()}`;
  placeFullscreen();
}
function balanceButton() {
  const hint = balanceSummary(sim.balance);
  return `<button data-balance title="${hint}">Birim dengesi${Object.keys(sim.balance).length ? ' ◆' : ''}</button>`;
}
watch.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (!b) return;
  if (b === fullscreen) return;
  if (b.hasAttribute('data-pause')) return requestPause();
  if (b.hasAttribute('data-balance')) {
    const save = onlineClient ? (balance: Balance) => onlineClient.send({ t: 'balance', balance }) : applyBalance;
    return openBalance(sim.balance, true, onlineClient && !onlineClient.isHost ? undefined : save);
  }
  if (b.dataset.speed) speed = Number(b.dataset.speed);
  if (b.hasAttribute('data-toggle')) toggleSpectate();
  renderWatch();
});
/** Çevrim içi durum paneli: oda, ping, rakibin bağlantısı, senkron uyarısı. */
let lastOnlineStatus = '';
function renderOnlineStatus() {
  const c = onlineClient!;
  const warn = onlineState.error
    ? `<span class="bad">${onlineState.error}</span>`
    : onlineState.desync >= 0
      ? `<span class="bad">Senkron kaybı (${Math.floor(onlineState.desync / 20)}. sn): iki ekrandaki maç farklılaştı</span>`
      : !c.connected
        ? `<span class="warn">${c.isHost ? 'Eşleştirme servisine bağlanılıyor…' : 'Odayı kurana bağlanılıyor…'}</span>`
        : onlineState.started && !onlineState.peerConnected
          ? `<span class="warn">Rakibin bağlantısı koptu — bekleniyor</span>`
          : !onlineState.clock
            ? `<span class="warn">Diğer oyuncu bekleniyor…</span>`
            : '';
  const html = `${pauseButton}<span class="dot ${c.connected && onlineState.clock ? 'on' : ''}"></span><b>Çevrim içi</b><span class="muted">oda ${onlineCfg!.room} · ${c.isHost ? 'kurucu' : c.connected ? `${c.ping} ms` : '—'}</span>${balanceButton()}${warn}`;
  if (html !== lastOnlineStatus) {
    watch.innerHTML = lastOnlineStatus = html;
    placeFullscreen();
  }
}
function toggleSpectate() {
  if (titleMode || onlineCfg) return;
  spectating = !spectating;
  if (!spectating) speed = 1;
  renderWatch();
}
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyI') toggleSpectate();
});
renderWatch();
listeners.push((e) => hud.onEvent(e));

// --- Ses sistemi: domain event'leri sese çevirir ---
initAudio();
let musicStarted = false;
function playAt(effect: Effect, x: number, z: number, offset = 1, count = 1) {
  if (!tactics.lit(x, z)) return;
  const y = sampleHeight(map, x, z) + offset;
  const audible = playEffect(effect, () => cameraMix(rts.camera, x, y, z), false, count);
  if (audible && !musicStarted && effect !== 'earth' && effect !== 'masonry') {
    musicStarted = true;
    if (!isMusicPlaying()) startMusic();
  }
}
listeners.push(e => {
  if (titleMode || entering || document.hidden || (net && net.backlog(sim.tick) > 6)) return;
  switch (e.kind) {
    case 'TakimHucumEtti':
    case 'TakimBozgunaUgradi': {
      const member = sim.squads[e.squadId].members.find(id => sim.world.alive[id]);
      if (member !== undefined) playAt(e.kind === 'TakimHucumEtti' ? 'charge' : 'rout', sim.world.posX[member], sim.world.posZ[member]);
      break;
    }
    case 'AskerOldu': playAt('death', sim.world.posX[e.entity], sim.world.posZ[e.entity]); break;
    case 'TakimEmirAldi':
      if (!spectating && sim.squads[e.squadId].faction === PLAYER) notify('order');
      break;
    case 'TakimSaldiriyor':
      if (!spectating && sim.squads[e.squadId].faction === PLAYER) notify('attack');
      break;
    case 'NoktaElegecti':
      if (e.faction === PLAYER) notify('capture');
      break;
    case 'MacBitti':
      stopMusic();
      notify(e.winner === PLAYER ? 'victory' : 'defeat');
      break;
    case 'TopAtesi': {
      const type = sim.squads[e.squadId].type;
      playAt(type.projectile === 'tas' ? 'sling' : type.id === 'sahi' ? 'cannon' : 'light', e.x, e.z);
      break;
    }
    case 'MermiDustu': playAt(e.wall ? 'masonry' : 'earth', e.x, e.z, e.wall ? 3 : 0.1); break;
    case 'MenzilliAtes': playAt(e.projectile === 'kursun' ? 'rifle' : e.projectile === 'civata' ? 'bolt' : 'bow', e.x, e.z, 1, e.count); break;
    case 'KilicTemasi': playAt('steel', e.x, e.z); break;
    // Ok isabet sesi şimdilik kapalı (istenirse yorumu kaldır)
    // case 'OkIsabeti': playAt('strike', e.x, e.z); break;
    case 'SurYikildi': playAt('collapse', e.x, e.z, 2); break;
  }
});

const minimap = new Minimap(hudRoot, sim, (x, z) => rts.lookAt(x, z));
const selection: SelectionController = new SelectionController(
  canvas,
  document.getElementById('selection-box') as HTMLDivElement,
  rts.camera,
  terrain,
  sim,
  units,
  {
    issue: playerIssue,
    onOrder: (x, z, fx, fz) => markers.spawn(x, z, fx, fz),
    onAttack: (target) => {
      const t = sim.squads[target];
      const m = t.members.find((e) => sim.world.alive[e]) ?? t.members[0];
      markers.spawn(sim.world.posX[m], sim.world.posZ[m], 0, 0, '#e2463a');
    },
    onAttackWall: (wallId) => {
      const f = sim.siege.walls[wallId].feature;
      markers.spawn((f.minX + f.maxX) / 2, f.minZ - 0.5, 0, 0, '#e2463a');
    },
    onRally: (x, z) => markers.spawn(x, z, 0, 0, '#f2c867'),
    onSelectionChanged: refreshSelection,
    canUseGroups: () => !spectating && !paused && sim.winner < 0,
    onGroupFocus: focusSquads,
  },
  PLAYER,
  walls.pickables,
  hqRenderer.building(PLAYER),
);
bindTouch(canvas, rts, selection);
const tools = document.createElement('div');
tools.className = 'touch-tools';
tools.innerHTML = '<button data-clear>Seçimi bırak</button><button data-panel="groups">Gruplar</button><button data-panel="prod">Üretim</button>';
hudRoot.appendChild(tools);
function togglePanel(panel?: string) {
  for (const button of tools.querySelectorAll<HTMLButtonElement>('[data-panel]')) {
    const open = button.dataset.panel === panel && button.getAttribute('aria-expanded') !== 'true';
    button.setAttribute('aria-expanded', String(open));
    hudRoot.classList.toggle(button.dataset.panel + '-open', open);
  }
}
tools.addEventListener('click', e => {
  const button = (e.target as HTMLElement).closest('button');
  if (!button) return;
  if (button.hasAttribute('data-clear')) selection.clearSelection();
  togglePanel(button.dataset.panel);
});
canvas.addEventListener('pointerdown', () => {
  if (hudRoot.classList.contains('prod-open') || hudRoot.classList.contains('groups-open')) togglePanel();
});
hud.onRallyClear = () => playerIssue({ kind: 'rally', faction: PLAYER, x: 0, z: 0, clear: true });
function refreshSelection() {
  hud.updateSelection(selection.selected, selection.hqSelected);
  hud.updateGroups(selection.selected, selection.controlGroups);
}
function focusSquads(ids: readonly number[]) {
  const alive = ids.flatMap(id => sim.squads[id].members.filter(e => sim.world.alive[e]));
  if (!alive.length) return;
  const x = alive.reduce((a, e) => a + sim.world.posX[e], 0) / alive.length;
  const z = alive.reduce((a, e) => a + sim.world.posZ[e], 0) / alive.length;
  rts.lookAt(x, z);
}
hud.onSelect = (id, toggle) => selection.selectCard(id, toggle);
hud.onGroup = (slot, action) => selection.useGroup(slot, action);
hud.onFocus = id => focusSquads([id]);
refreshSelection();
const ranges = new RangeIndicator(sim, units);
scene.add(ranges.group);
const labels = new SquadLabels(document.getElementById('labels')!, sim, units, rts.camera);
listeners.push((event) => {
  if (event.kind !== 'NoktaElegecti' && event.kind !== 'NoktaNotrlesti') return;
  const links = supplyLinks(sim.territory, PLAYER);
  const cuts = supplyCuts(sim.territory, PLAYER);
  labels.showSupplyLinks(links, cuts);
  minimap.supplyCuts = cuts;
  minimap.supplyLinks = links;
});

// --- Ayarlar: değiştikçe anında uygulanır ---
const labelsRoot = document.getElementById('labels')!;
settings.subscribe((s) => {
  const q = QUALITY_PRESETS[s.quality];
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, q.pixelRatio));
  if (sun.shadow.mapSize.x !== q.shadowMap) {
    sun.shadow.mapSize.set(q.shadowMap, q.shadowMap);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
  }
  sun.castShadow = s.shadows;
  resize();
  rts.speedMul = s.cameraSpeed;
  rts.edgeScroll = s.edgeScroll;
  rts.invertRotate = s.invertRotate;
  labelsRoot.classList.toggle('off', !s.labels);
  ranges.group.visible = s.rangeRings;
  setSfxVolume(s.sfxVolume);
  setMusicVolume(s.musicVolume);
  setMuted(s.muted);
  setMutedEffects(s.mutedEffects);
  document.documentElement.style.setProperty('--ui', String(s.uiScale));
  hud.showDev = s.perfInfo;
});
hud.onDevToggle = (on) => settings.set({ perfInfo: on });

// --- Menü: açılışta ana menü, maç içinde Esc ile duraklatma ---
const goMainMenu = () => {
  saveMatch(null);
  location.href = location.pathname;
};
const menu = new Menu(document.body, titleMode ? 'title' : 'pause', settings, {
  onSoundTest: onClose => mountSoundTestPanel(settings, onClose),
  onStart: (m) => {
    saveMatch({ ...m, arrival: true });
    depart(false);
  },
  onResume: () => setPaused(false),
  onRestart: () => location.reload(),
  onMainMenu: goMainMenu,
}, !!onlineCfg);
function setPaused(p: boolean) {
  paused = p;
  rts.enabled = !p && !titleMode;
  document.body.classList.toggle('paused', p);
  if (p) menu.show('main');
  else menu.hide();
}
hud.onMenu = () => setPaused(true);
hud.onGate = (wallId, open) => playerIssue({ kind: 'gate', faction: PLAYER, open, wallId });
hud.onMainMenu = goMainMenu;
if (match) {
  hud.series = skirmish ? undefined : wins;
  hud.onNext = results => {
    if (onlineClient) onlineClient.send({ t:'continue', round:wins.length, winner:sim.winner });
    else {
      saveMatch({ ...match!, wins:results, balance:sim.balance });
      depart();
    }
  };
  hud.onNewMatch = onlineCfg ? null : () => {
    saveMatch({ ...match!, wins:[], balance:sim.balance });
    depart();
  };
  listeners.push(e => {
    if (e.kind !== 'MacBitti') return;
    closeBalance();
    ceasefire.close();
    if (menu.isOpen) menu.hide();
  });
}
if (titleMode) {
  document.body.classList.add('title');
  menu.show('main');
}
if (entering) {
  rts.enabled = false;
  arrival = new Arrival(rts, compact || settings.get().quality === 'dusuk', titleMode, wins, () => {
    entering = false;
    arrival = undefined;
    rts.enabled = !titleMode;
    document.body.classList.add('arrived');
    if (onlineClient?.connected) onlineClient.onOpen();
  });
}

const ceasefire = document.createElement('dialog');
ceasefire.id = 'ceasefire';
ceasefire.setAttribute('aria-labelledby', 'ceasefire-title');
ceasefire.innerHTML = `<h2 id="ceasefire-title">Savaş duraklatıldı</h2>
  <p aria-live="polite"></p>
  <button data-ready>Devam etmeye hazırım</button>
  <button data-leave>Ana menüye dön</button>`;
document.body.appendChild(ceasefire);
ceasefire.oncancel = e => e.preventDefault();
ceasefire.querySelector<HTMLButtonElement>('[data-leave]')!.onclick = goMainMenu;
const ready = ceasefire.querySelector<HTMLButtonElement>('[data-ready]')!;
ready.onclick = () => {
  if (onlinePause) onlineClient?.send({ t: 'resume', round: wins.length, tick: onlinePause.tick });
};
function requestPause() {
  if (titleMode || sim.winner >= 0 || entering || onlinePause) return;
  if (!onlineClient) setPaused(!paused);
  else if (onlineState.clock) onlineClient.send({ t: 'pause', round: wins.length });
}
function renderPause() {
  if (!onlinePause || sim.winner >= 0) {
    if (ceasefire.open) {
      ceasefire.close();
      rts.enabled = true;
    }
    return;
  }
  if (!ceasefire.open) {
    closeBalance();
    if (menu.isOpen) setPaused(false);
    rts.enabled = false;
    document.querySelector<HTMLButtonElement>('#sound-test .close-btn')?.click();
    ceasefire.showModal();
  }
  const waiting = onlinePause.ready.includes(PLAYER);
  const connected = onlineClient?.connected && onlineState.peerConnected;
  ready.disabled = waiting || !connected;
  ready.textContent = !connected ? 'Bağlantı bekleniyor…' : waiting ? 'Rakibin bekleniyor…' : 'Devam etmeye hazırım';
  const by = onlinePause.by === PLAYER ? 'Oyunu duraklattın.' : 'Rakibin oyunu duraklattı.';
  ceasefire.querySelector('p')!.textContent = by + (onlinePause.ready.includes(1 - PLAYER)
    ? ' Rakibin hazır.' : ' İkiniz de hazır olunca savaş sürecek.');
}

if (params.has('ses')) mountSoundTestPanel(settings);

// Esc: menü açıksa geri / devam; seçim yoksa duraklat (seçim varsa önce seçim temizlenir)
window.addEventListener(
  'keydown',
  (e) => {
    if (entering) {
      e.stopImmediatePropagation();
      if (['Escape', 'Space', 'Enter'].includes(e.code)) {
        e.preventDefault();
        if (!e.repeat) arrival?.finish();
      }
      return;
    }
    if (ceasefire.open) {
      e.stopImmediatePropagation();
      return;
    }
    const lab = document.getElementById('sound-test');
    if (lab) {
      e.stopImmediatePropagation();
      if (e.code === 'Escape' || e.code === 'F8') {
        e.preventDefault();
        if (!e.repeat) lab.querySelector<HTMLButtonElement>('.close-btn')?.click();
      }
      return;
    }
    if (document.querySelector('.command-tree[open]')) return;
    if (e.code === 'F8' && !e.repeat && !document.querySelector('dialog[open]')) {
      e.preventDefault();
      mountSoundTestPanel(settings);
      return;
    }
    if (e.code === 'KeyP' && !e.ctrlKey && !e.metaKey && !e.altKey && !document.querySelector('dialog[open]')) {
      if (!e.repeat && (!menu.isOpen || !onlineCfg)) requestPause();
      return;
    }
    if (e.code !== 'Escape' && e.code !== 'F10') return;
    if (document.querySelector('.balance-dialog[open]')) return;
    if (menu.isOpen) {
      menu.back();
      e.stopImmediatePropagation();
      e.preventDefault();
      return;
    }
    if (titleMode || sim.winner >= 0) return;
    if (e.code === 'F10' || selection.selected.size === 0) {
      e.preventDefault();
      setPaused(true);
    }
  },
  { capture: true },
);

// Örtü göstergesi: takım seçiliyken imlecin çevresi
let pointer = { x: 0, y: 0, moved: false };
canvas.addEventListener('pointermove', e => {
  if (e.pointerType !== 'touch') pointer = { x: e.clientX, y: e.clientY, moved: true };
});

const duelPanel = duel
  ? mountDuelPanel(map, sim, duel, (n) => {
      paused = n === 0;
      speed = n || 1;
    })
  : null;
if (duel) document.body.classList.add('duelmode');

// --- Oyun döngüsü: sabit 20 Hz sim, değişken FPS render ---
const STEP_MS = TICK_DT * 1000;
let curtain = document.getElementById('curtain');
let last = performance.now();
let acc = 0;
let fps = 60;
let simMs = 0;
let hudTimer = 0;
let envTime = 0;

function frame(now: number) {
  const dtMs = Math.min(250, now - last);
  last = now;
  acc += dtMs;
  let steps = 0;
  if (entering || sim.winner >= 0 || (onlinePause && sim.tick >= onlinePause.tick)) acc = 0;
  else if (net) {
    // Çevrim içi: yalnız turu gelmiş adımlar oynanır. Geride kalınca (sekme arka plandaydı,
    // sayfa yenilendi) birikmiş adımlar hızla oynanıp yetişilir; tur gelmezse beklenir.
    const backlog = net.backlog(sim.tick);
    const budget = backlog > 6 ? Math.min(backlog - 2, 400) : 0;
    while (sim.winner < 0 && (acc >= STEP_MS || steps < budget) && net.canStep(sim.tick + 1) && steps < Math.max(5, budget)) {
      const t0 = performance.now();
      sim.step();
      if (sim.tick % HASH_EVERY === 0) onlineClient!.send({ t: 'hash', tick: sim.tick, h: sim.stateHash() });
      simMs = simMs * 0.9 + (performance.now() - t0) * 0.1;
      acc = Math.max(0, acc - STEP_MS);
      steps++;
    }
    if (!net.canStep(sim.tick + 1)) acc = Math.min(acc, STEP_MS);
  } else {
    const maxSteps = 5 * speed;
    acc += dtMs * (speed - 1);
    if (paused) acc = 0;
    while (sim.winner < 0 && acc >= STEP_MS && steps < maxSteps) {
      const t0 = performance.now();
      if (!duel) {
        if (spectating) playerAi.update();
        ai.update();
      }
      sim.step();
      simMs = simMs * 0.9 + (performance.now() - t0) * 0.1;
      acc -= STEP_MS;
      steps++;
    }
    if (steps === maxSteps) acc = 0;
  }
  const alpha = acc / STEP_MS;
  const dt = (onlinePause && sim.tick >= onlinePause.tick) || (paused && !net) ? 0 : dtMs / 1000;

  // Açılış ekranı: kamera vadinin üstünde ağır ağır döner
  if (arrival) arrival.move(now);
  else {
    if (titleMode) rts.yaw += dt * 0.035;
    rts.update(dt);
  }
  rts.camera.updateMatrixWorld();
  commander?.update(!entering && !spectating && !paused && !onlinePause && sim.winner < 0 && (!onlineCfg || onlineState.clock));
  updateVoices();
  updateHaze(rts.height);
  selection.prune();
  effects.setBudget(settings.get().quality, fps);
  updateFog();
  units.update(alpha, selection.selected, dt, rts);
  projectiles.update(alpha, dt);
  for (const tree of nature.children) {
    if (tree instanceof THREE.InstancedMesh && tree.userData.distantTree)
      tree.geometry = rts.height > 76 ? tree.userData.distantTree : tree.userData.normalTree;
  }
  walls.update(rts.height);
  siegeFx.update(alpha, dt, rts.height);
  battlefield.update(sim, effects);
  effects.update(dt);
  envTime += dt;
  groundUniforms.uTime.value = envTime;
  water?.update(envTime);
  for (const rotor of rotors) rotor.rotation.z = envTime * .42 + rotor.position.x;
  points.update(dt);
  territoryOverlay.update(dt);
  hqRenderer.update(dt);
  hqRenderer.updateRally(map, PLAYER, selection.hqSelected && selection.selected.size === 0, envTime);
  markers.update(dt);
  ranges.update(selection.selected);
  if (!entering) labels.update(selection.selected);
  if (pointer.moved || selection.selected.size === 0) {
    pointer.moved = false;
    const g = selection.selected.size ? selection.pickGround(pointer.x, pointer.y) : null;
    coverOverlay.show(g?.x ?? 0, g?.z ?? 0, !!g);
  }
  renderer.render(scene, rts.camera);
  arrival?.draw(renderer);
  if (curtain) {
    curtain.style.opacity = '0';
    const loading = curtain;
    curtain = null;
    setTimeout(() => loading.remove(), 500);
  }

  fps = fps * 0.95 + (1000 / Math.max(1, dtMs)) * 0.05;
  hudTimer += dt;
  if (hudTimer > 0.25) {
    hudTimer = 0;
    hud.update(fps, simMs);
    hud.updateSelection(selection.selected, selection.hqSelected);
    hud.updateArmy(selection.selected);
    minimap.update(rts.target.x, rts.target.z);
    duelPanel?.update();
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Geliştirme için konsoldan erişim
Object.assign(window, { sim, queue, ai, playerAi, selection, rts, effects, hud, menu, settings, net, onlineClient, onlineState });
