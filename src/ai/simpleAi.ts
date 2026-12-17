import { isLowWall } from '../sim/map';
import { supplyCuts, supplyLinks } from '../sim/supply';
import { leaders, cost, abilities } from '../sim/commanders';
import type { Command } from '../sim/commands';
import { isMeleeUnit, isSiegeUnit, popCost, type UnitTypeId } from '../sim/content/units';
import { isReachable, nearestWalkable } from '../sim/nav/flowfield';
import type { PointKind, StrategicPoint } from '../sim/map';
import type { Simulation } from '../sim/simulation';
import type { Squad } from '../sim/squad';
import { BASE_GARRISON_RANGE } from '../sim/systems/defense';
import { TRADE_LOT } from '../sim/systems/economy';
import { TECHS } from '../sim/systems/tech';

const THINK_INTERVAL = 40;
const ENGAGE_RANGE = 28;
/** Topçu, bu kadar gedik açılana kadar sur döver. */
const WANTED_BREACHES = 2;
const MAX_SIEGE = 2;
/** Saldırmak için bölgedeki dost gücün düşman gücüne en az oranı. */
const ENGAGE_RATIO = 0.75;
const POWER_RADIUS = 25;
const MIN_INFANTRY_FOR_SIEGE = 5;
/** Takım sınırı: asıl sınır nüfus (POP_CAP); eksilmiş takımlarla erken tıkanmasın diye yüksek. */
const MAX_SQUADS = 12;
/** Kaynak bolken takviye eşiği: takım bu oranın altına düşünce takviye iste (normalde 0.6). */
const RICH_REINFORCE_AT = 0.85;
/** Sur savunması: kapı bu yakınlıktaki düşmana karşı kapanır, bu uzaklıkta kimse kalmayınca açılır. */
const GATE_CLOSE_RANGE = 30;
const GATE_OPEN_RANGE = 42;
/** Surun bu kadar önüne gelen düşman, okçuları sura çıkarır. */
const WALL_THREAT_RANGE = 25;
const MAX_POSTED = 2;
const MAX_CLIMBERS = 2;
/** Toplanma: sahadaki gücü rakibinkinin bu oranının altındaysa takımlar üs önünde toplanır, birlikte çıkar. */
const RALLY_RATIO = 0.6;
const WAVE_SIZE = 3;
const RALLY_RADIUS = 12;
/** Birlikte çıkan dalga bu kadar süre toplanmaya geri çağrılmaz. */
const WAVE_TICKS = 20 * 90;
/** Merdiven, kule muhafızlarından bu kadar uzak bir parçaya dayanır. */
const LADDER_TOWER_CLEARANCE = 10;
/** Düşman ordugâh muhafızının yapay zekâ hesabındaki gücü (asker değeri cinsinden). */
const GARRISON_POWER = 700;
const POINT_VALUE: Record<PointKind, number> = { us: 0, zafer: 3, asker: 2, akce: 2, barut: 1.5 };
/** Merkez saldırısı: sahadaki gücümüz rakibinkinin bu katıysa boştaki takımlar düşman merkezine yürür. */
const ASSAULT_RATIO = 1.6;
/** Merkez saldırısı en erken bu tick'te (ilk dakikalar nokta savaşı olsun). */
const ASSAULT_AFTER = 20 * 60 * 5;
/** Kendi merkezimizin bu yakınındaki düşman, boştaki takımları savunmaya çağırır. */
const HOME_THREAT_RADIUS = 30;
const ASSAULT_MIN_SQUADS = 4;
/** Araştırmadan sonra elde kalması gereken akçe (üretim aksamasın). */
const RESEARCH_RESERVE = 60;
/** Yapay zekâ pazara ancak bu kadar akçe artarsa ve fiyat bu çarpanı geçmemişse gider. */
const TRADE_AI_RESERVE = 20;
const TRADE_AI_MAX_PRICE = 1.4;
/** Akçe bu kadar birikmişse pahalıya da alır: kasada duran akçe işe yaramaz. */
const TRADE_AI_RICH_AKCE = 300;
const TRADE_AI_RICH_MAX_PRICE = 3;
const TECH_ORDER: string[][] = [
  ['celikZirh', 'keskinOk', 'kusatmaUstasi'],
  ['demirKalkan', 'rumAtesi', 'surUstaligi'],
];

/**
 * Basit yapay zeka (strateji katmanı): noktaları değerine ve uzaklığına göre puanlar,
 * takımları noktalara dağıtır, yakındaki düşmana saldırır, kaynak yettikçe üretir.
 * Sim durumunu yalnızca okur, komutları oyuncu gibi kuyruğa verir → determinizm bozulmaz.
 */
export class SimpleAi {
  private cuts = new Map<number, number>();
  private reconnect = new Map<number, number>();
  private assigned = new Map<number, number>();
  /** Toplanmadan birlikte çıkan takımlar → çıkış tick'i. */
  private wave = new Map<number, number>();
  private readonly initialSquads: number;
  private buildOrder: UnitTypeId[];
  private prioritizeSiege: boolean | undefined;

