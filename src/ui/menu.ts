import { DEFAULT_RULES, isRules, STORAGE_OPTIONS } from '../sim/content/rules';
import { storageLimits } from '../sim/systems/economy';
import { choose, commanderField } from './commander';
import { campaignIntro, legend } from './campaign';
import { DEFAULT_POP_CAP, isPopCap, POP_OPTIONS } from '../sim/content/population';
import { balanceSummary, openBalance, closeBalance, syncBalance } from './balancePanel';
import { validateBalance, type Balance } from '../sim/content/balance';
import { isMapId, MAPS, type MapId } from '../sim/map';
import type { NetClient, OnlineEvent } from '../net/online';
import { PeerGuest, PeerHost } from '../net/peer';
import { CONTROLS_HTML } from './controls';
import { EMBLEMS, ICONS } from './icons';
import { versionText } from '../version';
import { effects, type Effect } from '../audio/foley';
import { DIFFICULTIES, QUALITY_PRESETS, type Difficulty, type MatchConfig, type Quality, type Settings, type SettingsStore } from './settings';

/** Ana menü (oyun açılışı) ya da duraklatma menüsü (maç içinde Esc). */
export type MenuMode = 'title' | 'pause';
type Screen = 'main' | 'setup' | 'settings' | 'controls' | 'online';

export interface MenuActions {
  onSoundTest: (onClose: () => void) => void;
  onStart: (m: MatchConfig) => void;
  onResume: () => void;
  onRestart: () => void;
  onMainMenu: () => void;
}

/** Taraf adları; rol ve görev haritaya göre (MAPS). */
const SIDES = [{ name: 'Osmanlı' }, { name: 'Bizans' }];

export class Menu {
  private el: HTMLDivElement;
  private screen: Screen = 'main';
  private open = false;
  private faction = 0;
  private difficulty: Difficulty = 'normal';
  private mapId: MapId = 'lykos';
  private sfxOpen = false;
  /** Çevrim içi lobi: menüde açılan bağlantı ve oda durumu. */
  private client: NetClient | null = null;
  private busy = false;
  private popCap = DEFAULT_POP_CAP;
  private rules = DEFAULT_RULES;
  private roomRules = DEFAULT_RULES;
  private roomCap = DEFAULT_POP_CAP;
  private roomMap: MapId = 'lykos';

  /** Harita seçimi: kuruculuk ekranında ve odada (konuk yalnız görür). */
  private mapField(room = false) {
    const cur = room ? this.roomMap : this.mapId;
    const locked = room ? !this.lobby.host : this.busy;
    return `<div class="field"><label>Harita</label><span class="seg">${(Object.keys(MAPS) as MapId[])
      .map((id) => `<button data-${room ? 'roommap' : 'onlinemap'}="${id}" class="${cur === id ? 'on' : ''}" ${locked ? 'disabled' : ''}>${id === 'lykos' ? 'Sefer' : MAPS[id].name}</button>`)
      .join('')}</span></div>${cur === 'lykos' ? campaignIntro : `<p class="mapstory">${MAPS[cur].story}</p>`}`;
  }

  private populationField(room = false) {
    const rules = room ? this.roomRules : this.rules;
    const cap = room ? this.roomCap : this.popCap;
    const locked = room ? !this.lobby.host : this.busy;
    return `<div class="field"><label for="pop-limit">Nüfus sınırı</label>
      <select id="pop-limit" ${locked ? 'disabled' : ''}>
        ${POP_OPTIONS.map(n => `<option value="${n}" ${n === cap ? 'selected' : ''}>${n}${n === DEFAULT_POP_CAP ? ' (varsayılan)' : ''}</option>`).join('')}
      </select><span class="muted">Oyuncu başına</span></div>
      <div class="field"><label for="fog-rule">Savaş sisi</label>
        <select id="fog-rule" ${locked ? 'disabled' : ''}>
          <option value="on" ${rules.fog ? 'selected' : ''}>Açık · Keşif gerekli</option>
          <option value="off" ${!rules.fog ? 'selected' : ''}>Kapalı · Tam görüş</option>
        </select>
      </div>
      <div class="field"><label for="storage-rule">Kaynak sınırı</label>
        <select id="storage-rule" ${locked ? 'disabled' : ''}>
          ${STORAGE_OPTIONS.map(n => {
            const c = storageLimits(n);
            const label = n === 1 ? 'Standart' : n === 0.5 ? 'Yarım' : n + ' kat';
            return `<option value="${n}" ${rules.storage === n ? 'selected' : ''}>${n ? label + ' · ' + c.asker + ' / ' + c.akce + ' / ' + c.barut : 'Sınırsız'}</option>`;
          }).join('')}
        </select><span class="muted">Asker / Akçe / Barut</span>
      </div>`;
  }

