import { ARMOR_TABLE, isMeleeUnit, isSiegeUnit, paviseMul, rangedResist, shotArmorMul, type ProjectileKind } from '../content/units';
import type { World } from '../ecs/world';
import type { DomainEvent } from '../events';
import { Cover, coverAgainst, hasLineOfSight, type GameMap } from '../map';
import type { Rng } from '../rng';
import { loseMorale, isFleeing, RETREAT_DAMAGE_MUL, type Squad } from '../squad';
import { isEngaged } from './melee';

/** Saf yakın dövüş takımlarının kendiliğinden hedef aldığı mesafe. */
export const MELEE_AGGRO = 12;

/** Uçuştaki mermi. Render bunları okuyup ok / kurşun izi çizer. */
import { attackAngle } from '../tactics';

export interface Projectile {
  id: number;
  kind: ProjectileKind;
  shooterSquad: number;
  shooter: number;
  targetSquad: number;
  target: number;
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  fireTick: number;
  arriveTick: number;
  hit: boolean;
  damage: number;
  /** Hedef takımın moralinden düşecek miktar (örtüye göre ayarlı). */
  suppression: number;
  /** İstatistik: atan taraf ve kaynak (birim türü, 'kule' ya da 'ordugah'). */
  srcFaction: number;
  srcKey: string;
}

const RETARGET_INTERVAL = 10;
export const MOVING_ACCURACY = 0.6;
const SHAKEN_ACCURACY = 0.7;
const HEAVY_COVER_ACCURACY = 0.6;
const HEAVY_COVER_DAMAGE = 0.5;
const LIGHT_COVER_DAMAGE = 0.75;
const ELEVATION_BONUS = 0.15;
/** Göğüs göğüse yaylım (namlu dayayarak): kurşun ve civata dipten iki kat işler, ıskalamak zordur. */
const POINT_BLANK_DAMAGE = 2;
const POINT_BLANK_ACCURACY = 1;
/** Hücum coşkusu: hedefine yürüyen yakın dövüş takımı ok yağmuruyla kolay sinmez (kayıp yine işler). Kurşun yaylımı hücumu kırabilir. */
export const CHARGE_ARROW_SUPPRESSION = 0.75;
/** Kurşun ve civata ağır zırhlıyı sarsar: zırhını delen yaylım moralini daha çok kırar. */
export const ARMOR_PIERCE_SUPPRESSION = 1.55;
/**
 * Kalkanlı yakın dövüşçü kurşunu kalkanla karşılar: hasar ve baskı azalır, zırh delinmez.
 * Skutatoi'nin büyük kalkanı (skutarion) Azap ve Milis'in küçük kalkanından çok daha fazla tutar.
 */
export const SHIELD_VS_BULLET: Record<'hafif' | 'agir', { damage: number; suppression: number }> = {
  hafif: { damage: 0.85, suppression: 1 },
  agir: { damage: 0.6, suppression: 0.6 },
};
/** Takımın tamamının ölümü bu kadar moral eder: büyük takımda tek kayıp daha az sarsar. */
const SQUAD_DEATH_MORALE = 50;

export function aliveMembers(world: World, squad: Squad): number[] {
  return squad.members.filter((e) => world.alive[e]);
}

/** Takımlar arası en kısa asker mesafesi. */
export function squadDistance(world: World, a: Squad, b: Squad): number {
  let best = Infinity;
  for (const i of a.members) {
    if (!world.alive[i]) continue;
    for (const j of b.members) {
      if (!world.alive[j]) continue;
      const d = Math.hypot(world.posX[i] - world.posX[j], world.posZ[i] - world.posZ[j]);
      if (d < best) best = d;
    }
  }
  return best;
}

/**
 * Savaş sistemi: takım düzeyinde hedef seçimi (CoH türündeki gibi), asker düzeyinde atış.
 * Tüm zar atışları simülasyonun tohumlu RNG'siyle → deterministik.
 */
export class CombatSystem {
  commandMul: (s: Squad, target: Squad, flank: boolean) => number = () => 1;
  losSkip = (wall: number): number => wall >= 0 ? 3 : 0;
  sees: (side: number, target: Squad) => boolean = () => true;
  abandon: (s: Squad, x: number, z: number) => void = () => {};
  readonly projectiles: Projectile[] = [];
  private nextId = 1;
  /** Sur üstündeki hedefin örtüsü (sur sistemi bağlar). */
  wallCover: (wallId: number, fromX: number, fromZ: number, shooterOnWall: boolean) => Cover = () => Cover.Yok;
  onKill: (deadFaction: number, tick: number, events: DomainEvent[]) => void = () => {};
  damageMul: (faction: number, unitTypeId: string) => number = () => 1;

  constructor(
    private map: GameMap,
    private rng: Rng,
  ) {}

