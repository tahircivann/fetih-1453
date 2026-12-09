import { describe, expect, it } from 'vitest';
import { createLykosValley, isBlocked, sampleHeight } from '../src/sim/map';
import { groundHeight, roadAmount, roadSegments } from '../src/render/ground';
import { planVegetation } from '../src/render/nature';

const map = createLykosValley();

describe('çevre', () => {
  it('dekor arazisi harita içinde sim yüksekliğiyle aynı, kenarda kesintisiz', () => {
    for (const [x, z] of [[10, 10], [64, 60], [120, 100]]) expect(groundHeight(map, x, z)).toBe(sampleHeight(map, x, z));
    expect(Math.abs(groundHeight(map, -0.01, 40) - sampleHeight(map, 0, 40))).toBeLessThan(0.05);
  });

  it('dere harita dışında da sürer', () => {
    expect(groundHeight(map, -40, map.riverZ(-40))).toBeLessThan(map.waterLevel);
    expect(groundHeight(map, map.width + 40, map.riverZ(map.width + 40))).toBeLessThan(map.waterLevel);
  });

  it('ağaçlar oyun alanında noktaları, yolları, engelleri ve köprüleri kapatmaz; yerleşim deterministik', () => {
    const a = planVegetation(map);
    const b = planVegetation(map);
    expect(a.cypress.length).toBe(b.cypress.length);
    expect(a.olive[0]).toEqual(b.olive[0]);
    const roads = roadSegments(map);
    const bridges = map.features.filter((f) => f.kind === 'bridge');
    const trees = [...a.cypress, ...a.olive, ...a.pine, ...a.bush];
    let inMap = 0;
    for (const t of trees) {
      if (t.x < 0 || t.x > map.width || t.z < 0 || t.z > map.depth) continue;
      inMap++;
      expect(isBlocked(map, t.x, t.z)).toBe(false);
      expect(roadAmount(map, roads, t.x, t.z)).toBeLessThan(0.05);
      for (const p of map.points) expect(Math.hypot(p.x - t.x, p.z - t.z)).toBeGreaterThan(10);
      for (const br of bridges) expect(t.x > br.minX - 6 && t.x < br.maxX + 6 && t.z > br.minZ - 6 && t.z < br.maxZ + 6).toBe(false);
    }
    expect(inMap).toBeGreaterThan(10);
    expect(trees.length - inMap).toBeGreaterThan(500);
  });
});
