import { ARMOR_TABLE, isMeleeUnit, isSiegeUnit, type ProjectileKind } from '../content/units';
import type { World } from '../ecs/world';
import type { DomainEvent } from '../events';
import { Cover, coverAgainst, firstObstruction, hasLineOfSight, recomputeCover, type GameMap, type WallObstacle } from '../map';
import type { Rng } from '../rng';
import { loseMorale, isFleeing, RETREAT_DAMAGE_MUL, type Squad } from '../squad';

/** Yıkılabilir sur parçası: harita özelliğine (WallObstacle) bağlı can durumu. */
import { isLowWall, isHouse } from '../map';

export interface WallSegment {
  id: number;
  feature: WallObstacle;
  hp: number;
  maxHp: number;
}

/** Uçuştaki gülle / taş. Render bunları okuyup yay çizer, düştüğü yerde toz kaldırır. */
export interface SiegeShot {
  id: number;
  kind: ProjectileKind;
  shooterSquad: number;
  faction: number;
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  fireTick: number;
  arriveTick: number;
  /** Hedef sur parçası (−1 = takıma atış). */
  wallId: number;
  /** Gülle surun gövdesine isabet etti mi. */
  wallHit: boolean;
  wallDamage: number;
  splashRadius: number;
  splashDamage: number;
  suppression: number;
  indirect: boolean;
  /** Hafif zırhlı yakın dövüş piyadesine (Azap, Milis) alan hasarı çarpanı. */
  lightMul: number;
  /** Orta ve ağır zırhlı yakın dövüş piyadesine alan hasarı çarpanı. */
  heavyMul: number;
  /** Kuşatma silahı mürettebatına alan hasarı çarpanı. */
  siegeMul: number;
  /** Atış anında açıkta olan Şahi. Sur gerisinden gelen atışlar bu avantajı almaz. */
  exposedSahi: number;
  staticMul: number;
}

/** Yakın zamanda düşen atış (render: toz bulutu). */
export interface Impact {
  id: number;
  x: number;
  z: number;
  tick: number;
  wall: boolean;
}

const SEGMENT_HP_PER_M = 250;
const TOWER_HP = 2600;
const GATE_HP = 2400;
/** Poterne: küçük yan kapı, ana kapıdan zayıf. */
const POSTERN_HP = 1400;
const FIRST_SHOT_DELAY = 60;
/** Saçmanın açıkta duran top mürettebatına etkisi (piyadeye ek çarpanın bu kadarı): topun arkasında kısmen korunur. */
const CANISTER_CREW = 0.5;
const WALL_HIT_MARGIN = 0.9;
const INDIRECT_COVER = 0.75;
const HEAVY_COVER_SPLASH = 0.5;
/** Alan hasarının moral etkisi bu yarıçapın katı kadar uzağa yayılır. */
const SUPPRESSION_REACH = 2;

/**
 * Kuşatma sistemi: topçu / mancınık atışları, alan hasarı ve sur parçalarının yıkılması.
 * Sur yıkılınca harita engelleri ve örtü güncellenir, yol bulma önbelleği temizlenir.
 */
export class SiegeSystem {
  /** Teknoloji: kuşatma menzili eki ve alan hasarı çarpanı (simülasyon bağlar). */
  rangeBonus: (faction: number) => number = () => 0;
  splashMul: (faction: number) => number = () => 1;
  readonly walls: WallSegment[] = [];
  readonly shots: SiegeShot[] = [];
  readonly impacts: Impact[] = [];
  readonly blockedShot = new Map<number, 'near' | 'far' | 'blocked'>();
  /** Takımın son atış tick'i (render: geri tepme, duman). */
  readonly lastFire = new Map<number, number>();
  private cooldown = new Map<number, number>();
  /** Kurulma süresi kalan kuşatma takımları (tick). */
  private setup = new Map<number, number>();

  /** Kurulmakta mı (HUD): yer değiştirdikten sonra ateşe hazır değil. */
  isSettingUp(squadId: number): boolean {
    return (this.setup.get(squadId) ?? 0) > 0;
  }
  readyInTicks(id: number) {
    return Math.max(this.setup.get(id) ?? 0, this.cooldown.get(id) ?? 0);
  }

  effectiveRange(s: Squad) {
    return s.type.range + this.rangeBonus(s.faction);
  }

  private nextId = 1;

  constructor(
    private map: GameMap,
    private rng: Rng,
    private onMapChanged: () => void,
  ) {
    for (const f of map.features) {
      if (f.kind !== 'wall') continue;
      if (isHouse(f) || isLowWall(f)) f.destructible = true;
      if (!f.destructible) continue;
      const maxHp = isLowWall(f) ? 220 : isHouse(f) ? 900 : f.timber ? 1300 : f.tower ? TOWER_HP : f.postern ? POSTERN_HP : f.gate ? GATE_HP : (f.maxX - f.minX) * SEGMENT_HP_PER_M;
      this.walls.push({ id: this.walls.length, feature: f, hp: f.destroyed ? 0 : maxHp, maxHp });
    }
  }

