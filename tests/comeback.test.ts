import { describe, expect, it } from 'vitest';
import { SimpleAi } from '../src/ai/simpleAi';
import type { DomainEvent } from '../src/sim/events';
import { createLykosValley } from '../src/sim/map';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';
import type { Squad } from '../src/sim/squad';
import { BASE_GARRISON_RANGE } from '../src/sim/systems/defense';
import { BASE_INCOME, MOBILIZE_CAP, MOBILIZE_PER_POINT } from '../src/sim/systems/economy';
import { HOME_DEFENSE_RADIUS } from '../src/sim/systems/morale';
import { UNIT_TYPES } from '../src/sim/content/units';

const map = createLykosValley();

function newSim(seed = 3) {
  const queue = new LocalCommandQueue();
  const events: DomainEvent[] = [];
  const sim = new Simulation(map, queue, { publish: (e) => events.push(e) }, 512, seed);
  return { sim, queue, events };
}
const alive = (sim: Simulation, s: Squad) => s.members.filter((e) => sim.world.alive[e]).length;
/** Üs dışı noktaların ilk n tanesini bir tarafa ver. */
function give(sim: Simulation, faction: number, n: number) {
  const pts = sim.map.points.filter((p) => p.baseOf === undefined).slice(0, n);
  for (const p of pts) {
    const st = sim.territory.state[p.id];
    st.owner = faction;
    st.progress = faction === 0 ? 100 : -100;
  }
}

describe('seferberlik', () => {
  it('nokta açığı olan taraf ek gelir alır, öndeki almaz', () => {
    const { sim } = newSim();
    give(sim, 1, 3);
    for (let i = 0; i < 20; i++) sim.step();
    const [osm, biz] = sim.economy.factions;
    expect(osm.mobilization).toBe(3);
    expect(biz.mobilization).toBe(0);
    // Osmanlının hiç askeri yok (bakım yok); bağlantısız nokta geliri yok → taban + seferberlik
    // gelir 0,1'e yuvarlanır
    expect(Math.abs(osm.income.asker - (BASE_INCOME[0].asker + Math.min(MOBILIZE_CAP.asker, 3 * MOBILIZE_PER_POINT.asker)))).toBeLessThanOrEqual(0.051);
    expect(Math.abs(osm.income.akce - (BASE_INCOME[0].akce + Math.min(MOBILIZE_CAP.akce, 3 * MOBILIZE_PER_POINT.akce)))).toBeLessThanOrEqual(0.051);
  });

  it('bonus tavanı aşmaz', () => {
    const { sim } = newSim();
    give(sim, 1, 99);
    for (let i = 0; i < 20; i++) sim.step();
    const osm = sim.economy.factions[0];
    expect(osm.income.asker).toBeLessThanOrEqual(BASE_INCOME[0].asker + MOBILIZE_CAP.asker + 0.05);
  });

  it('geride kalan taraf daha hızlı üretir', () => {
    const buildTime = (deficit: number) => {
      const { sim, queue, events } = newSim();
      give(sim, 1, deficit);
      sim.economy.factions[0].resources.asker = 1000;
      sim.economy.factions[0].resources.akce = 1000;
      for (let i = 0; i < 20; i++) sim.step(); // seferberlik hesaplansın
      queue.push({ kind: 'produce', faction: 0, unitType: 'azap' }, sim.tick + 1);
      const start = sim.tick;
      while (!events.some((e) => e.kind === 'UretimTamamlandi') && sim.tick < start + 2000) sim.step();
      return sim.tick - start;
    };
    const normal = buildTime(0);
    const behind = buildTime(4);
    expect(normal).toBeGreaterThanOrEqual(UNIT_TYPES.azap.buildTicks);
    expect(behind).toBeLessThan(normal * 0.9);
  });
});

