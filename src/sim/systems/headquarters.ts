import type { World } from '../ecs/world';
import type { DomainEvent } from '../events';
import type { GameMap } from '../map';
import type { Squad } from '../squad';
import { isMeleeUnit, isSiegeUnit } from '../content/units';

export const HQ_MAX_HP = 7500;
const HQ_RADIUS = 5;
/** Dibindeki yakın dövüş askeri başına saniyede hasar. */
const MELEE_DPS = 7;
const MELEE_CAP = 12;
/** Duran menzilli asker, merkez bu yakınındaysa saniyede bu kadar hasar verir. */
const RANGED_DPS = 2;
const RANGED_REACH = 20;
const RANGED_CAP = 12;
const MELEE_COOLDOWN = 20;
const DEFENSE_RANGE = 10;
const DEFENSE_COOLDOWN = 40;
const DEFENSE_DAMAGE = 10;
const DEFENSE_ARROWS = 3;
const OPEN_DEFENSE_RANGE = 16;
const OPEN_DEFENSE_ARROWS = 6;

export class HeadquartersSystem {
  readonly hp: number[];
  readonly maxHp = HQ_MAX_HP;
  readonly x: number[];
  readonly z: number[];
  private meleeCd = [0, 0];
  private defenseCd = [0, 0];
  /** Ordugâh savunması: sursuz haritada daha geniş ve yoğun (ordugâhı surlar korumaz, hızlı baskınla düşmesin). */
  private readonly defenseRange: number;
  private readonly defenseArrows: number;

  constructor(map: GameMap) {
    this.hp = [HQ_MAX_HP, HQ_MAX_HP];
    this.defenseRange = map.walledCity ? DEFENSE_RANGE : OPEN_DEFENSE_RANGE;
    this.defenseArrows = map.walledCity ? DEFENSE_ARROWS : OPEN_DEFENSE_ARROWS;
    const bases = map.points.filter((p) => p.baseOf !== undefined).sort((a, b) => a.baseOf! - b.baseOf!);
    this.x = bases.map((b) => b.x);
    this.z = bases.map((b) => b.z);
  }

  update(world: World, squads: Squad[], tick: number, events: DomainEvent[], kill: (sq: Squad, e: number) => void) {
    for (let faction = 0; faction < 2; faction++) {
      if (this.hp[faction] <= 0) continue;
      const enemy = 1 - faction;

      if (this.meleeCd[faction] > 0) this.meleeCd[faction]--;
      else {
        let attackers = 0;
        let shooters = 0;
        for (const s of squads) {
          if (s.destroyed || s.faction !== enemy || s.moraleState === 'bozgun' || isSiegeUnit(s.type)) continue;
          const melee = isMeleeUnit(s.type);
          if (!melee && s.moving) continue;
          const reach = melee ? HQ_RADIUS : Math.min(RANGED_REACH, s.type.range);
          for (const e of s.members) {
            if (!world.alive[e] || world.meleeTarget[e] >= 0) continue;
            if (Math.hypot(world.posX[e] - this.x[faction], world.posZ[e] - this.z[faction]) <= reach) {
              if (melee) attackers++;
              else shooters++;
            }
          }
        }
        if (attackers > 0 || shooters > 0) {
          const dmg = MELEE_DPS * Math.min(attackers, MELEE_CAP) + RANGED_DPS * Math.min(shooters, RANGED_CAP);
          this.applyDamage(faction, dmg, tick, events);
          this.meleeCd[faction] = MELEE_COOLDOWN;
        }
      }

      if (this.defenseCd[faction] > 0) { this.defenseCd[faction]--; continue; }
      const targets: number[] = [];
      for (const s of squads) {
        if (s.destroyed || s.faction !== enemy || s.moraleState === 'bozgun') continue;
        for (const e of s.members) {
          if (!world.alive[e]) continue;
          if (Math.hypot(world.posX[e] - this.x[faction], world.posZ[e] - this.z[faction]) <= this.defenseRange) {
            targets.push(e);
          }
        }
      }
      if (targets.length > 0) {
        for (let i = 0; i < Math.min(this.defenseArrows, targets.length); i++) {
          const e = targets[i];
          const sq = squads[world.squad[e]];
          world.stats.damage(faction, 'ordugah', sq.faction, sq.type.id, DEFENSE_DAMAGE, world.hp[e]);
          world.hp[e] -= DEFENSE_DAMAGE;
          if (world.hp[e] <= 0) {
            world.stats.kill(faction, 'ordugah');
            kill(sq, e);
          }
        }
        this.defenseCd[faction] = DEFENSE_COOLDOWN;
        events.push({ kind: 'MerkezAtesi', tick, faction });
      }
    }
  }

  splashDamage(faction: number, x: number, z: number, damage: number, tick: number, events: DomainEvent[]) {
    if (this.hp[faction] <= 0) return;
    const d = Math.hypot(x - this.x[faction], z - this.z[faction]);
    if (d > HQ_RADIUS) return;
    this.applyDamage(faction, damage * 0.8, tick, events);
  }

  private applyDamage(faction: number, amount: number, tick: number, events: DomainEvent[]) {
    const before = this.hp[faction] / this.maxHp;
    this.hp[faction] = Math.max(0, this.hp[faction] - amount);
    const after = this.hp[faction] / this.maxHp;
    for (const th of [0.75, 0.5, 0.25]) {
      if (before > th && after <= th) {
        events.push({ kind: 'MerkezHasarAldi', tick, faction, hpPct: Math.round(after * 100) });
      }
    }
    if (this.hp[faction] <= 0) {
      events.push({ kind: 'MerkezYikildi', tick, faction });
    }
  }
}
