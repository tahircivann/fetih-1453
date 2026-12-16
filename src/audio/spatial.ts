import { Vector3, type PerspectiveCamera } from 'three';

export function screenMix(x: number, y: number, height: number) {
  const edge = Math.max(Math.abs(x), Math.abs(y));
  if (edge >= 1) return null;
  const zoom = Math.min(1, (28 / Math.max(1, height)) ** 1.65);
  return { gain: zoom * (1 - 0.38 * edge ** 2) * Math.min(1, (1 - edge) * 8), pan: x * 0.91, cutoff: 1250 + 15500 * zoom };
}
export type Mix = ReturnType<typeof screenMix>;
const point = new Vector3();
export function cameraMix(camera: PerspectiveCamera, x: number, y: number, z: number) {
  point.set(x, y, z).project(camera);
  if (!(point.z >= -1 && point.z <= 1)) return null;
  return screenMix(point.x, point.y, camera.position.y);
}
