import { describe, it, expect } from 'vitest';
import { createFront } from '../src/sim/fronts';
import { afterBattle, frontAt } from '../src/sim/campaign';
import { setupStandardMatch } from '../src/sim/scenario';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';
import { isBlocked } from '../src/sim/map';
import { isReachable } from '../src/sim/nav/flowfield';
import { SimpleAi } from '../src/ai/simpleAi';
import { roadSegments } from '../src/render/ground';

it('cephe ilerler, denge sağlanınca vadiye döner, ikinci galibiyette seri biter', () => {
  expect(frontAt([])).toBe('valley');
  expect(afterBattle([], 0).next).toBe('city');
  expect(afterBattle([], 1).next).toBe('field');
  for (const first of [0, 1] as const) {
    expect(afterBattle([first], first).next).toBeNull();
    const tie = afterBattle([first], 1 - first);
    expect(tie.next).toBe('valley');
    for (const winner of [0, 1]) {
      const finish = afterBattle(tie.results, winner);
      expect(finish.points[winner]).toBe(2);
      expect(finish.next).toBeNull();
    }
  }
});

describe.each(['city', 'field'] as const)('%s', (front) => {
  const map = createFront(front);
  it('sancaklar erişilebilir, başlangıçlar ve engeller simetrik', () => {
    const sim = new Simulation(map, new LocalCommandQueue(), { publish() {} });
    setupStandardMatch(sim);
    const flow = sim.flow.get(64, 8);
    expect(map.blocked).toEqual(map.blocked.slice().reverse());
    expect(map.points.filter((p) => p.kind === 'zafer')).toHaveLength(3);
    for (const p of map.points) {
      expect(isReachable(flow, map, p.x, p.z), p.name).toBe(true);
      expect(map.points.some((q) => q.x === 128 - p.x && q.z === 128 - p.z && q.kind === p.kind)).toBe(true);
      for (const link of p.links) expect(map.points[link].links).toContain(p.id);
    }
    // Takımın merkezi engelde kalırsa tek tek üyeler yürüyebilir hücrelerde olsa bile
    // yapay zekâ ilk sancağa rota bulamaz.
    for (const s of sim.squads) {
      const mean = (coords: Float32Array | Float64Array) => s.members.reduce((sum, e) => sum + coords[e], 0) / s.members.length;
      expect(isReachable(flow, map, mean(sim.world.posX), mean(sim.world.posZ)), s.name).toBe(true);
    }
    const orders = new LocalCommandQueue();
    for (const f of [0, 1]) new SimpleAi(sim, f, (c) => orders.push(c, 1)).update();
    const marching = orders.drain(1).flatMap((c) => (c.kind === 'move' ? c.squadIds : []));
    expect(new Set(marching)).toEqual(new Set(sim.squads.map((s) => s.id)));
    for (const s of sim.squads)
      for (const e of s.members) expect(isBlocked(map, sim.world.posX[e], sim.world.posZ[e]), s.name).toBe(false);
  });
  it('yol eksenleri engellerin dışında kalır', () => {
    const hits = [];
    for (const { ax, az, bx, bz } of roadSegments(map)) {
      for (let i = 0; i <= 100; i++) {
        const x = ax + ((bx - ax) * i) / 100,
          z = az + ((bz - az) * i) / 100;
        if (x >= 0 && z >= 0 && x < 128 && z < 128 && isBlocked(map, x, z)) {
          hits.push([x, z]);
          break;
        }
      }
    }
    expect(hits).toEqual([]);
  });
  it('iki ordu da ilerler ve savaş sonuçlanır', () => {
    const q = new LocalCommandQueue();
    const taken = [0, 0];
    const sim = new Simulation(map, q, {
      publish(e) {
        if (e.kind === 'NoktaElegecti') taken[e.faction]++;
      },
    });
    setupStandardMatch(sim);
    const ai = [0, 1].map((f) => new SimpleAi(sim, f, (c) => q.push(c, sim.tick + 1)));
    while (sim.winner < 0 && sim.tick < 20 * 60 * 45) {
      for (const a of ai) a.update();
      sim.step();
    }
    expect(sim.winner).toBeGreaterThanOrEqual(0);
    expect(Math.min(...taken)).toBeGreaterThan(2);
  }, 60000);
});
