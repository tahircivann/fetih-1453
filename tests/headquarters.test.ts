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
  const squads = attackers.map((t, i) => sim.addSquad(t, t, b.x + ((i % 3) - 1) * 4, b.z + dir * (6 + Math.floor(i / 3) * 4), 0, -dir));
  for (const s of squads) queue.push({ kind: 'move', squadIds: [s.id], x: b.x, z: b.z, faceX: 0, faceZ: -dir }, 1);
  let t = 0;
  while (sim.winner < 0 && t++ < 20 * 180) sim.step();
  return { sim, events, sec: t / 20 };
}

describe('merkez binası', () => {
  it('Osmanlı merkezi, dibine gelen Bizans ordusuyla yıkılır', () => {
    const { sim, events, sec } = siegeHq(0, ['skutatos', 'milis', 'milis', 'toksotes', 'toksotes']);
    expect(sim.hq.hp[0]).toBe(0);
    expect(events.some((e) => e.kind === 'MerkezYikildi' && e.faction === 0)).toBe(true);
    expect(sim.winner).toBe(1);
    expect(sec).toBeGreaterThan(20);
  });

  it('Bizans merkezi, şehre girmiş Osmanlı ordusuyla yıkılır', () => {
    const { sim, events, sec } = siegeHq(1, ['yeniceri', 'azap', 'azap', 'okcu', 'okcu']);
    expect(sim.hq.hp[1]).toBe(0);
    expect(events.some((e) => e.kind === 'MerkezYikildi' && e.faction === 1)).toBe(true);
    expect(sim.winner).toBe(0);
    expect(sec).toBeGreaterThan(20);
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
