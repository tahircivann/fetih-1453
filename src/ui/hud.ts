import { isHouse } from '../sim/map';
import { afterBattle, fronts, score, type Side } from '../sim/campaign';
import { campaignStrip } from './campaign';
import { veteranRank, VETERAN_XP, type Squad } from '../sim/squad';
import { CONTROLS_HTML } from './controls';
import { isSiegeUnit, popCost, UNIT_TYPES, type UnitTypeId } from '../sim/content/units';
import type { DomainEvent } from '../sim/events';
import { TICK_RATE, type Simulation } from '../sim/simulation';
import { TRADE_LOT, type TradeGood } from '../sim/systems/economy';
import { VICTORY_START, OPENING_SECONDS, DRAIN_PER_POINT } from '../sim/systems/territory';
import { HQ_MAX_HP } from '../sim/systems/headquarters';
import { TECHS } from '../sim/systems/tech';
import { EMBLEMS, ICONS, unitIcon } from './icons';
import { mountDuelBoard } from './matchups';
import { unitInfoHtml } from './unitInfo';

function rankTitle(s: Squad): string {
  const rank = veteranRank(s);
  const name = ['Acemi', 'Tecrübeli', 'Kıdemli', 'Seçkin'][rank];
  const next = rank < 3 ? ` / ${VETERAN_XP[rank]}` : '';
  return `${name} · ${s.experience}${next} TP`;
}

const FACTION_NAMES = ['Osmanlı', 'Bizans'];
const FACTION_CLASS = ['osm', 'biz'];
const HOTKEYS = ['Z', 'X', 'C', 'V', 'B', 'N'];
const RES = ['asker', 'akce', 'barut'] as const;
const RES_NAMES: Record<string, string> = { asker: 'Asker (insan gücü)', akce: 'Akçe', barut: 'Barut' };
const RES_SHORT: Record<string, string> = { asker: 'Asker', akce: 'Akçe', barut: 'Barut' };
/** Günlük satırı bu kadar saniye sonra solmaya başlar. */
const LOG_FADE_S = 14;

