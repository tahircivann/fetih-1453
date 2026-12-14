import type { World } from '../ecs/world';
import type { DomainEvent } from '../events';
import type { GameMap, StrategicPoint } from '../map';
import { earnExperience, isFleeing, type Squad } from '../squad';

export const CAPTURE_RADIUS = 6;
/** Nötr noktayı almak 15 sn (300 tick). */
const CAPTURE_PER_TICK = 100 / 300;
/** Düşman noktasını nötrleştirmek ele geçirmekten hızlı: tutulan bayrak geri alınabilsin. */
const NEUTRALIZE_MULT = 1.5;
/**
 * Kalabalık: alma hızı çemberdeki asker sayısıyla doğru orantılı. 6 asker (bir tam takım) = 1×,
 * 12 → 2×, 18 → 3×, en çok 4× (24 asker); eksik takım (3 asker) 0,5×.
 */
const CROWD_SOLDIERS = 6;
const CROWD_MIN = 0.5;
const CROWD_MAX = 4;
export function crowdMul(soldiers: number): number {
  return Math.max(CROWD_MIN, Math.min(CROWD_MAX, soldiers / CROWD_SOLDIERS));
}
export const VICTORY_START = 300;
export const OPENING_SECONDS = 60;
export const DRAIN_PER_POINT = 0.3; // saniyede, fark başına (3 nokta farkı ≈ 5,6 dk, 2 nokta ≈ 8,3 dk)

/**
 * Nokta durumu. progress: +100 = tamamen Osmanlı, −100 = tamamen Bizans.
 * owner: 0 Osmanlı, 1 Bizans, −1 nötr.
 */
export interface PointState {
  owner: number;
  progress: number;
  /** Bu tick'te noktayı tutmaya çalışan taraf (−1 yok, 2 = çekişmeli). */
  contested: number;
  /** Tarafın üssüne ikmal hattıyla bağlı mı. */
  connected: boolean;
}

/**
 * Bölge sistemi: sancak noktalarının ele geçirilmesi, ikmal ağı bağlantısı ve zafer sayacı.
 * Yalnızca sahibinin üssüne kesintisiz bağlı noktalar gelir üretir.
 */
export class TerritorySystem {
  readonly state: PointState[];
  readonly victory = [VICTORY_START, VICTORY_START];

  constructor(private map: GameMap) {
    this.state = map.points.map((p) => ({
      owner: p.baseOf ?? -1,
      progress: p.baseOf === 0 ? 100 : p.baseOf === 1 ? -100 : 0,
      contested: -1,
      connected: p.baseOf !== undefined,
    }));
  }

  get points(): StrategicPoint[] {
    return this.map.points;
  }

  update(world: World, squads: Squad[], tick: number, events: DomainEvent[]) {
    for (const p of this.map.points) {
      if (p.baseOf !== undefined) continue;
      const st = this.state[p.id];
      const present = [0, 0];
      // Tarafın noktadaki en hızlı alan birimi (hafif piyade 1.5×; kuşatma silahı alamaz)
      const best = [0, 0];
      // Çemberin içindeki asker sayısı (kalabalık hızlandırır)
      const soldiers = [0, 0];
      for (const s of squads) {
        const cap = s.type.capture ?? 1;
        if (s.destroyed || isFleeing(s) || cap <= 0) continue;
        const inside = this.soldiersNear(world, s, p);
        if (inside > 0) {
          present[s.faction]++;
          soldiers[s.faction] += inside;
          best[s.faction] = Math.max(best[s.faction], cap);
        }
      }
      st.contested = present[0] && present[1] ? 2 : present[0] ? 0 : present[1] ? 1 : -1;
      if (st.contested !== 0 && st.contested !== 1) continue;
      const side = st.contested;
      const neutralizing = st.owner !== -1 && st.owner !== side;
      const rate = CAPTURE_PER_TICK * crowdMul(soldiers[side]) * best[side] * (neutralizing ? NEUTRALIZE_MULT : 1);
      st.progress = Math.max(-100, Math.min(100, st.progress + (side === 0 ? rate : -rate)));

      // Düşman noktası: önce sıfıra indirilip nötrleşir, sonra ele geçirilir
      if (st.owner !== -1 && st.owner !== side && (side === 0 ? st.progress >= 0 : st.progress <= 0)) {
        events.push({ kind: 'NoktaNotrlesti', tick, pointId: p.id, previous: st.owner });
        st.owner = -1;
      }
      if (st.owner === -1 && Math.abs(st.progress) >= 100) {
        st.owner = side;
        for (const s of squads) {
          if (s.faction !== side || s.destroyed || isFleeing(s) || s.type.capture === 0) continue;
          if (this.soldiersNear(world, s, p)) earnExperience(s, 8);
        }
        events.push({ kind: 'NoktaElegecti', tick, pointId: p.id, faction: side });
      }
    }
    this.updateConnections();
    if (tick > OPENING_SECONDS * 20 && tick % 20 === 0) this.drainVictory();
  }

  /** Takımın çemberin içindeki (yerdeki, canlı) asker sayısı. */
  private soldiersNear(world: World, s: Squad, p: StrategicPoint): number {
    let n = 0;
    for (const e of s.members) {
      if (!world.alive[e] || world.onWall[e] >= 0) continue;
      if (Math.hypot(world.posX[e] - p.x, world.posZ[e] - p.z) <= CAPTURE_RADIUS) n++;
    }
    return n;
  }

  /** Her tarafın üssünden kendi noktaları üzerinden BFS. */
  private updateConnections() {
    for (const st of this.state) st.connected = false;
    for (const base of this.map.points) {
      if (base.baseOf === undefined) continue;
      const side = base.baseOf;
      const queue = [base.id];
      this.state[base.id].connected = true;
      while (queue.length) {
        const id = queue.shift()!;
        for (const n of this.map.points[id].links) {
          const st = this.state[n];
          if (st.owner === side && !st.connected) {
            st.connected = true;
            queue.push(n);
          }
        }
      }
    }
  }

  victoryPointsHeld(side: number): number {
    let n = 0;
    for (const p of this.map.points) if (p.kind === 'zafer' && this.state[p.id].owner === side) n++;
    return n;
  }

  private drainVictory() {
    const diff = this.victoryPointsHeld(0) - this.victoryPointsHeld(1);
    if (diff > 0) this.victory[1] = Math.max(0, this.victory[1] - diff * DRAIN_PER_POINT);
    else if (diff < 0) this.victory[0] = Math.max(0, this.victory[0] + diff * DRAIN_PER_POINT);
  }
}
