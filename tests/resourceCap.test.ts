import { describe, expect, it } from 'vitest';
import { RESOURCE_CAP } from '../src/sim/systems/economy';
import { createLykosValley } from '../src/sim/map';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';

describe('depo sınırı', () => {
  const make = () => new Simulation(createLykosValley(), new LocalCommandQueue(), { publish: () => {} }, 512, 3);

  it('gelir sınırda durur, toplanan istatistiği yalnız depoya gireni sayar', () => {
    const sim = make();
    const r = sim.economy.factions[0].resources;
    r.asker = RESOURCE_CAP.asker - 1;
    r.akce = RESOURCE_CAP.akce;
    for (let i = 0; i < 20 * 30; i++) sim.step();
    expect(r.asker).toBe(RESOURCE_CAP.asker);
    expect(r.akce).toBe(RESOURCE_CAP.akce);
    expect(r.barut).toBeLessThanOrEqual(RESOURCE_CAP.barut);
    expect(sim.world.stats.gathered[0].akce).toBe(0);
  });

  it('pazar depo doluyken reddeder, sınırı aşan kısmı vermez', () => {
    const sim = make();
    const r = sim.economy.factions[0].resources;
    r.akce = 500;
    r.barut = RESOURCE_CAP.barut;
    expect(sim.economy.trade(0, 'barut')).toEqual({ reason: 'depo dolu' });
    r.barut = RESOURCE_CAP.barut - 2;
    expect(sim.economy.trade(0, 'barut')).toEqual({ got: 2 });
    expect(r.barut).toBe(RESOURCE_CAP.barut);
  });

  it('iptal iadesi sınırı aşabilir (oyuncu kaynak kaybetmez)', () => {
    const sim = make();
    const f = sim.economy.factions[1];
    f.resources.asker = 1000;
    f.resources.akce = 500;
    expect(sim.economy.produce(sim.world, sim.squads, 1, 'skutatos')).toBeNull();
    f.resources.asker = RESOURCE_CAP.asker;
    sim.economy.cancel(1, 'skutatos');
    expect(f.resources.asker).toBe(RESOURCE_CAP.asker + 300);
  });
});
