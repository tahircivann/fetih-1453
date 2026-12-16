import { describe, expect, it } from 'vitest';
import type { DomainEvent } from '../src/sim/events';
import { createLykosValley } from '../src/sim/map';
import { buildFlowField, isReachable } from '../src/sim/nav/flowfield';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';

const map = createLykosValley();

function newSim(seed = 3) {
  const queue = new LocalCommandQueue();
  const events: DomainEvent[] = [];
  const sim = new Simulation(map, queue, { publish: (e) => events.push(e) }, 512, seed);
  return { sim, queue, events };
}
const wallNear = (sim: Simulation, x: number) =>
  sim.siege.walls.find((w) => !w.feature.tower && w.feature.minX <= x && w.feature.maxX > x)!;

describe('sur', () => {
  it('haritayı baştan başa keser: güneyden kuzeye yol yalnız ana kapıdan ve iki poterneden geçer', () => {
    const { sim } = newSim();
    const w = sim.map.width;
    const inGate = (x: number) => (x >= 58 && x < 66) || (x >= 31 && x < 35) || (x >= 93 && x < 97);
    for (let x = 0; x < w; x++) {
      const open = !sim.map.blocked[100 * w + x];
      expect(open, `x=${x}`).toBe(inGate(x));
    }
    expect(sim.siege.walls.filter((s) => s.feature.tower && s.feature.owner === 1).length).toBe(2);
    expect(sim.rampart.gateIds).toHaveLength(3);
    expect(sim.siege.walls[sim.rampart.gateId].feature.postern).toBeFalsy();
  });

  it('kapı emri ana kapıyı ve poterneleri birlikte kapatır, ağzında asker olan açık kalır', () => {
    const { sim } = newSim();
    const w = sim.map.width;
    const events: never[] = [];
    // Doğu poternesinin ağzında bir Bizans takımı
    sim.addSquad('milis', 'Kapıda', 33, 101, 0, 1);
    expect(sim.rampart.setGate(sim.world, 1, false, 1, events)).toBe('kapı ağzı dolu');
    expect(sim.map.blocked[100 * w + 62]).toBe(1);
    expect(sim.map.blocked[100 * w + 95]).toBe(1);
    expect(sim.map.blocked[100 * w + 33]).toBe(0);
    expect(sim.rampart.setGate(sim.world, 0, true, 1, events)).toBe('kapı bizim değil');
    expect(sim.rampart.setGate(sim.world, 1, true, 2, events)).toBeNull();
    expect(sim.map.blocked[100 * w + 62]).toBe(0);
    expect(sim.map.blocked[100 * w + 95]).toBe(0);
  });
});

describe('kuşatma', () => {
  it('şahi topu sur parçasını yıkar; gedik açılır, yol kısalır, kaynak harita değişmez', () => {
    const { sim, queue, events } = newSim();
    const wall = wallNear(sim, 100);
    const cx = (wall.feature.minX + wall.feature.maxX) / 2;
    const before = buildFlowField(sim.map, Math.floor(cx), 106).cost[50 * sim.map.width + Math.floor(cx)];
    const gun = sim.addSquad('sahi', 'Şahi', cx, 40);
    queue.push({ kind: 'attackWall', squadIds: [gun.id], wallId: wall.id }, 1);
    let t = 0;
    while (!wall.feature.destroyed && t++ < 20 * 240) sim.step();
    expect(wall.feature.destroyed).toBe(true);
    expect(events.some((e) => e.kind === 'SurHasarAldi')).toBe(true);
    expect(events.some((e) => e.kind === 'SurYikildi' && e.wallId === wall.id)).toBe(true);
    expect(events.filter((e) => e.kind === 'TopAtesi').length).toBeGreaterThanOrEqual(4);
    const launch = events.find(e => e.kind === 'TopAtesi')!;
    const impact = events.find(e => e.kind === 'MermiDustu')!;
    expect(impact.tick).toBeGreaterThan(launch.tick);
    expect(impact.z).toBeGreaterThan(launch.z + 20);
    // Gedikten geçilir, yol kısalır
    const cell = 101 * sim.map.width + Math.floor(cx);
    expect(sim.map.blocked[cell]).toBe(0);
    expect(sim.map.losBlocked[cell]).toBe(0);
    const field = buildFlowField(sim.map, Math.floor(cx), 106);
    expect(isReachable(field, sim.map, Math.floor(cx), 50)).toBe(true);
    expect(field.cost[50 * sim.map.width + Math.floor(cx)]).toBeLessThan(before);
    // Kaynak harita paylaşılıyor: başka simülasyonlar etkilenmemeli
    expect(map.blocked[cell]).toBe(1);
    expect(map.features.some((f) => f.kind === 'wall' && f.destroyed)).toBe(false);
  });

  it('top, menzili dışındaki sura yaklaşır; en az mesafenin altına girmez', () => {
    const { sim, queue } = newSim();
    const wall = wallNear(sim, 30);
    const gun = sim.addSquad('sahi', 'Şahi', 30, 10);
    queue.push({ kind: 'attackWall', squadIds: [gun.id], wallId: wall.id }, 1);
    let fired = -1;
    for (let i = 0; i < 20 * 120 && fired < 0; i++) {
      sim.step();
      if (sim.siege.shots.length) fired = sim.tick;
    }
    expect(fired).toBeGreaterThan(0);
    const z = sim.world.posZ[gun.members[0]];
    expect(100 - z).toBeLessThanOrEqual(gun.type.range);
    expect(100 - z).toBeGreaterThanOrEqual(gun.type.siege!.minRange);
  });

  it('gülle alan hasarı verir ve morali kırar', () => {
    const { sim, queue, events } = newSim();
    const gun = sim.addSquad('sahi', 'Şahi', 64, 20);
    const target = sim.addSquad('milis', 'Milis', 64, 70, 0, -1);
    queue.push({ kind: 'attack', squadIds: [gun.id], targetId: target.id }, 1);
    const hp = () => target.members.reduce((n, e) => n + Math.max(0, sim.world.hp[e]), 0);
    const before = hp();
    for (let i = 0; i < 20 * 60; i++) sim.step();
    // Gülle askere karşı yumuşak: tek isabet öldürmez ama takımı yıpratır ve sarsar
    expect(hp()).toBeLessThan(before);
    expect(target.lastSuppressedTick).toBeGreaterThan(0);
    void events;
  });

  it('mürettebatı eksilen top ateş edemez', () => {
    const { sim, queue } = newSim();
    const wall = wallNear(sim, 100);
    const gun = sim.addSquad('sahi', 'Şahi', 100, 45);
    for (const e of gun.members.slice(1)) sim.world.alive[e] = 0;
    queue.push({ kind: 'attackWall', squadIds: [gun.id], wallId: wall.id }, 1);
    for (let i = 0; i < 20 * 30; i++) sim.step();
    expect(sim.siege.lastFire.has(gun.id)).toBe(false);
    expect(wall.hp).toBe(wall.maxHp);
  });

  it('mancınık sur arkasından (görüş hattı olmadan) dışarıyı döver; top dövemez', () => {
    const { sim } = newSim();
    const mang = sim.addSquad('manganon', 'Mancınık', 100, 108, 0, -1);
    const target = sim.addSquad('okcu', 'Okçu', 100, 70);
    for (let i = 0; i < 20 * 40; i++) sim.step();
    expect(sim.siege.lastFire.has(mang.id)).toBe(true);

    const other = newSim();
    const gun = other.sim.addSquad('sahi', 'Şahi', 100, 70);
    other.sim.addSquad('toksotes', 'T', 100, 110, 0, -1);
    for (let i = 0; i < 20 * 40; i++) other.sim.step();
    expect(other.sim.siege.lastFire.has(gun.id)).toBe(false);
    expect(target.destroyed || target.members.length > 0).toBe(true);
  });

  it('kuşatmayla birlikte determinizm korunur', () => {
    const run = () => {
      const { sim, queue } = newSim(9);
      const gun = sim.addSquad('sahi', 'Ş', 40, 40);
      sim.addSquad('manganon', 'M', 40, 110, 0, -1);
      sim.addSquad('okcu', 'O', 50, 45);
      queue.push({ kind: 'attackWall', squadIds: [gun.id], wallId: wallNear(sim, 40).id }, 1);
      for (let i = 0; i < 20 * 90; i++) sim.step();
      return sim.stateHash();
    };
    expect(run()).toBe(run());
  });
});

