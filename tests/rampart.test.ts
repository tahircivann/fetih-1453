import { describe, expect, it } from 'vitest';
import type { DomainEvent } from '../src/sim/events';
import { Cover, createLykosValley } from '../src/sim/map';
import { buildFlowField, isReachable } from '../src/sim/nav/flowfield';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';
import type { Squad } from '../src/sim/squad';

const map = createLykosValley();

function newSim(seed = 5) {
  const queue = new LocalCommandQueue();
  const events: DomainEvent[] = [];
  const sim = new Simulation(map, queue, { publish: (e) => events.push(e) }, 512, seed);
  return { sim, queue, events };
}
const segmentAt = (sim: Simulation, x: number) =>
  sim.siege.walls.find((w) => !w.feature.tower && !w.feature.gate && w.feature.minX <= x && w.feature.maxX > x)!;
const alive = (sim: Simulation, s: Squad) => s.members.filter((e) => sim.world.alive[e]);
const onWall = (sim: Simulation, s: Squad) => alive(sim, s).filter((e) => sim.world.onWall[e] >= 0);
function runUntil(sim: Simulation, done: () => boolean, maxTicks: number) {
  let t = 0;
  while (!done() && t++ < maxTicks) sim.step();
  return t;
}

describe('şehir kapısı', () => {
  it('başta açık; Bizans kapatınca güneyden şehre yol kalmaz, açınca geri gelir', () => {
    const { sim, queue, events } = newSim();
    const gate = sim.rampart.gate()!;
    expect(gate.feature.open).toBe(true);
    const reach = () => isReachable(buildFlowField(sim.map, 62, 112), sim.map, 62, 60);
    expect(reach()).toBe(true);
    queue.push({ kind: 'gate', faction: 1, open: false }, 1);
    sim.step();
    expect(sim.rampart.isGateOpen()).toBe(false);
    expect(reach()).toBe(false);
    expect(events.some((e) => e.kind === 'KapiDurumu' && !e.open)).toBe(true);
    queue.push({ kind: 'gate', faction: 1, open: true }, 2);
    sim.step();
    expect(reach()).toBe(true);
  });

  it('Osmanlı kapıyı kapatamaz; kapı ağzında asker varken kapanmaz', () => {
    const { sim, queue, events } = newSim();
    queue.push({ kind: 'gate', faction: 0, open: false }, 1);
    sim.step();
    expect(sim.rampart.isGateOpen()).toBe(true);
    sim.addSquad('milis', 'Milis', 62, 101);
    queue.push({ kind: 'gate', faction: 1, open: false }, 2);
    sim.step();
    expect(sim.rampart.isGateOpen()).toBe(true);
    expect(events.some((e) => e.kind === 'SurEmriReddedildi' && e.reason === 'kapı ağzı dolu')).toBe(true);
  });

  it('yakın dövüş piyadesi kapalı kapıyı zorlayıp kırar', () => {
    const { sim, queue, events } = newSim();
    queue.push({ kind: 'gate', faction: 1, open: false }, 1);
    sim.step();
    const gate = sim.rampart.gate()!;
    const yen = sim.addSquad('yeniceri', 'Yeniçeri', 62, 80);
    queue.push({ kind: 'attackWall', squadIds: [yen.id], wallId: gate.id }, 3);
    // Kule muhafızları rahatsız etmesin: bu test yalnızca kapıyı ölçer
    for (const g of sim.defense.garrisons) g.range = 0;
    const t = runUntil(sim, () => !!gate.feature.destroyed, 20 * 150);
    expect(gate.feature.destroyed).toBe(true);
    expect(t / 20).toBeGreaterThan(30);
    expect(events.some((e) => e.kind === 'KapiZorlaniyor')).toBe(true);
    expect(sim.rampart.isGateOpen()).toBe(true);
  });
});

