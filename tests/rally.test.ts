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
  it('üretilen takım toplanma noktasına yürür; kaldırılınca çıkış alanına döner', () => {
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
    const exit = base.forwardExit!;
    expect(Math.hypot(g2.x - exit.x, g2.z - (exit.z + 2))).toBeLessThan(9);
  });

  it('ileri çıkış işgal edilince yeni takım merkezin yanında doğar', () => {
    const { sim, queue } = newSim();
    const base = sim.base(0);
    const exit = base.forwardExit!;
    sim.addSquad('milis', 'Rakip', exit.x, exit.z + 7);
    produceAndGoal(sim, queue, 0);
    const squad = sim.squads[1];
    expect(Math.abs(sim.world.posZ[squad.members[0]] - base.z)).toBeLessThan(6);
  });

  it('ileri çıkış açık olsa da merkez tehlikedeyse yeni takım otağda doğar', () => {
    const { sim, queue } = newSim();
    const base = sim.base(0);
    sim.addSquad('skutatos', 'Rakip', base.x + 7, base.z);
    produceAndGoal(sim, queue, 0);
    expect(Math.abs(sim.world.posZ[sim.squads[1].members[0]] - base.z)).toBeLessThan(6);
  });

  it('üretimden sonra üç köprünün de alınma süresi en fazla yarım saniye farklıdır', () => {
    for (const p of map.points.filter((p) => p.kind === 'zafer')) {
      const elapsed = [0, 1].map((side) => {
        const { sim, queue } = newSim();
        produceAndGoal(sim, queue, side);
        const start = sim.tick;
        queue.push({ kind: 'move', squadIds: [0], x: p.x, z: p.z, faceX: 0, faceZ: side ? -1 : 1 }, start + 1);
        while (sim.tick < start + 800 && sim.territory.state[p.id].owner !== side) sim.step();
        expect(sim.territory.state[p.id].owner).toBe(side);
        return sim.tick - start;
      });
      expect(Math.abs(elapsed[0] - elapsed[1])).toBeLessThanOrEqual(10);
    }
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
