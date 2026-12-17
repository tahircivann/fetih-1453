import { isSiegeUnit } from './content/units';
import { sampleHeight, type GameMap } from './map';
import type { Simulation } from './simulation';
import type { Squad } from './squad';
import { RESOURCE_CAP } from './systems/economy';

export function attackAngle(s: Squad, dx: number, dz: number) {
  const facing = (dx * s.faceX + dz * s.faceZ) / (Math.hypot(dx, dz) || 1);
  return { flank: facing < 0.5, rear: facing < -0.5 };
}

interface Wreck {
  x: number;
  z: number;
  side: number;
  progress: number;
  taken: boolean;
}

const CELL = 2;
export class Tactics {
  enabled = false;
  viewer = -1;
  readonly width: number;
  readonly depth: number;
  readonly sight: Uint8Array[];
  private trees: Uint8Array;
  private spotted = [new Set<number>(), new Set<number>()];
  readonly hidden = new Set<number>();
  readonly wrecks = new Map<number, Wreck>();
  revision = 0;

  constructor(map: GameMap) {
    this.width = Math.ceil(map.width / CELL);
    this.depth = Math.ceil(map.depth / CELL);
    this.sight = [0, 1].map(() => new Uint8Array(this.width * this.depth));
    this.trees = new Uint8Array(this.width * this.depth);
    for (const tree of map.trees ?? []) this.disk(tree.x, tree.z, 5, i => this.trees[i]++);
  }

  private disk(x: number, z: number, radius: number, visit: (i: number) => void) {
    const right = Math.min(this.width - 1, Math.floor((x + radius) / CELL));
    const bottom = Math.min(this.depth - 1, Math.floor((z + radius) / CELL));
    for (let j = Math.max(0, Math.floor((z - radius) / CELL)); j <= bottom; j++) {
      for (let i = Math.max(0, Math.floor((x - radius) / CELL)); i <= right; i++) {
        if (((i + .5) * CELL - x) ** 2 + ((j + .5) * CELL - z) ** 2 <= radius ** 2) visit(j * this.width + i);
      }
    }
  }

  private cell(x: number, z: number) {
    return Math.floor(z / CELL) * this.width + Math.floor(x / CELL);
  }

  sees(side: number, s: Squad) {
    return !this.enabled || side < 0 || s.faction === side || this.spotted[side].has(s.id);
  }

  visible(s: Squad) {
    return this.sees(this.viewer, s);
  }

  lit(x: number, z: number) {
    return !this.enabled || this.viewer < 0 || this.sight[this.viewer][this.cell(x, z)] === 255;
  }

  update(sim: Simulation, tick: number) {
    if (!this.enabled || (tick !== 1 && tick % 5)) return;
    this.revision++;
    this.hidden.clear();
    for (const side of [0, 1]) {
      this.spotted[side].clear();
      const grid = this.sight[side];
      for (let i = 0; i < grid.length; i++) if (grid[i]) grid[i] = 100;
      const base = sim.base(side);
      this.disk(base.x, base.z, 26, i => grid[i] = 255);
    }
    const units = [];
    for (const s of sim.squads) {
      if (s.destroyed) continue;
      const [x, z] = sim.centroid(s);
      const high = Math.min(12, Math.max(0, sampleHeight(sim.map, x, z)) * 2);
      const posted = s.postPhase === 'held';
      const radius = (isSiegeUnit(s.type) ? 32 : 40) + high + (posted ? 10 : 0);
      this.disk(x, z, radius, i => this.sight[s.faction][i] = 255);
      units.push({ s, x, z });
      if (!posted && !s.moving && !isSiegeUnit(s.type) && tick - s.lastEngagedTick > 60 &&
          this.trees[this.cell(x, z)] >= 3) this.hidden.add(s.id);
    }
    for (const { s, x, z } of units) {
      const enemy = 1 - s.faction;
      const close = this.hidden.has(s.id) && units.some(u => u.s.faction === enemy && Math.hypot(u.x - x, u.z - z) <= 12);
      if (close) this.hidden.delete(s.id);
      if (!this.hidden.has(s.id) && this.sight[enemy][this.cell(x, z)] === 255) this.spotted[enemy].add(s.id);
    }
    for (const { s } of units) {
      if (s.currentTarget >= 0 && !this.sees(s.faction, sim.squads[s.currentTarget])) s.currentTarget = -1;
    }
    for (const gun of this.wrecks.values()) {
      if (gun.taken) continue;
      let sides = 0;
      for (const { s, x, z } of units) {
        if (sim.canCommand(s) && !isSiegeUnit(s.type) && s.post < 0 && Math.hypot(x - gun.x, z - gun.z) <= 6)
          sides |= 1 << s.faction;
      }
      const side = sides === 1 ? 0 : sides === 2 ? 1 : -1;
      if (side !== gun.side) gun.progress = 0;
      gun.side = side;
      if (side < 0 || ++gun.progress < 20) continue;
      const r = sim.economy.factions[side].resources;
      r.akce = Math.min(RESOURCE_CAP.akce, r.akce + 35);
      r.barut = Math.min(RESOURCE_CAP.barut, r.barut + 10);
      gun.taken = true;
    }
  }

  abandon(s: Squad, x: number, z: number) {
    if (this.enabled && isSiegeUnit(s.type))
      this.wrecks.set(s.id, { x, z, side: -1, progress: 0, taken: false });
  }
}
