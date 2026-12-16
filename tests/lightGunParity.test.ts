import { expect, it } from 'vitest';
import { duelResult, setupDuel, runHeadless } from '../src/dev/duelPanel';
import { createLykosValley } from '../src/sim/map';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';

it.each([25, 50])('Şakaloz ile Hafif Top %i m eşit başlangıçta birlikte düşer', (dist) => {
  const games = 40;
  const result = runHeadless(createLykosValley(), 'sakaloz', 'hafifTop', dist, games);
  expect(result.draws).toBe(games);
  expect(result.rows.some(row => row.endsWith('180 sn'))).toBe(false);
}, 30000);

it.each([0, 1])('önceden hasar alan taraf (%i) eşitlik avantajı kazanmaz', (side) => {
  const queue = new LocalCommandQueue();
  const sim = new Simulation(createLykosValley(), queue, { publish: () => {} }, 256, 1);
  const duel = setupDuel(sim, queue, { a: 'sakaloz', b: 'hafifTop', dist: 25, seed: 1 });
  for (const e of [duel.a, duel.b][side].members) sim.world.hp[e] = 10;
  while (duelResult(sim, duel) < 0) sim.step();
  expect(duelResult(sim, duel)).toBe(1 - side);
});

it('40 metrede Hafif Topun Şahi karşısında şansı vardır, Şahi favori kalır', () => {
  const games = 80;
  const result = runHeadless(createLykosValley(), 'sahi', 'hafifTop', 40, games);
  const lightWins = games - result.wins - result.draws / 2;
  expect(lightWins).toBeGreaterThanOrEqual(12);
  expect(lightWins).toBeLessThan(games / 2);
}, 30000);
