import type { TerritorySystem } from './systems/territory';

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

/** Bu sancak nötrleşirse üs bağlantısını kaybedecek diğer sancak sayısı. */
export function supplyCuts(territory: TerritorySystem, player: number): Map<number, number> {
  const { points, state } = territory;
  const cuts = new Map<number, number>();
  const enemy = 1 - player;
  const base = points.find(p => p.baseOf === enemy);
  if (!base) return cuts;
  const connected = points.filter(p => state[p.id].owner === enemy && state[p.id].connected);
  for (const point of connected) {
    if (point === base) continue;
    const seen = new Set([base.id]);
    for (const id of seen) {
      for (const next of points[id].links) {
        if (next !== point.id && state[next].owner === enemy) seen.add(next);
      }
    }
    const lost = connected.length - seen.size - 1;
    if (lost > 0) cuts.set(point.id, lost);
  }
  return cuts;
}
