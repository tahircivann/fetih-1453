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
  gunnery: ['Barut ustaları', 'Topçu alan hasarı +%8', 0],
  engineers: ['Kuşatma mühendisleri', 'Topçu menzili +3 m', 0],
  barrage: ['Yoğun bombardıman', '25 sn topçu alan hasarı +%25', 180],
  miners: ['Lağımcı birlikleri', 'Yakındaki duvarlara patlayıcı yerleştirir · Nüfusta yer gerekir', 240],
  reinforce: ['Yeniçeri takviyesi', 'Bir Yeniçeri takımı gelir · Nüfusta yer gerekir', 270],
  great: ['Büyük Şahi', 'Sur hasarı +%35, alan hasarı +%15 · Nüfusta yer gerekir', 360],
  march: ['Hızlı intikal', 'Piyade hızı +%8', 0],
  charge: ['Hücum emri', '20 sn yakın dövüş hasarı +%20', 120],
  scouts: ['Öncü birlikleri', 'Hız ve sancak alma +%25 · Nüfusta yer gerekir', 210],
  flank: ['Kanat saldırısı', '30 sn yandan piyade saldırıları +%35 hasar', 140],
  elite: ['Seçkin Yeniçeriler', 'Yakın dövüş hasarı +%20 · Nüfusta yer gerekir', 270],
  assault: ['Genel taarruz', '30 sn piyade hızı ve hasarı +%20', 240],
  reserve: ['İkmal organizasyonu', '10 sn’de 5 asker ve 2 akçe', 0],
  powder: ['Barut sevkiyatı', '24 barut', 120],
  marine: ['Denizci piyadeleri', 'Hareket hızı +%15 tüfekçiler · Nüfusta yer gerekir', 220],
  urgent: ['Acil kaynak sevkiyatı', '70 asker ve 35 akçe', 180],
  supply: [
    'İleri ikmal noktası',
    '15 m içinde 10 sn’de +8 can · Üs dışındaki en ileri dost sancakta kurulur, sancak kaybında yıkılır',
    120,
  ],
  navy: ['Donanma desteği', '30 sn topçu menzili +6 m ve 25 barut', 240],
  city: ['Şehir müdafaası', 'Mevzide veya dost sancakta piyadeden alınan hasar −%12', 0],
  rally: ['Moral konuşması', 'Birliklere +25 moral', 100],
  repair: ['Sur onarımı', 'En hasarlı ayakta kalan sura %25, yoksa hasarlı merkeze %20 onarım', 150],
  builders: ['Tahkimat ustaları', 'Yakındaki surları onarır · Nüfusta yer gerekir', 240],
  guards: ['Saray muhafızları', 'Can +%20 ağır piyade · Nüfusta yer gerekir', 270],
  last: ['Son savunma', '35 sn piyadeden alınan hasar −%25', 240],
  training: ['Profesyonel eğitim', 'Piyade hasarı +%7', 0],
  shield: ['Kalkan düzeni', '25 sn menzilli piyadeden alınan hasar −%25', 140],
  genoa: ['Ceneviz takviyesi', 'Atış hasarı +%10 arbaletliler · Nüfusta yer gerekir', 240],
  fort: [
    'Savunma mevzisi',
    '15 m içinde piyadeden alınan hasar −%20 · Üs dışındaki en ileri dost sancakta kurulur, sancak kaybında yıkılır',
    120,
  ],
  heavy: ['Seçkin ağır piyade', 'Yakın dövüş hasarı +%20 · Nüfusta yer gerekir', 270],
  counter: ['Karşı taarruz', '25 sn piyade hasarı +%25 ve +20 moral', 210],
  trade: ['Ticaret ağı', '10 sn’de 5 akçe', 0],
  food: ['Acil iaşe', '85 asker', 150],
  port: ['Liman muhafızları', 'Can +%15 ve sancak alma +%25 · Nüfusta yer gerekir', 220],
  depot: [
    'İleri depo',
    '10 sn’de 3 akçe ve 2 barut · Üs dışındaki en ileri dost sancakta kurulur, sancak kaybında yıkılır',
    120,
  ],
  fire: ['Yangın mühimmatı', '30 sn menzilli piyade ve topçu alan hasarı +%20', 180],
  relief: ['İmparatorluk rezervleri', '120 asker, 40 akçe ve 15 barut', 240],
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
      skills: ['gunnery', 'engineers', 'barrage', 'miners', 'reinforce', 'great', 'bombard'],
    },
    {
      name: 'Zağanos Paşa',
      role: 'Taarruz',
      skills: ['march', 'charge', 'scouts', 'flank', 'elite', 'assault', 'advance'],
    },
    {
      name: 'Baltaoğlu Süleyman Bey',
      role: 'İkmal',
      skills: ['reserve', 'powder', 'marine', 'urgent', 'supply', 'navy', 'fleet'],
    },
  ],
  [
    {
      name: 'XI. Konstantinos',
      role: 'Müdafaa',
      skills: ['city', 'rally', 'repair', 'builders', 'guards', 'last', 'stand'],
    },
    {
      name: 'Giovanni Giustiniani',
      role: 'Piyade',
      skills: ['training', 'shield', 'genoa', 'fort', 'heavy', 'counter', 'volley'],
    },
    { name: 'Loukas Notaras', role: 'İkmal', skills: ['trade', 'food', 'port', 'depot', 'fire', 'relief', 'arsenal'] },
  ],
];
export const calls: Partial<Record<Ability, UnitTypeId>> = {
  miners: 'azap',
  reinforce: 'yeniceri',
  great: 'sahi',
  scouts: 'azap',
  elite: 'yeniceri',
  marine: 'tufekci',
  builders: 'milis',
  guards: 'skutatos',
  genoa: 'arbaletli',
  heavy: 'skutatos',
  port: 'milis',
};
export function cost(key: Ability, slot: number) {
  return key === 'barrage' ? 3 : [1, 2, 2, 3, 4, 5, 2][slot];
}
export function category(key: Ability) {
  if (['supply', 'fort', 'depot'].includes(key)) return 'Yapı';
  if (calls[key] && key !== 'reinforce') return 'Birlik';
  return abilities[key][2] ? 'Aktif' : 'Pasif';
}
const durations: Partial<Record<Ability, number>> = {
  bombard: 25,
  advance: 20,
  volley: 20,
  arsenal: 30,
  barrage: 25,
  charge: 20,
  flank: 30,
  assault: 30,
  navy: 30,
  last: 35,
  shield: 25,
  counter: 25,
  fire: 30,
};

