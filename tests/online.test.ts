import { describe, expect, it } from 'vitest';
import { SimpleAi } from '../src/ai/simpleAi';
import { HASH_EVERY, NetCommandQueue, TICKS_PER_TURN, type TurnMsg } from '../src/net/online';
import { Room, TURN_MS, type RoomConn } from '../src/net/room';
import { createLykosValley } from '../src/sim/map';
import { setupStandardMatch } from '../src/sim/scenario';
import { Simulation } from '../src/sim/simulation';

type Msg = Record<string, any>;

/** Sahte bağlantı: odanın yolladıklarını biriktirir; kapatılabilir. */
class FakeConn implements RoomConn {
  open = true;
  inbox: Msg[] = [];
  onMsg: (m: Msg) => void = () => {};
  send(m: object) {
    // Gerçek bağlantı gibi: kopya (paylaşılan nesne yok)
    const copy = JSON.parse(JSON.stringify(m));
    this.inbox.push(copy);
    this.onMsg(copy);
  }
  last(t: string): Msg {
    return [...this.inbox].reverse().find((m) => m.t === t) as Msg;
  }
  all(t: string) {
    return this.inbox.filter((m) => m.t === t);
  }
}

/** Oda kur, katıl, başlat, iki taraf da yeniden bağlansın (sayfa yenileme gibi). */
function setupRoom(hostFaction = 0, now = 0) {
  const room = new Room('ABCD', hostFaction);
  const h = new FakeConn();
  const g = new FakeConn();
  room.attachHost(h);
  room.handle(g, { t: 'join', room: 'abcd' }, now);
  room.handle(h, { t: 'start' }, now);
  const jh = h.last('joined');
  const jg = g.last('joined');
  // Sayfa yenilenir: eski uçlar kopar, yenileri rejoin yollar
  room.detach(h, now);
  room.detach(g, now);
  const h2 = new FakeConn();
  const g2 = new FakeConn();
  room.handle(h2, { t: 'rejoin', token: jh.token }, now);
  room.handle(g2, { t: 'rejoin', token: jg.token }, now);
  return { room, h: h2, g: g2, jh, jg, lobby: { h, g } };
}

