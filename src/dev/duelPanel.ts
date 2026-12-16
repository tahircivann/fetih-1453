import { UNIT_TYPES, type UnitTypeId } from '../sim/content/units';
import type { GameMap } from '../sim/map';
import { LocalCommandQueue, Simulation } from '../sim/simulation';
import type { Squad } from '../sim/squad';
import { unitIcon } from '../ui/icons';
import { BIZ_UNITS, DIST_LABEL, DUEL_GAMES, mountDuelBoard, OSM_UNITS, type DuelDist, type DuelTable } from '../ui/matchups';

/**
 * Geliştirici düello paneli (?duello): iki birimi açık arazide teke tek dövüştürüp tarayıcıda izletir.
 * Sur önünde (z=84: derenin kuzeyi, surun 16 m önü) dövüşürler; kule muhafızları susturulur ki sonuç yalnız iki birimi ölçsün.
 * Çift tohumda taraflar yer değiştirir. (Tablodaki değerler tests/balance.test.ts duel() ile nehrin güneyinde ölçüldü.)
 */
export interface DuelConfig {
  a: UnitTypeId;
  b: UnitTypeId;
  dist: number;
  seed: number;
}

export interface Duel {
  cfg: DuelConfig;
  a: Squad;
  b: Squad;
}

const DUEL_Z = 84;
const DUEL_MID = 64;
const MAX_TICKS = 20 * 180;

export function parseDuel(params: URLSearchParams): DuelConfig | null {
  if (!params.has('duello')) return null;
  const [a, b] = (params.get('duello') || '').split(':');
  const valid = (id: string | undefined, list: readonly string[], def: UnitTypeId) => (id && list.includes(id) ? (id as UnitTypeId) : def);
  return {
    a: valid(a, OSM_UNITS, 'okcu'),
    b: valid(b, BIZ_UNITS, 'toksotes'),
    dist: Math.max(10, Math.min(100, Number(params.get('mesafe')) || 40)),
    seed: Math.max(1, Math.floor(Number(params.get('tohum')) || 1)),
  };
}

export function duelUrl(cfg: DuelConfig): string {
  return `${location.pathname}?duello=${cfg.a}:${cfg.b}&mesafe=${cfg.dist}&tohum=${cfg.seed}`;
}

/** İki takımı yerleştirip birbirine saldırt. Çift tohumda taraflar yer değiştirir (arazi bir tarafı kayırmasın). */
export function setupDuel(sim: Simulation, queue: LocalCommandQueue, cfg: DuelConfig): Duel {
  const swap = cfg.seed % 2 === 0;
  const west = DUEL_MID - cfg.dist / 2;
  const east = DUEL_MID + cfg.dist / 2;
  const make = (t: UnitTypeId, x: number, f: number) => {
    const s = sim.addSquad(t, UNIT_TYPES[t].name, x, DUEL_Z, f, 0);
    // Gerçek maçtaki gibi ordugâhı üssüdür (doğduğu yer değil): bozguna uğrayan oraya kaçar
    const home = sim.base(s.faction);
    s.homeX = home.x;
    s.homeZ = home.z;
    return s;
  };
  let a: Squad;
  let b: Squad;
  if (swap) {
    b = make(cfg.b, west, 1);
    a = make(cfg.a, east, -1);
  } else {
    a = make(cfg.a, west, 1);
    b = make(cfg.b, east, -1);
  }
  // Sur kuleleri düelloya karışmasın (ordugâh muhafızları zaten uzakta)
  sim.defense.garrisons.splice(0, sim.defense.garrisons.length, ...sim.defense.garrisons.filter((g) => g.wallId < 0));
  queue.push({ kind: 'attack', squadIds: [a.id], targetId: b.id }, 1);
  queue.push({ kind: 'attack', squadIds: [b.id], targetId: a.id }, 1);
  return { cfg, a, b };
}

const out = (s: Squad) => s.destroyed || s.moraleState === 'bozgun';

/** -1 sürüyor, 0 Osmanlı, 1 Bizans, 2 berabere (süre doldu ya da ikisi birden düştü). */
export function duelResult(sim: Simulation, d: Duel): number {
  const oa = out(d.a);
  const ob = out(d.b);
  if (oa && ob) return 2;
  if (ob) return 0;
  if (oa) return 1;
  return sim.tick >= MAX_TICKS ? 2 : -1;
}

function hpFrac(sim: Simulation, s: Squad): number {
  const w = sim.world;
  return s.members.reduce((t, e) => t + (w.alive[e] ? Math.max(0, w.hp[e]) : 0), 0) / (s.type.hp * s.type.size);
}

