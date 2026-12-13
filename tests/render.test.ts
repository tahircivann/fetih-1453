import { describe, expect, it } from 'vitest';
import { UNIT_TYPES, type UnitTypeId, isSiegeUnit } from '../src/sim/content/units';
import { ParticleSystem } from '../src/render/particles';
import { createSoldierModel, soldierTriangles } from '../src/render/soldiers';

const ids = Object.keys(UNIT_TYPES) as UnitTypeId[];

describe('asker modelleri', () => {
  it('her birim türünün modeli var ve üçgen bütçesinde (en çok 1.500)', () => {
    for (const id of ids) {
      const n = soldierTriangles(id);
      expect(n, id).toBeGreaterThan(100);
      expect(n, id).toBeLessThanOrEqual(1500);
    }
  });

  it('köşeler renk ve uzuv kimliği taşır; nişan silahı yalnız menzilli birimlerde', () => {
    for (const id of ids) {
      const { mesh, aims } = createSoldierModel(id, 4);
      const geo = mesh.geometry;
      expect(geo.getAttribute('color'), id).toBeDefined();
      const part = geo.getAttribute('aPart').array as Float32Array;
      const parts = new Set(part);
      for (const p of parts) expect(p, id).toBeGreaterThanOrEqual(0);
      for (const p of [0, 1, 2, 3, 4, 5]) expect(parts.has(p), `${id} uzuv ${p}`).toBe(true);
      const hasItem = parts.has(6) || parts.has(7);
      expect(hasItem, id).toBe(aims);
      expect(aims, id).toBe(UNIT_TYPES[id].range > 0 && !isSiegeUnit(UNIT_TYPES[id]));
    }
  });
});

describe('parçacıklar', () => {
  it('ömrü dolan parçacık silinir, bekleyen henüz çizilmez', () => {
    const ps = new ParticleSystem(8);
    ps.emit({ x: 0, y: 0, z: 0, life: 1, size: 1, color: '#fff' });
    ps.emit({ x: 0, y: 0, z: 0, life: 3, size: 1, color: '#fff', delay: 0.5 });
    ps.update(0.25);
    expect(ps.count).toBe(2);
    expect((ps.mesh.geometry as unknown as { instanceCount: number }).instanceCount).toBe(1);
    ps.update(1);
    expect(ps.count).toBe(1);
    expect((ps.mesh.geometry as unknown as { instanceCount: number }).instanceCount).toBe(1);
  });

  it('kapasite dolunca yenisi eskinin yerine yazılır', () => {
    const ps = new ParticleSystem(4);
    for (let i = 0; i < 10; i++) ps.emit({ x: i, y: 0, z: 0, life: 5, size: 1, color: '#fff' });
    expect(ps.count).toBe(4);
  });

  it('yerçekimi ve sönüm hareketi etkiler', () => {
    const ps = new ParticleSystem(2);
    ps.emit({ x: 0, y: 10, z: 0, vx: 4, life: 5, size: 1, color: '#fff', gravity: 10, drag: 1 });
    for (let i = 0; i < 10; i++) ps.update(0.1);
    const pos = (ps.mesh.geometry.getAttribute('iPos').array as Float32Array).slice(0, 3);
    expect(pos[0]).toBeGreaterThan(1);
    expect(pos[0]).toBeLessThan(4);
    expect(pos[1]).toBeLessThan(10);
  });
});