describe('çevrim içi oda', () => {
  it('oda kodu yanlışsa, oda doluysa ve maç başladıysa katılım reddedilir; konuk öbür tarafı alır', () => {
    const room = new Room('ABCD', 1);
    const h = new FakeConn();
    room.attachHost(h);
    expect(h.last('joined')).toMatchObject({ faction: 1, host: true, room: 'ABCD' });
    const x = new FakeConn();
    room.handle(x, { t: 'join', room: 'ZZZZ' });
    expect(x.last('error').reason).toMatch(/oda yok/);
    const g = new FakeConn();
    room.handle(g, { t: 'join', room: 'abcd' });
    expect(g.last('joined')).toMatchObject({ faction: 0, host: false });
    const c = new FakeConn();
    room.handle(c, { t: 'join', room: 'ABCD' });
    expect(c.last('error').reason).toMatch(/dolu/);
    // Konuk başlatamaz, kurucu başlatır
    room.handle(g, { t: 'start' });
    expect(room.started).toBe(false);
    room.handle(h, { t: 'start' });
    expect(room.started).toBe(true);
    expect(g.last('start')).toBeTruthy();
  });

  it('lobide ayrılan konuğun yeri boşalır', () => {
    const room = new Room('ABCD', 0);
    const h = new FakeConn();
    room.attachHost(h);
    const g = new FakeConn();
    room.handle(g, { t: 'join', room: 'ABCD' });
    room.detach(g);
    expect(room.players.length).toBe(1);
    expect(h.last('room').players.length).toBe(1);
  });

  it('turlar duvar saatine göre üretilir; iki oyuncu da bağlı değilse saat durur', () => {
    const { room, h, g } = setupRoom(0, 0);
    expect(room.isRunning).toBe(true);
    room.advance(TURN_MS * 10);
    expect(h.all('turn').length).toBe(10);
    expect(g.all('turn').map((t) => t.n)).toEqual([...Array(10).keys()]);
    // Konuk koptu: saat durur, tur üretilmez
    room.detach(g, TURN_MS * 10);
    expect(h.last('clock').running).toBe(false);
    room.advance(TURN_MS * 30);
    expect(h.all('turn').length).toBe(10);
    // Geri döner: tüm geçmişi alır, saat kaldığı yerden sürer (aradaki süre oynatılmaz)
    const g2 = new FakeConn();
    room.handle(g2, { t: 'rejoin', token: room.players[1].token }, TURN_MS * 40);
    expect(g2.last('welcome').history.length).toBe(10);
    room.advance(TURN_MS * 42);
    expect(g2.all('turn').map((t) => t.n)).toEqual([10, 11]);
  });

  it('uyuyan sekme uyanınca turlar sınırlı sayıda üretilir, maç sıçramaz', () => {
    const { room, h } = setupRoom(0, 0);
    room.advance(TURN_MS * 1000);
    expect(h.all('turn').length).toBe(50);
    room.advance(TURN_MS * 1001);
    expect(h.all('turn').length).toBe(51);
  });

  it('iki tarayıcı aynı turlarla maçı birebir aynı oynar; rakibin takımına emir geçmez', () => {
    const { room, h, g } = setupRoom(0, 0);
    const sides = [
      { conn: h, faction: 0 },
      { conn: g, faction: 1 },
    ].map(({ conn, faction }) => {
      let sim!: Simulation;
      const q = new NetCommandQueue((id) => sim.squads[id]?.faction ?? -1);
      sim = new Simulation(createLykosValley(), q, { publish: () => {} });
      setupStandardMatch(sim);
      conn.onMsg = (m) => m.t === 'turn' && q.receive(m as TurnMsg);
      const ai = new SimpleAi(sim, faction, (c) => room.handle(conn, { t: 'cmd', c }));
      return { conn, sim, q, ai, hashes: [] as [number, number][] };
    });
    // Hileli emir: Osmanlı oyuncusu Bizans takımını yürütmeye ve Bizans adına üretim yapmaya çalışır
    const biz = sides[0].sim.squads.find((s) => s.faction === 1)!;
    room.handle(h, { t: 'cmd', c: { kind: 'move', squadIds: [biz.id], x: 10, z: 10, faceX: 0, faceZ: 1 } });
    room.handle(h, { t: 'cmd', c: { kind: 'produce', faction: 1, unitType: 'azap' } });

    const TARGET = 20 * HASH_EVERY; // 100 sn oyun
    let now = 0;
    while (sides.some((s) => s.sim.tick < TARGET)) {
      now += TURN_MS;
      room.advance(now);
      for (const s of sides) {
        while (s.sim.tick < TARGET && s.q.canStep(s.sim.tick + 1)) {
          s.ai.update();
          s.sim.step();
          if (s.sim.tick % HASH_EVERY === 0) s.hashes.push([s.sim.tick, s.sim.stateHash()]);
        }
      }
    }
    expect(sides[0].hashes.length).toBe(20);
    expect(sides[1].hashes).toEqual(sides[0].hashes);
    const after = sides[1].sim.squads[biz.id];
    expect(Math.hypot(after.goalX - 10, after.goalZ - 10)).toBeGreaterThan(5);
    // Hileli üretim Osmanlı'ya (gönderenin tarafına) yazıldı, Bizans'a değil
    const senders = new Set(h.all('turn').flatMap((t) => t.cmds.map((c: Msg) => c.p)));
    expect(senders).toEqual(new Set([0, 1]));
    expect(TICKS_PER_TURN).toBe(2);
  });

  it('durum özetleri farklıysa iki tarafa senkron kaybı bildirilir', () => {
    const { room, h, g } = setupRoom(0);
    room.handle(h, { t: 'hash', tick: 100, h: 1 });
    room.handle(g, { t: 'hash', tick: 100, h: 1 });
    expect(h.inbox.some((m) => m.t === 'desync')).toBe(false);
    room.handle(h, { t: 'hash', tick: 200, h: 1 });
    room.handle(g, { t: 'hash', tick: 200, h: 2 });
    expect(h.last('desync').tick).toBe(200);
    expect(g.last('desync').tick).toBe(200);
  });

  it('kurucu sayfayı yenileyince oda kayıttan aynen geri kurulur', () => {
    const { room } = setupRoom(1, 0);
    room.handle(room.players[0].conn!, { t: 'cmd', c: { kind: 'stop', squadIds: [0] } });
    room.advance(TURN_MS * 300);
    const restored = Room.restore(JSON.parse(JSON.stringify(room.snapshot())));
    expect(restored.turns).toEqual(room.turns);
    expect(restored.players.map((p) => [p.token, p.faction])).toEqual(room.players.map((p) => [p.token, p.faction]));
    expect(restored.started).toBe(true);
    // Kayıt küçük kalır: boş turlar saklanmaz
    expect(JSON.stringify(room.snapshot()).length).toBeLessThan(600);
  });
});

