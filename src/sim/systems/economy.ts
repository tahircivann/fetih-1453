import { popCost, squadPop, UNIT_TYPES, type Cost, type UnitType, type UnitTypeId } from '../content/units';
import type { World } from '../ecs/world';
import type { DomainEvent } from '../events';
import type { GameMap, PointKind } from '../map';
import type { Squad } from '../squad';
import type { HeadquartersSystem } from './headquarters';
import type { TerritorySystem } from './territory';

import { DEFAULT_POP_CAP } from '../content/population';
/**
 * Depo sınırı: kaynak bu miktarın üstünde birikmez (gelir boşa akar). Harcamayı teşvik eder, sonsuz yığılmayı önler.
 * Asker ~4 Yeniçeri, akçe ~3 Şahi ya da bir teknoloji + birkaç birim, barut ~2,5 Şahi kadar; tipik gelirle 2–4 dakikada dolar.
 * İptal iadesi sınırı aşabilir (oyuncu iptal ederek kaynak kaybetmesin); gelir ve pazar sınırda durur.
 */
export const RESOURCE_CAP: Cost = { asker: 1200, akce: 600, barut: 200 };
export function storageLimits(scale: import('../content/rules').MatchRules['storage']): Cost {
  const factor = scale || Infinity;
  return { asker: RESOURCE_CAP.asker * factor, akce: RESOURCE_CAP.akce * factor, barut: RESOURCE_CAP.barut * factor };
}
const MAX_QUEUE = 5;
/** Standart maçta iki merkez de aynı taban geliri sağlar. */
export const BASE_INCOME: Cost[] = [
  { asker: 4.5, akce: 1.3, barut: 0.3 },
  { asker: 4.5, akce: 1.3, barut: 0.3 },
];
/** Sursuz (ayna) haritada iki tarafın taban geliri eşit: sur yokken farklı gelir dengesizlik yaratır. */
export const BASE_INCOME_EVEN: Cost = { asker: 4.5, akce: 1.3, barut: 0.4 };

/** Haritaya göre taban gelir (surlu haritada taraflara göre, sursuzda eşit). */
export function baseIncome(map: GameMap, faction: number): Cost {
  return map.walledCity && map.id !== 'halic' ? BASE_INCOME[faction] : BASE_INCOME_EVEN;
}
/**
 * Seferberlik: rakipten az nokta tutan taraf, eksik nokta başına ek gelir alır (tavanlı).
 * Geride kalan taraf ordusunu yeniden kurabilsin; önde olan yine daha zengin kalır.
 */
export const MOBILIZE_PER_POINT: Cost = { asker: 0.5, akce: 0.2, barut: 0.1 };
export const MOBILIZE_CAP: Cost = { asker: 2.5, akce: 1, barut: 0.5 };
/** Seferberlikte üretim hızı: eksik nokta başına +%5, en çok +%40. */
export const MOBILIZE_BUILD_PER_POINT = 0.05;
export const MOBILIZE_BUILD_CAP = 0.4;
export const LAST_STAND_SECONDS = 45;
export const LAST_STAND_THRESHOLD = 60;
export const LAST_STAND_GAP = 100;
export const SCORE_STEP = 50;
export const POINT_INCOME: Record<PointKind, Cost> = {
  us: { asker: 0, akce: 0, barut: 0 },
  asker: { asker: 2, akce: 0, barut: 0 },
  akce: { asker: 0, akce: 2, barut: 0 },
  barut: { asker: 0, akce: 0, barut: 0.4 },
  zafer: { asker: 0.5, akce: 0.5, barut: 0 },
};

/**
 * Pazar: akçe verip asker ya da barut alınır. Bir parti TRADE_LOT akçedir; karşılığı fiyatla bölünür.
 * Her alım o malın fiyatını TRADE_PRICE_STEP kat artırır, fiyat saniyede TRADE_PRICE_DECAY düşerek 1'e döner.
 * Böylece ara sıra eksik kapatmak ucuz, tüm akçeyi tek kaynağa çevirmek pahalıdır.
 */
export type TradeGood = 'asker' | 'barut';
export const TRADE_LOT = 20;
export const TRADE_BASE: Record<TradeGood, number> = { asker: 30, barut: 8 };
export const TRADE_PRICE_STEP = 1.15;
export const TRADE_PRICE_DECAY = 0.01;

export interface QueueItem {
  type: UnitType;
  unitType: UnitTypeId;
  remaining: number;
}

