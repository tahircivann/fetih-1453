export const DETAIL_LIMIT = 24;
export interface ViewFocus { height: number; target: { x: number; z: number } }

/** Yakın kamerada merkezdeki askerleri seç. Önceki seçime küçük bir öncelik
 * vererek birbirini geçen askerlerde sürekli model değişimini önle. */
export class SoldierLod {
  private candidates: number[] = [];
  private score: Float32Array;
  readonly active = new Set<number>();

  constructor(capacity: number) {
    this.score = new Float32Array(capacity);
  }

  update(view: ViewFocus | undefined, world: {
    count: number; alive: ArrayLike<number>; posX: ArrayLike<number>; posZ: ArrayLike<number>;
  }) {
    const { active, candidates, score } = this;
    candidates.length = 0;
    if (view && view.height <= (active.size ? 29 : 27)) {
      for (let e = 0; e < world.count; e++) {
        if (!world.alive[e]) continue;
        const dx = world.posX[e] - view.target.x;
        const dz = world.posZ[e] - view.target.z;
        const d2 = dx * dx + dz * dz;
        score[e] = active.has(e) ? d2 * .8 : d2;
        if (score[e] < 100) candidates.push(e);
      }
      candidates.sort((a,b) => score[a] - score[b]);
    }
    active.clear();
    for (let i = 0; i < Math.min(DETAIL_LIMIT, candidates.length); i++) active.add(candidates[i]);
  }
}
