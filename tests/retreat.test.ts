import { describe, expect, it } from 'vitest';
import type { DomainEvent } from '../src/sim/events';
import { createLykosValley } from '../src/sim/map';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';
import type { Squad } from '../src/sim/squad';

const map = createLykosValley();
function newSim() {
  const queue = new LocalCommandQueue();
  const events: DomainEvent[] = [];
  const sim = new Simulation(map, queue, { publish: (e) => events.push(e) }, 512, 7);
  return { sim, queue, events };
}
const centroid = (sim: Simulation, s: Squad): [number, number] => {
  let x = 0, z = 0, n = 0;
  for (const e of s.members) if (sim.world.alive[e]) { x += sim.world.posX[e]; z += sim.world.posZ[e]; n++; }
  return [x / n, z / n];
};
const hpSum = (sim: Simulation, s: Squad) => s.members.reduce((a, e) => a + (sim.world.alive[e] ? sim.world.hp[e] : 0), 0);

describe('geri çekilme', () => {
  it('geri çekilen takım üsse koşar, yolda emir dinlemez, varınca yeniden komuta girer', () => {
    const { sim, queue, events } = newSim();
    const b = sim.base(0);
    const s = sim.addSquad('azap', 'Azap', 64, 50, 0, 1);
    s.homeX = b.x;
    s.homeZ = b.z;
    queue.push({ kind: 'retreat', squadIds: [s.id] }, 1);
    for (let i = 0; i < 20 * 2; i++) sim.step();
    expect(s.retreating).toBe(true);
    expect(sim.canCommand(s)).toBe(false);
    // Yoldayken verilen hareket emri yok sayılır
    queue.push({ kind: 'move', squadIds: [s.id], x: 100, z: 50, faceX: 0, faceZ: 1 }, sim.tick + 1);
    for (let i = 0; i < 20 * 40 && s.retreating; i++) sim.step();
    expect(s.retreating).toBe(false);
    const [cx, cz] = centroid(sim, s);
    expect(Math.hypot(cx - b.x, cz - b.z)).toBeLessThan(10);
    expect(events.some((e) => e.kind === 'TakimUsseVardi' && e.squadId === s.id)).toBe(true);
    expect(sim.canCommand(s)).toBe(true);
  });

  it('geri çekilen takım ateş altında yarı hasar alır ve morali düşmez', () => {
    const run = (retreat: boolean) => {
      const { sim, queue } = newSim();
      const target = sim.addSquad('azap', 'Hedef', 64, 60, 0, 1);
      const b = sim.base(0);
      target.homeX = b.x;
      target.homeZ = b.z;
      sim.addSquad('toksotes', 'Atıcı', 64, 96, 0, -1);
      if (retreat) queue.push({ kind: 'retreat', squadIds: [target.id] }, 1);
      else queue.push({ kind: 'move', squadIds: [target.id], x: b.x, z: b.z + 6, faceX: 0, faceZ: -1 }, 1);
      const hp0 = hpSum(sim, target);
      // Atıcıyı yaklaştır ki menzile girsin
      for (let i = 0; i < 20 * 6; i++) sim.step();
      return { lost: hp0 - hpSum(sim, target), morale: target.morale };
    };
    const walk = run(false);
    const flee = run(true);
    expect(walk.lost).toBeGreaterThan(20);
    expect(walk.morale).toBeLessThan(100);
    expect(flee.morale).toBe(100);
    expect(flee.lost).toBeLessThan(walk.lost * 0.6);
  });

  it('üs yakınında ateş altında olmayan takımın canı yenilenir', () => {
    const { sim } = newSim();
    const b = sim.base(0);
    const s = sim.addSquad('azap', 'Yaralı', b.x, b.z + 6, 0, 1);
    for (const e of s.members) sim.world.hp[e] = 20;
    for (let i = 0; i < 20 * 10; i++) sim.step();
    for (const e of s.members) expect(sim.world.hp[e]).toBeGreaterThan(50);
  });
});

describe('birime bağlı sancak alma', () => {
  const captureTicks = (type: 'azap' | 'yeniceri' | 'sahi') => {
    const { sim } = newSim();
    const p = sim.map.points.find((q) => q.name === 'Harabe Pazarı')!;
    sim.addSquad(type, 'Alan', p.x, p.z, 0, 1);
    for (let i = 0; i < 20 * 30; i++) {
      sim.step();
      if (sim.territory.state[p.id].owner === 0) return i;
    }
    return Infinity;
  };
  it('hafif piyade noktayı seçkin piyadeden hızlı alır, kuşatma silahı alamaz', () => {
    const light = captureTicks('azap');
    const elite = captureTicks('yeniceri');
    expect(light).toBeLessThan(elite * 0.75);
    expect(elite).toBeLessThan(20 * 17);
    expect(captureTicks('sahi')).toBe(Infinity);
  });
});
