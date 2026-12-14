import type { DomainEvent } from '../events';
import { veteranRank, RETREAT_SPEED_MUL, type Squad } from '../squad';
import type { World } from '../ecs/world';
import type { GameMap } from '../map';

export const SHAKEN_BELOW = 40;
export const SHAKEN_RECOVER = 50;
export const ROUT_BELOW = 10;
export const RALLY_AT = 60;
const QUIET_TICKS = 40;
const RECOVERY_PER_TICK = 0.2; // 4 / sn
const HOME_RECOVERY_PER_TICK = 0.75; // 15 / sn
const HOME_RADIUS = 10;
/** Ordugâh savunması: kendi üssünün bu yakınındaki takım ateş altında da toparlanır. */
export const HOME_DEFENSE_RADIUS = 28;
const HOME_DEFENSE_RECOVERY_PER_TICK = 0.25; // 5 / sn
/**
 * Kırılma noktası: takımın üçte ikisi düşünce (6 kişiden 2, 3 kişilik mürettebattan 1 kalınca) kalanlar
 * çarpışmayı sürdürmez: ateş ya da kılıç altındaysa bozguna uğrayıp ordugâha çekilir (orada toparlanır).
 * Böylece denk çarpışmalar son adama kadar değil, iki taraf da hırpalanmış hâlde biri çekilerek biter.
 */
export const BROKEN_FRACTION = 1 / 3;
export const BROKEN_MORALE_CAP = ROUT_BELOW - 1;

/**
 * Moral (Baskı) sistemi: ateş altında moral düşer, sessizlikte toparlanır.
 * Sarsılmış: isabet ve hız düşer. Bozgun: takım kontrolden çıkar ve üsse kaçar.
 * Bozguna uğrayan takımları döndürür; geri çekilme emrini simülasyon verir.
 */
export class MoraleSystem {
  private bases: { x: number; z: number }[];

  constructor(map: GameMap) {
    this.bases = [0, 1].map((f) => map.points.find((p) => p.baseOf === f) ?? { x: -1e9, z: -1e9 });
  }

  update(world: World, squads: Squad[], tick: number, events: DomainEvent[]): Squad[] {
    const routed: Squad[] = [];
    for (const s of squads) {
      if (s.destroyed) continue;
      const recovery = veteranRank(s) >= 1 ? 1.2 : 1;
      const atHome = this.nearHome(world, s);
      const broken = !atHome && this.aliveCount(world, s) <= Math.ceil(s.type.size * BROKEN_FRACTION) && tick - s.lastSuppressedTick <= QUIET_TICKS;
      if ((s.moraleState === 'bozgun' || s.retreating) && atHome) s.morale += HOME_RECOVERY_PER_TICK * recovery;
      else if (broken) s.morale = Math.min(s.morale, BROKEN_MORALE_CAP);
      else if (tick - s.lastSuppressedTick > QUIET_TICKS) s.morale += RECOVERY_PER_TICK * recovery;
      else if (s.moraleState !== 'bozgun' && this.defendingHome(world, s)) s.morale += HOME_DEFENSE_RECOVERY_PER_TICK;
      s.morale = Math.min(100, s.morale);

      const prev = s.moraleState;
      if (prev !== 'bozgun' && s.morale < ROUT_BELOW) {
        s.moraleState = 'bozgun';
        routed.push(s);
        events.push({ kind: 'TakimBozgunaUgradi', tick, squadId: s.id });
      } else if (prev === 'bozgun') {
        if (s.morale >= RALLY_AT && atHome) {
          s.moraleState = 'normal';
          events.push({ kind: 'TakimToparlandi', tick, squadId: s.id });
        }
      } else if (prev === 'normal' && s.morale < SHAKEN_BELOW) {
        s.moraleState = 'sarsilmis';
        events.push({ kind: 'TakimSarsildi', tick, squadId: s.id });
      } else if (prev === 'sarsilmis' && s.morale >= SHAKEN_RECOVER) {
        s.moraleState = 'normal';
        events.push({ kind: 'TakimToparlandi', tick, squadId: s.id });
      }
      s.speedMul = (s.type.speed ?? 1) * (s.retreating ? RETREAT_SPEED_MUL : s.moraleState === 'sarsilmis' ? 0.8 : s.moraleState === 'bozgun' ? 1.25 : 1);
    }
    return routed;
  }

  private aliveCount(world: World, s: Squad): number {
    let n = 0;
    for (const e of s.members) if (world.alive[e]) n++;
    return n;
  }

  /** Takım kendi ordugâhını savunuyor mu (üssün yakınında). */
  private defendingHome(world: World, s: Squad): boolean {
    const b = this.bases[s.faction];
    for (const e of s.members) {
      if (world.alive[e] && Math.hypot(world.posX[e] - b.x, world.posZ[e] - b.z) < HOME_DEFENSE_RADIUS) return true;
    }
    return false;
  }

  private nearHome(world: World, s: Squad): boolean {
    let sx = 0;
    let sz = 0;
    let n = 0;
    for (const e of s.members) {
      if (!world.alive[e]) continue;
      sx += world.posX[e];
      sz += world.posZ[e];
      n++;
    }
    if (!n) return false;
    return Math.hypot(sx / n - s.homeX, sz / n - s.homeZ) < HOME_RADIUS;
  }
}
