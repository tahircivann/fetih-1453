import { sampleHeight, type GameMap, type WallObstacle } from '../sim/map';
import type { Simulation } from '../sim/simulation';

/** Sur parçasının taban yüksekliği (köşelerin en alçağı); WallRenderer da aynı tabanı kullanır. */
export function wallBase(map: GameMap, f: WallObstacle): number {
  return Math.min(
    sampleHeight(map, f.minX, f.minZ),
    sampleHeight(map, f.maxX, f.maxZ),
    sampleHeight(map, f.minX, f.maxZ),
    sampleHeight(map, f.maxX, f.minZ),
  );
}

/** Sur yürüyüş yolunun yüksekliği (hasarlı sur hafifçe çöker, render ile aynı oran). */
export function wallTopY(sim: Simulation, map: GameMap, wallId: number): number {
  const w = sim.siege.walls[wallId];
  const dmg = 1 - w.hp / w.maxHp;
  return wallBase(map, w.feature) + w.feature.height * (w.feature.gate ? 1 : 1 - dmg * 0.3);
}

/** Noktadaki yüzey: sur üstündeyse yürüyüş yolu, değilse arazi. */
export function surfaceY(sim: Simulation, map: GameMap, x: number, z: number): number {
  const w = sim.rampart.topAt(x, z);
  return w >= 0 ? wallTopY(sim, map, w) : sampleHeight(map, x, z);
}
