import { UNIT_TYPES, type UnitType, type UnitTypeId } from './units';
import { RESOURCE_CAP } from '../systems/economy';

export type Value = number | string | boolean;
export type Balance = Partial<Record<UnitTypeId, Record<string, Value>>>;
export type Roster = Record<UnitTypeId, UnitType>;
export const unitIds = Object.keys(UNIT_TYPES) as UnitTypeId[];

export interface Field {
  key: string;
  label: string;
  group: string;
  base: Value;
  min?: number;
  max?: number;
  integer?: boolean;
  ticks?: boolean;
}

// The same allowlist drives the form, YAML and multiplayer validation.
export function fieldsFor(id: UnitTypeId): Field[] {
  const u: UnitType = UNIT_TYPES[id];
  const fields: Field[] = [];
  let group = 'Takım';
  function number(key: string, label: string, base: number, min: number, max: number, integer = false) {
    fields.push({ group, key, label, base, min, max, integer });
  }
  function time(key: string, label: string, base: number, min = 1) {
    fields.push({ group, key, label: label + ' (sn)', base, min, max: 3600, integer: true, ticks: true });
  }
  function choice(key: string, label: string, base: boolean | string) {
    fields.push({ group, key, label, base });
  }
  number('size', 'Takım mevcudu', u.size, 1, 12, true);
  number('hp', 'Kişi başına can', u.hp, 1, 2000, true);
  choice('armor', 'Zırh', u.armor);
  number('speed', 'Hız çarpanı', u.speed ?? 1, 0.1, 3);
  number('capture', 'Sancak alma çarpanı', u.capture ?? 1, 0, 5);
  if (u.pop !== undefined) number('pop', 'Nüfus maliyeti', u.pop, 1, 30, true);
  if (!u.siege) choice('shield', 'Kalkan', u.shield);
  if (u.pavise !== undefined) number('pavise', 'Siperde alınan ok hasarı ×', u.pavise, 0, 1);
  group = 'Üretim';
  number('cost.asker', 'Asker', u.cost.asker, 0, RESOURCE_CAP.asker, true);
  number('cost.akce', 'Akçe', u.cost.akce, 0, RESOURCE_CAP.akce, true);
  number('cost.barut', 'Barut', u.cost.barut, 0, RESOURCE_CAP.barut, true);
  time('buildTicks', 'Üretim süresi', u.buildTicks, 20);
  if (u.range > 0) {
    group = u.siege ? 'Kuşatma' : 'Menzilli saldırı';
    number('range', 'Menzil (m)', u.range, 1, 150);
    time('cooldown', 'Atış aralığı', u.cooldown, 5);
    number('projectileSpeed', 'Atış hızı (m/sn)', u.projectileSpeed, 1, 400);
    number('suppression', 'Moral baskısı', u.suppression, 0, 100);
    const s = u.siege;
    if (s) {
      number('siege.minRange', 'Asgari menzil (m)', s.minRange, 0, 149);
      number('siege.crew', 'Asgari mürettebat', s.crew, 1, 12, true);
      number('siege.wallDamage', 'Sur hasarı', s.wallDamage, 0, 3000);
      number('siege.splashDamage', 'Alan hasarı', s.splashDamage, 0, 1000);
      number('siege.splashRadius', 'Etki yarıçapı (m)', s.splashRadius, 0.1, 20);
      number('siege.scatter', 'Sapma oranı', s.scatter, 0, 1);
      time('siege.setupTicks', 'Kurulma', s.setupTicks ?? 0, 0);
      time('siege.firstShotTicks', 'İlk atış', s.firstShotTicks ?? 60, 0);
      choice('siege.indirect', 'Eğik atış', s.indirect);
      number('siege.siegeMul', 'Kuşatmaya hasar ×', s.siegeMul ?? 1, 0, 10);
      number('siege.staticMul', 'Sabit hedefe hasar ×', s.staticMul ?? 1, 0, 10);
      number('siege.lightMul', 'Hafif piyadeye hasar ×', s.lightMul ?? 1, 0, 10);
      number('siege.heavyMul', 'Zırhlı piyadeye hasar ×', s.heavyMul ?? 1, 0, 10);
      if (s.canisterRange !== undefined) {
        number('siege.canisterRange', 'Saçma menzili (m)', s.canisterRange, 0, 150);
        number('siege.roundShotRadius', 'Gülle yarıçapı (m)', s.roundShotRadius!, 0.1, 20);
        number('siege.roundShotStaticMul', 'Sabit hedefe gülle ×', s.roundShotStaticMul!, 0, 10);
      }
    } else {
      number('damage', 'Hasar', u.damage, 0, 500);
      number('accuracy', 'İsabet (0–1)', u.accuracy, 0, 1);
      number('falloff', 'Uzakta isabet kaybı', u.falloff ?? 0.4, 0, 1);
      choice('fireOnMove', 'Yürürken atış', u.fireOnMove);
      number('moveAccuracy', 'Harekette isabet ×', u.moveAccuracy ?? 0.6, 0, 1);
      choice('salvo', 'Yaylım ateşi', u.salvo);
    }
  }
  group = 'Yakın dövüş';
  number('melee.damage', 'Vuruş hasarı', u.melee.damage, 0, 500);
  time('melee.cooldown', 'Vuruş aralığı', u.melee.cooldown, 5);
  number('melee.skill', 'İsabet (0–1)', u.melee.skill, 0, 1);
  return fields;
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

export function validateBalance(raw: unknown): Balance {
  if (!record(raw)) throw Error('Birim ayarları bir liste halinde olmalı.');
  for (const id of Object.keys(raw)) if (!Object.hasOwn(UNIT_TYPES, id)) throw Error('Bilinmeyen birim · ' + id);
  const out: Balance = {};
  for (const id of unitIds) {
    if (!Object.hasOwn(raw, id)) continue;
    const values = raw[id];
    const name = UNIT_TYPES[id].name;
    if (!record(values)) throw Error(name + ' için ayar listesi gerekli.');
    const fields = fieldsFor(id);
    for (const key of Object.keys(values)) {
      if (!fields.some(f => f.key === key)) throw Error(name + ' · Bilinmeyen ayar · ' + key);
    }
    const changes: Record<string, Value> = {};
    for (const f of fields) {
      if (!Object.hasOwn(values, f.key)) continue;
      const v = values[f.key];
      const valid = typeof f.base === 'number'
        ? typeof v === 'number' && Number.isFinite(v) && v >= f.min! && v <= f.max! && (!f.integer || Number.isInteger(v))
        : typeof f.base === 'boolean' ? typeof v === 'boolean' : v === 'hafif' || v === 'orta' || v === 'agir';
      if (!valid) {
        const range = typeof f.base === 'number' ? f.min + '–' + f.max + (f.integer ? ' tam sayı' : '') + (f.ticks ? ' (tick)' : '')
          : typeof f.base === 'boolean' ? 'true / false' : 'hafif / orta / agir';
        throw Error(name + ' · ' + f.label + ' · ' + range);
      }
      if (v !== f.base) changes[f.key] = v as Value;
    }
    const u: UnitType = UNIT_TYPES[id];
    if (u.siege) {
      if ((changes['siege.minRange'] ?? u.siege.minRange) >= (changes.range ?? u.range))
        throw Error(name + ' · Asgari menzil, menzilden küçük olmalı.');
      if ((changes['siege.crew'] ?? u.siege.crew) > (changes.size ?? u.size))
        throw Error(name + ' · Mürettebat takım mevcudunu aşamaz.');
    }
    if (Object.keys(changes).length) out[id] = changes;
  }
  return out;
}

/** Kayıtlar yeni birim tanımları alır. Eski takımlar ve üretim sırası kendi tanımlarını korur. */
export function rosterFor(balance: Balance): Roster {
  const roster: Roster = { ...UNIT_TYPES };
  for (const id of unitIds) {
    const patch = balance[id];
    if (!patch) continue;
    const unit = structuredClone(roster[id]);
    for (const [key, value] of Object.entries(patch)) {
      const [parent, sub] = key.split('.');
      if (sub) Object.assign(unit[parent as 'melee' | 'siege' | 'cost']!, { [sub]: value });
      else Object.assign(unit, { [key]: value });
    }
    roster[id] = unit;
  }
  return roster;
}
