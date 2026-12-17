import { describe, expect, it } from 'vitest';
import type { DomainEvent } from '../src/sim/events';
import { Cover, coverAgainst, createLykosValley, hasLineOfSight } from '../src/sim/map';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';

const map = createLykosValley();

function newSim(seed = 7) {
  const queue = new LocalCommandQueue();
  const events: DomainEvent[] = [];
  const sim = new Simulation(map, queue, { publish: (e) => events.push(e) }, 256, seed);
  return { sim, queue, events };
}

function hpOf(sim: Simulation, squadId: number) {
  return sim.squads[squadId].members.reduce((a, e) => a + Math.max(0, sim.world.hp[e]), 0);
}

describe('örtü ve görüş', () => {
  it('alçak duvarın arkası, duvarın öbür yanından gelen ateşe karşı ağır örtüdür', () => {
    // Ev kalıntısı duvarı: x 44–52, z = 30. Kuzeyindeki hücre güneyden gelen ateşe karşı korunur.
    expect(coverAgainst(map, 48.5, 31.5, 48.5, 5)).toBe(Cover.Agir);
    // Arkadan (kuzeyden) gelen ateşe karşı korumaz
    expect(coverAgainst(map, 48.5, 31.5, 48.5, 55)).toBe(Cover.Yok);
  });

  it('bağ çiti hafif örtüdür', () => {
    expect(coverAgainst(map, 30.5, 39.5, 30.5, 10)).toBe(Cover.Hafif);
  });

  it('yüksek sur görüşü keser, alçak duvar kesmez', () => {
    expect(hasLineOfSight(map, 30, 95, 30, 108)).toBe(false);
    expect(hasLineOfSight(map, 48.5, 25, 48.5, 36)).toBe(true);
  });
});

describe('savaş ve moral', () => {
  it('örtüdeki takım açıktaki takımdan çok daha az hasar alır', () => {
    // Aynı saldırı, iki farklı savunma: biri alçak duvarın arkasında, biri açıkta
    const covered = newSim();
    covered.sim.addSquad('okcu', 'Okçu', 48, 8);
    covered.sim.addSquad('arbaletli', 'Arbalet', 48, 31.5, 0, -1);
    // Örtü arama: tüm askerler duvarın dibine yerleşir
    for (const s of covered.sim.squads[1].members) {
      expect(coverAgainst(map, covered.sim.world.posX[s], covered.sim.world.posZ[s], 48, 8)).toBe(Cover.Agir);
    }

    const open = newSim();
    open.sim.addSquad('okcu', 'Okçu', 64, 8);
    open.sim.addSquad('arbaletli', 'Arbalet', 64, 31.5, 0, -1);
    for (const s of open.sim.squads[1].members) {
      expect(coverAgainst(map, open.sim.world.posX[s], open.sim.world.posZ[s], 64, 8)).toBe(Cover.Yok);
    }

    for (let i = 0; i < 20 * 30; i++) {
      covered.sim.step();
      open.sim.step();
    }
    const fullHp = 4 * 110;
    const lossCovered = fullHp - hpOf(covered.sim, 1);
    const lossOpen = fullHp - hpOf(open.sim, 1);
    expect(lossOpen).toBeGreaterThan(0);
    expect(lossCovered).toBeLessThan(lossOpen * 0.6);
  });

  it('ağır ateş altındaki takım sarsılır, bozguna uğrar ve üssüne kaçar; bozgunda emir dinlemez', () => {
    const { sim, queue, events } = newSim();
    sim.addSquad('okcu', 'Okçu 1', 60, 10);
    sim.addSquad('okcu', 'Okçu 2', 68, 10);
    sim.addSquad('tufekci', 'Tüfekçi', 76, 10);
    const target = sim.addSquad('toksotes', 'Toksotes', 68, 34, 0, -1);
    target.homeX = 68;
    target.homeZ = 54;

    let routedAt = -1;
    for (let i = 0; i < 20 * 60 && routedAt < 0; i++) {
      sim.step();
      if (events.some((e) => e.kind === 'TakimBozgunaUgradi' && e.squadId === target.id)) routedAt = sim.tick;
    }
    expect(events.some((e) => e.kind === 'TakimSarsildi' && e.squadId === target.id)).toBe(true);
    expect(routedAt).toBeGreaterThan(0);
    expect(target.moraleState).toBe('bozgun');

    // Bozgundaki takım hareket emrini yok sayar
    queue.push({ kind: 'move', squadIds: [target.id], x: 68, z: 20, faceX: 0, faceZ: -1 }, sim.tick + 1);
    sim.step();
    expect(target.goalZ).toBeGreaterThan(50);
  });

  it('saldırı emri: menzil dışındaki takım yaklaşır ve ateş etmeye başlar', () => {
    const { sim, queue, events } = newSim();
    const archers = sim.addSquad('okcu', 'Okçu', 64, 10);
    const enemy = sim.addSquad('toksotes', 'Toksotes', 70, 52, 0, -1);
    queue.push({ kind: 'attack', squadIds: [archers.id], targetId: enemy.id }, 1);
    let firstShot = -1;
    for (let i = 0; i < 20 * 30 && firstShot < 0; i++) {
      sim.step();
      if (sim.combat.projectiles.some((p) => p.shooterSquad === archers.id)) firstShot = sim.tick;
    }
    expect(events.some((e) => e.kind === 'TakimSaldiriyor')).toBe(true);
    expect(firstShot).toBeGreaterThan(0);
  });

  it('savaşla birlikte de determinizm korunur', () => {
    const run = () => {
      const { sim, queue } = newSim(99);
      sim.addSquad('okcu', 'O', 60, 12);
      sim.addSquad('tufekci', 'T', 72, 12);
      sim.addSquad('toksotes', 'B', 64, 40, 0, -1);
      sim.addSquad('arbaletli', 'A', 74, 40, 0, -1);
      queue.push({ kind: 'attack', squadIds: [0, 1], targetId: 2 }, 3);
      for (let i = 0; i < 20 * 40; i++) sim.step();
      return sim.stateHash();
    };
    expect(run()).toBe(run());
  });
});

it('çapraz ateş için iki ayrı takım, açı ve zaman koşulu gerekir', () => {
  function morale(second: number, x: number, delay: number) {
    const { sim } = newSim();
    const target = sim.addSquad('arbaletli', 'Hedef', 64, 40);
    for (const [shooterSquad, fromX, arriveTick] of [[1, 44, 1], [second, x, 1 + delay]]) {
      sim.combat.projectiles.push({
        id: arriveTick, shooterSquad, shooter: 0, targetSquad: target.id, target: target.members[0],
        fromX, fromZ: 40, toX: 64, toZ: 40, fireTick: 0, arriveTick, kind: 'ok',
        hit: false, damage: 0, suppression: 5, srcFaction: 0, srcKey: 'okcu',
      });
    }
    while (sim.tick <= delay) sim.step();
    return target.morale;
  }
  expect(morale(2, 84, 1)).toBeCloseTo(morale(2, 44, 1) - 1);
  expect(morale(1, 84, 1)).toBe(morale(2, 44, 1));
  expect(morale(2, 84, 41)).toBe(morale(2, 44, 41));
});