  private preset: Balance = {};
  private roomBalance: Balance = {};
  private lobby: {
    room?: string;
    token?: string;
    faction?: number;
    host?: boolean;
    players: { faction: number; connected: boolean }[];
    error: string;
  } = { players: [], error: '' };

  constructor(
    root: HTMLElement,
    private mode: MenuMode,
    private store: SettingsStore,
    private actions: MenuActions,
    /** Duraklatma menüsü çevrim içi maçta: oyun durmaz, yeniden başlatma yok. */
    private online = false,
  ) {
    this.el = document.createElement('div');
    this.el.id = 'menu';
    this.el.className = `menu ${mode} hidden`;
    root.appendChild(this.el);
    this.el.addEventListener('click', (e) => this.onClick(e));
    this.el.addEventListener('change', e => {
      const field = e.target;
      if (!(field instanceof HTMLSelectElement) || (this.lobby.room && !this.lobby.host)) return;
      if (field.id === 'fog-rule' || field.id === 'storage-rule') {
        const rules = field.id === 'fog-rule'
          ? { ...this.rules, fog: field.value === 'on' }
          : { ...this.rules, storage: Number(field.value) };
        if (!isRules(rules)) return;
        this.rules = rules;
        if (this.lobby.room) this.client?.send({ t: 'rules', rules });
        return;
      }
      if (field.id !== 'pop-limit') return;
      const cap = Number(field.value);
      if (!isPopCap(cap)) return;
      this.popCap = cap;
      if (this.lobby.room) this.client?.send({ t: 'popCap', popCap: cap });
    });
    this.el.addEventListener('input', (e) => this.onInput(e));
    this.el.addEventListener('keydown', (e) => {
      const t = e.target as HTMLElement;
      if (!t.matches('input.code')) return;
      e.stopPropagation(); // oyun kısayolları (Z, X, H…) yazarken tetiklenmesin
      if (e.key === 'Enter') (this.el.querySelector('[data-act="join"]') as HTMLButtonElement | null)?.click();
    });
  }

  get isOpen() {
    return this.open;
  }

  show(screen: Screen = 'main') {
    this.open = true;
    this.screen = screen;
    this.el.classList.remove('hidden');
    this.render();
  }

  hide() {
    this.open = false;
    this.el.classList.add('hidden');
  }

  /** Esc: alt ekrandan geri, duraklatma ana ekranından oyuna dön. true = olay tüketildi. */
  back(): boolean {
    if (!this.open) return false;
    if (this.screen === 'online') this.leaveLobby();
    if (this.screen !== 'main') this.show('main');
    else if (this.mode === 'pause') this.actions.onResume();
    return true;
  }

  private render() {
    const body =
      this.screen === 'setup'
        ? this.setupHtml()
        : this.screen === 'settings'
          ? this.settingsHtml(this.store.get())
          : this.screen === 'controls'
            ? this.controlsHtml()
            : this.screen === 'online'
              ? this.onlineHtml()
              : this.mode === 'title'
              ? this.titleHtml()
              : this.pauseHtml();
    this.el.innerHTML = body;
  }

  private titleHtml() {
    return `<div class="mtitle">
        <div class="memblems"><span class="osm">${EMBLEMS[0]}</span><span class="biz">${EMBLEMS[1]}</span></div>
        <h1>Fetih <span>1453</span></h1>
        <p class="sub">Üç cephe · İki galibiyet · Bir sefer</p>
      </div>
      <nav class="panel mnav">
        <button data-go="setup" class="primary">Savaşa başla</button>
        <button data-go="online">${ICONS.kilic} Çevrim içi oyna</button>
        <button data-act="watch">${ICONS.goz} Yapay zekâ savaşını izle</button>
        <button data-go="settings">${ICONS.ayar} Ayarlar</button>
        <button data-go="controls">Kontroller</button>
        <button data-act="duel">Geliştirici: birim düellosu</button>
        <button data-act="gallery">Geliştirici: 3D birlik vitrini</button>
      </nav>
      ${legend}
      <p class="mfoot mver muted">${versionText()}</p>`;
  }

