export const effects = {
  cannon: 'Top ateşi',
  light: 'Hafif top',
  earth: 'Toprağa isabet',
  masonry: 'Sura isabet',
  collapse: 'Sur yıkılması',
  sling: 'Mancınık',
  rifle: 'Tüfek yaylımı',
  bow: 'Yay kirişi',
  bolt: 'Arbalet',
  strike: 'Ok isabeti',
  steel: 'Kılıç çarpışması',
  charge: 'Hücum',
  death: 'Asker düşüşü',
  rout: 'Bozgun',
  order: 'Emir alındı',
  capture: 'Sancak ele geçirildi',
  victory: 'Zafer',
  defeat: 'Yenilgi',
  click: 'Arayüz',
};
export type Effect = keyof typeof effects;

export function clips(kind: Effect) {
  return ['cannon', 'light', 'earth', 'masonry', 'rifle', 'bow', 'bolt', 'strike', 'steel', 'death'].includes(kind)
    ? [kind + '1', kind + '2']
    : [kind];
}

export const notifications = new Set<Effect>(['capture', 'order', 'victory', 'defeat', 'click']);
