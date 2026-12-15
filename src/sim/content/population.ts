export const DEFAULT_POP_CAP = 60;
export const POP_OPTIONS = [30, 40, 50, 60, 70, 80, 90, 100, 110, 120];

export function isPopCap(value: unknown): value is number {
  return typeof value === 'number' && POP_OPTIONS.includes(value);
}