describe('çevrim içi sefer', () => {
  it.each([0, 1])('ilk galip %i, iki oyuncu onaylayınca geçilir, rövanş vadide sonuçlanır', first => {
    const { room, h, g, jh, jg } = setupRoom(1);
    const balance = { okcu: { hp: 111 } };
    room.handle(h, { t: 'balance', balance });
    room.advance(TURN_MS * 15);
    const vote = { t: 'continue', round: 0, winner: first };
    room.handle(g, vote);
    room.handle(g, vote);
    expect(h.last('waiting').faction).toBe(0);
    expect(h.last('next')).toBeUndefined();
    room.handle(h, vote);
    expect(h.last('next')).toEqual({ t: 'next', wins: [first], balance });
    expect(g.last('next')).toEqual(h.last('next'));
    expect(room.isRunning).toBe(false);
    expect(room.turns).toHaveLength(0);

    const restored = Room.restore(room.snapshot());
    restored.handle(h, { t: 'rejoin', token: jh.token, round: 1, balance });
    restored.handle(g, { t: 'rejoin', token: jg.token, round: 0 });
    expect(g.last('next').wins).toEqual([first]);
    expect(restored.isRunning).toBe(false);
    restored.handle(g, { t: 'rejoin', token: jg.token, round: 1, balance });
    expect(restored.isRunning).toBe(true);
    expect(g.last('welcome').history).toHaveLength(0);
    for (const player of [g, h]) restored.handle(player, vote);
    expect(restored.snapshot().wins).toEqual([first]);
    for (const player of [g, h]) restored.handle(player, { ...vote, round: 1 });
    expect(restored.snapshot().wins).toEqual([first]); // 2–0, yeni savaş yok
    for (const player of [g, h]) restored.handle(player, { ...vote, round: 1, winner: 1 - first });
    expect(h.last('next').wins).toEqual([first, 1 - first]);
  });

  it('uyuşmayan sonuçla veya ayrılan oyuncunun önceki oyuyla geçilmez', () => {
    const { room, h, g, jg } = setupRoom();
    room.handle(h, { t: 'continue', round: 0, winner: 0 });
    room.handle(g, { t: 'continue', round: 0, winner: 1 });
    expect(g.last('error').reason).toContain('uyuşmuyor');
    expect(room.snapshot().wins).toEqual([]);
    room.detach(g);
    room.handle(g, { t: 'rejoin', token: jg.token, round: 0 });
    room.handle(h, { t: 'continue', round: 0, winner: 1 });
    expect(room.snapshot().wins).toEqual([]);
    room.handle(g, { t: 'continue', round: 0, winner: 1 });
    expect(room.snapshot().wins).toEqual([1]);
  });
});

describe('ortak duraklatma', () => {
  it.each([0, 1])('oyuncu %i tek başına durdurur, iki onaydan sonra saat kaldığı yerden işler', (by) => {
    const { room, h, g } = setupRoom();
    room.advance(4 * TURN_MS);
    const tick = 4 * TICKS_PER_TURN;
    room.handle([h, g][by], { t: 'pause', round: 0 }, 4 * TURN_MS);
    const later = TURN_MS * 600;
    room.advance(later);
    for (const conn of [h, g]) {
      expect(conn.last('pause').state).toEqual({ tick, by, ready: [] });
      expect(conn.last('clock').running).toBe(false);
      expect(conn.all('turn')).toHaveLength(4);
    }
    const resume = { t: 'resume', tick, round: 0 };
    room.handle(h, resume, later);
    room.handle(h, resume, later);
    room.handle(g, { ...resume, tick: 0 }, later);
    room.handle(g, { ...resume, round: 1 }, later);
    expect(room.isRunning).toBe(false);
    expect(g.last('pause').state.ready).toEqual([0]);
    room.handle(g, resume, later);
    expect(h.last('pause').state).toBeNull();
    expect(room.isRunning).toBe(true);
    room.advance(later + TURN_MS);
    expect(g.all('turn')).toHaveLength(5);
  });

  it('bağlantı kopması ve oda geri yüklemesi oyunu başlatmaz', () => {
    const { room, h, g, jh, jg } = setupRoom();
    room.handle(g, { t: 'pause', round: 0 }, 0);
    room.handle(g, { t: 'resume', round: 0, tick: 0 }, 1);
    room.detach(g, 2);
    expect(h.last('pause').state.ready).toEqual([]);
    const restored = Room.restore(room.snapshot());
    for (const [conn, token] of [[h, jh.token], [g, jg.token]] as const) {
      restored.handle(conn, { t: 'rejoin', token }, 3);
      expect(conn.last('pause').state).toEqual({ tick: 0, by: 1, ready: [] });
    }
    restored.advance(1000);
    expect(restored.isRunning).toBe(false);
    expect(g.all('turn')).toHaveLength(0);
  });
});