  private pauseHtml() {
    if (this.online)
      return `<nav class="panel mnav pausebox">
        <h3>Menü</h3>
        <p class="muted mnote">Menü açıkken savaş sürer. İkiniz için de duraklatmak istersen oyun ekranındaki Ⅱ düğmesini kullan.</p>
        <button data-act="resume" class="primary">Oyuna dön <kbd>Esc</kbd></button>
        <button data-go="settings">${ICONS.ayar} Ayarlar</button>
        <button data-go="controls">Kontroller</button>
        <button data-act="mainmenu">Maçtan ayrıl</button>
      </nav>`;
    return `<nav class="panel mnav pausebox">
        <h3>Duraklatıldı</h3>
        <button data-act="resume" class="primary">Devam et <kbd>Esc</kbd></button>
        <button data-go="settings">${ICONS.ayar} Ayarlar</button>
        <button data-go="controls">Kontroller</button>
        <button data-act="restart">Maçı yeniden başlat</button>
        <button data-act="mainmenu">Ana menüye dön</button>
      </nav>`;
  }

  private setupHtml() {
    const sides = SIDES.map(
      (s, i) => `<button class="side ${i === 0 ? 'osm' : 'biz'} ${this.faction === i ? 'on' : ''}" data-faction="${i}">
        <span class="sem">${EMBLEMS[i]}</span><b>${s.name}</b><i>${MAPS[this.mapId].sides[i].role}</i><span class="muted">${MAPS[this.mapId].sides[i].text}</span></button>`,
    ).join('');
    const diffs = (Object.keys(DIFFICULTIES) as Difficulty[])
      .map((d) => `<button data-diff="${d}" class="${this.difficulty === d ? 'on' : ''}">${DIFFICULTIES[d].label}</button>`)
      .join('');
    return `<div class="panel mbox">
        <h3>Yeni sefer</h3>
        <div class="field"><label>Taraf</label></div>
        <div class="sides">${sides}</div>
        ${commanderField(this.faction)}
        <div class="field"><label>Zorluk</label><span class="seg">${diffs}</span><span class="muted note">${DIFFICULTIES[this.difficulty].note}</span></div>
        <div class="field"><label>Harita</label><span class="seg">${(Object.keys(MAPS) as MapId[])
          .map((id) => `<button data-map="${id}" class="${this.mapId === id ? 'on' : ''}">${id === 'lykos' ? 'Sefer' : MAPS[id].name}</button>`)
          .join('')}</span><span class="muted note">${this.mapId === 'lykos' ? 'Üç cepheli sefer' : MAPS[this.mapId].note}</span></div>
        ${this.populationField()}
        ${this.mapId === 'lykos' ? campaignIntro + legend : `<p class="mapstory">${MAPS[this.mapId].story}</p>`}
        <p class="touch-tip">Birliğe, ardından hedefe dokun. Haritayı sürükle, iki parmakla yakınlaştır.</p>
        <div class="actions"><button data-go="main">Geri</button><button data-act="start" class="primary">Başla</button></div>
      </div>`;
  }

