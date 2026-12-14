import type { UnitTypeId } from '../sim/content/units';

/** Satır içi SVG simgeleri (currentColor ile boyanır; dış dosya yok). */
const svg = (body: string, cls = '') =>
  `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const ICONS = {
  /** İnsan gücü: miğfer */
  asker: svg('<path d="M12 3c-4.4 0-7 3.3-7 7.6V14h14v-3.4C19 6.3 16.4 3 12 3z" fill="currentColor" fill-opacity=".25"/><path d="M12 1.5V3M5 14h14l-1.2 3H6.2zM10 14v-3.5h4V14"/>'),
  /** Akçe: gümüş sikke */
  akce: svg('<circle cx="12" cy="12" r="8" fill="currentColor" fill-opacity=".25"/><circle cx="12" cy="12" r="5"/><path d="M12 9.5v5M10 12h4"/>'),
  /** Barut: fıçı ve fitil */
  barut: svg('<path d="M7 6h10l1 6-1 6H7l-1-6z" fill="currentColor" fill-opacity=".25"/><path d="M6.3 9h11.4M6.3 15h11.4M12 6V3.5c1.5 0 2.5-1 2.5-2"/>'),
  /** Nüfus: iki silüet */
  nufus: svg('<circle cx="9" cy="8" r="3"/><path d="M3.5 19c.6-3.3 2.8-5 5.5-5s4.9 1.7 5.5 5" fill="currentColor" fill-opacity=".25"/><circle cx="16.5" cy="9" r="2.4"/><path d="M15.5 14.2c2.6-.2 4.4 1.4 5 4.3"/>'),
  saat: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>'),
  sancak: svg('<path d="M6 21V3"/><path d="M6 4h11l-2.5 3.5L17 11H6" fill="currentColor" fill-opacity=".35"/>'),
  moral: svg('<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" fill="currentColor" fill-opacity=".25"/>'),
  kilic: svg('<path d="M14.5 3.5 20.5 3.5 20.5 9.5 9 21 3 15z" fill="currentColor" fill-opacity=".15"/><path d="M5 13l6 6M3 21l3-3"/>'),
  hiz: svg('<path d="M5 6l7 6-7 6zM12 6l7 6-7 6z" fill="currentColor" fill-opacity=".3"/>'),
  goz: svg('<path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="3" fill="currentColor"/>'),
  olay: svg('<path d="M7 4h11v13a3 3 0 0 1-3 3H6" fill="currentColor" fill-opacity=".18"/><path d="M7 4a2 2 0 0 0-2 2v2h2M6 20a3 3 0 0 0 3-3V4M11 9h4M11 12.5h4M11 16h2"/>'),
  menu: svg('<path d="M4 6.5h16M4 12h16M4 17.5h16"/>'),
  ayar: svg('<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>'),
} as const;

/** Taraf armaları: Osmanlı hilal-yıldız, Bizans haç. */
export const EMBLEMS = [
  `<svg class="emblem" viewBox="0 0 24 24" aria-hidden="true"><path d="M13.5 4.2a8 8 0 1 0 0 15.6 6.4 6.4 0 1 1 0-15.6z" fill="currentColor"/><path d="M17.6 9.2l.7 2 2.1.1-1.7 1.3.6 2.1-1.7-1.2-1.8 1.2.6-2.1-1.7-1.3 2.2-.1z" fill="currentColor"/></svg>`,
  `<svg class="emblem" viewBox="0 0 24 24" aria-hidden="true"><path d="M10.2 3h3.6v7.2H21v3.6h-7.2V21h-3.6v-7.2H3v-3.6h7.2z" fill="currentColor"/></svg>`,
];

const UNIT_SVG: Record<UnitTypeId, string> = {
  // Yay
  okcu: '<path d="M7 3c6 3 6 15 0 18"/><path d="M7 3v18" stroke-width="1"/><path d="M4 12h15M16 9.5l3 2.5-3 2.5"/>',
  toksotes: '<path d="M7 3c6 3 6 15 0 18"/><path d="M7 3v18" stroke-width="1"/><path d="M4 12h15M16 9.5l3 2.5-3 2.5"/>',
  // Tüfek
  tufekci: '<path d="M2.5 15.5l14-7 1.2 2.3-8.6 4.3.8 2.2-2.6 1.3-1-2.1-2.6 1.3z" fill="currentColor" fill-opacity=".3"/><path d="M16.5 8.5l4-2"/><path d="M19.8 3.8l.8 1.6M21.6 3l.4 1"/>',
  // Arbalet
  arbaletli: '<path d="M12 3v18M7 21h10"/><path d="M4 8c2.5-2.6 13.5-2.6 16 0"/><path d="M4 8l8 4 8-4" stroke-width="1"/>',
  // Mızrak ve kalkan
  azap: '<path d="M18 2.5l-1.4 3.6L5 20"/><path d="M18 2.5l-3.6 1.6 2.2 2"/><circle cx="9" cy="14" r="4.8" fill="currentColor" fill-opacity=".25"/>',
  milis: '<path d="M18 2.5l-1.4 3.6L5 20"/><path d="M18 2.5l-3.6 1.6 2.2 2"/><circle cx="9" cy="14" r="4.8" fill="currentColor" fill-opacity=".25"/>',
  skutatos: '<path d="M18 2.5l-1.4 3.6L5 20"/><path d="M18 2.5l-3.6 1.6 2.2 2"/><path d="M9 7.5c3 0 4.5 1.5 4.5 5S11 19 9 20c-2-1-4.5-3.8-4.5-7.5s1.5-5 4.5-5z" fill="currentColor" fill-opacity=".25"/><path d="M9 10v7M6.8 12.5h4.4" stroke-width="1.2"/>',
  // Kılıç (pala)
  yeniceri: '<path d="M5 19c6-3 11-8 14-15-1 7-5 12-11 16.5z" fill="currentColor" fill-opacity=".25"/><path d="M4 16.5l3.5 3.5M3 21l2-2"/>',
  // Top
  sahi: '<path d="M3 10.5l14-3.5 1.5 4.5-13.5 4z" fill="currentColor" fill-opacity=".3"/><circle cx="9" cy="17" r="3.3"/><circle cx="9" cy="17" r=".8" fill="currentColor"/><path d="M19.5 7l1.8-.6"/>',
  // Mancınık
  hafifTop: '<path d="M4 12.5l11-2.5 1 3.2-10.5 2.6z" fill="currentColor" fill-opacity=".3"/><circle cx="8.5" cy="17" r="2.6"/><circle cx="8.5" cy="17" r=".7" fill="currentColor"/><path d="M17 10.6l1.6-.4M18.5 8.5l2-1M18.8 11.2l2.2.2M18.3 13.4l1.9 1"/>',
  // Şakaloz: ince uzun namlu, büyük parmaklı tekerlek
  sakaloz: '<path d="M3 13l15-3.2.6 2-15 3z" fill="currentColor" fill-opacity=".3"/><circle cx="8" cy="16.5" r="3.4"/><path d="M8 13.1v6.8M4.6 16.5h6.8" stroke-width="1"/><path d="M19.5 10.3l1.8-.4"/>',
  manganon: '<path d="M4 20h16M7 20l5-9 5 9"/><path d="M12 11L19 3.5M19 3.5l1.5 2.5"/><circle cx="19.5" cy="6.2" r="1.4" fill="currentColor"/>',
};

export function unitIcon(id: UnitTypeId): string {
  return svg(UNIT_SVG[id], 'unit');
}