const thresholds = [150, 200, 250, 300, 350, 400, 400, 400, 500, 500, 500, 500];
export type CommanderOrder = { kind: 'commander'; faction: number; leader: number; slot: number };
import { HQ_MAX_HP } from './systems/headquarters';
import { popCost, type UnitType } from './content/units';
import { isLowWall, isHouse } from './map';
import type { Squad } from './squad';

export function specialType(key: Ability, base: UnitType): UnitType {
  const type: UnitType = { ...base, name: abilities[key][0] };
  if (key === 'miners' || key === 'guards' || key === 'elite') type.uniform = key;
  if (key === 'great' && base.siege)
    type.siege = {
      ...base.siege,
      wallDamage: base.siege.wallDamage * 1.35,
      splashDamage: base.siege.splashDamage * 1.15,
    };
  if (key === 'guards' || key === 'port') type.hp = Math.round(base.hp * (key === 'guards' ? 1.2 : 1.15));
  if (key === 'scouts' || key === 'port') type.capture = (base.capture ?? 1) * 1.25;
  if (key === 'scouts' || key === 'marine') type.speed = (base.speed ?? 1) * (key === 'marine' ? 1.15 : 1.25);
  if (key === 'genoa') type.damage *= 1.1;
  if (key === 'elite' || key === 'heavy') type.melee = { ...base.melee, damage: base.melee.damage * 1.2 };
  return type;
}

