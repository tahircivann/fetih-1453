import { describe, expect, it } from 'vitest';
import { createLykosValley, isBlocked, sampleHeight } from '../src/sim/map';
import { DECK_Y, groundHeight, renderMap, roadAmount, roadSegments } from '../src/render/ground';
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

it('yollar açık kapılardan ve köprülerden geçer, engellerin içinde kalmaz', () => {
  const visual = renderMap(map);
  const roads = roadSegments(visual);
  for (const { ax, az, bx, bz } of roads) {
    const n = Math.ceil(Math.hypot(ax - bx, az - bz) * 4);
    for (let i = 0; i <= n; i++) {
      const x = ax + (bx - ax) * i / n, z = az + (bz - az) * i / n;
      if (z >= 0) expect(isBlocked(map, x, z), `yol ${x},${z}`).toBe(false);
    }
  }
  for (const p of map.points) expect(roadAmount(map, roads, p.x, p.z), p.name).toBeGreaterThan(0.9);
  for (const f of map.features) {
    if (f.kind === 'wall' && f.gate) expect(roadAmount(map, roads, (f.minX + f.maxX) / 2, 101)).toBeGreaterThan(0.9);
    if (f.kind !== 'bridge') continue;
    const cx = (f.minX + f.maxX) / 2;
    expect(map.points.some(p => p.kind === 'zafer' && p.x === cx && p.z >= f.minZ && p.z <= f.maxZ)).toBe(true);
    for (let z = f.minZ; z <= f.maxZ; z++) {
      expect(roadAmount(map, roads, cx, z)).toBeGreaterThan(0.9);
      for (let x = f.minX; x <= f.maxX; x++) expect(sampleHeight(visual, x, z)).toBeCloseTo(DECK_Y);
    }
  }
});
