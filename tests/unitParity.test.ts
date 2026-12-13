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
  it('yakın dövüş birimleri ok ve kurşuna dayanıklı, menzilliler değil', () => {
    for (const id of ['azap', 'milis', 'yeniceri', 'skutatos'] as const) {
      const r = rangedResist(UNIT_TYPES[id], 'delici');
      expect(r.damage).toBeLessThan(1);
      expect(r.suppression).toBeLessThan(1);
      expect(rangedResist(UNIT_TYPES[id], 'mermi').damage).toBeLessThan(1);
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
  });

  it('Tüfekçi yakında, Arbaletli uzakta güçlü; menzil boyunca ortalama isabet aynı (±%5)', () => {
    expect(accuracyAt('tufekci', 0.2)).toBeGreaterThan(accuracyAt('arbaletli', 0.2));
    expect(accuracyAt('tufekci', 1)).toBeLessThan(accuracyAt('arbaletli', 1));
    expect(Math.abs(meanAccuracy('tufekci') / meanAccuracy('arbaletli') - 1)).toBeLessThan(0.05);
  });

  it('Okçu yürürken, Toksotes dururken (daha uzun menzil) iyi atar', () => {
    expect(UNIT_TYPES.okcu.moveAccuracy).toBeGreaterThan(UNIT_TYPES.toksotes.moveAccuracy);
    expect(UNIT_TYPES.toksotes.range).toBeGreaterThan(UNIT_TYPES.okcu.range);
  });
});
