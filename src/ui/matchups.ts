import { UNIT_TYPES, type UnitTypeId } from '../sim/content/units';
import { DUEL_DATA } from './duelData';
import { unitIcon } from './icons';

/**
 * Düello tablosu: sur önünde teke tek, 40 düello, yakın (25 m) ve uzak (50 m) başlangıç.
 * Veri src/ui/duelData.ts'te; denge değişince `WRITE_DUELS=1 npx vitest run tests/duelData.test.ts` ile yeniden üretilir.
 */
export const DUEL_GAMES = 40;
export const OSM_UNITS = ['okcu', 'tufekci', 'azap', 'yeniceri', 'sahi', 'sakaloz'] as const satisfies readonly UnitTypeId[];
export const BIZ_UNITS = ['toksotes', 'arbaletli', 'milis', 'skutatos', 'manganon', 'hafifTop'] as const satisfies readonly UnitTypeId[];
type Osm = (typeof OSM_UNITS)[number];
type Biz = (typeof BIZ_UNITS)[number];
export type DuelDist = '25' | '50';
export const DUEL_DISTS: readonly DuelDist[] = ['25', '50'];
export const DIST_LABEL: Record<DuelDist, string> = { '25': 'Yakın · 25 m', '50': 'Uzak · 50 m' };

/** Osmanlı bakışıyla [puan/40, galibin kalan canı %, süre sn, beraberlik]. */
export type DuelCell = [number, number, number, number];
export type DuelTable = Record<string, Record<string, DuelCell>>;

/** İki mesafenin ortalaması: Osmanlı biriminin 8 maçta kazandığı. */
export const DUEL_WINS: Record<Osm, Record<Biz, number>> = Object.fromEntries(
  OSM_UNITS.map((a) => [a, Object.fromEntries(BIZ_UNITS.map((b) => [b, (DUEL_DATA['25'][a][b][0] + DUEL_DATA['50'][a][b][0]) / 2]))]),
) as Record<Osm, Record<Biz, number>>;

/**
 * Ortalamada bu kadar ve üstü galibiyet "avı", bu kadar ve altı "antisi"; arası "denk".
 * Antiler yumuşak olduğu için "hafif üstün" ve "hafif zayıf" da sayılır.
 */
const BEATS_AT = 4.5;
const LOSES_AT = 3.5;

/** Ayna birimler (aynı değerler): aralarındaki fark zar gürültüsüdür, av ya da anti sayılmaz. Yeniçeri ile Skutatoi artık ayna değil. */
const MIRROR: Partial<Record<UnitTypeId, UnitTypeId>> = { okcu: 'toksotes', toksotes: 'okcu', tufekci: 'arbaletli', arbaletli: 'tufekci', azap: 'milis', milis: 'azap' };

/** a'nın b'ye karşı sonucu, a'nın bakışıyla (kazandığı/8, galibin kalan canı, süre). */
export function duelCell(a: UnitTypeId, b: UnitTypeId, dist: DuelDist, table: DuelTable = DUEL_DATA[dist]): DuelCell | null {
  if (a in table && b in table[a]) return table[a][b];
  if (b in table && a in table[b]) {
    const [w, hp, sec, draws] = table[b][a];
    return [DUEL_GAMES - w, hp, sec, draws];
  }
  return null;
}

/** a biriminin b birimine karşı 8 maçta kazandığı (iki mesafenin ortalaması, taraf fark etmeksizin). */
export function duelWins(a: UnitTypeId, b: UnitTypeId): number | null {
  if (a in DUEL_WINS && b in DUEL_WINS[a as Osm]) return DUEL_WINS[a as Osm][b as Biz];
  if (b in DUEL_WINS && a in DUEL_WINS[b as Osm]) return DUEL_GAMES - DUEL_WINS[b as Osm][a as Biz];
  return null;
}

const enemiesOf = (id: UnitTypeId): readonly UnitTypeId[] => (UNIT_TYPES[id].faction === 0 ? BIZ_UNITS : OSM_UNITS);