it('ordugâh geçidi açık kalır, yıkılan ahşap kulenin muhafızı devreden çıkar', () => {
  const { sim, events } = newSim();
  const towers = sim.siege.walls.filter(w => w.feature.tower && w.feature.owner === 0);
  expect(towers).toHaveLength(2);
  const base = sim.base(0);
  for (let z = base.z; z < base.z + 13; z++) {
    for (let x = base.x - 4; x < base.x + 4; x++) expect(sim.map.blocked[z * sim.map.width + x]).toBe(0);
  }
  for (const wall of towers) {
    const guard = sim.defense.garrisons.find(g => g.wallId === wall.id)!;
    expect(sim.defense.isActive(guard)).toBe(true);
    expect(sim.rampart.canPost(wall.id)).toBe(false);
    const cell = guard.z * sim.map.width + guard.x;
    expect(sim.map.blocked[cell]).toBe(1);
    sim.siege.damageWall(wall, wall.maxHp, sim.tick, events);
    expect(sim.defense.isActive(guard)).toBe(false);
    expect(sim.map.blocked[cell]).toBe(0);
  }
});

describe('topçuya doğrudan hedef emri', () => {
  it('Şahi çok yakın hedefe ateş edemediğini bildirir', () => {
    const { sim, queue } = newSim();
    const gun = sim.addSquad('sahi', 'Top', 64, 35);
    for (let i = 0; i < 141; i++) sim.step();
    const target = sim.addSquad('milis', 'Hedef', 64, 48, 0, -1);
    queue.push({ kind: 'attack', squadIds: [gun.id], targetId: target.id }, 142);
    sim.step();
    expect(sim.siege.blockedShot.get(gun.id)).toBe('near');
    expect(sim.siege.lastFire.has(gun.id)).toBe(false);
  });

  it.each([
    ['sahi', 'milis', 57],
    ['sakaloz', 'milis', 48],
    ['hafifTop', 'azap', 48],
  ] as const)('%s hazır ve menzildeyse aynı adımda yerinden ateş eder', (type, enemy, distance) => {
    const { sim, queue, events } = newSim();
    const gun = sim.addSquad(type, 'Top', 64, 35);
    for (let i = 0; i < 141; i++) sim.step();
    const target = sim.addSquad(enemy, 'Hedef', 64, 35 + distance, 0, -1);
    const order = { kind: 'attack' as const, squadIds: [gun.id], targetId: target.id };
    queue.push(order, 142);
    sim.step();
    expect(gun.moving).toBe(false);
    expect(gun.currentTarget).toBe(target.id);
    expect(events.some(e => e.kind === 'TopAtesi' && e.squadId === gun.id)).toBe(true);
    queue.push(order, 143);
    for (let i = 0; i < 30; i++) sim.step();
    expect(events.filter(e => e.kind === 'TopAtesi' && e.squadId === gun.id)).toHaveLength(1);
  });
});
