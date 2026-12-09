import type { World } from '../ecs/world';
import type { GameMap } from '../map';
import { isBlocked } from '../map';
import { nearestWalkable } from '../nav/flowfield';
import type { FlowFieldCache } from '../nav/flowfield';
import { flowDirection } from '../nav/flowfield';
import { isMeleeUnit } from '../content/units';
import type { Squad } from '../squad';
import { MELEE_REACH } from './melee';

export const MOVE_SPEED = 3.2; // m/sn
const DIRECT_SEEK_RANGE = 5;
const ARRIVE_RADIUS = 1.2;
const SEPARATION_RADIUS = 0.85;
const SEPARATION_FORCE = 2.6;
const HASH_CELL = 2;
/** Sur üstünde yürüme hızı (dar yol). */
const WALL_WALK_SPEED = 2.2;
/** Asker gövdesinin yarıçapı: engele bu kadar yaklaşmaz (görselde duvara, kayaya gömülmesin). */
export const BODY_RADIUS = 0.3;
/** İki asker merkezinin en yakın mesafesi: hareket sonrası çakışan çiftler bu mesafeye itilir. */
export const MIN_SEPARATION = 0.62;
const RELAX_PASSES = 2;
/** Engelden yumuşak itme: hücre kenarına bu mesafeden yakın asker geri itilir (m/sn, tam temas). */
const WALL_PUSH = 2.2;
/** Yerine bu kadar yakın asker, komşusu ya da engel onu geri itiyorsa zorlamayı bırakır (titreme olmasın). */
export const SETTLE_RADIUS = 1.3;
/** Bu kadar tik ilerleyemeyen asker (yerine STUCK_RADIUS'tan yakınsa) zorlamayı bırakır. */
const STUCK_TICKS = 10;
export const STUCK_RADIUS = 2.5;
/** Duran askerde bundan küçük itme hızı yok sayılır (m/sn). */
const IDLE_DEADBAND = 0.3;

/** Engelden geçmeyen düz bir çizgi var mı? (0,5 m adımlarla örnekleme) */
export function hasClearLine(map: GameMap, ax: number, az: number, bx: number, bz: number): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  const steps = Math.ceil(Math.hypot(dx, dz) / 0.5);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (isBlocked(map, ax + dx * t, az + dz * t)) return false;
  }
  return true;
}

/** Hareket sistemi: flow field + doğrudan hedefe yönelme + ayırma kuvveti + ızgara çarpışması. */
export class MovementSystem {
  private head: Int32Array;
  private next: Int32Array;
  /** Takılma sayacı: yürümeye çalışıp yerinden kıpırdayamayan askerin tik sayısı ve o andaki hedefi. */
  private stuck: Uint8Array;
  private stuckTX: Float64Array;
  private stuckTZ: Float64Array;
  private lastD: Float64Array;
  private readonly cellsX: number;
  private readonly cellsZ: number;
  /** Sur üstü yürüyüşü: noktanın üstündeki mevzi parçası (−1 = yok). Simülasyon bağlar. */
  topAt: (x: number, z: number) => number = () => -1;

  constructor(private map: GameMap, capacity: number) {
    this.cellsX = Math.ceil(map.width / HASH_CELL);
    this.cellsZ = Math.ceil(map.depth / HASH_CELL);
    this.head = new Int32Array(this.cellsX * this.cellsZ);
    this.next = new Int32Array(capacity);
    this.stuck = new Uint8Array(capacity);
    this.stuckTX = new Float64Array(capacity);
    this.stuckTZ = new Float64Array(capacity);
    this.lastD = new Float64Array(capacity).fill(-1);
  }

  /** Yerine yakın ama komşuları yüzünden ilerleyemediği için olduğu yerde durmaya karar vermiş asker. */
  isResting(e: number): boolean {
    return this.stuck[e] >= STUCK_TICKS;
  }

  private rebuildHash(world: World) {
    this.head.fill(-1);
    for (let e = 0; e < world.count; e++) {
      if (!world.alive[e] || !Number.isFinite(world.posX[e]) || !Number.isFinite(world.posZ[e])) continue;
      const cx = Math.min(this.cellsX - 1, Math.max(0, Math.floor(world.posX[e] / HASH_CELL)));
      const cz = Math.min(this.cellsZ - 1, Math.max(0, Math.floor(world.posZ[e] / HASH_CELL)));
      const c = cz * this.cellsX + cx;
      this.next[e] = this.head[c];
      this.head[c] = e;
    }
  }

