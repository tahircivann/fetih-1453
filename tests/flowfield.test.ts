import { describe, expect, it } from 'vitest';
import { createLykosValley } from '../src/sim/map';
import { buildFlowField, flowDirection, isReachable, nearestWalkable } from '../src/sim/nav/flowfield';

describe('flow field', () => {
  const map = createLykosValley();

  it('dere hücreleri geçilemez, köprüler geçilebilir', () => {
    const x = 48; // köprüler arası
    const z = map.riverZ(x);
    expect(map.blocked[Math.floor(z) * map.width + x]).toBe(1);
    const bx = 32;
    const bz = map.riverZ(bx + 0.5);
    expect(map.blocked[Math.floor(bz) * map.width + bx]).toBe(0);
  });

  it('akış yönlerini izleyen bir asker dereyi köprüden geçip hedefe ulaşır', () => {
    const [tx, tz] = nearestWalkable(map, 64, 85);
    const field = buildFlowField(map, Math.floor(tx), Math.floor(tz));
    let [x, z] = nearestWalkable(map, 64.5, 20.5);
    expect(isReachable(field, map, x, z)).toBe(true);
    let crossedOnBridge = false;
    for (let i = 0; i < 1000; i++) {
      const dir = flowDirection(field, map, x, z);
      if (!dir) break;
      x = Math.floor(x) + 0.5 + dir[0] * (Math.abs(dir[0]) > 0.9 ? 1 : Math.SQRT2);
      z = Math.floor(z) + 0.5 + dir[1] * (Math.abs(dir[1]) > 0.9 ? 1 : Math.SQRT2);
      if (Math.abs(z - map.riverZ(x)) < map.riverHalfWidth) crossedOnBridge = true;
    }
    expect(Math.floor(x)).toBe(Math.floor(tx));
    expect(Math.floor(z)).toBe(Math.floor(tz));
    expect(crossedOnBridge).toBe(true);
  });

  it('sur gediğinden kuzeye geçilebilir', () => {
    const field = buildFlowField(map, 62, 115);
    expect(isReachable(field, map, 62.5, 90.5)).toBe(true);
  });
});
