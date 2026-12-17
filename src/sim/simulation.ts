import { Commander } from './commanders';
import { rosterFor, validateBalance, type Balance } from './content/balance';
import type { Command, StampedCommand } from './commands';
import { squadPop, isMeleeUnit, isSiegeUnit, type UnitType, type UnitTypeId } from './content/units';
import { World } from './ecs/world';
import type { DomainEvent } from './events';
import { cloneMapState, Cover, coverAgainst, type GameMap } from './map';
import { FlowFieldCache, nearestWalkable } from './nav/flowfield';
import type { CommandSource, DomainEventSink } from './ports';
import { Rng } from './rng';
import { earnExperience, veteranRank, formationOffset, type Squad } from './squad';
import { CombatSystem, squadDistance } from './systems/combat';
import { DefenseSystem } from './systems/defense';
import { isLowWall, isHouse } from './map';
import { Tactics } from './tactics';
import { EconomySystem, TRADE_LOT } from './systems/economy';
import { MeleeSystem } from './systems/melee';
import { MoraleSystem } from './systems/morale';
import { RampartSystem, type SquadOrders } from './systems/rampart';
import { SiegeSystem } from './systems/siege';
import { TerritorySystem } from './systems/territory';
import { HeadquartersSystem } from './systems/headquarters';
import { TechSystem } from './systems/tech';
import { hasClearLine, MovementSystem } from './systems/movement';

export const TICK_RATE = 20;
export const TICK_DT = 1 / TICK_RATE;
const APPROACH_REPATH_TICKS = 20;
/** Menzilde durmuş takım, hedefe uzaklığı menzilin bu oranını aşınca yeniden ilerler. */
const RESUME_FRACTION = 0.98;
/** Yürürken hedef noktası bundan az kaydıysa emir yenilenmez (m). */
const REPATH_MIN_SHIFT = 3;
const COVER_SEARCH_RADIUS = 2;
const REINFORCE_TICKS = 60; // asker başına 3 sn
const REINFORCE_RADIUS = 14;
const REINFORCE_QUIET_TICKS = 100; // son 5 sn ateş altında kalmamış olmalı
const IMHA_GRACE_TICKS = 20 * 45;
/** Üste iyileşme: her saniye azami canın %5'i, üsse bu uzaklıkta. */
const HEAL_EVERY = 20;
const HEAL_FRACTION = 0.05;
export const HEAL_RADIUS = 16;

/**
 * Domain çekirdeği. Yalnızca komutlardan durum üretir; Three.js'i, DOM'u, saati bilmez.
 * Aynı harita + aynı tohum + aynı komut dizisi = aynı durum (stateHash ile doğrulanır).
 */
/** Yerine bu kadar yaklaşıp durmuş asker yerleşmiş sayılır (m); hareket sistemiyle aynı. */
import { SETTLE_RADIUS, STUCK_RADIUS } from './systems/movement';

/** Toplanma noktası üssün bu kadar yakınına konursa kalkar (m). */
export const RALLY_CLEAR_RADIUS = 6;

export class Simulation {
  readonly tactics: Tactics;
  tick = 0;
  readonly world: World;
  readonly squads: Squad[] = [];
  readonly flow: FlowFieldCache;
  readonly combat: CombatSystem;
  readonly territory: TerritorySystem;
  readonly economy: EconomySystem;
  readonly melee: MeleeSystem;
  readonly siege: SiegeSystem;
  readonly defense: DefenseSystem;
  readonly rampart: RampartSystem;
  readonly hq: HeadquartersSystem;
  /** Taraf başına toplanma noktası (yoksa null): yeni üretilen takımlar buraya yürür. */
  readonly rally: ({ x: number; z: number } | null)[] = [null, null];
  readonly tech: TechSystem;
  /** Simülasyonun kendi harita kopyası (sur yıkılınca değişir). */
  readonly map: GameMap;
  /** Kazanan taraf (−1 = sürüyor). */
  readonly commanders = [new Commander(), new Commander()];
  winner = -1;
  private readonly rng: Rng;
  private readonly movement: MovementSystem;
  private readonly morale: MoraleSystem;
  private pending: DomainEvent[] = [];
  /** Tarafın sahada takımı ya da kuyrukta üretimi olduğu son tick (imha kontrolü). */
  private lastAlive = [0, 0];

