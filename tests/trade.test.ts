import { describe, expect, it } from 'vitest';
import { UNIT_TYPES, paviseMul } from '../src/sim/content/units';
import type { DomainEvent } from '../src/sim/events';
import { createLykosValley } from '../src/sim/map';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';
import { TRADE_BASE, TRADE_LOT } from '../src/sim/systems/economy';

const map = createLykosValley();
function newSim() {
  const queue = new LocalCommandQueue();
  const events: DomainEvent[] = [];
  const sim = new Simulation(map, queue, { publish: (e) => events.push(e) }, 512, 3);
  return { sim, queue, events };
}

describe('pazar', () => {
  it('akçe verip asker ve barut alınır; her alım fiyatı artırır, fiyat zamanla düşer', () => {
    const { sim, queue, events } = newSim();
    const f = sim.economy.factions[1];
    f.resources.akce = 100;
    const asker0 = f.resources.asker;
    const barut0 = f.resources.barut;
    queue.push({ kind: 'trade', faction: 1, good: 'asker' }, 1);
    queue.push({ kind: 'trade', faction: 1, good: 'barut' }, 2);
    queue.push({ kind: 'trade', faction: 1, good: 'barut' }, 3);
    for (let i = 0; i < 4; i++) sim.step();
    const done = events.filter((e) => e.kind === 'TicaretYapildi');
    expect(done).toHaveLength(3);
    expect(f.resources.akce).toBeCloseTo(100 - 3 * TRADE_LOT + 0, 0);
    expect(f.resources.asker - asker0).toBeGreaterThanOrEqual(TRADE_BASE.asker);
    const gotBarut = done.filter((e) => e.kind === 'TicaretYapildi' && e.good === 'barut').map((e) => (e.kind === 'TicaretYapildi' ? e.got : 0));
    expect(gotBarut[0]).toBe(TRADE_BASE.barut);
    expect(gotBarut[1]).toBeLessThan(gotBarut[0]);
    expect(f.resources.barut - barut0).toBeGreaterThanOrEqual(gotBarut[0] + gotBarut[1]);
    const high = f.tradePrice.barut;
    for (let i = 0; i < 20 * 10; i++) sim.step();
    expect(f.tradePrice.barut).toBeLessThan(high);
  });

  it('akçe yetmezse reddedilir', () => {
    const { sim, queue, events } = newSim();
    sim.economy.factions[0].resources.akce = TRADE_LOT - 1;
    queue.push({ kind: 'trade', faction: 0, good: 'barut' }, 1);
    sim.step();
    sim.step();
    expect(events.some((e) => e.kind === 'TicaretReddedildi')).toBe(true);
  });
});

describe('menzilli birimler ve kuşatma', () => {
  it('menzilliler bayrağı yarı hızla alır; Arbaletli pavezi ve Tüfekçi siperi yalnız dururken korur', () => {
    for (const id of ['okcu', 'tufekci', 'toksotes', 'arbaletli'] as const) expect(UNIT_TYPES[id].capture).toBe(0.5);
    expect(paviseMul({ type: UNIT_TYPES.arbaletli, moving: false })).toBeLessThan(1);
    expect(paviseMul({ type: UNIT_TYPES.arbaletli, moving: true })).toBe(1);
    expect(paviseMul({ type: UNIT_TYPES.tufekci, moving: false })).toBe(paviseMul({ type: UNIT_TYPES.arbaletli, moving: false }));
    expect(paviseMul({ type: UNIT_TYPES.okcu, moving: false })).toBe(1);
  });

  it('Şahi yürüdükten sonra kurulmadan ateş etmez', () => {
    const { sim, queue, events } = newSim();
    const gun = sim.addSquad('sahi', 'Şahi', 40, 30, 0, 1);
    const target = sim.addSquad('milis', 'Hedef', 40, 75, 0, -1);
    queue.push({ kind: 'move', squadIds: [gun.id], x: 40, z: 36, faceX: 0, faceZ: 1 }, 1);
    let stopTick = -1;
    let firstShot = -1;
    for (let i = 0; i < 20 * 40 && firstShot < 0; i++) {
      sim.step();
      if (stopTick < 0 && !gun.moving && sim.tick > 5) stopTick = sim.tick;
      if (events.some((e) => e.kind === 'TopAtesi' && e.squadId === gun.id)) firstShot = sim.tick;
    }
    expect(target.destroyed).toBe(false);
    expect(firstShot).toBeGreaterThan(0);
    expect(firstShot - stopTick).toBeGreaterThanOrEqual(UNIT_TYPES.sahi.siege.setupTicks! - 1);
  });
});
