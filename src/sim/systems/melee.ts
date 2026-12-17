import { ARMOR_TABLE, isMeleeUnit } from '../content/units';
import type { World } from '../ecs/world';
import type { DomainEvent } from '../events';
import type { Rng } from '../rng';
import { SpatialGrid } from '../spatial';
import { attackAngle } from '../tactics';
import { loseMorale, isFleeing, RETREAT_DAMAGE_MUL, type Squad } from '../squad';

/** Darbe menzili (m). */
export const MELEE_REACH = 1.6;
/** Menzilli birimler yalnızca bu kadar yakına gelen düşmanla göğüs göğüse dövüşür. */
const DEFENSIVE_RANGE = 2.2;
/** Saf yakın dövüş takımı hedefine bu mesafeden itibaren tek tek askerlere dağılır. */
const ENGAGE_RANGE = 14;
const CHARGE_SPEED = 2.4;
export const CHARGE_DAMAGE = 1.5;
const CHARGE_MORALE = 2.5;
const HIT_MORALE = 0.6;
/**
 * Yaylımcı (tüfek, arbalet) saf düzende ağır piyadenin ağır, göz önündeki hücumunu karşılar:
 * ağır zırhlının darbe ve hücumunun morale etkisi bu çarpanla azalır. Hafif piyadenin hızlı baskını yine dağıtır.
 */
const VOLLEY_LINE_MORALE = 0.4;
const RETARGET_TICKS = 10;
/** Sur üstünde yakın dövüş askerinin düşmana yöneldiği mesafe (dar yol boyunca). */
const WALL_ENGAGE = 8;
/** Saldırı emri olmadan kovalayan asker, formasyondaki yerinden bu kadar uzaklaşınca bırakır. */
const LEASH = 18;

/**
 * Yakın dövüş sistemi.
 * 1) acquire(): her askere bir düşman asker atar (meleeTarget). Hareket sistemi bu askerin üstüne yürütür.
 * 2) strike(): darbe menzilindeki asker vurur. Koşarak gelen askerin ilk darbesi hücum bonusu alır.
 */
export class MeleeSystem {
  commandMul: (s: Squad, target: Squad, flank: boolean) => number = () => 1;
  /** Takım çifti başına son hücum duyurusu (günlüğü boğmamak için). */
  private lastChargeEvent = new Map<number, number>();
  private grid: SpatialGrid;
  constructor(
    private rng: Rng,
    width: number,
    depth: number,
    capacity: number,
  ) {
    this.grid = new SpatialGrid(width, depth, capacity);
  }

  acquire(world: World, squads: Squad[], tick: number) {
    this.grid.build(world);
    for (const s of squads) {
      if (s.destroyed) continue;
      const routed = isFleeing(s);
      const meleeUnit = isMeleeUnit(s.type);
      const target = s.currentTarget >= 0 ? squads[s.currentTarget] : null;
      for (const e of s.members) {
        if (!world.alive[e]) continue;
        // Bozgun ya da hareket emriyle kopuş: yerdeki asker dövüşe girmez
        if (routed || (s.disengaging && world.onWall[e] < 0)) {
          world.meleeTarget[e] = -1;
          continue;
        }
        const cur = world.meleeTarget[e];
        const curValid = cur >= 0 && world.alive[cur] === 1 && sameLevel(world, e, cur);
        if (world.onWall[e] >= 0) {
          // Sur üstü: yalnızca sur üstündeki düşmanla (merdivenden çıkan / mevzi tutan)
          if (curValid && dist(world, e, cur) < WALL_ENGAGE && (tick + e) % RETARGET_TICKS !== 0) continue;
          world.meleeTarget[e] = this.nearestEnemyWithin(world, e, s.faction, meleeUnit ? WALL_ENGAGE : DEFENSIVE_RANGE);
          continue;
        }
        // Kopuştan sonra yerini korur: saldırı emri yoksa kendiliğinden hücuma kalkmaz
        const holding = s.holdGround && s.attackTarget < 0;
        if (meleeUnit && target && !target.destroyed && !holding) {
          // Saldıran yakın dövüş takımı: yakına gelince her asker en yakın hedef askere
          if (curValid && (tick + e) % RETARGET_TICKS !== 0) continue;
          const [v, d] = nearestMember(world, e, target);
          const leashed =
            s.attackTarget < 0 && v >= 0 && Math.hypot(world.posX[v] - s.slotX[world.slot[e]], world.posZ[v] - s.slotZ[world.slot[e]]) > LEASH;
          world.meleeTarget[e] = v >= 0 && !leashed && (d < ENGAGE_RANGE || squadDist(world, s, target) < ENGAGE_RANGE) ? v : -1;
        } else {
          // Savunma: dibine gelen düşmanla dövüş
          if (curValid && dist(world, e, cur) < DEFENSIVE_RANGE * 1.3) continue;
          world.meleeTarget[e] = this.nearestEnemyWithin(world, e, s.faction, meleeUnit ? MELEE_REACH * 2 : DEFENSIVE_RANGE);
        }
      }
    }
  }

