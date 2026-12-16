import { statSync } from 'node:fs';
import { it, expect } from 'vitest';
import { PerspectiveCamera } from 'three';
import { screenMix, cameraMix } from '../src/audio/spatial';
import { effects, clips, type Effect } from '../src/audio/foley';

it('kamera dışındaki atış sessiz kalır, görünür isabet duyulur', () => {
  const camera = new PerspectiveCamera(45, 1, 0.5, 800);
  camera.position.set(64, 24, 116);
  camera.lookAt(64, 0, 100);
  camera.updateMatrixWorld();
  expect(cameraMix(camera, 64, 1, 40)).toBeNull();
  expect(cameraMix(camera, 64, 1, 140)).toBeNull();
  expect(cameraMix(camera, 64, 1, 100)?.gain).toBeGreaterThan(0.9);
  expect(cameraMix(camera, 59, 1, 100)!.pan).toBeLessThan(0);
  camera.position.z = 84;
  camera.lookAt(64, 0, 100);
  camera.updateMatrixWorld();
  expect(cameraMix(camera, 59, 1, 100)!.pan).toBeGreaterThan(0);
});

it('yükseklikle ses ve tizler azalır, çerçeve dışında ses kesilir', () => {
  const near = screenMix(0, 0, 20)!,
    normal = screenMix(0, 0, 60)!,
    far = screenMix(0, 0, 120)!;
  expect(near.gain).toBeGreaterThan(normal.gain);
  expect(far.gain).toBeLessThan(0.1);
  expect(far.cutoff).toBeLessThan(normal.cutoff);
  expect(screenMix(1.05, 0, 20)).toBeNull();
  expect(screenMix(0, -1.05, 20)).toBeNull();
});

it('kayıtların her çeşidi pakette bulunur ve toplam boyut 1,5 MB altında kalır', () => {
  const files = ['valley', ...(Object.keys(effects) as Effect[]).flatMap(clips)];
  const sizes = files.map((file) => statSync('public/audio/' + file + '.mp3').size);
  expect(Math.min(...sizes)).toBeGreaterThan(1000);
  expect(sizes.reduce((a, b) => a + b, 0)).toBeLessThan(1500000);
});

it('yaylım kısa aralıklarla duyulur ve tek asker tek ses çıkarır', async () => {
  const { volleyTimes } = await import('../src/audio/foley');
  for (const kind of ['rifle', 'bolt'] as const) {
    expect(volleyTimes(kind, 1)).toEqual([0]);
    const times = volleyTimes(kind, 6);
    expect(times).toHaveLength(6);
    expect(times[5]).toBeLessThan(0.44);
    expect(times.every((t, i) => !i || t - times[i - 1] > 0.022)).toBe(true);
  }
  expect(volleyTimes('bow', 6)).toEqual([0]);
});