  constructor(
    sourceMap: GameMap,
    private readonly commands: CommandSource,
    private readonly events: DomainEventSink,
    capacity = 2048,
    seed = 1453,
  ) {
    const map = cloneMapState(sourceMap);
    this.map = map;
    this.tactics = new Tactics(map);
    this.world = new World(capacity);
    this.flow = new FlowFieldCache(map);
    this.movement = new MovementSystem(map, capacity);
    this.rng = new Rng(seed);
    this.combat = new CombatSystem(map, this.rng);
    this.territory = new TerritorySystem(map);
    this.economy = new EconomySystem(map);
    this.melee = new MeleeSystem(this.rng, map.width, map.depth, capacity);
    this.morale = new MoraleSystem(map);
    this.siege = new SiegeSystem(map, this.rng, () => this.onMapChanged());
    this.defense = new DefenseSystem(map, this.siege, this.rng);
    this.rampart = new RampartSystem(map, this.siege, () => this.onMapChanged());
    this.hq = new HeadquartersSystem(map);
    this.tech = new TechSystem();
    this.movement.topAt = (x, z) => this.rampart.walkwayAt(x, z);
    this.combat.losSkip = id => id < 0 ? 0 : isHouse(this.siege.walls[id].feature) ? 8 : 3;
    this.combat.sees = this.defense.sees = (side, target) => this.tactics.sees(side, target);
    this.combat.abandon = (s, x, z) => this.tactics.abandon(s, x, z);
    this.combat.wallCover = (id, fx, fz, onWall) => this.rampart.wallCover(id, fx, fz, onWall);
    this.siege.onSplash = (faction, x, z, dmg, tick, events) => {
      const enemy = 1 - faction;
      this.hq.splashDamage(enemy, x, z, dmg, tick, events);
    };
    this.combat.onKill = (deadFaction, tick, events) => {
      const killer = 1 - deadFaction;
      const loot = { asker: 4, akce: 1.5, barut: 0.2 };
      for (const key of ['asker', 'akce', 'barut'] as const)
        loot[key] = this.economy.credit(killer, key, loot[key]);
      events.push({ kind: 'Yagma', tick, faction: killer, ...loot });
    };
    this.combat.commandMul = (a,b,f) => this.commanders[a.faction].combatFactor(this,b,f,false);
    this.melee.commandMul = (a,b,f) => this.commanders[a.faction].combatFactor(this,b,f,true);
    this.combat.damageMul = (faction, unitTypeId) => this.tech.damageMul(faction, unitTypeId as UnitTypeId) * (this.commanders[faction].active('volley', this.tick) ? 1.18 : 1);
    this.economy.buildMul = (faction) => this.tech.buildSpeedMul(faction) * (this.commanders[faction].active('arsenal', this.tick) ? 1.35 : 1);
    this.siege.rangeBonus = (faction) => this.tech.siegeRangeBonus(faction) + (this.commanders[faction].unlocked.has('engineers') ? 3 : 0) + (this.commanders[faction].active('navy',this.tick) ? 6 : 0);
    this.siege.splashMul = (faction) => this.tech.siegeSplashMul(faction) * (this.commanders[faction].active('barrage',this.tick)?1.25:1) * (this.commanders[faction].active('fire',this.tick)?1.2:1) * (this.commanders[faction].unlocked.has('gunnery') ? 1.08 : 1) * (this.commanders[faction].active('bombard', this.tick) ? 1.2 : 1);
  }

  /** Sur sisteminin takım hareketleri için kullandığı emirler. */
  private readonly orders: SquadOrders = {
    orderMove: (s, x, z, fx, fz) => this.orderMove(s, x, z, fx, fz),
    centroid: (s) => this.centroid(s),
    kill: (s, e) => this.combat.kill(this.world, s, e, this.tick + 1, this.pending),
  };

  /** Sur yıkıldı: yol alanları geçersiz, yürüyen takımlar yeni yoldan gitsin. */
  private onMapChanged() {
    this.flow.clear();
  }

  /** Bir tarafın üs noktası. */
  base(faction: number) {
    return this.map.points.find((p) => p.baseOf === faction)!;
  }

  balance: Balance = {};
  get unitTypes() { return this.economy.unitTypes; }

  setBalance(raw: Balance) {
    this.balance = validateBalance(raw);
    this.economy.unitTypes = rosterFor(this.balance);
  }

  /** Üretilen takım üssün önünde doğar ve biraz ileri yürür. */
  spawnProduced = (faction: number, typeId: UnitTypeId, type: UnitType): Squad => {
    const base = this.base(faction);
    const dirZ = faction === 0 ? 1 : -1;
    const count = this.squads.filter((s) => s.faction === faction).length;
    const sameType = this.squads.filter((s) => s.faction === faction && s.type.id === typeId).length;
    const name = `${sameType + 1}. ${type.name}`;
    // Vadide Osmanlı'nın çıkış alanı daha ileride. Alan ya da merkez tehdit altındaysa takım üsse yakın çıkar.
    const exit = base.forwardExit;
    const forward = exit && !this.squads.some((s) =>
      s.faction !== faction && !s.destroyed && s.members.some((e) => this.world.alive[e] &&
        (Math.hypot(this.world.posX[e] - exit.x, this.world.posZ[e] - exit.z) < 12 ||
         Math.hypot(this.world.posX[e] - base.x, this.world.posZ[e] - base.z) < 20)));
    const x = forward ? exit.x : base.x;
    const z = forward ? exit.z : base.z + dirZ * 3;
    const squad = this.addSquad(typeId, name, x, z, 0, dirZ, type);
    squad.homeX = base.x;
    squad.homeZ = base.z;
    const side = ((count % 3) - 1) * 7;
    const rally = this.rally[faction];
    if (rally) {
      // Toplanma noktasına yürü; ardışık takımlar yan yana dizilir, yüz üsten uzağa
      let fx = rally.x - base.x;
      let fz = rally.z - base.z;
      const len = Math.hypot(fx, fz) || 1;
      fx /= len;
      fz /= len;
      this.orderMove(squad, rally.x - fz * side, rally.z + fx * side, fx, fz);
    } else {
      this.orderMove(squad, x + (this.map.front ? side * dirZ : side), z + dirZ * (forward ? 2 : 9), 0, dirZ);
    }
    return squad;
  };

  addSquad(typeId: UnitTypeId, name: string, rawX: number, rawZ: number, faceX = 0, faceZ = 1, type = this.unitTypes[typeId]): Squad {
    const [x, z] = nearestWalkable(this.map, rawX, rawZ);
    const len = Math.hypot(faceX, faceZ) || 1;
    const squad: Squad = {
      id: this.squads.length,
      name,
      faction: type.faction,
      members: [],
      goalX: x,
      goalZ: z,
      faceX: faceX / len,
      faceZ: faceZ / len,
      slotX: [],
      slotZ: [],
      moving: false,
      flowCellX: Math.floor(x),
      flowCellZ: Math.floor(z),
      type,
      homeX: x,
      homeZ: z,
      morale: 100,
      experience: 0,
      lastEngagedTick: -1000,
      moraleState: 'normal',
      lastSuppressedTick: -1000,
      attackTarget: -1,
      siegeWall: -1,
      post: -1,
      postMode: 'none',
      postPhase: 'approach',
      postTimer: 0,
      rangeMul: 1,
      currentTarget: -1,
      speedMul: 1,
      destroyed: false,
      reinforcing: false,
      reinforceTimer: 0,
      retreating: false,
      disengaging: false,
      holdGround: false,
    };
    this.squads.push(squad);
    this.computeSlots(squad, type.size);
    const hp = type.hp * this.tech.hpMul(type.faction, typeId);
    for (let i = 0; i < type.size; i++) {
      const e = this.world.spawn(squad.slotX[i], squad.slotZ[i], type.faction, squad.id, i, hp);
      // Okçular dağınık ateş etsin diye başlangıç gecikmesi
      this.world.cooldown[e] = type.salvo ? 0 : this.rng.int(0, type.cooldown);
      squad.members.push(e);
    }
    return squad;
  }

