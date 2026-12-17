import { it, expect } from 'vitest';
import { storageLimits } from '../src/sim/systems/economy';
import { createLykosValley } from '../src/sim/map';
import { setupStandardMatch } from '../src/sim/scenario';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';

const make = () => new Simulation(createLykosValley(), new LocalCommandQueue(), { publish() {} });

it('sis kapandığında iki taraf da uzağı görür, sahipsiz top sistemi korunur', () => {
  const sim = make();
  setupStandardMatch(sim);
  sim.step();
  expect(sim.tactics.sees(0, sim.squads[4])).toBe(false);
  sim.tactics.fog = false;
  sim.tactics.viewer = 0;
  expect(sim.tactics.lit(1,1)).toBe(true);
  for (const side of [0,1]) expect(sim.squads.every(s=>sim.tactics.sees(side,s))).toBe(true);
  const gun = sim.addSquad('sahi','Şahi',64,24);
  sim.tactics.abandon(gun,64,24);
  expect(sim.tactics.wrecks.has(gun.id)).toBe(true);
});

it('depo ayarı maça özeldir ve pazar, komutan, gelir ile uyumludur', () => {
  const sim = make();
  const eco = sim.economy;
  eco.resourceCap = storageLimits(0.5);
  const r = eco.factions[0].resources;
  Object.assign(r, { asker: 599, akce: 299, barut: 100 });
  sim.commanders[0].unlocked.add('reserve');
  for(let i=0;i<200;i++) sim.step();
  expect(r).toEqual({asker:600,akce:300,barut:100});
  expect(eco.trade(0,'barut')).toEqual({reason:'depo dolu'});
  eco.resourceCap = storageLimits(0);
  eco.credit(0,'barut',500);
  expect(r.barut).toBe(600);
  expect(make().economy.resourceCap.barut).toBe(200);
});