  /** Menzil içindeki en yakın düşman asker (aynı seviyede: ikisi de yerde ya da sur üstünde). */
  private nearestEnemyWithin(world: World, e: number, faction: number, range: number): number {
    return this.grid.nearest(world, world.posX[e], world.posZ[e], range, (v) => world.faction[v] !== faction && sameLevel(world, e, v));
  }

  strike(world: World, squads: Squad[], tick: number, events: DomainEvent[], kill: (squad: Squad, e: number) => void) {
    const charges = new Set<number>();
    for (const s of squads) {
      if (s.destroyed || isFleeing(s)) continue;
      const m = s.type.melee;
      for (const e of s.members) {
        if (!world.alive[e]) continue;
        // Koşarak gelen asker hücuma hazır
        if (Math.hypot(world.velX[e], world.velZ[e]) > CHARGE_SPEED) world.charged[e] = 1;
        if (world.meleeCooldown[e] > 0) {
          world.meleeCooldown[e]--;
          continue;
        }
        const v = world.meleeTarget[e];
        if (v < 0 || !world.alive[v] || dist(world, e, v) > MELEE_REACH || !sameLevel(world, e, v)) continue;
        const target = squads[world.squad[v]];
        world.meleeCooldown[e] = m.cooldown + this.rng.int(-3, 4);
        world.lastStrike[e] = tick;
        let skill = m.skill;
        if (s.moraleState === 'sarsilmis') skill *= 0.75;
        let damage = m.damage * ARMOR_TABLE.kesici[target.type.armor];
        const angle = attackAngle(target, world.posX[e] - world.posX[v], world.posZ[e] - world.posZ[v]);
        damage *= this.commandMul(s,target,angle.flank);
        if (angle.flank && target.type.shield) damage *= 1.12;
        let morale = HIT_MORALE * (angle.rear ? 1.3 : 1);
        if (world.charged[e]) {
          damage *= CHARGE_DAMAGE;
          morale += CHARGE_MORALE;
          skill = Math.min(1, skill + 0.15);
          world.charged[e] = 0;
          if (isMeleeUnit(s.type)) charges.add(s.id * 1000 + target.id);
        }
        target.lastSuppressedTick = tick;
        if (this.rng.next() < skill) {
          // Moral yalnızca isabette düşer
          if (target.type.salvo && s.type.armor === 'agir') morale *= VOLLEY_LINE_MORALE;
          if (!target.retreating) loseMorale(target, morale);
          events.push({ kind: 'KilicTemasi', tick, x: world.posX[v], z: world.posZ[v] });
          const dealt = damage * (target.retreating ? RETREAT_DAMAGE_MUL : 1);
          world.stats.damage(s.faction, s.type.id, target.faction, target.type.id, dealt, world.hp[v]);
          world.hp[v] -= dealt;
          if (world.hp[v] <= 0) {
            world.stats.kill(s.faction, s.type.id);
            kill(target, v);
          }
        }
      }
    }
    for (const c of charges) {
      const last = this.lastChargeEvent.get(c);
      if (last !== undefined && tick - last < 200) continue;
      this.lastChargeEvent.set(c, tick);
      events.push({ kind: 'TakimHucumEtti', tick, squadId: Math.floor(c / 1000), targetId: c % 1000 });
    }
  }
}

function dist(world: World, a: number, b: number) {
  return Math.hypot(world.posX[a] - world.posX[b], world.posZ[a] - world.posZ[b]);
}

/** İki asker aynı seviyede mi (ikisi de yerde ya da ikisi de sur üstünde). */
function sameLevel(world: World, a: number, b: number) {
  return world.onWall[a] >= 0 === world.onWall[b] >= 0;
}

function nearestMember(world: World, e: number, squad: Squad): [number, number] {
  let best = -1;
  let bestD = Infinity;
  for (const v of squad.members) {
    if (!world.alive[v] || !sameLevel(world, e, v)) continue;
    const d = dist(world, e, v);
    if (d < bestD) {
      bestD = d;
      best = v;
    }
  }
  return [best, bestD];
}

function squadDist(world: World, a: Squad, b: Squad) {
  let best = Infinity;
  for (const i of a.members) {
    if (!world.alive[i]) continue;
    for (const j of b.members) if (world.alive[j]) best = Math.min(best, dist(world, i, j));
  }
  return best;
}

/** Asker göğüs göğüse dövüşüyor mu (ateş edemez). */
export function isEngaged(world: World, e: number): boolean {
  const v = world.meleeTarget[e];
  return v >= 0 && world.alive[v] === 1 && sameLevel(world, e, v) && dist(world, e, v) <= MELEE_REACH * 1.5;
}
