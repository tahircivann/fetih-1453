export type Front = 'valley' | 'city' | 'field';
export type Side = 0 | 1;
export const fronts = {
  valley: { name: 'Lykos Vadisi', hint: 'Üç köprüyü tut, ikmal yollarını koru.' },
  city: { name: 'Mese Caddesi', hint: 'Surların ardında dar sokaklardan forumlara sız.' },
  field: { name: 'Trakya Ovası', hint: 'Geniş kanatlardan ilerle, değirmenlerin arasındaki ikmali kes.' },
};

// Kaydedilen skor, oynanacak bir savaş kaldığı sürece geçerlidir.
export function isActiveSeries(wins: unknown): wins is Side[] {
  return (
    Array.isArray(wins) &&
    wins.length <= 2 &&
    wins.every((side) => side === 0 || side === 1) &&
    (wins.length < 2 || wins[0] !== wins[1])
  );
}

export function frontAt(wins: readonly Side[]): Front {
  const [ottoman, byzantine] = score(wins);
  return ottoman === byzantine ? 'valley' : ottoman > byzantine ? 'city' : 'field';
}

export function score(wins: readonly Side[]): [number, number] {
  const ottoman = wins.filter((w) => w === 0).length;
  return [ottoman, wins.length - ottoman];
}

export function afterBattle(wins: readonly Side[], winner: number) {
  if ((winner !== 0 && winner !== 1) || !isActiveSeries(wins)) throw Error('Geçersiz savaş sonucu');
  const results: Side[] = [...wins, winner];
  const points = score(results);
  return { results, points, next: points.includes(2) ? null : frontAt(results) };
}
