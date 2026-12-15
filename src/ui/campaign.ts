import { fronts, type Front } from '../sim/campaign';
import { ICONS } from './icons';

export const relief = {
  field:
    'M1 30 Q14 20 33 26 T75 27 M8 33 Q30 22 70 33 M29 29 L32 14 L38 9 L44 14 L47 29 M38 15 L26 2 M38 15 L52 3 M38 15 L24 25 M38 15 L50 27 M36 28 V23 Q38 20 40 23 V28 M55 28 L59 13 L63 28',
  valley:
    'M3 31 V20 H15 V10 H12 V6 H17 V9 H21 V6 H26 V10 H24 V16 H52 V10 H50 V6 H55 V9 H59 V6 H64 V10 H61 V20 H73 V31 H45 V26 A7 7 0 0 0 31 26 V31 Z M15 20 V31 M61 20 V31 M24 16 V31 M52 16 V31 M38 16 V3 L49 6 L38 10 M31 35 H45',
  city: 'M4 31 H72 M8 31 V23 H14 A7 7 0 0 1 28 23 H48 A7 7 0 0 1 62 23 H68 V31 M25 17 V14 Q38 -4 51 14 V17 M25 14 H51 M38 5 V1 M35 31 V27 A3 3 0 0 1 41 27 V31 M31 17 V21 M38 17 V21 M45 17 V21 M17 26 V29 M23 26 V29 M53 26 V29 M59 26 V29',
};

const route: Front[] = ['field', 'valley', 'city'];

export function campaignStrip(active: Front, from?: Front) {
  const direction = from && route.indexOf(from) > route.indexOf(active) ? 'back' : 'forward';
  const cards = route.map((f) => {
    const state = f === active ? 'current' : f === from ? 'previous' : '';
    return `<div class="${state}"${f === active ? ' aria-current="step"' : ''}>
      <svg viewBox="0 0 76 38" aria-hidden="true"><path d="${relief[f]}"/></svg>${fronts[f].name}</div>`;
  });
  return `<div class="fronts ${direction}">${cards.join('')}</div>`;
}

export const campaignIntro =
  campaignStrip('valley') +
  '<p class="campaign-rule">İki savaş kazanan taraf seferi alır. Vadide Osmanlı kazanırsa şehre, Bizans kazanırsa ovaya geçilir. Skor 1–1 olursa son savaş yine vadide oynanır.</p>';

export const legend = `<div class="flag-key"><span>${ICONS.asker} Asker</span><span>${ICONS.akce} Akçe</span><span>${ICONS.barut} Barut</span><span>${ICONS.sancak} Zafer</span></div>`;
