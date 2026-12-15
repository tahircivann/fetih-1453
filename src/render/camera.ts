import * as THREE from 'three';

/** RTS kamerası: WASD / oklar / kenar kaydırma, tekerlek zoom, orta tuşla döndürme. */
export class RtsCamera {
  readonly camera: THREE.PerspectiveCamera;
  target = new THREE.Vector3();
  yaw = Math.PI;
  readonly pitch = THREE.MathUtils.degToRad(55);
  height = 48;
  /** Ayarlar: kaydırma hızı çarpanı, kenar kaydırma, döndürme yönü. Kapalıyken (menü) girdi yok sayılır. */
  speedMul = 1;
  edgeScroll = true;
  invertRotate = false;
  enabled = true;
  private keys = new Set<string>();
  private mouse = { x: -1, y: -1, inside: false };
  private rotating = false;
  private lastX = 0;

  constructor(
    dom: HTMLElement,
    private bounds: { width: number; depth: number },
  ) {
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.5, 800);
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    dom.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') {
        this.mouse.inside = false;
        return;
      }
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
      this.mouse.inside = true;
      if (this.rotating) {
        this.yaw -= (e.clientX - this.lastX) * 0.006 * (this.invertRotate ? -1 : 1);
        this.lastX = e.clientX;
      }
    });
    dom.addEventListener('pointerleave', () => (this.mouse.inside = false));
    dom.addEventListener('pointerdown', (e) => {
      if (e.button === 1) {
        this.rotating = true;
        this.lastX = e.clientX;
        e.preventDefault();
      }
    });
    window.addEventListener('pointerup', (e) => {
      if (e.button === 1) this.rotating = false;
    });
    dom.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        if (!this.enabled) return;
        this.height = THREE.MathUtils.clamp(this.height * (1 + Math.sign(e.deltaY) * 0.1), 20, 120);
      },
      { passive: false },
    );
  }

  resize(w: number, h: number) {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  lookAt(x: number, z: number) {
    this.target.set(x, 0, z);
  }

  update(dt: number) {
    let fx = 0;
    let fz = 0;
    const k = this.enabled ? this.keys : new Set<string>();
    if (k.has('KeyW') || k.has('ArrowUp')) fz += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) fz -= 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) fx -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) fx += 1;
    const rot = this.invertRotate ? -1 : 1;
    if (k.has('KeyQ')) this.yaw += dt * 1.5 * rot;
    if (k.has('KeyE')) this.yaw -= dt * 1.5 * rot;
    const edge = 12;
    if (this.enabled && this.edgeScroll && this.mouse.inside && !this.rotating) {
      if (this.mouse.x < edge) fx -= 1;
      if (this.mouse.x > window.innerWidth - edge) fx += 1;
      if (this.mouse.y < edge) fz += 1;
      if (this.mouse.y > window.innerHeight - edge) fz -= 1;
    }
    const speed = this.height * 1.1 * this.speedMul;
    // İleri = kameranın baktığı yön (XZ düzleminde)
    const forwardX = -Math.sin(this.yaw);
    const forwardZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);
    this.target.x += (forwardX * fz + rightX * fx) * speed * dt;
    this.target.z += (forwardZ * fz + rightZ * fx) * speed * dt;
    this.target.x = THREE.MathUtils.clamp(this.target.x, 0, this.bounds.width);
    this.target.z = THREE.MathUtils.clamp(this.target.z, 0, this.bounds.depth);

    const back = this.height / Math.tan(this.pitch);
    this.camera.position.set(
      this.target.x + Math.sin(this.yaw) * back,
      this.target.y + this.height,
      this.target.z + Math.cos(this.yaw) * back,
    );
    this.camera.lookAt(this.target);
  }
}
