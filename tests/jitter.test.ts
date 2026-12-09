import { describe, expect, it } from 'vitest';
import { createLykosValley, type RockObstacle } from '../src/sim/map';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';
import { SimpleAi } from '../src/ai/simpleAi';
import { isSiegeUnit } from '../src/sim/content/units';
import { setupStandardMatch } from '../src/sim/scenario';

const map = createLykosValley();

/**
 * Takılma / titreme: iki takım her kayanın dört yanına (örtü arayarak) yerleşir.
 * Yerleştikten sonra hiçbir asker yerinde ileri-geri gidip gelmemeli (hız yönü tik tik dönmemeli).
 */
describe('titreme', () => {
  it('kaya dibine yerleşen askerler yerinde ileri-geri gidip gelmez, takım varır', () => {
    const rocks = map.features.filter((f): f is RockObstacle => f.kind === 'rock');
    const bad: string[] = [];
    let notArrived = 0;
    for (const r of rocks) {
      for (const [ox, oz, fz] of [[0, -2.5, 1], [2.5, 0, 1], [0, 2.5, -1], [-2.5, 0, -1], [1.5, -1.5, 1]]) {
        const queue = new LocalCommandQueue();
        const sim = new Simulation(map, queue, { publish: () => {} });
        const a = sim.addSquad('azap', 'a', r.x + ox * 4, r.z + oz * 4 - 6, 0, 1);
        const b = sim.addSquad('yeniceri', 'b', r.x + ox * 4 + 4, r.z + oz * 4 - 6, 0, 1);
        queue.push({ kind: 'move', squadIds: [a.id], x: r.x + ox, z: r.z + oz, faceX: 0, faceZ: fz }, 1);
        queue.push({ kind: 'move', squadIds: [b.id], x: r.x + ox + 1.5, z: r.z + oz, faceX: 0, faceZ: fz }, 1);
        for (let t = 0; t < 300; t++) sim.step();
        const w = sim.world;
        const flips = new Array(w.count).fill(0);
        const lv: [number, number][] = [];
        for (let t = 0; t < 200; t++) {
          sim.step();
          for (let e = 0; e < w.count; e++) {
            const v: [number, number] = [w.velX[e], w.velZ[e]];
            const p = lv[e];
            if (p && Math.hypot(...v) > 0.4 && Math.hypot(...p) > 0.4 && v[0] * p[0] + v[1] * p[1] < 0) flips[e]++;
            lv[e] = v;
          }
        }
        flips.forEach((n, e) => n > 2 && bad.push(`kaya ${r.x.toFixed(0)},${r.z.toFixed(0)} (${ox},${oz}) asker ${e}: ${n} kez`));
        // Ateş altında bozguna uğrayıp çekilen takım sayılmaz (sur menziline yakın kayalar)
        for (const sq of [a, b]) if (sq.moving && sq.moraleState === 'normal') notArrived++;
      }
    }
    expect(bad).toEqual([]);
    expect(notArrived).toBe(0);
  });
});


describe('kuşatma silahı titremesi', () => {
  it('top ve mancınık menzil sınırında dur-kalk döngüsüne girmez', () => {
    const queue = new LocalCommandQueue();
    const sim = new Simulation(createLykosValley(), queue, { publish: () => {} });
    setupStandardMatch(sim);
    const ais = [0, 1].map((f) => new SimpleAi(sim, f, (c) => queue.push(c, sim.tick + 1)));
    const last = new Map<number, boolean>();
    const toggles = new Map<number, number[]>();
    let worst = 0;
    while (sim.winner < 0 && sim.tick < 20 * 60 * 30) {
      for (const ai of ais) ai.update();
      sim.step();
      for (const s of sim.squads) {
        if (s.destroyed || !isSiegeUnit(s.type)) continue;
        if (last.has(s.id) && last.get(s.id) !== s.moving) {
          const arr = toggles.get(s.id) ?? [];
          arr.push(sim.tick);
          while (arr.length && arr[0] < sim.tick - 200) arr.shift();
          toggles.set(s.id, arr);
          worst = Math.max(worst, arr.length);
        }
        last.set(s.id, s.moving);
      }
    }
    // 10 saniyede en fazla birkaç dur/kalk (yeni emir, hedef değişimi); döngü olursa onlarca olur
    expect(worst).toBeLessThanOrEqual(6);
  }, 120000);
});
