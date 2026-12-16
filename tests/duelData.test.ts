import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runHeadless } from '../src/dev/duelPanel';
import { createLykosValley } from '../src/sim/map';
import { BIZ_UNITS, OSM_UNITS } from '../src/ui/matchups';

/**
 * Düello tablosunu yeniden ölçer ve src/ui/duelData.ts dosyasına yazar (oyundaki F4 paneli ve geliştirici paneli bunu gösterir).
 * Denge değişince: WRITE_DUELS=1 npx vitest run tests/duelData.test.ts
 */
describe.skipIf(!process.env.WRITE_DUELS)('düello verisi', () => {
  it('bütün eşleşmeler, iki mesafe', () => {
    const map = createLykosValley();
    const data: Record<string, Record<string, Record<string, [number, number, number, number]>>> = {};
    for (const dist of [25, 50]) {
      for (const a of OSM_UNITS) {
        for (const b of BIZ_UNITS) {
          const r = runHeadless(map, a, b, dist);
          ((data[dist] ??= {})[a] ??= {})[b] = [r.wins, Math.round(r.winnerHp * 100), Math.round(r.sec), r.draws];
        }
      }
    }
    const body = `// Otomatik üretildi: WRITE_DUELS=1 npx vitest run tests/duelData.test.ts (${new Date().toISOString().slice(0, 10)})
// [Osmanlı puanı / 40, galibin kalan canı %, ortalama süre sn, beraberlik]; sur önünde, yakın (25 m) ve uzak (50 m) başlangıç.
export const DUEL_DATA: Record<'25' | '50', Record<string, Record<string, [number, number, number, number]>>> = ${JSON.stringify(data)};
`;
    writeFileSync(new URL('../src/ui/duelData.ts', import.meta.url), body);
    expect(Object.keys(data)).toHaveLength(2);
  }, 900000);
});
