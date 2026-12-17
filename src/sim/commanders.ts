import type { UnitTypeId } from './content/units';
import type { Simulation } from './simulation';
import type { DomainEvent } from './events';
import { RESOURCE_CAP } from './systems/economy';

export const abilities = {
  bombard: ['Sultan’ın bombardımanı', '25 sn boyunca topçu alan hasarı +%20', 180],
  advance: ['Taarruz emri', '20 sn boyunca piyade hareket hızı +%25', 150],
  fleet: ['Donanma ikmali', '18 barut ve 30 akçe', 180],
  stand: ['Şehrin muhafızları', 'Mevzide veya dost sancaklara 15 m içinde +45 moral', 150],
  volley: ['Ceneviz yaylımı', '20 sn boyunca menzilli piyade hasarı +%18', 150],
  arsenal: ['Liman seferberliği', '30 sn boyunca üretim hızı +%35', 180],
  powder: ['Barut sevkiyatı', '24 barut', 120],
  muster: ['Acil seferberlik', '85 asker', 150],
  treasury: ['Hazine', '50 akçe', 150],
  rally: ['Toparlanma', 'Savaşan birliklere +25 moral', 100],
  repair: ['Merkez onarımı', 'Kaybedilen merkez canının %30’unu onarır', 180],
  train: ['Hızlı eğitim', 'Üretim hızı +%10', 0],
  gunnery: ['Barut ustaları', 'Kuşatma alan hasarı +%8', 0],
  marksmen: ['Nişancılık', 'Menzilli piyade hasarı +%7', 0],
  drill: ['Talim', 'Mevcut birliklere 20 tecrübe', 180],
  reserve: ['İkmal ağı', 'Her 10 saniyede 5 asker ve 2 akçe', 0],
  field: ['Saha tedavisi', 'Çatışmadan uzak askerlere +20 can', 150],
  relief: ['Yedek kuvvetler', '120 asker ve 40 akçe', 240],
} as const;
export type Ability = keyof typeof abilities;
interface Leader {
  name: string;
  role: string;
  skills: Ability[];
}
export const leaders: Leader[][] = [
  [
    {
      name: 'Fatih Sultan Mehmed',
      role: 'Kuşatma',
      skills: ['powder', 'gunnery', 'muster', 'train', 'rally', 'relief', 'bombard'],
    },
    { name: 'Zağanos Paşa', role: 'Taarruz', skills: ['rally', 'drill', 'muster', 'marksmen', 'field', 'train', 'advance'] },
    {
      name: 'Baltaoğlu Süleyman Bey',
      role: 'İkmal',
      skills: ['treasury', 'reserve', 'powder', 'train', 'field', 'relief', 'fleet'],
    },
  ],
  [
    { name: 'XI. Konstantinos', role: 'Müdafaa', skills: ['rally', 'repair', 'muster', 'train', 'field', 'relief', 'stand'] },
    {
      name: 'Giovanni Giustiniani',
      role: 'Piyade',
      skills: ['field', 'drill', 'rally', 'marksmen', 'muster', 'train', 'volley'],
    },
    { name: 'Loukas Notaras', role: 'İkmal', skills: ['treasury', 'reserve', 'powder', 'gunnery', 'repair', 'relief', 'arsenal'] },
  ],
];
export const costs = [1, 2, 2, 3, 4, 5, 2];
const thresholds = [150, 200, 250, 300, 350, 400, 400, 400, 500, 500, 500, 500];
export type CommanderOrder = { kind: 'commander'; faction: number; leader: number; slot: number };
import { HQ_MAX_HP } from './systems/headquarters';
import { earnExperience } from './squad';

export class Commander {
  activeUntil = 0;
  active(key: Ability, tick: number) {
    return tick < this.activeUntil && this.unlocked.has(key);
  }

  leader = -1;
  xp = 0;
  level = 0;
  points = 0;
  unlocked = new Set<Ability>();
  ready = new Map<Ability, number>();
  private captures = new Map<number, number>();
  get next() {
    return thresholds[this.level] ?? 0;
  }

  gain(amount: number) {
    this.xp += amount;
    while (this.next && this.xp >= this.next) {
      this.xp -= this.next;
      this.level++;
      this.points++;
    }
    if (!this.next) this.xp = 0;
  }

