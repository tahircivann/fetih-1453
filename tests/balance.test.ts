import { describe, it } from 'vitest';
import { VICTORY_START } from '../src/sim/systems/territory';
import { SimpleAi } from '../src/ai/simpleAi';
import type { DomainEvent } from '../src/sim/events';
import { createLykosValley } from '../src/sim/map';
import { setupStandardMatch } from '../src/sim/scenario';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';

/** Denge ölçümü: BALANCE=1 npx vitest run tests/balance.test.ts — çok tohumlu yapay zekâ × yapay zekâ maçları. */
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
const SEEDS = Number(env.SEEDS ?? 10);
/** İlk tohum (SEED_FROM=11 SEEDS=10 → 11..20). */
const SEED_FROM = Number(env.SEED_FROM ?? 1);
const map = createLykosValley();

export function runMatch(seed: number) {
  const queue = new LocalCommandQueue();
  const events: DomainEvent[] = [];
  const sim = new Simulation(map, queue, { publish: (e) => events.push(e) }, 4096, seed);
  setupStandardMatch(sim);
  const ais = [0, 1].map((f) => new SimpleAi(sim, f, (c) => queue.push(c, sim.tick + 1)));
  const held = [[0, 0, 0, 0], [0, 0, 0, 0]];
  let firstDeath = -1;
  // Kartopu ölçümü: zafer noktası öndeliğinin el değiştirmesi (30 sn'de bir örnek)
  const maxDeficit = [0, 0];
  let leader = 0;
  let leadChanges = 0;
  let lastLeadChange = 0;
  const maxTicks = 20 * 60 * 40;
  while (sim.winner < 0 && sim.tick < maxTicks) {
    for (const ai of ais) ai.update();
    sim.step();
    if (sim.tick % 20 === 0) {
      const v = sim.territory.victory;
      for (const f of [0, 1]) {
        held[f][sim.territory.victoryPointsHeld(f)]++;
        maxDeficit[f] = Math.max(maxDeficit[f], v[1 - f] - v[f]);
      }
    }
    if (sim.tick % 600 === 0) {
      const d = sim.territory.victoryPointsHeld(0) - sim.territory.victoryPointsHeld(1);
      const now = Math.sign(d);
      if (now !== 0 && now !== leader) {
        if (leader !== 0) {
          leadChanges++;
          lastLeadChange = sim.tick / 1200;
        }
        leader = now;
      }
    }
  }
  const faction = (id: number) => sim.squads[id].faction;
  const deaths = [0, 0];
  for (const e of events) {
    if (e.kind === 'AskerOldu') {
      deaths[faction(e.squadId)]++;
      if (firstDeath < 0) firstDeath = e.tick;
    }
  }
  const built = [0, 1].map((f) => events.filter((e) => e.kind === 'UretimTamamlandi' && faction(e.squadId) === f).length);
  const breach = events.find((e) => e.kind === 'SurYikildi');
  const end = events.find((e) => e.kind === 'MacBitti');
  return {
    seed,
    min: sim.tick / 1200,
    winner: sim.winner,
    reason: end && end.kind === 'MacBitti' ? end.reason : 'süre',
    victory: sim.territory.victory.map((v) => Math.round(v)),
    deaths,
    built,
    firstDeath: firstDeath / 1200,
    breaches: events.filter((e) => e.kind === 'SurYikildi').length,
    firstBreach: breach ? breach.tick / 1200 : -1,
    routs: events.filter((e) => e.kind === 'TakimBozgunaUgradi').length,
    captures: events.filter((e) => e.kind === 'NoktaElegecti').length,
    // Sur savunması: kapı kapanışı, merdiven, sura çıkış (Osmanlı / Bizans), kapı kırıldı mı
    gateCloses: events.filter((e) => e.kind === 'KapiDurumu' && !e.open).length,
    ladders: events.filter((e) => e.kind === 'MerdivenDayandi').length,
    mounts: [0, 1].map((f) => events.filter((e) => e.kind === 'SuraCikti' && faction(e.squadId) === f).length),
    gateBroken: sim.rampart.gate()?.feature.destroyed ? 1 : 0,
    comeback: sim.winner >= 0 && maxDeficit[sim.winner] >= VICTORY_START * 0.2,
    lastStandWin: sim.winner >= 0 && sim.economy.factions[sim.winner].lastStand !== null,
    leadChanges,
    lastLeadChange,
    // Zamanın yüzdesi: 0/1/2/3 zafer noktası tutma (Osmanlı | Bizans)
    held: held.map((h) => h.map((n) => Math.round((n / Math.max(1, sim.tick / 20)) * 100))),
  };
}

