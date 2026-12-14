import { describe, expect, it } from 'vitest';
import { createLykosValley } from '../src/sim/map';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';
import { earnExperience, loseMorale, veteranRank } from '../src/sim/squad';

function setup() {
  const queue = new LocalCommandQueue();
  const sim = new Simulation(createLykosValley(), queue, { publish: () => {} });
  const point = sim.map.points.find((p) => p.name === 'Çiftlik')!;
  const squad = sim.addSquad('azap', 'Azap', point.x, point.z);
  return { sim, queue, squad };
}

describe('takım tecrübesi', () => {
  it('sancak bir kez puan verir, boşta beklemek tecrübe kazandırmaz', () => {
    const { sim, squad } = setup();
    for (let i = 0; i < 600; i++) sim.step();
    expect(squad.experience).toBe(8);
    squad.lastSuppressedTick = sim.tick + 1;
    for (let i = 0; i < 20; i++) sim.step();
    expect(squad.experience).toBe(9);
  });

  it('rütbeler moral toparlanmasını, takviye maliyetini ve moral direncini etkiler', () => {
    const { sim, queue, squad } = setup();
    expect(sim.reinforceCost(squad)).toBe(18);
    squad.morale = 60;
    earnExperience(squad, 20);
    sim.step();
    expect(squad.morale).toBeCloseTo(60.24);
    earnExperience(squad, 30);
    expect(sim.reinforceCost(squad)).toBe(15);
    for (let i = 0; i < 240; i++) sim.step();
    sim.world.alive[squad.members[0]] = 0;
    queue.push({ kind: 'reinforce', squadIds: [squad.id] }, sim.tick + 1);
    for (let i = 0; i < 70; i++) sim.step();
    expect(squad.members.filter((e) => sim.world.alive[e])).toHaveLength(7);
    expect(veteranRank(squad)).toBe(2);
    earnExperience(squad, 100);
    expect(squad.experience).toBe(90);
    const before = squad.morale;
    loseMorale(squad, 20);
    expect(squad.morale).toBeCloseTo(before - 17);
  });
});