  step(): void {
    const t = this.tick + 1;
    this.tactics.update(this, t);
    for (const cmd of this.commands.drain(t)) this.apply(cmd, t);

    const w = this.world;
    w.prevX.set(w.posX);
    w.prevZ.set(w.posZ);

    if (this.winner < 0) {
      this.updateApproach(t);
      this.melee.acquire(w, this.squads, t);
      for (const s of this.squads) {
        if(!s.type.siege && this.canCommand(s)){
          const c=this.commanders[s.faction];
          if(c.unlocked.has('march'))s.speedMul*=1.08;
          if(c.active('assault',t))s.speedMul*=1.2;
        }
        if (!s.type.siege && this.canCommand(s) && this.commanders[s.faction].active('advance', t)) s.speedMul *= 1.25;
      }
      this.movement.update(w, this.squads, this.flow, TICK_DT);
      this.melee.strike(w, this.squads, t, this.pending, (sq, e) => this.combat.kill(w, sq, e, t, this.pending));
      this.defense.update(w, this.squads, t, this.combat);
      this.combat.update(w, this.squads, t, this.pending);
      this.siege.update(w, this.squads, t, this.pending, (sq, e) => this.combat.kill(w, sq, e, t, this.pending));
      this.rampart.update(w, this.squads, t, this.pending, this.orders);
      for (const s of this.morale.update(w, this.squads, t, this.pending)) this.retreat(s);
      this.checkArrivals(t);
      this.territory.update(w, this.squads, t, this.pending);
      this.economy.update(w, this.squads, this.territory, this.hq, t, this.pending, this.spawnProduced);
      const wallMul = this.tech.wallHpMul();
      this.tech.update(t, this.pending);
      if (this.tech.wallHpMul() !== wallMul) {
        const k = this.tech.wallHpMul() / wallMul;
        for (const wall of this.siege.walls) {
          if (wall.feature.timber || isLowWall(wall.feature) || isHouse(wall.feature)) continue;
          wall.maxHp *= k;
          if (wall.hp > 0) wall.hp *= k;
        }
      }
      this.updateReinforcements(t);
      this.healAtBase(t);
      this.hq.update(w, this.squads, t, this.pending, (sq, e) => this.combat.kill(w, sq, e, t, this.pending));
      this.checkVictory(t);
    }

    this.tick = t;
    // Domain event'ler tick sonunda toplu yayınlanır
    const out = this.pending;
    if (this.winner < 0) this.commanders.forEach((c,f) => c.update(this,f,out));
    this.pending = [];
    for (const e of out) {
      if (e.kind === 'MenzilliAtes' || e.kind === 'TopAtesi' || e.kind === 'TakimHucumEtti') {
        this.squads[e.squadId].lastEngagedTick = t;
      }
      this.events.publish(e);
    }
    if (t % TICK_RATE === 0 && this.winner < 0) {
      for (const s of this.squads) {
        if (this.canCommand(s) && t - Math.max(s.lastSuppressedTick, s.lastEngagedTick) < TICK_RATE) {
          earnExperience(s, 1);
        }
      }
    }
  }

  /** Oyuncu komut verebilir mi? (bozgundaki ve yok olmuş takımlar dinlemez) */
  canCommand(squad: Squad): boolean {
    return !squad.destroyed && squad.moraleState !== 'bozgun' && !squad.retreating;
  }

