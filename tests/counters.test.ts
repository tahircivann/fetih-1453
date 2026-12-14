import { describe, expect, it } from 'vitest';
import { duel } from './balance.test';

/** Açık arazide teke tek düello, birkaç tohum (yarısı yer değiştirmiş): Osmanlı galibiyet oranı. */
const osmanliWins = (a: string, b: string, n = 4) => {
  let w = 0;
  for (let s = 1; s <= n; s++) w += duel(a, b, s, s % 2 === 0).score > 0 ? 1 : 0;
  return w / n;
};

describe('anti döngüsü', () => {
  it('kurşun kalkansız ağır piyadeyi deler, büyük kalkan kurşunu tutar', () => {
    expect(osmanliWins('yeniceri', 'arbaletli')).toBeLessThanOrEqual(0.25);
    expect(osmanliWins('tufekci', 'skutatos')).toBeLessThanOrEqual(0.25);
  });

  it('ağır piyade hafif piyadeyi, hafif piyade menzilliyi yener', () => {
    expect(osmanliWins('yeniceri', 'milis')).toBeGreaterThanOrEqual(0.75);
    expect(osmanliWins('azap', 'skutatos')).toBeLessThanOrEqual(0.25);
    expect(osmanliWins('azap', 'toksotes')).toBeGreaterThanOrEqual(0.75);
    expect(osmanliWins('okcu', 'milis')).toBeLessThanOrEqual(0.25);
  });

  it('kurşun ve civata okçunun antisi', () => {
    expect(osmanliWins('tufekci', 'toksotes')).toBeGreaterThanOrEqual(0.75);
    expect(osmanliWins('okcu', 'arbaletli')).toBeLessThanOrEqual(0.25);
  });

  it('Şahi topçunun, Hafif Top Azap hücumunun antisi; Yeniçeri ile Hafif Top çekişmeli', () => {
    expect(osmanliWins('sahi', 'hafifTop')).toBeGreaterThanOrEqual(0.75);
    expect(osmanliWins('sahi', 'manganon')).toBeGreaterThanOrEqual(0.75);
    expect(osmanliWins('azap', 'hafifTop')).toBeLessThanOrEqual(0.5);
    // İlk bozgun düelloyu bitirir: saçma Yeniçeri'yi yolda kırabilir, ama top hücumu her zaman durduramaz
    expect(osmanliWins('yeniceri', 'hafifTop', 16)).toBeGreaterThan(0);
    expect(osmanliWins('yeniceri', 'hafifTop', 16)).toBeLessThan(1);
  });
});
