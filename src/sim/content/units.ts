import { Faction } from '../ecs/world';

/** İçerik bounded context'i: birim tanımları (ileride JSON'dan yüklenecek). Değerler ilk denge tahminidir. */
export type ArmorType = 'hafif' | 'orta' | 'agir';
export type DamageType = 'delici' | 'mermi' | 'kesici';
export type ProjectileKind = 'ok' | 'kursun' | 'civata' | 'gulle' | 'tas';

export interface UnitType {
  uniform?: 'miners' | 'guards' | 'elite';
  id: string;
  name: string;
  faction: Faction;
  size: number;
  /** Nüfusta kapladığı yer (tam kadro); verilmezse asker sayısı. Topçu mürettebatından fazla yer tutar (top, araba, cephane, hayvan). */
  pop?: number;
  hp: number;
  armor: ArmorType;
  /** Menzil (m). */
  range: number;
  /** Atışlar arası süre (tick, 20 tick = 1 sn). */
  cooldown: number;
  /** 0–1, açık alanda ve yakın mesafede isabet. */
  accuracy: number;
  damage: number;
  damageType: DamageType;
  /** İsabet etsin etmesin hedef takımın moralinden düşen miktar. */
  suppression: number;
  projectile: ProjectileKind;
  /** Mermi hızı (m/sn). */
  projectileSpeed: number;
  /** Hareket halinde ateş edebilir mi (ok: evet, cezalı; tüfek: hayır). */
  fireOnMove: boolean;
  /** Tüm takım aynı anda ateş eder. */
  salvo: boolean;
  cost: Cost;
  /** Üretim süresi (tick). */
  buildTicks: number;
  /** Yakın dövüş: her birim dövüşebilir; menzilliler zayıf hançer / kısa kılıçla. */
  melee: MeleeStats;
  /** Kalkan taşır (görsel). */
  shield: boolean;
  /** Yürüme hızı çarpanı (varsayılan 1). */
  speed?: number;
  /** Kuşatma silahı: takım tek bir topu / mancınığı kullanır. */
  siege?: SiegeStats;
  /** Sancak alma hızı çarpanı (varsayılan 1, 0 = nokta alamaz ve çekişmeye girmez). */
  capture?: number;
  /** En uzak menzilde isabetten düşen oran (varsayılan 0.4): yüksekse yakında güçlü, uzakta zayıf. */
  falloff?: number;
  /** Yürürken isabet çarpanı (varsayılan 0.6). */
  moveAccuracy?: number;
  /**
   * Pavez (siper kalkanı): takım dururken ok hasarı ile ok baskısı bu çarpanla azalır (kurşunu, civatayı ve gülleyi durdurmaz).
   * Yürürken pavez taşınır, korumaz.
   */
  pavise?: number;
}

/** Menzilli birimlerin bayrak alma gücü: bayrağı tutmak için yakın dövüş piyadesi gerekir. */
export const RANGED_CAPTURE = 0.5;

export interface SiegeStats {
  /** Sur parçasına isabette verilen hasar. */
  wallDamage: number;
  /** Alan hasarı yarıçapı (m) ve merkezdeki hasar. */
  splashRadius: number;
  splashDamage: number;
  /** En kısa atış mesafesi (m). */
  minRange: number;
  /** Eğik atış: görüş hattı gerekmez (mancınık). */
  indirect: boolean;
  /** Mesafe başına sapma (m/m). */
  scatter: number;
  /** Silahı kullanmak için gereken en az mürettebat. */
  crew: number;
  /** Kurulma: yer değiştirdikten sonra bu süre (tick) ateş edemez. */
  setupTicks?: number;
  /** Alan hasarının hafif zırhlı yakın dövüş piyadesine çarpanı (saçma: toplu hücum eden zırhsız piyadeyi biçer). */
  lightMul?: number;
  /** Alan hasarının orta ve ağır zırhlı yakın dövüş piyadesine çarpanı (saçmaya karşı zırh az korur). */
  heavyMul?: number;
  /** Saçmanın etkili menzili: ötesinde gülle atılır (lightMul/heavyMul uygulanmaz, alan roundShotRadius). */
  canisterRange?: number;
  /** Gülle atışının alan yarıçapı. */
  roundShotRadius?: number;
  /** Güllenin yerinde duran atıcıya çarpanı (sıralı hattı yararak geçer). */
  roundShotStaticMul?: number;
  /** Sahaya çıktıktan sonra ilk atışa kadar bekleme (tick; varsayılan 60). */
  firstShotTicks?: number;
  /** Alan hasarının kuşatma silahı mürettebatına çarpanı (karşı batarya: top topu susturur). */
  siegeMul?: number;
  /** Havan: yerinde duran menzilli takıma ve top mürettebatına ek çarpan (pavez ve siper eğik atışa karşı korumaz). */
  staticMul?: number;
}

