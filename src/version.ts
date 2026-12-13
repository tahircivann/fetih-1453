/** Derleme bilgisi: vite.config.ts'deki define ile gelir (sürüm, commit tarihi, kısa git hash'i). */
declare const __APP_VERSION__: string;
declare const __GIT_HASH__: string;
declare const __BUILD_DATE__: string;

export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0';
/** Kısa git hash'i; sonunda "+" varsa çalışma kopyasında commit'lenmemiş değişiklik vardı. */
export const GIT_HASH = typeof __GIT_HASH__ === 'string' ? __GIT_HASH__ : 'dev';
export const BUILD_DATE = typeof __BUILD_DATE__ === 'string' ? __BUILD_DATE__ : '';

/** "v0.1.29 · 13.12.2026 20:52 · a1b2c3d" */
export function versionText(): string {
  const d = new Date(BUILD_DATE);
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = isNaN(d.getTime()) ? '' : `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return [`v${APP_VERSION}`, date, GIT_HASH].filter(Boolean).join(' · ');
}