  isStanding(id: number): boolean {
    const w = this.walls[id];
    return !!w && !w.feature.destroyed;
  }

  /** Sur parçasının verilen noktaya en yakın kenar noktası. */
  wallPoint(wall: WallSegment, x: number, z: number): [number, number] {
    const f = wall.feature;
    return [Math.max(f.minX, Math.min(f.maxX, x)), Math.max(f.minZ, Math.min(f.maxZ, z))];
  }

  /** Noktaya (yarıçap içinde) değen ayakta sur parçası. */
  wallAt(x: number, z: number, margin = 1.2): WallSegment | null {
    for (const w of this.walls) {
      if (w.feature.destroyed) continue;
      const f = w.feature;
      if (x >= f.minX - margin && x <= f.maxX + margin && z >= f.minZ - margin && z <= f.maxZ + margin) return w;
    }
    return null;
  }

  onSplash: (faction: number, x: number, z: number, damage: number, tick: number, events: DomainEvent[]) => void = () => {};

  update(world: World, squads: Squad[], tick: number, events: DomainEvent[], kill: (sq: Squad, e: number) => void) {
    this.fire(world, squads, tick, events);
    this.resolve(world, squads, tick, events, kill);
    while (this.impacts.length && tick - this.impacts[0].tick > 60) this.impacts.shift();
  }

