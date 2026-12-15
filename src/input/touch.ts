import type { RtsCamera } from '../render/camera';
import type { SelectionController } from './selection';

/** Tek parmakla sürükle, iki parmakla yakınlaştır. İki durumda da emir verme. */
export function bindTouch(canvas: HTMLCanvasElement, rts: RtsCamera, selection: SelectionController) {
  const fingers = new Map<number, PointerEvent>();
  let origin: PointerEvent | undefined;
  const distance = () => {
    const [a, b] = fingers.values();
    return Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY));
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || !rts.enabled) return;
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, e);
    origin = fingers.size === 1 ? e : undefined;
  });
  canvas.addEventListener('pointermove', (e) => {
    const last = fingers.get(e.pointerId);
    if (!last || !rts.enabled) return;
    if (fingers.size === 2) {
      const before = distance();
      fingers.set(e.pointerId, e);
      rts.height = Math.min(120, Math.max(20, (rts.height * before) / distance()));
      return;
    }
    if (fingers.size !== 1) return;
    if (origin && Math.hypot(e.clientX - origin.clientX, e.clientY - origin.clientY) < 8) return;
    origin = undefined;
    fingers.set(e.pointerId, e);
    const scale = (2 * rts.height * Math.tan((rts.camera.fov * Math.PI) / 360)) / (canvas.clientHeight * Math.sin(rts.pitch));
    const right = (last.clientX - e.clientX) * scale;
    const forward = ((e.clientY - last.clientY) * scale) / Math.sin(rts.pitch);
    rts.target.x += Math.cos(rts.yaw) * right - Math.sin(rts.yaw) * forward;
    rts.target.z -= Math.sin(rts.yaw) * right + Math.cos(rts.yaw) * forward;
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!fingers.delete(e.pointerId)) return;
    if (origin && rts.enabled && Math.hypot(e.clientX - origin.clientX, e.clientY - origin.clientY) < 8)
      selection.tap(e.clientX, e.clientY);
    origin = undefined;
  });
  canvas.addEventListener('lostpointercapture', (e) => {
    if (fingers.delete(e.pointerId)) origin = undefined;
  });
}