export interface FactionState {
  resources: Cost;
  /** Saniyelik gelir (HUD için, son hesaplanan). */
  income: Cost;
  /** Seferberlik: rakibe göre eksik nokta sayısı (0 = yok). */
  mobilization: number;
  scoreSupport: number;
  /** null = henüz kullanılmadı, 0 = süresi doldu. */
  lastStand: number | null;
  queue: QueueItem[];
  /** Zorluk ayarı: gelir çarpanı (1 = normal; maç kurulurken yapay zekâ tarafına verilir). */
  incomeMul: number;
  /** Pazar fiyat çarpanı (1 = taban). */
  tradePrice: Record<TradeGood, number>;
}

/**
 * Ekonomi: saniyede bir gelir (üs + ikmal hattına bağlı noktalar, asker gelirinde bakım cezası)
 * ve üs başına üretim kuyruğu.
 */
export class EconomySystem {
  popCap = DEFAULT_POP_CAP;
  resourceCap = storageLimits(1);

  // İptal iadeleri sınırı aşabilir. Yeni gelir bu fazlayı silmemeli.
  credit(side: number, good: keyof Cost, amount: number) {
    const r = this.factions[side].resources;
    const gain = Math.max(0, Math.min(amount, this.resourceCap[good] - r[good]));
    r[good] += gain;
    return gain;
  }
  unitTypes: Record<UnitTypeId, UnitType> = UNIT_TYPES;
  /** Teknoloji üretim hızı çarpanı (simülasyon bağlar). */
  buildMul: (faction: number) => number = () => 1;
  readonly factions: FactionState[] = [0, 1].map(() => ({
    resources: { asker: 200, akce: 60, barut: 20 },
    income: { asker: 0, akce: 0, barut: 0 },
    mobilization: 0,
    scoreSupport: 0,
    lastStand: null,
    queue: [],
    incomeMul: 1,
    tradePrice: { asker: 1, barut: 1 },
  }));

  constructor(private map: GameMap) {}

  /** Asker sayısı + kuyruktaki birimler. */
  population(world: World, squads: Squad[], faction: number): number {
    let n = 0;
    for (const s of squads) {
      if (s.faction !== faction || s.destroyed) continue;
      let alive = 0;
      for (const e of s.members) if (world.alive[e]) alive++;
      n += squadPop(s.type, alive);
    }
    for (const q of this.factions[faction].queue) n += popCost(q.type);
    return n;
  }

  /** Bir parti akçeyle alınacak miktar (şu anki fiyatla). */
  tradeYield(faction: number, good: TradeGood): number {
    return Math.floor(TRADE_BASE[good] / this.factions[faction].tradePrice[good]);
  }

  /** Pazar: TRADE_LOT akçe verip asker ya da barut al; reddedilirse nedenini döndürür. */
  trade(faction: number, good: string): { reason: string } | { got: number } {
    if (good !== 'asker' && good !== 'barut') return { reason: 'geçersiz mal' };
    const f = this.factions[faction];
    if (!f) return { reason: 'geçersiz taraf' };
    if (f.resources.akce < TRADE_LOT) return { reason: 'akçe yetersiz' };
    if (f.resources[good] >= this.resourceCap[good]) return { reason: 'depo dolu' };
    const got = Math.min(this.tradeYield(faction, good), this.resourceCap[good] - f.resources[good]);
    f.resources.akce -= TRADE_LOT;
    f.resources[good] += got;
    f.tradePrice[good] = Math.round(f.tradePrice[good] * TRADE_PRICE_STEP * 1000) / 1000;
    return { got };
  }

  /** Üretim talebi; reddedilirse nedenini döndürür. */
  produce(world: World, squads: Squad[], faction: number, unitType: string): string | null {
    const type = this.unitTypes[unitType as UnitTypeId];
    if (!type || type.faction !== faction) return 'geçersiz birim';
    const f = this.factions[faction];
    if (f.queue.length >= MAX_QUEUE) return 'kuyruk dolu';
    if (this.population(world, squads, faction) + popCost(type) > this.popCap) return 'nüfus sınırı';
    const r = f.resources;
    if (r.asker < type.cost.asker) return 'asker yetersiz';
    if (r.akce < type.cost.akce) return 'akçe yetersiz';
    if (r.barut < type.cost.barut) return 'barut yetersiz';
    r.asker -= type.cost.asker;
    r.akce -= type.cost.akce;
    r.barut -= type.cost.barut;
    f.queue.push({ type, unitType: unitType as UnitTypeId, remaining: type.buildTicks });
    return null;
  }

