import type { UnitTypeId } from './content/units';
import type { Simulation } from './simulation';

/** Standart maç başlangıcı: her taraf ordugâhının önünde üç takım. Oyun ve denge ölçümü aynı kurulumu kullanır. */
export function setupStandardMatch(sim: Simulation) {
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
  for (const [type, name, x, z, faceZ] of forces) {
    const s = sim.addSquad(type, name, x, z, 0, faceZ);
    const b = sim.base(s.faction);
    s.homeX = b.x;
    s.homeZ = b.z;
  }
}