  update(world: World, squads: Squad[], tick: number, events: DomainEvent[]) {
    this.retarget(world, squads, tick);
    this.fire(world, squads, tick, events);
    this.resolve(world, squads, tick, events);
  }

  private retarget(world: World, squads: Squad[], tick: number) {
    for (const s of squads) {
      if (s.destroyed) continue;
      if (isFleeing(s)) {
        s.currentTarget = -1;
        continue;
      }
      if (s.attackTarget >= 0 && (squads[s.attackTarget].destroyed || !this.sees(s.faction, squads[s.attackTarget]))) s.attackTarget = -1;
      // Topçunun elle verilen emri otomatik hedef taramasını beklemez.
      if (s.attackTarget >= 0 && isSiegeUnit(s.type)) {
        s.currentTarget = s.attackTarget;
        continue;
      }
      if ((tick + s.id) % RETARGET_INTERVAL !== 0) continue;
      const melee = isMeleeUnit(s.type);
      // Yakın dövüş takımı saldırı emrindeyse hedefini mesafeden bağımsız izler
      const range = s.type.range * s.rangeMul;
      if (s.attackTarget >= 0 && (melee || squadDistance(world, s, squads[s.attackTarget]) <= range)) {
        s.currentTarget = s.attackTarget;
        continue;
      }
      let best = -1;
      let bestD = melee ? MELEE_AGGRO : range;
      for (const o of squads) {
        if (o.destroyed || o.faction === s.faction || !this.sees(s.faction, o)) continue;
        const d = squadDistance(world, s, o);
        if (d <= bestD) {
          bestD = d;
          best = o.id;
        }
      }
      s.currentTarget = best;
    }
  }

  private fire(world: World, squads: Squad[], tick: number, events: DomainEvent[]) {
    for (const s of squads) {
      if (s.destroyed || isMeleeUnit(s.type) || isSiegeUnit(s.type)) continue;
      const t = s.type;
      const target = s.currentTarget >= 0 ? squads[s.currentTarget] : null;
      let salvoReady = true;
      if (t.salvo) {
        for (const e of s.members) if (world.alive[e] && world.cooldown[e] > 0) salvoReady = false;
      }
      let shooter = -1;
      let count = 0;
      for (const e of s.members) {
        if (!world.alive[e]) continue;
        if (world.cooldown[e] > 0) {
          world.cooldown[e]--;
          continue;
        }
        if ((s.moving && !t.fireOnMove) || (t.salvo && !salvoReady)) continue;
        if (isEngaged(world, e)) {
          // Yaylımcı (tüfek, arbalet) göğüs göğüse de dibindekine ateş eder (namlu dayayarak); okçu edemez
          const mt = world.meleeTarget[e];
          if (!t.salvo || mt < 0 || !world.alive[mt]) continue;
          this.shoot(world, s, e, squads[world.squad[mt]], mt, tick, true);
          world.cooldown[e] = t.cooldown;
          count++;
          shooter = e;
          continue;
        }
        if (!target) continue;
        const victim = this.pickVictim(world, e, target, t.range * s.rangeMul);
        if (victim < 0) continue;
        this.shoot(world, s, e, target, victim, tick);
        const jitter = t.salvo ? 0 : this.rng.int(-Math.floor(t.cooldown * 0.2), Math.floor(t.cooldown * 0.2) + 1);
        world.cooldown[e] = t.cooldown + jitter;
        count++;
        shooter = e;
      }
      if (shooter >= 0) {
        events.push({ kind: 'MenzilliAtes', count, x: world.posX[shooter], z: world.posZ[shooter], tick, squadId: s.id, projectile: t.projectile });
      }
    }
  }

  /** Menzil ve görüş hattındaki hedef askerlerden birini rastgele seçer (yakınlara ağırlık). */
  private pickVictim(world: World, shooter: number, target: Squad, range: number): number {
    const x = world.posX[shooter];
    const z = world.posZ[shooter];
    const candidates: number[] = [];
    for (const v of target.members) {
      if (!world.alive[v]) continue;
      const d = Math.hypot(world.posX[v] - x, world.posZ[v] - z);
      if (d > range) continue;
      if (!hasLineOfSight(this.map, x, z, world.posX[v], world.posZ[v], this.losSkip(world.onWall[shooter]), this.losSkip(world.onWall[v]))) continue;
      candidates.push(v);
    }
    if (!candidates.length) return -1;
    return candidates[this.rng.int(0, candidates.length)];
  }

