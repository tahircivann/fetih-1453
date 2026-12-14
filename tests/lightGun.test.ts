import { describe, expect, it } from 'vitest';
import type { DomainEvent } from '../src/sim/events';
import { createLykosValley } from '../src/sim/map';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';
import type { Squad } from '../src/sim/squad';

const map = createLykosValley();
const hpSum = (sim: Simulation, s: Squad) => s.members.reduce((a, e) => a + (sim.world.alive[e] ? sim.world.hp[e] : 0), 0);

describe('Bizans hafif topu', () => {
  it('hareket bitince iki saniyede kurulur', () => {
    const queue = new LocalCommandQueue();
    const sim = new Simulation(map, queue, { publish: () => {} }, 512, 3);
    const gun = sim.addSquad('hafifTop', 'Top', 64, 75, 0, -1);
    expect(sim.siege.isSettingUp(gun.id)).toBe(false);
    queue.push({ kind: 'move', squadIds: [gun.id], x: 64, z: 70, faceX: 0, faceZ: -1 }, 1);
    for (let i = 0; i < 200 && !gun.moving; i++) sim.step();
    expect(gun.moving).toBe(true);
    for (let i = 0; i < 400 && gun.moving; i++) sim.step();
    expect(gun.moving).toBe(false);
    for (let i = 0; i < 39; i++) sim.step();
    expect(sim.siege.isSettingUp(gun.id)).toBe(true);
    sim.step();
    expect(sim.siege.isSettingUp(gun.id)).toBe(false);
  });

  it('yaklaşan piyadeye saçma atar: birden çok askere alan hasarı ve moral baskısı', () => {
    const queue = new LocalCommandQueue();
    const events: DomainEvent[] = [];
    const sim = new Simulation(map, queue, { publish: (e) => events.push(e) }, 512, 3);
    const gun = sim.addSquad('hafifTop', 'Top', 64, 75, 0, -1);
    const foe = sim.addSquad('yeniceri', 'Yeniçeri', 64, 52, 0, 1);
    const hp0 = hpSum(sim, foe);
    for (let i = 0; i < 20 * 12; i++) sim.step();
    expect(events.some((e) => e.kind === 'TopAtesi' && e.squadId === gun.id)).toBe(true);
    const hurt = foe.members.filter((e) => sim.world.hp[e] < 110 || !sim.world.alive[e]).length;
    expect(hurt).toBeGreaterThanOrEqual(2);
    expect(hpSum(sim, foe)).toBeLessThan(hp0);
    expect(foe.morale).toBeLessThan(100);
  });

  it('bayrak alamaz ve sura Şahi Topu’ndan çok daha az hasar verir', () => {
    const queue = new LocalCommandQueue();
    const sim = new Simulation(map, queue, { publish: () => {} }, 512, 3);
    const s = sim.addSquad('hafifTop', 'Top', 60, 36, 0, 1);
    expect(s.type.capture).toBe(0);
    expect(s.type.siege!.wallDamage).toBeLessThan(120);
  });
});

describe('Osmanlı Şakaloz', () => {
  it('Hafif Top’tan hareketli, ucuz ve çabuk; alanı dar, canı az; bayrak alamaz', async () => {
    const { UNIT_TYPES } = await import('../src/sim/content/units');
    const s = UNIT_TYPES.sakaloz;
    const h = UNIT_TYPES.hafifTop;
    expect(s.faction).toBe(0);
    expect(s.speed).toBeGreaterThan(h.speed);
    expect(s.buildTicks).toBe(20 * 25);
    expect(s.cost.akce + s.cost.asker + s.cost.barut).toBeLessThan(h.cost.akce + h.cost.asker + h.cost.barut);
    expect(s.siege.splashRadius * s.siege.splashDamage).toBeLessThan(h.siege.splashRadius * h.siege.splashDamage);
    expect(s.hp).toBeLessThan(h.hp);
    expect(s.capture).toBe(0);
  });

  it('yaklaşan piyadeye saçma atar', () => {
    const queue = new LocalCommandQueue();
    const events: DomainEvent[] = [];
    const sim = new Simulation(map, queue, { publish: (e) => events.push(e) }, 512, 3);
    const gun = sim.addSquad('sakaloz', 'Şakaloz', 64, 52, 0, 1);
    const foe = sim.addSquad('milis', 'Milis', 64, 75, 0, -1);
    const hp0 = hpSum(sim, foe);
    for (let i = 0; i < 20 * 12; i++) sim.step();
    expect(events.some((e) => e.kind === 'TopAtesi' && e.squadId === gun.id)).toBe(true);
    expect(hpSum(sim, foe)).toBeLessThan(hp0);
  });
});
