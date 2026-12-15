import { supplyLinks } from '../src/ui/supply';
import { BASE_INCOME, POINT_INCOME } from '../src/sim/systems/economy';
import { crowdMul, DRAIN_PER_POINT, OPENING_SECONDS, VICTORY_START } from '../src/sim/systems/territory';
import { describe, expect, it } from 'vitest';
import { SimpleAi } from '../src/ai/simpleAi';
import type { DomainEvent } from '../src/sim/events';
import { createLykosValley, isBlocked } from '../src/sim/map';
import { setupStandardMatch } from '../src/sim/scenario';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';

const map = createLykosValley();

function newSim() {
  const queue = new LocalCommandQueue();
  const events: DomainEvent[] = [];
  const sim = new Simulation(map, queue, { publish: (e) => events.push(e) });
  return { sim, queue, events };
}
const run = (sim: Simulation, ticks: number) => {
  for (let i = 0; i < ticks; i++) sim.step();
};
const point = (name: string) => map.points.find((p) => p.name === name)!;

const captureTime = (p: typeof map.points[number], faction: number) => {
  const { sim, queue } = newSim();
  setupStandardMatch(sim);
  const squad = sim.squads.find((s) => s.type.id === (faction ? 'milis' : 'azap'))!;
  queue.push({ kind: 'move', squadIds: [squad.id], x: p.x, z: p.z, faceX: 0, faceZ: faction ? -1 : 1 }, 1);
  while (sim.tick < 800 && sim.territory.state[p.id].owner !== faction) sim.step();
  expect(sim.territory.state[p.id].owner).toBe(faction);
  return sim.tick;
};

