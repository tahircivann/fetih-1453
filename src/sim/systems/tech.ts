import { Faction } from '../ecs/world';
import type { DomainEvent } from '../events';
import type { UnitTypeId } from '../content/units';

export interface TechDef {
  id: string;
  name: string;
  faction: Faction;
  cost: { akce: number; barut: number };
  researchTicks: number;
  description: string;
}

export const TECHS: Record<string, TechDef> = {
  keskinOk: {
    id: 'keskinOk', name: 'Keskin Oklar', faction: Faction.Osmanli,
    cost: { akce: 100, barut: 0 }, researchTicks: 20 * 30,
    description: 'Okçu ve Tüfekçi hasarı +%25',
  },
  celikZirh: {
    id: 'celikZirh', name: 'Çelik Zırh', faction: Faction.Osmanli,
    cost: { akce: 120, barut: 0 }, researchTicks: 20 * 35,
    description: 'Yeniçeri ve Azap canı +%20',
  },
  kusatmaUstasi: {
    id: 'kusatmaUstasi', name: 'Kuşatma Ustası', faction: Faction.Osmanli,
    cost: { akce: 80, barut: 25 }, researchTicks: 20 * 30,
    description: 'Şahi Topu menzili +10, splash +%25',
  },
  rumAtesi: {
    id: 'rumAtesi', name: 'Rum Ateşi', faction: Faction.Bizans,
    cost: { akce: 100, barut: 0 }, researchTicks: 20 * 30,
    description: 'Toksotes ve Arbaletli hasarı +%25',
  },
  demirKalkan: {
    id: 'demirKalkan', name: 'Demir Kalkanlar', faction: Faction.Bizans,
    cost: { akce: 120, barut: 0 }, researchTicks: 20 * 35,
    description: 'Skutatos ve Milis canı +%20',
  },
  surUstaligi: {
    id: 'surUstaligi', name: 'Sur Ustalığı', faction: Faction.Bizans,
    cost: { akce: 150, barut: 0 }, researchTicks: 20 * 30,
    description: 'Sur canı +%50, üretim hızı +%15',
  },
};

export type TechId = keyof typeof TECHS;

export interface FactionTech {
  researched: Set<string>;
  current: string | null;
  remaining: number;
}

export class TechSystem {
  readonly factions: FactionTech[] = [
    { researched: new Set(), current: null, remaining: 0 },
    { researched: new Set(), current: null, remaining: 0 },
  ];

  research(faction: number, techId: string, resources: { akce: number; barut: number }): string | null {
    const tech = TECHS[techId];
    if (!tech || tech.faction !== faction) return 'geçersiz teknoloji';
    const f = this.factions[faction];
    if (f.researched.has(techId)) return 'zaten araştırıldı';
    if (f.current !== null) return 'başka araştırma devam ediyor';
    if (resources.akce < tech.cost.akce) return 'akçe yetersiz';
    if (resources.barut < tech.cost.barut) return 'barut yetersiz';
    resources.akce -= tech.cost.akce;
    resources.barut -= tech.cost.barut;
    f.current = techId;
    f.remaining = tech.researchTicks;
    return null;
  }

  update(tick: number, events: DomainEvent[]) {
    for (let faction = 0; faction < 2; faction++) {
      const f = this.factions[faction];
      if (f.current === null) continue;
      if (--f.remaining <= 0) {
        f.researched.add(f.current);
        events.push({ kind: 'TeknolojiTamamlandi', tick, faction, techId: f.current });
        f.current = null;
      }
    }
  }

  has(faction: number, techId: string): boolean {
    return this.factions[faction].researched.has(techId);
  }

  damageMul(faction: number, unitType: UnitTypeId): number {
    if (faction === Faction.Osmanli && this.has(faction, 'keskinOk')) {
      if (unitType === 'okcu' || unitType === 'tufekci') return 1.25;
    }
    if (faction === Faction.Bizans && this.has(faction, 'rumAtesi')) {
      if (unitType === 'toksotes' || unitType === 'arbaletli') return 1.25;
    }
    return 1;
  }

  hpMul(faction: number, unitType: UnitTypeId): number {
    if (faction === Faction.Osmanli && this.has(faction, 'celikZirh')) {
      if (unitType === 'yeniceri' || unitType === 'azap') return 1.2;
    }
    if (faction === Faction.Bizans && this.has(faction, 'demirKalkan')) {
      if (unitType === 'skutatos' || unitType === 'milis') return 1.2;
    }
    return 1;
  }

  siegeRangeMul(faction: number): number {
    if (faction === Faction.Osmanli && this.has(faction, 'kusatmaUstasi')) return 1;
    return 0;
  }

  siegeRangeBonus(faction: number): number {
    if (faction === Faction.Osmanli && this.has(faction, 'kusatmaUstasi')) return 10;
    return 0;
  }

  siegeSplashMul(faction: number): number {
    if (faction === Faction.Osmanli && this.has(faction, 'kusatmaUstasi')) return 1.25;
    return 1;
  }

  wallHpMul(): number {
    return this.has(1, 'surUstaligi') ? 1.5 : 1;
  }

  buildSpeedMul(faction: number): number {
    if (faction === Faction.Bizans && this.has(faction, 'surUstaligi')) return 1.15;
    return 1;
  }
}