  private settingsHtml(s: Settings) {
    const seg = (key: keyof Settings, opts: [string, string][], cur: string) =>
      `<span class="seg">${opts.map(([v, l]) => `<button data-set="${key}" data-val="${v}" class="${cur === v ? 'on' : ''}">${l}</button>`).join('')}</span>`;
    const toggle = (key: keyof Settings, on: boolean) =>
      `<button class="toggle ${on ? 'on' : ''}" data-set="${key}" data-val="${!on}" aria-pressed="${on}"><span></span></button>`;
    const slider = (key: keyof Settings, v: number, min: number, max: number, step: number, fmt: (x: number) => string) =>
      `<input type="range" data-slider="${key}" min="${min}" max="${max}" step="${step}" value="${v}"><output>${fmt(v)}</output>`;
    const q = (Object.keys(QUALITY_PRESETS) as Quality[]).map((k) => [k, QUALITY_PRESETS[k].label] as [string, string]);
    return `<div class="panel mbox settings">
        <h3>Ayarlar</h3>
        <h4>Görüntü</h4>
        <div class="field"><label>Kalite</label>${seg('quality', q, s.quality)}<span class="muted note">çözünürlük ve gölge keskinliği</span></div>
        <div class="field"><label>Gölgeler</label>${toggle('shadows', s.shadows)}</div>
        <h4>Kamera</h4>
        <div class="field"><label>Kaydırma hızı</label>${slider('cameraSpeed', s.cameraSpeed, 0.5, 2, 0.1, (x) => `${x.toFixed(1)}×`)}</div>
        <div class="field"><label>Kenar kaydırma</label>${toggle('edgeScroll', s.edgeScroll)}<span class="muted note">fare ekran kenarına gidince kamera kayar</span></div>
        <div class="field"><label>Döndürmeyi ters çevir</label>${toggle('invertRotate', s.invertRotate)}<span class="muted note">Q/E ve orta tuş</span></div>
        <h4>Ses</h4>
        <div class="field"><button data-act="sound">Geliştirici · Ses testi <kbd>F8</kbd></button></div>
        <div class="field"><label>Sessiz</label>${toggle('muted', s.muted)}</div>
        <div class="field"><label>Efekt sesi</label>${slider('sfxVolume', s.sfxVolume, 0, 1, 0.05, (x) => `%${Math.round(x * 100)}`)}</div>
        <div class="field"><label>Müzik</label>${slider('musicVolume', s.musicVolume, 0, 1, 0.05, (x) => `%${Math.round(x * 100)}`)}</div>
        <details class="sfx-list" ${this.sfxOpen ? "open" : ""}><summary>Ses efektleri (tek tek aç / kapat)</summary>
          ${(Object.keys(effects) as Effect[])
            .filter((k) => k !== 'strike') // ok isabet sesi geçici olarak tamamen kapalı
            .map((k) => {
              const on = !s.mutedEffects.includes(k);
              return `<div class="field"><label>${effects[k]}</label><button class="toggle ${on ? 'on' : ''}" data-sfx="${k}" aria-pressed="${on}"><span></span></button></div>`;
            })
            .join('')}
        </details>
        <h4>Arayüz</h4>
        <div class="field"><label>Arayüz boyutu</label>${slider('uiScale', s.uiScale, 0.8, 1.25, 0.05, (x) => `%${Math.round(x * 100)}`)}</div>
        <div class="field"><label>Takım etiketleri</label>${toggle('labels', s.labels)}</div>
        <div class="field"><label>Menzil çemberi</label>${toggle('rangeRings', s.rangeRings)}<span class="muted note">seçili menzilli takımda</span></div>
        <div class="field"><label>Performans bilgisi</label>${toggle('perfInfo', s.perfInfo)}<span class="muted note">FPS ve simülasyon süresi (F3)</span></div>
        <div class="actions"><button data-act="reset">Varsayılanlar</button><button data-go="main" class="primary">Tamam</button></div>
      </div>`;
  }

