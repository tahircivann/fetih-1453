import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/ecs/world';
import { Rng } from '../src/sim/rng';
import { SpatialGrid } from '../src/sim/spatial';

describe('uzamsal ızgara', () => {
  it('en yakın düşman araması kaba kuvvetle aynı sonucu verir', () => {
    const rng = new Rng(11);
    const world = new World(1024);
    for (let i = 0; i < 600; i++) world.spawn(rng.next() * 128, rng.next() * 128, i % 2, 0, 0);
    for (let i = 0; i < 50; i++) world.alive[i * 7] = 0; // ölüler atlanmalı
    const grid = new SpatialGrid(128, 128, 1024);
    grid.build(world);
    for (const range of [2.2, 8, 14]) {
      for (let e = 0; e < world.count; e += 3) {
        if (!world.alive[e]) continue;
        const accept = (v: number) => world.faction[v] !== world.faction[e];
        let brute = -1;
        let bestD = range;
        for (let v = 0; v < world.count; v++) {
          if (!world.alive[v] || !accept(v)) continue;
          const d = Math.hypot(world.posX[v] - world.posX[e], world.posZ[v] - world.posZ[e]);
          if (d < bestD) {
            bestD = d;
            brute = v;
          }
        }
        expect(grid.nearest(world, world.posX[e], world.posZ[e], range, accept)).toBe(brute);
      }
    }
  });
});
