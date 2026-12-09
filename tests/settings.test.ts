import { describe, expect, it } from 'vitest';
import { createLykosValley } from '../src/sim/map';
import { setupStandardMatch } from '../src/sim/scenario';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';
import { DEFAULT_SETTINGS, SettingsStore } from '../src/ui/settings';

function memoryStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

describe('ayarlar', () => {
  it('kaydedilir, yeniden açılınca okunur, sınır dışı değerler kırpılır', () => {
    const storage = memoryStorage();
    const a = new SettingsStore(storage);
    expect(a.get()).toEqual(DEFAULT_SETTINGS);
    let seen = 0;
    a.subscribe(() => seen++);
    a.set({ shadows: false, cameraSpeed: 9, uiScale: 0.1, quality: 'orta' });
    expect(seen).toBe(2);
    const b = new SettingsStore(storage);
    expect(b.get()).toMatchObject({ shadows: false, cameraSpeed: 2, uiScale: 0.8, quality: 'orta', labels: true });
    b.reset();
    expect(new SettingsStore(storage).get()).toEqual(DEFAULT_SETTINGS);
  });

  it('bozuk kayıt varsayılanlara döner', () => {
    const storage = memoryStorage();
    storage.setItem('fetih.settings', '{bozuk');
    expect(new SettingsStore(storage).get()).toEqual(DEFAULT_SETTINGS);
  });

  it('zorluk: gelir çarpanı yalnız o tarafın gelirini değiştirir', () => {
    const run = (mul: number) => {
      const sim = new Simulation(createLykosValley(), new LocalCommandQueue(), { publish: () => {} });
      setupStandardMatch(sim);
      sim.economy.factions[1].incomeMul = mul;
      for (let t = 0; t < 200; t++) sim.step();
      return sim.economy.factions.map((f) => f.resources.akce);
    };
    const [o1, b1] = run(1);
    const [o2, b2] = run(1.3);
    expect(o2).toBeCloseTo(o1, 5);
    expect(b2).toBeGreaterThan(b1);
  });
});
