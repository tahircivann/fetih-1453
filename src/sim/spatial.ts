import type { World } from './ecs/world';

/**
 * Askerler için tek tik ömürlü uzamsal ızgara (bağlı liste kovaları). Yakın arama O(n²) yerine
 * O(n · komşu) olur. Konumlar değişince yeniden kurulmalı.
 */
export class SpatialGrid {
  private head: Int32Array;
  private next: Int32Array;
  readonly cellsX: number;
  readonly cellsZ: number;

  constructor(
    width: number,
    depth: number,
    capacity: number,
    readonly cell = 4,
  ) {
    this.cellsX = Math.ceil(width / cell);
    this.cellsZ = Math.ceil(depth / cell);
    this.head = new Int32Array(this.cellsX * this.cellsZ);
    this.next = new Int32Array(capacity);
  }

  build(world: World) {
    this.head.fill(-1);
    // Ters sırayla eklenir: her kova en küçük varlık numarasından başlar (sıra kararlı)
    for (let e = world.count - 1; e >= 0; e--) {
      if (!world.alive[e]) continue;
      const c = this.cellOf(world.posX[e], world.posZ[e]);
      if (c < 0) continue;
      this.next[e] = this.head[c];
      this.head[c] = e;
    }
  }

  private cellOf(x: number, z: number): number {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return -1;
    const cx = Math.min(this.cellsX - 1, Math.max(0, Math.floor(x / this.cell)));
    const cz = Math.min(this.cellsZ - 1, Math.max(0, Math.floor(z / this.cell)));
    return cz * this.cellsX + cx;
  }

  /**
   * (x, z) çevresinde `range` içindeki, `accept` ile kabul edilen en yakın asker; yoksa −1.
   * Eşit uzaklıkta küçük varlık numarası kazanır (işleme sırasından bağımsız, deterministik).
   */
  nearest(world: World, x: number, z: number, range: number, accept: (v: number) => boolean): number {
    const r = Math.ceil(range / this.cell);
    const cx = Math.min(this.cellsX - 1, Math.max(0, Math.floor(x / this.cell)));
    const cz = Math.min(this.cellsZ - 1, Math.max(0, Math.floor(z / this.cell)));
    let best = -1;
    let bestD = range;
    for (let gz = Math.max(0, cz - r); gz <= Math.min(this.cellsZ - 1, cz + r); gz++) {
      for (let gx = Math.max(0, cx - r); gx <= Math.min(this.cellsX - 1, cx + r); gx++) {
        for (let v = this.head[gz * this.cellsX + gx]; v !== -1; v = this.next[v]) {
          const d = Math.hypot(world.posX[v] - x, world.posZ[v] - z);
          if (d > bestD || (d === bestD && (best < 0 || v > best))) continue;
          if (!accept(v)) continue;
          bestD = d;
          best = v;
        }
      }
    }
    return best;
  }
}