/** Kuşatma silahı mı? */
/** Tam kadro takımın nüfusta kapladığı yer. */
export function popCost(t: UnitType): number {
  return t.pop ?? t.size;
}

/** Takımın şu anki nüfusu: sağ kalan asker oranında (topçu mürettebatı azaldıkça yer açılır). */
export function squadPop(t: UnitType, alive: number): number {
  return t.pop === undefined ? alive : Math.ceil((t.pop * alive) / t.size);
}

export function isSiegeUnit(t: UnitType): t is UnitType & { siege: SiegeStats } {
  return t.siege !== undefined;
}

export interface MeleeStats {
  damage: number;
  /** Darbeler arası süre (tick). */
  cooldown: number;
  /** 0–1 isabet. */
  skill: number;
}

/** Menzilsiz (saf yakın dövüş) birim mi? */
export function isMeleeUnit(t: UnitType): boolean {
  return t.range === 0;
}

const SIDEARM: MeleeStats = { damage: 6, cooldown: 30, skill: 0.4 };

export interface Cost {
  asker: number;
  akce: number;
  barut: number;
}

export const UNIT_TYPES = {
  okcu: {
    id: 'okcu', name: 'Okçu Ortası', faction: Faction.Osmanli, size: 6, hp: 80, armor: 'hafif',
    range: 40, cooldown: 40, accuracy: 0.5, damage: 18, damageType: 'delici', suppression: 1.5,
    projectile: 'ok', projectileSpeed: 32, fireOnMove: true, salvo: false,
    cost: { asker: 200, akce: 40, barut: 0 }, buildTicks: 20 * 18,
    melee: SIDEARM, shield: false, moveAccuracy: 0.6, capture: RANGED_CAPTURE,
  },
  tufekci: {
    id: 'tufekci', name: 'Tüfekçi Yeniçeri', faction: Faction.Osmanli, size: 6, hp: 90, armor: 'orta',
    range: 34, cooldown: 140, accuracy: 0.52, damage: 44, damageType: 'mermi', suppression: 4,
    projectile: 'kursun', projectileSpeed: 180, fireOnMove: false, salvo: true,
    cost: { asker: 280, akce: 80, barut: 10 }, buildTicks: 20 * 25,
    melee: { damage: 8, cooldown: 28, skill: 0.5 }, shield: false, falloff: 0.4, capture: RANGED_CAPTURE,
    // Tahta siper: dururken oktan yarı yarıya az hasar ve baskı (arbaletlinin pavezi gibi): okçunun antisi
    pavise: 0.5,
  },
  toksotes: {
    id: 'toksotes', name: 'Toksotes', faction: Faction.Bizans, size: 6, hp: 80, armor: 'hafif',
    range: 40, cooldown: 40, accuracy: 0.5, damage: 18, damageType: 'delici', suppression: 1.5,
    projectile: 'ok', projectileSpeed: 32, fireOnMove: true, salvo: false,
    cost: { asker: 200, akce: 40, barut: 0 }, buildTicks: 20 * 18,
    melee: SIDEARM, shield: false, moveAccuracy: 0.6, capture: RANGED_CAPTURE,
  },
  arbaletli: {
    id: 'arbaletli', name: 'Ceneviz Arbaletli', faction: Faction.Bizans, size: 6, hp: 90, armor: 'orta',
    range: 34, cooldown: 140, accuracy: 0.52, damage: 44, damageType: 'mermi', suppression: 4,
    projectile: 'civata', projectileSpeed: 60, fireOnMove: false, salvo: true,
    cost: { asker: 280, akce: 90, barut: 0 }, buildTicks: 20 * 25,
    melee: { damage: 8, cooldown: 28, skill: 0.5 }, shield: true, falloff: 0.4, capture: RANGED_CAPTURE,
    // Pavez: dururken oktan yarı yarıya az hasar ve baskı: okçunun antisi
    pavise: 0.5,
  },
  azap: {
    id: 'azap', name: 'Azap Ortası', faction: Faction.Osmanli, size: 7, hp: 100, armor: 'hafif',
    range: 0, cooldown: 0, accuracy: 0, damage: 0, damageType: 'kesici', suppression: 0,
    projectile: 'ok', projectileSpeed: 1, fireOnMove: false, salvo: false,
    cost: { asker: 150, akce: 0, barut: 0 }, buildTicks: 20 * 14,
    melee: { damage: 14, cooldown: 22, skill: 0.5 }, shield: true, capture: 1.5,
  },
  yeniceri: {
    id: 'yeniceri', name: 'Yeniçeri Kılıç Ortası', faction: Faction.Osmanli, size: 6, hp: 110, armor: 'agir',
    range: 0, cooldown: 0, accuracy: 0, damage: 0, damageType: 'kesici', suppression: 0,
    projectile: 'ok', projectileSpeed: 1, fireOnMove: false, salvo: false,
    cost: { asker: 300, akce: 100, barut: 0 }, buildTicks: 20 * 26,
    melee: { damage: 17, cooldown: 22, skill: 0.7 }, shield: false,
  },
  milis: {
    id: 'milis', name: 'Şehir Milisi', faction: Faction.Bizans, size: 7, hp: 100, armor: 'hafif',
    range: 0, cooldown: 0, accuracy: 0, damage: 0, damageType: 'kesici', suppression: 0,
    projectile: 'ok', projectileSpeed: 1, fireOnMove: false, salvo: false,
    cost: { asker: 150, akce: 0, barut: 0 }, buildTicks: 20 * 14,
    melee: { damage: 14, cooldown: 22, skill: 0.5 }, shield: true, capture: 1.5,
  },
  skutatos: {
    id: 'skutatos', name: 'Skutatoi', faction: Faction.Bizans, size: 6, hp: 110, armor: 'agir',
    range: 0, cooldown: 0, accuracy: 0, damage: 0, damageType: 'kesici', suppression: 0,
    projectile: 'ok', projectileSpeed: 1, fireOnMove: false, salvo: false,
    cost: { asker: 300, akce: 100, barut: 0 }, buildTicks: 20 * 26,
    melee: { damage: 17, cooldown: 22, skill: 0.6 }, shield: true,
  },
  sahi: {
    id: 'sahi', name: 'Şahi Topu', faction: Faction.Osmanli, size: 4, pop: 8, hp: 80, armor: 'hafif',
    // Ağır kuşatma topu: sura ve karşı topçuya ağır gülle, piyadeyi az sindirir; çok yavaş, yer değiştirince kurulması gerekir
    range: 60, cooldown: 20 * 20, accuracy: 0.7, damage: 0, damageType: 'mermi', suppression: 5,
    projectile: 'gulle', projectileSpeed: 70, fireOnMove: false, salvo: false,
    cost: { asker: 340, akce: 200, barut: 40 }, buildTicks: 20 * 40,
    melee: SIDEARM, shield: false, capture: 0, speed: 0.5,
    siege: { wallDamage: 500, splashRadius: 3.8, splashDamage: 35, minRange: 20, indirect: false, scatter: 0.04, crew: 2, setupTicks: 20 * 5, siegeMul: 5, firstShotTicks: 100 },
  },
  manganon: {
    id: 'manganon', name: 'Mancınık', faction: Faction.Bizans, size: 4, pop: 8, hp: 80, armor: 'hafif',
    // Eğik atış: sur arkasından, görüş hattı olmadan döver; sabit atıcılara küçük bir hasar bonusu alır.
    // Şahi'nin menzili daha uzun ve güllesi mürettebatı ezer: topçu düellosunu Şahi kazanır.
    range: 58, cooldown: 20 * 20, accuracy: 0.6, damage: 0, damageType: 'mermi', suppression: 10,
    projectile: 'tas', projectileSpeed: 28, fireOnMove: false, salvo: false,
    cost: { asker: 360, akce: 260, barut: 0 }, buildTicks: 20 * 40,
    melee: SIDEARM, shield: false, capture: 0, speed: 0.6,
    siege: { wallDamage: 120, splashRadius: 4.2, splashDamage: 34, minRange: 15, indirect: true, setupTicks: 60, scatter: 0.05, crew: 2, staticMul: 1.05 },
  },
  hafifTop: {
    id: 'hafifTop', name: 'Hafif Top', faction: Faction.Bizans, size: 3, pop: 6, hp: 80, armor: 'hafif',
    range: 50, cooldown: 20 * 4.5, accuracy: 0.8, damage: 0, damageType: 'mermi', suppression: 8,
    projectile: 'gulle', projectileSpeed: 90, fireOnMove: false, salvo: false,
    cost: { asker: 260, akce: 140, barut: 35 }, buildTicks: 20 * 36,
    melee: SIDEARM, shield: false, capture: 0, speed: 0.8,
    // Saçma: kısa menzilde geniş alana yayılan misket; üstüne yürüyen her piyadeyi biçer (zırh misketi pek durdurmaz;
    // Yeniçeri'nin canı yüksek ve kolay kırılmadığı için çarpanı biraz büyük), sura az işler. Tek top hücumu durduramaz: Yeniçeri ağır kayıpla ele geçirir.
    siege: { wallDamage: 60, splashRadius: 4.5, splashDamage: 32, minRange: 5, indirect: false, scatter: 0.05, crew: 2, setupTicks: 20 * 2, lightMul: 1.9, heavyMul: 2.18, canisterRange: 34, roundShotRadius: 2.5, roundShotStaticMul: 1.7, staticMul: 1.25, firstShotTicks: 10 },
  },
  sakaloz: {
    id: 'sakaloz', name: 'Şakaloz', faction: Faction.Osmanli, size: 3, pop: 6, hp: 80, armor: 'hafif',
    // Osmanlı hafif sahra topu: Bizans Hafif Top'unun aynası (değerler, fiyat ve üretim süresi aynı; yalnız görünüş farklı).
    range: 50, cooldown: 20 * 4.5, accuracy: 0.8, damage: 0, damageType: 'mermi', suppression: 8,
    projectile: 'gulle', projectileSpeed: 90, fireOnMove: false, salvo: false,
    cost: { asker: 260, akce: 140, barut: 35 }, buildTicks: 20 * 36,
    melee: SIDEARM, shield: false, capture: 0, speed: 0.8,
    siege: { wallDamage: 60, splashRadius: 4.5, splashDamage: 32, minRange: 5, indirect: false, scatter: 0.05, crew: 2, setupTicks: 20 * 2, lightMul: 1.9, heavyMul: 2.18, canisterRange: 34, roundShotRadius: 2.5, roundShotStaticMul: 1.7, staticMul: 1.25, firstShotTicks: 10 },
  },
} satisfies Record<string, UnitType>;