  update(sim: Simulation, side: number, events: DomainEvent[]) {
    const t = sim.tick;
    if (t % 1200 === 0) this.gain(30);
    const res = sim.economy.factions[side].resources;
    if (t % 200 === 0 && this.unlocked.has('reserve')) {
      res.asker = Math.min(RESOURCE_CAP.asker, res.asker + 5);
      res.akce = Math.min(RESOURCE_CAP.akce, res.akce + 2);
    }
    for (const e of events) {
      if (e.kind === 'AskerOldu') this.gain(sim.squads[e.squadId].faction === side ? 4 : 8);
      if (e.kind === 'TakimYokOldu') {
        const s = sim.squads[e.squadId];
        if (s.faction !== side) this.gain(s.type.siege ? 60 : 25);
      }
      if (e.kind === 'NoktaElegecti' && e.faction === side && (this.captures.get(e.pointId) ?? 0) <= t) {
        this.gain(sim.map.points[e.pointId].kind === 'zafer' ? 50 : 30);
        this.captures.set(e.pointId, t + 1800);
      }
    }
  }

  order(sim: Simulation, cmd: CommanderOrder) {
    const { leader, slot, faction } = cmd;
    const def = leaders[faction]?.[leader];
    if (!def || !Number.isInteger(leader) || !Number.isInteger(slot) || sim.winner >= 0) return;
    if (this.leader === -1 && slot === -1) this.leader = leader;
    if (leader !== this.leader) return;
    const key = def.skills[slot];
    if (!key || (slot % 2 === 1 && !this.unlocked.has(def.skills[slot - 1]))) return;
    if (!this.unlocked.has(key)) {
      if (this.points < costs[slot]) return;
      this.points -= costs[slot];
      this.unlocked.add(key);
      return;
    }
    const seconds = abilities[key][2];
    if (!seconds || (this.ready.get(key) ?? 0) > sim.tick) return;
    const r = sim.economy.factions[faction].resources;
    let used = false;
    function add(resource: keyof typeof RESOURCE_CAP, amount: number) {
      if (r[resource] >= RESOURCE_CAP[resource]) return;
      r[resource] = Math.min(RESOURCE_CAP[resource], r[resource] + amount);
      used = true;
    }
    if (key === 'fleet') {
      add('barut', 18);
      add('akce', 30);
    }
    if (key === 'bombard' || key === 'advance' || key === 'volley' || key === 'arsenal') {
      const duration = { bombard: 25, advance: 20, volley: 20, arsenal: 30 };
      this.activeUntil = sim.tick + duration[key] * 20;
      used = true;
    }
    if (key === 'muster') add('asker', 85);
    if (key === 'powder') add('barut', 24);
    if (key === 'treasury') add('akce', 50);
    if (key === 'relief') {
      add('asker', 120);
      add('akce', 40);
    }
    if (key === 'repair' && sim.hq.hp[faction] > 0 && sim.hq.hp[faction] < HQ_MAX_HP) {
      sim.hq.hp[faction] += Math.ceil((HQ_MAX_HP - sim.hq.hp[faction]) * 0.3);
      used = true;
    }
    for (const s of sim.squads) {
      if (s.faction !== faction || !sim.canCommand(s)) continue;
      if (key === 'stand' && s.morale < 100) {
        const [x, z] = sim.centroid(s);
        if (s.postPhase === 'held' || sim.map.points.some(p =>
          sim.territory.state[p.id].owner === faction && Math.hypot(x - p.x, z - p.z) <= 15)) {
          s.morale = Math.min(100, s.morale + 45);
          used = true;
        }
      }
      if (key === 'rally' && s.morale < 100) {
        s.morale = Math.min(100, s.morale + 25);
        used = true;
      }
      if (key === 'drill') {
        earnExperience(s, 20);
        used = true;
      }
      if (key === 'field' && sim.tick - Math.max(s.lastEngagedTick, s.lastSuppressedTick) > 200) {
        const max = s.type.hp * sim.tech.hpMul(faction, s.type.id as UnitTypeId);
        for (const e of s.members)
          if (sim.world.alive[e] && sim.world.hp[e] < max) {
            sim.world.hp[e] = Math.min(max, sim.world.hp[e] + 20);
            used = true;
          }
      }
    }
    if (used) this.ready.set(key, sim.tick + seconds * 20);
  }
}
