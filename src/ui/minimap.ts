import type { Simulation } from '../sim/simulation';
import { OWNER_COLORS } from '../render/points';

const SIZE = 190;

/** Minimap: arazi (dere, sur), sancak noktaları, ikmal hatları, birlikler ve kamera konumu. */
export class Minimap {
  private ctx: CanvasRenderingContext2D;
  private background: HTMLCanvasElement;
  private scale: number;

  constructor(
    root: HTMLElement,
    private sim: Simulation,
    onJump: (x: number, z: number) => void,
  ) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    canvas.className = 'minimap panel';
    root.appendChild(canvas);
    this.ctx = canvas.getContext('2d')!;
    this.scale = SIZE / Math.max(sim.map.width, sim.map.depth);
    this.background = this.renderBackground();
    const jump = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      const [x, z] = this.toWorld(e.clientX - r.left, e.clientY - r.top);
      onJump(x, z);
    };
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      jump(e);
      const move = (ev: PointerEvent) => jump(ev);
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', () => window.removeEventListener('pointermove', move), { once: true });
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Kamera güneyden kuzeye baktığı için: kuzey yukarı, +x sola. */
  private toScreen(x: number, z: number): [number, number] {
    return [SIZE - x * this.scale, SIZE - z * this.scale];
  }

  private toWorld(sx: number, sy: number): [number, number] {
    return [(SIZE - sx) / this.scale, (SIZE - sy) / this.scale];
  }

  private renderBackground(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = c.height = SIZE;
    const ctx = c.getContext('2d')!;
    const map = this.sim.map;
    ctx.fillStyle = '#6f7d45';
    ctx.fillRect(0, 0, SIZE, SIZE);
    for (let z = 0; z < map.depth; z++) {
      for (let x = 0; x < map.width; x++) {
        const i = z * map.width + x;
        if (!map.blocked[i] && !map.cover[i]) continue;
        const [sx, sy] = this.toScreen(x + 1, z + 1);
        ctx.fillStyle = map.losBlocked[i] ? '#d2c6a8' : map.blocked[i] ? (map.heights[z * (map.width + 1) + x] < -0.5 ? '#3d6f86' : '#8f8a80') : map.cover[i] === 1 ? '#566b2e' : '#6f7d45';
        ctx.fillRect(sx, sy, this.scale + 0.5, this.scale + 0.5);
      }
    }
    return c;
  }

  update(cameraX: number, cameraZ: number) {
    const ctx = this.ctx;
    const terr = this.sim.territory;
    ctx.drawImage(this.background, 0, 0);

    // İkmal hatları: iki ucu da aynı tarafa ait ve bağlıysa renkli
    ctx.lineWidth = 2;
    for (const p of terr.points) {
      for (const l of p.links) {
        if (l < p.id) continue;
        const a = terr.state[p.id];
        const b = terr.state[l];
        const owned = a.owner >= 0 && a.owner === b.owner && a.connected && b.connected;
        ctx.strokeStyle = owned ? OWNER_COLORS[a.owner] : 'rgba(255,255,255,0.18)';
        const [x1, y1] = this.toScreen(p.x, p.z);
        const [x2, y2] = this.toScreen(terr.points[l].x, terr.points[l].z);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
    }
    for (const p of terr.points) {
      const st = terr.state[p.id];
      const [x, y] = this.toScreen(p.x, p.z);
      const r = p.baseOf !== undefined ? 7 : p.kind === 'zafer' ? 6 : 4.5;
      ctx.fillStyle = OWNER_COLORS[st.owner === -1 ? 2 : st.owner];
      ctx.strokeStyle = p.kind === 'zafer' ? '#e6c06a' : '#1b1a17';
      ctx.lineWidth = p.kind === 'zafer' ? 2 : 1;
      ctx.beginPath();
      if (p.baseOf !== undefined) ctx.rect(x - r, y - r, r * 2, r * 2);
      else ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    const w = this.sim.world;
    for (let e = 0; e < w.count; e++) {
      if (!w.alive[e]) continue;
      const [x, y] = this.toScreen(w.posX[e], w.posZ[e]);
      ctx.fillStyle = w.faction[e] === 0 ? '#ff5a4a' : '#c58cff';
      ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
    }

    const [cx, cy] = this.toScreen(cameraX, cameraZ);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1;
    ctx.strokeRect(cx - 14, cy - 10, 28, 20);
  }
}