describe('sur üstü mevzi', () => {
  it('içerideki okçular basamaktan sura çıkar ve dışarıdaki düşmana normal menzilin ötesinden atar', () => {
    const { sim, queue, events } = newSim();
    const wall = segmentAt(sim, 90);
    const arch = sim.addSquad('toksotes', 'Okçu', 90, 108, 0, -1);
    // Normal menzil 37 m: ön sırası surdan ~37,5 m uzaktaki hedef ancak sur üstünün menzil bonusuyla vurulur
    const target = sim.addSquad('azap', 'Azap', 90, 63.5);
    for (const g of sim.defense.garrisons) g.range = 0;
    queue.push({ kind: 'stop', squadIds: [target.id] }, 1);
    queue.push({ kind: 'mountWall', squadIds: [arch.id], wallId: wall.id }, 1);
    runUntil(sim, () => arch.postPhase === 'held', 20 * 20);
    expect(arch.postPhase).toBe('held');
    expect(onWall(sim, arch).length).toBe(alive(sim, arch).length);
    expect(events.some((e) => e.kind === 'SuraCikti' && e.squadId === arch.id)).toBe(true);
    const hpBefore = alive(sim, target).reduce((a, e) => a + sim.world.hp[e], 0);
    for (let i = 0; i < 20 * 15; i++) sim.step();
    const hpAfter = alive(sim, target).reduce((a, e) => a + sim.world.hp[e], 0);
    expect(hpAfter).toBeLessThan(hpBefore);
    // Askerler sur üstünde kaldı
    for (const e of alive(sim, arch)) {
      const f = sim.siege.walls[sim.world.onWall[e]].feature;
      expect(sim.world.posZ[e]).toBeGreaterThanOrEqual(f.minZ);
      expect(sim.world.posZ[e]).toBeLessThanOrEqual(f.maxZ);
    }
  });

  it('sur üstündeki asker dışarıdan gelen ateşe karşı ağır örtüde, içeriden açıkta', () => {
    const { sim } = newSim();
    const wall = segmentAt(sim, 90);
    expect(sim.rampart.wallCover(wall.id, 90, 80, false)).toBe(Cover.Agir);
    expect(sim.rampart.wallCover(wall.id, 90, 110, false)).toBe(Cover.Yok);
    expect(sim.rampart.wallCover(wall.id, 80, 101, true)).toBe(Cover.Hafif);
  });

  it('yerdeki yakın dövüş askeri sur üstündekine ulaşamaz', () => {
    const { sim, queue } = newSim();
    const wall = segmentAt(sim, 90);
    const arch = sim.addSquad('toksotes', 'Okçu', 90, 108, 0, -1);
    for (const g of sim.defense.garrisons) g.range = 0;
    queue.push({ kind: 'mountWall', squadIds: [arch.id], wallId: wall.id }, 1);
    runUntil(sim, () => arch.postPhase === 'held', 20 * 20);
    const yen = sim.addSquad('yeniceri', 'Yeniçeri', 90, 95);
    queue.push({ kind: 'attack', squadIds: [yen.id], targetId: arch.id }, sim.tick + 1);
    let strikes = 0;
    for (let i = 0; i < 20 * 10; i++) {
      sim.step();
      for (const e of alive(sim, yen)) if (sim.world.lastStrike[e] === sim.tick) strikes++;
    }
    expect(strikes).toBe(0);
  });

  it('yıkılan parçanın üstündekiler düşer: hasar, moral kaybı, mevzi biter', () => {
    const { sim, queue, events } = newSim();
    const wall = segmentAt(sim, 90);
    const arch = sim.addSquad('toksotes', 'Okçu', 90, 108, 0, -1);
    queue.push({ kind: 'mountWall', squadIds: [arch.id], wallId: wall.id }, 1);
    runUntil(sim, () => arch.postPhase === 'held', 20 * 20);
    const morale = arch.morale;
    sim.siege.damageWall(wall, wall.hp, sim.tick, []);
    sim.step();
    expect(onWall(sim, arch).length).toBe(0);
    expect(arch.post).toBe(-1);
    expect(arch.morale).toBeLessThan(morale);
    expect(events.some((e) => e.kind === 'SurdanDustu' && e.squadId === arch.id)).toBe(true);
    for (const e of alive(sim, arch)) expect(sim.world.hp[e]).toBeLessThan(arch.type.hp);
  });
});

