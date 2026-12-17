import { supplyCuts } from '../src/sim/supply';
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

  it('ikmal kesme hesabında yan yolu ve sancağın kendisini dışarıda tutar', () => {
    const sim = new Simulation(map, new LocalCommandQueue(), { publish() {} });
    for (const id of [5, 8, 2]) Object.assign(sim.territory.state[id], { owner: 0, progress: 100 });
    sim.step();
    expect(supplyCuts(sim.territory, 1).get(5)).toBe(2);
    expect(supplyCuts(sim.territory, 1).has(2)).toBe(false);
    for (const id of [6, 9, 3]) Object.assign(sim.territory.state[id], { owner: 0, progress: 100 });
    sim.step();
    expect(supplyCuts(sim.territory, 1).has(5)).toBe(false);
  });
});