  /** Surlu Lykos Vadisi kuralları (sefer cepheleri ve ayna haritalar dışında). */
  private get valley(): boolean {
    return !this.sim.map.front && this.sim.map.id === 'lykos';
  }

  constructor(
    private sim: Simulation,
    readonly faction: number,
    private issue: (command: Command) => void,
  ) {
    // Ücretsiz başlangıç takımları üretim sırasını ilerletmez.
    this.initialSquads = sim.squads.filter((s) => s.faction === faction).length;
    // Vadi dışındaki iki cephede de eşdeğer takımlar aynı sırayla sahaya çıkar.
    if (sim.map.front && faction === 1) {
      this.buildOrder = ['milis', 'toksotes', 'milis', 'arbaletli', 'hafifTop', 'skutatos', 'toksotes', 'manganon'];
      return;
    }
    if (!sim.map.walledCity || sim.map.id === 'halic') {
      // Sursuz (ayna) haritada iki yapay zekâ aynı sırayla, karşılık birimleri üretir: eşit şartlar
      const mirror: Record<string, UnitTypeId> = { azap: 'milis', okcu: 'toksotes', yeniceri: 'skutatos', sakaloz: 'hafifTop', tufekci: 'arbaletli', sahi: 'manganon' };
      const ottoman: UnitTypeId[] = ['azap', 'okcu', 'azap', 'tufekci', 'sakaloz', 'yeniceri', 'okcu', 'sahi'];
      this.buildOrder = faction === 0 ? ottoman : ottoman.map((id) => mirror[id]);
      return;
    }
    this.buildOrder = faction === 1
      ? ['milis', 'toksotes', 'skutatos', 'arbaletli', 'hafifTop', 'milis', 'toksotes', 'skutatos', 'arbaletli', 'manganon']
      : ['azap', 'okcu', 'azap', 'tufekci', 'sakaloz', 'yeniceri', 'okcu', 'sahi'];
  }

  private commandArmy() {
    const faction = this.faction;
    const c = this.sim.commanders[faction];
    if (c.leader < 0) {
      const leader = this.sim.map.walledCity ? 0 : 1;
      this.issue({kind:'commander', faction, leader, slot:-1});
      return;
    }
    const skills = leaders[faction][c.leader].skills;
    const next = !c.unlocked.has(skills[6]) && c.points >= 2 ? 6 : skills.findIndex(key => !c.unlocked.has(key));
    if (next >= 0 && c.points >= cost(skills[next],next)) {
      this.issue({kind:'commander', faction, leader:c.leader, slot:next});
    }
    skills.forEach((key, slot) => {
      if (c.unlocked.has(key) && abilities[key][2] && (c.ready.get(key) ?? 0) <= this.sim.tick)
        this.issue({kind:'commander', faction, leader:c.leader, slot});
    });
  }

  update() {
    const tick = this.sim.tick;
    if (tick % THINK_INTERVAL !== 0 || this.sim.winner >= 0) return;
    this.commandArmy();
    // Açılışı geride tamamlayan Osmanlı, alternatif zafer yoluna öncelik verir.
    if (this.valley && this.faction === 0 && tick >= 3 * 60 * 20 && this.prioritizeSiege === undefined) {
      const scores = this.sim.territory.victory;
      this.prioritizeSiege = scores[0] < scores[1];
    }
    this.produce();
    this.research();
    this.reinforce();
    if (this.valley && this.faction === 1) this.defendWalls();
    this.command();
  }

  // --- Sur savunması (Bizans) ---

  /** Surun dış tarafında, sura yakın düşman askerlerinin merkezi ve sayısı. */
  private wallThreat(): { x: number; n: number } {
    const w = this.sim.world;
    let x = 0;
    let n = 0;
    for (const o of this.sim.squads) {
      if (o.faction === this.faction || o.destroyed || !this.sim.tactics.sees(this.faction, o)) continue;
      for (const e of o.members) {
        if (!w.alive[e]) continue;
        const z = w.posZ[e];
        if (z < 100 && z > 100 - WALL_THREAT_RANGE) {
          x += w.posX[e];
          n++;
        }
      }
    }
    return { x: n ? x / n : 64, n };
  }