  private apply(cmd: Command, tick: number) {
    if (cmd.kind === 'commander') {
      if (cmd.faction === 0 || cmd.faction === 1) this.commanders[cmd.faction].order(this, cmd);
      return;
    }
    if (cmd.kind === 'produce') {
      const reason = this.economy.produce(this.world, this.squads, cmd.faction, cmd.unitType);
      if (reason) this.pending.push({ kind: 'UretimReddedildi', tick, faction: cmd.faction, unitType: cmd.unitType, reason });
      else this.pending.push({ kind: 'UretimBasladi', tick, faction: cmd.faction, unitType: cmd.unitType });
      return;
    }
    if (cmd.kind === 'rally') {
      if (cmd.faction !== 0 && cmd.faction !== 1) return;
      const base = this.base(cmd.faction);
      if (cmd.clear || !Number.isFinite(cmd.x) || !Number.isFinite(cmd.z) || Math.hypot(cmd.x - base.x, cmd.z - base.z) < RALLY_CLEAR_RADIUS) {
        this.rally[cmd.faction] = null;
        return;
      }
      const x = Math.min(this.map.width - 1, Math.max(1, cmd.x));
      const z = Math.min(this.map.depth - 1, Math.max(1, cmd.z));
      this.rally[cmd.faction] = { x, z };
      return;
    }
    if (cmd.kind === 'cancelProduce') {
      if (this.economy.cancel(cmd.faction, cmd.unitType)) {
        this.pending.push({ kind: 'UretimIptalEdildi', tick, faction: cmd.faction, unitType: cmd.unitType });
      }
      return;
    }
    if (cmd.kind === 'research') {
      const reason = this.tech.research(cmd.faction, cmd.techId, this.economy.factions[cmd.faction].resources);
      if (reason) this.pending.push({ kind: 'TeknolojReddedildi', tick, faction: cmd.faction, techId: cmd.techId, reason });
      else this.pending.push({ kind: 'TeknolojBasladi', tick, faction: cmd.faction, techId: cmd.techId });
      return;
    }
    if (cmd.kind === 'trade') {
      const r = this.economy.trade(cmd.faction, cmd.good);
      if ('reason' in r) this.pending.push({ kind: 'TicaretReddedildi', tick, faction: cmd.faction, good: cmd.good, reason: r.reason });
      else this.pending.push({ kind: 'TicaretYapildi', tick, faction: cmd.faction, good: cmd.good, akce: TRADE_LOT, got: r.got });
      return;
    }
    if (cmd.kind === 'gate') {
      const reason = this.rampart.setGate(this.world, cmd.faction, cmd.open, tick, this.pending, typeof cmd.wallId === 'number' ? cmd.wallId : undefined);
      if (reason) this.pending.push({ kind: 'SurEmriReddedildi', tick, squadId: -1, reason });
      return;
    }
    for (const id of cmd.squadIds) {
      const squad = this.squads[id];
      if (!squad || !this.canCommand(squad)) continue;
      if (cmd.kind === 'retreat') {
        squad.retreating = true;
        squad.reinforcing = false;
        this.retreat(squad);
        this.pending.push({ kind: 'TakimGeriCekiliyor', tick, squadId: id });
        continue;
      }
      if (cmd.kind !== 'reinforce') squad.siegeWall = -1;
      // Surda tutan takım bitişik parçaya sur üstünden yürür (inip yeniden çıkmaz)
      if (cmd.kind === 'mountWall' && squad.post >= 0 && squad.postPhase === 'held' && cmd.wallId !== squad.post && this.rampart.connectedOnTop(squad.post, cmd.wallId)) {
        const reason = this.rampart.repost(this.world, this.squads, squad, cmd.wallId);
        if (reason) this.pending.push({ kind: 'SurEmriReddedildi', tick, squadId: id, reason });
        continue;
      }
      if (cmd.kind === 'mountWall' && squad.post === cmd.wallId && squad.postPhase === 'held') continue;
      if (squad.post >= 0 && cmd.kind !== 'reinforce') this.leavePost(squad, cmd);
      if (cmd.kind === 'mountWall') {
        const reason = this.rampart.mount(this.squads, squad, cmd.wallId, this.orders);
        if (reason) this.pending.push({ kind: 'SurEmriReddedildi', tick, squadId: id, reason });
        continue;
      }
      if (cmd.kind === 'move') {
        squad.attackTarget = -1;
        squad.holdGround = false;
        // Dövüşteki takım hareket emriyle kopar: varana kadar yakın dövüşe girmez
        if (squad.members.some((e) => this.world.alive[e] && this.world.meleeTarget[e] >= 0)) {
          squad.disengaging = true;
          for (const e of squad.members) this.world.meleeTarget[e] = -1;
        }
        this.orderMove(squad, cmd.x, cmd.z, cmd.faceX, cmd.faceZ);
        this.pending.push({ kind: 'TakimEmirAldi', tick, squadId: id, x: squad.goalX, z: squad.goalZ });
      } else if (cmd.kind === 'reinforce') {
        const reason = this.reinforceBlocked(squad, tick);
        if (reason) this.pending.push({ kind: 'TakviyeReddedildi', tick, squadId: id, reason });
        else if (!squad.reinforcing) {
          squad.reinforcing = true;
          squad.reinforceTimer = REINFORCE_TICKS;
        }
      } else if (cmd.kind === 'attackWall') {
        if (!this.siege.isStanding(cmd.wallId)) continue;
        const target = this.siege.walls[cmd.wallId].feature;
        if (target.timber && target.owner === squad.faction) continue;
        const batter = isMeleeUnit(squad.type) && this.rampart.isGate(cmd.wallId);
        if (!isSiegeUnit(squad.type) && !batter) continue;
        squad.attackTarget = -1;
        squad.siegeWall = cmd.wallId;
        this.pending.push(batter ? { kind: 'KapiZorlaniyor', tick, squadId: id } : { kind: 'SurDovuluyor', tick, squadId: id, wallId: cmd.wallId });
        this.approachWall(squad, tick, true);
      } else if (cmd.kind === 'stop') {
        squad.attackTarget = -1;
        this.orderStop(squad);
        this.pending.push({ kind: 'TakimDurdu', tick, squadId: id });
      } else {
        const target = this.squads[cmd.targetId];
        if (!target || target.destroyed || target.faction === squad.faction || !this.tactics.sees(squad.faction, target)) continue;
        squad.attackTarget = target.id;
        squad.disengaging = false;
        squad.holdGround = false;
        this.pending.push({ kind: 'TakimSaldiriyor', tick, squadId: id, targetId: target.id });
        // Sur üstündeki menzilli takım yerinden ateş eder
        if (squad.post < 0) this.approach(squad, target, true);
      }
    }
  }

  /**
   * Mevzideki takıma yeni emir: sur üstünde tutan takım "dur" ile, menzilli takım "saldır" ile yerinde kalır;
   * diğer emirlerde askerler emrin gittiği taraftaki dibe iner.
   */
  private leavePost(squad: Squad, cmd: Command) {
    const held = squad.postPhase === 'held';
    if (cmd.kind === 'stop' && held) return;
    if (cmd.kind === 'attack' && held && !isMeleeUnit(squad.type)) return;
    let [tx, tz] = this.centroid(squad);
    if (cmd.kind === 'move') [tx, tz] = [cmd.x, cmd.z];
    else if (cmd.kind === 'attack' && this.squads[cmd.targetId]) [tx, tz] = this.centroid(this.squads[cmd.targetId]);
    else if (cmd.kind === 'mountWall' || cmd.kind === 'attackWall') {
      const w = this.siege.walls[cmd.wallId];
      if (w) {
        const inside = cmd.kind === 'mountWall' ? this.rampart.isInside(w, tx, tz) : false;
        [tx, tz] = this.rampart.footPoint(w, inside);
      }
    } else if (cmd.kind === 'stop' && squad.postMode === 'ladder') {
      // Tırmanış yarıda kesildi: merdivenden geri in
      const w = this.siege.walls[squad.post];
      [tx, tz] = this.rampart.footPoint(w, false);
    }
    this.rampart.leave(this.world, squad, tx, tz);
    if (cmd.kind === 'stop') this.orderStop(squad);
  }