  /** Komşu engel hücrelerinin kenarından gövde yarıçapı içindeyse uzaklaştıran itme. */
  private wallPush(x: number, z: number): [number, number] {
    const m = this.map;
    const r = BODY_RADIUS;
    let px = 0;
    let pz = 0;
    const fx = x - Math.floor(x);
    const fz = z - Math.floor(z);
    if (fx < r && isBlocked(m, x - r, z)) px += (1 - fx / r) * WALL_PUSH;
    if (1 - fx < r && isBlocked(m, x + r, z)) px -= (1 - (1 - fx) / r) * WALL_PUSH;
    if (fz < r && isBlocked(m, x, z - r)) pz += (1 - fz / r) * WALL_PUSH;
    if (1 - fz < r && isBlocked(m, x, z + r)) pz -= (1 - (1 - fz) / r) * WALL_PUSH;
    return [px, pz];
  }

  /** Gövde yarıçapıyla engel: merkez ve dört yandaki noktalar boş olmalı. */
  private blockedBody(x: number, z: number): boolean {
    const m = this.map;
    const r = BODY_RADIUS;
    return isBlocked(m, x, z) || isBlocked(m, x + r, z) || isBlocked(m, x - r, z) || isBlocked(m, x, z + r) || isBlocked(m, x, z - r);
  }

  /**
   * Çakışma çözümü: aynı katmandaki (yer / sur üstü) iki asker MIN_SEPARATION'dan yakınsa ikisi de yarı yarıya ayrılır.
   * Ayırma kuvveti yumuşak; kalabalıkta (yakın dövüş, dar geçit) iç içe geçmeyi bu son adım önler. İndeks sırasıyla deterministik.
   */
  private relax(world: World) {
    const min2 = MIN_SEPARATION * MIN_SEPARATION;
    for (let pass = 0; pass < RELAX_PASSES; pass++) {
      if (pass > 0) this.rebuildHash(world);
      for (let e = 0; e < world.count; e++) {
        if (!world.alive[e]) continue;
        const onWall = world.onWall[e] >= 0;
        const cx = Math.floor(world.posX[e] / HASH_CELL);
        const cz = Math.floor(world.posZ[e] / HASH_CELL);
        for (let oz = -1; oz <= 1; oz++) {
          for (let ox = -1; ox <= 1; ox++) {
            const hx = cx + ox;
            const hz = cz + oz;
            if (hx < 0 || hz < 0 || hx >= this.cellsX || hz >= this.cellsZ) continue;
            for (let o = this.head[hz * this.cellsX + hx]; o !== -1; o = this.next[o]) {
              if (o <= e || !world.alive[o] || (world.onWall[o] >= 0) !== onWall) continue;
              let ax = world.posX[e] - world.posX[o];
              let az = world.posZ[e] - world.posZ[o];
              const d2 = ax * ax + az * az;
              if (d2 >= min2) continue;
              let d = Math.sqrt(d2);
              if (d < 1e-6) {
                ax = 1;
                az = 0;
                d = 1e-6;
              } else {
                ax /= d;
                az /= d;
              }
              const push = (MIN_SEPARATION - d) * 0.5;
              this.nudge(world, e, ax * push, az * push, onWall);
              this.nudge(world, o, -ax * push, -az * push, onWall);
            }
          }
        }
      }
    }
  }

  private nudge(world: World, e: number, dx: number, dz: number, onWall: boolean) {
    const nx = world.posX[e] + dx;
    const nz = world.posZ[e] + dz;
    const ok = onWall ? this.topAt(nx, nz) >= 0 : !this.blockedBody(nx, nz);
    if (ok) {
      world.posX[e] = nx;
      world.posZ[e] = nz;
    }
  }

  update(world: World, squads: Squad[], flow: FlowFieldCache, dt: number) {
    this.step(world, squads, flow, dt);
    this.relax(world);
  }