  private fire(world: World, squads: Squad[], tick: number, events: DomainEvent[]) {
    let paired: Map<number, [number, number]> | undefined;
    for (const s of squads) {
      const t = s.type;
      if (!isSiegeUnit(t) || s.destroyed) continue;
      this.blockedShot.delete(s.id);
      // Kurulma: yürüdükten sonra setupTicks boyunca ateş edemez (bekleme süresi yine işler)
      let settling = false;
      if (t.siege.setupTicks) {
        if (s.moving) this.setup.set(s.id, t.siege.setupTicks);
        const left = this.setup.get(s.id) ?? 0;
        if (left > 0 && !s.moving) this.setup.set(s.id, left - 1);
        settling = left > 0;
      }
      let cd = this.cooldown.get(s.id);
      if (cd === undefined) {
        // İki hafif top aynı hazırlık süresini kullanır. Diğerlerinde ilk nişan ±%25 değişir.
        const first = t.siege.firstShotTicks ?? FIRST_SHOT_DELAY;
        cd = t.siege.canisterRange !== undefined ? first : Math.round(first * this.rng.range(0.75, 1.25));
      }
      if (cd > 0) {
        this.cooldown.set(s.id, cd - 1);
        continue;
      }
      if (s.moving || settling || isFleeing(s)) continue;
      const [cx, cz, crew] = centroid(world, s);
      if (crew < t.siege.crew) continue;
      const range = this.effectiveRange(s);

      let aimX = 0;
      let aimZ = 0;
      let wallId = -1;
      if (s.siegeWall >= 0 && !this.isStanding(s.siegeWall)) s.siegeWall = -1;
      if (s.siegeWall >= 0) {
        const wall = this.walls[s.siegeWall];
        const [px, pz] = this.wallPoint(wall, cx, cz);
        const d = Math.hypot(px - cx, pz - cz);
        if (d > range || d < t.siege.minRange) {
          this.blockedShot.set(s.id, d > range ? 'far' : 'near');
          continue;
        }
        // Surun gövdesine nişan al (kenarın 0.6 m içi)
        const f = wall.feature;
        aimX = Math.max(f.minX + 0.6, Math.min(f.maxX - 0.6, px));
        aimZ = Math.max(f.minZ + 0.6, Math.min(f.maxZ - 0.6, pz));
        wallId = wall.id;
      } else if (s.currentTarget >= 0) {
        const target = squads[s.currentTarget];
        if (target.destroyed) continue;
        const [tx, tz, n] = centroid(world, target);
        if (!n) continue;
        const d = Math.hypot(tx - cx, tz - cz);
        if (d > range || d < t.siege.minRange) {
          this.blockedShot.set(s.id, d > range ? 'far' : 'near');
          continue;
        }
        const onWall = target.members.some((e) => world.alive[e] && world.onWall[e] >= 0);
        if (!t.siege.indirect && !hasLineOfSight(this.map, cx, cz, tx, tz, 0, onWall ? 3 : 0)) {
          this.blockedShot.set(s.id, 'blocked');
          continue;
        }
        aimX = tx;
        aimZ = tz;
      } else {
        continue;
      }

      const dist = Math.hypot(aimX - cx, aimZ - cz);
      const canister = t.siege.canisterRange === undefined || dist <= t.siege.canisterRange;
      const spread = dist * t.siege.scatter * (s.moraleState === 'sarsilmis' ? 1.6 : 1) * (crew < t.size ? 1.25 : 1);
      const a = this.rng.range(0, Math.PI * 2);
      const r = Math.sqrt(this.rng.next());
      let dx = Math.cos(a) * r;
      let dz = Math.sin(a) * r;
      // Aynı adımda birbirine ateş eden hafif toplar için sapmayı orta dikmeye göre yansıt.
      // Her ekibin kendi saçılma, moral ve kayıp çarpanları korunur.
      const opponent = squads[s.currentTarget];
      if (wallId < 0 && t.siege.canisterRange !== undefined &&
          opponent?.type.siege?.canisterRange !== undefined && opponent.currentTarget === s.id && dist > 0) {
        const mirror = paired?.get(s.id);
        if (mirror) {
          [dx, dz] = mirror;
        } else {
          const nx = (aimX - cx) / dist;
          const nz = (aimZ - cz) / dist;
          const twice = 2 * (nx * dx + nz * dz);
          (paired ??= new Map()).set(opponent.id, [dx - twice * nx, dz - twice * nz]);
        }
      }
      let toX = aimX + dx * spread;
      let toZ = aimZ + dz * spread;
      let wallHit = false;
      if (wallId >= 0) {
        const f = this.walls[wallId].feature;
        wallHit = toX >= f.minX - WALL_HIT_MARGIN && toX <= f.maxX + WALL_HIT_MARGIN && toZ >= f.minZ - WALL_HIT_MARGIN && toZ <= f.maxZ + WALL_HIT_MARGIN;
      }
      // Düz atış surun arkasına düşmez: gülle yolundaki ayakta sura çarpıp orada patlar (gedik ve açık kapıdan geçer)
      if (!t.siege.indirect) {
        const stop = firstObstruction(this.map, cx, cz, toX, toZ);
        if (stop) [toX, toZ] = stop;
      }
      this.shots.push({
        id: this.nextId++,
        kind: t.projectile,
        shooterSquad: s.id,
        faction: s.faction,
        fromX: cx,
        fromZ: cz,
        toX,
        toZ,
        fireTick: tick,
        arriveTick: tick + Math.max(2, Math.ceil((dist / t.projectileSpeed) * 20)),
        wallId,
        wallHit,
        wallDamage: t.siege.wallDamage,
        // Saçma yalnızca kısa menzilde yayılır; ötesine gülle atılır (dar isabet, piyadeye ek çarpan yok)
        splashRadius: canister ? t.siege.splashRadius : (t.siege.roundShotRadius ?? t.siege.splashRadius),
        splashDamage: t.siege.splashDamage * this.splashMul(s.faction),
        suppression: t.suppression,
        indirect: t.siege.indirect,
        lightMul: canister ? (t.siege.lightMul ?? 1) : 1,
        heavyMul: canister ? (t.siege.heavyMul ?? 1) : 1,
        siegeMul: t.siege.siegeMul ?? 1,
        exposedSahi: wallId < 0 && t.id === 'manganon' && opponent?.type.id === 'sahi' &&
          hasLineOfSight(this.map, cx, cz, aimX, aimZ) ? opponent.id : -1,
        staticMul: canister ? (t.siege.staticMul ?? 1) : (t.siege.roundShotStaticMul ?? t.siege.staticMul ?? 1),
      });
      this.cooldown.set(s.id, t.cooldown);
      this.lastFire.set(s.id, tick);
      events.push({ kind: 'TopAtesi', tick, squadId: s.id, x: cx, z: cz });
    }
  }

  private resolve(world: World, squads: Squad[], tick: number, events: DomainEvent[], kill: (sq: Squad, e: number) => void) {
    let write = 0;
    for (const p of this.shots) {
      if (p.arriveTick > tick) {
        this.shots[write++] = p;
        continue;
      }
      events.push({ kind: 'MermiDustu', tick, x: p.toX, z: p.toZ, wall: p.wallHit && this.isStanding(p.wallId) });
      this.impacts.push({ id: p.id, x: p.toX, z: p.toZ, tick, wall: p.wallHit });
      if (p.wallHit && this.isStanding(p.wallId)) this.damageWall(this.walls[p.wallId], p.wallDamage, tick, events);
      this.splash(world, squads, p, tick, kill);
      for (const wall of this.walls) {
        const f = wall.feature;
        if (!isLowWall(f) || f.destroyed || (p.wallHit && wall.id === p.wallId)) continue;
        const [x,z] = this.wallPoint(wall, p.toX, p.toZ);
        if (Math.hypot(x-p.toX,z-p.toZ) < 1.6) this.damageWall(wall,p.wallDamage*.6,tick,events);
      }
      this.onSplash(p.faction, p.toX, p.toZ, p.splashDamage, tick, events);
    }
    this.shots.length = write;
  }