  private shoot(world: World, s: Squad, shooter: number, target: Squad, victim: number, tick: number, pointBlank = false) {
    const t = s.type;
    const sx = world.posX[shooter];
    const sz = world.posZ[shooter];
    const vx = world.posX[victim];
    const vz = world.posZ[victim];
    const dist = Math.hypot(vx - sx, vz - sz);
    const onWall = world.onWall[shooter] >= 0;
    const cover = this.coverOf(world, victim, sx, sz, onWall);

    let accuracy = t.accuracy * (1 - (t.falloff ?? 0.4) * Math.min(1, dist / (t.range * s.rangeMul)));
    if (s.moving) accuracy *= t.moveAccuracy ?? MOVING_ACCURACY;
    // Dipten atış: tüfek de arbalet de aynı isabetle (namlu dayayarak ıskalamak zor)
    if (pointBlank) accuracy = POINT_BLANK_ACCURACY;
    if (s.moraleState === 'sarsilmis') accuracy *= SHAKEN_ACCURACY;
    if (cover === Cover.Agir) accuracy *= HEAVY_COVER_ACCURACY;
    // Yüksekten atış bonusu: sur üstü her silaha, tepe yalnızca oklara
    if (onWall && world.onWall[victim] < 0) accuracy += ELEVATION_BONUS;
    else if (t.projectile === 'ok' && sampleElevation(this.map, sx, sz) - sampleElevation(this.map, vx, vz) > 1) {
      accuracy += ELEVATION_BONUS;
    }

    const angle = attackAngle(target, sx - vx, sz - vz);
    const resist = rangedResist(target.type, t.damageType);
    // Pavez oka karşı korur, kurşun ve civatayı durdurmaz
    const pavise = !angle.flank && t.damageType === 'delici' ? paviseMul(target) : 1;
    const shielded = !angle.flank && t.damageType === 'mermi' && target.type.shield && isMeleeUnit(target.type);
    const shield = shielded ? SHIELD_VS_BULLET[target.type.armor === 'agir' ? 'agir' : 'hafif'] : { damage: 1, suppression: 1 };
    const charging = t.damageType === 'delici' && isMeleeUnit(target.type) && target.moving && target.currentTarget >= 0 && !isFleeing(target);
    let damage = t.damage * shotArmorMul(t.damageType, target.type.armor, isMeleeUnit(target.type)) * resist.damage * pavise * shield.damage * this.commandMul(s,target,angle.flank) * this.damageMul(s.faction, s.type.id);
    if (cover === Cover.Agir) damage *= HEAVY_COVER_DAMAGE;
    else if (cover === Cover.Hafif) damage *= LIGHT_COVER_DAMAGE;
    if (angle.flank && target.type.shield && t.damageType === 'delici') damage *= 1.12;
    if (pointBlank) damage *= POINT_BLANK_DAMAGE;

    const hit = this.rng.next() < accuracy;
    let toX = vx;
    let toZ = vz;
    if (!hit) {
      // Iska: hedefin çevresine düşer
      toX += this.rng.range(-2.5, 2.5);
      toZ += this.rng.range(-2.5, 2.5);
    }
    const flight = Math.max(1, Math.ceil((dist / t.projectileSpeed) * 20));
    this.projectiles.push({
      id: this.nextId++,
      kind: t.projectile,
      shooterSquad: s.id,
      srcFaction: s.faction,
      srcKey: s.type.id,
      shooter,
      targetSquad: target.id,
      target: victim,
      fromX: sx,
      fromZ: sz,
      toX,
      toZ,
      fireTick: tick,
      arriveTick: tick + flight,
      hit,
      damage,
      suppression: t.suppression * (angle.rear ? 1.3 : 1) * resist.suppression * pavise * shield.suppression * (charging ? CHARGE_ARROW_SUPPRESSION : 1) * (t.damageType === 'mermi' && target.type.armor === 'agir' && !shielded ? ARMOR_PIERCE_SUPPRESSION : 1) * (cover === Cover.Agir ? 0.5 : cover === Cover.Hafif ? 0.8 : 1),
    });
  }

  /** Muhafız atışı (kule / ordugâh): takımsız atıcı, aynı mermi ve isabet kuralları. */
  garrisonShot(world: World, target: Squad, victim: number, fromX: number, fromZ: number, g: { damage: number; accuracy: number; suppression: number; range: number; faction: number; wallId: number }, tick: number) {
    const vx = world.posX[victim];
    const vz = world.posZ[victim];
    const dist = Math.hypot(vx - fromX, vz - fromZ);
    const cover = this.coverOf(world, victim, fromX, fromZ, false);
    let accuracy = g.accuracy * (1 - 0.4 * (dist / g.range));
    if (cover === Cover.Agir) accuracy *= HEAVY_COVER_ACCURACY;
    const resist = rangedResist(target.type, 'delici');
    const pavise = paviseMul(target);
    let damage = g.damage * ARMOR_TABLE.delici[target.type.armor] * resist.damage * pavise;
    if (cover === Cover.Agir) damage *= HEAVY_COVER_DAMAGE;
    else if (cover === Cover.Hafif) damage *= LIGHT_COVER_DAMAGE;
    const hit = this.rng.next() < accuracy;
    const toX = hit ? vx : vx + this.rng.range(-2.5, 2.5);
    const toZ = hit ? vz : vz + this.rng.range(-2.5, 2.5);
    this.projectiles.push({
      id: this.nextId++,
      kind: 'ok',
      shooterSquad: -1,
      srcFaction: g.faction,
      srcKey: g.wallId >= 0 ? 'kule' : 'ordugah',
      shooter: -1,
      targetSquad: target.id,
      target: victim,
      fromX,
      fromZ,
      toX,
      toZ,
      fireTick: tick,
      arriveTick: tick + Math.max(1, Math.ceil((dist / 32) * 20)),
      hit,
      damage,
      suppression: g.suppression * resist.suppression * pavise * (cover === Cover.Agir ? 0.5 : cover === Cover.Hafif ? 0.8 : 1),
    });
  }