/** Görüntüsüz, aynı kurulumla tohum 1..n düello: Osmanlı galibiyeti (berabere yarım). */
export function runHeadless(map: GameMap, a: UnitTypeId, b: UnitTypeId, dist: number, n = DUEL_GAMES) {
  let wins = 0;
  let draws = 0;
  /** Galibin maç sonunda kalan canı (ortalama): antinin ne kadar 'sert' olduğunu gösterir. */
  let winnerHp = 0;
  let decided = 0;
  let secs = 0;
  const rows: string[] = [];
  for (let seed = 1; seed <= n; seed++) {
    const q = new LocalCommandQueue();
    const sim = new Simulation(map, q, { publish: () => {} }, 256, seed);
    const d = setupDuel(sim, q, { a, b, dist, seed });
    let r = -1;
    while ((r = duelResult(sim, d)) < 0) sim.step();
    if (r === 2) draws++;
    wins += r === 0 ? 1 : r === 2 ? 0.5 : 0;
    secs += sim.tick / 20;
    if (r === 0 || r === 1) {
      winnerHp += hpFrac(sim, r === 0 ? d.a : d.b);
      decided++;
    }
    rows.push(`${seed}: ${r === 0 ? 'Osmanlı' : r === 1 ? 'Bizans' : 'berabere'} · can %${Math.round(hpFrac(sim, d.a) * 100)}/%${Math.round(hpFrac(sim, d.b) * 100)} · ${(sim.tick / 20).toFixed(0)} sn`);
  }
  return { wins, draws, rows, winnerHp: decided ? winnerHp / decided : 0, sec: secs / n };
}

const MORALE_TR: Record<string, string> = { normal: 'sağlam', sarsilmis: 'sarsılmış', bozgun: 'bozgun' };

