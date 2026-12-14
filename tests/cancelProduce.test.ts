import { describe, expect, it } from 'vitest';
import { UNIT_TYPES } from '../src/sim/content/units';
import type { DomainEvent } from '../src/sim/events';
import { createLykosValley } from '../src/sim/map';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';

const map = createLykosValley();
function newSim() {
  const queue = new LocalCommandQueue();
  const events: DomainEvent[] = [];
  const sim = new Simulation(map, queue, { publish: (e) => events.push(e) }, 512, 3);
  return { sim, queue, events };
}

describe('üretim iptali', () => {
  it('kuyruktaki son birimi çıkarır ve bedelini tam geri verir', () => {
    const { sim, queue, events } = newSim();
    const f = sim.economy.factions[0];
    f.resources = { asker: 1000, akce: 500, barut: 100 };
    queue.push({ kind: 'produce', faction: 0, unitType: 'okcu' }, 1);
    queue.push({ kind: 'produce', faction: 0, unitType: 'azap' }, 1);
    queue.push({ kind: 'produce', faction: 0, unitType: 'okcu' }, 1);
    sim.step();
    sim.step();
    expect(f.queue.map((q) => q.unitType)).toEqual(['okcu', 'azap', 'okcu']);
    const before = { ...f.resources };
    queue.push({ kind: 'cancelProduce', faction: 0, unitType: 'okcu' }, 3);
    sim.step();
    sim.step();
    // Sondaki okçu çıktı, baştaki (üretilmekte olan) yerinde
    expect(f.queue.map((q) => q.unitType)).toEqual(['okcu', 'azap']);
    const c = UNIT_TYPES.okcu.cost;
    expect(f.resources).toEqual({ asker: before.asker + c.asker, akce: before.akce + c.akce, barut: before.barut + c.barut });
    expect(events.some((e) => e.kind === 'UretimIptalEdildi' && e.unitType === 'okcu')).toBe(true);
  });

  it('kuyrukta olmayan birim ya da rakibin kuyruğu için hiçbir şey yapmaz', () => {
    const { sim, queue, events } = newSim();
    const f = sim.economy.factions[0];
    queue.push({ kind: 'produce', faction: 0, unitType: 'azap' }, 1);
    sim.step();
    sim.step();
    const before = { ...f.resources };
    queue.push({ kind: 'cancelProduce', faction: 0, unitType: 'okcu' }, 3);
    queue.push({ kind: 'cancelProduce', faction: 1, unitType: 'azap' }, 3);
    sim.step();
    sim.step();
    expect(f.queue).toHaveLength(1);
    expect(f.resources).toEqual(before);
    expect(events.some((e) => e.kind === 'UretimIptalEdildi')).toBe(false);
  });
});