  /** Kayıp tamamlanamıyorsa nedeni. */
  reinforceBlocked(squad: Squad, tick: number): string | null {
    const alive = this.aliveCount(squad);
    if (alive >= squad.type.size) return 'takım tam';
    const extra = squadPop(squad.type, alive + 1) - squadPop(squad.type, alive);
    if (this.economy.population(this.world, this.squads, squad.faction) + extra > this.economy.popCap) return 'nüfus sınırı';
    if (tick - squad.lastSuppressedTick < REINFORCE_QUIET_TICKS) return 'ateş altında';
    const [cx, cz] = this.centroid(squad);
    const inTerritory = this.map.points.some((p) => {
      const st = this.territory.state[p.id];
      return st.owner === squad.faction && st.connected && Math.hypot(p.x - cx, p.z - cz) < REINFORCE_RADIUS;
    });
    if (!inTerritory) return 'dost noktadan uzak';
    if (this.economy.factions[squad.faction].resources.asker < this.reinforceCost(squad)) return 'asker yetersiz';
    return null;
  }

  /** Bir askerin tamamlama maliyeti (asker kaynağı). */
  reinforceCost(squad: Squad): number {
    const fraction = veteranRank(squad) >= 2 ? 0.68 : 0.8;
    return Math.ceil((squad.type.cost.asker * fraction) / squad.type.size);
  }

  private updateReinforcements(tick: number) {
    for (const s of this.squads) {
      if (!s.reinforcing) continue;
      if (s.destroyed || s.moraleState === 'bozgun' || this.reinforceBlocked(s, tick)) {
        s.reinforcing = false;
        continue;
      }
      if (--s.reinforceTimer > 0) continue;
      s.reinforceTimer = REINFORCE_TICKS;
      this.economy.factions[s.faction].resources.asker -= this.reinforceCost(s);
      // Yeni asker takımın arkasında katılır
      const [cx, cz] = this.centroid(s);
      const [x, z] = nearestWalkable(this.map, cx - s.faceX * 3, cz - s.faceZ * 3);
      const reinforceHp = s.type.hp * this.tech.hpMul(s.faction, s.type.id as UnitTypeId);
      const e = this.world.spawn(x, z, s.faction, s.id, s.members.length, reinforceHp);
      s.members.push(e);
      this.computeSlots(s, this.aliveCount(s));
      this.assignSlots(s);
      this.pending.push({ kind: 'TakviyeGeldi', tick, squadId: s.id });
      if (this.aliveCount(s) >= s.type.size) s.reinforcing = false;
    }
  }

  /** Üs yakınında ateş altında olmayan takımın askerleri iyileşir (Company of Heroes'taki üste iyileşme). */
  private healAtBase(tick: number) {
    if (tick % HEAL_EVERY !== 0) return;
    for (const s of this.squads) {
      if (s.destroyed || tick - s.lastSuppressedTick < REINFORCE_QUIET_TICKS) continue;
      const b = this.base(s.faction);
      const [cx, cz] = this.centroid(s);
      if (Math.hypot(cx - b.x, cz - b.z) > HEAL_RADIUS) continue;
      const max = s.type.hp * this.tech.hpMul(s.faction, s.type.id as UnitTypeId);
      for (const e of s.members) {
        if (this.world.alive[e]) this.world.hp[e] = Math.min(max, this.world.hp[e] + max * HEAL_FRACTION);
      }
    }
  }

  /** Zafer sayacı sıfırlanan, merkezi yıkılan ya da hiç birliği kalmayan taraf kaybeder. */
  private checkVictory(tick: number) {
    for (let side = 0; side < 2; side++) {
      const other = 1 - side;
      if (this.hq.hp[side] <= 0) {
        this.winner = other;
        this.pending.push({ kind: 'MacBitti', tick, winner: other, reason: 'merkez' });
        return;
      }
      if (this.territory.victory[side] <= 0) {
        this.winner = other;
        this.pending.push({ kind: 'MacBitti', tick, winner: other, reason: 'zafer' });
        return;
      }
      const hasSquads = this.squads.some((s) => s.faction === side && !s.destroyed);
      const f = this.economy.factions[side];
      // İmha: sahada takımı, kuyrukta üretimi ve yeni birime parası olmayan taraf IMHA_GRACE_TICKS boyunca toparlanamazsa kaybeder
      const cheapest = Math.min(...Object.values(this.unitTypes).filter((u) => u.faction === side).map((u) => u.cost.asker));
      if (hasSquads || f.queue.length || f.resources.asker >= cheapest) this.lastAlive[side] = tick;
      if (tick - this.lastAlive[side] > IMHA_GRACE_TICKS) {
        this.winner = other;
        this.pending.push({ kind: 'MacBitti', tick, winner: other, reason: 'imha' });
        return;
      }
    }
  }