  private onlineHtml() {
    const L = this.lobby;
    const c = this.client;
    const err = L.error ? `<p class="bad">${L.error}</p>` : '';
    if (!L.room) {
      const offline = this.busy && c && !L.error ? `<p class="muted">Bağlanılıyor…</p>` : '';
      const sides = SIDES.map(
        (s, i) => `<button data-faction="${i}" class="${this.faction === i ? 'on' : ''}">${s.name}</button>`,
      ).join('');
      return `<div class="panel mbox online">
        <h3>Çevrim içi oyna</h3>
        ${offline}${err}
        <h4>Oda kur</h4>
        ${this.mapField()}
        ${this.populationField()}
        <div class="field"><label>Senin tarafın</label><span class="seg">${sides}</span><button data-act="create" class="primary">Oda kur</button></div>
        <div class="field"><label>Birim dengesi</label><span>${balanceSummary(this.preset)}</span><button data-act="balance" ${this.busy ? 'disabled' : ''}>Ayarla</button></div>
        <h4>Arkadaşının odasına katıl</h4>
        <div class="field"><label>Oda kodu</label><input class="code" maxlength="4" placeholder="ABCD" autocomplete="off" spellcheck="false"><button data-act="join" class="primary">Katıl</button></div>
        <p class="muted mnote">Odayı kuran, oyunun adresini ve oda kodunu arkadaşına gönderir; arkadaşı adresi açıp kodla katılır.
        Bağlantı iki tarayıcı arasında doğrudan kurulur, araya sunucu girmez. Odayı kuranın sekmesi maç boyunca açık kalmalı.
        En iyi sonuç için ikiniz de Chrome kullanın.</p>
        <div class="actions"><button data-act="leave">Geri</button></div>
      </div>`;
    }
    const slot = (f: number) => {
      const p = L.players.find((x) => x.faction === f);
      const who = !p ? '<span class="muted">bekleniyor…</span>' : f === L.faction ? '<b>sen</b>' : p.connected ? '<b>rakip hazır</b>' : '<span class="warn">bağlantı koptu</span>';
      return `<div class="pslot ${f === 0 ? 'osm' : 'biz'}"><span class="sem">${EMBLEMS[f]}</span><b>${SIDES[f].name}</b>${who}</div>`;
    };
    const full = L.players.length === 2;
    return `<div class="panel mbox online">
        <h3>Oda ${L.room}</h3>
        ${err}
        <div class="roomcode">${L.room}</div>
        ${
          L.host
            ? `<p class="center">Bu adresi ve oda kodunu rakibinle paylaş.<br><span class="link">${location.origin}${location.pathname}</span> <button data-act="copy">Kopyala</button></p>`
            : ''
        }
        ${commanderField(L.faction ?? this.faction)}
        ${this.mapField(true)}
        ${this.populationField(true)}
        <div class="field"><label>Birim dengesi</label><span>${balanceSummary(this.roomBalance)}</span><button data-act="balance">${L.host ? 'Ayarla' : 'İncele'}</button></div>
        <p class="muted">Kurucu maç sırasında yeni üretimlerin ayarlarını değiştirebilir. İki taraf da değişiklikleri görür.</p>
        <div class="pslots">${slot(0)}${slot(1)}</div>
        <div class="actions"><button data-act="leave">Odadan çık</button>${
          L.host
            ? `<button data-act="begin" class="primary" ${full ? '' : 'disabled'}>Maçı başlat</button>`
            : '<span class="muted">Odayı kuranın başlatması bekleniyor…</span>'
        }</div>
      </div>`;
  }

  /** Lobi bağlantısını kurar (kurucu ya da konuk) ve olaylarını dinler. */
  private attach(c: NetClient) {
    this.client?.close();
    this.client = c;
    this.busy = true;
    c.onEvent = (e: OnlineEvent) => {
      if (this.client !== c) return;
      const L = this.lobby;
      if (e.t === 'joined') {
        Object.assign(L, { room: e.room, token: e.token, faction: e.faction, host: e.host, error: '' });
        this.busy = false;
        if (e.host) c.send({ t: 'rules', rules: this.rules });
        if (e.host) c.send({ t: 'popCap', popCap: this.popCap });
        if (e.host) c.send({ t: 'map', map: this.mapId });
        if (e.host) c.send({ t: 'balance', balance: this.preset });
      } else if (e.t === 'room') {
        this.roomRules = e.rules;
        this.roomCap = e.popCap;
        this.roomMap = e.map ?? 'lykos';
        L.players = e.players;
        try {
          this.roomBalance = validateBalance(e.balance);
          syncBalance(this.roomBalance);
        } catch { L.error = 'Oda ayarları geçersiz. İkiniz de oyunu yenileyin.'; }
      } else if (e.t === 'error') {
        L.error = e.reason;
        this.busy = false;
        if (!L.room) {
          c.close();
          this.client = null;
        }
      } else if (e.t === 'closed' && L.room) {
        if (!L.host) closeBalance();
        L.error = L.host ? 'Rakibin bağlantısı koptu.' : 'Odayı kuranla bağlantı koptu.';
        if (!L.host) {
          c.close();
          this.client = null;
          Object.assign(L, { room: undefined, token: undefined, players: [] });
        }
      } else if (e.t === 'start' && L.room && L.token && L.faction !== undefined) {
        closeBalance();
        try {
          const balance = validateBalance(e.balance);
          this.actions.onStart({ rules: e.rules, popCap: e.popCap, map: e.map ?? 'lykos', faction: L.faction, difficulty: 'normal', online: { room: L.room, token: L.token, host: !!L.host, balance } });
          return;
        } catch { L.error = 'Oda ayarları yüklenemedi. İkiniz de oyunu yenileyin.'; }
      }
      if (this.open && this.screen === 'online') this.render();
    };
    this.render();
  }

