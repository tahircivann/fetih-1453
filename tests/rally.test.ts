import { describe, expect, it } from 'vitest';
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

/** Bir sonraki üretilen takımın hedefi. */
function produceAndGoal(sim: Simulation, queue: LocalCommandQueue, faction: number) {
  sim.economy.factions[faction].resources = { asker: 1000, akce: 500, barut: 100 };
  const before = sim.squads.length;
  queue.push({ kind: 'produce', faction, unitType: faction === 0 ? 'azap' : 'milis' }, sim.tick + 1);
  for (let i = 0; i < 20 * 40 && sim.squads.length === before; i++) sim.step();
  const s = sim.squads[sim.squads.length - 1];
  expect(sim.squads.length).toBe(before + 1);
  return { x: s.goalX, z: s.goalZ };
}

describe('toplanma noktası', () => {
  it('üretilen takım toplanma noktasına yürür; kaldırılınca üssün önüne döner', () => {
    const { sim, queue } = newSim();
    const base = sim.base(0);
    const rx = base.x + 25;
    const rz = base.z + 30;
    queue.push({ kind: 'rally', faction: 0, x: rx, z: rz }, 1);
    sim.step();
    expect(sim.rally[0]).toEqual({ x: rx, z: rz });
    const g = produceAndGoal(sim, queue, 0);
    expect(Math.hypot(g.x - rx, g.z - rz)).toBeLessThan(9);

    queue.push({ kind: 'rally', faction: 0, x: 0, z: 0, clear: true }, sim.tick + 1);
    sim.step();
    expect(sim.rally[0]).toBeNull();
    const g2 = produceAndGoal(sim, queue, 0);
    expect(Math.hypot(g2.x - base.x, g2.z - (base.z + 12))).toBeLessThan(9);
  });

  it('üssün dibine konan nokta kalkar; rakibin noktası etkilenmez', () => {
    const { sim, queue } = newSim();
    const b1 = sim.base(1);
    queue.push({ kind: 'rally', faction: 1, x: b1.x + 20, z: b1.z - 20 }, 1);
    queue.push({ kind: 'rally', faction: 0, x: sim.base(0).x + 2, z: sim.base(0).z + 2 }, 1);
    sim.step();
    expect(sim.rally[0]).toBeNull();
    expect(sim.rally[1]).not.toBeNull();
  });
});
