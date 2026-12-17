import type { Simulation } from '../sim/simulation';
import { OWNER_COLORS } from '../render/points';
import { regionField, TERRITORY_STYLE, type RegionField } from '../render/territoryOverlay';

const SIZE = 190;

/** Minimap: arazi (dere, sur), sancak noktaları, ikmal hatları, birlikler ve kamera konumu. */
export class Minimap {
  supplyCuts: ReadonlyMap<number, number> = new Map();
  supplyLinks: ReadonlyMap<number, number> = new Map();
  private ctx: CanvasRenderingContext2D;
  private background: HTMLCanvasElement;
  private scale: number;
  /** Bölge renkleri (1 m = 3 piksel, küçültülerek çizilir: kenarlar yumuşak); yalnız sahipler değişince yeniden boyanır. */
  private regions: RegionField;
  private tint: HTMLCanvasElement;
  private fog = document.createElement('canvas');
  private fogRevision = -1;
  private fogViewer = -1;

  private drawFog(ctx: CanvasRenderingContext2D) {
    const { tactics, map } = this.sim;
    const viewer = tactics.viewer;
    if (viewer < 0 || !tactics.enabled || !tactics.revision) return;
    if (this.fogRevision !== tactics.revision || this.fogViewer !== viewer) {
      this.fogViewer = viewer;
      this.fogRevision = tactics.revision;
      if (this.fog.width !== tactics.width || this.fog.height !== tactics.depth) {
        this.fog.width = tactics.width;
        this.fog.height = tactics.depth;
      }
      const g = this.fog.getContext('2d')!;
      const image = g.createImageData(tactics.width, tactics.depth);
      const sight = tactics.sight[viewer];
      for (let i = 0; i < sight.length; i++) image.data[4 * i + 3] = (255 - sight[i]) * .6;
      g.putImageData(image, 0, 0);
    }
    ctx.save();
    ctx.translate(SIZE, SIZE);
    ctx.scale(-this.scale, -this.scale);
    ctx.drawImage(this.fog, 0, 0, map.width, map.depth);
    ctx.restore();
  }

  private tintKey = '';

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
    this.regions = regionField(sim.map, 3);
    this.tint = document.createElement('canvas');
    this.tint.width = this.regions.w;
    this.tint.height = this.regions.h;
    const jump = (e: PointerEvent) => {
      // Tuval CSS ile ölçeklenir (alt şeride göre büyür): tıklamayı tuval pikseline çevir
      const r = canvas.getBoundingClientRect();
      const [x, z] = this.toWorld(((e.clientX - r.left) * SIZE) / r.width, ((e.clientY - r.top) * SIZE) / r.height);
      onJump(x, z);
    };
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      jump(e);
    });
    canvas.addEventListener('pointermove', e => {
      if (canvas.hasPointerCapture(e.pointerId)) jump(e);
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
    ctx.fillStyle = map.front === 'city' ? '#9a805e' : map.front === 'field' ? '#91854e' : '#6f7d45';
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

  /** Bölgeleri sahibinin rengine boyar; farklı sahipli bölgelerin sınırı belirgin. */
  private paintRegions() {
    const state = this.sim.territory.state;
    const key = state.map((s) => s.owner).join(',');
    if (key === this.tintKey) return;
    this.tintKey = key;
    const { w, h, region, neighbor, border } = this.regions;
    const rgb = OWNER_COLORS.map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
    const img = new ImageData(w, h);
    for (let k = 0; k < region.length; k++) {
      const own = state[region[k]].owner;
      const other = state[neighbor[k]].owner;
      const edge = own !== other ? Math.max(0, Math.min(1, TERRITORY_STYLE.minimapLineWidth - border[k])) : 0;
      // Nötrün yanındaki kenar da sahipli komşunun renginde (nötr renk açık; beyaz çizgi gibi görünüyordu)
      const c = rgb[own === -1 ? (other === -1 ? 2 : other) : own];
      const o = k * 4;
      img.data[o] = c[0];
      img.data[o + 1] = c[1];
      img.data[o + 2] = c[2];
      img.data[o + 3] = Math.max(own === -1 ? 0 : TERRITORY_STYLE.minimapFillAlpha, edge * TERRITORY_STYLE.minimapLineAlpha);
    }
    this.tint.getContext('2d')!.putImageData(img, 0, 0);
  }

  update(cameraX: number, cameraZ: number) {
    const ctx = this.ctx;
    const terr = this.sim.territory;
    ctx.drawImage(this.background, 0, 0);
    this.paintRegions();
    // Dünya → ekran: iki eksen de ters (kuzey yukarı, +x sola)
    ctx.save();
    ctx.translate(SIZE, SIZE);
    ctx.scale(-this.scale / this.regions.res, -this.scale / this.regions.res);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.tint, 0, 0);
    ctx.restore();

    this.drawFog(ctx);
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
      ctx.strokeStyle = {zafer:'#94e7ff',asker:'#8defb9',akce:'#ffda69',barut:'#ff985f',us:'#231b16'}[p.kind];
      ctx.lineWidth = p.kind === 'zafer' ? 2.5 : 1.8;
      ctx.beginPath();
      if (p.baseOf !== undefined) ctx.rect(x - r, y - r, r * 2, r * 2);
      else if (p.kind === 'zafer' || p.kind === 'barut') {
        ctx.moveTo(x, y-r);
        ctx.lineTo(x+r, y+(p.kind==='barut'?r:0));
        if (p.kind === 'zafer') ctx.lineTo(x, y+r);
        ctx.lineTo(x-r, y+(p.kind==='barut'?r:0));
        ctx.closePath();
      } else if (p.kind === 'asker') ctx.rect(x-r,y-r,r*2,r*2);
      else ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    const w = this.sim.world;
    for (let e = 0; e < w.count; e++) {
      if (!w.alive[e] || !this.sim.tactics.visible(this.sim.squads[w.squad[e]])) continue;
      const [x, y] = this.toScreen(w.posX[e], w.posZ[e]);
      ctx.fillStyle = w.faction[e] === 0 ? '#ff5a4a' : '#c58cff';
      ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
    }

    for (const id of this.supplyCuts.keys()) {
      const point = terr.points[id];
      const [x, y] = this.toScreen(point.x, point.z);
      ctx.strokeStyle = '#ff744c';
      ctx.lineWidth = 2;
      ctx.strokeRect(x - 7, y - 7, 14, 14);
    }
    for (const id of this.supplyLinks.keys()) {
      const point = terr.points[id];
      const [x, y] = this.toScreen(point.x, point.z);
      ctx.beginPath();
      ctx.arc(x, y, 9, 0, Math.PI * 2);
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#21170c';
      ctx.stroke();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#ffe091';
      ctx.stroke();
    }
    const [cx, cy] = this.toScreen(cameraX, cameraZ);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1;
    ctx.strokeRect(cx - 14, cy - 10, 28, 20);
  }
}
