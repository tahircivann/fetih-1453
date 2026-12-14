import { expect, it } from 'vitest';
import { createSoldierModel, hasUpgradeLook, soldierTriangles } from '../src/render/soldiers';
import { DETAIL_LIMIT, SoldierLod } from '../src/render/soldierLod';
import { UNIT_TYPES, type UnitTypeId } from '../src/sim/content/units';

it('yakın plan modelleri yükseltmeler dahil 5.000 üçgeni aşmaz', () => {
  for (const id of Object.keys(UNIT_TYPES) as UnitTypeId[]) {
    for (const upgraded of hasUpgradeLook(id) ? [false, true] : [false]) {
      const { mesh } = createSoldierModel(id, 1, upgraded, true);
      const n = mesh.geometry.index!.count / 3;
      expect(n, id).toBeGreaterThan(soldierTriangles(id));
      expect(n, id).toBeLessThanOrEqual(5000);
    }
  }
});

it('merkezdeki canlılara öncelik verir ve yakınlaştırma eşiğinde titreşmez', () => {
  const count = 50;
  const lod = new SoldierLod(count);
  const world = { count, alive: new Uint8Array(count).fill(1),
    posX: Float32Array.from({ length: count }, (_, i) => i / 4), posZ: new Float32Array(count) };
  world.alive[0] = 0;
  const target = { x: 0, z: 0 };
  lod.update({ height: 28, target }, world);
  expect(lod.active.size).toBe(0);
  lod.update({ height: 25, target }, world);
  expect([...lod.active]).toEqual(Array.from({ length: DETAIL_LIMIT }, (_, i) => i + 1));
  lod.update({ height: 28, target }, world);
  expect(lod.active.size).toBe(DETAIL_LIMIT);
  lod.update({ height: 30, target }, world);
  expect(lod.active.size).toBe(0);
});
