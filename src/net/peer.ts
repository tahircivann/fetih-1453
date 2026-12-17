import Peer, { type DataConnection } from 'peerjs';
import type { NetClient, OnlineEvent } from './online';
import { Room, type RoomConn, type RoomSnapshot } from './room';

/**
 * Eşler arası (WebRTC) bağlantı. Sunucu yok: odayı kuranın tarayıcısı odayı tutar, rakip ona doğrudan bağlanır.
 * İlk el sıkışma için PeerJS'in herkese açık eşleştirme servisi kullanılır; oyun verisi doğrudan iki tarayıcı
 * arasında gider.
 */
const ID_PREFIX = 'fetih1453-v12-';
const CODE_CHARS = 'ABCDEFGHJKLMNPRSTUVYZ23456789'; // karışan harfler (I, O, 0, 1) yok
const SNAPSHOT_KEY = (code: string) => `fetih.room.${code}`;

const MSG = {
  signal: 'Eşleştirme servisine ulaşılamadı. İnternet bağlantını kontrol edip tekrar dene.',
  noRoom: 'Bu kodla açık bir oda yok (kod yanlış ya da odayı kuran sayfayı kapattı).',
  ice: 'Doğrudan bağlantı kurulamadı: ağın eşler arası bağlantıya izin vermiyor olabilir (şirket ya da okul ağı). Başka bir ağ dene.',
  timeout: 'Bağlantı kurulamadı (zaman aşımı). Kodu kontrol edip tekrar dene.',
  lostRoom: 'Maç bilgisi bu sekmede bulunamadı. Odayı kuranın aynı sekmede kalması gerekir.',
};

