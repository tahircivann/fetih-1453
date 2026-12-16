export const effects = {
  cannon: 'Top ateşi',
  light: 'Hafif top',
  earth: 'Toprağa isabet',
  masonry: 'Sura isabet',
  collapse: 'Sur yıkılması',
  sling: 'Mancınık',
  rifle: 'Tüfek yaylımı',
  bow: 'Yay kirişi',
  bolt: 'Arbalet yaylımı',
  strike: 'Ok isabeti',
  steel: 'Kılıç çarpışması',
  charge: 'Hücum',
  death: 'Asker düşüşü',
  rout: 'Bozgun',
  order: 'Emir alındı',
  attack: 'Saldırı emri',
  capture: 'Sancak ele geçirildi',
  victory: 'Zafer',
  defeat: 'Yenilgi',
  click: 'Arayüz',
};
export type Effect = keyof typeof effects;

export function clips(kind: Effect) {
  // Geçici: saldırı emri, gerçek ses gelene kadar emir sesini daha pes çalar
  if (kind === 'attack') return ['order'];
  return ['cannon', 'light', 'earth', 'masonry', 'rifle', 'bow', 'bolt', 'strike', 'steel', 'death'].includes(kind)
    ? [kind + '1', kind + '2']
    : [kind];
}

export const notifications = new Set<Effect>(['capture', 'order', 'attack', 'victory', 'defeat', 'click']);

// Yalnız ses saatini kullanır, çevrim içi simülasyonun rastgele dizisini etkilemez.
export function volleyTimes(kind: Effect, count: number): number[] {
  const times = [0];
  if (kind !== 'rifle' && kind !== 'bolt') return times;
  const scale = kind === 'rifle' ? 1 : 0.8;
  while (times.length < Math.min(count, 6)) {
    times.push(times[times.length - 1] + scale * (0.028 + Math.random() * 0.058));
  }
  return times;
}
