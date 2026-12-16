import { expect, it } from 'vitest';
import { createLykosValley } from '../src/sim/map';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';
import { UNIT_TYPES, type Cost } from '../src/sim/content/units';
import { TRADE_BASE, TRADE_LOT } from '../src/sim/systems/economy';
import { runHeadless } from '../src/dev/duelPanel';

const map = createLykosValley();

function averageLoss(gun: 'sahi' | 'manganon', ranged: boolean, distance: number) {
  let total = 0;
  const samples = 40;
  for (let seed = 1; seed <= samples; seed++) {
    const sim = new Simulation(map, new LocalCommandQueue(), { publish: () => {} }, 64, seed);
    const shooter = sim.addSquad(gun, 'Kuşatma', 64 - distance / 2, 84, 1, 0);
    const target = gun === 'sahi' ? (ranged ? 'toksotes' : 'milis') : (ranged ? 'okcu' : 'azap');
    const squad = sim.addSquad(target, 'Piyade', 64 + distance / 2, 84, -1, 0);
    shooter.currentTarget = squad.id;
    // Sabit dizilişe ilk isabet. Karşı ateş ve hareket ölçümü etkilemesin.
    for (let tick = 1; tick <= 200 && !sim.siege.impacts.length; tick++) {
      sim.siege.update(sim.world, sim.squads, tick, [], () => {});
    }
    expect(sim.siege.impacts).toHaveLength(1);
    for (const e of squad.members) total += squad.type.hp - Math.max(0, sim.world.hp[e]);
  }
  return total / samples;
}

it.each([25, 50])('%i m açık alanda piyade hasarı yakın, Şahi düelloda üstün', (distance) => {
  for (const ranged of [false, true]) {
    const a = averageLoss('sahi', ranged, distance);
    const b = averageLoss('manganon', ranged, distance);
    expect(Math.abs(a - b) / Math.max(a, b)).toBeLessThan(0.1);
  }
  const result = runHeadless(map, 'sahi', 'manganon', distance, 200);
  const sahiWins = result.wins - result.draws / 2;
  expect(sahiWins).toBeGreaterThan(100);
  expect(200 - sahiWins - result.draws).toBeGreaterThanOrEqual(40);
}, 30000);

it('Şahi ve Mancınık yakın menzil ve başlangıç pazar değerinde aynı sürede üretilir', () => {
  const { sahi, manganon } = UNIT_TYPES;
  const value = (c: Cost) => c.akce + TRADE_LOT * (c.asker / TRADE_BASE.asker + c.barut / TRADE_BASE.barut);
  expect(Math.abs(value(sahi.cost) / value(manganon.cost) - 1)).toBeLessThan(0.1);
  expect(sahi.buildTicks).toBe(manganon.buildTicks);
  expect(sahi.range).toBeGreaterThan(manganon.range);
  expect(sahi.range - manganon.range).toBeLessThanOrEqual(3);
});

it('Mancınık sur gerisinden Şahiye karşı açık alan bonusu almaz', () => {
  const sim = new Simulation(map, new LocalCommandQueue(), { publish: () => {} }, 64, 1);
  const gun = sim.addSquad('manganon', 'Mancınık', 100, 108, 0, -1);
  const target = sim.addSquad('sahi', 'Şahi', 100, 70);
  gun.currentTarget = target.id;
  for (let tick = 1; tick <= 100 && !sim.siege.shots.length; tick++) {
    sim.siege.update(sim.world, sim.squads, tick, [], () => {});
  }
  expect(sim.siege.shots[0]?.exposedSahi).toBe(-1);
});