  /**
   * Üretim iptali: kuyrukta o türden en son eklenen birimi çıkarır (başlamışsa üretilen de olabilir)
   * ve bedelini tam olarak geri verir. Kuyrukta o türden birim yoksa false.
   */
  cancel(faction: number, unitType: string): boolean {
    const f = this.factions[faction];
    if (!f) return false;
    for (let i = f.queue.length - 1; i >= 0; i--) {
      if (f.queue[i].unitType !== unitType) continue;
      const cost = f.queue[i].type.cost;
      f.queue.splice(i, 1);
      f.resources.asker += cost.asker;
      f.resources.akce += cost.akce;
      f.resources.barut += cost.barut;
      return true;
    }
    return false;
  }

  update(
    world: World,
    squads: Squad[],
    territory: TerritorySystem,
    hq: HeadquartersSystem,
    tick: number,
    events: DomainEvent[],
    spawn: (faction: number, unitType: UnitTypeId, type: UnitType) => Squad,
  ) {
    if (tick % 20 === 0) this.collectIncome(world, squads, territory, hq);
    for (let faction = 0; faction < 2; faction++) {
      const f = this.factions[faction];
      const q = f.queue;
      if (!q.length) continue;
      q[0].remaining -= (1 + this.buildBonus(f)) * this.buildMul(faction);
      if (q[0].remaining <= 0) {
        const item = q.shift()!;
        const squad = spawn(faction, item.unitType, item.type);
        events.push({ kind: 'UretimTamamlandi', tick, faction, squadId: squad.id });
      }
    }
  }

  /** Seferberlik üretim hızı bonusu (0 = yok). */
  buildBonus(f: FactionState): number {
    const support = (f.mobilization + f.scoreSupport) * MOBILIZE_BUILD_PER_POINT;
    return Math.min(MOBILIZE_BUILD_CAP, support + (f.lastStand ? 0.15 : 0));
  }

  private collectIncome(world: World, squads: Squad[], territory: TerritorySystem, hq: HeadquartersSystem) {
    const held = [0, 1].map((f) => this.map.points.filter((p) => p.baseOf === undefined && territory.state[p.id].owner === f && territory.state[p.id].connected).length);
    for (let faction = 0; faction < 2; faction++) {
      const inc: Cost = { ...baseIncome(this.map, faction) };
      for (const p of this.map.points) {
        const st = territory.state[p.id];
        if (st.owner !== faction) continue;
        const rate = st.connected ? 1 : this.map.id === 'halic' && p.kind !== 'zafer' ? 0.25 : 0;
        const g = POINT_INCOME[p.kind];
        inc.asker += g.asker * rate;
        inc.akce += g.akce * rate;
        inc.barut += g.barut * rate;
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
      const f = this.factions[faction];
      const score = territory.victory[faction];
      const gap = Math.max(0, territory.victory[1 - faction] - score);
      // Puan açığı üretimi en fazla iki kademe hızlandırır.
      f.scoreSupport = Math.min(2, Math.floor(gap / SCORE_STEP));
      const lowScore = score <= LAST_STAND_THRESHOLD && gap >= LAST_STAND_GAP;
      const baseInDanger = hq.hp[faction] <= hq.maxHp / 2 && hq.hp[1 - faction] - hq.hp[faction] >= hq.maxHp * 0.3;
      if (f.lastStand === null && score > 0 && hq.hp[faction] > 0 && (lowScore || baseInDanger)) {
        f.lastStand = LAST_STAND_SECONDS;
      } else if (f.lastStand) {
        f.lastStand--;
      }
      const mul = f.incomeMul * (f.lastStand ? 1.2 : 1);
      inc.asker = Math.round(inc.asker * mul * 10) / 10;
      inc.akce = Math.round(inc.akce * mul * 10) / 10;
      inc.barut = Math.round(inc.barut * mul * 10) / 10;
      for (const g of ['asker', 'barut'] as const) f.tradePrice[g] = Math.max(1, Math.round((f.tradePrice[g] - TRADE_PRICE_DECAY) * 1000) / 1000);
      f.mobilization = deficit;
      f.income = inc;
      // Depo sınırı: sınırı aşan gelir boşa gider (sınırın üstündeki iade edilmiş kaynak silinmez)
      const got = world.stats.gathered[faction];
      for (const g of ['asker', 'akce', 'barut'] as const) {
        const before = f.resources[g];
        f.resources[g] = Math.max(before, Math.min(this.resourceCap[g], before + inc[g]));
        got[g] += f.resources[g] - before;
      }
    }
  }
}