describe('merdiven', () => {
  it('yeniçeri dışarıdan merdiven dayar, sura tırmanır ve şehrin içine iner', () => {
    const { sim, queue, events } = newSim();
    const wall = segmentAt(sim, 100);
    for (const g of sim.defense.garrisons) g.range = 0;
    queue.push({ kind: 'gate', faction: 1, open: false }, 1);
    const yen = sim.addSquad('yeniceri', 'Yeniçeri', 100, 85);
    queue.push({ kind: 'mountWall', squadIds: [yen.id], wallId: wall.id }, 2);
    runUntil(sim, () => yen.postPhase === 'held', 20 * 40);
    expect(events.some((e) => e.kind === 'MerdivenDayandi' && e.squadId === yen.id)).toBe(true);
    expect(sim.rampart.ladders.length).toBe(1);
    expect(yen.postPhase).toBe('held');
    expect(onWall(sim, yen).length).toBe(alive(sim, yen).length);
    // Şehrin içindeki noktaya yürü: askerler iç tarafa iner
    queue.push({ kind: 'move', squadIds: [yen.id], x: 96, z: 112, faceX: 0, faceZ: 1 }, sim.tick + 1);
    for (let i = 0; i < 20 * 10; i++) sim.step();
    expect(onWall(sim, yen).length).toBe(0);
    expect(sim.rampart.ladders.length).toBe(0);
    for (const e of alive(sim, yen)) expect(sim.world.posZ[e]).toBeGreaterThan(102);
  });

  it('menzilli birim merdiven dayayamaz, kuleye merdiven dayanmaz', () => {
    const { sim, queue, events } = newSim();
    const okcu = sim.addSquad('okcu', 'Okçu', 100, 85);
    const yen = sim.addSquad('yeniceri', 'Yeniçeri', 56, 85);
    const tower = sim.siege.walls.find((w) => w.feature.tower)!;
    queue.push({ kind: 'mountWall', squadIds: [okcu.id], wallId: segmentAt(sim, 100).id }, 1);
    queue.push({ kind: 'mountWall', squadIds: [yen.id], wallId: tower.id }, 1);
    sim.step();
    const reasons = events.filter((e) => e.kind === 'SurEmriReddedildi').map((e) => (e as { reason: string }).reason);
    expect(reasons).toContain('merdivenle yalnızca yakın dövüş piyadesi çıkar');
    expect(reasons).toContain('kuleye merdiven dayanmaz');
    expect(okcu.post).toBe(-1);
    expect(yen.post).toBe(-1);
  });

  it('sur üstünde mevzi tutan savunucuyla tırmanan saldırgan göğüs göğüse dövüşür', () => {
    const { sim, queue } = newSim();
    const wall = segmentAt(sim, 100);
    for (const g of sim.defense.garrisons) g.range = 0;
    const def = sim.addSquad('skutatos', 'Skutatoi', 100, 108, 0, -1);
    queue.push({ kind: 'mountWall', squadIds: [def.id], wallId: wall.id }, 1);
    runUntil(sim, () => def.postPhase === 'held', 20 * 20);
    const yen = sim.addSquad('yeniceri', 'Yeniçeri', 100, 85);
    queue.push({ kind: 'mountWall', squadIds: [yen.id], wallId: wall.id }, sim.tick + 1);
    let wallStrikes = 0;
    for (let i = 0; i < 20 * 40; i++) {
      sim.step();
      for (const e of [...alive(sim, yen), ...alive(sim, def)]) if (sim.world.lastStrike[e] === sim.tick && sim.world.onWall[e] >= 0) wallStrikes++;
    }
    expect(wallStrikes).toBeGreaterThan(5);
  });
});

describe('determinizm', () => {
  it('kapı, mevzi ve merdivenle aynı komutlar aynı durumu üretir', () => {
    const hashes = [0, 1].map(() => {
      const { sim, queue } = newSim(9);
      const wall = segmentAt(sim, 100);
      const def = sim.addSquad('toksotes', 'Okçu', 100, 108, 0, -1);
      const yen = sim.addSquad('yeniceri', 'Yeniçeri', 100, 80);
      queue.push({ kind: 'gate', faction: 1, open: false }, 1);
      queue.push({ kind: 'mountWall', squadIds: [def.id], wallId: wall.id }, 1);
      queue.push({ kind: 'mountWall', squadIds: [yen.id], wallId: segmentAt(sim, 110).id }, 20);
      for (let i = 0; i < 20 * 40; i++) sim.step();
      return sim.stateHash();
    });
    expect(hashes[0]).toBe(hashes[1]);
  });
});

