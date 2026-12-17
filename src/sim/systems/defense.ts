import type { World } from '../ecs/world';
import { hasLineOfSight, type GameMap } from '../map';
import type { Rng } from '../rng';
import type { Squad } from '../squad';
import type { CombatSystem } from './combat';
import type { SiegeSystem } from './siege';

/** Sabit muhafız: kule ya da ordugâh. Kendi takımı yoktur; menzildeki düşman askerlere ok yağdırır. */
export interface Garrison {
  name: string;
  faction: number;
  x: number;
  z: number;
  range: number;
  /** Bir yaylımdaki ok sayısı. */
  volley: number;
  /** Yaylımlar arası tick. */
  cooldown: number;
  damage: number;
  accuracy: number;
  suppression: number;
  /** Bağlı olduğu kule (yıkılınca susar); −1 = ordugâh. */
  wallId: number;
  timer: number;
}

/** Ordugâh muhafızı yalnızca üssün dibini korur: okçular dışarıdan karşılık verebilsin, merkeze yürümek mümkün olsun. */
export const BASE_GARRISON_RANGE = 20;
const BASE_GARRISON = { range: BASE_GARRISON_RANGE, volley: 8, cooldown: 40, damage: 10, accuracy: 0.5, suppression: 1.5 };
const TOWER_GARRISON = { range: 22, volley: 2, cooldown: 60, damage: 8, accuracy: 0.4, suppression: 1 };
const IDLE_RECHECK = 5;

/**
 * Savunma sistemi: ordugâhlar doğma noktasını, sur kuleleri kapının önünü korur.
 * Kule yıkılınca muhafızı da susar: kuşatmanın ikinci amacı.
 */
export class DefenseSystem {
  sees: (side: number, target: Squad) => boolean = () => true;
  readonly garrisons: Garrison[] = [];

  constructor(
    private map: GameMap,
    private siege: SiegeSystem,
    private rng: Rng,
  ) {
    for (const p of map.points) {
      if (p.baseOf === undefined) continue;
      this.garrisons.push({ name: `${p.name} muhafızları`, faction: p.baseOf, x: p.x, z: p.z, wallId: -1, timer: 0, ...BASE_GARRISON });
    }
    for (const w of siege.walls) {
      const f = w.feature;
      if (!f.tower || f.owner === undefined) continue;
      this.garrisons.push({ name: 'Kule muhafızları', faction: f.owner, x: (f.minX + f.maxX) / 2, z: (f.minZ + f.maxZ) / 2, wallId: w.id, timer: 0, ...TOWER_GARRISON });
    }
  }

  isActive(g: Garrison): boolean {
    return g.wallId < 0 || this.siege.isStanding(g.wallId);
  }

  update(world: World, squads: Squad[], tick: number, combat: CombatSystem) {
    for (const g of this.garrisons) {
      if (!this.isActive(g)) continue;
      if (--g.timer > 0) continue;
      const victims: number[] = [];
      for (const s of squads) {
        if (s.destroyed || s.faction === g.faction || !this.sees(g.faction, s)) continue;
        for (const e of s.members) {
          if (!world.alive[e] || Math.hypot(world.posX[e] - g.x, world.posZ[e] - g.z) > g.range) continue;
          // Görüş hattı: ordugâh muhafızı surun ardını göremez (kapı / gedik açıksa görür); kule kendi gövdesinin üstünden bakar
          const skip = g.wallId >= 0 ? 3 : 0;
          if (!hasLineOfSight(this.map, g.x, g.z, world.posX[e], world.posZ[e], skip, world.onWall[e] >= 0 ? 3 : 0)) continue;
          victims.push(e);
        }
      }
      if (!victims.length) {
        g.timer = IDLE_RECHECK;
        continue;
      }
      g.timer = g.cooldown;
      for (let i = 0; i < g.volley; i++) {
        const v = victims[this.rng.int(0, victims.length)];
        combat.garrisonShot(world, squads[world.squad[v]], v, g.x, g.z, g, tick);
      }
    }
  }
}
