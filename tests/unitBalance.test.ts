import { describe, expect, it } from 'vitest';
import { NetCommandQueue, type TurnMsg } from '../src/net/online';
import { Room, TURN_MS } from '../src/net/room';
import { rosterFor, unitIds, validateBalance, type Balance } from '../src/sim/content/balance';
import { UNIT_TYPES } from '../src/sim/content/units';
import { createLykosValley } from '../src/sim/map';
import { setupStandardMatch } from '../src/sim/scenario';
import { LocalCommandQueue, Simulation } from '../src/sim/simulation';
import { fromYaml, toYaml } from '../src/ui/balanceYaml';

const map = createLykosValley();
const events = { publish() {} };

describe('Birim dengesi', () => {
  it('tüm birimleri YAML ile taşıyıp yalnız farkları saklar, ortak tanımları değiştirmez', () => {
    const patch = fromYaml('okcu: {hp: 100, melee: {skill: 0.8}}\nhafifTop: {siege: {splashDamage: 30}}');
    const yaml = toYaml(patch);
    for (const id of unitIds) expect(yaml).toContain('\n' + id + ':');
    expect(fromYaml(yaml)).toEqual(patch);
    expect(fromYaml(toYaml({}))).toEqual({});
    const roster = rosterFor(patch);
    expect(roster.okcu.melee.skill).toBe(0.8);
    expect(roster.toksotes.melee.skill).toBe(0.4);
    expect(UNIT_TYPES.okcu.melee.skill).toBe(0.4);
    expect(roster.hafifTop.siege?.splashDamage).toBe(30);
  });

  it('geçersiz veri, yanlış birim, tekrar ve uyumsuz alanları reddeder', () => {
    for (const yaml of [
      'azap: {range: 40}', 'azap: {faction: 1}', 'okcu: {hp: 0}', 'okcu: {size: 1.5}',
      'okcu: {accuracy: .nan}', 'okcu: {salvo: 1}', 'okcu: {cooldown: 0}',
      'okcu: {cost: {barut: 201}}', 'sahi: {siege: {minRange: 60}}', 'sahi: {size: 1}',
      'abc: {}', 'azap: {hp: 8, hp: 9}', 'azap: &a {hp: 99}\nokcu: *a',
      '__proto__: {hp: 90}', 'okcu: {constructor: 1}', 'okcu: {armor: metal}',
    ]) expect(() => fromYaml(yaml), yaml).toThrow();
  });

  it('kuyruktaki birimin kadrosu ve iade edilen fiyat sipariş anındaki gibi kalır', () => {
    const sim = new Simulation(map, new LocalCommandQueue(), events);
    setupStandardMatch(sim);
    const eco = sim.economy;
    const f = eco.factions[0];
    const buy = () => eco.produce(sim.world, sim.squads, 0, 'azap');
    sim.setBalance({ azap: { hp: 130, size: 5, buildTicks: 20, 'cost.asker': 90 } });
    expect(buy()).toBeNull();
    expect(buy()).toBeNull();
    sim.setBalance({});
    expect(eco.cancel(0, 'azap')).toBe(true);
    expect(f.resources.asker).toBe(110);
    expect(eco.population(sim.world, sim.squads, 0)).toBe(24);
    for (let i = 0; i < 20; i++) sim.step();
    expect(sim.squads.at(-1)?.type).toMatchObject({ hp: 130, size: 5 });
    expect(sim.squads[1].type.hp).toBe(100);
    expect(sim.unitTypes.azap.hp).toBe(100);
  });

  it('yalnız kurucu değiştirir, iki uç ve geri yüklenen oda aynı ayarlarla ilerler', () => {
    const room = new Room('ABCD', 1);
    const log: TurnMsg[] = [];
    const host = { open: true, send() {} };
    const guest = { open: true, send(msg: object) {
      if ('t' in msg && msg.t === 'turn') log.push(structuredClone(msg) as TurnMsg);
    } };
    room.attachHost(host);
    const initial: Balance = { okcu: { hp: 120 } };
    room.handle(host, { t: 'balance', balance: initial });
    room.handle(guest, { t: 'join', room: room.code });
    room.handle(guest, { t: 'balance', balance: {} });
    room.handle(host, { t: 'start' });
    expect(room.snapshot().balance).toEqual(initial);
    for (const player of room.players) {
      room.handle(player.conn!, { t: 'rejoin', token: player.token, balance: initial }, 0);
    }
    room.handle(guest, { t: 'balance', balance: { azap: { hp: 90 } } });
    room.handle(host, { t: 'balance', balance: { azap: { hp: -200 } } });
    room.advance(TURN_MS);
    expect(log[0].balance).toBeUndefined();
    room.handle(host, { t: 'balance', balance: { okcu: { hp: 99, buildTicks: 20 } } });
    room.handle(guest, { t: 'cmd', c: { kind: 'produce', faction: 0, unitType: 'okcu' } });
    room.advance(TURN_MS * 15);
    room.handle(host, { t: 'balance', balance: {} });
    room.advance(TURN_MS * 16);
    const restored = Room.restore(JSON.parse(JSON.stringify(room.snapshot())));
    expect(restored.turns).toEqual(log);
    function run(turns: TurnMsg[]) {
      const q = new NetCommandQueue(() => 0);
      const sim = new Simulation(map, q, events);
      sim.setBalance(validateBalance(restored.snapshot().balance));
      setupStandardMatch(sim);
      q.onBalance = b => sim.setBalance(b);
      turns.forEach(t => q.receive(t));
      while (q.canStep(sim.tick + 1)) sim.step();
      expect(sim.squads[0].type.hp).toBe(120);
      expect(sim.squads.at(-1)?.type.hp).toBe(99);
      expect(sim.unitTypes.okcu.hp).toBe(80);
      return sim.stateHash();
    }
    expect(run(restored.turns)).toBe(run(log));
  });
});