export type UnitTypeId = keyof typeof UNIT_TYPES;

/**
 * Yakın dövüş birimleri menzilli ateşe dayanıklıdır (kalkan duvarı, sık saf): ok ve civata hasarı
 * ile moral baskısı azalır. Böylece okçular hücum eden piyadeyi yolda eritemez.
 */
export const MELEE_RANGED_RESIST = { damage: { delici: 0.9, mermi: 1, kesici: 1 } as Record<DamageType, number>, suppression: 0.85 };

/**
 * Kurşun ve arbalet civatası (menzilli birimin 'mermi' atışı) zırhı deler: ağır zırha daha çok işler,
 * zırhsız hedefi delip geçer (biraz az). Kalkanlı yakın dövüşçü kurşunu ayrıca kalkanla karşılar (combat.ts SHIELD_VS_BULLET):
 * Skutatoi'nin büyük kalkanı Tüfekçi'yi yener; kalkansız Yeniçeri Arbaletli'ye yenilir.
 * Gülle ve taşın alan hasarı ARMOR_TABLE'ı kullanır.
 */
export const SMALL_ARMS_ARMOR: Record<ArmorType, number> = { hafif: 0.8, orta: 1, agir: 1.05 };

/**
 * Menzilli atışta hasar türü × zırh çarpanı (kurşun / civata zırh deler).
 * Kalkansız, sık durmayan hafif okçu saflarını kurşun delip geçmez, tam işler:
 * hafif zırh indirimi yalnız hafif piyadeye (kalkanlı, dağınık hücum) uygulanır.
 */