  /** Saldırı emri: menzil dışındaysa hedefe yaklaş, menzile girince dur ve ateş et. */
  private updateApproach(tick: number) {
    for (const s of this.squads) {
      if (s.post >= 0) continue; // sur sistemi yönetir
      if (s.siegeWall >= 0 && this.canCommand(s)) {
        this.approachWall(s, tick, false);
        continue;
      }
      if (s.attackTarget < 0 || !this.canCommand(s)) continue;
      const target = this.squads[s.attackTarget];
      if (target.destroyed || !this.tactics.sees(s.faction, target)) {
        s.attackTarget = -1;
        continue;
      }
      // Hedef bozguna uğradı: kovalama, olduğu yerde dur ve hedefe dönük kal (yakındaki savaşanlarla kendisi ilgilenir)
      if (target.moraleState === 'bozgun') {
        s.attackTarget = -1;
        if (s.moving) this.orderStop(s, target);
        continue;
      }
      // Topçu atışı merkezden merkeze ölçülür. Menzildeki emri yürüyüşe çevirmek kurulumu sıfırlar.
      if (isSiegeUnit(s.type)) {
        const [x, z] = this.centroid(s);
        const [tx, tz] = this.centroid(target);
        if (Math.hypot(tx - x, tz - z) <= this.stopRange(s)) {
          if (s.moving) this.orderStop(s, target);
        } else if (!s.moving || (tick + s.id) % APPROACH_REPATH_TICKS === 0) {
          this.approach(s, target);
        }
        continue;
      }
      const d = squadDistance(this.world, s, target);
      // Yakın dövüş takımı hedefe yaklaşınca askerler tek tek dövüşe girer; takım emri yenilenmez
      if (isMeleeUnit(s.type)) {
        if (d > 10 && (!s.moving || (tick + s.id) % APPROACH_REPATH_TICKS === 0)) this.approach(s, target);
        continue;
      }
      // Eşik aralığı: yürürken %85'te durur, durunca ancak gerçekten menzil dışına (%98) çıkarsa yeniden ilerler.
      // Tek eşik olunca dizilişin küçük kayması takımı dur-kalk döngüsüne sokuyordu (titreme).
      if (d <= s.type.range * holdFraction(s.type)) {
        if (s.moving) this.orderStop(s, target);
      } else if (s.moving ? (tick + s.id) % APPROACH_REPATH_TICKS === 0 : d > s.type.range * RESUME_FRACTION) {
        this.approach(s, target);
      }
    }
  }

  /** Kuşatma silahı sur parçasını menzile alacak yere gider; menzildeyse durur. */
  private approachWall(squad: Squad, tick: number, force: boolean) {
    const t = squad.type;
    if (!this.siege.isStanding(squad.siegeWall)) {
      squad.siegeWall = -1;
      return;
    }
    const wall = this.siege.walls[squad.siegeWall];
    if (!isSiegeUnit(t)) {
      // Kapıyı zorlayan piyade: kapının dış dibine yürü
      const [fx, fz] = this.rampart.footPoint(wall, false);
      const [cx, cz] = this.centroid(squad);
      if (force || (!squad.moving && Math.hypot(cx - fx, cz - fz) > 3)) {
        const dir = wall.feature.insideDir ?? 1;
        this.orderMove(squad, fx, fz + dir * 0.8, 0, dir);
      }
      return;
    }
    const [cx, cz] = this.centroid(squad);
    const [px, pz] = this.siege.wallPoint(wall, cx, cz);
    const d = Math.hypot(px - cx, pz - cz);
    if (d <= t.range * 0.95 && d >= t.siege.minRange) {
      if (squad.moving || force) this.orderStopFacing(squad, px, pz);
      return;
    }
    // Yerleşmiş top: atış menzili içinde kaldıkça kıpırdamaz (sınırda dur-kalk titremesi olmasın)
    if (!force && !squad.moving && d <= t.range * RESUME_FRACTION && d >= t.siege.minRange * 0.9) return;
    if (!force && squad.moving && (tick + squad.id) % APPROACH_REPATH_TICKS !== 0) return;
    // Surdan menzilin %75'i uzaklıkta, takımın bulunduğu taraftaki noktaya git
    const len = d || 1;
    const k = t.range * 0.75;
    const gx = px + ((cx - px) / len) * k;
    const gz = pz + ((cz - pz) / len) * k;
    if (!force && squad.moving && Math.hypot(gx - squad.goalX, gz - squad.goalZ) < REPATH_MIN_SHIFT) return;
    this.orderMove(squad, gx, gz, px - cx, pz - cz);
  }

  private orderStopFacing(squad: Squad, x: number, z: number) {
    const [cx, cz] = this.centroid(squad);
    const len = Math.hypot(x - cx, z - cz) || 1;
    squad.faceX = (x - cx) / len;
    squad.faceZ = (z - cz) / len;
    this.orderStop(squad);
  }

  // Yeni emirde tam menzili kullan. Takipte diziliş kaymalarına karşı küçük bir pay bırak.
  private stopRange(squad: Squad, force = false) {
    return this.siege.effectiveRange(squad) * (squad.moving && !force ? 0.96 : 1);
  }

  private approach(squad: Squad, target: Squad, force = false) {
    const [cx, cz] = this.centroid(squad);
    const [tx, tz] = this.centroid(target);
    const d = Math.hypot(tx - cx, tz - cz);
    const inRange = isSiegeUnit(squad.type) ? this.stopRange(squad, force) : squad.type.range * holdFraction(squad.type);
    if (d <= inRange) {
      this.orderStop(squad, target);
      return;
    }
    // Hedefe doğru, menzilin biraz içinde bir noktaya yürü (top ve mancınık menzil üstünlüğünü korumak için sınıra yakın durur)
    const stopAt = squad.type.range * (isLongGun(squad.type) ? 0.88 : 0.75);
    const k = (d - stopAt) / d;
    const gx = cx + (tx - cx) * k;
    const gz = cz + (tz - cz) * k;
    // Hedef pek kımıldamadıysa yerleri yeniden dağıtma: askerler yer değiştirip ileri-geri gitmesin
    if (squad.moving && Math.hypot(gx - squad.goalX, gz - squad.goalZ) < REPATH_MIN_SHIFT) return;
    this.orderMove(squad, gx, gz, tx - cx, tz - cz);
  }

