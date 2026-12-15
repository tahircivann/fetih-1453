import type { WebGLRenderer } from 'three';
import type { RtsCamera } from '../render/camera';
import { CloudFlight } from '../render/cloudFlight';
import { frontAt, fronts, score, type Side } from '../sim/campaign';
import { relief } from './campaign';

export class Arrival {
  private flight: CloudFlight;
  private overlay = document.createElement('div');
  private start?: number;
  private progress = 0;
  private duration: number;
  private warm = false;

  constructor(
    rts: RtsCamera,
    compact: boolean,
    title: boolean,
    wins: Side[],
    private done: () => void,
  ) {
    this.flight = new CloudFlight(rts, compact);
    this.duration = title ? 4000 : 5100;
    const front = frontAt(wins);
    const [a, b] = score(wins);
    const caption = title ? 'Konstantiniyye' : ['İlk Muharebe', 'İkinci Muharebe', 'Son Muharebe'][wins.length];
    this.overlay.id = 'arrival';
    this.overlay.innerHTML = `
      <div class="chapter">
        <div><svg viewBox="0 0 76 38" aria-hidden="true"><path d="${relief[front]}"/></svg></div>
        <span>${caption}</span>
        <h1>${title ? 'Fetih 1453' : fronts[front].name}</h1>
        <small>${title ? '6 Nisan  ·  29 Mayıs' : 'Osmanlı　' + a + ' – ' + b + '　Bizans'}</small>
      </div>
      <button data-skip>Atla <span>»</span></button>`;
    this.overlay.querySelector('button')!.onclick = () => this.finish();
    document.body.classList.add('arriving');
    document.body.appendChild(this.overlay);
  }

  move(now: number) {
    // GPU ilk karede programları derler. Uçuş süresini ikinci kareden başlat.
    if (this.warm) this.start ??= now;
    this.warm = true;
    const t = (this.progress = Math.min(1, (now - (this.start ?? now)) / this.duration));
    if (t >= 1) return this.finish();
    this.flight.move(t);
    const clamp = (n: number) => Math.max(0, Math.min(1, n));
    this.overlay.style.setProperty('--reveal', String(Math.min(clamp(t * 9), clamp((0.59 - t) * 6))));
    this.overlay.style.setProperty('--size', String(0.94 + t * 0.19));
    this.overlay.style.setProperty('--bars', String(clamp((1 - t) * 5)));
    this.overlay.style.setProperty('--dim', String(clamp((0.72 - t) * 4) * 0.22));
  }

  draw(renderer: WebGLRenderer) {
    this.flight.draw(renderer, this.progress);
  }

  finish() {
    this.flight.dispose();
    this.overlay.remove();
    document.body.classList.remove('arriving');
    this.done();
  }
}