  /** Kapı, mevzi ve merdivene karşılık. */
  private defendWalls() {
    const r = this.sim.rampart;
    // Her kapı (ana kapı ve poterneler) ayrı yönetilir: önünde baskın düşman varsa kapanır, güvenliyse açılır
    for (const g of r.standingGates(this.faction)) {
      const f = g.feature;
      const gx = (f.minX + f.maxX) / 2;
      const gz = f.minZ - 4;
      const enemy = this.power(gx, gz, 1 - this.faction, GATE_CLOSE_RANGE);
      const own = this.power(gx, gz, this.faction, GATE_CLOSE_RANGE);
      if (f.open && enemy > 0 && enemy > own * ENGAGE_RATIO) this.issue({ kind: 'gate', faction: this.faction, open: false, wallId: g.id });
      else if (!f.open && (this.power(gx, gz, 1 - this.faction, GATE_OPEN_RANGE) === 0 || own > enemy * 1.5)) {
        this.issue({ kind: 'gate', faction: this.faction, open: true, wallId: g.id });
      }
    }
    const threat = this.wallThreat();
    const own = this.ownSquads();
    // Merdivene karşılık: o parçaya içerideki en yakın piyadeyi çıkar
    for (const o of this.sim.squads) {
      if (o.faction === this.faction || o.destroyed || !this.sim.tactics.sees(this.faction, o) || o.post < 0 || o.postMode !== 'ladder') continue;
      if (own.some((s) => s.post === o.post)) continue;
      const wall = this.sim.siege.walls[o.post];
      const [fx, fz] = r.footPoint(wall, true);
      let best: Squad | null = null;
      let bestD = 40;
      for (const s of own) {
        if (isSiegeUnit(s.type) || s.post >= 0 || s.currentTarget >= 0) continue;
        const [cx, cz] = this.centroid(s);
        if (!r.isInside(wall, cx, cz)) continue;
        const d = Math.hypot(cx - fx, cz - fz) - (isMeleeUnit(s.type) ? 10 : 0);
        if (d < bestD) {
          bestD = d;
          best = s;
        }
      }
      if (best) {
        this.assigned.delete(best.id);
        this.issue({ kind: 'mountWall', squadIds: [best.id], wallId: o.post });
      }
    }
    // Okçuları sura çıkar: düşman sura yaklaşıyorsa içerideki boştaki menzilli takımlar
    const posted = own.filter((s) => s.post >= 0).length;
    if (threat.n < 3 || posted >= MAX_POSTED) return;
    for (const s of own) {
      if (posted >= MAX_POSTED) break;
      if (isSiegeUnit(s.type) || isMeleeUnit(s.type) || s.post >= 0) continue;
      const [cx, cz] = this.centroid(s);
      if (cz < 103) continue;
      let best = -1;
      let bestD = Infinity;
      for (const w of this.sim.siege.walls) {
        if (!r.canPost(w.id) || own.some((o) => o.post === w.id)) continue;
        const d = Math.abs((w.feature.minX + w.feature.maxX) / 2 - threat.x) + Math.abs((w.feature.minX + w.feature.maxX) / 2 - cx) * 0.3;
        if (d < bestD) {
          bestD = d;
          best = w.id;
        }
      }
      if (best >= 0) {
        this.assigned.delete(s.id);
        this.issue({ kind: 'mountWall', squadIds: [s.id], wallId: best });
        return; // her düşünmede bir takım
      }
    }
  }

  /** %60'ın altına düşmüş takımları, dost bölgedeyse tamamla. */
  private reinforce() {
    for (const s of this.ownSquads()) {
      if (s.reinforcing) continue;
      const alive = s.members.filter((e) => this.sim.world.alive[e]).length;
      // Kaynak birikmişse takımları erkenden doldur: elde duran asker işe yaramaz
      const rich = this.sim.economy.factions[this.faction].resources.asker >= s.type.cost.asker * 2;
      if (alive < s.type.size * (rich ? RICH_REINFORCE_AT : 0.6) && !this.sim.reinforceBlocked(s, this.sim.tick)) {
        this.issue({ kind: 'reinforce', squadIds: [s.id] });
      }
    }
  }

  private ownSquads(): Squad[] {
    return this.sim.squads.filter((s) => s.faction === this.faction && this.sim.canCommand(s));
  }

  private produce() {
    const UNIT_TYPES = this.sim.unitTypes;
    const f = this.sim.economy.factions[this.faction];
    if (f.queue.length >= 2 || this.ownSquads().length >= Math.max(MAX_SQUADS, Math.ceil(this.sim.economy.popCap / 5))) return;
    // Nüfus: sahadaki asker + kuyruktakiler
    const pop = this.sim.economy.population(this.sim.world, this.sim.squads, this.faction);
    const built = this.sim.squads.filter((s) => s.faction === this.faction).length - this.initialSquads + f.queue.length;
    let next = this.buildOrder[built % this.buildOrder.length];
    const siege =
      this.sim.squads.filter((s) => s.faction === this.faction && !s.destroyed && isSiegeUnit(s.type)).length +
      f.queue.filter((q) => isSiegeUnit(UNIT_TYPES[q.unitType])).length;
    const infantry = this.sim.squads.filter((s) => s.faction === this.faction && !s.destroyed && !isSiegeUnit(s.type)).length;
    // Kuşatma silahı ancak onu koruyacak piyade varken
    // Hafif top piyadeye eşlik eder: daha az koruyucuyla da çıkar
    const minInfantry = next === 'hafifTop' || next === 'sakaloz' ? 3 : MIN_INFANTRY_FOR_SIEGE;
    const r = f.resources;
    if (this.prioritizeSiege && siege === 0 && infantry >= MIN_INFANTRY_FOR_SIEGE && r.barut >= UNIT_TYPES.sahi.cost.barut * 2) next = 'sahi';
    if (isSiegeUnit(UNIT_TYPES[next]) && (siege >= MAX_SIEGE || infantry < minInfantry)) {
      const foot = this.buildOrder.filter((id) => !isSiegeUnit(UNIT_TYPES[id]));
      next = foot[built % foot.length];
    }
    if (pop + popCost(this.sim.unitTypes[next]) > this.sim.economy.popCap) return;
    const affordable = (id: UnitTypeId) => {
      const c = UNIT_TYPES[id].cost;
      return r.asker >= c.asker && r.akce >= c.akce && r.barut >= c.barut;
    };
    // Pazar: sıradaki birime asker ya da barut eksikse ve akçe artıyorsa, fiyat şişmeden bir parti al
    const want = UNIT_TYPES[next].cost;
    for (const g of ['barut', 'asker'] as const) {
      const maxPrice = r.akce >= TRADE_AI_RICH_AKCE ? TRADE_AI_RICH_MAX_PRICE : TRADE_AI_MAX_PRICE;
      if (r[g] >= want[g] || r.akce < want.akce + TRADE_LOT + TRADE_AI_RESERVE || f.tradePrice[g] > maxPrice) continue;
      this.issue({ kind: 'trade', faction: this.faction, good: g });
      return;
    }
    if (!affordable(next)) {
      // Sıradaki birime akçe / barut yetmiyor ama asker birikiyorsa: alınabilen en pahalı piyadeyi üret
      const alt = this.buildOrder
        .filter((id) => !isSiegeUnit(UNIT_TYPES[id]) && affordable(id))
        .sort((a, b) => UNIT_TYPES[b].cost.asker + UNIT_TYPES[b].cost.akce - (UNIT_TYPES[a].cost.asker + UNIT_TYPES[a].cost.akce))[0];
      if (!alt || r.asker < UNIT_TYPES[next].cost.asker * 2) return;
      next = alt;
    }
    this.issue({ kind: 'produce', faction: this.faction, unitType: next });
  }