const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec) % 60).padStart(2, '0')}`;

interface LogLine {
  html: string;
  time: string;
  born: number;
}

/** HUD adapter'ı: sim durumunu okur, domain event'leri günlüğe ve duyurulara yazar, üretim kartlarını sunar. */
export class Hud {
  private top: HTMLDivElement;
  private victory: HTMLDivElement;
  private root: HTMLElement;
  /** Seçili takımların anahtarı: kart giriş animasyonu yalnız seçim değişince oynar (panel 0,25 sn'de bir yenilenir). */
  private selKey = '';
  /**
   * Son yazılan HTML metinleri. innerHTML ile karşılaştırma işe yaramaz: tarayıcının ürettiği metin bizimkinden
   * hep farklıdır, panel her 0,25 sn'de baştan kurulur ve simgeler yanıp söner.
   */
  private selHtml = '';
  private armyHtml = '';
  private freshTimer = 0;
  private toasts: HTMLDivElement;
  private sel: HTMLDivElement;
  private army: HTMLDivElement;
  private groupBar: HTMLDivElement;
  private log: HTMLDivElement;
  private prod: HTMLDivElement;
  private techPanel: HTMLDivElement;
  private techBtn!: HTMLButtonElement;
  private help: HTMLDivElement;
  private matchups: HTMLDivElement;
  private end: HTMLDivElement;
  private lines: LogLine[] = [];
  /** Olaylar paneli açık mı (varsayılan kapalı, tercih saklanır) ve kapalıyken biriken olay sayısı. */
  private logOpen = localStorage.getItem('fetih.olaylar') === '1';
  private unread = 0;
  private lootAccum = { asker: 0, akce: 0, barut: 0 };
  private lastLootToast = 0;
  /** Performans satırı (F3 ya da Ayarlar). */
  showDev = false;
  /** F3 ile değişince ayarlara da yazılsın. */
  onDevToggle: (on: boolean) => void = () => {};
  /** Menü düğmesi (duraklatma menüsü). */
  onMenu: () => void = () => {};
  /** Bitiş ekranından ana menüye. */
  onMainMenu: () => void = () => {};
  /** Tamamlanan savaşların galipleri, ilk savaştan başlayarak. */
  series?: Side[];
  onNext: (results: Side[]) => void = () => {};
  onNewMatch: (() => void) | null = () => location.reload();
  /** İzleme modunda bitiş ekranı taraf tutmaz. */
  spectating = false;
  /** Kapı düğmesi: tek kapıyı aç / kapat (yalnızca kapının sahibi). */
  onGate: (wallId: number, open: boolean) => void = () => {};
  /** Kapı düğmeleri (batıdan doğuya). */
  private gateBtns: { id: number; el: HTMLButtonElement }[] = [];
  /** Shift ile tıklama takımı seçime ekler veya seçimden çıkarır. */
  onSelect: (squadId: number, toggle: boolean) => void = () => {};
  onGroup: (slot: number, action: 'save' | 'recall' | 'clear') => void = () => {};
  /** Merkez kartındaki "Noktayı kaldır". */
  onRallyClear: () => void = () => {};
  /** Seçim kartına çift tıklama: kamerayı takıma götür. */
  onFocus: (squadId: number) => void = () => {};
  private readonly playerUnits: UnitTypeId[];

  constructor(
    root: HTMLElement,
    private sim: Simulation,
    private player: number,
    private onProduce: (unitType: UnitTypeId) => void,
    private onReinforce: () => void,
    private onResearch: (techId: string) => void = () => {},
    private onRetreat: () => void = () => {},
    private onTrade: (good: TradeGood) => void = () => {},
    private onCancel: (unitType: UnitTypeId) => void = () => {},
  ) {
    this.playerUnits = (Object.keys(UNIT_TYPES) as UnitTypeId[]).filter((k) => UNIT_TYPES[k].faction === player);
    const heavy = this.playerUnits.indexOf('sahi'), light = this.playerUnits.indexOf('sakaloz');
    if (heavy >= 0 && light > heavy) [this.playerUnits[heavy], this.playerUnits[light]] = ['sakaloz', 'sahi'];
    // Tarafın rengi bütün arayüze işler (çerçeve vurgusu, amblem)
    root.classList.remove('osm', 'biz');
    root.classList.add(FACTION_CLASS[player], 'nosel');
    root.innerHTML = `
      <div class="topbar" aria-hidden="true"></div>
      <div class="dock" aria-hidden="true"><div class="dockbg"></div><span class="dockem">${EMBLEMS[player]}</span></div>
      <div class="panel top ${FACTION_CLASS[player]}"></div>
      <div class="victory"></div>
      <div class="toasts"></div>
      <div class="panel log hidden"><h3>Olaylar<button class="logx" title="Kapat (L)">×</button></h3><div class="lines"></div></div>
      <div class="panel army"></div>
      <div class="panel groups hidden" role="group" aria-label="Takım grupları">
        <span>Gruplar<small>+ Kaydet</small></span>
        ${Array.from({ length: 9 }, (_, i) => `<button type="button" data-slot="${i+1}">${i+1}<small>+</small></button>`).join('')}
      </div>
      <div class="panel sel none"></div>
      <div class="panel prod${this.playerUnits.length > 5 ? ' wide' : ''}">
        <h3>Üretim<button class="techbtn" title="Teknoloji (F2)">Teknoloji<span class="tstate"></span><kbd>F2</kbd></button><button class="techbtn mbtn" title="Düello tablosu (F4)">Anti<kbd>F4</kbd></button><span class="helpkey" title="Kontroller"><kbd>F1</kbd></span></h3>
        <div class="cards" style="grid-template-columns: repeat(${this.playerUnits.length}, 1fr)">${this.playerUnits
          .map((id, i) => {
            const u = this.sim.unitTypes[id];
            const costs = this.costsHtml(id);
            return `<button class="card" data-unit="${id}">
              <kbd>${HOTKEYS[i]}</kbd><span class="qn" title="İptal et, kaynaklar geri gelir (ya da kartta sağ tık)"></span><span class="qbar"><i></i></span>${unitIcon(id)}<span class="nm">${u.name}</span><span class="costs">${costs}</span></button>`;
          })
          .join('')}</div>
        ${this.playerUnits.map((id) => `<div class="utip" data-unit="${id}">${unitInfoHtml(id, this.sim.unitTypes[id], !!Object.keys(this.sim.balance).length)}</div>`).join('')}
        <style>${this.playerUnits.map((id) => `.prod:has(.card[data-unit="${id}"]:hover) .utip[data-unit="${id}"]`).join(',')} { display: block; }</style>
        <div class="market" title="Pazar: ${TRADE_LOT} akçe ver, asker ya da barut al. Her alım o malın fiyatını artırır; fiyat zamanla düşer.">
          <span class="mlabel">Pazar</span>
          ${(['asker', 'barut'] as const).map((g) => `<button class="trade" data-good="${g}"><span class="give">${ICONS.akce}${TRADE_LOT}</span><span class="arrow">→</span><span class="get">${ICONS[g]}<b></b></span></button>`).join('')}
        </div>
        ${this.gateRowHtml()}
      </div>
      <div class="panel help hidden">
        <h3>Kontroller<button class="touch-close" aria-label="Kapat">×</button></h3>
        ${CONTROLS_HTML}
      </div>
      <div class="panel matchups hidden">
        <h3>Düello tablosu<button class="mclose" title="Kapat (F4)">×</button></h3>
        <p class="bal-note warn ${Object.keys(this.sim.balance).length ? '' : 'hidden'}">Bu tablo standart birim değerlerine göre hesaplandı.</p><div class="duelboard"></div>
      </div>
      <div class="panel tech hidden">
        <h3>Teknoloji<button class="tclose" title="Kapat (F2)">×</button></h3>
        <div class="tcards">${this.playerTechs().map((id) => {
          const t = TECHS[id];
          const costs = (['akce', 'barut'] as const).filter(k => t.cost[k] > 0)
            .map(k => `<span class="c" data-res="${k}">${ICONS[k]}${t.cost[k]}</span>`).join('');
          return `<button class="tcard" data-tech="${id}" title="${t.description}">
            <span class="tnm">${t.name}</span><span class="tdesc">${t.description}</span><span class="tcosts">${costs}</span>
            <span class="ttime">${Math.round(t.researchTicks / 20)} sn</span></button>`;
        }).join('')}</div>
        <div class="tprog"></div>
      </div>
      <button class="panel logbtn" title="Olaylar (L)">${ICONS.olay}<span class="lbadge hidden"></span></button>
      <button class="panel menubtn" title="Menü (Esc)">${ICONS.menu}</button>
      <div class="end hidden"></div>`;
    this.root = root;
    this.top = root.querySelector('.top')!;
    this.victory = root.querySelector('.victory')!;
    this.toasts = root.querySelector('.toasts')!;
    this.sel = root.querySelector('.sel')!;
    this.army = root.querySelector('.army')!;
    this.groupBar = root.querySelector('.groups')!;
    this.groupBar.querySelectorAll('button').forEach(button => {
      const slot = Number(button.dataset.slot);
      button.addEventListener('click', e => {
        const save = e.shiftKey || !button.classList.contains('saved');
        this.onGroup(slot, save ? 'save' : 'recall');
      });
      button.addEventListener('contextmenu', e => {
        e.preventDefault();
        this.onGroup(slot, 'clear');
      });
    });
    this.log = root.querySelector('.log .lines')!;
    this.prod = root.querySelector('.prod')!;
    this.techPanel = root.querySelector('.tech')!;
    this.help = root.querySelector('.help')!;
    this.matchups = root.querySelector('.matchups')!;
    mountDuelBoard(this.matchups.querySelector('.duelboard')!, this.player);
    this.end = root.querySelector('.end')!;
    // Dar ekranda seçim paneli üretim panelinin üstüne oturur: yüksekliği kapı satırıyla değişir
    new ResizeObserver(() => root.style.setProperty('--prod-h', `${this.prod.offsetHeight}px`)).observe(this.prod);
    this.sel.addEventListener('pointerdown', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('.reinforce')) return this.onReinforce();
      if (t.closest('.retreat')) return this.onRetreat();
      if (t.closest('.rallyclear')) return this.onRallyClear();
      const card = t.closest('.scard') as HTMLElement | null;
      if (card) this.onSelect(Number(card.dataset.id), e.shiftKey);
    });
    this.sel.addEventListener('dblclick', (e) => {
      const card = (e.target as HTMLElement).closest('.scard') as HTMLElement | null;
      if (card) this.onFocus(Number(card.dataset.id));
    });
    let touchCard = false;
    this.army.addEventListener('pointerdown', e => { touchCard = e.pointerType === 'touch'; });
    this.army.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('.abtn') as HTMLElement | null;
      if (btn) this.onSelect(Number(btn.dataset.id), e.shiftKey || touchCard);
    });
    this.army.addEventListener('dblclick', (e) => {
      const btn = (e.target as HTMLElement).closest('.abtn') as HTMLElement | null;
      if (btn) this.onFocus(Number(btn.dataset.id));
    });
    this.prod.querySelectorAll<HTMLButtonElement>('.card').forEach((b) => {
      const id = b.dataset.unit as UnitTypeId;
      b.addEventListener('click', (e) => {
        // Sayı rozetine tıklamak üretim değil iptal: kuyruktaki son birim çıkar
        if ((e.target as HTMLElement).closest('.qn')) this.onCancel(id);
        else if (b.classList.contains('off')) this.showNeed(b, id);
        else this.onProduce(id);
      });
      // Sağ tık: o türden son sıradaki birimi iptal et
      b.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (b.classList.contains('queued')) this.onCancel(id);
      });
    });
    this.prod.querySelectorAll('.trade').forEach((b) =>
      b.addEventListener('click', () => this.onTrade((b as HTMLButtonElement).dataset.good as TradeGood)),
    );
    this.gateBtns = [...this.prod.querySelectorAll<HTMLButtonElement>('.gbtn')].map((el) => ({ id: Number(el.dataset.wall), el }));
    for (const g of this.gateBtns) {
      g.el.addEventListener('click', () => this.onGate(g.id, !this.sim.siege.walls[g.id].feature.open));
    }
    this.techPanel.querySelectorAll('.tcard').forEach((b) =>
      b.addEventListener('click', () => {
        this.onResearch((b as HTMLButtonElement).dataset.tech!);
        // Araştırma başladıysa paneli kapat: ilerleme düğmede görünür (ağ oyununda emir bir tik sonra işler)
        setTimeout(() => {
          if (this.sim.tech.factions[this.player].current) this.techPanel.classList.add('hidden');
        }, 150);
      }),
    );
    this.techBtn = root.querySelector('.techbtn')!;
    this.techBtn.addEventListener('click', () => this.techPanel.classList.toggle('hidden'));
    root.querySelector('.tclose')!.addEventListener('click', () => this.techPanel.classList.add('hidden'));
    root.querySelector('.menubtn')!.addEventListener('click', () => this.onMenu());
    root.querySelector('.logbtn')!.addEventListener('click', () => this.setLogOpen(!this.logOpen));
    root.querySelector('.logx')!.addEventListener('click', () => this.setLogOpen(false));
    this.setLogOpen(this.logOpen);
    this.help.querySelector('.touch-close')!.addEventListener('click', () => this.help.classList.add('hidden'));
    root.querySelector('.helpkey')!.addEventListener('click', () => this.help.classList.toggle('hidden'));
    root.querySelector('.mbtn')!.addEventListener('click', () => this.matchups.classList.toggle('hidden'));
    root.querySelector('.mclose')!.addEventListener('click', () => this.matchups.classList.add('hidden'));
    // Üretim kartı bilgisi kısa gelir; Shift basılıyken ayrıntılar (değerler, güçlü / zayıf) açılır
    const full = (on: boolean) => this.root.classList.toggle('utipfull', on);
    window.addEventListener('keyup', (e) => {
      if (e.key === 'Shift') full(false);
    });
    window.addEventListener('blur', () => full(false));
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Shift') full(true);
      const i = HOTKEYS.indexOf(e.key.toUpperCase());
      if (i >= 0 && i < this.playerUnits.length && !e.ctrlKey && !e.metaKey) this.onProduce(this.playerUnits[i]);
      if (e.code === 'KeyT') this.onReinforce();
      if (e.code === 'KeyL' && !e.ctrlKey && !e.metaKey) this.setLogOpen(!this.logOpen);
      if (e.code === 'F1') {
        e.preventDefault();
        this.help.classList.toggle('hidden');
      }
      if (e.code === 'F2') {
        e.preventDefault();
        this.techPanel.classList.toggle('hidden');
      }
      if (e.code === 'F4') {
        e.preventDefault();
        this.matchups.classList.toggle('hidden');
      }
      if (e.code === 'F3') {
        e.preventDefault();
        this.showDev = !this.showDev;
        this.onDevToggle(this.showDev);
      }
    });
  }

  /** Kapının sahibi için kapı satırı: her kapı ayrı düğme (batıdan doğuya). */
  private gateRowHtml(): string {
    const walls = this.sim.siege.walls;
    const ids = this.sim.rampart.gateIds.filter((id) => walls[id].feature.owner === this.player);
    if (!ids.length) return '';
    const main = walls[this.sim.rampart.gateId]?.feature;
    const name = (id: number) => {
      const f = walls[id].feature;
      if (!f.postern) return 'Ana kapı';
      return main && f.maxX <= main.minX ? 'Batı poterne' : 'Doğu poterne';
    };
    const sorted = [...ids].sort((a, b) => walls[a].feature.minX - walls[b].feature.minX);
    return `<div class="gates" title="Kapıyı aç / kapat (K: hepsi birlikte). Ağzında asker varken kapanmaz.">
      <span class="mlabel">Kapılar</span>
      ${sorted.map((id) => `<button class="gbtn" data-wall="${id}"><span class="gnm">${name(id)}</span><span class="gst"></span></button>`).join('')}
    </div>`;
  }

  private playerTechs(): string[] {
    return Object.keys(TECHS).filter(id => TECHS[id].faction === this.player);
  }

  private isGate(wallId: number) {
    return !!this.sim.siege.walls[wallId]?.feature.gate;
  }

  private squadName(id: number) {
    return this.sim.squads[id]?.name ?? '?';
  }

  private costsHtml(id: UnitTypeId) {
    const u = this.sim.unitTypes[id];
    return RES.filter(k => u.cost[k] > 0)
      .map(k => `<span class="c" data-res="${k}" title="${RES_NAMES[k]}">${ICONS[k]}${u.cost[k]}</span>`).join('')
      + (popCost(u) !== u.size ? `<span class="c npop" title="Nüfusta kapladığı yer">${ICONS.nufus}${popCost(u)}</span>` : '');
  }

  refreshBalance() {
    const custom = !!Object.keys(this.sim.balance).length;
    this.matchups.querySelector('.bal-note')!.classList.toggle('hidden', !custom);
    for (const id of this.playerUnits) {
      this.prod.querySelector(`.card[data-unit="${id}"] .costs`)!.innerHTML = this.costsHtml(id);
      this.prod.querySelector(`.utip[data-unit="${id}"]`)!.innerHTML = unitInfoHtml(id, this.sim.unitTypes[id], custom);
    }
    this.toast('<span>Yeni üretimler için birim dengesi güncellendi.</span>', 'tech');
  }

  /** Ekranın üst ortasında birkaç saniyelik duyuru. */
  private toast(html: string, cls: string) {
    const el = document.createElement('div');
    el.className = `toast ${cls}`;
    el.innerHTML = html;
    this.toasts.prepend(el);
    while (this.toasts.children.length > 3) this.toasts.lastElementChild!.remove();
    setTimeout(() => el.classList.add('out'), 3200);
    setTimeout(() => el.remove(), 3800);
  }

  private announce(e: DomainEvent) {
    switch (e.kind) {
      case 'NoktaElegecti': {
        const p = this.sim.map.points[e.pointId];
        if (p.kind !== 'zafer' && p.baseOf === undefined) return;
        const mine = e.faction === this.player;
        this.toast(`${ICONS.sancak}<span><b>${p.name}</b> ${FACTION_NAMES[e.faction]} eline geçti</span>`, mine ? 'good' : 'bad');
        return;
      }
      case 'SurYikildi':
        if (isHouse(this.sim.siege.walls[e.wallId].feature)) {
          this.toast('Bina yıkıldı · geçit açıldı', 'warn');
          return;
        }
        this.toast(`${ICONS.kilic}<span><b>${this.isGate(e.wallId) ? (this.sim.siege.walls[e.wallId].feature.postern ? 'Poterne kırıldı' : 'Kapı kırıldı') : 'Sur yıkıldı'}</b> — ${this.isGate(e.wallId) ? 'şehir açık' : 'gedik açıldı'}</span>`, this.player === 0 ? 'good' : 'bad');
        return;
      case 'TakimYokOldu':
        if (this.sim.squads[e.squadId].faction !== this.player) return;
        this.toast(`<span><b>${this.squadName(e.squadId)}</b> yok oldu</span>`, 'bad');
        return;
    }
  }

  onEvent(e: DomainEvent) {
    if ('squadId' in e && e.squadId >= 0 && this.sim.squads[e.squadId] &&
        !this.sim.tactics.visible(this.sim.squads[e.squadId])) return;
    let text: string;
    switch (e.kind) {
      case 'TakimEmirAldi':
      case 'TakimHedefeUlasti':
      case 'TakimDurdu':
      case 'MermiDustu':
      case 'OkIsabeti':
      case 'KilicTemasi':
      case 'MenzilliAtes':
        return; // günlüğü kalabalıklaştırmasın
      case 'TakimSaldiriyor': text = `${this.squadName(e.squadId)} → ${this.squadName(e.targetId)} saldırısı`; break;
      case 'AskerOldu': text = `<span class="bad">${this.squadName(e.squadId)}: bir asker düştü</span>`; break;
      case 'TakimYokOldu': text = `<span class="bad">${this.squadName(e.squadId)} yok oldu</span>`; break;
      case 'TakimSarsildi': text = `<span class="warn">${this.squadName(e.squadId)} sarsıldı</span>`; break;
      case 'TakimBozgunaUgradi': text = `<span class="bad">${this.squadName(e.squadId)} BOZGUNA UĞRADI</span>`; break;
      case 'TakimToparlandi': text = `<span class="good">${this.squadName(e.squadId)} toparlandı</span>`; break;
      case 'TakimGeriCekiliyor': text = `<span class="warn">${this.squadName(e.squadId)} geri çekiliyor</span>`; break;
      case 'TakimUsseVardi':
        if (this.sim.squads[e.squadId].faction !== this.player) return;
        text = `<span class="good">${this.squadName(e.squadId)} üsse vardı — iyileşiyor</span>`;
        break;
      case 'TakimHucumEtti': text = `<b>${this.squadName(e.squadId)} → ${this.squadName(e.targetId)}: HÜCUM!</b>`; break;
      case 'TakviyeGeldi':
        if (this.sim.squads[e.squadId].faction !== this.player) return;
        text = `<span class="good">${this.squadName(e.squadId)}: takviye katıldı</span>`;
        break;
      case 'TakviyeReddedildi':
        if (this.sim.squads[e.squadId].faction !== this.player) return;
        text = `<span class="warn">${this.squadName(e.squadId)} tamamlanamaz: ${e.reason}</span>`;
        break;
      case 'NoktaElegecti': {
        const cls = e.faction === this.player ? 'good' : 'bad';
        text = `<span class="${cls}">${FACTION_NAMES[e.faction]}: ${this.sim.map.points[e.pointId].name} ele geçirildi</span>`;
        break;
      }
      case 'NoktaNotrlesti':
        text = `<span class="${e.previous === this.player ? 'bad' : 'good'}">${this.sim.map.points[e.pointId].name} nötrleşti</span>`;
        break;
      case 'UretimBasladi':
        if (e.faction !== this.player) return;
        text = `${UNIT_TYPES[e.unitType as UnitTypeId].name} üretimi başladı`;
        break;
      case 'UretimTamamlandi':
        if (e.faction !== this.player) return;
        text = `<span class="good">${this.squadName(e.squadId)} hazır</span>`;
        break;
      case 'UretimIptalEdildi':
        if (e.faction !== this.player) return;
        text = `${UNIT_TYPES[e.unitType as UnitTypeId].name} üretimi iptal edildi, kaynaklar geri verildi`;
        break;
      case 'UretimReddedildi':
        if (e.faction !== this.player) return;
        text = `<span class="warn">Üretilemez: ${e.reason}</span>`;
        break;
      case 'TopAtesi':
        return;
      case 'SurDovuluyor':
        text = `${this.squadName(e.squadId)} suru dövüyor`;
        break;
      case 'SurHasarAldi':
        text = `<span class="warn">${this.isGate(e.wallId) ? 'Kapı' : 'Sur parçası'} hasar aldı (%${e.hpPct} sağlam)</span>`;
        break;
      case 'SurYikildi':
        text = isHouse(this.sim.siege.walls[e.wallId].feature) ? "Bina yıkıldı" : this.isGate(e.wallId)
          ? `<b class="${this.player === 0 ? 'good' : 'bad'}">KAPI KIRILDI — şehir açık!</b>`
          : `<b class="${this.player === 0 ? 'good' : 'bad'}">SUR YIKILDI — gedik açıldı!</b>`;
        break;
      case 'KapiDurumu':
        text = `<span class="${e.open === (e.faction === this.player) ? 'good' : 'warn'}">${FACTION_NAMES[e.faction]} kapıyı ${e.open ? 'açtı' : 'kapattı'}</span>`;
        break;
      case 'KapiZorlaniyor':
        text = `${this.squadName(e.squadId)} kapıyı zorluyor`;
        break;
      case 'MerdivenDayandi':
        text = `<span class="${this.sim.squads[e.squadId].faction === this.player ? 'good' : 'bad'}">${this.squadName(e.squadId)} sura merdiven dayadı</span>`;
        break;
      case 'SuraCikti':
        text = this.squadName(e.squadId) + (isHouse(this.sim.siege.walls[e.wallId].feature) ? ' binaya girdi' : ' sura çıktı');
        break;
      case 'SurdanDustu':
        text = `<span class="bad">${this.squadName(e.squadId)}: ${e.count} asker yıkılan surdan düştü</span>`;
        break;
      case 'SurEmriReddedildi':
        if (e.squadId >= 0 && this.sim.squads[e.squadId].faction !== this.player) return;
        if (e.squadId < 0) return;
        text = `<span class="warn">${this.squadName(e.squadId)}: ${e.reason}</span>`;
        break;
      case 'Yagma':
        if (e.faction === this.player) {
          this.lootAccum.asker += e.asker;
          this.lootAccum.akce += e.akce;
          this.lootAccum.barut += e.barut;
          if (e.tick - this.lastLootToast >= 40) {
            const a = this.lootAccum;
            this.toast(`<span>⚔ Yağma: +${Math.floor(a.asker)} asker · +${a.akce.toFixed(1)} akçe · +${a.barut.toFixed(1)} barut</span>`, 'loot');
            this.lootAccum = { asker: 0, akce: 0, barut: 0 };
            this.lastLootToast = e.tick;
          }
        }
        return;
      case 'TeknolojBasladi':
        if (e.faction !== this.player) return;
        text = `<span class="good">${TECHS[e.techId]?.name ?? e.techId} araştırılıyor</span>`;
        break;
      case 'TeknolojiTamamlandi':
        if (e.faction === this.player) {
          this.toast(`<span>🔬 ${TECHS[e.techId]?.name ?? e.techId} tamamlandı!</span>`, 'tech');
        }
        text = `<span class="good"><b>${TECHS[e.techId]?.name ?? e.techId}</b> araştırması tamamlandı</span>`;
        break;
      case 'TeknolojReddedildi':
        if (e.faction !== this.player) return;
        text = `<span class="warn">Araştırılamaz: ${e.reason}</span>`;
        break;
      case 'TicaretYapildi':
        if (e.faction !== this.player) return;
        text = `<span class="good">Pazar: ${e.akce} akçe → ${e.got} ${e.good === 'barut' ? 'barut' : 'asker'}</span>`;
        break;
      case 'TicaretReddedildi':
        if (e.faction !== this.player) return;
        text = `<span class="warn">Pazar: ${e.reason}</span>`;
        break;
      case 'MerkezAtesi':
        return;
      case 'MerkezHasarAldi': {
        const cls = e.faction === this.player ? 'bad' : 'good';
        text = `<span class="${cls}">${FACTION_NAMES[e.faction]} merkezi hasar aldı (%${e.hpPct})</span>`;
        break;
      }
      case 'MerkezYikildi': {
        const cls = e.faction === this.player ? 'bad' : 'good';
        text = `<b class="${cls}">${FACTION_NAMES[e.faction]} MERKEZİ YIKILDI!</b>`;
        break;
      }
      case 'MacBitti':
        this.showEnd(e.winner, e.reason);
        text = `<b>${FACTION_NAMES[e.winner]} kazandı</b>`;
        break;
    }
    this.announce(e);
    this.lines.unshift({ html: text, time: clock(e.tick / 20), born: performance.now() });
    this.lines.length = Math.min(this.lines.length, 7);
    if (!this.logOpen) {
      this.unread++;
      this.updateBadge();
    }
    this.renderLog();
  }

  private needTimer = 0;

  /**
   * Kaynak yetmeyen karta tıklanınca kartın üstünde balon: hangi kaynaktan ne kadar eksik
   * ve şu anki gelirle yaklaşık kaç saniyede birikeceği.
   */
  private showNeed(card: HTMLElement, id: UnitTypeId) {
    const f = this.sim.economy.factions[this.player];
    const u = this.sim.unitTypes[id];
    const rows = RES.filter((k) => f.resources[k] < u.cost[k]).map((k) => {
      const miss = Math.ceil(u.cost[k] - f.resources[k]);
      const inc = f.income[k];
      const eta = inc > 0 ? Math.ceil(miss / inc) : Infinity;
      return { k, miss, eta };
    });
    const pop = this.sim.economy.population(this.sim.world, this.sim.squads, this.player);
    const popFull = pop + popCost(u) > this.sim.economy.popCap;
    const eta = Math.max(0, ...rows.map((r) => r.eta));
    const lines = rows
      .map((r) => `<div class="nrow">${ICONS[r.k]}<b>${r.miss}</b> ${RES_SHORT[r.k].toLowerCase()} eksik</div>`)
      .join('');
    const foot = popFull
      ? `<div class="nfoot warn">Nüfus sınırı dolu (${pop}/${this.sim.economy.popCap})</div>`
      : rows.length && Number.isFinite(eta)
        ? `<div class="nfoot">Şu anki gelirle ~${eta} sn</div>`
        : rows.length
          ? '<div class="nfoot warn">Bu kaynaktan gelir yok: noktaları tut ya da pazardan al</div>'
          : '';
    let pop$ = this.prod.querySelector<HTMLElement>('.needpop');
    if (!pop$) {
      pop$ = document.createElement('div');
      pop$.className = 'needpop';
      this.prod.appendChild(pop$);
    }
    pop$.innerHTML = `<div class="nhead">${u.name}</div>${lines}${foot}`;
    // Kartın üstüne ortala (panel ölçekli: ekran pikselini panel pikseline çevir)
    const pr = this.prod.getBoundingClientRect();
    const cr = card.getBoundingClientRect();
    const scale = pr.width / this.prod.offsetWidth || 1;
    pop$.style.left = `${(cr.left + cr.width / 2 - pr.left) / scale}px`;
    pop$.style.top = `${(cr.top - pr.top) / scale}px`;
    pop$.classList.remove('show');
    void pop$.offsetWidth;
    pop$.classList.add('show');
    card.classList.remove('shake');
    void card.offsetWidth;
    card.classList.add('shake');
    clearTimeout(this.needTimer);
    this.needTimer = window.setTimeout(() => {
      pop$!.classList.remove('show');
      card.classList.remove('shake');
    }, 2600);
  }

  private setLogOpen(open: boolean) {
    this.logOpen = open;
    localStorage.setItem('fetih.olaylar', open ? '1' : '0');
    this.log.parentElement!.classList.toggle('hidden', !open);
    this.root.querySelector('.logbtn')!.classList.toggle('on', open);
    if (open) this.unread = 0;
    this.updateBadge();
  }

  private updateBadge() {
    const b = this.root.querySelector('.lbadge')!;
    b.textContent = this.unread > 9 ? '9+' : String(this.unread);
    b.classList.toggle('hidden', this.unread === 0);
  }

  private renderLog() {
    const now = performance.now();
    this.log.innerHTML = this.lines
      .map((l) => {
        const age = (now - l.born) / 1000;
        const o = age < LOG_FADE_S ? 1 : Math.max(0.35, 1 - (age - LOG_FADE_S) / 10);
        return `<div style="opacity:${o.toFixed(2)}"><span class="t">${l.time}</span>${l.html}</div>`;
      })
      .join('');
  }

  waitForOpponent() {
    const b = this.end.querySelector<HTMLButtonElement>('[data-end="next"]');
    if (!b) return;
    b.disabled = true;
    b.textContent = 'Rakibin bekleniyor…';
  }

  retryNext(reason: string) {
    const b = this.end.querySelector<HTMLButtonElement>('[data-end="next"]');
    if (!b) return;
    b.disabled = false;
    b.textContent = reason + ' · Tekrar dene';
  }

  private showEnd(winner: number, reason: 'zafer' | 'imha' | 'merkez') {
    const won = winner === this.player;
    const title = this.spectating ? `${FACTION_NAMES[winner].toLocaleUpperCase('tr')} KAZANDI` : won ? 'ZAFER' : 'YENİLGİ';
    const v = this.sim.territory.victory;
    const st = this.sim.world.stats;
    const total = (f: number, k: 'kills' | 'losses') => [...st.units[f].values()].reduce((n, u) => n + u[k], 0);
    const squads = [0, 1].map((f) => this.sim.squads.filter((s) => s.faction === f).length);
    const got = st.gathered;
    const result = this.series && afterBattle(this.series, winner);
    const next = result?.next;
    const headline = next === 'valley' ? 'Son savaş için surların önüne dönüyorsun.'
      : next === 'city' ? 'Osmanlı surları geçti.' : 'Bizans kuşatmayı yardı.';
    const summary = result ? `<div class="series-score">Osmanlı <b>${result.points[0]} – ${result.points[1]}</b> Bizans</div>
      ${next ? campaignStrip(next, this.sim.map.front ?? 'valley') + `<p><b>${headline}</b> ${fronts[next].hint}</p>`
          : `<div class="champion">${FACTION_NAMES[winner]} seferi kazandı</div>`}` : '';
    this.end.classList.remove('hidden');
    this.end.innerHTML = `<div class="panel endbox ${FACTION_CLASS[winner]}">
      <div class="endemblem">${EMBLEMS[winner]}</div>
      <h2>${title}</h2>
      ${summary}
      <div class="endbtns">${next ? `<button data-end="next">${fronts[next].name} →</button>` : this.onNewMatch ? '<button data-end="again">Yeni maç</button>' : ''}<button data-end="menu">Ana menü</button></div>
      <details class="battle-report"><summary>Savaş raporu · ${this.sim.map.name}</summary>
      <p>${FACTION_NAMES[winner]} ${reason === 'zafer' ? 'zafer sayacını sıfırladı' : reason === 'merkez' ? 'düşman merkezini yıktı' : 'rakibini imha etti'}.</p>
      <table class="stats"><tr><th></th><th>Osmanlı</th><th>Bizans</th></tr>
        <tr><td>Zafer sayacı</td><td>${Math.ceil(v[0])}</td><td>${Math.ceil(v[1])}</td></tr>
        <tr><td>Kayıp asker</td><td>${total(0, 'losses')}</td><td>${total(1, 'losses')}</td></tr>
        <tr><td>Öldürülen düşman</td><td>${total(0, 'kills')}</td><td>${total(1, 'kills')}</td></tr>
        <tr><td>Sahaya çıkan takım</td><td>${squads[0]}</td><td>${squads[1]}</td></tr>
        <tr><td>Toplanan asker</td><td>${Math.round(got[0].asker)}</td><td>${Math.round(got[1].asker)}</td></tr>
        <tr><td>Toplanan akçe</td><td>${Math.round(got[0].akce)}</td><td>${Math.round(got[1].akce)}</td></tr>
        <tr><td>Toplanan barut</td><td>${Math.round(got[0].barut)}</td><td>${Math.round(got[1].barut)}</td></tr>
        <tr><td>Süre</td><td colspan="2">${clock(this.sim.tick / 20)}</td></tr></table>
      <div class="unitstats">${this.unitStatsHtml(0)}${this.unitStatsHtml(1)}</div>
      </details></div>`;
    if (result && next) this.end.querySelector('[data-end="next"]')!.addEventListener('click', () => this.onNext(result.results));
    this.end.querySelector('[data-end="again"]')?.addEventListener('click', () => this.onNewMatch?.());
    this.end.querySelector('[data-end="menu"]')!.addEventListener('click', () => this.onMainMenu());
  }

  /** Maç sonu: tarafın her birim türü (ve kule, ordugâh, sur) için takım, kayıp, öldürme ve hasar dökümü. */
  private unitStatsHtml(faction: number): string {
    const st = this.sim.world.stats.units[faction];
    const EXTRA: Record<string, string> = { kule: 'Kule muhafızları', ordugah: 'Ordugâh muhafızları', sur: 'Surdan düşen düşman' };
    const ids = (Object.keys(UNIT_TYPES) as UnitTypeId[]).filter((id) => UNIT_TYPES[id].faction === faction);
    const keys = [...ids.filter((id) => st.has(id) || this.sim.squads.some((s) => s.type.id === id)), ...Object.keys(EXTRA).filter((k) => st.has(k))];
    const best = keys.reduce((b, k) => ((st.get(k)?.kills ?? 0) > (st.get(b)?.kills ?? 0) ? k : b), keys[0]);
    const rows = keys
      .map((k) => {
        const u = st.get(k) ?? { kills: 0, losses: 0, damageDealt: 0, damageTaken: 0 };
        const unit = k in UNIT_TYPES ? UNIT_TYPES[k as UnitTypeId] : null;
        const name = unit ? `${unitIcon(k as UnitTypeId)} ${unit.name}` : EXTRA[k];
        const n = unit ? this.sim.squads.filter((s) => s.faction === faction && s.type.id === k).length : '–';
        const alive = unit ? this.sim.squads.filter((s) => s.faction === faction && s.type.id === k && !s.destroyed).reduce((a, s) => a + s.members.filter((m) => this.sim.world.alive[m]).length, 0) : '–';
        const ratio = u.losses > 0 ? (u.kills / u.losses).toFixed(1) : u.kills > 0 ? '∞' : '–';
        return `<tr class="${k === best && u.kills > 0 ? 'top' : ''}"><td>${name}</td><td>${n}</td><td>${alive}</td><td>${unit ? u.losses : '–'}</td><td>${u.kills}</td><td>${ratio}</td><td>${Math.round(u.damageDealt)}</td><td>${unit ? Math.round(u.damageTaken) : '–'}</td></tr>`;
      })
      .join('');
    return `<div class="ustat ${FACTION_CLASS[faction]}"><h3>${FACTION_NAMES[faction]} birlikleri</h3>
      <table class="stats"><tr><th>Birim</th><th title="Sahaya çıkan takım">Takım</th><th title="Maç sonunda hayatta kalan asker">Sağ</th><th title="Kaybedilen asker">Kayıp</th><th title="Öldürülen düşman asker">Öldürdü</th><th title="Öldürme / kayıp">Oran</th><th title="Düşmana verilen hasar (can)">Verdiği hasar</th><th title="Düşmandan alınan hasar (can)">Aldığı hasar</th></tr>${rows}</table></div>`;
  }

  update(fps: number, simMs: number) {
    const f = this.sim.economy.factions[this.player];
    const r = f.resources;
    const inc = f.income;
    const pop = this.sim.economy.population(this.sim.world, this.sim.squads, this.player);
    const res = RES.map(
      (k) => {
        // Depo: doluluk çubuğu; dolunca gelir boşa akar
        const cap = this.sim.economy.resourceCap[k];
        const fill = Math.min(1, r[k] / cap);
        const st = r[k] >= cap ? 'capfull' : fill >= 0.85 ? 'capnear' : '';
        const tip = `${RES_NAMES[k]}: ${Math.floor(r[k])} / ${Number.isFinite(cap) ? cap : "Sınırsız"} depo${st === 'capfull' ? ' (dolu: gelir boşa gidiyor, harca!)' : ''}`;
        return `<span class="res ${k} ${st}" title="${tip}" style="--fill:${(fill * 100).toFixed(0)}%">${ICONS[k]}<span class="rlabel">${RES_SHORT[k]}</span><b>${Math.floor(r[k])}</b><small>${st === 'capfull' ? 'dolu' : `+${+inc[k].toFixed(1)}`}</small></span>`;
      },
    ).join('');
    this.top.innerHTML = `<div class="row">${res}
      <span class="res pop ${pop >= this.sim.economy.popCap ? 'full' : pop >= this.sim.economy.popCap - 6 ? 'near' : ''}" title="Nüfus: ${pop} / ${this.sim.economy.popCap} (toplar daha çok yer tutar)">${ICONS.nufus}<b>${pop}</b><small>/${this.sim.economy.popCap}</small></span>
      <span class="res time" title="Maç süresi">${ICONS.saat}<b>${clock(this.sim.tick / 20)}</b></span></div>${
        this.supportNote()
      }${this.showDev ? `<div class="dev">${fps.toFixed(0)} FPS · sim ${simMs.toFixed(2)} ms</div>` : ''}`;

    this.renderVictory();
    this.layoutTop();
    if (this.lines.length) this.renderLog();

    // Üretim sırası kartların üstünde: sıradaki sayı rozeti, üretilen birimin kartında ilerleme çubuğu
    const head = f.queue[0];
    this.prod.querySelectorAll<HTMLButtonElement>('.card').forEach((b) => {
      const id = b.dataset.unit as UnitTypeId;
      const n = f.queue.filter((q) => q.unitType === id).length;
      const qn = b.querySelector('.qn')!;
      const nTxt = n > 0 ? String(n) : '';
      if (qn.textContent !== nTxt) qn.textContent = nTxt;
      const building = head?.unitType === id;
      const pct = building ? (1 - head.remaining / head.type.buildTicks) * 100 : 0;
      (b.querySelector('.qbar i') as HTMLElement).style.width = `${pct}%`;
      b.classList.toggle('queued', n > 0);
      b.classList.toggle('building', building);
    });
    this.prod.querySelectorAll('.card').forEach((b) => {
      const u = this.sim.unitTypes[(b as HTMLButtonElement).dataset.unit as UnitTypeId];
      let ok = true;
      b.querySelectorAll('.c').forEach((c) => {
        const k = (c as HTMLElement).dataset.res as (typeof RES)[number];
        const lack = r[k] < u.cost[k];
        c.classList.toggle('lack', lack);
        if (lack) ok = false;
      });
      // disabled değil: devre dışı düğme hiç tıklama almaz, kuyruk rozetiyle iptal de çalışmazdı
      b.classList.toggle('off', !ok);
      b.setAttribute('aria-disabled', String(!ok));
    });
    this.prod.querySelectorAll('.trade').forEach((b) => {
      const good = (b as HTMLButtonElement).dataset.good as TradeGood;
      const got = String(this.sim.economy.tradeYield(this.player, good));
      const el = b.querySelector('.get b')!;
      if (el.textContent !== got) el.textContent = got;
      (b as HTMLButtonElement).disabled = r.akce < TRADE_LOT;
      b.classList.toggle('pricey', f.tradePrice[good] > 1.3);
    });

    for (const g of this.gateBtns) {
      const f = this.sim.siege.walls[g.id].feature;
      const st = f.destroyed ? 'kırık' : f.open ? 'açık' : 'kapalı';
      const el = g.el.querySelector('.gst')!;
      if (el.textContent !== st) el.textContent = st;
      g.el.disabled = !!f.destroyed;
      g.el.classList.toggle('open', !f.destroyed && !!f.open);
      g.el.title = f.destroyed ? 'Kapı kırık' : f.open ? 'Kapat' : 'Aç';
    }

    const tech = this.sim.tech.factions[this.player];
    this.techPanel.querySelectorAll('.tcard').forEach((b) => {
      const id = (b as HTMLButtonElement).dataset.tech!;
      const done = tech.researched.has(id);
      const active = tech.current === id;
      (b as HTMLButtonElement).disabled = done || tech.current !== null;
      b.classList.toggle('done', done);
      b.classList.toggle('active', active);
    });
    // Düğme: araştırma sürüyorsa kalan süre, alınabilir teknoloji varsa işaret
    const affordable = this.playerTechs().some((id) => {
      const t = TECHS[id];
      const r = this.sim.economy.factions[this.player].resources;
      return !tech.researched.has(id) && (['akce', 'barut'] as const).every((k) => r[k] >= t.cost[k]);
    });
    const state = this.techBtn.querySelector('.tstate')!;
    const label = tech.current ? ` · ${Math.ceil(tech.remaining / 20)} sn` : '';
    if (state.textContent !== label) state.textContent = label;
    this.techBtn.classList.toggle('ready', !tech.current && affordable);
    this.techBtn.classList.toggle('busy', !!tech.current);
    this.techBtn.classList.toggle('open', !this.techPanel.classList.contains('hidden'));
    const progEl = this.techPanel.querySelector('.tprog')!;
    if (tech.current) {
      const def = TECHS[tech.current];
      const pct = def ? ((def.researchTicks - tech.remaining) / def.researchTicks) * 100 : 0;
      const left = Math.ceil(tech.remaining / 20);
      progEl.innerHTML = `<div class="tprogbar"><div style="width:${pct}%"></div></div><span>${def?.name ?? ''} · ${left} sn</span>`;
    } else {
      progEl.innerHTML = '';
    }
  }

  /**
   * Üst sıra (geniş ekran): kaynaklar | zafer sayacı | olaylar | menü.
   * Sayaç kaynaklar ile olaylar arasındaki boşluğu doldurur; arayüz büyütülüp yer yetmezse
   * olaylar paneli çubuğun altına iner ve sayaç menüye kadar uzanır. Hiçbir panel üst üste binmez.
   */
  private layoutTop() {
    const v = this.victory;
    if (window.innerWidth <= 900) {
      v.style.left = v.style.width = '';
      return;
    }
    const ui = parseFloat(getComputedStyle(this.root).getPropertyValue('--ui')) || 1;
    const gap = 14;
    const left = this.top.getBoundingClientRect().right + gap;
    // Sağda menü ve olaylar düğmeleri; olaylar paneli açılınca çubuğun altına iner, sayaca değmez
    const menu = (10 + 46 + 46) * ui + gap;
    const right = window.innerWidth - menu;
    const w = `${Math.max(0, right - left) / ui}px`;
    const l = `${left}px`;
    if (v.style.left !== l) v.style.left = l;
    if (v.style.width !== w) v.style.width = w;
  }

  private supportNote(): string {
    const f = this.sim.economy.factions[this.player];
    const bonus = Math.round(this.sim.economy.buildBonus(f) * 100);
    if (!bonus) return '';
    const reasons = [];
    if (f.mobilization) reasons.push(`Rakip ${f.mobilization} nokta önde, ek gelir alıyorsun.`);
    if (f.scoreSupport) reasons.push('Puan farkı üretimi hızlandırıyor.');
    if (f.lastStand) reasons.push('Son Direniş maçta bir kez devreye girer.');
    const label = f.lastStand ? `Son Direniş · ${f.lastStand} sn · gelir +%20` : 'Seferberlik';
    return `<div class="mobilize" title="${reasons.join(' ')}">⚑ ${label} · üretim +%${bonus}</div>`;
  }

  /** Zafer sayacı: iki taraf karşılıklı çubuklar, ortada zafer noktaları. */
  private renderVictory() {
    const terr = this.sim.territory;
    const v = terr.victory;
    const held = [0, 1].map((s) => terr.victoryPointsHeld(s));
    const pips = terr.points
      .filter((p) => p.kind === 'zafer')
      .map((p) => {
        const st = terr.state[p.id];
        const own = st.owner < 0 ? 'neutral' : FACTION_CLASS[st.owner];
        return `<span class="pip ${own} ${st.contested === 2 ? 'contested' : ''}" title="${p.name}"></span>`;
      })
      .join('');
    const opening = OPENING_SECONDS - Math.floor(this.sim.tick / 20);
    const difference = Math.abs(held[0] - held[1]);
    let draining = 'Sancaklar eşit · puan kaybı durdu';
    if (opening > 0) {
      draining = `Puanlama ${opening} sn sonra başlıyor`;
    } else if (difference) {
      const trailing = held[0] > held[1] ? 1 : 0;
      const seconds = Math.ceil(v[trailing] / (difference * DRAIN_PER_POINT));
      draining = `${FACTION_NAMES[trailing]} · bu hızla ${clock(seconds)} kaldı`;
    }
    const side = (s: number) => `<div class="vside ${FACTION_CLASS[s]}">
        <span class="em">${EMBLEMS[s]}</span><b>${Math.ceil(v[s])}</b>
        <div class="vbar"><div style="width:${(v[s] / VICTORY_START) * 100}%"></div></div></div>`;
    const hq = this.sim.hq;
    const hqBar = (s: number) => {
      const pct = Math.max(0, hq.hp[s] / HQ_MAX_HP) * 100;
      const cls = pct <= 25 ? 'danger' : pct <= 50 ? 'warn' : '';
      return `<div class="hqbar ${FACTION_CLASS[s]} ${cls}" title="Merkez: ${Math.ceil(hq.hp[s])}/${HQ_MAX_HP}"><span class="hqlbl">Merkez</span><div class="hqfill" style="width:${pct}%"></div></div>`;
    };
    const series = this.series ? `<b class="series-live">${this.sim.map.name} · ${score(this.series).join(' – ')}</b>` : '';
    this.victory.innerHTML = `<div class="vmain">${side(0)}<div class="pips">${pips}</div>${side(1)}</div><div class="hqrow">${hqBar(0)}${hqBar(1)}</div><div class="vnote">${series}<span>${draining}</span></div>`;
  }

  private squadAction(id: number): string {
    const s = this.sim.squads[id];
    const w = this.sim.world;
    const fighting = s.members.some((e) => w.alive[e] && w.meleeTarget[e] >= 0);
    if (s.retreating) return 'geri çekiliyor';
    if (s.reinforcing) return 'tamamlanıyor';
    if (s.post >= 0 && isHouse(this.sim.siege.walls[s.post].feature)) return s.postPhase === 'held' ? 'binada' : 'binaya giriyor';
    if (s.post >= 0) return s.postPhase === 'held' ? 'surda' : s.postMode === 'ladder' ? (s.postPhase === 'climb' ? 'tırmanıyor' : 'merdiven') : 'sura çıkıyor';
    if (isSiegeUnit(s.type) && !fighting) {
      if (s.moving) return 'ilerliyor';
      if (s.members.filter(e => w.alive[e]).length < s.type.siege.crew) return 'eksik ekip';
      const wait = this.sim.siege.readyInTicks(id);
      if (wait > 0) {
        const state = this.sim.siege.isSettingUp(id) ? 'kuruluyor' : this.sim.siege.lastFire.has(id) ? 'doluyor' : 'hazırlanıyor';
        return `${state} · ${Math.ceil(wait / TICK_RATE)} sn`;
      }
      const blocked = this.sim.siege.blockedShot.get(id);
      if (blocked === 'near') return 'hedef çok yakın';
      if (blocked === 'far') return 'menzil dışı';
      if (blocked === 'blocked') return 'görüş kapalı';
      return 'hazır';
    }
    if (s.siegeWall >= 0) return this.isGate(s.siegeWall) && !isSiegeUnit(s.type) ? 'kapıyı zorluyor' : 'sur dövüyor';
    if (fighting) return 'göğüs göğüse';
    if (s.attackTarget >= 0) return 'saldırıyor';
    if (s.moving) return 'yürüyor';
    if (s.currentTarget >= 0) return 'ateş ediyor';
    return 'bekliyor';
  }

  updateSelection(selected: ReadonlySet<number>, hq = false) {
    if (selected.size === 0 && hq && this.sim.hq.hp[this.player] > 0) {
      this.showHqCard();
      return;
    }
    if (selected.size === 0) {
      // Alan boş kalır: son kartlar yerinde durur, panel yumuşakça kaybolur (içerik silinirse solma görünmez)
      this.sel.classList.add('none');
      this.root.classList.add('nosel');
      this.selKey = '';
      return;
    }
    if (this.sel.classList.contains('none')) this.sel.classList.remove('none');
    if (this.root.classList.contains('nosel')) this.root.classList.remove('nosel');
    const w = this.sim.world;
    const ids = [...selected];
    const cards = ids
      .map((id) => {
        const s = this.sim.squads[id];
        const alive = s.members.filter((e) => w.alive[e]).length;
        const pipsHtml = Array.from({ length: s.type.size }, (_, i) => `<i class="${i < alive ? 'on' : ''}"></i>`).join('');
        const morale = s.morale;
        const mcls = morale >= 40 ? 'ok' : morale >= 10 ? 'low' : 'broken';
        const state = s.moraleState === 'normal' ? '' : `<span class="tag ${s.moraleState}">${s.moraleState === 'sarsilmis' ? 'Sarsılmış' : 'Bozgun'}</span>`;
        return `<div class="scard ${FACTION_CLASS[s.faction]}" data-id="${id}" title="${s.name} · ${rankTitle(s)} · moral ${morale.toFixed(0)} · takviye ${this.sim.reinforceCost(s)} asker/kişi">
          ${unitIcon(s.type.id as UnitTypeId)}
          <div class="info"><div class="nm"><span class="rank">${'★'.repeat(veteranRank(s))}</span> ${s.name}</div>
          <div class="pips">${pipsHtml}</div>
          <div class="mbar ${mcls}"><div style="width:${morale.toFixed(0)}%"></div></div>
          <div class="act">${state}${this.squadAction(id)}</div></div></div>`;
      })
      .join('');
    const missing = ids.some((id) => {
      const s = this.sim.squads[id];
      return s.members.filter((e) => w.alive[e]).length < s.type.size;
    });
    const canRetreat = ids.some((id) => this.sim.canCommand(this.sim.squads[id]));
    const btns = (missing ? `<button class="reinforce">Kayıp tamamla <kbd>T</kbd></button>` : '') + (canRetreat ? `<button class="retreat" title="Üsse koş: yolda yarı hasar, moral düşmez; üste can yenilenir">Geri çekil <kbd>R</kbd></button>` : '');
    const btn = btns ? `<div class="sbtns">${btns}</div>` : '';
    const html = `<div class="scards ${ids.length > 6 ? 'compact' : ''}">${cards}</div>${btn}`;
    if (this.selHtml !== html) {
      this.selHtml = html;
      this.sel.innerHTML = html;
    }
    const key = ids.join(',');
    if (key !== this.selKey) {
      this.selKey = key;
      this.sel.classList.remove('fresh');
      void this.sel.offsetWidth;
      this.sel.classList.add('fresh');
      clearTimeout(this.freshTimer);
      this.freshTimer = window.setTimeout(() => this.sel.classList.remove('fresh'), 500);
    }
  }

  /** Merkez seçiliyken orta bölmede ana bina kartı: dayanıklılık ve toplanma noktası. */
  private showHqCard() {
    if (this.sel.classList.contains('none')) this.sel.classList.remove('none');
    if (this.root.classList.contains('nosel')) this.root.classList.remove('nosel');
    const base = this.sim.base(this.player);
    const hp = this.sim.hq.hp[this.player];
    const pct = Math.max(0, (hp / HQ_MAX_HP) * 100);
    const rally = this.sim.rally[this.player];
    const act = rally
      ? 'Yeni birlikler sancağa yürür'
      : 'Toplanma noktası yok';
    const html = `<div class="scards"><div class="scard hqcard ${FACTION_CLASS[this.player]}">
        <span class="hqem">${EMBLEMS[this.player]}</span>
        <div class="info"><div class="nm">${base.name}</div>
        <div class="mbar ok"><div style="width:${pct.toFixed(0)}%"></div></div>
        <div class="act">${Math.ceil(hp)} / ${HQ_MAX_HP} · ${act}</div></div></div></div>
      <div class="hqhint">Haritada <b>sağ tıkla</b>: üretilen birlikler oraya gitsin</div>
      ${rally ? '<div class="sbtns"><button class="rallyclear">Noktayı kaldır</button></div>' : ''}`;
    if (this.selHtml !== html) {
      this.selHtml = html;
      this.sel.innerHTML = html;
    }
    if (this.selKey !== 'hq') {
      this.selKey = 'hq';
      this.sel.classList.remove('fresh');
      void this.sel.offsetWidth;
      this.sel.classList.add('fresh');
      clearTimeout(this.freshTimer);
      this.freshTimer = window.setTimeout(() => this.sel.classList.remove('fresh'), 500);
    }
  }

  updateGroups(selected: ReadonlySet<number>, groups: ReadonlyMap<number, ReadonlySet<number>>) {
    this.groupBar.classList.toggle('hidden', !selected.size && !groups.size);
    this.groupBar.querySelectorAll('button').forEach(button => {
      const slot = Number(button.dataset.slot);
      const members = groups.get(slot);
      const active = !!members && members.size === selected.size && [...members].every(id => selected.has(id));
      button.disabled = !members && !selected.size;
      button.classList.toggle('saved', !!members);
      button.setAttribute('aria-pressed', String(active));
      button.querySelector('small')!.textContent = members ? `×${members.size}` : '+';
      button.title = members
        ? `Grup ${slot} · ${members.size} takım · ${[...members].map(id => this.sim.squads[id].name).join(', ')}
