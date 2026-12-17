import type { MatchRules } from '../sim/content/rules';
import type { Side } from '../sim/campaign';
import type { Balance } from '../sim/content/balance';
import type { MapId } from '../sim/map';
import type { Command } from '../sim/commands';
import type { CommandSource } from '../sim/ports';

/** Sunucudaki TICKS_PER_TURN ile aynı: bir tur = 2 simülasyon adımı (100 ms). */
export const TICKS_PER_TURN = 2;
/** Bu kadar adımda bir iki taraf durum özetini karşılaştırır (5 sn). */
export const HASH_EVERY = 100;

export interface TurnMsg {
  t: 'turn';
  balance?: Balance;
  n: number;
  cmds: { p: number; c: Command }[];
}

/**
 * Ağdan gelen turları simülasyona veren komut kaynağı (lockstep).
 * n. turun emirleri (n·K + 1). adımda uygulanır; o tur gelmeden o adım oynanmaz.
 * Emirler gönderen oyuncunun tarafına göre süzülür: kimse rakibin takımına emir veremez.
 */
export class NetCommandQueue implements CommandSource {
  private turns: TurnMsg[] = [];
  private contiguous = 0;
  onBalance: (balance: Balance) => void = () => {};

  constructor(private factionOf: (squadId: number) => number) {}

  receive(turn: TurnMsg) {
    this.turns[turn.n] = turn;
    while (this.turns[this.contiguous]) this.contiguous++;
  }

  /** Alınmış ardışık tur sayısı. */
  get received(): number {
    return this.contiguous;
  }

  /** Bu adım oynanabilir mi (turu geldi mi)? */
  canStep(tick: number): boolean {
    return Math.floor((tick - 1) / TICKS_PER_TURN) < this.received;
  }

  /** Oynanabilecek ama henüz oynanmamış adım sayısı (gecikme ölçüsü). */
  backlog(currentTick: number): number {
    return this.received * TICKS_PER_TURN - currentTick;
  }

  drain(tick: number): Command[] {
    if ((tick - 1) % TICKS_PER_TURN !== 0) return [];
    const turn = this.turns[(tick - 1) / TICKS_PER_TURN];
    if (!turn) return [];
    if (turn.balance) this.onBalance(turn.balance);
    const cmds = turn.cmds;
    const out: Command[] = [];
    for (const { p, c } of cmds) {
      const s = sanitize(c, p, this.factionOf);
      if (s) out.push(s);
    }
    return out;
  }
}

function sanitize(c: Command, p: number, factionOf: (id: number) => number): Command | null {
  if (!c || typeof c !== 'object' || typeof (c as { kind?: unknown }).kind !== 'string') return null;
  const copy = { ...c } as Command & { squadIds?: number[]; faction?: number };
  if (Array.isArray(copy.squadIds)) {
    copy.squadIds = copy.squadIds.filter((id) => Number.isInteger(id) && factionOf(id) === p);
    if (!copy.squadIds.length) return null;
  }
  if ('faction' in copy) copy.faction = p;
  return copy;
}

export interface PauseState {
  by: number;
  tick: number;
  ready: number[];
}

export type OnlineEvent =
  | { t: 'pause'; state: PauseState | null }
  | { t: 'joined'; room: string; token: string; faction: number; host: boolean }
  | { t: 'room'; rules: MatchRules; popCap: number; map?: MapId; balance: Balance; room: string; players: { faction: number; connected: boolean }[]; started: boolean }
  | { t: 'start'; rules: MatchRules; popCap: number; map?: MapId; balance: Balance }
  | { t: 'next'; wins: Side[]; balance: Balance }
  | { t: 'waiting'; faction: number }
  | { t: 'welcome'; faction: number; ticksPerTurn: number; history: TurnMsg[] }
  | TurnMsg
  | { t: 'clock'; running: boolean }
  | { t: 'desync'; tick: number }
  | { t: 'error'; reason: string; fatal?: boolean }
  | { t: 'pong'; at: number }
  | { t: 'closed' };

/** Çevrim içi bağlantı: kurucu (odayı kendi tarayıcısında tutar) ya da konuk (kurucuya bağlanır). */
export interface NetClient {
  send(msg: object): void;
  onEvent: (e: OnlineEvent) => void;
  /** Her (yeniden) bağlanışta: oyun içinde 'rejoin' yollamak için. */
  onOpen: () => void;
  readonly connected: boolean;
  /** Gidiş-dönüş süresi (ms); kurucuda 0. */
  readonly ping: number;
  readonly isHost: boolean;
  close(): void;
}
