import { describe, it } from 'vitest';
import { SimpleAi } from '../src/ai/simpleAi';
import type { UnitTypeId } from '../src/sim/content/units';
import { createLykosValley } from '../src/sim/map';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';

/**
 * Performans ölçümü: iki tarafta ~200'er asker, yapay zekâ yönetiminde 2 dakika.
 * Sistem başına tik süresini yazar. Çalıştırma: PERF=1 npx vitest run tests/perf.test.ts
 */
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

const OSM: UnitTypeId[] = ['okcu', 'tufekci', 'azap', 'yeniceri', 'azap'];
const BIZ: UnitTypeId[] = ['toksotes', 'arbaletli', 'milis', 'skutatos', 'milis'];

/** Ordu dizer: her taraf kendi yakasında, satır satır. */
export function stressSim(soldiersPerSide = 200, seed = 7) {
  const q = new LocalCommandQueue();
  const sim = new Simulation(createLykosValley(), q, { publish: () => {} }, 4096, seed);
  for (const [f, types, z0, dir] of [
    [0, OSM, 20, 1],
    [1, BIZ, 92, -1],
  ] as const) {
    let n = 0;
    let i = 0;
    while (n < soldiersPerSide) {
      const type = types[i % types.length];
      const x = 22 + (i % 9) * 10;
      const z = z0 + dir * Math.floor(i / 9) * 6;
      const s = sim.addSquad(type, `${type} ${i}`, x, z, 0, dir);
      const b = sim.base(f);
      s.homeX = b.x;
      s.homeZ = b.z;
      n += s.members.length;
      i++;
    }
  }
  const ais = [0, 1].map((f) => new SimpleAi(sim, f, (c) => q.push(c, sim.tick + 1)));
  return { sim, ais };
}

describe.skipIf(!env.PERF)('performans', () => {
  it('400 asker · sistem başına tik süresi', () => {
    const per = Number(env.SOLDIERS ?? 200);
    const { sim, ais } = stressSim(per);
    const times = new Map<string, number>();
    const wrap = (name: string, obj: Record<string, unknown>, method: string) => {
      const orig = obj[method] as (...a: unknown[]) => unknown;
      obj[method] = (...a: unknown[]) => {
        const t0 = performance.now();
        const r = orig.apply(obj, a);
        times.set(name, (times.get(name) ?? 0) + performance.now() - t0);
        return r;
      };
    };
    const s = sim as unknown as Record<string, Record<string, unknown>>;
    wrap('yakın dövüş hedef', s.melee, 'acquire');
    wrap('yakın dövüş vuruş', s.melee, 'strike');
    wrap('hareket', s.movement, 'update');
    wrap('muhafız', s.defense, 'update');
    wrap('menzilli', s.combat, 'update');
    wrap('kuşatma', s.siege, 'update');
    wrap('sur', s.rampart, 'update');
    wrap('moral', s.morale, 'update');
    wrap('bölge', s.territory, 'update');
    wrap('ekonomi', s.economy, 'update');
    wrap('yaklaşma', sim as unknown as Record<string, unknown>, 'updateApproach');
    const ticks = 20 * 120;
    let aiMs = 0;
    let maxTick = 0;
    const slow: string[] = [];
    const t0 = performance.now();
    for (let i = 0; i < ticks; i++) {
      const a = performance.now();
      for (const ai of ais) ai.update();
      const b = performance.now();
      sim.step();
      const c = performance.now();
      aiMs += b - a;
      maxTick = Math.max(maxTick, c - a);
      if (c - a > 8) slow.push(`${i}:${(c - a).toFixed(0)}`);
    }
    const total = performance.now() - t0;
    const alive = sim.world.alive.reduce((n, v) => n + v, 0);
    console.log(`PERF ${per * 2} asker başta, ${alive} sağ sonda · tik ort ${(total / ticks).toFixed(3)} ms · en kötü ${maxTick.toFixed(1)} ms · yapay zekâ ${(aiMs / ticks).toFixed(3)} ms`);
    console.log(`  8 ms üstü tikler (${slow.length}): ${slow.slice(0, 20).join(' ')}`);
    const rows = [...times].sort((a, b) => b[1] - a[1]);
    console.log(rows.map(([k, v]) => `  ${k.padEnd(18)} ${(v / ticks).toFixed(3)} ms`).join('\n'));
  }, 600000);
});
