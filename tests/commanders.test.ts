import { it, expect } from 'vitest';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';
import { createLykosValley } from '../src/sim/map';
import { NetCommandQueue } from '../src/net/online';

it('komutan seçimi kilitlenir, yetenek önkoşulu ve bekleme süresi korunur', () => {
  const q = new LocalCommandQueue();
  const sim = new Simulation(createLykosValley(), q, { publish() {} });
  const c = sim.commanders[0];
  const send = (slot: number, leader = 0) => {
    q.push({ kind: 'commander', faction: 0, leader, slot }, sim.tick + 1);
    sim.step();
  };
  send(-1);
  send(-1, 1);
  expect(c.leader).toBe(0);
  c.gain(600);
  send(1);
  expect(c.points).toBe(3);
  send(0);
  send(1);
  expect(c.points).toBe(0);
  const r = sim.economy.factions[0].resources;
  const before = r.barut;
  send(0);
  send(0);
  expect(r.barut).toBe(before + 24);
  c.gain(10000);
  expect(c.level).toBe(12);
});

it('çevrim içi emir yalnız gönderen tarafın komutanına gider', () => {
  const net = new NetCommandQueue(() => 0);
  const sim = new Simulation(createLykosValley(), net, { publish() {} });
  net.receive({ t:'turn', n: 0, cmds: [{p: 1, c: {kind: 'commander', faction:0, leader:2, slot:-1}}] });
  sim.step();
  expect(sim.commanders.map(c => c.leader)).toEqual([-1, 2]);
});