describe('sur üstünde yürüyüş', () => {
  function mounted() {
    const env = newSim();
    const s = env.sim.addSquad('toksotes', 'Sur', 40, 110, 0, -1);
    const wall = segmentAt(env.sim, 40);
    env.queue.push({ kind: 'mountWall', squadIds: [s.id], wallId: wall.id }, env.sim.tick + 1);
    runUntil(env.sim, () => s.postPhase === 'held', 400);
    return { ...env, s, wall };
  }

  it('basamaktan çıkan askerler yerlerine ışınlanmaz, sur üstünden yürür', () => {
    const { sim, s } = mounted();
    expect(onWall(sim, s).length).toBe(alive(sim, s).length);
    const far = alive(sim, s).filter((e, i) => Math.hypot(sim.world.posX[e] - s.slotX[i], sim.world.posZ[e] - s.slotZ[i]) > 0.5);
    expect(far.length).toBeGreaterThan(0);
    runUntil(sim, () => false, 100);
    alive(sim, s).forEach((e) => {
      const i = sim.world.slot[e];
      expect(Math.hypot(sim.world.posX[e] - s.slotX[i], sim.world.posZ[e] - s.slotZ[i])).toBeLessThan(0.6);
    });
  });

  it('komşu parçaya emir: inmeden sur üstünden yürüyerek geçer', () => {
    const { sim, queue, s, wall } = mounted();
    runUntil(sim, () => false, 60);
    const next = sim.siege.walls.find((w) => !w.feature.gate && !w.feature.tower && w.feature.minX === wall.feature.maxX)!;
    expect(sim.rampart.connectedOnTop(wall.id, next.id)).toBe(true);
    queue.push({ kind: 'mountWall', squadIds: [s.id], wallId: next.id }, sim.tick + 1);
    let maxStep = 0;
    for (let t = 0; t < 200; t++) {
      const before = alive(sim, s).map((e) => [sim.world.posX[e], sim.world.posZ[e]]);
      sim.step();
      alive(sim, s).forEach((e, i) => {
        expect(sim.world.onWall[e]).toBeGreaterThanOrEqual(0);
        maxStep = Math.max(maxStep, Math.hypot(sim.world.posX[e] - before[i][0], sim.world.posZ[e] - before[i][1]));
      });
    }
    expect(s.post).toBe(next.id);
    expect(maxStep).toBeLessThan(0.3); // ışınlanma yok
    alive(sim, s).forEach((e) => expect(sim.world.onWall[e]).toBe(next.id));
  });

  it('yürüyüş yolu parça eklemlerinde kopmaz, kapının üstünden geçer, yıkık parçada biter', () => {
    const { sim } = newSim();
    const z = 101;
    for (let x = 1; x < 127; x += 0.25) expect(sim.rampart.walkwayAt(x, z), `x=${x}`).toBeGreaterThanOrEqual(0);
    const seg = segmentAt(sim, 40);
    seg.feature.destroyed = true;
    expect(sim.rampart.walkwayAt(42, z)).toBe(-1);
    expect(sim.rampart.connectedOnTop(segmentAt(sim, 30).id, segmentAt(sim, 50).id)).toBe(false);
  });
});

describe('iç içe geçme', () => {
  it('kalabalık yakın dövüşte askerler birbirinin içine girmez, gövdeleri engele gömülmez', () => {
    const { sim, queue } = newSim();
    const a = [sim.addSquad('azap', 'a1', 60, 30, 0, 1), sim.addSquad('yeniceri', 'a2', 64, 30, 0, 1)];
    const b = [sim.addSquad('milis', 'b1', 60, 36, 0, -1), sim.addSquad('skutatos', 'b2', 64, 36, 0, -1)];
    queue.push({ kind: 'attack', squadIds: a.map((s) => s.id), targetId: b[0].id }, 1);
    queue.push({ kind: 'attack', squadIds: b.map((s) => s.id), targetId: a[0].id }, 1);
    let worst = Infinity;
    for (let t = 0; t < 400; t++) {
      sim.step();
      if (t < 40) continue;
      const w = sim.world;
      for (let e = 0; e < w.count; e++) {
        if (!w.alive[e] || w.onWall[e] >= 0) continue;
        for (let o = e + 1; o < w.count; o++) {
          if (!w.alive[o] || w.onWall[o] >= 0) continue;
          worst = Math.min(worst, Math.hypot(w.posX[e] - w.posX[o], w.posZ[e] - w.posZ[o]));
        }
      }
    }
    expect(worst).toBeGreaterThan(0.45);
  });
});