it('nüfus sınırını yalnız kurucu maçtan önce seçer, yeniden bağlantıda korunur', () => {
  const room = new Room('ABCD', 0);
  const h = new FakeConn(), g = new FakeConn();
  room.attachHost(h);
  room.handle(g, { t: 'join', room: 'ABCD' });
  expect(g.last('room').popCap).toBe(60);
  room.handle(h, { t: 'popCap', popCap: 90 });
  room.handle(g, { t: 'popCap', popCap: 30 });
  room.handle(h, { t: 'popCap', popCap: 999 });
  expect(g.last('room').popCap).toBe(90);
  room.handle(h, { t: 'start' });
  for (const c of [h,g]) expect(c.last('start').popCap).toBe(90);
  room.handle(h, { t: 'popCap', popCap: 40 });
  const restored = Room.restore(room.snapshot());
  const token = g.last('joined').token;
  restored.handle(g, { t: 'rejoin', token, popCap: 60 });
  expect(g.last('error').fatal).toBe(true);
  restored.handle(g, { t: 'rejoin', token, popCap: 90 });
  expect(g.last('room').popCap).toBe(90);
});

describe('çevrim içi harita seçimi', () => {
  it.each(['pelekanon', 'halic'] as const)('%s · yalnız kurucu seçer, başlangıç iletisi haritayı taşır, anlık görüntü korur ve farklı haritayla yeniden katılım reddedilir', (map) => {
    const room = new Room('ABCD', 0);
    const h = new FakeConn();
    const g = new FakeConn();
    room.attachHost(h);
    room.handle(g, { t: 'join', room: 'abcd' });
    expect(h.last('room').map).toBe('lykos');
    room.handle(g, { t: 'map', map: map });
    expect(h.last('room').map).toBe('lykos');
    room.handle(h, { t: 'map', map: 'yok' });
    expect(h.last('room').map).toBe('lykos');
    room.handle(h, { t: 'map', map: map });
    expect(g.last('room').map).toBe(map);
    room.handle(h, { t: 'start' });
    expect(g.last('start').map).toBe(map);
    room.handle(h, { t: 'map', map: 'lykos' }); // maç başladıktan sonra değişmez
    expect(Room.restore(room.snapshot()).snapshot().map).toBe(map);
    const token = h.last('joined').token;
    const bad = new FakeConn();
    room.handle(bad, { t: 'rejoin', token, round: 0 });
    expect(bad.last('error').fatal).toBe(true);
    const ok = new FakeConn();
    room.handle(ok, { t: 'rejoin', token, round: 0, map: map });
    expect(ok.last('welcome')).toBeTruthy();
  });
});

it('sis ve depo ayarlarını kurucu belirler, maç ve yeniden bağlantıda sabit kalır', () => {
  const room = new Room('ABCD', 0);
  const h = new FakeConn(), g = new FakeConn();
  room.attachHost(h);
  room.handle(g, { t: 'join', room: 'ABCD' });
  const defaults = { fog: true, storage: 1 };
  const rules = { fog: false, storage: 0 };
  expect(g.last('room').rules).toEqual(defaults);
  room.handle(h, { t: 'rules', rules });
  room.handle(g, { t: 'rules', rules: defaults });
  room.handle(h, { t: 'rules', rules: { fog: true, storage: -1 } });
  room.handle(h, { t: 'rules', rules: { fog: 'off', storage: 1 } });
  expect(g.last('room').rules).toEqual(rules);
  room.handle(h, { t: 'start' });
  for (const c of [h,g]) expect(c.last('start').rules).toEqual(rules);
  room.handle(h, { t: 'rules', rules: defaults });
  const restored = Room.restore(room.snapshot());
  const token = g.last('joined').token;
  restored.handle(g, { t: 'rejoin', token, rules: defaults });
  expect(g.last('error').fatal).toBe(true);
  restored.handle(g, { t: 'rejoin', token, rules });
  expect(g.last('room').rules).toEqual(rules);
});