export class Commander {
  until = new Map<Ability, number>();
  post = -1;
  specialists = new Map<number, Ability>();
  combatFactor(sim: Simulation, target: Squad, flank: boolean, melee: boolean) {
    const t = sim.tick;
    const enemy = sim.commanders[target.faction];
    let mul = this.unlocked.has('training') ? 1.07 : 1;
    if (this.active('assault', t)) mul *= 1.2;
    if (this.active('counter', t)) mul *= 1.25;
    if (flank && this.active('flank', t)) mul *= 1.35;
    if (melee && this.active('charge', t)) mul *= 1.2;
    if (!melee && this.active('fire', t)) mul *= 1.2;
    if (enemy.active('last', t)) mul *= 0.75;
    if (!melee && enemy.active('shield', t)) mul *= 0.75;
    if (enemy.unlocked.has('city') || (enemy.post >= 0 && enemy.unlocked.has('fort'))) {
      const [x, z] = sim.centroid(target);
      const near = (p: { x: number; z: number }) => Math.hypot(x - p.x, z - p.z) <= 15;
      if (
        enemy.unlocked.has('city') &&
        (target.postPhase === 'held' ||
          sim.map.points.some((p) => sim.territory.state[p.id].owner === target.faction && near(p)))
      )
        mul *= 0.88;
      if (enemy.post >= 0 && enemy.unlocked.has('fort') && near(sim.map.points[enemy.post])) mul *= 0.8;
    }
    return mul;
  }
  active(key: Ability, tick: number) {
    return tick < (this.until.get(key) ?? 0);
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
    if (this.post >= 0 && sim.territory.state[this.post].owner !== side) this.post = -1;
    if (t % 100 === 0) {
      for (const [id, key] of this.specialists) {
        const squad = sim.squads[id];
        if (squad.destroyed) {
          this.specialists.delete(id);
          continue;
        }
        if (!sim.canCommand(squad)) continue;
        const [x, z] = sim.centroid(squad);
        for (const wall of sim.siege.walls) {
          if (!wall.feature.destructible || wall.hp <= 0 || isHouse(wall.feature)) continue;
          const [a, b] = sim.siege.wallPoint(wall, x, z);
          if (Math.hypot(a - x, b - z) > 6) continue;
          if (key === 'miners') sim.siege.damageWall(wall, 100, t, events);
          else if (wall.hp < wall.maxHp) wall.hp = Math.min(wall.maxHp, wall.hp + 65);
          else continue;
          break;
        }
      }
    }
    if (t % 1200 === 0) this.gain(30);
    const res = sim.economy.factions[side].resources;
    if (t % 200 === 0 && this.unlocked.has('reserve')) {
      res.asker = Math.min(RESOURCE_CAP.asker, res.asker + 5);
      res.akce = Math.min(RESOURCE_CAP.akce, res.akce + 2);
    }
    if (t % 200 === 0) {
      const depot = this.post >= 0 && this.unlocked.has('depot');
      if (depot || this.unlocked.has('trade'))
        res.akce = Math.min(RESOURCE_CAP.akce, res.akce + (depot ? 3 : 0) + (this.unlocked.has('trade') ? 5 : 0));
      if (depot) res.barut = Math.min(RESOURCE_CAP.barut, res.barut + 2);
      if (this.post >= 0 && this.unlocked.has('supply')) {
        const p = sim.map.points[this.post];
        for (const s of sim.squads)
          if (s.faction === side && !s.destroyed) {
            const max = s.type.hp * sim.tech.hpMul(side, s.type.id as UnitTypeId);
            for (const e of s.members)
              if (sim.world.alive[e] && Math.hypot(sim.world.posX[e] - p.x, sim.world.posZ[e] - p.z) <= 15)
                sim.world.hp[e] = Math.min(max, sim.world.hp[e] + 8);
          }
      }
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
      if (this.points < cost(key, slot)) return;
      this.points -= cost(key, slot);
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
    const duration = durations[key];
    if (duration) {
      this.until.set(key, sim.tick + duration * 20);
      used = true;
    }
    const id = calls[key];
    if (id) {
      const base = sim.unitTypes[id];
      if (sim.economy.population(sim.world, sim.squads, faction) + popCost(base) > sim.economy.popCap) return;
      const type = specialType(key, base);
      const squad = sim.spawnProduced(faction, id, type);
      if (key === 'miners' || key === 'builders') this.specialists.set(squad.id, key);
      used = true;
    }
    if (category(key) === 'Yapı') {
      const base = sim.base(faction);
      const points = sim.map.points.filter((p) => p.kind !== 'us' && sim.territory.state[p.id].owner === faction);
      const dist = (p: (typeof points)[number]) => Math.hypot(p.x - base.x, p.z - base.z);
      const point = points.sort((a, b) => dist(b) - dist(a))[0];
      if (!point || point.id === this.post) return;
      this.post = point.id;
      used = true;
    }
    if (key === 'navy') add('barut', 25);
    if (key === 'powder') add('barut', 24);
    if (key === 'food') add('asker', 85);
    if (key === 'urgent') {
      add('asker', 70);
      add('akce', 35);
    }
    if (key === 'relief') {
      add('asker', 120);
      add('akce', 40);
      add('barut', 15);
    }
    if (key === 'repair') {
      const wall = sim.siege.walls
        .filter(
          (w) =>
            w.feature.destructible &&
            w.hp > 0 &&
            w.hp < w.maxHp &&
            !isHouse(w.feature) &&
            !isLowWall(w.feature) &&
            !w.feature.timber,
        )
        .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
      if (wall) {
        wall.hp = Math.min(wall.maxHp, wall.hp + wall.maxHp * 0.25);
        used = true;
      } else if (sim.hq.hp[faction] > 0 && sim.hq.hp[faction] < HQ_MAX_HP) {
        sim.hq.hp[faction] = Math.min(HQ_MAX_HP, sim.hq.hp[faction] + HQ_MAX_HP * 0.2);
        used = true;
      }
    }
    for (const s of sim.squads) {
      if (s.faction !== faction || !sim.canCommand(s)) continue;
      if (key === 'stand' && s.morale < 100) {
        const [x, z] = sim.centroid(s);
        if (
          s.postPhase === 'held' ||
          sim.map.points.some((p) => sim.territory.state[p.id].owner === faction && Math.hypot(x - p.x, z - p.z) <= 15)
        ) {
          s.morale = Math.min(100, s.morale + 45);
          used = true;
        }
      }
      if (key === 'rally' && s.morale < 100) {
        s.morale = Math.min(100, s.morale + 25);
        used = true;
      }
      if (key === 'counter') s.morale = Math.min(100, s.morale + 20);
    }
    if (used) this.ready.set(key, sim.tick + seconds * 20);
  }
}
