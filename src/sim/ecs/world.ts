/**
 * Hafif ECS: bileşenler sabit kapasiteli tipli dizilerde (Structure of Arrays).
 * Asker = varlık (entity), indeksi kimliğidir. Sıcak döngülerde nesne üretilmez.
 */
import { BattleStats } from '../systems/stats';

export enum Faction {
  Osmanli = 0,
  Bizans = 1,
}

export class World {
  readonly capacity: number;
  count = 0;

  // Konum ve hız (Float64 → aynı motor içinde deterministik)
  readonly posX: Float64Array;
  readonly posZ: Float64Array;
  readonly prevX: Float64Array;
  readonly prevZ: Float64Array;
  readonly velX: Float64Array;
  readonly velZ: Float64Array;

  // Takım üyeliği
  readonly squad: Int32Array;
  readonly slot: Int32Array;
  readonly faction: Uint8Array;
  readonly alive: Uint8Array;

  // Savaş
  readonly hp: Float64Array;
  /** Bir sonraki atışa kalan tick. */
  readonly cooldown: Int32Array;
  /** Ölüm tick'i (render düşüş animasyonu için). */
  readonly diedAt: Int32Array;

  // Yakın dövüş
  /** Dövüştüğü / üstüne yürüdüğü düşman asker veya -1. */
  readonly meleeTarget: Int32Array;
  readonly meleeCooldown: Int32Array;
  /** Hücum hazır: koşarak geldi, ilk darbesi güçlü. */
  readonly charged: Uint8Array;
  /** Son darbe tick'i (render savurma animasyonu için). */
  readonly lastStrike: Int32Array;

  // Sur
  /** Askerin üstünde durduğu sur parçası veya -1 (yerde). */
  readonly onWall: Int16Array;

  /** Savaş istatistiği (yalnız sayar, gidişatı etkilemez). */
  readonly stats = new BattleStats();

  constructor(capacity: number) {
    this.capacity = capacity;
    this.posX = new Float64Array(capacity);
    this.posZ = new Float64Array(capacity);
    this.prevX = new Float64Array(capacity);
    this.prevZ = new Float64Array(capacity);
    this.velX = new Float64Array(capacity);
    this.velZ = new Float64Array(capacity);
    this.squad = new Int32Array(capacity).fill(-1);
    this.slot = new Int32Array(capacity);
    this.faction = new Uint8Array(capacity);
    this.alive = new Uint8Array(capacity);
    this.hp = new Float64Array(capacity);
    this.cooldown = new Int32Array(capacity);
    this.diedAt = new Int32Array(capacity);
    this.meleeTarget = new Int32Array(capacity).fill(-1);
    this.meleeCooldown = new Int32Array(capacity);
    this.charged = new Uint8Array(capacity);
    this.lastStrike = new Int32Array(capacity).fill(-1000);
    this.onWall = new Int16Array(capacity).fill(-1);
  }

  spawn(x: number, z: number, faction: Faction, squad: number, slot: number, hp = 100): number {
    if (this.count >= this.capacity) throw new Error('World kapasitesi doldu');
    const e = this.count++;
    this.posX[e] = this.prevX[e] = x;
    this.posZ[e] = this.prevZ[e] = z;
    this.velX[e] = this.velZ[e] = 0;
    this.squad[e] = squad;
    this.slot[e] = slot;
    this.faction[e] = faction;
    this.alive[e] = 1;
    this.hp[e] = hp;
    this.cooldown[e] = 0;
    this.diedAt[e] = -1;
    this.meleeTarget[e] = -1;
    this.meleeCooldown[e] = 0;
    this.charged[e] = 0;
    this.lastStrike[e] = -1000;
    this.onWall[e] = -1;
    return e;
  }
}
