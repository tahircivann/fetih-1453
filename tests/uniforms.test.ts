import { expect, it } from 'vitest';
import { calls, specialType } from '../src/sim/commanders';
import { UNIT_TYPES } from '../src/sim/content/units';
import { createSoldierModel } from '../src/render/soldiers';

for (const key of ['miners', 'guards', 'elite'] as const) {
  it(key + ' özel kıyafetini tüm detay düzeylerinde korur', () => {
    const id = calls[key]!;
    const type = specialType(key, UNIT_TYPES[id]);
    expect(type.uniform).toBe(key);
    expect(UNIT_TYPES[id]).not.toHaveProperty('uniform');
    for (const upgraded of [false, true]) {
      for (const [near, far, limit] of [[true, false, 5000], [false, false, 1500], [false, true, 350]] as const) {
        const { mesh } = createSoldierModel(id, 1, upgraded, near, far, type.uniform);
        const geometry = mesh.geometry;
        expect(geometry.index!.count / 3).toBeLessThanOrEqual(limit);
        expect(geometry.attributes.position.count).toBe(geometry.attributes.aPart.count);
        expect(geometry.boundingSphere!.radius).toBeGreaterThan(0);
        const base = createSoldierModel(id, 1, upgraded, near, far);
        expect(geometry.index!.count).not.toBe(base.mesh.geometry.index!.count);
      }
    }
  });
}