  /** Sıradaki teknolojiyi, üretimi aksatmayacak kadar akçe varsa araştır. */
  private research() {
    const t = this.sim.tech.factions[this.faction];
    if (t.current !== null) return;
    const next = TECH_ORDER[this.faction].find((id) => !t.researched.has(id));
    if (!next) return;
    const cost = TECHS[next].cost;
    const r = this.sim.economy.factions[this.faction].resources;
    if (r.akce >= cost.akce + RESEARCH_RESERVE && r.barut >= cost.barut) this.issue({ kind: 'research', faction: this.faction, techId: next });
  }

  private centroid(s: Squad): [number, number] {
    const w = this.sim.world;
    let x = 0;
    let z = 0;
    let n = 0;
    for (const e of s.members) {
      if (!w.alive[e]) continue;
      x += w.posX[e];
      z += w.posZ[e];
      n++;
    }
    return [x / n, z / n];
  }

  private command() {
    this.cuts = supplyCuts(this.sim.territory, this.faction);
    this.reconnect = supplyLinks(this.sim.territory, this.faction);
    const terr = this.sim.territory;
    const counts = new Map<number, number>();
    for (const [sq, p] of this.assigned) {
      if (this.sim.squads[sq].destroyed) this.assigned.delete(sq);
      else counts.set(p, (counts.get(p) ?? 0) + 1);
    }

    const rally = this.updateRally();
    const own = this.ownSquads();
    const enemyBase = this.sim.base(1 - this.faction);
    const homeBase = this.sim.base(this.faction);
    const homeThreat = this.power(homeBase.x, homeBase.z, 1 - this.faction, HOME_THREAT_RADIUS) > 0;
    const assault =
      !rally && !homeThreat && this.sim.tick >= ASSAULT_AFTER && own.filter((s) => !isSiegeUnit(s.type)).length >= ASSAULT_MIN_SQUADS && this.totalPower(this.faction) >= this.totalPower(1 - this.faction) * ASSAULT_RATIO;
    for (const s of own) {
      if (isSiegeUnit(s.type)) {
        this.commandSiege(s);
        continue;
      }
      if (s.post >= 0) {
        this.commandPosted(s);
        continue;
      }
      if (s.siegeWall >= 0) continue; // kapıyı zorluyor
      const [cx, cz] = this.centroid(s);
      // Çatışmada üçte bire düşen takımı takviye için kurtar.
      if (!homeThreat && s.currentTarget >= 0 && Math.hypot(cx - homeBase.x, cz - homeBase.z) > 15) {
        const alive = s.members.filter(e => this.sim.world.alive[e]).length;
        if (alive * 3 <= s.type.size) {
          this.assigned.delete(s.id);
          this.issue({ kind: 'retreat', squadIds: [s.id] });
          continue;
        }
      }
      // Tehdit anında uzaktaki takımların ilk hedefi merkeze dönmek.
      if (homeThreat && Math.hypot(cx - homeBase.x, cz - homeBase.z) > 12) {
        this.assigned.delete(s.id);
        if (!s.moving || Math.hypot(s.goalX - homeBase.x, s.goalZ - homeBase.z) > 12) this.moveTo(s, homeBase);
        continue;
      }

      if (s.currentTarget >= 0 || s.attackTarget >= 0) continue; // çatışmada

      // Yakındaki düşmana saldır — ama bölgede düşman açıkça güçlüyse tek başına dalma, toplan
      const enemy = this.nearestEnemy(cx, cz);
      if (enemy && enemy.d < ENGAGE_RANGE) {
        const [ex, ez] = this.centroid(enemy.squad);
        if (this.power(ex, ez, this.faction) >= this.enemyPower(ex, ez) * ENGAGE_RATIO) {
          this.issue({ kind: 'attack', squadIds: [s.id], targetId: enemy.squad.id });
          continue;
        }
        if (this.fallBack(s, cx, cz)) continue;
      }

      // Açık üstünlük: savunulması gerekmeyen takımlar düşman merkezine yürür
      if (assault && !this.defending(s.id)) {
        this.assigned.delete(s.id);
        if (this.enterCity(s, enemyBase, cx, cz)) continue;
        if (this.reachable(enemyBase, cx, cz) && (!s.moving || Math.hypot(s.goalX - enemyBase.x, s.goalZ - enemyBase.z) > 12)) this.moveTo(s, enemyBase);
        continue;
      }

      // Geride kalan taraf: dalgaya katılmamış takımlar üs önünde toplanır
      if (rally && !this.wave.has(s.id)) {
        const [rx, rz] = this.rallyPoint();
        this.assigned.delete(s.id);
        if (Math.hypot(cx - rx, cz - rz) > RALLY_RADIUS * 0.6 && !s.moving) {
          const enemyBase = this.sim.base(1 - this.faction);
          this.issue({ kind: 'move', squadIds: [s.id], x: rx, z: rz, faceX: enemyBase.x - rx, faceZ: enemyBase.z - rz });
        }
        continue;
      }

      const current = this.assigned.get(s.id);
      if (current !== undefined) {
        const st = terr.state[current];
        const p = terr.points[current];
        const done = st.owner === this.faction && st.contested !== 1 - this.faction;
        const near = Math.hypot(cx - p.x, cz - p.z) < 5;
        // Yol kapandı (kapı kapandı): sura dayanıp beklemek yerine merdiven ya da başka hedef
        if (!done && !near && !this.reachable(p, cx, cz)) {
          if (this.enterCity(s, p, cx, cz)) continue;
          this.assigned.delete(s.id);
          counts.set(current, (counts.get(current) ?? 1) - 1);
        } else if (!done && (s.moving || near)) continue;
        else if (!done && !s.moving && !near) {
          this.moveTo(s, p);
          continue;
        } else if (this.assigned.has(s.id)) {
          this.assigned.delete(s.id);
          counts.set(current, (counts.get(current) ?? 1) - 1);
        }
      }

      const target = this.pickPoint(cx, cz, counts, s);
      if (target) {
        this.assigned.set(s.id, target.id);
        counts.set(target.id, (counts.get(target.id) ?? 0) + 1);
        if (!this.enterCity(s, target, cx, cz)) this.moveTo(s, target);
      }
    }
  }

