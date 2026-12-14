import { describe, expect, it } from 'vitest';
import { regionField } from '../src/render/territoryOverlay';
import { createLykosValley } from '../src/sim/map';

describe('bölge sınırları', () => {
  const map = createLykosValley();
  const f = regionField(map, 1);
  const at = (x: number, z: number) => Math.floor(z) * f.w + Math.floor(x);

  it('her sancak noktası kendi bölgesinin içinde, sınırdan uzakta', () => {
    for (const p of map.points) {
      const k = at(p.x, p.z);
      expect(f.region[k]).toBe(p.id);
      expect(f.border[k]).toBeGreaterThan(2);
    }
  });

  it('iki komşu noktanın ortası sınırın üstünde', () => {
    const [a, b] = [map.points[0], map.points[map.points[0].links[0]]];
    const k = at((a.x + b.x) / 2, (a.z + b.z) / 2);
    expect(f.border[k]).toBeLessThan(1.5);
    expect([a.id, b.id]).toContain(f.region[k]);
  });
});
