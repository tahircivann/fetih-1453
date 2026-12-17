import { it, expect } from 'vitest';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';
import { createLykosValley } from '../src/sim/map';
import { NetCommandQueue } from '../src/net/online';

it('komutan seçimi kilitlenir, yetenek önkoşulu ve bekleme süresi korunur', () => {
  const q = new LocalCommandQueue();
  const sim = new Simulation(createLykosValley(), q, { publish() {} });
  const c = sim.commanders[0];
  const send = (slot: number, leader = 2) => {
    q.push({ kind: 'commander', faction: 0, leader, slot }, sim.tick + 1);
    sim.step();
  };
  send(-1);
  send(-1, 1);
  expect(c.leader).toBe(2);
  c.gain(600);
  send(1);
  expect(c.points).toBe(3);
  send(0);
  send(1);
  expect(c.points).toBe(0);
  const r = sim.economy.factions[0].resources;
  const before = r.barut;
  send(1);
  send(1);
  expect(r.barut).toBe(before + 24);
  c.gain(10000);
  expect(c.level).toBe(12);
});

it('çevrim içi emir yalnız gönderen tarafın komutanına gider', () => {
  const net = new NetCommandQueue(() => 0);
  const sim = new Simulation(createLykosValley(), net, { publish() {} });
  net.receive({ t: 'turn', n: 0, cmds: [{ p: 1, c: { kind: 'commander', faction: 0, leader: 2, slot: -1 } }] });
  sim.step();
  expect(sim.commanders.map((c) => c.leader)).toEqual([-1, 2]);
});

import { leaders, cost, category, abilities } from '../src/sim/commanders';
it('36 özgün yetenek, 6 imza ve üç dal', () => {
  const keys = leaders.flat().flatMap((l) => l.skills);
  expect(new Set(keys).size).toBe(42);
  for (const l of leaders.flat())
    expect(l.skills.map(cost)).toEqual([1, 2, l.skills[2] === 'barrage' ? 3 : 2, 3, 4, 5, 2]);
});
for (const [faction, side] of leaders.entries())
  for (const [leader, l] of side.entries())
    it(l.name + ' yetenekleri ve çağrıları', () => {
      const sim = new Simulation(createLykosValley(), new LocalCommandQueue(), { publish() {} });
      const c = sim.commanders[faction];
      const order = (slot: number) => c.order(sim, { kind: 'commander', faction, leader, slot });
      order(-1);
      c.points = 30;
      const p = sim.map.points.find((p) => p.kind !== 'us')!;
      sim.territory.state[p.id].owner = faction;
      sim.hq.hp[faction] -= 100;
      Object.assign(sim.economy.factions[faction].resources, { asker: 0, akce: 0, barut: 0 });
      const soldier = sim.addSquad(faction ? 'milis' : 'azap', 'Test', p.x, p.z);
      soldier.morale = 20;
      l.skills.forEach((key, i) => {
        order(i);
        expect(c.unlocked.has(key)).toBe(true);
        const count = sim.squads.length;
        order(i);
        if (category(key) === 'Birlik' || key === 'reinforce') expect(sim.squads.length).toBe(count + 1);
        if (category(key) === 'Yapı') expect(c.post).toBe(p.id);
        if (abilities[key][2]) expect(c.ready.has(key), key).toBe(true);
        order(i);
        expect(sim.squads.length).toBeLessThanOrEqual(count + 1);
      });
      sim.territory.state[p.id].owner = -1;
      c.update(sim, faction, []);
      expect(c.post).toBe(-1);
    });