  /** Takım, tehdit altındaki kendi noktamıza atanmış mı? */
  private defending(id: number): boolean {
    const p = this.assigned.get(id);
    if (p === undefined) return false;
    const st = this.sim.territory.state[p];
    return st.owner === this.faction && st.contested === 1 - this.faction;
  }

  /** Tarafın sahadaki toplam gücü (bozgundakiler hariç). */
  private totalPower(faction: number): number {
    return this.power(0, 0, faction, Infinity);
  }

  /** Toplanma yeri: ordugâhın 14 m önü. */
  private rallyPoint(): [number, number] {
    const b = this.sim.base(this.faction);
    const e = this.sim.base(1 - this.faction);
    const len = Math.hypot(e.x - b.x, e.z - b.z) || 1;
    return [b.x + ((e.x - b.x) / len) * 14, b.z + ((e.z - b.z) / len) * 14];
  }

  /**
   * Toplanma: güç oranı düşükse true. Üs önünde WAVE_SIZE takım birikince hepsi aynı hedefe birlikte çıkar.
   */
  private updateRally(): boolean {
    const tick = this.sim.tick;
    for (const [id, t] of this.wave) if (this.sim.squads[id].destroyed || tick - t > WAVE_TICKS) this.wave.delete(id);
    const rally = this.totalPower(this.faction) < this.totalPower(1 - this.faction) * RALLY_RATIO;
    if (!rally) {
      this.wave.clear();
      return false;
    }
    const [rx, rz] = this.rallyPoint();
    const gathered = this.ownSquads().filter((s) => {
      if (isSiegeUnit(s.type) || s.post >= 0 || this.wave.has(s.id)) return false;
      const [cx, cz] = this.centroid(s);
      return Math.hypot(cx - rx, cz - rz) < RALLY_RADIUS;
    });
    if (gathered.length < WAVE_SIZE) return true;
    const counts = new Map<number, number>();
    const target = this.pickPoint(rx, rz, counts, gathered.find((s) => !isMeleeUnit(s.type)));
    if (!target) return true;
    for (const s of gathered) {
      this.wave.set(s.id, tick);
      this.assigned.set(s.id, target.id);
      this.moveTo(s, target);
    }
    return true;
  }

