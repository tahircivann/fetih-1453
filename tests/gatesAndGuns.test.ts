import { describe, expect, it } from 'vitest';
import { NetCommandQueue } from '../src/net/online';
import { createLykosValley } from '../src/sim/map';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';
import type { Squad } from '../src/sim/squad';

const hpSum = (sim: Simulation, s: Squad) => s.members.reduce((a, e) => a + (sim.world.alive[e] ? sim.world.hp[e] : 0), 0);
const setup = () => {
  const queue = new LocalCommandQueue();
  const sim = new Simulation(createLykosValley(), queue, { publish: () => {} }, 512, 3);
  return { queue, sim };
};
const run = (sim: Simulation, sec: number) => {
  for (let i = 0; i < 20 * sec; i++) sim.step();
};

describe('kapılar oyuncunun elinde', () => {
  it('Bizans tek bir kapıyı açıp kapatır, diğerleri olduğu gibi kalır', () => {
    const { queue, sim } = setup();
    const main = sim.rampart.gate()!;
    queue.push({ kind: 'gate', faction: 1, open: false, wallId: main.id }, 1);
    run(sim, 0.2);
    expect(main.feature.open).toBe(false);
    const posterns = sim.rampart.standingGates(1).filter((g) => g.feature.postern);
    expect(posterns.length).toBe(2);
    expect(posterns.every((g) => g.feature.open)).toBe(true);
    queue.push({ kind: 'gate', faction: 1, open: true, wallId: main.id }, sim.tick + 1);
    run(sim, 0.2);
    expect(main.feature.open).toBe(true);
  });

  it('çevrim içinde Osmanlı oyuncusunun kapı emri Bizans kapısına işlemez', () => {
    const net = new NetCommandQueue(() => -1);
    const sim = new Simulation(createLykosValley(), net, { publish: () => {} }, 512, 3);
    const main = sim.rampart.gate()!;
    // Osmanlı (0) kendini Bizans gibi gösterse de emir gönderenin tarafına çevrilir
    net.receive({ t: 'turn', n: 0, cmds: [{ p: 0, c: { kind: 'gate', faction: 1, open: false, wallId: main.id } }] });
    net.receive({ t: 'turn', n: 1, cmds: [{ p: 1, c: { kind: 'gate', faction: 1, open: false, wallId: sim.rampart.gateIds.find((id) => id !== main.id)! } }] });
    while (net.canStep(sim.tick + 1)) sim.step();
    expect(main.feature.open).toBe(true);
    // Bizans oyuncusunun kendi emri işler
    const postern = sim.siege.walls[sim.rampart.gateIds.find((id) => id !== main.id)!];
    expect(postern.feature.open).toBe(false);
  });
});

describe('düz atışlı top surun arkasına işlemez', () => {
  const wallAt = (sim: Simulation, x: number) =>
    sim.siege.walls.find((w) => !w.feature.tower && !w.feature.gate && w.feature.minX <= x && w.feature.maxX > x)!;

  it('sura nişanlanan Şahi sur arkasındaki askere dokunmaz, ama suru döver', () => {
    const { queue, sim } = setup();
    const wall = wallAt(sim, 84);
    const gun = sim.addSquad('sahi', 'Şahi', 84, 62);
    const foe = sim.addSquad('skutatos', 'Skutatoi', 84, 103.5);
    queue.push({ kind: 'attackWall', squadIds: [gun.id], wallId: wall.id }, 1);
    const hp0 = hpSum(sim, foe);
    run(sim, 30);
    expect(wall.hp).toBeLessThan(wall.maxHp);
    expect(hpSum(sim, foe)).toBe(hp0);
    expect(foe.morale).toBe(100);
  });

  it('açık kapıdan arkadaki askeri vurur, kapı kapalıysa vuramaz', () => {
    for (const open of [true, false]) {
      const { queue, sim } = setup();
      if (!open) queue.push({ kind: 'gate', faction: 1, open: false }, 1);
      run(sim, 0.2);
      const gun = sim.addSquad('sahi', 'Şahi', 62, 70);
      const foe = sim.addSquad('arbaletli', 'Arbaletli', 62, 106);
      queue.push({ kind: 'attack', squadIds: [gun.id], targetId: foe.id }, sim.tick + 1);
      const hp0 = hpSum(sim, foe);
      run(sim, 12);
      if (open) expect(hpSum(sim, foe)).toBeLessThan(hp0);
      else expect(hpSum(sim, foe)).toBe(hp0);
    }
  });
});