  private step(world: World, squads: Squad[], flow: FlowFieldCache, dt: number) {
    this.rebuildHash(world);
    const map = this.map;

    for (let e = 0; e < world.count; e++) {
      if (!world.alive[e]) continue;
      const s = squads[world.squad[e]];
      if (world.onWall[e] >= 0) {
        this.walkOnWall(world, s, e, dt);
        continue;
      }
      const x = world.posX[e];
      const z = world.posZ[e];
      // Mevzi tutan takımın yerdeki askeri surun dibinde toplanır (merdiven / basamak)
      const posted = s.post >= 0;
      let tx = posted ? s.goalX : s.slotX[world.slot[e]];
      let tz = posted ? s.goalZ : s.slotZ[world.slot[e]];
      // Yakın dövüş: yakın dövüş askeri hedef askerin üstüne yürür; menzilli asker dibindekiyle yerinde dövüşür
      const mt = world.meleeTarget[e];
      let hold = false;
      let chase = false;
      if (mt >= 0 && world.alive[mt] && s.moraleState !== 'bozgun') {
        const md = Math.hypot(world.posX[mt] - x, world.posZ[mt] - z);
        if (md <= MELEE_REACH * 0.8) hold = true;
        else if (isMeleeUnit(s.type)) {
          tx = world.posX[mt];
          tz = world.posZ[mt];
          chase = true;
        }
      }
      const dx = tx - x;
      const dz = tz - z;
      const d = Math.hypot(dx, dz);
      // Takılma takibi: hız istiyor ama hedefe yaklaşamıyorsa (itişip yerinde sallanıyorsa) say
      const progress = this.lastD[e] - d;
      this.lastD[e] = d;
      if (progress > 0.04) this.stuck[e] = 0;
      else if (Math.hypot(world.velX[e], world.velZ[e]) > 0.6 && progress < 0.015 && this.stuck[e] < 255) this.stuck[e]++;
      // Takılma: hedefi değişmediyse ve yakınsa olduğu yerde kalır; yeni emir (hedef kayması) sayacı sıfırlar
      if (this.stuck[e] > 0) {
        if (this.stuck[e] === 1) {
          this.stuckTX[e] = tx;
          this.stuckTZ[e] = tz;
        } else if (Math.hypot(tx - this.stuckTX[e], tz - this.stuckTZ[e]) > 0.5 || d > STUCK_RADIUS) this.stuck[e] = 0;
      }
      const resting = !chase && !hold && this.stuck[e] >= STUCK_TICKS;

      let desX = 0;
      let desZ = 0;
      let speed = 0;
      if (hold || resting) {
        speed = 0;
      } else if (chase) {
        if (hasClearLine(map, x, z, tx, tz)) {
          desX = dx / d;
          desZ = dz / d;
        } else {
          const dir = flowDirection(flow.get(s.flowCellX, s.flowCellZ), map, x, z);
          [desX, desZ] = dir ?? [dx / d, dz / d];
        }
        speed = MOVE_SPEED * s.speedMul;
      } else if (d > 0.15) {
        const near = d < DIRECT_SEEK_RANGE;
        const clear = (near || (!s.moving && !posted)) && hasClearLine(map, x, z, tx, tz);
        if (clear) {
          desX = dx / d;
          desZ = dz / d;
        } else {
          // Yakındaki yer engelin arkasındaysa takımın değil o yerin yol alanını izle (kayanın etrafından dolan)
          const field = near || (!s.moving && !posted) ? flow.get(Math.floor(tx), Math.floor(tz)) : flow.get(s.flowCellX, s.flowCellZ);
          const dir = flowDirection(field, map, x, z);
          if (dir) {
            desX = dir[0];
            desZ = dir[1];
          } else {
            desX = dx / d;
            desZ = dz / d;
          }
        }
        speed = MOVE_SPEED * s.speedMul * Math.min(1, Math.max(0.25, d / ARRIVE_RADIUS));
        if (!s.moving && !posted && d < 0.4) speed = 0;
      }

      // Ayırma kuvveti (komşu askerlerden uzaklaş)
      let sepX = 0;
      let sepZ = 0;
      const cx = Math.floor(x / HASH_CELL);
      const cz = Math.floor(z / HASH_CELL);
      for (let oz = -1; oz <= 1; oz++) {
        for (let ox = -1; ox <= 1; ox++) {
          const hx = cx + ox;
          const hz = cz + oz;
          if (hx < 0 || hz < 0 || hx >= this.cellsX || hz >= this.cellsZ) continue;
          for (let o = this.head[hz * this.cellsX + hx]; o !== -1; o = this.next[o]) {
            if (o === e || world.onWall[o] >= 0) continue;
            let ax = x - world.posX[o];
            let az = z - world.posZ[o];
            let dist = Math.hypot(ax, az);
            if (dist >= SEPARATION_RADIUS) continue;
            if (dist < 1e-6) {
              // Üst üste binme: indekse göre deterministik itme
              ax = e < o ? 1 : -1;
              az = 0;
              dist = 1;
            } else {
              ax /= dist;
              az /= dist;
            }
            const push = (1 - dist / SEPARATION_RADIUS) * SEPARATION_FORCE;
            sepX += ax * push;
            sepZ += az * push;
          }
        }
      }

      // Gövde payı: engel hücresine çok yaklaşan asker yumuşakça geri itilir (yolunu kapatmaz, titretmez)
      const [wx, wz] = this.wallPush(x, z);
      sepX += wx;
      sepZ += wz;
      // Yerleşme: yerine yakın ama itiliyor (yer dolu ya da engel dibinde) → zorlamayı bırak, olduğu yerde dur
      if (!chase && speed > 0 && d < SETTLE_RADIUS && sepX * desX + sepZ * desZ < -0.15) {
        speed = 0;
        sepX *= 0.5;
        sepZ *= 0.5;
      }

      let vx = desX * speed + sepX;
      let vz = desZ * speed + sepZ;
      const vlen = Math.hypot(vx, vz);
      const vmax = MOVE_SPEED * Math.max(1, s.speedMul) * 1.15;
      if (vlen > vmax) {
        vx = (vx / vlen) * vmax;
        vz = (vz / vlen) * vmax;
      }
      // Yumuşatma
      vx = world.velX[e] * 0.4 + vx * 0.6;
      vz = world.velZ[e] * 0.4 + vz * 0.6;
      // Ölü bölge: yerine oturmuş askerdeki küçük itişmeler (ağır top ekibi gibi) kıpırdatmasın
      if (!chase && speed === 0 && Math.hypot(vx, vz) < IDLE_DEADBAND) {
        vx = 0;
        vz = 0;
      }

      // Engelin içinde kalmış asker (ör. yıkılmamış bir şeyin üstünde doğmuş): en yakın boş hücreye çık
      if (isBlocked(map, x, z)) {
        const [fx, fz] = nearestWalkable(map, x, z);
        world.posX[e] = fx;
        world.posZ[e] = fz;
        world.velX[e] = world.velZ[e] = 0;
        continue;
      }
      // Eksen eksen çarpışma: engelli hücreye girme (gövde payı yukarıdaki yumuşak itmeyle)
      let nx = x + vx * dt;
      let nz = z + vz * dt;
      if (isBlocked(map, nx, z)) {
        nx = x;
        vx = 0;
      }
      if (isBlocked(map, nx, nz)) {
        nz = z;
        vz = 0;
      }
      world.posX[e] = nx;
      world.posZ[e] = nz;
      world.velX[e] = vx;
      world.velZ[e] = vz;
    }
  }