  /** Nokta, takımın bulunduğu yerden yürüyerek ulaşılabilir mi (kapı kapalı, gedik yoksa şehir kapalıdır). */
  private reachable(p: StrategicPoint, x: number, z: number): boolean {
    const [px, pz] = nearestWalkable(this.sim.map, p.x, p.z);
    // Yeni cephelerde askerler bir yapının iki yanında durduğunda takımın
    // ortalaması yapının içine düşebilir. Başlangıç hücresini de yola taşı.
    if (this.sim.map.front) [x, z] = nearestWalkable(this.sim.map, x, z);
    return isReachable(this.sim.flow.get(Math.floor(px), Math.floor(pz)), this.sim.map, x, z);
  }

  /**
   * Kapalı şehre giriş: yakın dövüş takımı, kuleler susturulmuşsa kapıyı zorlar; değilse kulelerden uzak bir parçaya merdiven dayar.
   * Komut verildiyse true.
   */
  private enterCity(s: Squad, p: StrategicPoint, cx: number, cz: number): boolean {
    if (!isMeleeUnit(s.type) || this.reachable(p, cx, cz)) return false;
    // Aynı anda en fazla iki takım tırmanır / kapı zorlar
    const busy = this.ownSquads().filter((o) => o.id !== s.id && (o.postMode === 'ladder' || o.siegeWall === this.sim.rampart.gateId)).length;
    if (busy >= MAX_CLIMBERS) return false;
    const r = this.sim.rampart;
    const siege = this.sim.siege;
    const towers = siege.walls.filter((w) => w.feature.tower && w.feature.owner !== this.faction);
    const gate = r.gate();
    if (gate && !gate.feature.destroyed && towers.every((t) => t.feature.destroyed)) {
      this.issue({ kind: 'attackWall', squadIds: [s.id], wallId: gate.id });
      return true;
    }
    let best = -1;
    let bestScore = Infinity;
    for (const w of siege.walls) {
      const f = w.feature;
      if (!r.canPost(w.id) || f.tower) continue;
      const wx = (f.minX + f.maxX) / 2;
      const nearTower = towers.some((t) => !t.feature.destroyed && Math.max(t.feature.minX - f.maxX, f.minX - t.feature.maxX) < LADDER_TOWER_CLEARANCE);
      if (nearTower) continue;
      const score = Math.abs(wx - p.x) + Math.abs(wx - cx) * 0.5;
      if (score < bestScore) {
        bestScore = score;
        best = w.id;
      }
    }
    if (best < 0) return false;
    this.issue({ kind: 'mountWall', squadIds: [s.id], wallId: best });
    return true;
  }

  /** Mevzideki takım: tırmanış bitince şehre in; savunmadaki okçu tehdit kalmayınca surdan iner. */
  private commandPosted(s: Squad) {
    if (s.postPhase !== 'held') return;
    if (s.postMode === 'ladder') {
      const pid = this.assigned.get(s.id);
      const p = pid !== undefined ? this.sim.territory.points[pid] : this.sim.base(1 - this.faction);
      this.moveTo(s, p);
      return;
    }
    if (this.faction === 1 && this.wallThreat().n === 0) {
      // Tehdit geçti: sur üstündeki düşman tırmanıcı da yoksa in
      const climbers = this.sim.squads.some((o) => o.faction !== this.faction && !o.destroyed && o.post === s.post);
      if (!climbers) this.issue({ kind: 'move', squadIds: [s.id], x: s.goalX, z: s.goalZ + 4, faceX: 0, faceZ: -1 });
    }
  }

