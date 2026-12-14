import { describe, expect, it } from 'vitest';
import type { DomainEvent } from '../src/sim/events';
import { createLykosValley } from '../src/sim/map';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';

function setup() {
  const queue = new LocalCommandQueue();
  const events: DomainEvent[] = [];
  const sim = new Simulation(createLykosValley(), queue, { publish: (e) => events.push(e) });
  sim.addSquad('okcu', '1. Okçu', 40, 18);
  sim.addSquad('tufekci', 'Tüfekçi', 64, 18);
  sim.addSquad('okcu', '2. Okçu', 88, 18);
  return { queue, events, sim };
}

function run(sim: Simulation, ticks: number) {
  for (let i = 0; i < ticks; i++) sim.step();
}

describe('simülasyon', () => {
  it('takım dereyi geçip hedefe ulaşır ve olay yayınlanır', () => {
    const { queue, events, sim } = setup();
    // Hedef nehrin karşısında ama sur kulelerinin menzili (30 m) dışında
    queue.push({ kind: 'move', squadIds: [1], x: 62, z: 70, faceX: 0, faceZ: 1 }, 1);
    run(sim, 20 * 60);
    expect(events.some((e) => e.kind === 'TakimEmirAldi' && e.squadId === 1)).toBe(true);
    expect(events.some((e) => e.kind === 'TakimHedefeUlasti' && e.squadId === 1)).toBe(true);
    for (const m of sim.squads[1].members) {
      expect(Math.hypot(sim.world.posX[m] - 62, sim.world.posZ[m] - 70)).toBeLessThan(5);
    }
  });

  it('askerler hiçbir zaman engelli hücreye girmez', () => {
    const { queue, sim } = setup();
    queue.push({ kind: 'move', squadIds: [0, 1, 2], x: 62, z: 110, faceX: 0, faceZ: 1 }, 1);
    for (let i = 0; i < 20 * 50; i++) {
      sim.step();
      for (let e = 0; e < sim.world.count; e++) {
        if (sim.world.onWall[e] >= 0) continue; // sur üstündeki asker
        const gx = Math.floor(sim.world.posX[e]);
        const gz = Math.floor(sim.world.posZ[e]);
        expect(sim.map.blocked[gz * sim.map.width + gx]).toBe(0);
      }
    }
  });

  it('aynı komutlar aynı durumu üretir (determinizm)', () => {
    const a = setup();
    const b = setup();
    for (const s of [a, b]) {
      s.queue.push({ kind: 'move', squadIds: [0, 2], x: 70, z: 80, faceX: 1, faceZ: 1 }, 5);
      s.queue.push({ kind: 'move', squadIds: [1], x: 30, z: 40, faceX: 0, faceZ: 0 }, 40);
      s.queue.push({ kind: 'stop', squadIds: [0] }, 300);
      run(s.sim, 600);
    }
    expect(a.sim.stateHash()).toBe(b.sim.stateHash());
    expect(a.sim.tick).toBe(600);
  });
});

it('üç köprüde de takımın tüm üyeleri iki yönde karşı kıyıya ulaşır', () => {
  const map = createLykosValley();
  for (const b of map.features) {
    if (b.kind !== 'bridge') continue;
    const x = (b.minX + b.maxX) / 2;
    for (const dir of [-1, 1]) {
      const queue = new LocalCommandQueue();
      const sim = new Simulation(map, queue, { publish: () => {} });
      const start = dir > 0 ? b.minZ - 5 : b.maxZ + 5;
      const goal = dir > 0 ? b.maxZ + 5 : b.minZ - 5;
      const squad = sim.addSquad(dir > 0 ? 'azap' : 'milis', 'Geçiş', x, start, 0, dir);
      queue.push({ kind: 'move', squadIds: [squad.id], x, z: goal, faceX: 0, faceZ: dir }, 1);
      run(sim, 20 * 20);
      for (const e of squad.members) {
        expect(Math.hypot(sim.world.posX[e] - x, sim.world.posZ[e] - goal)).toBeLessThan(5);
      }
    }
  }
});