describe.skipIf(!env.BALANCE)('denge ölçümü', () => {
  it(`${SEEDS} tohum`, () => {
    const rows: ReturnType<typeof runMatch>[] = [];
    for (let s = SEED_FROM; s < SEED_FROM + SEEDS; s++) rows.push(runMatch(s));
    for (const r of rows) {
      console.log(
        `tohum ${String(r.seed).padStart(2)} · ${r.min.toFixed(1).padStart(4)} dk · kazanan ${r.winner} (${r.reason}) · sayaç ${r.victory} · ölen O${r.deaths[0]}/B${r.deaths[1]} · üretim O${r.built[0]}/B${r.built[1]} · ilk kan ${r.firstDeath.toFixed(1)} · gedik ${r.breaches}@${r.firstBreach.toFixed(1)} · bozgun ${r.routs} · ele geçirme ${r.captures} · kapı ${r.gateCloses}x${r.gateBroken ? ' kırık' : ''} · merdiven ${r.ladders} · surda O${r.mounts[0]}/B${r.mounts[1]} · zafer noktası O${r.held[0].join('/')} B${r.held[1].join('/')} · öndelik değişti ${r.leadChanges}x (son ${r.lastLeadChange.toFixed(1)} dk)`,
      );
    }
    const mins = rows.map((r) => r.min).sort((a, b) => a - b);
    const wins = [0, 1].map((f) => rows.filter((r) => r.winner === f).length);
    console.log(`ÖZET · süre ort ${(mins.reduce((a, b) => a + b, 0) / mins.length).toFixed(1)} · medyan ${mins[Math.floor(mins.length / 2)].toFixed(1)} · aralık ${mins[0].toFixed(1)}–${mins[mins.length - 1].toFixed(1)} · Osmanlı ${wins[0]} · Bizans ${wins[1]} · berabere ${rows.length - wins[0] - wins[1]} · öndelik değişimi ort ${(rows.reduce((a, r) => a + r.leadChanges, 0) / rows.length).toFixed(1)} · köprü lideri değişen maç ${rows.filter((r) => r.leadChanges > 0).length} · %20 geriden galibiyet ${rows.filter((r) => r.comeback).length} · Son Direniş sonrası galibiyet ${rows.filter((r) => r.lastStandWin).length}`);
  }, 600000);
});

/** Düello: iki takım açık arazide birbirine saldırır. Sonuç: kalan can oranı (pozitif = Osmanlı üstün). */
export function duel(a: string, b: string, seed: number, bFirst = false) {
  const queue = new LocalCommandQueue();
  const sim = new Simulation(map, queue, { publish: () => {} }, 256, seed);
  // İki ordugâhtan da uzak, nehrin güney kıyısında: muhafız ve üs morali bir tarafı kayırmasın
  const make = (t: string, x: number, f: number) => sim.addSquad(t as never, t, x, 44, f, 0);
  let sa, sb;
  if (bFirst) {
    // Yer değiştir: arazi (çit, harabe) bir tarafı kayırmasın
    sb = make(b, 44, 1);
    sa = make(a, 84, -1);
  } else {
    sa = make(a, 44, 1);
    sb = make(b, 84, -1);
  }
  queue.push({ kind: 'attack', squadIds: [sa.id], targetId: sb.id }, 1);
  queue.push({ kind: 'attack', squadIds: [sb.id], targetId: sa.id }, 1);
  const hp = (s: typeof sa) => s.members.reduce((t, e) => t + (sim.world.alive[e] ? Math.max(0, sim.world.hp[e]) : 0), 0) / (s.type.hp * s.type.size);
  let t = 0;
  const routedOrDead = (s: typeof sa) => s.destroyed || s.moraleState === 'bozgun';
  while (t++ < 20 * 120 && !routedOrDead(sa) && !routedOrDead(sb)) sim.step();
  const score = (routedOrDead(sb) ? 1 : 0) - (routedOrDead(sa) ? 1 : 0);
  return { score, hpA: hp(sa), hpB: hp(sb), sec: t / 20 };
}