  private leaveLobby() {
    this.client?.close();
    this.client = null;
    this.lobby = { players: [], error: '' };
    this.busy = false;
  }

  private controlsHtml() {
    return `<div class="panel mbox controls"><h3>Kontroller</h3>${CONTROLS_HTML}
        <div class="actions"><button data-go="main" class="primary">Geri</button></div></div>`;
  }

  private onClick(e: Event) {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.leader !== undefined) { choose(Number(d.side), Number(d.leader)); return this.render(); }
    if (d.go) return this.show(d.go as Screen);
    if (d.map) {
      this.mapId = d.map as MapId;
      return this.render();
    }
    if (d.onlinemap) {
      this.mapId = d.onlinemap as MapId;
      return this.render();
    }
    if (d.roommap) {
      if (this.lobby.host && isMapId(d.roommap)) this.client?.send({ t: 'map', map: d.roommap });
      return;
    }
    if (d.faction) {
      this.faction = Number(d.faction);
      return this.render();
    }
    if (d.diff) {
      this.difficulty = d.diff as Difficulty;
      return this.render();
    }
    if (d.sfx) {
      const list = this.store.get().mutedEffects;
      this.store.set({ mutedEffects: list.includes(d.sfx) ? list.filter((k) => k !== d.sfx) : [...list, d.sfx] });
      this.sfxOpen = true;
      return this.render();
    }
    if (d.set) {
      const key = d.set as keyof Settings;
      const v = d.val === 'true' ? true : d.val === 'false' ? false : d.val;
      this.store.set({ [key]: v } as Partial<Settings>);
      return this.render();
    }
    switch (d.act) {
      case 'sound': return this.actions.onSoundTest(() => this.render());
      case 'start':
        return this.actions.onStart({ rules: this.rules, popCap: this.popCap, faction: this.faction, difficulty: this.difficulty, map: this.mapId });
      case 'watch':
        return this.actions.onStart({ faction: 0, difficulty: 'normal', watch: true });
      case 'gallery':
        location.href = './birimler.html';
        return;
      case 'duel':
        location.href = `${location.pathname}?duello`;
        return;
      case 'resume':
        return this.actions.onResume();
      case 'restart':
        return this.actions.onRestart();
      case 'mainmenu':
        return this.actions.onMainMenu();
      case 'balance': {
        const room = this.lobby.room;
        return openBalance(room ? this.roomBalance : this.preset, false, room && !this.lobby.host ? undefined : balance => {
          this.preset = balance;
          if (room) this.client?.send({ t: 'balance', balance });
          else this.render();
        });
      }
      case 'create':
        this.lobby.error = '';
        return this.attach(new PeerHost({ faction: this.faction }));
      case 'join': {
        const code = (this.el.querySelector('input.code') as HTMLInputElement | null)?.value.trim().toUpperCase() ?? '';
        if (code.length !== 4) {
          this.lobby.error = 'Oda kodu 4 harf.';
          return this.render();
        }
        this.lobby.error = '';
        const g = new PeerGuest(code);
        g.send({ t: 'join', room: code });
        return this.attach(g);
      }
      case 'begin':
        return this.client?.send({ t: 'start' });
      case 'copy':
        void navigator.clipboard?.writeText(`${location.origin}${location.pathname}  (oda kodu: ${this.lobby.room})`);
        b.textContent = 'Kopyalandı';
        return;
      case 'leave':
        this.leaveLobby();
        return this.show('main');
      case 'reset':
        this.store.reset();
        return this.render();
    }
  }

  /** Kaydırıcılar sürüklenirken anında uygulanır; ekran yeniden çizilmez (sürükleme kopmasın). */
  private onInput(e: Event) {
    const t = e.target as HTMLInputElement;
    if (!t.dataset.slider) return;
    const key = t.dataset.slider as keyof Settings;
    const v = Number(t.value);
    this.store.set({ [key]: v } as Partial<Settings>);
    const out = t.nextElementSibling as HTMLOutputElement | null;
    if (out) out.textContent = key === 'cameraSpeed' ? `${v.toFixed(1)}×` : `%${Math.round(v * 100)}`;
  }
}