  private splash(world: World, squads: Squad[], p: SiegeShot, tick: number, kill: (sq: Squad, e: number) => void) {
    const r = p.splashRadius;
    for (const s of squads) {
      if (s.destroyed || s.faction === p.faction) continue;
      const source = squads[p.shooterSquad]?.type.id;
      const lightVsHeavy = (source === 'hafifTop' || source === 'sakaloz') &&
        (s.type.id === 'sahi' || s.type.id === 'manganon');
      const siegeMul = p.siegeMul * (lightVsHeavy ? 1.15 : s.id === p.exposedSahi ? 2.75 : 1);
      let near = false;
      for (const e of s.members) {
        if (!world.alive[e]) continue;
        const d = Math.hypot(world.posX[e] - p.toX, world.posZ[e] - p.toZ);
        if (d > r * SUPPRESSION_REACH) continue;
        // Düz atışın saçması ve parçaları sur arkasına geçmez: yalnız topun gördüğü (sur önü, sur üstü, gedik, açık kapı) askere işler
        if (!p.indirect && world.onWall[e] < 0 && !hasLineOfSight(this.map, p.fromX, p.fromZ, world.posX[e], world.posZ[e])) continue;
        near = true;
        if (d > r) continue;
        let dmg = p.splashDamage * (1 - 0.6 * (d / r)) * ARMOR_TABLE.mermi[s.type.armor] * (isMeleeUnit(s.type) ? (s.type.armor === 'hafif' ? p.lightMul : p.heavyMul) : isSiegeUnit(s.type) ? 1 + (p.lightMul - 1) * CANISTER_CREW : 1) * (isSiegeUnit(s.type) ? siegeMul : 1) * (!s.moving && !isMeleeUnit(s.type) ? p.staticMul : 1);
        const cover = coverAgainst(this.map, world.posX[e], world.posZ[e], p.fromX, p.fromZ);
        if (p.indirect) {
          if (cover !== Cover.Yok) dmg *= INDIRECT_COVER;
        } else if (cover === Cover.Agir) dmg *= HEAVY_COVER_SPLASH;
        const dealt = dmg * (s.retreating ? RETREAT_DAMAGE_MUL : 1);
        const src = source ?? 'kule';
        world.stats.damage(p.faction, src, s.faction, s.type.id, dealt, world.hp[e]);
        world.hp[e] -= dealt;
        if (world.hp[e] <= 0) {
          world.stats.kill(p.faction, src);
          kill(s, e);
        }
      }
      if (near) {
        if (!s.retreating) loseMorale(s, p.suppression);
        s.lastSuppressedTick = tick;
      }
    }
  }

  /** Sur parçasına hasar; can bitince parça yıkılır ve gedik açılır. */
  damageWall(wall: WallSegment, amount: number, tick: number, events: DomainEvent[]) {
    const before = wall.hp / wall.maxHp;
    wall.hp = Math.max(0, wall.hp - amount);
    const after = wall.hp / wall.maxHp;
    if (wall.hp <= 0) {
      this.breach(wall);
      const f = wall.feature;
      events.push({ kind: 'SurYikildi', tick, wallId: wall.id, x: (f.minX + f.maxX) / 2, z: (f.minZ + f.maxZ) / 2 });
      return;
    }
    for (const th of [0.75, 0.5, 0.25]) {
      if (before > th && after <= th) events.push({ kind: 'SurHasarAldi', tick, wallId: wall.id, hpPct: Math.round(after * 100) });
    }
  }

  private breach(wall: WallSegment) {
    const f = wall.feature;
    f.destroyed = true;
    const { width } = this.map;
    for (let z = f.minZ; z < f.maxZ; z++) {
      for (let x = f.minX; x < f.maxX; x++) {
        if (this.walls.some(other => {
          const g = other.feature;
          return !g.destroyed && !g.open && x >= g.minX && x < g.maxX && z >= g.minZ && z < g.maxZ;
        })) continue;
        this.map.blocked[z * width + x] = 0;
        this.map.losBlocked[z * width + x] = 0;
      }
    }
    recomputeCover(this.map);
    this.onMapChanged();
  }
}

function centroid(world: World, s: Squad): [number, number, number] {
  let x = 0;
  let z = 0;
  let n = 0;
  for (const e of s.members) {
    if (!world.alive[e]) continue;
    x += world.posX[e];
    z += world.posZ[e];
    n++;
  }
  return n ? [x / n, z / n, n] : [s.goalX, s.goalZ, 0];
}
