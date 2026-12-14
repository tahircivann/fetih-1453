import { Box3, Mesh, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { gateHeight } from '../src/render/architecture';
import { wallBase } from '../src/render/height';
import { Effects } from '../src/render/particles';
import { SiegeRenderer } from '../src/render/siege';
import { createLykosValley } from '../src/sim/map';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';

function scene(x: number, z: number, direction: number, closed = false) {
  const map = createLykosValley();
  const queue = new LocalCommandQueue();
  const sim = new Simulation(map, queue, { publish: () => {} });
  if (closed) sim.rampart.setGate(sim.world, 1, false, 0, []);
  const squad = sim.addSquad('manganon', 'Mancınık', x, z, 0, direction);
  const renderer = new SiegeRenderer(sim, map, new Effects());
  renderer.update(1, 1 / 60);
  const model = renderer.group.children.find(c => c.type === 'Group')!;
  return { map, queue, sim, squad, renderer, model };
}

it('mancınığın çizilen gövdesi sur, kule ve kapalı kapının dışında kalır', () => {
  for (const [x, edge] of [[82, 102], [56, 103], [62, 102], [33, 102], [95, 102]]) {
    const { sim, renderer, model, squad } = scene(x, edge + 1.5, -1, true);
    expect(sim.rampart.standingGates(1).every(g => !g.feature.open)).toBe(true);
    for (const angle of [0, Math.PI / 3, Math.PI / 2, Math.PI, -Math.PI / 4]) {
      squad.faceX = Math.sin(angle);
      squad.faceZ = Math.cos(angle);
      renderer.update(1, 1);
      expect(new Box3().setFromObject(model, true).min.z).toBeGreaterThan(edge);
    }
  }
});

it('mancınık üç açık kapıdan da kemere ve kanatlara değmeden geçer', () => {
  for (const x of [33, 62, 95]) for (const dir of [-1, 1]) {
    const { sim, queue, squad, renderer, model, map } = scene(x, 101 - 11 * dir, dir);
    const gate = sim.rampart.standingGates(1).find(g => g.feature.minX < x && g.feature.maxX > x)!.feature;
    const base = wallBase(map, gate);
    queue.push({ kind: 'move', squadIds: [squad.id], x, z: 101 + 11 * dir, faceX: 0, faceZ: dir }, 1);
    let crossed = false;
    const v = new Vector3();
    for (let i = 0; i < 500; i++) {
      sim.step();
      renderer.update(1, 0.05);
      if ((model.position.z - 101) * dir > 7) break;
      if (Math.abs(model.position.z - 101) > 5 || i % 5) continue;
      crossed = true;
      model.updateMatrixWorld(true);
      model.traverse(o => {
        if (!(o instanceof Mesh)) return;
        const pos = o.geometry.attributes.position;
        for (let k = 0; k < pos.count; k++) {
          v.fromBufferAttribute(pos, k).applyMatrix4(o.matrixWorld);
          if (v.z < 99.8 || v.z > 102.2) continue;
          const dx = Math.abs(v.x - x);
          const half = (gate.maxX - gate.minX) / 2;
          if (dx > half - .25 || v.y > base + gateHeight(dx / half)) {
            throw new Error(`Kapı ${x} kesişmesi: ${v.toArray()}`);
          }
        }
      });
    }
    expect(crossed).toBe(true);
    expect((model.position.z - 101) * dir).toBeGreaterThan(7);
  }
});

it('yıkılan duvar çizim konumunu sınırlamaz', () => {
  const { sim, renderer, model } = scene(82, 103.5, -1);
  const wall = sim.siege.walls.find(w => w.feature.minX <= 82 && w.feature.maxX > 82)!;
  sim.siege.damageWall(wall, wall.maxHp, 1, []);
  renderer.update(1, 1 / 60);
  expect(model.position.z).toBeLessThan(104.5);
});
