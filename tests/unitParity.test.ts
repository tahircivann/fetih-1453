import { describe, expect, it } from 'vitest';
import { UNIT_TYPES, rangedResist } from '../src/sim/content/units';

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

  it('karşılık birimler eş savaş değerlerine sahip', () => {
    const combat = (id: keyof typeof UNIT_TYPES) => {
      const t = UNIT_TYPES[id];
      return { size: t.size, hp: t.hp, range: t.range, cooldown: t.cooldown, accuracy: t.accuracy, damage: t.damage, damageType: t.damageType, suppression: t.suppression, salvo: t.salvo, melee: t.melee };
    };
    expect(combat('arbaletli')).toEqual(combat('tufekci'));
    expect(combat('toksotes')).toEqual(combat('okcu'));
    expect(combat('milis')).toEqual(combat('azap'));
  });
});
