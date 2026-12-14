import { SimpleAi } from '../src/ai/simpleAi';
import type { Command } from '../src/sim/commands';
import { describe, expect, it } from 'vitest';
import type { UnitTypeId } from '../src/sim/content/units';
import type { DomainEvent } from '../src/sim/events';
import { createLykosValley } from '../src/sim/map';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';
import { HQ_MAX_HP } from '../src/sim/systems/headquarters';

const map = createLykosValley();

/** Merkezin dibine konuşlanmış düşman ordusu: merkez makul sürede yıkılmalı. */
function siegeHq(defender: number, attackers: UnitTypeId[]) {
  const queue = new LocalCommandQueue();
  const events: DomainEvent[] = [];
  const sim = new Simulation(map, queue, { publish: (e) => events.push(e) }, 1024, 7);
  const b = sim.base(defender);
  const dir = defender === 0 ? 1 : -1;
  const wave = () => {
    for (const [i, type] of attackers.entries()) {
      const s = sim.addSquad(type, type, b.x + ((i % 3) - 1) * 4, b.z + dir * (6 + Math.floor(i / 3) * 4), 0, -dir);
      queue.push({ kind: 'move', squadIds: [s.id], x: b.x, z: b.z, faceX: 0, faceZ: -dir }, sim.tick + 1);
    }
  };
  expect(sim.hq.hp).toEqual([7500, 7500]);
  wave();
  let t = 0;
  while (sim.winner < 0 && t++ < 20 * 180) {
    if (t === 20 * 90) {
      expect(sim.hq.hp[defender]).toBeLessThan(HQ_MAX_HP);
      wave();
    }
    sim.step();
  }
  return { sim, events, sec: t / 20 };
}

describe('merkez binası', () => {
  it('Osmanlı merkezi, dibine gelen Bizans ordusuyla yıkılır', () => {
    const { sim, events, sec } = siegeHq(0, ['skutatos', 'milis', 'milis', 'toksotes', 'toksotes']);
    expect(sim.hq.hp[0]).toBe(0);
    expect(events.some((e) => e.kind === 'MerkezYikildi' && e.faction === 0)).toBe(true);
    expect(sim.winner).toBe(1);
    expect(sec).toBeGreaterThan(90);
  });

  it('Bizans merkezi, şehre girmiş Osmanlı ordusuyla yıkılır', () => {
    const { sim, events, sec } = siegeHq(1, ['yeniceri', 'azap', 'azap', 'okcu', 'okcu']);
    expect(sim.hq.hp[1]).toBe(0);
    expect(events.some((e) => e.kind === 'MerkezYikildi' && e.faction === 1)).toBe(true);
    expect(sim.winner).toBe(0);
    expect(sec).toBeGreaterThan(90);
  });

  it('tek başına gelen küçük takım merkezi bir dakikada yıkamaz', () => {
    const queue = new LocalCommandQueue();
    const sim = new Simulation(map, queue, { publish: () => {} }, 256, 3);
    const b = sim.base(0);
    const s = sim.addSquad('milis', 'Milis', b.x, b.z + 6, 0, -1);
    queue.push({ kind: 'move', squadIds: [s.id], x: b.x, z: b.z, faceX: 0, faceZ: -1 }, 1);
    for (let i = 0; i < 20 * 60; i++) sim.step();
    expect(sim.hq.hp[0]).toBeGreaterThan(HQ_MAX_HP * 0.3);
  });
});

it('merkez tehdit altındayken yapay zekâ uzaktaki takımı geri çağırır', () => {
  for (const faction of [0, 1]) {
    const sim = new Simulation(createLykosValley(), new LocalCommandQueue(), { publish: () => {} });
    const base = sim.base(faction);
    const defender = sim.addSquad(faction ? 'milis' : 'azap', 'Savunucu', 64, 67);
    sim.addSquad(faction ? 'azap' : 'milis', 'Baskın', base.x, base.z + (faction ? -6 : 6));
    const orders: Command[] = [];
    new SimpleAi(sim, faction, c => orders.push(c)).update();
    expect(orders.some(c => c.kind === 'move' && c.squadIds.includes(defender.id) &&
      Math.hypot(c.x - base.x, c.z - base.z) <= 3)).toBe(true);
  }
});
