import { describe, expect, it } from 'vitest';
import { createMap, isMapId } from '../src/sim/map';
import { setupStandardMatch } from '../src/sim/scenario';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';

describe('Haliç Kuşatması', () => {
  const map = createMap('halic');
  it('üç zafer sancağı iki merkeze eşit uzaklıkta, kaynaklar karşılıklı', () => {
    expect(isMapId('halic')).toBe(true);
    const flags = map.points.filter(p => p.kind === 'zafer');
    expect(flags).toHaveLength(3);
    for (const p of map.points) {
      expect(map.blocked[p.z * map.width + p.x]).toBe(0);
      const twin = map.points.find(q => q.x === p.x && q.z === map.depth - p.z);
      expect(twin?.kind).toBe(p.kind);
      if (p.kind === 'zafer') expect(p.z).toBe(map.depth / 2);
    }
  });

  it('başlangıç birlikleri sur dışında ve geçitler açık', () => {
    const sim = new Simulation(map, new LocalCommandQueue(), { publish() {} });
    setupStandardMatch(sim);
    expect(sim.squads).toHaveLength(6);
    for (const x of [68, 100, 132]) expect(map.blocked[165 * map.width + x]).toBe(0);
    for (const x of [48, 100, 152]) {
      for (const z of [34, 158]) expect(map.blocked[z * map.width + x]).toBe(0);
    }
  });

  it('ikmal kopunca ileri karakoldan dörtte bir gelir, bağlanınca tam gelir', () => {
    const sim = new Simulation(map, new LocalCommandQueue(), { publish() {} });
    const territory = sim.territory.state;
    const income = () => {
      for (let i = 0; i < 20; i++) sim.step();
      return sim.economy.factions[0].income.asker;
    };
    const base = income();
    territory[9].owner = 0;
    expect(income()).toBeCloseTo(base + 0.5);
    territory[6].owner = 0;
    expect(income()).toBeCloseTo(base + 2);
  });
});