/** Birimin avı (açıkça yendiği), antisi (açıkça yenildiği) ve denk olduğu düşman birimleri. */
export function preyAndCounters(id: UnitTypeId): { beats: UnitTypeId[]; losesTo: UnitTypeId[]; even: UnitTypeId[] } {
  const beats: UnitTypeId[] = [];
  const losesTo: UnitTypeId[] = [];
  const even: UnitTypeId[] = [];
  for (const e of enemiesOf(id)) {
    const w = duelWins(id, e);
    if (w === null) continue;
    if (MIRROR[id] === e) {
      even.push(e);
      continue;
    }
    const w8 = (w * 8) / DUEL_GAMES;
    (w8 >= BEATS_AT ? beats : w8 <= LOSES_AT ? losesTo : even).push(e);
  }
  return { beats, losesTo, even };
}

const names = (ids: UnitTypeId[]) => (ids.length ? ids.map((i) => UNIT_TYPES[i].name).join(', ') : '—');

/** Bilgi kutusu için: düelloda yendiği / yenildiği birimler. */
export function preyCounterLines(id: UnitTypeId): { beats: string; losesTo: string } {
  const p = preyAndCounters(id);
  return { beats: names(p.beats), losesTo: names(p.losesTo) };
}

/** Kademe: kazanma oranı ve galibin ne kadar hırpalandığı birlikte ("ezer" ile "zor yener" farklıdır). */
export function duelTier(wins: number, hp: number): { cls: string; label: string } {
  const w = (wins * 8) / DUEL_GAMES; // eşikler 8 düello üzerinden
  if (w >= 7.5) return hp >= 65 ? { cls: 'w3', label: 'Ezer' } : { cls: 'w2', label: 'Yener' };
  if (w >= 5.5) return { cls: 'w2', label: 'Güçlü' };
  if (w >= 4.5) return { cls: 'w1', label: 'Hafif üstün' };
  if (w > 3.5) return { cls: 'e', label: 'Denk' };
  if (w > 2.5) return { cls: 'l1', label: 'Hafif zayıf' };
  if (w > 0.5) return { cls: 'l2', label: 'Zayıf' };
  return hp >= 65 ? { cls: 'l3', label: 'Ezilir' } : { cls: 'l2', label: 'Yenilir' };
}

/** −1…+1 üstünlük: kazanma oranı, galibin kalan canıyla ağırlıklı (zor kazanılan düello kısa çubuk). */
export function duelAdvantage(w: number, hp: number): number {
  return ((w - DUEL_GAMES / 2) / (DUEL_GAMES / 2)) * (0.45 + 0.55 * (hp / 100));
}

export interface DuelBoardOptions {
  dist: DuelDist;
  /** Ölçüm sonucu (geliştirici paneli): verilirse gömülü tablo yerine bu gösterilir. */
  table?: DuelTable;
  /** Hücreler tıklanabilir (geliştirici paneli: düelloyu izle). */
  clickable?: boolean;
  /** Seçili birimin kartı (satır başlığına tıklayınca). */
  focus?: UnitTypeId;
}

/**
 * Company of Heroes tarzı düello panosu: üstte mesafe seçimi, ortada kademeli tablo (Ezer / Güçlü / Denk / Zayıf / Ezilir),
 * altta seçili birimin kartı: her düşmana karşı iki mesafede üstünlük çubukları.
 */