describe('sancak noktaları', () => {
  it('üç zafer sancağı da iki karargâha eşit mesafededir', () => {
    const { sim } = newSim();
    const flags = map.points.filter(p => p.kind === 'zafer');
    expect(flags).toHaveLength(3);
    for (const flag of flags) {
      const distance = (side: number) => Math.hypot(flag.x - sim.base(side).x, flag.z - sim.base(side).z);
      expect(distance(0), flag.name).toBeCloseTo(distance(1), 6);
    }
  });

  it('başlangıçta askerler üst üste binmez ve köprülere erişim farkı yarım saniyeyi aşmaz', () => {
    const { sim } = newSim();
    setupStandardMatch(sim);
    const positions = new Set<string>();
    for (const squad of sim.squads) {
      for (const e of squad.members) {
        const key = `${sim.world.posX[e]},${sim.world.posZ[e]}`;
        expect(positions.has(key)).toBe(false);
        positions.add(key);
      }
    }
    for (const p of map.points.filter((p) => p.kind === 'zafer')) {
      expect(Math.abs(captureTime(p, 0) - captureTime(p, 1))).toBeLessThanOrEqual(10);
    }
  }, 30000);

  it('batı kanadındaki eski sancak konumları ve erişim süreleri korunur', () => {
    expect(point('Değirmen')).toMatchObject({ x: 104, z: 22, kind: 'asker' });
    expect(point('Batı Cephaneliği')).toMatchObject({ x: 100, z: 48, kind: 'barut' });
    expect(point('Kuzey Bağları')).toMatchObject({ x: 98, z: 91, kind: 'akce' });
    expect(Math.abs(captureTime(point('Kuzey Bağları'), 1) - captureTime(point('Doğu Bağları'), 0))).toBeLessThanOrEqual(3.5 * 20);
    const mill = captureTime(point('Değirmen'), 0);
    const depot = captureTime(point('Batı Cephaneliği'), 0);
    expect(Math.abs(mill - captureTime(point('Batı Mahallesi'), 1))).toBeLessThanOrEqual(5 * 20);
    expect(Math.abs(depot - captureTime(point('Manastır'), 1))).toBeLessThanOrEqual(3 * 20);
  }, 30000);

  it('diğer kaynak çiftlerinde ilk ele geçirme farkı bir saniyeyi aşmaz', () => {
    for (const [south, north] of [
      ['Çiftlik', 'Doğu Mahallesi'],
      ['Harabe Pazarı', 'Sur Önü'],
    ]) {
      const a = point(south), b = point(north);
      expect(a.kind).toBe(b.kind);
      expect(Math.abs(captureTime(a, 0) - captureTime(b, 1)), south).toBeLessThanOrEqual(20);
    }
  }, 30000);

  it('iki tarafta aynı tür ve sayıda bağlı kaynak eşit gelir sağlar', () => {
    const { sim } = newSim();
    setupStandardMatch(sim);
    const banks = [0, 1].map(side => map.points.filter(p =>
      p.kind !== 'us' && p.kind !== 'zafer' && Number(p.z > map.riverZ(p.x)) === side));
    run(sim, 20);
    const [a, b] = sim.economy.factions;
    expect(a.income).toEqual(b.income);
    for (const [side, points] of banks.entries()) {
      expect(points.map(p => p.kind).sort()).toEqual(['akce', 'akce', 'asker', 'asker', 'barut']);
      for (const p of points) Object.assign(sim.territory.state[p.id], { owner: side, progress: side ? -100 : 100 });
    }
    run(sim, 20);
    for (const p of banks.flat()) expect(sim.territory.state[p.id].connected).toBe(true);
    expect(a.income).toEqual(b.income);
  });

  it('pazar orta köprüye yakın, iki tezgâh arasındaki yol açık', () => {
    const p = point('Harabe Pazarı');
    const bridge = point('Orta Köprü');
    expect(p.z).toBeLessThan(bridge.z);
    expect(bridge.z - p.z).toBeLessThan(16);
    for (let z = p.z - 3; z <= bridge.z; z++) {
      for (let x = p.x - 2; x <= p.x + 2; x++) expect(isBlocked(map, x, z)).toBe(false);
    }
  });

  it('yapay zekâ başlangıç takımlarını üretim sırasına saymaz', () => {
    const { sim } = newSim();
    setupStandardMatch(sim);
    for (const side of [0, 1]) {
      const orders: string[] = [];
      const ai = new SimpleAi(sim, side, cmd => {
        if (cmd.kind === 'produce') orders.push(cmd.unitType);
      });
      ai.update();
      expect(orders).toEqual([side ? 'milis' : 'azap']);
    }
  });

  it('tüm noktalar geçilebilir hücrelerde ve ikmal ağı bağlı', () => {
    for (const p of map.points) expect(isBlocked(map, p.x, p.z)).toBe(false);
    const seen = new Set([0]);
    const q = [0];
    while (q.length) for (const n of map.points[q.shift()!].links) if (!seen.has(n)) (seen.add(n), q.push(n));
    expect(seen.size).toBe(map.points.length);
  });

  it('nötr nokta ~15 sn\'de ele geçirilir; çekişmeli noktada ilerleme olmaz', () => {
    const { sim, events } = newSim();
    const p = point('Harabe Pazarı');
    sim.addSquad('yeniceri', 'O', p.x, p.z);
    run(sim, 20 * 14);
    expect(sim.territory.state[p.id].owner).toBe(-1);
    run(sim, 20 * 2);
    expect(sim.territory.state[p.id].owner).toBe(0);
    expect(events.some((e) => e.kind === 'NoktaElegecti' && e.pointId === p.id)).toBe(true);

    const c = newSim();
    const q = point('Orta Köprü');
    c.sim.addSquad('yeniceri', 'O', q.x - 3, q.z);
    c.sim.addSquad('skutatos', 'B', q.x + 3, q.z, 0, -1);
    c.sim.step();
    expect(c.sim.territory.state[q.id].contested).toBe(2);
    expect(c.sim.territory.state[q.id].progress).toBe(0);
  });

  it('çembere daha çok asker girerse bayrak daha hızlı alınır', () => {
    expect(crowdMul(6)).toBe(1);
    expect(crowdMul(12)).toBe(2);
    expect(crowdMul(18)).toBe(3);
    expect(crowdMul(100)).toBe(4);
    expect(crowdMul(3)).toBe(0.5);
    const timeToCapture = (n: number) => {
      const { sim } = newSim();
      const p = point('Harabe Pazarı');
      for (let i = 0; i < n; i++) sim.addSquad('yeniceri', `O${i}`, p.x + (i - (n - 1) / 2) * 1.5, p.z);
      let t = 0;
      while (sim.territory.state[p.id].owner !== 0 && t < 20 * 30) (sim.step(), t++);
      return t / 20;
    };
    const one = timeToCapture(1);
    const three = timeToCapture(3);
    expect(one).toBeGreaterThan(13);
    expect(three).toBeLessThan(one * 0.7);
  });

  it('tek hamlede ikmali açabilen alternatif sancakları ve bölge sayısını gösterir', () => {
    const { sim } = newSim();
    const territory = sim.territory;
    const setOwner = (name: string, owner: number) => {
      const st = territory.state[point(name).id];
      st.owner = owner;
      st.progress = owner === 0 ? 100 : -100;
    };
    setOwner('Doğu Bağları', 0);
    setOwner('Doğu Köprüsü', 0);
    setOwner('Harabe Pazarı', 1);
    sim.step();
    const links = supplyLinks(territory, 0);
    expect(links.get(point('Çiftlik').id)).toBe(2);
    expect(links.get(point('Harabe Pazarı').id)).toBe(2);
    expect(links.has(point('Orta Köprü').id)).toBe(false);
    expect(supplyLinks(territory, 1).has(point('Çiftlik').id)).toBe(false);
    setOwner('Çiftlik', 0);
    sim.step();
    expect(supplyLinks(territory, 0).size).toBe(0);
  });

  it('yalnızca üsse bağlı noktalar gelir üretir', () => {
    const { sim } = newSim();
    const far = point('Kuzey Bağları');
    // Bağlantısız bir noktayı doğrudan Osmanlı'ya ver
    sim.territory.state[far.id].owner = 0;
    sim.territory.state[far.id].progress = 100;
    sim.step();
    expect(sim.territory.state[far.id].connected).toBe(false);
    const near = point('Harabe Pazarı');
    sim.territory.state[near.id].owner = 0;
    sim.territory.state[near.id].progress = 100;
    run(sim, 20);
    expect(sim.territory.state[near.id].connected).toBe(true);
    // Üs taban geliri + Harabe Pazarı; bağlantısız Kuzey Bağları sayılmaz
    expect(sim.economy.factions[0].income.akce).toBeCloseTo(BASE_INCOME[0].akce + POINT_INCOME.akce.akce, 5);
  });

  it('daha çok zafer noktası tutan taraf rakibin sayacını eritir ve maç biter', () => {
    const { sim, events } = newSim();
    for (const p of map.points.filter((p) => p.kind === 'zafer')) {
      sim.territory.state[p.id].owner = 0;
      sim.territory.state[p.id].progress = 100;
    }
    sim.addSquad('okcu', 'O', 64, 10);
    sim.addSquad('toksotes', 'B', 62, 112, 0, -1);
    run(sim, 20 * OPENING_SECONDS);
    expect(sim.territory.victory).toEqual([VICTORY_START, VICTORY_START]);
    run(sim, 20 * 10);
    expect(sim.territory.victory[1]).toBeCloseTo(VICTORY_START - 10 * 3 * DRAIN_PER_POINT, 5);
    run(sim, 20 * 930);
    expect(sim.winner).toBe(0);
    expect(events.some((e) => e.kind === 'MacBitti' && e.winner === 0)).toBe(true);
  });
});