describe('ordugâh muhafızı', () => {
  it('üssün önünde kamp kuran düşmanı vurur, menzil dışındakine dokunmaz', () => {
    const { sim } = newSim();
    const b = sim.base(0);
    const near = sim.addSquad('toksotes', 'Yakın', b.x, b.z + BASE_GARRISON_RANGE - 6);
    const far = sim.addSquad('toksotes', 'Uzak', b.x + 20, b.z + BASE_GARRISON_RANGE + 12);
    const hp = (s: Squad) => s.members.reduce((t, e) => t + (sim.world.alive[e] ? sim.world.hp[e] : 0), 0);
    const near0 = hp(near);
    const far0 = hp(far);
    for (let i = 0; i < 20 * 30; i++) sim.step();
    expect(hp(near)).toBeLessThan(near0);
    expect(hp(far)).toBe(far0);
  });

  it('şehir muhafızı surun ardını göremez', () => {
    const { sim, queue } = newSim();
    queue.push({ kind: 'gate', faction: 1, open: false }, 1);
    // Yalnız ordugâh muhafızını sına: kapı kuleleri sur dibini zaten görür
    sim.defense.garrisons.splice(0, sim.defense.garrisons.length, ...sim.defense.garrisons.filter((g) => g.wallId < 0));
    const b = sim.base(1);
    // Bizans ordugâhı surun içinde; surun hemen dışındaki takım menzilde ama görüş hattı kapalı
    const outside = sim.addSquad('okcu', 'Sur dibi', b.x + 8, 97);
    expect(Math.hypot(b.x + 8 - b.x, 97 - b.z)).toBeLessThan(BASE_GARRISON_RANGE);
    for (let i = 0; i < 20 * 20; i++) sim.step();
    expect(alive(sim, outside)).toBe(outside.members.length);
  });
});

describe('yurt savunması morali', () => {
  it('ateş altındaki takım kendi üssünün yakınında daha az moral kaybeder', () => {
    const lost = (z: number) => {
      const { sim } = newSim();
      const b = sim.base(0);
      const s = sim.addSquad('azap', 'Azap', b.x, z);
      s.morale = 60;
      for (let i = 0; i < 40; i++) {
        s.lastSuppressedTick = sim.tick; // sürekli baskı: sessizlik toparlaması devreye girmesin
        sim.step();
      }
      return 60 - s.morale;
    };
    const b = map.points.find((p) => p.baseOf === 0)!;
    const home = lost(b.z + HOME_DEFENSE_RADIUS - 8);
    const away = lost(b.z + HOME_DEFENSE_RADIUS + 20);
    expect(home).toBeLessThan(away);
  });
});

describe('yapay zekâ toplanması', () => {
  it('toplanma noktası kendi ordugâh muhafızının menzilinde', () => {
    const { sim } = newSim();
    for (const f of [0, 1]) {
      const ai = new SimpleAi(sim, f, () => {});
      const [rx, rz] = (ai as unknown as { rallyPoint(): [number, number] }).rallyPoint();
      const b = sim.base(f);
      expect(Math.hypot(rx - b.x, rz - b.z)).toBeLessThan(BASE_GARRISON_RANGE);
    }
  });

  it('güçsüz düşen taraf takımlarını üsse çeker, tek tek yollamaz', () => {
    const { sim, queue } = newSim();
    const b = sim.base(0);
    const mine = sim.addSquad('azap', 'Azap', b.x + 30, b.z + 40);
    for (let i = 0; i < 4; i++) sim.addSquad('skutatos', `Skutatos ${i}`, 20 + i * 8, 110);
    const issued: { kind: string; squadIds?: number[]; x?: number; z?: number }[] = [];
    const ai = new SimpleAi(sim, 0, (c) => {
      issued.push(c as never);
      queue.push(c, sim.tick + 1);
    });
    for (let i = 0; i < 40; i++) {
      ai.update();
      sim.step();
    }
    const [rx, rz] = (ai as unknown as { rallyPoint(): [number, number] }).rallyPoint();
    const move = issued.find((c) => c.kind === 'move' && c.squadIds?.includes(mine.id));
    expect(move).toBeDefined();
    expect(Math.hypot(move!.x! - rx, move!.z! - rz)).toBeLessThan(1);
  });
});
