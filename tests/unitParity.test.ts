import { describe, expect, it } from 'vitest';
import { UNIT_TYPES, rangedResist, type UnitTypeId } from '../src/sim/content/units';

/** Menzil boyunca ortalama isabet (hareketsiz, açık alan): falloff eğrisinin ortalaması. */
const meanAccuracy = (id: UnitTypeId) => {
  const t = UNIT_TYPES[id];
  return t.accuracy * (1 - (('falloff' in t ? t.falloff : undefined) ?? 0.4) / 2);
};
const accuracyAt = (id: UnitTypeId, frac: number) => {
  const t = UNIT_TYPES[id];
  return t.accuracy * (1 - (('falloff' in t ? t.falloff : undefined) ?? 0.4) * frac);
};

describe('birim dengesi', () => {
  it('ağır yakın dövüşçü oka dayanıklı, zırhsız hafif piyadeye ok sert işler; menzilliler dirençsiz', () => {
    for (const id of ['yeniceri', 'skutatos'] as const) {
      const r = rangedResist(UNIT_TYPES[id], 'delici');
      expect(r.damage).toBeLessThan(1);
      expect(r.suppression).toBeLessThan(1);
    }
    // Okçu hafif piyadenin antisi: ok zırhsız Azap ve Milis'e tam (biraz fazla) işler, morali bozar
    for (const id of ['azap', 'milis'] as const) {
      const r = rangedResist(UNIT_TYPES[id], 'delici');
      expect(r.damage).toBeGreaterThan(1);
      expect(r.suppression).toBeGreaterThan(1);
    }
    for (const id of ['azap', 'milis', 'yeniceri', 'skutatos'] as const) {
      // Kurşun ve civata kalkanı deler: yalnız moral baskısı azalır
      expect(rangedResist(UNIT_TYPES[id], 'mermi').damage).toBe(1);
    }
    for (const id of ['okcu', 'toksotes', 'tufekci', 'arbaletli'] as const) {
      expect(rangedResist(UNIT_TYPES[id], 'delici')).toEqual({ damage: 1, suppression: 1 });
    }
  });

  it('karşılık birimler aynı can, hasar, atış hızı ve yakın dövüşe sahip', () => {
    const core = (id: UnitTypeId) => {
      const t = UNIT_TYPES[id];
      return { size: t.size, hp: t.hp, cooldown: t.cooldown, damage: t.damage, damageType: t.damageType, suppression: t.suppression, salvo: t.salvo, melee: t.melee };
    };
    expect(core('arbaletli')).toEqual(core('tufekci'));
    expect(core('toksotes')).toEqual(core('okcu'));
    expect(core('milis')).toEqual(core('azap'));
    // Yeniçeri ile Skutatoi tek farkla eş: Skutatoi'nin büyük kalkanı kurşunu tutar, Yeniçeri kılıçta daha ustadır (Skutatoi'ye karşı güçlü)
    expect({ ...core('skutatos'), melee: { ...UNIT_TYPES.skutatos.melee, skill: 0 } }).toEqual({ ...core('yeniceri'), melee: { ...UNIT_TYPES.yeniceri.melee, skill: 0 } });
    expect(UNIT_TYPES.yeniceri.melee.skill).toBeGreaterThan(UNIT_TYPES.skutatos.melee.skill);
    expect(UNIT_TYPES.skutatos.shield && !UNIT_TYPES.yeniceri.shield).toBe(true);
  });

  it('Okçu = Toksotes, Azap = Milis, Yeniçeri = Skutatoi: menzil, zırh, yürürken isabet, bayrak gücü ve fiyat aynı', () => {
    const full = (id: UnitTypeId) => {
      const t = UNIT_TYPES[id] as (typeof UNIT_TYPES)[UnitTypeId] & { moveAccuracy?: number; capture?: number };
      return { range: t.range, armor: t.armor, accuracy: t.accuracy, moveAccuracy: t.moveAccuracy, capture: t.capture, cost: t.cost, buildTicks: t.buildTicks };
    };
    expect(full('toksotes')).toEqual(full('okcu'));
    expect(full('milis')).toEqual(full('azap'));
    expect(full('skutatos')).toEqual(full('yeniceri'));
    expect(UNIT_TYPES.yeniceri.armor).toBe('agir');
  });

  it('Tüfekçi = Arbaletli: menzil, isabet ve mesafeyle isabet düşüşü aynı', () => {
    for (const frac of [0, 0.5, 1]) expect(accuracyAt('tufekci', frac)).toBe(accuracyAt('arbaletli', frac));
    expect(meanAccuracy('tufekci')).toBe(meanAccuracy('arbaletli'));
    expect(UNIT_TYPES.tufekci.range).toBe(UNIT_TYPES.arbaletli.range);
  });

});