  /**
   * Kuşatma silahları: Osmanlı topu yeterince gedik açılana kadar düşman mahallelerinin önündeki suru döver;
   * sonra topçu desteği verir. Bizans mancınığı önce düşman toplarını, sonra en yakın düşmanı döver.
   */
  private commandSiege(s: Squad) {
    const [cx, cz] = this.centroid(s);
    // Karşı batarya: menzildeki düşman topu (Hafif Top, Mancınık) suru dövmekten önce gelir
    const battery = this.enemySiegeInRange(s, cx, cz);
    if (battery && s.attackTarget !== battery.id) {
      this.issue({ kind: 'attack', squadIds: [s.id], targetId: battery.id });
      return;
    }
    if (s.siegeWall >= 0 || s.attackTarget >= 0) return;
    const siege = this.sim.siege;
    const breaches = siege.walls.filter((w) => !w.feature.timber && !isLowWall(w.feature) && w.feature.destroyed).length;
    // Suru yalnız Şahi döver: Şakaloz'un sura etkisi az, sur dibinde Bizans topçusuna yem olur; o sahada piyadeye eşlik eder
    if (this.valley && this.faction === 0 && s.type.id === 'sahi' && breaches < WANTED_BREACHES) {
      // Hedef: sur arkasındaki, bizim olmayan noktaların önündeki parça
      const terr = this.sim.territory;
      const targets = terr.points.filter((p) => p.z > 100 && terr.state[p.id].owner !== this.faction);
      let best = -1;
      let bestScore = Infinity;
      for (const w of siege.walls) {
        // Kule ve kapılar (ana kapı, posterneler) gedik hedefi değil: kapı açıkken gülle boşa gider
        if (isLowWall(w.feature) || w.feature.destroyed || w.feature.tower || w.feature.gate) continue;
        const wx = (w.feature.minX + w.feature.maxX) / 2;
        const toPoint = Math.min(...targets.map((p) => Math.abs(p.x - wx)), 60);
        const score = toPoint + Math.hypot(wx - cx, 100 - cz) * 0.3;
        if (score < bestScore) {
          bestScore = score;
          best = w.id;
        }
      }
      if (best >= 0) {
        this.issue({ kind: 'attackWall', squadIds: [s.id], wallId: best });
        return;
      }
    }
    let target: Squad | null = null;
    let bestD = s.type.range;
    for (const o of this.sim.squads) {
      if (o.faction === this.faction || o.destroyed || !this.sim.tactics.sees(this.faction, o)) continue;
      const [ox, oz] = this.centroid(o);
      // Düşman kuşatma silahlarına öncelik
      const d = Math.hypot(ox - cx, oz - cz) - (isSiegeUnit(o.type) ? 25 : 0);
      if (d < bestD) {
        bestD = d;
        target = o;
      }
    }
    if (target) {
      this.issue({ kind: 'attack', squadIds: [s.id], targetId: target.id });
      return;
    }
    // Hafif top: çatışmadaki en yakın dost piyadenin ~18 m gerisine geç (hücumu yaklaşırken kır)
    if (s.type.id === 'hafifTop' || s.type.id === 'sakaloz') {
      let ally: Squad | null = null;
      let allyD = 60;
      for (const o of this.ownSquads()) {
        if (o.id === s.id || isSiegeUnit(o.type) || o.currentTarget < 0) continue;
        const [ox, oz] = this.centroid(o);
        const d = Math.hypot(ox - cx, oz - cz);
        if (d < allyD) {
          allyD = d;
          ally = o;
        }
      }
      if (ally) {
        const [ax, az] = this.centroid(ally);
        const [ex, ez] = this.centroid(this.sim.squads[ally.currentTarget]);
        const len = Math.hypot(ax - ex, az - ez) || 1;
        const gx = ax + ((ax - ex) / len) * 8;
        const gz = az + ((az - ez) / len) * 8;
        if (Math.hypot(gx - cx, gz - cz) > 6 && (!s.moving || Math.hypot(gx - s.goalX, gz - s.goalZ) > 8)) {
          this.issue({ kind: 'move', squadIds: [s.id], x: gx, z: gz, faceX: ex - gx, faceZ: ez - gz });
        }
        return;
      }
    }
    // Hedef yoksa: Bizans mancınığı surun arkasında, top ise en ileri dost noktanın gerisinde bekler
    if (s.moving) return;
    if (this.valley && this.faction === 1 && s.type.id === 'manganon') {
      const hx = 62 + ((s.id % 3) - 1) * 14;
      if (Math.hypot(cx - hx, cz - 108) > 6) this.issue({ kind: 'move', squadIds: [s.id], x: hx, z: 108, faceX: 0, faceZ: -1 });
      return;
    }
    const terr = this.sim.territory;
    const own = terr.points.filter((p) => terr.state[p.id].owner === this.faction && terr.state[p.id].connected);
    // Düşmana doğru yön: Osmanlı için +z, Bizans için −z
    const fwd = this.faction === 0 ? 1 : -1;
    const front = own.reduce((a, p) => ((p.z - a.z) * fwd > 0 ? p : a), own[0]);
    if (front && Math.hypot(cx - front.x, cz - (front.z - fwd * 10)) > 8) {
      this.issue({ kind: 'move', squadIds: [s.id], x: front.x, z: front.z - fwd * 10, faceX: 0, faceZ: fwd });
    }
  }

