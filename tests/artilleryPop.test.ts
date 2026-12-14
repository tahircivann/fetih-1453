import { describe, expect, it } from 'vitest';
import { popCost, squadPop, UNIT_TYPES } from '../src/sim/content/units';
import { createLykosValley } from '../src/sim/map';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';

describe('topçu nüfusu', () => {
  it('toplar mürettebatından fazla nüfus tutar; karşılık toplar eşit', () => {
    expect(popCost(UNIT_TYPES.sahi)).toBe(8);
    expect(popCost(UNIT_TYPES.manganon)).toBe(8);
    expect(popCost(UNIT_TYPES.hafifTop)).toBe(6);
    expect(popCost(UNIT_TYPES.sakaloz)).toBe(6);
    expect(popCost(UNIT_TYPES.azap)).toBe(UNIT_TYPES.azap.size);
    // Mürettebat azaldıkça yer açılır
    expect(squadPop(UNIT_TYPES.hafifTop, 2)).toBe(4);
    expect(squadPop(UNIT_TYPES.hafifTop, 0)).toBe(0);
  });

  it('nüfus hesabı ve sınır topun nüfus değerini kullanır', () => {
    const sim = new Simulation(createLykosValley(), new LocalCommandQueue(), { publish: () => {} }, 512, 3);
    const before = sim.economy.population(sim.world, sim.squads, 1);
    sim.addSquad('hafifTop', 'Top', 64, 120, 0, -1);
    expect(sim.economy.population(sim.world, sim.squads, 1) - before).toBe(6);
  });
});