  private retreat(squad: Squad) {
    squad.attackTarget = -1;
    squad.currentTarget = -1;
    squad.siegeWall = -1;
    if (squad.post >= 0) this.rampart.leave(this.world, squad, squad.homeX, squad.homeZ);
    const [cx, cz] = this.centroid(squad);
    this.orderMove(squad, squad.homeX, squad.homeZ, squad.homeX - cx, squad.homeZ - cz);
  }

  centroid(squad: Squad): [number, number] {
    let sx = 0;
    let sz = 0;
    let n = 0;
    for (const e of squad.members) {
      if (!this.world.alive[e]) continue;
      sx += this.world.posX[e];
      sz += this.world.posZ[e];
      n++;
    }
    return n ? [sx / n, sz / n] : [squad.goalX, squad.goalZ];
  }

  private aliveCount(squad: Squad): number {
    let n = 0;
    for (const e of squad.members) if (this.world.alive[e]) n++;
    return n;
  }

  private orderMove(squad: Squad, x: number, z: number, faceX: number, faceZ: number) {
    const [gx, gz] = nearestWalkable(this.map, x, z);
    let fx = faceX;
    let fz = faceZ;
    let len = Math.hypot(fx, fz);
    if (len < 1e-6) {
      const [cx, cz] = this.centroid(squad);
      fx = gx - cx;
      fz = gz - cz;
      len = Math.hypot(fx, fz);
    }
    if (len < 1e-6) {
      fx = squad.faceX;
      fz = squad.faceZ;
      len = Math.hypot(fx, fz) || 1;
    }
    squad.goalX = gx;
    squad.goalZ = gz;
    squad.faceX = fx / len;
    squad.faceZ = fz / len;
    squad.flowCellX = Math.floor(gx);
    squad.flowCellZ = Math.floor(gz);
    squad.moving = true;
    this.computeSlots(squad, this.aliveCount(squad));
    this.assignSlots(squad);
  }

  private orderStop(squad: Squad, faceToward?: Squad) {
    const [cx, cz] = this.centroid(squad);
    const [gx, gz] = nearestWalkable(this.map, cx, cz);
    if (faceToward) {
      const [tx, tz] = this.centroid(faceToward);
      const len = Math.hypot(tx - cx, tz - cz) || 1;
      squad.faceX = (tx - cx) / len;
      squad.faceZ = (tz - cz) / len;
    }
    squad.goalX = gx;
    squad.goalZ = gz;
    squad.flowCellX = Math.floor(gx);
    squad.flowCellZ = Math.floor(gz);
    squad.moving = false;
    this.computeSlots(squad, this.aliveCount(squad));
    this.assignSlots(squad);
  }

  /**
   * Formasyon slotlarını hedef ve yöne göre dünya koordinatına çevirir.
   * Her slot, çevresindeki 2 m içinde ileri yöne karşı örtü veren bir hücre varsa oraya kayar.
   */
  private computeSlots(squad: Squad, size: number) {
    const n = Math.max(1, size);
    const fx = squad.faceX;
    const fz = squad.faceZ;
    const rx = -fz;
    const rz = fx;
    // Başka takımların yerleri dolu sayılır: iki takım aynı örtü hücresine askerini yollamasın
    const used = new Set<number>();
    for (const o of this.squads) {
      if (o === squad || o.destroyed) continue;
      for (let i = 0; i < o.slotX.length; i++) {
        if (Math.abs(o.slotX[i] - squad.goalX) > 12 || Math.abs(o.slotZ[i] - squad.goalZ) > 12) continue;
        used.add(Math.floor(o.slotZ[i]) * this.map.width + Math.floor(o.slotX[i]));
      }
    }
    squad.slotX = [];
    squad.slotZ = [];
    for (let i = 0; i < n; i++) {
      const [right, back] = formationOffset(i, n);
      let sx = squad.goalX + rx * right - fx * back;
      let sz = squad.goalZ + rz * right - fz * back;
      [sx, sz] = nearestWalkable(this.map, sx, sz);
      if (!hasClearLine(this.map, squad.goalX, squad.goalZ, sx, sz)) {
        sx = squad.goalX;
        sz = squad.goalZ;
      }
      [sx, sz] = this.seekCover(sx, sz, fx, fz, used);
      used.add(Math.floor(sz) * this.map.width + Math.floor(sx));
      squad.slotX.push(sx);
      squad.slotZ.push(sz);
    }
  }

  private seekCover(x: number, z: number, fx: number, fz: number, used: Set<number>): [number, number] {
    const map = this.map;
    const gx = Math.floor(x);
    const gz = Math.floor(z);
    let bestScore = coverAgainst(map, x, z, x + fx * 20, z + fz * 20) * 2;
    if (used.has(gz * map.width + gx)) bestScore = -1;
    let best: [number, number] = [x, z];
    for (let oz = -COVER_SEARCH_RADIUS; oz <= COVER_SEARCH_RADIUS; oz++) {
      for (let ox = -COVER_SEARCH_RADIUS; ox <= COVER_SEARCH_RADIUS; ox++) {
        const cx = gx + ox;
        const cz = gz + oz;
        if (cx < 0 || cz < 0 || cx >= map.width || cz >= map.depth) continue;
        const idx = cz * map.width + cx;
        if (map.blocked[idx] || used.has(idx)) continue;
        const px = cx + 0.5;
        const pz = cz + 0.5;
        const c = coverAgainst(map, px, pz, px + fx * 20, pz + fz * 20);
        if (c === Cover.Yok) continue;
        const score = c * 2 - Math.hypot(ox, oz) * 0.3;
        if (score > bestScore && hasClearLine(map, x, z, px, pz)) {
          bestScore = score;
          best = [px, pz];
        }
      }
    }
    return best;
  }

