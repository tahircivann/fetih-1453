export const STORAGE_OPTIONS = [0.5, 1, 2, 5, 0] as const;
export type MatchRules = { fog: boolean; storage: typeof STORAGE_OPTIONS[number] };
export const DEFAULT_RULES: MatchRules = { fog: true, storage: 1 };

export function isRules(value: unknown): value is MatchRules {
  if (!value || typeof value !== 'object') return false;
  const r = value as MatchRules;
  return typeof r.fog === 'boolean' && STORAGE_OPTIONS.includes(r.storage);
}