export function duelBoardHtml(player: number, o: DuelBoardOptions): string {
  const mine: readonly UnitTypeId[] = player === 0 ? OSM_UNITS : BIZ_UNITS;
  const theirs: readonly UnitTypeId[] = player === 0 ? BIZ_UNITS : OSM_UNITS;
  const focus = o.focus && mine.includes(o.focus) ? o.focus : mine[0];
  const tabs = DUEL_DISTS.map((d) => `<button data-dist="${d}" class="${d === o.dist ? 'on' : ''}">${DIST_LABEL[d]}</button>`).join('');
  const head = theirs.map((e) => `<th>${unitIcon(e)}<span>${UNIT_TYPES[e].name}</span></th>`).join('');
  const rows = mine
    .map((id) => {
      const cells = theirs
        .map((e) => {
          const c = duelCell(id, e, o.dist, o.table);
          if (!c) return '<td class="e">…</td>';
          const [w, hp, sec, draws] = c;
          const t = duelTier(w, hp);
          const victories = w - draws / 2;
          const record = draws === DUEL_GAMES ? `${draws} beraberlik` : `${victories}G ${draws}B ${DUEL_GAMES - victories - draws}M`;
          const tip = `${UNIT_TYPES[id].name} × ${UNIT_TYPES[e].name} (${DIST_LABEL[o.dist]}) · ${record} · ${sec} sn${draws < DUEL_GAMES ? ` · Galibin kalan canı %${hp}` : ''}`;
          const data = o.clickable ? ` data-a="${player === 0 ? id : e}" data-b="${player === 0 ? e : id}" data-dist="${o.dist}"` : '';
          return `<td class="${t.cls}${o.clickable ? ' click' : ''}"${data} title="${tip}"><b>${t.label}</b><span>${record} · ${sec} sn</span></td>`;
        })
        .join('');
      return `<tr><th class="rowh${id === focus ? ' on' : ''}" data-focus="${id}">${unitIcon(id)}<span>${UNIT_TYPES[id].name}</span></th>${cells}</tr>`;
    })
    .join('');
  const bars = theirs
    .map((e) => {
      const lines = DUEL_DISTS.map((d) => {
        const c = duelCell(focus, e, d, d === o.dist ? o.table : undefined);
        if (!c) return '';
        const a = duelAdvantage(c[0], c[1]);
        const pct = Math.round(Math.abs(a) * 50);
        const side = a >= 0 ? `left:50%;width:${pct}%` : `left:${50 - pct}%;width:${pct}%`;
        return `<div class="cbar"><i>${d} m</i><div class="ctrack"><div class="cfill ${a >= 0 ? 'pos' : 'neg'}" style="${side}"></div></div><em>${duelTier(c[0], c[1]).label}</em></div>`;
      }).join('');
      return `<div class="copp"><b>${unitIcon(e)}${UNIT_TYPES[e].name}</b>${lines}</div>`;
    })
    .join('');
  const p = preyAndCounters(focus);
  const t = UNIT_TYPES[focus];
  return `<div class="dtabs">${tabs}</div>
    <table class="mtable coh"><tr><th></th>${head}</tr>${rows}</table>
    <div class="ccard">
      <div class="chead">${unitIcon(focus)}<b>${t.name}</b><span class="good">Avı: ${names(p.beats)}</span><span class="bad">Antisi: ${names(p.losesTo)}</span></div>
      <div class="cgrid">${bars}</div>
    </div>
    <p class="muted">Sur önünde teke tek, ${DUEL_GAMES} düello. G galibiyet, B beraberlik, M mağlubiyet. Süreler ortalamadır. Çubuk sağa (yeşil) üstünlük, sola (kırmızı) dezavantaj; galip ne kadar hırpalanırsa çubuk o kadar kısa: kısa çubuk, iyi oynayanın döndürebileceği düellodur. Satırdaki birime tıkla: kartı açılır.</p>`;
}

/** Panoyu bir kaba bağlar: mesafe sekmeleri ve birim kartı kendi içinde değişir. */
export function mountDuelBoard(
  el: HTMLElement,
  player: number,
  opts: Partial<DuelBoardOptions> & { onCell?: (a: UnitTypeId, b: UnitTypeId, dist: DuelDist) => void } = {},
) {
  const state: DuelBoardOptions = { dist: opts.dist ?? '25', table: opts.table, clickable: !!opts.onCell, focus: opts.focus };
  const render = () => {
    el.innerHTML = duelBoardHtml(player, state);
  };
  el.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const cell = t.closest('td[data-a]') as HTMLElement | null;
    if (cell && opts.onCell) {
      opts.onCell(cell.dataset.a as UnitTypeId, cell.dataset.b as UnitTypeId, cell.dataset.dist as DuelDist);
      return;
    }
    const tab = t.closest('button[data-dist]') as HTMLElement | null;
    if (tab) {
      state.dist = tab.dataset.dist as DuelDist;
      state.table = undefined;
      render();
      return;
    }
    const f = t.closest('[data-focus]') as HTMLElement | null;
    if (f) {
      state.focus = f.dataset.focus as UnitTypeId;
      render();
    }
  });
  render();
  return {
    state,
    render,
    /** Geliştirici ölçümü: bu mesafede tabloyu canlı sonuçla göster. */
    showTable(dist: DuelDist, table: DuelTable) {
      state.dist = dist;
      state.table = table;
      render();
    },
  };
}