function newCode(): string {
  const a = new Uint8Array(4);
  crypto.getRandomValues(a);
  return [...a].map((b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
}

/** Arka plan sekmesinde de düzenli çalışan zamanlayıcı (sayfa zamanlayıcıları orada yavaşlatılır). */
function workerTicker(ms: number, fn: () => void): () => void {
  try {
    const src = `setInterval(() => postMessage(0), ${ms});`;
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    const w = new Worker(url);
    w.onmessage = fn;
    return () => {
      w.terminate();
      URL.revokeObjectURL(url);
    };
  } catch {
    const id = setInterval(fn, ms);
    return () => clearInterval(id);
  }
}

/** Kurucu: odayı bu tarayıcıda tutar; kendi istemcisi odaya doğrudan (ağsız) bağlıdır. */
export class PeerHost implements NetClient {
  readonly isHost = true;
  readonly ping = 0;
  connected = false;
  onEvent: (e: OnlineEvent) => void = () => {};
  onOpen: () => void = () => {};
  private peer: Peer | null = null;
  private room: Room | null = null;
  private stopTicker: () => void = () => {};
  private saveTimer = 0;
  private closed = false;
  private retries = 0;
  /** Kurucunun kendi ucu: mesajlar bir sonraki mikro görevde teslim edilir (gerçek bağlantı gibi). */
  private readonly local: RoomConn = {
    open: true,
    send: (m) => queueMicrotask(() => !this.closed && this.onEvent(m as OnlineEvent)),
  };

  /** faction: yeni oda; resumeCode: sayfa yenilendi, oda bu sekmenin kaydından geri kurulur. */
  constructor(opts: { faction?: number; resumeCode?: string }) {
    if (opts.resumeCode) {
      const raw = sessionStorage.getItem(SNAPSHOT_KEY(opts.resumeCode));
      if (!raw) {
        queueMicrotask(() => this.onEvent({ t: 'error', reason: MSG.lostRoom, fatal: true }));
        return;
      }
      this.room = Room.restore(JSON.parse(raw) as RoomSnapshot);
    } else {
      this.room = new Room(newCode(), opts.faction ?? 0);
    }
    this.room.onChange = () => this.save();
    this.stopTicker = workerTicker(50, () => this.room?.advance());
    this.saveTimer = window.setInterval(() => this.save(), 2000);
    window.addEventListener('pagehide', this.onPageHide);
    this.openPeer(!opts.resumeCode);
  }

  private onPageHide = () => {
    this.save();
    this.peer?.destroy(); // kimliği eşleştirme servisinde hemen bırak: yenileyince aynı kodla dönülsün
  };

  get code() {
    return this.room?.code ?? '';
  }

  private openPeer(fresh: boolean) {
    const room = this.room!;
    const peer = new Peer(ID_PREFIX + room.code, { debug: 0 });
    this.peer = peer;
    peer.on('open', () => {
      this.connected = true;
      this.retries = 0;
      if (fresh && !room.host.conn) room.attachHost(this.local);
      this.onOpen();
    });
    peer.on('connection', (dc) => this.accept(dc));
    peer.on('disconnected', () => {
      // Eşleştirme servisiyle bağ koptu; kurulmuş oyun bağlantıları sürer. Yeni katılım için yeniden bağlan.
      if (!this.closed && !peer.destroyed) setTimeout(() => !peer.destroyed && peer.reconnect(), 1500);
    });
    peer.on('error', (err) => {
      if (this.closed) return;
      if (err.type === 'unavailable-id') {
        peer.destroy();
        if (fresh && !room.started && this.retries < 5) {
          // Kod başkasında: yeni kodla dene (yalnız lobide, henüz kimse katılmadı)
          this.retries++;
          this.room = new Room(newCode(), room.host.faction, room.host.token);
          this.room!.onChange = () => this.save();
          return this.openPeer(true);
        }
        // Yenileme sonrası eski kimlik serviste birkaç saniye daha durabilir: bekleyip yeniden dene
        if (this.retries++ < 20) return void setTimeout(() => this.openPeer(fresh), 1500);
      }
      if (['network', 'server-error', 'socket-error', 'socket-closed', 'unavailable-id'].includes(err.type)) {
        this.connected = false;
        this.onEvent({ t: 'error', reason: MSG.signal });
      }
    });
  }

  private accept(dc: DataConnection) {
    const room = this.room!;
    const conn: RoomConn = {
      get open() {
        return dc.open;
      },
      send: (m) => dc.open && dc.send(m),
      close: () => dc.close(),
    };
    dc.on('data', (d) => room.handle(conn, d as { t?: string }));
    dc.on('close', () => room.detach(conn));
    dc.on('error', () => room.detach(conn));
  }

  send(msg: object) {
    if (this.room) this.room.handle(this.local, msg as { t?: string });
  }

  private save() {
    if (!this.room?.started) return;
    try {
      sessionStorage.setItem(SNAPSHOT_KEY(this.room.code), JSON.stringify(this.room.snapshot()));
    } catch {
      /* depolama dolu: yenilemede dönüş olmaz ama maç sürer */
    }
  }

  close() {
    this.closed = true;
    this.stopTicker();
    clearInterval(this.saveTimer);
    window.removeEventListener('pagehide', this.onPageHide);
    this.peer?.destroy();
  }
}

/** Konuk: kurucunun tarayıcısına bağlanır. Koparsa kendiliğinden yeniden dener. */
export class PeerGuest implements NetClient {
  readonly isHost = false;
  ping = 0;
  connected = false;
  onEvent: (e: OnlineEvent) => void = () => {};
  onOpen: () => void = () => {};
  private peer: Peer;
  private dc: DataConnection | null = null;
  private outbox: object[] = [];
  private closed = false;
  private everOpened = false;
  private pingTimer: number;
  private connectTimer = 0;

  /** retry: bağlantı koparsa ya da oda henüz yoksa sürekli yeniden dene (maç içinde). */
  constructor(
    readonly code: string,
    private retry = false,
  ) {
    this.peer = new Peer({ debug: 0 });
    // Eşleştirme servisine yeniden bağlanınca da 'open' gelir: zaten bağlıysak yeni bağlantı açma
    this.peer.on('open', () => !this.connected && this.connect());
    this.peer.on('error', (err) => {
      if (this.closed) return;
      if (err.type === 'peer-unavailable') {
        if (this.retry) return this.scheduleReconnect();
        this.onEvent({ t: 'error', reason: MSG.noRoom });
      } else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(err.type)) {
        if (!this.connected) this.onEvent({ t: 'error', reason: MSG.signal });
      }
    });
    this.peer.on('disconnected', () => !this.closed && !this.peer.destroyed && setTimeout(() => this.peer.reconnect(), 1500));
    this.pingTimer = window.setInterval(() => this.connected && this.dc?.send({ t: 'ping', at: performance.now() }), 2000);
    window.addEventListener('pagehide', () => this.peer.destroy());
  }

  private connect() {
    if (this.closed || this.connected) return;
    // Tek bağlantı: önceki (açılamamış) denemeyi kapat
    if (this.dc && !this.dc.open) this.dc.close();
    // Uzun savaşların tur geçmişi JSON kanalının 16 KB sınırını aşar.
    const dc = this.peer.connect(ID_PREFIX + this.code, { serialization: 'binary', reliable: true });
    this.dc = dc;
    clearTimeout(this.connectTimer);
    this.connectTimer = window.setTimeout(() => {
      if (dc.open || this.closed) return;
      dc.close();
      if (this.retry) this.scheduleReconnect();
      else this.onEvent({ t: 'error', reason: MSG.timeout });
    }, 15000);
    dc.on('open', () => {
      if (dc !== this.dc || this.connected) return void dc.close(); // geç açılan eski deneme
      clearTimeout(this.connectTimer);
      this.connected = true;
      this.everOpened = true;
      this.onOpen();
      for (const m of this.outbox) dc.send(m);
      this.outbox = [];
    });
    dc.on('data', (d) => {
      if (dc !== this.dc) return;
      const msg = d as OnlineEvent;
      if (msg.t === 'pong') this.ping = Math.round(performance.now() - msg.at);
      this.onEvent(msg);
    });
    dc.on('close', () => this.lost(dc));
    dc.on('error', () => this.lost(dc));
    dc.on('iceStateChanged', (state) => {
      if (state === 'failed' && !this.everOpened) {
        clearTimeout(this.connectTimer);
        this.onEvent({ t: 'error', reason: MSG.ice });
      }
    });
  }

  private lost(dc: DataConnection) {
    if (dc !== this.dc || this.closed) return;
    const was = this.connected;
    this.connected = false;
    this.dc = null;
    if (was) this.onEvent({ t: 'closed' });
    if (this.retry) this.scheduleReconnect();
  }

  private scheduleReconnect() {
    if (this.closed) return;
    setTimeout(() => {
      if (this.closed || this.connected) return;
      if (this.peer.disconnected && !this.peer.destroyed) this.peer.reconnect();
      this.connect();
    }, 2000);
  }

  send(msg: object) {
    if (this.dc?.open) this.dc.send(msg);
    else this.outbox.push(msg);
  }

  close() {
    this.closed = true;
    clearInterval(this.pingTimer);
    clearTimeout(this.connectTimer);
    this.peer.destroy();
  }
}
