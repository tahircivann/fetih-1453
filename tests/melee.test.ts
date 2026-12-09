import { BASE_INCOME } from '../src/sim/systems/economy';
import { describe, expect, it } from 'vitest';
import type { DomainEvent } from '../src/sim/events';
import { createLykosValley } from '../src/sim/map';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';
import { isEngaged } from '../src/sim/systems/melee';

const map = createLykosValley();

function newSim(seed = 11) {
  const queue = new LocalCommandQueue();
  const events: DomainEvent[] = [];
  const sim = new Simulation(map, queue, { publish: (e) => events.push(e) }, 512, seed);
  return { sim, queue, events };
}
const alive = (sim: Simulation, id: number) => sim.squads[id].members.filter((e) => sim.world.alive[e]).length;

describe('yakın dövüş', () => {
  it('azaplar okçulara hücum eder, göğüs göğüse dövüşür ve kayıp verdirir', () => {
    const { sim, queue, events } = newSim();
    const azap = sim.addSquad('azap', 'Azap', 64, 12);
    const archers = sim.addSquad('toksotes', 'Toksotes', 64, 40, 0, -1);
    queue.push({ kind: 'attack', squadIds: [azap.id], targetId: archers.id }, 1);
    let engagedTick = -1;
    for (let i = 0; i < 20 * 40; i++) {
      sim.step();
      if (engagedTick < 0 && archers.members.some((e) => sim.world.meleeTarget[e] >= 0)) engagedTick = sim.tick;
    }
    expect(engagedTick).toBeGreaterThan(0);
    expect(events.some((e) => e.kind === 'TakimHucumEtti' && e.squadId === azap.id)).toBe(true);
    expect(events.filter((e) => e.kind === 'AskerOldu' && e.squadId === archers.id).length).toBeGreaterThan(0);
  });

  it('göğüs göğüse dövüşen okçu ateş etmez', () => {
    const { sim, queue } = newSim();
    const azap = sim.addSquad('azap', 'Azap', 64, 30);
    const archers = sim.addSquad('toksotes', 'Toksotes', 64, 36, 0, -1);
    queue.push({ kind: 'attack', squadIds: [azap.id], targetId: archers.id }, 1);
    let lockedTicks = 0;
    let shotsWhileLocked = 0;
    for (let i = 0; i < 20 * 20; i++) {
      const locked = archers.members.filter((e) => sim.world.alive[e] && isEngaged(sim.world, e));
      sim.step();
      lockedTicks += locked.length;
      shotsWhileLocked += sim.combat.projectiles.filter((p) => p.fireTick === sim.tick && locked.includes(p.shooter)).length;
    }
    expect(lockedTicks).toBeGreaterThan(0);
    expect(shotsWhileLocked).toBe(0);
  });

  it('yeniçeri kılıç ortası şehir milisini yener', () => {
    const { sim, queue } = newSim();
    const jan = sim.addSquad('yeniceri', 'Yeniçeri', 64, 30);
    const mil = sim.addSquad('milis', 'Milis', 64, 44, 0, -1);
    queue.push({ kind: 'attack', squadIds: [jan.id], targetId: mil.id }, 1);
    for (let i = 0; i < 20 * 60 && !mil.destroyed && mil.moraleState !== 'bozgun'; i++) sim.step();
    expect(mil.destroyed || mil.moraleState === 'bozgun').toBe(true);
    expect(alive(sim, jan.id)).toBeGreaterThanOrEqual(4);
  });

  it('boşta duran yakın dövüş takımı yakına gelen düşmana kendiliğinden saldırır', () => {
    const { sim } = newSim();
    const azap = sim.addSquad('azap', 'Azap', 64, 30);
    sim.addSquad('milis', 'Milis', 64, 39, 0, -1);
    for (let i = 0; i < 20 * 3; i++) sim.step();
    expect(azap.members.some((e) => sim.world.meleeTarget[e] >= 0)).toBe(true);
  });

  it('yakın dövüşle birlikte determinizm korunur', () => {
    const run = () => {
      const { sim, queue } = newSim(5);
      sim.addSquad('azap', 'A', 60, 20);
      sim.addSquad('okcu', 'O', 70, 16);
      sim.addSquad('skutatos', 'S', 62, 44, 0, -1);
      sim.addSquad('toksotes', 'T', 72, 48, 0, -1);
      queue.push({ kind: 'attack', squadIds: [0], targetId: 2 }, 2);
      for (let i = 0; i < 20 * 40; i++) sim.step();
      return sim.stateHash();
    };
    expect(run()).toBe(run());
  });
});

describe('kayıp tamamlama', () => {
  it('dost bölgedeki eksik takım asker kaynağı harcayarak tam kadroya ulaşır', () => {
    const { sim, queue, events } = newSim();
    const base = sim.base(0);
    const sq = sim.addSquad('okcu', 'Okçu', base.x, base.z + 6);
    sim.addSquad('toksotes', 'B', 62, 112, 0, -1);
    for (const e of sq.members.slice(0, 3)) {
      sim.world.alive[e] = 0;
      sim.world.hp[e] = 0;
    }
    const before = sim.economy.factions[0].resources.asker;
    queue.push({ kind: 'reinforce', squadIds: [sq.id] }, 1);
    for (let i = 0; i < 20 * 12; i++) sim.step();
    expect(alive(sim, sq.id)).toBe(6);
    expect(events.filter((e) => e.kind === 'TakviyeGeldi').length).toBe(3);
    const cost = Math.ceil((200 / 6) * 1.1) * 3;
    // Gelir de eklendiği için en az maliyet kadar düşmüş olmamalı; harcanan = maliyet
    expect(sim.economy.factions[0].resources.asker).toBeLessThan(before - cost + BASE_INCOME[0].asker * 12 + 1);
  });

  it('dost noktadan uzaktaki takım tamamlanamaz', () => {
    const { sim, queue, events } = newSim();
    const sq = sim.addSquad('okcu', 'Okçu', 64, 70);
    sim.world.alive[sq.members[0]] = 0;
    queue.push({ kind: 'reinforce', squadIds: [sq.id] }, 1);
    sim.step();
    expect(events.some((e) => e.kind === 'TakviyeReddedildi' && e.reason === 'dost noktadan uzak')).toBe(true);
  });
});