describe.skipIf(!env.BALANCE)('düello tablosu', () => {
  it('Osmanlı × Bizans', () => {
    const osm = ['okcu', 'tufekci', 'azap', 'yeniceri'];
    const biz = ['toksotes', 'arbaletli', 'milis', 'skutatos'];
    const lines = ['satır: Osmanlı, sütun: Bizans · Osmanlı galibiyet/6 (yarısı yer değiştirmiş) · kalan can O/B · süre'];
    for (const a of osm) {
      const cells = biz.map((b) => {
        let wins = 0;
        let ha = 0;
        let hb = 0;
        let sec = 0;
        for (let s = 1; s <= 6; s++) {
          const r = duel(a, b, s, s % 2 === 0);
          wins += r.score > 0 ? 1 : r.score < 0 ? 0 : 0.5;
          ha += r.hpA / 6;
          hb += r.hpB / 6;
          sec += r.sec / 6;
        }
        return `${b}: ${wins}/6 ${ha.toFixed(2)}/${hb.toFixed(2)} ${sec.toFixed(0)}s`;
      });
      lines.push(`${a.padEnd(9)} | ${cells.join(' | ')}`);
    }
    console.log(lines.join('\n'));
  }, 600000);
});

/** Ordu çarpışması: her türden birer takım, açık arazide; konumlar yarı yarıya değişir. */
export function battle(seed: number, swap: boolean, osm = ['okcu', 'tufekci', 'azap', 'yeniceri'], biz = ['toksotes', 'arbaletli', 'milis', 'skutatos']) {
  const queue = new LocalCommandQueue();
  const sim = new Simulation(map, queue, { publish: () => {} }, 512, seed);
  // Ordugâhlardan uzak, nehrin güney kıyısında doğu–batı karşılıklı
  const xO = swap ? 90 : 38;
  const xB = swap ? 38 : 90;
  const melee = (t: string) => t === 'azap' || t === 'yeniceri' || t === 'milis' || t === 'skutatos';
  const O = osm.map((t, i) => sim.addSquad(t as never, t, xO + (melee(t) ? (swap ? -4 : 4) : 0), 36 + i * 5, swap ? -1 : 1, 0));
  const B = biz.map((t, i) => sim.addSquad(t as never, t, xB + (melee(t) ? (swap ? 4 : -4) : 0), 36 + i * 5, swap ? 1 : -1, 0));
  const ais = [0, 1].map((f) => new SimpleAi(sim, f, (c) => queue.push(c, sim.tick + 1)));
  const alive = (list: typeof O) => list.reduce((n, s) => n + s.members.filter((e) => sim.world.alive[e]).length, 0);
  const out = (list: typeof O) => list.every((s) => s.destroyed || s.moraleState === 'bozgun');
  while (sim.tick < 20 * 120 && !out(O) && !out(B)) {
    for (const a of ais) a.update();
    sim.step();
  }
  const size = (l: typeof O) => l.reduce((n, s) => n + s.type.size, 0);
  return { o: alive(O) / size(O), b: alive(B) / size(B), winner: out(B) && !out(O) ? 0 : out(O) && !out(B) ? 1 : -1, sec: sim.tick / 20 };
}

describe.skipIf(!env.BALANCE)('ordu çarpışması', () => {
  it('4 × 4 ve başlangıç kuvvetleri', () => {
    const start = [];
    for (let s = 1; s <= 10; s++) start.push(battle(s, s % 2 === 0, ['okcu', 'azap', 'tufekci'], ['toksotes', 'milis', 'arbaletli']));
    console.log(`BAŞLANGIÇ · Osmanlı ${start.filter((r) => r.winner === 0).length} · Bizans ${start.filter((r) => r.winner === 1).length} · kalan O ${(start.reduce((a, r) => a + r.o, 0) / 10).toFixed(2)} B ${(start.reduce((a, r) => a + r.b, 0) / 10).toFixed(2)}`);
    const rows = [];
    for (let s = 1; s <= 10; s++) rows.push(battle(s, s % 2 === 0));
    console.log(rows.map((r) => `kazanan ${r.winner} · kalan O ${r.o.toFixed(2)} B ${r.b.toFixed(2)} · ${r.sec.toFixed(0)} sn`).join('\n'));
    console.log(`ORDU · Osmanlı ${rows.filter((r) => r.winner === 0).length} · Bizans ${rows.filter((r) => r.winner === 1).length}`);
  }, 600000);
});