  /** Sur üstündeki asker: yalnızca ayakta mevzi parçalarının üstünde yürür (yerdekilerle çarpışmaz). */
  private walkOnWall(world: World, s: Squad, e: number, dt: number) {
    const x = world.posX[e];
    const z = world.posZ[e];
    let tx = s.slotX[world.slot[e] % Math.max(1, s.slotX.length)] ?? x;
    let tz = s.slotZ[world.slot[e] % Math.max(1, s.slotZ.length)] ?? z;
    const mt = world.meleeTarget[e];
    if (mt >= 0 && world.alive[mt] && world.onWall[mt] >= 0 && s.moraleState !== 'bozgun') {
      const md = Math.hypot(world.posX[mt] - x, world.posZ[mt] - z);
      if (md <= MELEE_REACH * 0.8) {
        world.velX[e] = world.velZ[e] = 0;
        return;
      }
      if (isMeleeUnit(s.type)) {
        tx = world.posX[mt];
        tz = world.posZ[mt];
      }
    }
    // Sur üstündeki komşulardan hafif ayrılma
    let sepX = 0;
    let sepZ = 0;
    const cx = Math.floor(x / HASH_CELL);
    const cz = Math.floor(z / HASH_CELL);
    for (let oz = -1; oz <= 1; oz++) {
      for (let ox = -1; ox <= 1; ox++) {
        const hx = cx + ox;
        const hz = cz + oz;
        if (hx < 0 || hz < 0 || hx >= this.cellsX || hz >= this.cellsZ) continue;
        for (let o = this.head[hz * this.cellsX + hx]; o !== -1; o = this.next[o]) {
          if (o === e || world.onWall[o] < 0) continue;
          const ax = x - world.posX[o];
          const az = z - world.posZ[o];
          const dist = Math.hypot(ax, az);
          if (dist >= 0.7 || dist < 1e-6) continue;
          const push = (1 - dist / 0.7) * 1.5;
          sepX += (ax / dist) * push;
          sepZ += (az / dist) * push;
        }
      }
    }
    const dx = tx - x;
    const dz = tz - z;
    const d = Math.hypot(dx, dz);
    const speed = d > 0.1 ? WALL_WALK_SPEED * Math.min(1, s.speedMul) * Math.min(1, d / 0.8) : 0;
    let vx = (d > 1e-6 ? (dx / d) * speed : 0) + sepX;
    let vz = (d > 1e-6 ? (dz / d) * speed : 0) + sepZ;
    let nx = x + vx * dt;
    let nz = z + vz * dt;
    if (this.topAt(nx, z) < 0) {
      nx = x;
      vx = 0;
    }
    if (this.topAt(nx, nz) < 0) {
      nz = z;
      vz = 0;
    }
    const w = this.topAt(nx, nz);
    world.posX[e] = nx;
    world.posZ[e] = nz;
    world.velX[e] = vx;
    world.velZ[e] = vz;
    if (w >= 0) world.onWall[e] = w;
  }
}
