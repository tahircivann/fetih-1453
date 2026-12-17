import { expect, it } from 'vitest';
import { makeBombard } from '../src/render/bombards';

for (const kind of ['sahi', 'great', 'hafifTop'] as const) {
  it(kind + ' üç detay düzeyinde bütçeye uyar ve geri tepmeyi korur', () => {
    const cache = new Map();
    const gun = makeBombard(kind, cache);
    const second = makeBombard(kind, cache);
    const original = gun.barrel.geometry;
    expect(second.barrel.geometry).toBe(original);
    gun.barrel.position.z = -0.3;
    let previous = Infinity;
    for (const [height, limit] of [[20, 8000], [50, 2500], [90, 600]]) {
      gun.root.userData.detail(height);
      const n = (gun.barrel.geometry.attributes.position.count + gun.carriage.geometry.attributes.position.count) / 3;
      expect(n).toBeGreaterThan(0);
      expect(n).toBeLessThan(previous);
      expect(n).toBeLessThanOrEqual(limit);
      expect(gun.barrel.position.z).toBe(-0.3);
      previous = n;
    }
    gun.root.userData.detail(20);
    expect(gun.barrel.geometry).toBe(original);
    expect(second.barrel.position.z).toBe(0.3);
  });
}