  /** Açgözlü atama: her slota en yakın boştaki asker (kesişmeleri azaltır). */
  private assignSlots(squad: Squad) {
    const free = squad.members.filter((e) => this.world.alive[e]);
    for (let i = 0; i < squad.slotX.length && free.length; i++) {
      let best = 0;
      let bestD = Infinity;
      for (let k = 0; k < free.length; k++) {
        const e = free[k];
        const d = (this.world.posX[e] - squad.slotX[i]) ** 2 + (this.world.posZ[e] - squad.slotZ[i]) ** 2;
        if (d < bestD) {
          bestD = d;
          best = k;
        }
      }
      this.world.slot[free[best]] = i;
      free.splice(best, 1);
    }
  }

  private checkArrivals(tick: number) {
    for (const squad of this.squads) {
      // Kopan takım durunca (vardı, durduruldu) yerini korur: yeni emre kadar kendiliğinden hücuma kalkmaz
      if (squad.disengaging && (!squad.moving || squad.destroyed)) {
        squad.disengaging = false;
        squad.holdGround = true;
      }
      // Geri çekilen takım durduysa (vardı ya da yol kapandı) yeniden emir dinler
      if (squad.retreating && (!squad.moving || squad.destroyed)) {
        squad.retreating = false;
        if (!squad.destroyed) this.pending.push({ kind: 'TakimUsseVardi', tick, squadId: squad.id });
      }
      if (!squad.moving || squad.destroyed) continue;
      if (squad.post >= 0 && squad.postPhase !== 'approach') continue;
      let arrived = true;
      for (const e of squad.members) {
        if (!this.world.alive[e]) continue;
        const s = this.world.slot[e];
        const d = Math.hypot(this.world.posX[e] - squad.slotX[s], this.world.posZ[e] - squad.slotZ[s]);
        // Yerine yakın ve durmuş (itildiği için yerleşmiş) asker de varmış sayılır
        const settled =
          (d < SETTLE_RADIUS && Math.hypot(this.world.velX[e], this.world.velZ[e]) < 0.25) || (d < STUCK_RADIUS && this.movement.isResting(e));
        if (d > 0.6 && !settled) {
          arrived = false;
          break;
        }
      }
      if (arrived) {
        squad.moving = false;
        this.pending.push({ kind: 'TakimHedefeUlasti', tick, squadId: squad.id });
        if (squad.retreating) {
          squad.retreating = false;
          this.pending.push({ kind: 'TakimUsseVardi', tick, squadId: squad.id });
        }
      }
    }
  }

  /** Durum özeti (FNV-1a): determinizm ve ileride lockstep desync kontrolü için. */
  stateHash(): number {
    const w = this.world;
    let h = 0x811c9dc5 ^ this.economy.popCap ^ this.economy.resourceCap.asker ^ Number(this.tactics.fog);
    for (const commander of this.commanders) {
      const state = [commander.leader, commander.xp, commander.level, commander.points, [...commander.unlocked], [...commander.ready], commander.post, [...commander.until], [...commander.specialists]];
      for (const c of JSON.stringify(state)) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0;
    }
    for (const c of JSON.stringify(this.balance)) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0;
    for (const wall of this.siege.walls) {
      h ^= Math.round(wall.hp) + (wall.feature.open ? 1 << 20 : 0);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    for (let f = 0; f < 2; f++) {
      h ^= Math.round(this.hq.hp[f]);
      h = Math.imul(h, 0x01000193) >>> 0;
      const r = this.rally[f];
      h ^= r ? Math.round(r.x * 16) * 4099 + Math.round(r.z * 16) : 0;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    for (const s of this.squads) {
      h ^= s.experience;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    for (let e = 0; e < w.count; e++) {
      h ^= w.onWall[e] + 1;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    for (const arr of [w.posX, w.posZ, w.hp]) {
      const bytes = new Uint8Array(arr.buffer, 0, w.count * 8);
      for (let i = 0; i < bytes.length; i++) {
        h ^= bytes[i];
        h = Math.imul(h, 0x01000193) >>> 0;
      }
    }
    return h >>> 0;
  }
}

/** Yerel komut kuyruğu: CommandSource'un oyuncu girdisi / yapay zeka adapter'ı. */
export class LocalCommandQueue implements CommandSource {
  private queue: StampedCommand[] = [];

  push(command: Command, tick: number) {
    this.queue.push({ tick, command });
  }

  drain(tick: number): Command[] {
    const due: StampedCommand[] = [];
    const rest: StampedCommand[] = [];
    for (const item of this.queue) (item.tick <= tick ? due : rest).push(item);
    this.queue = rest;
    return due.map((d) => d.command);
  }
}

/**
 * Eğik atışlı mancınık menzil üstünlüğünü harcamasın diye menzil sınırına yakın durur (Şahi'yi uzaktan döver).
 * Şahi ve Hafif Top için denendi: Osmanlı Şahi'si uzakta kalınca yapay zekâ maçlarında Osmanlı belirgin geriledi (20 maçta 4/16).
 */
/** Menzil üstünlüğünü korumak için sınıra yakın duranlar: Mancınık (eğik atış), gülle atabilen Hafif Top ve okçu. */
function isLongGun(t: { siege?: { indirect: boolean; canisterRange?: number }; projectile?: string; range?: number }): boolean {
  // Okçu da menzil üstünlüğünü korur: yaylımcının menziline kendisi girmez, sınırda durup atar
  return t.siege?.indirect === true || t.siege?.canisterRange !== undefined || (t.projectile === 'ok' && (t.range ?? 0) > 0);
}

/** Hedefe yürürken durulacak menzil oranı. */
function holdFraction(t: { siege?: { indirect: boolean; canisterRange?: number }; projectile?: string; range?: number }): number {
  return isLongGun(t) ? 0.93 : 0.85;
}