  private pickPoint(x: number, z: number, counts: Map<number, number>, squad?: Squad): StrategicPoint | null {
    const terr = this.sim.territory;
    let best: StrategicPoint | null = null;
    let bestScore = -Infinity;
    for (const p of terr.points) {
      if (p.baseOf !== undefined) continue;
      const st = terr.state[p.id];
      const threatened = st.owner === this.faction && (st.contested === 1 - this.faction || Math.abs(st.progress) < 100);
      if (st.owner === this.faction && !threatened) continue;
      // Menzilli takım kapalı şehre giremez (merdivenle yalnızca yakın dövüş piyadesi çıkar)
      if (squad && !this.reachable(p, x, z)) {
        if (!isMeleeUnit(squad.type)) continue;
        const climbers = this.ownSquads().filter((o) => o.postMode === 'ladder' || o.siegeWall === this.sim.rampart.gateId).length;
        if (climbers >= MAX_CLIMBERS) continue;
      }
      // İkmal hattını uzatan noktalar önce
      const linked = p.links.some((l) => terr.state[l].owner === this.faction && terr.state[l].connected);
      // Rakip zafer noktasında öndeyse sayaç bizden eriyor: zafer noktaları acil
      const urgent = p.kind === 'zafer' && terr.victoryPointsHeld(1 - this.faction) > terr.victoryPointsHeld(this.faction) ? 3 : 0;
      // Noktada bizden güçlü düşman varsa oraya tek tek yürüme
      const own = this.power(p.x, p.z, this.faction) + (counts.get(p.id) ?? 0) * 450;
      const enemy = this.enemyPower(p.x, p.z);
      const danger = enemy > own * ENGAGE_RATIO ? Math.min(6, (enemy - own) / 400) : 0;
      // Korumasız yan hatları dolaş, kendi kopan hattına öncelik ver.
      const flank = enemy === 0 ? Math.min(3, (this.cuts.get(p.id) ?? 0) * 1.5) : 0;
      const restore = Math.min(4, (this.reconnect.get(p.id) ?? 0) * 2);
      const score =
        POINT_VALUE[p.kind] + flank + restore + urgent - danger + (linked ? 1.5 : 0) + (threatened ? 2 : 0) - Math.hypot(p.x - x, p.z - z) / 25 - 1.5 * (counts.get(p.id) ?? 0);
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    return best;
  }

  /** Kuşatma silahının menzilindeki (en az menzilin ötesinde) en yakın düşman kuşatma silahı. */
  private enemySiegeInRange(s: Squad, cx: number, cz: number): Squad | null {
    const min = s.type.siege?.minRange ?? 0;
    let best: Squad | null = null;
    let bestD = Infinity;
    for (const o of this.sim.squads) {
      if (o.faction === this.faction || o.destroyed || !this.sim.tactics.sees(this.faction, o) || !isSiegeUnit(o.type)) continue;
      const [ox, oz] = this.centroid(o);
      const d = Math.hypot(ox - cx, oz - cz);
      if (d <= s.type.range && d >= min && d < bestD) {
        bestD = d;
        best = o;
      }
    }
    return best;
  }

  /** Bölgedeki düşman gücü: askerler, merkez ve ayakta kalan kuleler. */
  private enemyPower(x: number, z: number): number {
    const b = this.sim.base(1 - this.faction);
    let guard = Math.hypot(b.x - x, b.z - z) < BASE_GARRISON_RANGE ? GARRISON_POWER : 0;
    for (const g of this.sim.defense.garrisons) {
      if (g.wallId < 0 || g.faction === this.faction || !this.sim.defense.isActive(g)) continue;
      if (Math.hypot(g.x - x, g.z - z) <= g.range) guard += GARRISON_POWER / 4;
    }
    return this.power(x, z, 1 - this.faction) + guard;
  }

  /** Bölgedeki (POWER_RADIUS) bir tarafın gücü: yaşayan askerlerin maliyet değeri toplamı. */
  private power(x: number, z: number, faction: number, radius = POWER_RADIUS): number {
    const w = this.sim.world;
    let p = 0;
    for (const o of this.sim.squads) {
      if (o.faction !== faction || o.destroyed || !this.sim.tactics.sees(this.faction, o) || o.moraleState === 'bozgun') continue;
      const per = (o.type.cost.asker + o.type.cost.akce * 1.5) / o.type.size;
      for (const e of o.members) {
        if (w.alive[e] && Math.hypot(w.posX[e] - x, w.posZ[e] - z) < radius) p += per;
      }
    }
    return p;
  }

  /** Geri çekil: en yakın bağlantılı dost noktaya (takviye ve toplanma yeri). */
  private fallBack(s: Squad, cx: number, cz: number): boolean {
    const terr = this.sim.territory;
    let best: StrategicPoint | null = null;
    let bestD = Infinity;
    for (const p of terr.points) {
      const st = terr.state[p.id];
      if (st.owner !== this.faction || !st.connected) continue;
      const d = Math.hypot(p.x - cx, p.z - cz);
      if (d > 6 && d < bestD) {
        bestD = d;
        best = p;
      }
    }
    if (!best || s.moving) return !!best;
    this.assigned.delete(s.id);
    this.moveTo(s, best);
    return true;
  }

  private nearestEnemy(x: number, z: number): { squad: Squad; d: number } | null {
    const w = this.sim.world;
    let best: { squad: Squad; d: number } | null = null;
    for (const o of this.sim.squads) {
      if (o.faction === this.faction || o.destroyed || !this.sim.tactics.sees(this.faction, o)) continue;
      for (const e of o.members) {
        if (!w.alive[e]) continue;
        const d = Math.hypot(w.posX[e] - x, w.posZ[e] - z);
        if (!best || d < best.d) best = { squad: o, d };
      }
    }
    return best;
  }

  private moveTo(s: Squad, p: StrategicPoint) {
    const enemyBase = this.sim.base(1 - this.faction);
    // Karşılıklı cephelerde aynı sıradaki takım karşı kanattan yaklaşır.
    const index = this.sim.map.front
      ? this.sim.squads.filter(o => o.id < s.id && o.faction === this.faction).length
      : s.id;
    const off = (index % 3 - 1) * 3 * (this.sim.map.front && this.faction === 1 ? -1 : 1);
    this.issue({ kind: 'move', squadIds: [s.id], x: p.x + off, z: p.z, faceX: enemyBase.x - p.x, faceZ: enemyBase.z - p.z });
  }
}
