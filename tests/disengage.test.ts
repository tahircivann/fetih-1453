import { describe, expect, it } from 'vitest';
import type { DomainEvent } from '../src/sim/events';
import { createLykosValley } from '../src/sim/map';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';
import type { Squad } from '../src/sim/squad';

const map = createLykosValley();
const centroid = (sim: Simulation, s: Squad): [number, number] => {
  let x = 0, z = 0, n = 0;
  for (const e of s.members) if (sim.world.alive[e]) { x += sim.world.posX[e]; z += sim.world.posZ[e]; n++; }
  return [x / n, z / n];
};

describe('yakın dövüşten kopma', () => {
  for (const [label, back] of [['kısa geri çekilme (12 m)', 12], ['uzun geri çekilme (30 m)', 30]] as const) {
    it(`göğüs göğüse dövüşen takım hareket emrini dinler: ${label}`, () => {
      const queue = new LocalCommandQueue();
      const events: DomainEvent[] = [];
      const sim = new Simulation(map, queue, { publish: (e) => events.push(e) }, 256, 5);
      const mine = sim.addSquad('yeniceri', 'Benim', 64, 40, 0, 1);
      const foe = sim.addSquad('skutatos', 'Düşman', 64, 46, 0, -1);
      queue.push({ kind: 'attack', squadIds: [mine.id], targetId: foe.id }, 1);
      queue.push({ kind: 'attack', squadIds: [foe.id], targetId: mine.id }, 1);
      for (let i = 0; i < 20 * 4; i++) sim.step();
      expect(mine.members.some((e) => sim.world.alive[e] && sim.world.meleeTarget[e] >= 0)).toBe(true);
      const [, z0] = centroid(sim, mine);
      queue.push({ kind: 'move', squadIds: [mine.id], x: 64, z: z0 - back, faceX: 0, faceZ: 1 }, sim.tick + 1);
      for (let i = 0; i < 20 * 3; i++) sim.step();
      // Emirden sonra kimse dövüşe kilitli kalmaz, takım hedefe doğru yol alır
      expect(mine.members.every((e) => !sim.world.alive[e] || sim.world.meleeTarget[e] < 0)).toBe(true);
      const [, z1] = centroid(sim, mine);
      expect(z0 - z1).toBeGreaterThan(Math.min(back, 12) * 0.6);
    });
  }

  it('kopan takım, düşmanın kovalama sınırının dışında geri koşup yeniden hücum etmez; saldır emriyle döner', () => {
    const queue = new LocalCommandQueue();
    const sim = new Simulation(map, queue, { publish: () => {} }, 256, 5);
    const mine = sim.addSquad('yeniceri', 'Benim', 64, 40, 0, 1);
    const foe = sim.addSquad('skutatos', 'Düşman', 64, 46, 0, -1);
    // Gerçek maçtaki gibi ordugâh üstür (bozguna uğrarsa oraya kaçar)
    for (const s of [mine, foe]) [s.homeX, s.homeZ] = [sim.base(s.faction).x, sim.base(s.faction).z];
    queue.push({ kind: 'attack', squadIds: [mine.id], targetId: foe.id }, 1);
    // Kısa temas: takım kırılma noktasına (üçte bir) inmeden kopar, saldır emriyle dönebilecek kadar asker kalır
    for (let i = 0; i < 20 * 2; i++) sim.step();
    const [, z0] = centroid(sim, mine);
    queue.push({ kind: 'move', squadIds: [mine.id], x: 64, z: z0 - 26, faceX: 0, faceZ: 1 }, sim.tick + 1);
    queue.push({ kind: 'stop', squadIds: [foe.id] }, sim.tick + 1);
    for (let i = 0; i < 20 * 15; i++) sim.step();
    const [, z1] = centroid(sim, mine);
    expect(mine.destroyed).toBe(false);
    expect(mine.holdGround).toBe(true);
    // Gittiği yerde duruyor, düşmana geri koşmadı
    expect(z0 - z1).toBeGreaterThan(20);
    expect(mine.members.every((e) => !sim.world.alive[e] || sim.world.meleeTarget[e] < 0)).toBe(true);
    queue.push({ kind: 'attack', squadIds: [mine.id], targetId: foe.id }, sim.tick + 1);
    for (let i = 0; i < 20 * 5; i++) sim.step();
    expect(mine.holdGround).toBe(false);
    expect(mine.members.some((e) => sim.world.alive[e] && sim.world.meleeTarget[e] >= 0)).toBe(true);
  });
});
