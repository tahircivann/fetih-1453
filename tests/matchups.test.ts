import { describe, expect, it } from 'vitest';
import { UNIT_TYPES, type UnitTypeId } from '../src/sim/content/units';
import { BIZ_UNITS, DUEL_GAMES, duelWins, OSM_UNITS, preyAndCounters } from '../src/ui/matchups';
import { unitInfoHtml } from '../src/ui/unitInfo';

describe('av ve anti tablosu', () => {
  it('tablo her Osmanlı × Bizans eşleşmesini içerir ve iki yönden tutarlıdır', () => {
    for (const o of OSM_UNITS)
      for (const b of BIZ_UNITS) {
        const w = duelWins(o, b)!;
        expect(w).toBeGreaterThanOrEqual(0);
        expect(w + duelWins(b, o)!).toBe(DUEL_GAMES);
      }
  });

  it('Mancınık dışında her birimin hem avı hem antisi var; Şahi topçunun antisi', () => {
    for (const id of [...OSM_UNITS, ...BIZ_UNITS] as UnitTypeId[]) {
      const p = preyAndCounters(id);
      // Mancınık açık arazi düellosu kazanmaz: işi sur arkasından toplu düşmanı dövmek
      if (id !== 'manganon') expect(p.beats.length, id).toBeGreaterThan(0);
      expect(p.losesTo.length, id).toBeGreaterThan(0);
    }
    expect(preyAndCounters('sahi').beats).toEqual(expect.arrayContaining(['hafifTop', 'manganon']));
  });

  it('bilgi kutusu her birim için saldırı, savunma ve hareket ayrıntısını eksiksiz yazar', () => {
    for (const id of Object.keys(UNIT_TYPES) as UnitTypeId[]) {
      const html = unitInfoHtml(id);
      expect(html, id).not.toMatch(/undefined|NaN/);
      for (const k of ['Savunma', 'Alınan hasar', 'Hareket', 'Avı:', 'Antisi:']) expect(html, `${id} ${k}`).toContain(k);
    }
    expect(unitInfoHtml('hafifTop')).toContain('Alan saldırısı');
    expect(unitInfoHtml('sahi')).toContain('topçu mürettebatına');
  });
});