  /** Hedef askerin, verilen yerden gelen ateşe karşı örtüsü (sur üstündeyse mazgallar). */
  private coverOf(world: World, victim: number, fromX: number, fromZ: number, shooterOnWall: boolean): Cover {
    const w = world.onWall[victim];
    if (w >= 0) return this.wallCover(w, fromX, fromZ, shooterOnWall);
    return coverAgainst(this.map, world.posX[victim], world.posZ[victim], fromX, fromZ);
  }

  /** Aynı hedefe iki saniye içinde en az 90° açıyla ateş eden farklı takımlar. */
  private suppression(target: Squad, shot: Projectile, tick: number): number {
    if (shot.shooterSquad < 0 || !shot.suppression) return shot.suppression;
    const sources = target.incomingFire ??= new Map();
    const dx = shot.fromX - shot.toX;
    const dz = shot.fromZ - shot.toZ;
    if (dx * dx + dz * dz < 1) return shot.suppression;
    let crossed = false;
    for (const [id, source] of sources) {
      if (tick - source.tick > 40) sources.delete(id);
      else if (id !== shot.shooterSquad && dx * source.dx + dz * source.dz <= 0) crossed = true;
    }
    sources.set(shot.shooterSquad, { tick, dx, dz });
    if (crossed) target.crossfireUntil = tick + 40;
    return crossed ? shot.suppression * 1.2 : shot.suppression;
  }

  private resolve(world: World, squads: Squad[], tick: number, events: DomainEvent[]) {
    let write = 0;
    for (let i = 0; i < this.projectiles.length; i++) {
      const p = this.projectiles[i];
      if (p.arriveTick > tick) {
        this.projectiles[write++] = p;
        continue;
      }
      const target = squads[p.targetSquad];
      if (!target.destroyed) {
        // Geri çekilen takımın morali ateşle düşmez (bozguna uğrayıp emirden çıkmasın)
        if (!target.retreating) loseMorale(target, this.suppression(target, p, tick));
        target.lastSuppressedTick = tick;
      }
      if (p.hit && world.alive[p.target]) {
        if (p.kind !== 'kursun') events.push({ kind: 'OkIsabeti', tick, x: p.toX, z: p.toZ });
        const dmg = p.damage * (target.retreating ? RETREAT_DAMAGE_MUL : 1);
        world.stats.damage(p.srcFaction, p.srcKey, target.faction, target.type.id, dmg, world.hp[p.target]);
        world.hp[p.target] -= dmg;
        if (world.hp[p.target] <= 0) {
          world.stats.kill(p.srcFaction, p.srcKey);
          this.kill(world, target, p.target, tick, events);
        }
      }
    }
    this.projectiles.length = write;
  }

  kill(world: World, squad: Squad, e: number, tick: number, events: DomainEvent[]) {
    world.alive[e] = 0;
    world.diedAt[e] = tick;
    world.velX[e] = world.velZ[e] = 0;
    world.meleeTarget[e] = -1;
    loseMorale(squad, SQUAD_DEATH_MORALE / squad.type.size);
    events.push({ kind: 'AskerOldu', tick, squadId: squad.id, entity: e });
    world.stats.loss(squad.faction, squad.type.id);
    this.onKill(squad.faction, tick, events);
    if (aliveMembers(world, squad).length === 0) {
      this.abandon(squad, world.posX[e], world.posZ[e]);
      squad.destroyed = true;
      squad.moving = false;
      events.push({ kind: 'TakimYokOldu', tick, squadId: squad.id });
    }
  }
}

function sampleElevation(map: GameMap, x: number, z: number): number {
  const gx = Math.max(0, Math.min(map.width, Math.round(x)));
  const gz = Math.max(0, Math.min(map.depth, Math.round(z)));
  return map.heights[gz * (map.width + 1) + gx];
}
