import { describe, expect, it } from 'vitest';
import { SimpleAi } from '../src/ai/simpleAi';
import type { DomainEvent } from '../src/sim/events';
import { createLykosValley } from '../src/sim/map';
import { setupStandardMatch } from '../src/sim/scenario';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';

describe('tam maç (yapay zeka × yapay zeka)', () => {
  it('maç ilerler: noktalar el değiştirir, savaş olur ve 5–40 dakikada zafer sayacı ya da merkez yıkımıyla biter', () => {
    const queue = new LocalCommandQueue();
    const events: DomainEvent[] = [];
    const sim = new Simulation(createLykosValley(), queue, { publish: (e) => events.push(e) });
    setupStandardMatch(sim);
    const ais = [0, 1].map((f) => new SimpleAi(sim, f, (c) => queue.push(c, sim.tick + 1)));
    const maxTicks = 20 * 60 * 45;
    while (sim.winner < 0 && sim.tick < maxTicks) {
      for (const ai of ais) ai.update();
      sim.step();
    }
    const count = (k: DomainEvent['kind']) => events.filter((e) => e.kind === k).length;
    console.log(
      `süre ${(sim.tick / 20 / 60).toFixed(1)} dk · kazanan ${sim.winner} · sayaç ${sim.territory.victory} · ` +
        `ele geçirme ${count('NoktaElegecti')} · ölen ${count('AskerOldu')} · bozgun ${count('TakimBozgunaUgradi')} · takım ${sim.squads.length} · top atışı ${count('TopAtesi')} · gedik ${count('SurYikildi')}`,
    );
    expect(count('NoktaElegecti')).toBeGreaterThan(6);
    expect(count('AskerOldu')).toBeGreaterThan(10);
    expect(sim.winner).toBeGreaterThanOrEqual(0);
    expect(events.some((e) => e.kind === 'MacBitti' && (e.reason === 'zafer' || e.reason === 'merkez'))).toBe(true);
    expect(sim.tick / 1200).toBeGreaterThan(5);
    expect(sim.tick / 1200).toBeLessThan(40);
    // İstatistik eksiksiz: her ölüm bir kaynağa yazılır; bir tarafın kaybı karşı tarafın öldürmesine eşittir
    const st = sim.world.stats;
    const sum = (f: number, k: 'kills' | 'losses') => [...st.units[f].values()].reduce((n, u) => n + u[k], 0);
    expect(sum(0, 'losses') + sum(1, 'losses')).toBe(count('AskerOldu'));
    expect(sum(1, 'kills')).toBe(sum(0, 'losses'));
    expect(sum(0, 'kills')).toBe(sum(1, 'losses'));
    expect(st.gathered[0].asker).toBeGreaterThan(0);
  }, 120000);
});
