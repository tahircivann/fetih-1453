import { effects, notifications, type Effect } from '../audio/foley';
import { screenMix } from '../audio/spatial';
import type { SettingsStore } from './settings';
import {
  playEffect,
  silenceBattle,
  startMusic,
  stopMusic,
  isMusicPlaying,
  setSfxVolume,
  setMusicVolume,
  setMuted,
  getSfxVolume,
  getMusicVolume,
  isMuted,
} from '../audio/engine';

interface SoundEntry {
  label: string;
  icon: string;
  fn: () => void;
  group: string;
}

export function mountSoundTestPanel(settings: SettingsStore, onClose?: () => void): void {
  if (document.getElementById('sound-test')) return;
  silenceBattle();

  const overlay = document.createElement('dialog');
  overlay.id = 'sound-test';
  overlay.innerHTML = `
<style>
  #sound-test {
    position: fixed; inset: 0; z-index: 9999; border:none; width:100%; height:100%; max-width:none; max-height:none; box-sizing:border-box;
    background: rgba(10,12,16,.92);
    display: flex; flex-direction: column; align-items: center;
    overflow-y: auto; padding: 24px 16px 48px;
    font-family: system-ui, sans-serif; color: #e0d8c8;
  }
  #sound-test > * { flex-shrink:0; }
  #sound-test .controls { max-width:640px; }
  #sound-test output { font-size:13px; color:#f1d082; }
  #sound-test h1 {
    font-size: 22px; margin: 0 0 4px; letter-spacing: 1px;
    color: #c8a44e;
  }
  #sound-test .sub {
    font-size: 13px; color: #887; margin-bottom: 20px;
  }
  #sound-test .controls {
    display: flex; gap: 20px; align-items: center;
    flex-wrap: wrap; justify-content: center;
    margin-bottom: 24px; padding: 12px 20px;
    background: rgba(255,255,255,.04); border-radius: 10px;
  }
  #sound-test .controls label {
    font-size: 13px; display: flex; align-items: center; gap: 8px;
  }
  #sound-test .controls input[type=range] {
    width: 100px; accent-color: #c8a44e;
  }
  #sound-test .controls .val {
    font-size: 12px; color: #aa9; min-width: 32px;
  }
  #sound-test .controls button {
    padding: 6px 14px; border: 1px solid #554; border-radius: 6px;
    background: rgba(255,255,255,.06); color: #e0d8c8; cursor: pointer;
    font-size: 13px;
  }
  #sound-test .controls button:hover { background: rgba(255,255,255,.12); }
  #sound-test .controls button.active { background: #c8a44e33; border-color: #c8a44e; color: #c8a44e; }
  #sound-test .group-title {
    font-size: 14px; color: #887; text-transform: uppercase;
    letter-spacing: 2px; margin: 16px 0 8px; width: 100%; max-width: 640px;
    border-bottom: 1px solid #333; padding-bottom: 4px;
  }
  #sound-test .grid {
    display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 8px; width: 100%; max-width: 640px;
  }
  #sound-test .grid button {
    display: flex; align-items: center; gap: 8px;
    padding: 12px 14px; border: 1px solid #333; border-radius: 8px;
    background: rgba(255,255,255,.04); color: #e0d8c8;
    font-size: 14px; cursor: pointer; transition: all .15s;
    text-align: left;
  }
  #sound-test .grid button:hover {
    background: rgba(200,164,78,.15); border-color: #c8a44e;
    transform: scale(1.03);
  }
  #sound-test .grid button:active {
    background: rgba(200,164,78,.3); transform: scale(.97);
  }
  #sound-test .grid button .icon { font-size: 20px; }
  #sound-test .grid button .name { font-size: 13px; }
  #sound-test .close-btn {
    position: fixed; top: 12px; right: 16px;
    font-size: 24px; background: none; border: none;
    color: #887; cursor: pointer; z-index: 10000;
  }
  #sound-test .close-btn:hover { color: #e0d8c8; }
</style>
<button class="close-btn" title="Kapat">✕</button>
<h1>Ses Test Paneli</h1>
<div class="sub">F8 ile aç veya kapat · Maç sırasında F8 oyunu durdurmaz</div>
<div class="controls">
  <label>Efekt <input type="range" min="0" max="100" id="st-sfx"><span class="val" id="st-sfx-val"></span></label>
  <label>Müzik <input type="range" min="0" max="100" id="st-mus"><span class="val" id="st-mus-val"></span></label>
  <button id="st-mute">Sessiz</button>
  <button id="st-music">Müzik Başlat</button>
</div>
<div class="controls">
  <label>Kamera yüksekliği <input type="range" min="20" max="120" value="35" id="st-height"></label>
  <label>Sol / sağ <input type="range" min="-100" max="100" value="0" id="st-pan"></label>
  <output id="st-level"></output>
  <button id="st-both">Atış ve isabet</button>
  <button id="st-only">Top ekran dışında</button>
</div>
<div class="sub">Kamera ayarları savaş seslerini etkiler. Bildirimler sabit kalır.</div>
<div id="st-sounds" style="width:100%;max-width:640px"></div>
  `;
  document.body.appendChild(overlay);
  overlay.showModal();

  const sfxSlider = overlay.querySelector('#st-sfx') as HTMLInputElement;
  const sfxVal = overlay.querySelector('#st-sfx-val')!;
  const musSlider = overlay.querySelector('#st-mus') as HTMLInputElement;
  const musVal = overlay.querySelector('#st-mus-val')!;
  const muteBtn = overlay.querySelector('#st-mute') as HTMLButtonElement;
  const musicBtn = overlay.querySelector('#st-music') as HTMLButtonElement;
  const closeBtn = overlay.querySelector('.close-btn') as HTMLButtonElement;
  overlay.oncancel = (e) => {
    e.preventDefault();
    closeBtn.click();
  };
  const container = overlay.querySelector('#st-sounds')!;

  sfxSlider.value = String(Math.round(getSfxVolume() * 100));
  musSlider.value = String(Math.round(getMusicVolume() * 100));

  function syncUI() {
    sfxVal.textContent = sfxSlider.value + '%';
    musVal.textContent = musSlider.value + '%';
    muteBtn.classList.toggle('active', isMuted());
    muteBtn.textContent = isMuted() ? 'Sessiz ✓' : 'Sessiz';
    musicBtn.textContent = isMusicPlaying() ? 'Müzik Durdur' : 'Müzik Başlat';
    musicBtn.classList.toggle('active', isMusicPlaying());
  }
  syncUI();

  sfxSlider.addEventListener('input', () => {
    setSfxVolume(Number(sfxSlider.value) / 100);
    syncUI();
  });
  musSlider.addEventListener('input', () => {
    setMusicVolume(Number(musSlider.value) / 100);
    syncUI();
  });
  muteBtn.addEventListener('click', () => {
    setMuted(!isMuted());
    syncUI();
  });
  musicBtn.addEventListener('click', () => {
    if (isMusicPlaying()) stopMusic();
    else startMusic();
    syncUI();
  });
  const height = overlay.querySelector<HTMLInputElement>('#st-height')!;
  const pan = overlay.querySelector<HTMLInputElement>('#st-pan')!;
  const mix = () => screenMix(pan.valueAsNumber / 100, 0, height.valueAsNumber);
  function meter() {
    overlay.querySelector('output')!.textContent = height.value + ' m · Kazanç %' + Math.round((mix()?.gain ?? 0) * 100);
  }
  height.oninput = pan.oninput = meter;
  meter();
  let timer = 0;
  function demo(hidden: boolean) {
    silenceBattle();
    clearTimeout(timer);
    playEffect('cannon', () => screenMix(hidden ? -1.2 : -0.6, 0, height.valueAsNumber), true);
    timer = window.setTimeout(() => playEffect('earth', () => screenMix(0.55, 0, height.valueAsNumber), true), 820);
  }
  overlay.querySelector<HTMLButtonElement>('#st-both')!.onclick = () => demo(false);
  overlay.querySelector<HTMLButtonElement>('#st-only')!.onclick = () => demo(true);
  closeBtn.addEventListener('click', () => {
    clearTimeout(timer);
    silenceBattle();
    overlay.close();
    overlay.remove();
    settings.set({ sfxVolume: getSfxVolume(), musicVolume: getMusicVolume(), muted: isMuted() });
    onClose?.();
  });
  const battle = (Object.keys(effects) as Effect[]).map((kind) => ({
    label: effects[kind],
    icon: '▶',
    group: notifications.has(kind) ? 'Bildirim' : 'Savaş · Kamera testi',
    fn: () => playEffect(kind, notifications.has(kind) ? () => screenMix(0, 0, 20) : mix, true),
  }));

  // Grupla ve render et
  const groups = new Map<string, SoundEntry[]>();
  for (const s of battle) {
    if (!groups.has(s.group)) groups.set(s.group, []);
    groups.get(s.group)!.push(s);
  }

  for (const [name, entries] of groups) {
    const title = document.createElement('div');
    title.className = 'group-title';
    title.textContent = name;
    container.appendChild(title);

    const grid = document.createElement('div');
    grid.className = 'grid';
    for (const entry of entries) {
      const btn = document.createElement('button');
      btn.innerHTML = `<span class="icon">${entry.icon}</span><span class="name">${entry.label}</span>`;
      btn.addEventListener('click', () => {
        clearTimeout(timer);
        silenceBattle();
        entry.fn();
      });
      grid.appendChild(btn);
    }
    container.appendChild(grid);
  }
}
