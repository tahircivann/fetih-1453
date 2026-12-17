import { DEFAULT_RULES, isRules, type MatchRules } from '../sim/content/rules';
import { DEFAULT_POP_CAP, isPopCap } from '../sim/content/population';
import { afterBattle, type Side } from '../sim/campaign';
import { validateBalance, type Balance } from '../sim/content/balance';
import type { Command } from '../sim/commands';
import { isMapId, type MapId } from '../sim/map';
import { TICKS_PER_TURN, type PauseState, type TurnMsg } from './online';

/**
 * Çevrim içi oda: emirleri toplar, sabit aralıklarla "tur" olarak iki oyuncuya aynı sırayla yollar (lockstep).
 * Taşıyıcıdan bağımsızdır: odayı kuran oyuncunun tarayıcısında çalışır, rakip eşler arası bağlantıyla bağlanır.
 * Simülasyonu çalıştırmaz; tur geçmişini saklar ki sayfayı yenileyen ya da kopan oyuncu maça dönebilsin.
 */
export const TURN_MS = TICKS_PER_TURN * 50;
/** Bir anda en fazla bu kadar tur üretilir (sekme uzun süre uyuduysa maç sıçramasın). */
const MAX_TURNS_PER_ADVANCE = 50;

/** Odaya bağlı bir uç: kurucunun kendi istemcisi ya da rakibin bağlantısı. */
export interface RoomConn {
  send(msg: object): void;
  readonly open: boolean;
  /** Oyuncu yeni bağlantıyla döndüğünde eskisi kapatılır (yarım kalmış bağlantı kalmasın). */
  close?(): void;
}

interface Player {
  token: string;
  faction: number;
  conn: RoomConn | null;
  ready: boolean;
}

export interface RoomSnapshot {
  wins?: Side[];
  pause?: PauseState | null;
  rules?: MatchRules;
  popCap?: number;
  map?: MapId;
  balance?: Balance;
  changes?: [number, Balance][];
  pendingBalance?: Balance;
  code: string;
  started: boolean;
  players: { token: string; faction: number }[];
  turnCount: number;
  /** Yalnız emir içeren turlar (çoğu tur boştur). */
  turns: [number, TurnMsg['cmds']][];
}

