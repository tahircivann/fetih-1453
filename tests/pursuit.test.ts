import { describe, expect, it } from 'vitest';
import { createLykosValley } from '../src/sim/map';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';
import type { Squad } from '../src/sim/squad';
import type { UnitTypeId } from '../src/sim/content/units';

const map = createLykosValley();

function newSim() {
  const queue = new LocalCommandQueue();
  const sim = new Simulation(map, queue, { publish: () => {} }, 512, 5);
  return { sim, queue };
}
const centroid = (sim: Simulation, s: Squad): [number, number] => {
  let x = 0, z = 0, n = 0;
  for (const e of s.members) if (sim.world.alive[e]) { x += sim.world.posX[e]; z += sim.world.posZ[e]; n++; }
  return [x / n, z / n];
};

/** Saldırı emri verilen takım, hedefi bozguna uğrayınca kovalamaz: olduğu yerde durur. */
function pursuitAfterRout(attacker: UnitTypeId, gap: number) {
  const { sim, queue } = newSim();
  const a = sim.addSquad(attacker, 'Saldıran', 64, 40, 0, 1);
  const t = sim.addSquad('milis', 'Hedef', 64, 40 + gap, 0, -1);
  queue.push({ kind: 'attack', squadIds: [a.id], targetId: t.id }, 1);
  for (let i = 0; i < 20 * 3; i++) sim.step();
  expect(a.attackTarget).toBe(t.id);
  // Hedefin morali çöker: kaçmaya başlar
  t.morale = 0;
  for (let i = 0; i < 20 * 2; i++) sim.step();
  expect(t.moraleState).toBe('bozgun');
  const [x0, z0] = centroid(sim, a);
  for (let i = 0; i < 20 * 10; i++) sim.step();
  const [x1, z1] = centroid(sim, a);
  return { a, moved: Math.hypot(x1 - x0, z1 - z0) };
}

describe('bozgundakileri kovalamama', () => {
  it('yakın dövüş takımı kaçan hedefin peşine düşmez', () => {
    const { a, moved } = pursuitAfterRout('yeniceri', 30);
    expect(a.attackTarget).toBe(-1);
    expect(moved).toBeLessThan(6);
  });

  it('menzilli takım kaçan hedefe yaklaşmak için yürümez', () => {
    const { a, moved } = pursuitAfterRout('okcu', 70);
    expect(a.attackTarget).toBe(-1);
    expect(a.moving).toBe(false);
    expect(moved).toBeLessThan(6);
  });
});
