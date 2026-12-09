import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createLykosValley, sampleHeight } from '../src/sim/map';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';
import { RangeIndicator, effectiveRange } from '../src/render/range';
import type { UnitRenderer } from '../src/render/units';

function setup() {
  const map = createLykosValley();
  const sim = new Simulation(map, new LocalCommandQueue(), { publish: () => {} }, 512, 1);
  const w = sim.world;
  // UnitRenderer'ın kullanılan yüzü: çizim konumu = sim konumu
  const units = { drawX: w.posX, drawZ: w.posZ, groundY: (x: number, z: number) => sampleHeight(map, x, z) } as unknown as UnitRenderer;
  return { sim, ind: new RangeIndicator(sim, units) };
}

const meshes = (ind: RangeIndicator) => ind.group.children.filter((c) => c.visible) as THREE.Mesh[];

describe('menzil halkası', () => {
  it('yalnız menzilli takımlara çizilir; yarıçap etkin menzil, merkez takım merkezi', () => {
    const { sim, ind } = setup();
    const gun = sim.addSquad('tufekci', 'tüfek', 40, 30, 0, 1);
    const sword = sim.addSquad('yeniceri', 'kılıç', 60, 30, 0, 1);
    ind.update(new Set([gun.id, sword.id]));
    const vis = meshes(ind);
    expect(vis.length).toBe(1);
    const pos = vis[0].geometry.attributes.position as THREE.BufferAttribute;
    const w = sim.world;
    const alive = gun.members.filter((e) => w.alive[e]);
    const cx = alive.reduce((a, e) => a + w.posX[e], 0) / alive.length;
    const cz = alive.reduce((a, e) => a + w.posZ[e], 0) / alive.length;
    // Köşe 3: kesin çizginin dış kenarı
    const r = Math.hypot(pos.getX(3) - cx, pos.getZ(3) - cz);
    expect(r).toBeCloseTo(effectiveRange(gun) + 0.12, 1);
  });

  it('sur üstünde menzil çarpanı halkaya yansır; topta ölü bölge halkası var', () => {
    const { sim, ind } = setup();
    const gun = sim.addSquad('tufekci', 'tüfek', 40, 30, 0, 1);
    gun.rangeMul = 1.25;
    expect(effectiveRange(gun)).toBeCloseTo(gun.type.range * 1.25);
    const top = sim.addSquad('sahi', 'top', 80, 24, 0, 1);
    ind.update(new Set([top.id]));
    expect(meshes(ind).length).toBe(2);
  });

  it('seçim kalkınca halka silinir', () => {
    const { sim, ind } = setup();
    const gun = sim.addSquad('okcu', 'ok', 40, 30, 0, 1);
    ind.update(new Set([gun.id]));
    expect(ind.group.children.length).toBe(2);
    ind.update(new Set());
    expect(ind.group.children.length).toBe(0);
  });
});
