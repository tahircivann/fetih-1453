import { describe, expect, it } from 'vitest';
import { SimpleAi } from '../src/ai/simpleAi';
import { createPelekanon } from '../src/sim/map';
import { setupStandardMatch } from '../src/sim/scenario';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';
import { baseIncome } from '../src/sim/systems/economy';

describe('Pelekanon: iki taraf için ayna harita', () => {
  const map = createPelekanon();
  const W = map.width;
  const D = map.depth;

  it('yükseklik, engel, görüş ve örtü ızgaraları orta hatta göre aynadır', () => {
    for (let z = 0; z <= D; z++) for (let x = 0; x <= W; x++) {
      expect(map.heights[z * (W + 1) + x]).toBeCloseTo(map.heights[(D - z) * (W + 1) + x], 5);
    }
    for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
      const i = z * W + x;
      const j = (D - 1 - z) * W + x;
      expect(map.blocked[i]).toBe(map.blocked[j]);
      expect(map.losBlocked[i]).toBe(map.losBlocked[j]);
      expect(map.cover[i]).toBe(map.cover[j]);
    }
  });

  it('her sancak noktasının aynasında aynı türden nokta var; bağlantılar da ayna', () => {
    const at = (x: number, z: number) => map.points.find((p) => Math.abs(p.x - x) < 1e-6 && Math.abs(p.z - z) < 1e-6);
    for (const p of map.points) {
      const q = at(p.x, D - p.z)!;
      expect(q).toBeDefined();
      expect(q.kind).toBe(p.kind);
      const mirrored = p.links.map((l) => at(map.points[l].x, D - map.points[l].z)!.id).sort();
      expect([...q.links].sort()).toEqual(mirrored);
    }
    const count = (f: (p: (typeof map.points)[0]) => boolean) => map.points.filter(f).length;
    expect(count((p) => p.kind === 'zafer')).toBe(3);
    // Zafer noktalarının üçü de orta hatta: her biri iki ordugâha eşit uzaklıkta
    for (const p of map.points.filter((q) => q.kind === 'zafer')) expect(p.z).toBe(D / 2);
    // Doğuda deniz: kıyının ötesi geçilmez
    for (let z = 0; z < D; z++) expect(map.blocked[z * W + W - 2]).toBe(1);
    // Kaynak noktaları her yarıda eşit: türlere göre güney yarı = kuzey yarı
    for (const k of ['asker', 'akce', 'barut'] as const) {
      expect(count((p) => p.kind === k && p.z < D / 2)).toBe(count((p) => p.kind === k && p.z > D / 2));
    }
  });

  it('zafer noktalarına toplam uzaklık iki ordugâh için eşit; taban gelir eşit; başlangıç kuvvetleri ayna', () => {
    void W;
    const sim = new Simulation(map, new LocalCommandQueue(), { publish: () => {} }, 512, 1);
    setupStandardMatch(sim);
    const vp = map.points.filter((p) => p.kind === 'zafer');
    const total = (f: number) => vp.reduce((t, p) => t + Math.hypot(p.x - sim.base(f).x, p.z - sim.base(f).z), 0);
    expect(total(0)).toBeCloseTo(total(1), 6);
    expect(baseIncome(map, 0)).toEqual(baseIncome(map, 1));
    const sq = (f: number) => sim.squads.filter((s) => s.faction === f);
    for (const [a, b] of sq(0).map((s, i) => [s, sq(1)[i]] as const)) {
      const ca = a.members.reduce((t, e) => [t[0] + sim.world.posX[e], t[1] + sim.world.posZ[e]], [0, 0]).map((v) => v / a.members.length);
      const cb = b.members.reduce((t, e) => [t[0] + sim.world.posX[e], t[1] + sim.world.posZ[e]], [0, 0]).map((v) => v / b.members.length);
      expect(Math.abs(ca[0] - cb[0])).toBeLessThan(1);
      // Takım dizilişi yüze göre kurulur: merkezler aynaya 1 m içinde
      expect(Math.abs(ca[1] + cb[1] - D)).toBeLessThan(1);
    }
  });

  it('yapay zekâ × yapay zekâ maçı ilerler ve biter', () => {
    const queue = new LocalCommandQueue();
    const sim = new Simulation(createPelekanon(), queue, { publish: () => {} }, 4096, 2);
    setupStandardMatch(sim);
    const ais = [0, 1].map((f) => new SimpleAi(sim, f, (c) => queue.push(c, sim.tick + 1)));
    while (sim.winner < 0 && sim.tick < 20 * 60 * 40) {
      for (const ai of ais) ai.update();
      sim.step();
    }
    expect(sim.winner).toBeGreaterThanOrEqual(0);
    expect(sim.tick / 1200).toBeGreaterThan(4);
  }, 120000);
});
