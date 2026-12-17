import type { UnitTypeId } from './content/units';
import type { Simulation } from './simulation';

/** Standart maç başlangıcı: her taraf ordugâhının önünde üç takım. Oyun ve denge ölçümü aynı kurulumu kullanır. */
export function setupStandardMatch(sim: Simulation) {
  sim.tactics.enabled = true;
  const forces: [UnitTypeId, string, number, number, number][] = [
    ['okcu', '1. Okçu Ortası', 83, 22, 1],
    ['azap', '1. Azap Ortası', 64, 24, 1],
    ['tufekci', '1. Tüfekçi Yeniçeri', 50, 22, 1],
    ['toksotes', '1. Toksotes', 83, 106, -1],
    ['milis', '1. Şehir Milisi', 65, 104, -1],
    ['arbaletli', '1. Ceneviz Arbaletli', 50, 106, -1],
  ];
  if (sim.map.front) {
    for (const [i, force] of forces.entries()) {
      const dir = force[4];
      force[2] = 64 + (1 - i % 3) * 22 * dir;
      force[3] = 64 - dir * 40;
    }
  }
  if (sim.map.id === 'halic') {
    for (const [i, force] of forces.entries()) {
      force[2] = [152, 100, 48][i % 3];
      force[3] = force[4] === 1 ? 34 : sim.map.depth - 34;
    }
  }
  const map = sim.map;
  for (const [type, name, x0, z0, faceZ] of forces) {
    // Sursuz (ayna) haritada Bizans takımları Osmanlı'nınkilerin aynası: iki taraf eşit başlar
    const mirrored = !map.walledCity && faceZ < 0;
    const twin = mirrored ? forces[forces.findIndex((f) => f[0] === type) - 3] : null;
    // Ayna z = D/2 çizgisine göre: x aynı, z ters
    const x = twin ? twin[2] : x0;
    const z = twin ? map.depth - twin[3] : z0;
    const s = sim.addSquad(type, name, x, z, 0, faceZ);
    const b = sim.base(s.faction);
    s.homeX = b.x;
    s.homeZ = b.z;
  }
}