export function mountDuelPanel(map: GameMap, sim: Simulation, d: Duel, setSpeed: (n: number) => void) {
  const el = document.createElement('div');
  el.className = 'panel duelpanel';
  const opt = (list: readonly UnitTypeId[], cur: UnitTypeId) =>
    list.map((id) => `<option value="${id}" ${id === cur ? 'selected' : ''}>${UNIT_TYPES[id].name}</option>`).join('');
  el.innerHTML = `
    <h3>Düello <span class="muted">geliştirici</span><button data-act="fold" title="Paneli küçült / aç">–</button></h3>
    <div class="drow"><label>Osmanlı <select data-k="a">${opt(OSM_UNITS, d.cfg.a)}</select></label></div>
    <div class="drow"><label>Bizans <select data-k="b">${opt(BIZ_UNITS, d.cfg.b)}</select></label></div>
    <div class="drow"><label>Mesafe <input data-k="dist" type="number" min="10" max="100" step="1" value="${d.cfg.dist}"> m</label>
      <label>Tohum <input data-k="seed" type="number" min="1" step="1" value="${d.cfg.seed}"></label></div>
    <div class="drow"><button data-act="go" class="primary">Başlat</button><button data-act="next">Sonraki tohum</button><button data-act="calc">${DUEL_GAMES} düello hesapla</button></div>
    <div class="drow"><button data-act="board" class="primary">Düello tablosu</button></div>
    <div class="drow">Hız ${[0, 0.5, 1, 2, 4, 8].map((n) => `<button data-speed="${n}" class="${n === 1 ? 'on' : ''}">${n === 0 ? 'Dur' : `${n}×`}</button>`).join('')}</div>
    <div class="dlive"></div>
    <div class="dcalc muted"></div>
    <p class="muted">Çift tohumda taraflar yer değiştirir. <a href="${location.pathname}">Oyuna dön</a></p>`;
  document.body.appendChild(el);
  const val = (k: string) => (el.querySelector(`[data-k="${k}"]`) as HTMLInputElement).value;
  const read = (): DuelConfig => ({ a: val('a') as UnitTypeId, b: val('b') as UnitTypeId, dist: Number(val('dist')) || 40, seed: Number(val('seed')) || 1 });
  const calc = el.querySelector('.dcalc') as HTMLDivElement;
  el.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const btn = t.closest('button');
    if (btn?.dataset.speed) {
      setSpeed(Number(btn.dataset.speed));
      el.querySelectorAll('[data-speed]').forEach((x) => x.classList.toggle('on', x === btn));
      return;
    }
    const act = btn?.dataset.act;
    if (act === 'fold') {
      el.classList.toggle('folded');
      btn!.textContent = el.classList.contains('folded') ? '+' : '–';
      return;
    }
    if (act === 'go') location.href = duelUrl(read());
    else if (act === 'next') location.href = duelUrl({ ...read(), seed: read().seed + 1 });
    else if (act === 'calc') {
      const c = read();
      calc.textContent = 'Hesaplanıyor…';
      setTimeout(() => {
        const r = runHeadless(map, c.a, c.b, c.dist);
        calc.innerHTML = `<b>${UNIT_TYPES[c.a].name} × ${UNIT_TYPES[c.b].name} @${c.dist} m: Osmanlı ${r.wins - r.draws / 2} · Bizans ${DUEL_GAMES - r.wins - r.draws / 2} · Berabere ${r.draws}</b><br>${r.rows.join('<br>')}`;
      }, 20);
    } else if (act === 'board') wrap.classList.toggle('hidden');
  });

  // Büyük düello panosu (oyundaki F4 ile aynı): hücreye tıkla → o düello izlenir; "Tüm tabloyu ölç" testleri burada canlı oynatır
  const wrap = document.createElement('div');
  wrap.className = 'panel duelboardwrap';
  wrap.innerHTML = `<h3>Düello tablosu <span class="muted">sur önü, ${DUEL_GAMES} düello</span><span class="muted dprog"></span><button data-act="all" title="Bütün eşleşmeleri seçili mesafede yeniden oynat">Tüm tabloyu ölç</button><button data-act="close" title="Kapat">×</button></h3><div class="duelboard"></div>`;
  if (new URLSearchParams(location.search).get('duello')) wrap.classList.add('hidden');
  document.body.appendChild(wrap);
  const board = mountDuelBoard(wrap.querySelector('.duelboard') as HTMLElement, 0, {
    dist: d.cfg.dist >= 38 ? '50' : '25',
    focus: d.cfg.a,
    onCell: (a, b, dist) => {
      location.href = duelUrl({ a, b, dist: Number(dist), seed: 1 });
    },
  });
  const prog = wrap.querySelector('.dprog') as HTMLElement;
  wrap.addEventListener('click', (e) => {
    const act = (e.target as HTMLElement).closest('button')?.dataset.act;
    if (act === 'close') wrap.classList.add('hidden');
    else if (act === 'all') measureAll(board.state.dist);
  });
  wrap.addEventListener('keydown', (e) => e.stopPropagation());

  /** Bütün eşleşmeleri seçili mesafede sırayla oynatır; her hücre bitince pano güncellenir. */
  const measureAll = (dist: DuelDist) => {
    const pairs = OSM_UNITS.flatMap((a) => BIZ_UNITS.map((b) => [a, b] as const));
    const table: DuelTable = {};
    let i = 0;
    const step = () => {
      if (i >= pairs.length) {
        prog.textContent = `ölçüldü (${DIST_LABEL[dist]})`;
        Object.assign(window, { duelMatrix: table });
        return;
      }
      const [a, b] = pairs[i++];
      const r = runHeadless(map, a, b, Number(dist));
      (table[a] ??= {})[b] = [r.wins, Math.round(r.winnerHp * 100), Math.round(r.sec), r.draws];
      board.showTable(dist, table);
      prog.textContent = `ölçülüyor… ${i}/${pairs.length}`;
      setTimeout(step, 0);
    };
    step();
  };
  // Klavye kısayolları (seçim, Esc vb.) panelde yazarken tetiklenmesin
  el.addEventListener('keydown', (e) => e.stopPropagation());

  const live = el.querySelector('.dlive') as HTMLDivElement;
  const side = (s: Squad, f: number) => {
    const alive = s.members.filter((e) => sim.world.alive[e]).length;
    const st = sim.world.stats.get(f, s.type.id);
    return `<div class="dside ${f === 0 ? 'osm' : 'biz'}"><b>${unitIcon(s.type.id as UnitTypeId)} ${s.type.name}</b>
      <span>asker ${alive}/${s.type.size} · can %${Math.round(hpFrac(sim, s) * 100)}</span>
      <span>moral ${Math.round(s.morale)} · ${MORALE_TR[s.moraleState] ?? s.moraleState}</span>
      <span>öldürdü ${st.kills} · hasar ${Math.round(st.damageDealt)}</span></div>`;
  };
  return {
    update() {
      const r = duelResult(sim, d);
      const res = r < 0 ? `${(sim.tick / 20).toFixed(1)} sn` : r === 2 ? 'Berabere' : `${r === 0 ? 'Osmanlı' : 'Bizans'} kazandı · ${(sim.tick / 20).toFixed(1)} sn`;
      live.innerHTML = `${side(d.a, 0)}${side(d.b, 1)}<div class="dres ${r === 0 ? 'good' : r === 1 ? 'bad' : ''}">${res}</div>`;
    },
  };
}
