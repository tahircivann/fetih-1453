import { isActiveSeries, type Side } from '../sim/campaign';
import type { Balance } from '../sim/content/balance';
import type { MapId } from '../sim/map';
/**
 * Oyuncu ayarları: tarayıcıda (localStorage) saklanır, değişince dinleyicilere bildirilir.
 * Simülasyonu etkilemez; yalnız görüntü, kamera ve arayüz.
 */
export type Quality = 'dusuk' | 'orta' | 'yuksek';

export interface Settings {
  quality: Quality;
  shadows: boolean;
  cameraSpeed: number; // 0.5–2
  edgeScroll: boolean;
  invertRotate: boolean;
  labels: boolean;
  rangeRings: boolean;
  uiScale: number; // 0.8–1.25
  perfInfo: boolean;
  sfxVolume: number; // 0–1
  musicVolume: number; // 0–1
  muted: boolean;
  /** Tek tek kapatılan ses efektleri (Effect anahtarları). */
  mutedEffects: string[];
}

export const DEFAULT_SETTINGS: Settings = {
  quality: 'yuksek',
  shadows: true,
  cameraSpeed: 1,
  edgeScroll: true,
  invertRotate: false,
  labels: true,
  rangeRings: true,
  uiScale: 1,
  perfInfo: false,
  sfxVolume: 0.6,
  musicVolume: 0.3,
  muted: false,
  mutedEffects: [],
};

/** Kalite kademesinin çözünürlük ve gölge haritası karşılığı. */
export const QUALITY_PRESETS: Record<Quality, { pixelRatio: number; shadowMap: number; label: string }> = {
  dusuk: { pixelRatio: 1, shadowMap: 1024, label: 'Düşük' },
  orta: { pixelRatio: 1.5, shadowMap: 2048, label: 'Orta' },
  yuksek: { pixelRatio: 2, shadowMap: 2048, label: 'Yüksek' },
};

export type Difficulty = 'kolay' | 'normal' | 'zor';

/** Zorluk: yapay zekâ tarafının gelir çarpanı (oyuncunun geliri değişmez). */
export const DIFFICULTIES: Record<Difficulty, { incomeMul: number; label: string; note: string }> = {
  kolay: { incomeMul: 0.75, label: 'Kolay', note: 'Rakibin geliri %25 az' },
  normal: { incomeMul: 1, label: 'Normal', note: 'Eşit şartlar' },
  zor: { incomeMul: 1.3, label: 'Zor', note: 'Rakibin geliri %30 fazla' },
};

/** Ana menüden seçilen maç: sayfa yeniden yüklenince bununla başlar. */
export interface MatchConfig {
  wins?: Side[];
  arrival?: boolean;
  rules?: import('../sim/content/rules').MatchRules;
  popCap?: number;
  balance?: Balance;
  faction: number;
  difficulty: Difficulty;
  /** Harita (yoksa Lykos Vadisi). */
  map?: MapId;
  /** İzleme: iki taraf da yapay zekâ. */
  watch?: boolean;
  /** Çevrim içi maç: sunucudaki oda ve bu oyuncunun anahtarı (yeniden bağlanmak için). */
  online?: { room: string; token: string; host: boolean; balance?: Balance };
}

const SETTINGS_KEY = 'fetih.settings';
const MATCH_KEY = 'fetih.match';

function clampSettings(s: Settings): Settings {
  const q: Quality[] = ['dusuk', 'orta', 'yuksek'];
  return {
    ...s,
    quality: q.includes(s.quality) ? s.quality : DEFAULT_SETTINGS.quality,
    cameraSpeed: Math.min(2, Math.max(0.5, Number(s.cameraSpeed) || 1)),
    uiScale: Math.min(1.25, Math.max(0.8, Number(s.uiScale) || 1)),
    sfxVolume: Math.min(1, Math.max(0, Number(s.sfxVolume) ?? 0.6)),
    musicVolume: Math.min(1, Math.max(0, Number(s.musicVolume) ?? 0.3)),
    muted: !!s.muted,
    mutedEffects: Array.isArray(s.mutedEffects) ? s.mutedEffects.filter((k) => typeof k === 'string') : [],
  };
}

export class SettingsStore {
  private value: Settings;
  private readonly defaults: Settings = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches
    ? { ...DEFAULT_SETTINGS, quality: 'dusuk', shadows: false }
    : DEFAULT_SETTINGS;
  private listeners: ((s: Settings) => void)[] = [];

  constructor(private storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null) {
    let saved: Partial<Settings> = {};
    try {
      saved = JSON.parse(this.storage?.getItem(SETTINGS_KEY) ?? '{}') ?? {};
    } catch {
      saved = {};
    }
    this.value = clampSettings({ ...this.defaults, ...saved });
  }

  get(): Settings {
    return this.value;
  }

  set(patch: Partial<Settings>) {
    this.value = clampSettings({ ...this.value, ...patch });
    try {
      this.storage?.setItem(SETTINGS_KEY, JSON.stringify(this.value));
    } catch {
      /* gizli sekme vb.: kaydedilemezse oturum boyunca geçerli */
    }
    for (const l of this.listeners) l(this.value);
  }

  reset() {
    this.set({ ...this.defaults });
  }

  /** Dinleyiciyi hemen geçerli değerle de çağırır. */
  subscribe(fn: (s: Settings) => void) {
    this.listeners.push(fn);
    fn(this.value);
  }
}

/** Maç seçimi oturumluk saklanır: yeniden yüklemede maç başlar, sekme kapanınca menüye dönülür. */
export function loadMatch(): MatchConfig | null {
  try {
    const m = JSON.parse(sessionStorage.getItem(MATCH_KEY) ?? 'null');
    if (m && (m.faction === 0 || m.faction === 1) && m.difficulty in DIFFICULTIES && isActiveSeries(m.wins ?? [])) return m;
  } catch {
    /* yok say */
  }
  return null;
}

export function saveMatch(m: MatchConfig | null) {
  if (m) sessionStorage.setItem(MATCH_KEY, JSON.stringify(m));
  else sessionStorage.removeItem(MATCH_KEY);
}