export function randomToken(): string {
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export class Room {
  readonly players: Player[] = [];
  started = false;
  turns: TurnMsg[] = [];
  private wins: Side[] = [];
  private pause: PauseState | null = null;
  private votes = new Map<number, Side>();
  private rules = DEFAULT_RULES;
  private popCap = DEFAULT_POP_CAP;
  private map: MapId = 'lykos';
  private balance: Balance = {};
  private pendingBalance?: Balance;
  private pending: TurnMsg['cmds'] = [];
  private hashes = new Map<number, number>();
  private running = false;
  private clockStart = 0;
  private turnsAtStart = 0;
  /** Lobi kapandı (kurucu ayrıldı) gibi durumlarda yükseltilir. */
  onChange: () => void = () => {};

  constructor(
    readonly code: string,
    hostFaction: number,
    hostToken = randomToken(),
  ) {
    this.players.push({ token: hostToken, faction: hostFaction === 1 ? 1 : 0, conn: null, ready: false });
  }

  get host(): Player {
    return this.players[0];
  }

  /** Kurucunun kendi istemcisini bağlar ve ona "joined" yollar. */
  attachHost(conn: RoomConn) {
    this.host.conn = conn;
    conn.send({ t: 'joined', room: this.code, token: this.host.token, faction: this.host.faction, host: true });
    this.broadcastInfo();
  }

  /** Bir uçtan gelen mesaj. */
  handle(conn: RoomConn, msg: { t?: string; [k: string]: unknown }, now = Date.now()) {
    const me = this.players.find((p) => p.conn === conn) ?? null;
    switch (msg.t) {
      case 'join': {
        if (String(msg.room ?? '').toUpperCase() !== this.code) return conn.send({ t: 'error', reason: 'Bu kodla bir oda yok.' });
        if (this.players.length >= 2 || this.started) return conn.send({ t: 'error', reason: 'Oda dolu ya da maç başlamış.' });
        const p: Player = { token: randomToken(), faction: 1 - this.host.faction, conn, ready: false };
        this.players.push(p);
        conn.send({ t: 'joined', room: this.code, token: p.token, faction: p.faction, host: false });
        this.broadcastInfo();
        this.onChange();
        return;
      }
      case 'pause':
      case 'resume': {
        if (!this.started || !me?.ready || msg.round !== this.wins.length) return;
        if (msg.t === 'pause') {
          if (!this.running || this.pause) return;
          // Gönderilmiş son turun son adımı. İki tarayıcı da tam burada durur.
          this.pause = { by: me.faction, tick: this.turns.length * TICKS_PER_TURN, ready: [] };
        } else {
          if (!this.pause || this.pause.tick !== msg.tick || this.pause.ready.includes(me.faction)) return;
          const ready = [...this.pause.ready, me.faction];
          this.pause = ready.length === 2 ? null : { ...this.pause, ready };
        }
        this.broadcast({ t: 'pause', state: this.pause });
        this.updateClock(now);
        this.onChange();
        return;
      }
      case 'rules': {
        if (me !== this.host || this.started || !isRules(msg.rules)) return;
        this.rules = { fog: msg.rules.fog, storage: msg.rules.storage };
        this.broadcastInfo();
        return;
      }
      case 'popCap': {
        if (me !== this.host || this.started || !isPopCap(msg.popCap)) return;
        this.popCap = msg.popCap;
        this.broadcastInfo();
        return;
      }
      case 'map': {
        if (me !== this.host || this.started || !isMapId(msg.map)) return;
        this.map = msg.map;
        this.broadcastInfo();
        return;
      }
      case 'balance': {
        if (this.pause || me !== this.host || (this.started && !me.ready)) return;
        let balance: Balance;
        try { balance = validateBalance(msg.balance); }
        catch { return conn.send({ t: 'error', reason: 'Birim ayarları geçersiz.' }); }
        if (this.started) this.pendingBalance = balance;
        else {
          this.balance = balance;
          this.broadcastInfo();
        }
        this.onChange();
        return;
      }
      case 'start': {
        if (me !== this.host || this.players.length < 2 || this.started) return;
        this.started = true;
        this.broadcast({ t: 'start', rules: this.rules, popCap: this.popCap, map: this.map, balance: this.balance });
        this.onChange();
        return;
      }
      case 'continue': {
        if (!this.started || this.map !== 'lykos' || !me?.ready || msg.round !== this.wins.length || (msg.winner !== 0 && msg.winner !== 1)) return;
        const result = afterBattle(this.wins,msg.winner);
        if (!result.next) return;
        this.votes.set(me.faction,msg.winner);
        if (this.votes.size < 2) {
          this.broadcast({ t:'waiting', faction:me.faction });
          return;
        }
        if (this.votes.get(0) !== this.votes.get(1)) {
          this.broadcast({ t:'error', reason:'Savaş sonuçları uyuşmuyor.' });
          return;
        }
        // İki oyuncu da aynı sonucu doğruladı. Oda kodu ve oturumlar korunur.
        for (const turn of this.turns) if (turn.balance) this.balance = turn.balance;
        this.pause = null;
        this.wins = result.results;
        this.votes.clear();
        this.hashes.clear();
        this.turns = [];
        this.pending = [];
        this.pendingBalance = undefined;
        for (const p of this.players) p.ready = false;
        this.running = false;
        this.onChange();
        this.broadcast({ t:'next', wins:this.wins, balance:this.balance });
        return;
      }
      case 'rejoin': {
        const p = this.players.find((x) => x.token === msg.token);
        if (!p) return conn.send({ t: 'error', reason: 'Maç bulunamadı.', fatal: true });
        // Sayfa geçişinde son ileti kaybolduysa eski sekmeyi doğru cepheye taşı.
        if ((msg.round ?? 0) !== this.wins.length)
          return conn.send({ t:'next', wins:this.wins, balance:this.balance });
        const rules = msg.rules ?? DEFAULT_RULES;
        if (!isRules(rules) || rules.fog !== this.rules.fog || rules.storage !== this.rules.storage ||
            (msg.popCap ?? DEFAULT_POP_CAP) !== this.popCap || (msg.map ?? 'lykos') !== this.map || JSON.stringify(msg.balance ?? {}) !== JSON.stringify(this.balance))
          return conn.send({ t: 'error', reason: 'Başlangıç ayarları odayla eşleşmiyor.', fatal: true });
        if (p.conn && p.conn !== conn) p.conn.close?.();
        p.conn = conn;
        p.ready = true;
        conn.send({ t: 'welcome', faction: p.faction, ticksPerTurn: TICKS_PER_TURN, history: this.turns });
        conn.send({ t: 'pause', state: this.pause });
        this.broadcastInfo();
        this.updateClock(now);
        return;
      }
      case 'cmd': {
        if (this.pause || !this.started || !me?.ready || !msg.c || typeof msg.c !== 'object') return;
        this.pending.push({ p: me.faction, c: msg.c as Command });
        return;
      }
      case 'hash': {
        if (!me?.ready) return;
        const tick = Number(msg.tick);
        const h = Number(msg.h);
        const other = this.hashes.get(tick);
        if (other === undefined) this.hashes.set(tick, h);
        else {
          this.hashes.delete(tick);
          if (other !== h) this.broadcast({ t: 'desync', tick });
        }
        if (this.hashes.size > 50) this.hashes.clear();
        return;
      }
      case 'ping':
        return conn.send({ t: 'pong', at: msg.at });
    }
  }

  /** Uç koptu. Lobide konuk çıkar; maç sırasında yeri korunur, maç onu bekler. */
  detach(conn: RoomConn, now = Date.now()) {
    const p = this.players.find((x) => x.conn === conn);
    if (!p) return;
    p.conn = null;
    this.votes.delete(p.faction);
    if (this.pause?.ready.includes(p.faction)) {
      this.pause = { ...this.pause, ready: [] };
      this.broadcast({ t: 'pause', state: this.pause });
    }
    if (!this.started && p !== this.host) this.players.splice(this.players.indexOf(p), 1);
    this.broadcastInfo();
    this.updateClock(now);
    this.onChange();
  }

  /**
   * Tur saati: duvar saatine göre olması gereken kadar tur üretir. Zamanlayıcı geç kalsa da
   * (arka plan sekmesi) maç hızı sabit kalır.
   */
  advance(now = Date.now()) {
    this.updateClock(now);
    if (!this.running) return;
    const target = this.turnsAtStart + Math.floor((now - this.clockStart) / TURN_MS);
    let made = 0;
    while (this.turns.length < target && made < MAX_TURNS_PER_ADVANCE) {
      const turn: TurnMsg = { t: 'turn', n: this.turns.length, cmds: this.pending };
      if (this.pendingBalance) {
        turn.balance = this.pendingBalance;
        this.pendingBalance = undefined;
      }
      this.pending = [];
      this.turns.push(turn);
      this.broadcast(turn);
      made++;
    }
    // Çok geride kalındıysa saati kaydır (maç donmuşken biriken zamanı oynatma)
    if (this.turns.length < target) {
      this.turnsAtStart = this.turns.length;
      this.clockStart = now;
    }
  }

  private updateClock(now: number) {
    const run = !this.pause && this.started && this.players.length === 2 && this.players.every((p) => p.ready && p.conn?.open);
    if (run && !this.running) {
      this.running = true;
      this.clockStart = now;
      this.turnsAtStart = this.turns.length;
      this.broadcast({ t: 'clock', running: true });
    } else if (!run && this.running) {
      this.running = false;
      this.broadcast({ t: 'clock', running: false });
    }
  }

  get isRunning() {
    return this.running;
  }

  private info() {
    return {
      t: 'room',
      rules: this.rules, popCap: this.popCap,
      map: this.map,
      balance: this.balance,
      room: this.code,
      players: this.players.map((p) => ({ faction: p.faction, connected: !!p.conn?.open })),
      started: this.started,
    };
  }

  private broadcastInfo() {
    this.broadcast(this.info());
  }

  private broadcast(msg: object) {
    for (const p of this.players) if (p.conn?.open) p.conn.send(msg);
  }

  /** Kurucu sayfayı yenileyince oda buradan geri kurulur. */
  snapshot(): RoomSnapshot {
    return {
      rules: this.rules, popCap: this.popCap,
      map: this.map,
      balance: this.balance,
      wins: this.wins,
      pause: this.pause,
      pendingBalance: this.pendingBalance,
      changes: this.turns.flatMap(t => t.balance ? [[t.n, t.balance] as [number, Balance]] : []),
      code: this.code,
      started: this.started,
      players: this.players.map((p) => ({ token: p.token, faction: p.faction })),
      turnCount: this.turns.length,
      turns: this.turns.filter((t) => t.cmds.length).map((t) => [t.n, t.cmds]),
    };
  }

  static restore(s: RoomSnapshot): Room {
    const r = new Room(s.code, s.players[0].faction, s.players[0].token);
    for (const p of s.players.slice(1)) r.players.push({ token: p.token, faction: p.faction, conn: null, ready: false });
    r.started = s.started;
    r.wins = s.wins ?? [];
    if (s.pause) r.pause = { ...s.pause, ready: [] };
    if (isRules(s.rules)) r.rules = s.rules;
    if (isPopCap(s.popCap)) r.popCap = s.popCap;
    if (isMapId(s.map)) r.map = s.map;
    r.balance = validateBalance(s.balance ?? {});
    if (s.pendingBalance) r.pendingBalance = validateBalance(s.pendingBalance);
    const filled = new Map(s.turns);
    for (let n = 0; n < s.turnCount; n++) r.turns.push({ t: 'turn', n, cmds: filled.get(n) ?? [] });
    for (const [n, balance] of s.changes ?? []) r.turns[n].balance = validateBalance(balance);
    return r;
  }
}