Tıkla ve seç · Çift tıkla ve odaklan · Shift + tıkla ve güncelle · Sağ tıkla ve grubu sil`
        : `Grup ${slot} · ${selected.size ? 'Seçimi kaydet' : 'Önce takım seç'} (Shift + ${slot})`;
      button.setAttribute('aria-label', button.title);
    });
  }

  updateArmy(selected: ReadonlySet<number>) {
    const w = this.sim.world;
    const squads = this.sim.squads.filter((s) => s.faction === this.player && !s.destroyed);
    if (squads.length === 0) {
      this.armyHtml = '';
      this.army.innerHTML = '';
      return;
    }
    const html = squads.map((s) => {
      const alive = s.members.filter((e) => w.alive[e]).length;
      const hpPct = (alive / s.type.size) * 100;
      const sel = selected.has(s.id) ? 'sel' : '';
      const mcls = s.moraleState !== 'normal' ? s.moraleState : '';
      return `<div class="abtn ${sel} ${mcls}" data-id="${s.id}" title="${s.name} · ${alive}/${s.type.size} · ${rankTitle(s)}">
        <span class="rank">${'★'.repeat(veteranRank(s))}</span>
        ${unitIcon(s.type.id as UnitTypeId)}<div class="ahp"><div style="width:${hpPct}%"></div></div></div>`;
    }).join('');
    if (this.armyHtml !== html) {
      this.armyHtml = html;
      this.army.innerHTML = html;
    }
  }
}
