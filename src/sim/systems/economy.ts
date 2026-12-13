import { UNIT_TYPES, type Cost, type UnitTypeId } from '../content/units';
import type { World } from '../ecs/world';
import type { DomainEvent } from '../events';
import type { GameMap, PointKind } from '../map';
import type { Squad } from '../squad';
import type { TerritorySystem } from './territory';

export const POP_CAP = 60;
const MAX_QUEUE = 5;
/**
 * Taban gelir: Osmanlı kalabalık + barut bağımlı; Bizans kaliteli + akçe bağımlı.
 * Birimler aynalı olduğundan Osmanlı, Bizans surlarını dengelemek için daha çok asker ve barut alır.
 */
export const BASE_INCOME: Cost[] = [
  { asker: 4.2, akce: 1.3, barut: 0.5 },
  { asker: 3.5, akce: 1.2, barut: 0.2 },
];
/**
 * Seferberlik: rakipten az nokta tutan taraf, eksik nokta başına ek gelir alır (tavanlı).
 * Geride kalan taraf ordusunu yeniden kurabilsin; önde olan yine daha zengin kalır.
 */
export const MOBILIZE_PER_POINT: Cost = { asker: 0.5, akce: 0.2, barut: 0.1 };
export const MOBILIZE_CAP: Cost = { asker: 2.5, akce: 1, barut: 0.5 };
/** Seferberlikte üretim hızı: eksik nokta başına +%5, en çok +%40. */
export const MOBILIZE_BUILD_PER_POINT = 0.05;
export const MOBILIZE_BUILD_CAP = 0.4;
export const POINT_INCOME: Record<PointKind, Cost> = {
  us: { asker: 0, akce: 0, barut: 0 },
  asker: { asker: 2, akce: 0, barut: 0 },
  akce: { asker: 0, akce: 2, barut: 0 },
  barut: { asker: 0, akce: 0, barut: 1 },
  zafer: { asker: 0.5, akce: 0.5, barut: 0.1 },
};

export interface QueueItem {
  unitType: UnitTypeId;
  remaining: number;
}

export interface FactionState {
  resources: Cost;
  /** Saniyelik gelir (HUD için, son hesaplanan). */
  income: Cost;
  /** Seferberlik: rakibe göre eksik nokta sayısı (0 = yok). */
  mobilization: number;
  queue: QueueItem[];
  /** Zorluk ayarı: gelir çarpanı (1 = normal; maç kurulurken yapay zekâ tarafına verilir). */
  incomeMul: number;
}

/**
 * Ekonomi: saniyede bir gelir (üs + ikmal hattına bağlı noktalar, asker gelirinde bakım cezası)
 * ve üs başına üretim kuyruğu.
 */
export class EconomySystem {
  /** Teknoloji üretim hızı çarpanı (simülasyon bağlar). */
  buildMul: (faction: number) => number = () => 1;
  readonly factions: FactionState[] = [0, 1].map(() => ({
    resources: { asker: 200, akce: 60, barut: 20 },
    income: { asker: 0, akce: 0, barut: 0 },
    mobilization: 0,
    queue: [],
    incomeMul: 1,
  }));

  constructor(private map: GameMap) {}

  /** Asker sayısı + kuyruktaki birimler. */
  population(world: World, squads: Squad[], faction: number): number {
    let n = 0;
    for (const s of squads) {
      if (s.faction !== faction || s.destroyed) continue;
      for (const e of s.members) if (world.alive[e]) n++;
    }
    for (const q of this.factions[faction].queue) n += UNIT_TYPES[q.unitType].size;
    return n;
  }

  /** Üretim talebi; reddedilirse nedenini döndürür. */
  produce(world: World, squads: Squad[], faction: number, unitType: string): string | null {
    const type = (UNIT_TYPES as Record<string, (typeof UNIT_TYPES)[UnitTypeId]>)[unitType];
    if (!type || type.faction !== faction) return 'geçersiz birim';
    const f = this.factions[faction];
    if (f.queue.length >= MAX_QUEUE) return 'kuyruk dolu';
    if (this.population(world, squads, faction) + type.size > POP_CAP) return 'nüfus sınırı';
    const r = f.resources;
    if (r.asker < type.cost.asker) return 'asker yetersiz';
    if (r.akce < type.cost.akce) return 'akçe yetersiz';
    if (r.barut < type.cost.barut) return 'barut yetersiz';
    r.asker -= type.cost.asker;
    r.akce -= type.cost.akce;
    r.barut -= type.cost.barut;
    f.queue.push({ unitType: unitType as UnitTypeId, remaining: type.buildTicks });
    return null;
  }

  update(
    world: World,
    squads: Squad[],
    territory: TerritorySystem,
    tick: number,
    events: DomainEvent[],
    spawn: (faction: number, unitType: UnitTypeId) => Squad,
  ) {
    if (tick % 20 === 0) this.collectIncome(world, squads, territory);
    for (let faction = 0; faction < 2; faction++) {
      const f = this.factions[faction];
      const q = f.queue;
      if (!q.length) continue;
      q[0].remaining -= (1 + this.buildBonus(f)) * this.buildMul(faction);
      if (q[0].remaining <= 0) {
        const item = q.shift()!;
        const squad = spawn(faction, item.unitType);
        events.push({ kind: 'UretimTamamlandi', tick, faction, squadId: squad.id });
      }
    }
  }

  /** Seferberlik üretim hızı bonusu (0 = yok). */
  buildBonus(f: FactionState): number {
    return Math.min(MOBILIZE_BUILD_CAP, f.mobilization * MOBILIZE_BUILD_PER_POINT);
  }

  private collectIncome(world: World, squads: Squad[], territory: TerritorySystem) {
    const held = [0, 1].map((f) => this.map.points.filter((p) => p.baseOf === undefined && territory.state[p.id].owner === f).length);
    for (let faction = 0; faction < 2; faction++) {
      const inc: Cost = { ...BASE_INCOME[faction] };
      for (const p of this.map.points) {
        const st = territory.state[p.id];
        if (st.owner !== faction || !st.connected) continue;
        const g = POINT_INCOME[p.kind];
        inc.asker += g.asker;
        inc.akce += g.akce;
        inc.barut += g.barut;
      }
      // Bakım: ordu büyüdükçe asker geliri azalır
      let soldiers = 0;
      for (const s of squads) if (s.faction === faction && !s.destroyed) for (const e of s.members) if (world.alive[e]) soldiers++;
      inc.asker = inc.asker * Math.max(0.25, 1 - soldiers * 0.01);
      // Seferberlik bakımdan sonra eklenir: geride kalanın ordusu küçük de olsa tam alır
      const deficit = Math.max(0, held[1 - faction] - held[faction]);
      inc.asker += Math.min(MOBILIZE_CAP.asker, deficit * MOBILIZE_PER_POINT.asker);
      inc.akce += Math.min(MOBILIZE_CAP.akce, deficit * MOBILIZE_PER_POINT.akce);
      inc.barut += Math.min(MOBILIZE_CAP.barut, deficit * MOBILIZE_PER_POINT.barut);
      const mul = this.factions[faction].incomeMul;
      inc.asker = Math.round(inc.asker * mul * 10) / 10;
      inc.akce = Math.round(inc.akce * mul * 10) / 10;
      inc.barut = Math.round(inc.barut * mul * 10) / 10;
      const f = this.factions[faction];
      f.mobilization = deficit;
      f.income = inc;
      f.resources.asker += inc.asker;
      f.resources.akce += inc.akce;
      f.resources.barut += inc.barut;
    }
  }
}