describe('ekonomi ve üretim', () => {
  it('üretim kaynak düşer, süre dolunca takım üste doğar', () => {
    const { sim, queue, events } = newSim();
    sim.addSquad('okcu', 'O', 64, 10);
    sim.addSquad('toksotes', 'B', 62, 112, 0, -1);
    const before = sim.economy.factions[0].resources.asker;
    queue.push({ kind: 'produce', faction: 0, unitType: 'okcu' }, 1);
    sim.step();
    expect(sim.economy.factions[0].resources.asker).toBe(before - 200);
    expect(sim.economy.factions[0].queue.length).toBe(1);
    run(sim, 20 * 18);
    expect(events.some((e) => e.kind === 'UretimTamamlandi' && e.faction === 0)).toBe(true);
    expect(sim.squads.filter((s) => s.faction === 0).length).toBe(2);
  });

  it('yetersiz kaynakta ve karşı tarafın birimi için üretim reddedilir', () => {
    const { sim, queue, events } = newSim();
    sim.addSquad('okcu', 'O', 64, 10);
    // Bir tüfekçiye yeter, ikincisine yetmez
    Object.assign(sim.economy.factions[0].resources, { asker: 300, akce: 200, barut: 30 });
    queue.push({ kind: 'produce', faction: 0, unitType: 'toksotes' }, 1);
    queue.push({ kind: 'produce', faction: 0, unitType: 'tufekci' }, 1);
    queue.push({ kind: 'produce', faction: 0, unitType: 'tufekci' }, 1);
    sim.step();
    const rejected = events.filter((e) => e.kind === 'UretimReddedildi');
    expect(rejected.map((e) => (e.kind === 'UretimReddedildi' ? e.reason : ''))).toEqual(['geçersiz birim', 'asker yetersiz']);
  });
});

describe('yapay zeka', () => {
  it('Bizans yapay zekası 2 dakikada nokta ele geçirir ve birim üretir', () => {
    const { sim, queue } = newSim();
    sim.addSquad('okcu', 'O', 64, 10);
    sim.addSquad('toksotes', 'B1', 56, 110, 0, -1);
    sim.addSquad('toksotes', 'B2', 68, 110, 0, -1);
    const ai = new SimpleAi(sim, 1, (c) => queue.push(c, sim.tick + 1));
    for (let i = 0; i < 20 * 120; i++) {
      ai.update();
      sim.step();
    }
    const owned = sim.territory.state.filter((s, i) => s.owner === 1 && map.points[i].baseOf === undefined).length;
    expect(owned).toBeGreaterThanOrEqual(2);
    expect(sim.squads.filter((s) => s.faction === 1).length).toBeGreaterThan(2);
  });
});

describe('harita bütünlüğü', () => {
  it('her sancak noktasının çevresi (6 m) geçilebilir: üste ya da noktaya kaya düşmez', () => {
    const m = createLykosValley();
    for (const p of m.points) {
      for (let a = 0; a < 16; a++) {
        for (const r of [0, 3, 6]) {
          const x = p.x + Math.cos((a / 16) * Math.PI * 2) * r;
          const z = p.z + Math.sin((a / 16) * Math.PI * 2) * r;
          const blockedByRock = m.features.some((f) => f.kind === 'rock' && Math.hypot(f.x - x, f.z - z) < f.radius);
          expect(blockedByRock, `${p.name} (${x.toFixed(0)},${z.toFixed(0)})`).toBe(false);
        }
      }
    }
  });
});
