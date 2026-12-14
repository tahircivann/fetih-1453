import type { TerritorySystem } from '../sim/systems/territory';

/** Tek bir sancağı alarak yeniden bağlanabilecek bölgeler. Alternatif yolları ayrı ayrı gösterir. */
export function supplyLinks(territory: TerritorySystem, player: number): Map<number, number> {
  const { points, state } = territory;
  const links = new Map<number, number>();
  const visited = new Set<number>();
  for (const point of points) {
    if (visited.has(point.id) || state[point.id].owner !== player || state[point.id].connected) continue;
    const region = [point.id];
    const border = new Set<number>();
    visited.add(point.id);
    for (const id of region) {
      for (const next of points[id].links) {
        if (state[next].owner !== player) {
          border.add(next);
        } else if (!visited.has(next) && !state[next].connected) {
          visited.add(next);
          region.push(next);
        }
      }
    }
    for (const id of border) {
      if (points[id].links.some((n) => state[n].owner === player && state[n].connected)) {
        links.set(id, (links.get(id) ?? 0) + region.length);
      }
    }
  }
  return links;
}