export function shotArmorMul(damageType: DamageType, armor: ArmorType, targetMelee = true): number {
  if (damageType !== 'mermi') return ARMOR_TABLE[damageType][armor];
  if (armor === 'hafif' && !targetMelee) return 1;
  return SMALL_ARMS_ARMOR[armor];
}

/** Pavez çarpanı: pavezli takım dururken menzilli hasar ve baskı azalır (yoksa 1). */
export function paviseMul(target: { type: UnitType; moving: boolean }): number {
  return target.type.pavise !== undefined && !target.moving ? target.type.pavise : 1;
}

/** Menzilli isabette hedefin aldığı hasar / moral çarpanı. */
export function rangedResist(target: UnitType, damageType: DamageType): { damage: number; suppression: number } {
  if (!isMeleeUnit(target)) return { damage: 1, suppression: 1 };
  // Hafif piyade (Azap, Milis) zırhsızdır: ok ona tam işler; okçu hafif piyadenin antisidir
  if (target.armor === 'hafif' && damageType === 'delici') return LIGHT_ARROW_RESIST;
  return { damage: MELEE_RANGED_RESIST.damage[damageType], suppression: MELEE_RANGED_RESIST.suppression };
}

/** Hafif piyadenin oka karşı çarpanı (ağır ve orta yakın dövüşçü MELEE_RANGED_RESIST'i kullanır). */
export const LIGHT_ARROW_RESIST = { damage: 1.15, suppression: 1.3 };

/** Hasar türü × zırh çarpanı. */
export const ARMOR_TABLE: Record<DamageType, Record<ArmorType, number>> = {
  delici: { hafif: 1, orta: 0.8, agir: 0.75 },
  mermi: { hafif: 1, orta: 1, agir: 0.9 },
  kesici: { hafif: 1, orta: 0.8, agir: 0.72 },
};
