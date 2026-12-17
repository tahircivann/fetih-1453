import type { UnitType } from './content/units';
import type { Faction } from './ecs/world';

/** Takım: az sayıda olduğu için düz nesne; sıcak döngü askerler üzerinde döner. */
export interface Squad {
  id: number;
  name: string;
  faction: Faction;
  members: number[];
  /** Hedef (takım merkezi) ve varış yönü. */
  goalX: number;
  goalZ: number;
  faceX: number;
  faceZ: number;
  /** Her üyenin hedef slotu (dünya koordinatı), emir anında hesaplanır. */
  slotX: number[];
  slotZ: number[];
  moving: boolean;
  /** Flow field hedef hücresi. */
  flowCellX: number;
  flowCellZ: number;

  type: UnitType;
  /** Geri çekilme noktası (üs). */
  homeX: number;
  homeZ: number;
  /** 0–100. */
  morale: number;
  experience: number;
  lastEngagedTick: number;
  moraleState: MoraleState;
  /** Son ateş altında kalınan tick. */
  lastSuppressedTick: number;
  incomingFire?: Map<number, { tick: number; dx: number; dz: number }>;
  crossfireUntil?: number;
  /** Oyuncunun seçtiği hedef takım (saldırı emri) veya -1. */
  attackTarget: number;
  /** Kuşatma silahının dövdüğü sur parçası (−1 = yok). */
  siegeWall: number;
  /** Sur mevzisi: takımın çıktığı / çıkmaya gittiği sur parçası (−1 = yok). */
  post: number;
  /** Mevzi aşaması: merdiven / merdivenle tırmanma ve sur üstünde tutma. */
  postMode: PostMode;
  postPhase: PostPhase;
  postTimer: number;
  /** Menzil çarpanı (sur üstünde > 1). */
  rangeMul: number;
  /** Şu an ateş edilen takım veya -1. */
  currentTarget: number;
  /** Hareket hızı çarpanı (moral). */
  speedMul: number;
  /** Takım tamamen yok oldu. */
  destroyed: boolean;
  /** Kayıp tamamlama sürüyor; bir sonraki askere kalan tick. */
  reinforcing: boolean;
  reinforceTimer: number;
  /** Oyuncunun verdiği geri çekilme: üsse varana kadar emir dinlemez, savaşmaz, az hasar alır. */
  retreating: boolean;
  /** Dövüşteyken hareket emri aldı: hedefe varana kadar yakın dövüşe girmez (kopar). */
  disengaging: boolean;
  /** Kopuştan sonra yerini korur: kendiliğinden hücuma kalkmaz, yalnız dibindekiyle dövüşür (yeni emre kadar). */
  holdGround: boolean;
}

/** Bozgundaki ya da geri çekilen takım savaşmaz ve nokta tutmaz. */
export function isFleeing(s: Squad): boolean {
  return s.moraleState === 'bozgun' || s.retreating;
}

/** Geri çekilen takımın aldığı hasar çarpanı. */
export const RETREAT_DAMAGE_MUL = 0.5;
/** Geri çekilen takımın hız çarpanı. */
export const RETREAT_SPEED_MUL = 1.3;

export type PostMode = 'none' | 'stairs' | 'ladder';
export type PostPhase = 'approach' | 'prepare' | 'climb' | 'held';

export type MoraleState = 'normal' | 'sarsilmis' | 'bozgun';

export const FORMATION_SPACING = 1.7;

/**
 * Yerel formasyon ofseti: x = sağ, z = geri. İki sıralı hat düzeni.
 * Örn. 5 kişi: önde 3, arkada 2.
 */
export function formationOffset(slot: number, size: number): [number, number] {
  const perRow = Math.max(1, Math.ceil(size / 2));
  const row = Math.floor(slot / perRow);
  const col = slot % perRow;
  const inRow = Math.min(perRow, size - row * perRow);
  const right = (col - (inRow - 1) / 2) * FORMATION_SPACING;
  const back = row * FORMATION_SPACING;
  return [right, back];
}

export const VETERAN_XP = [20, 50, 90] as const;

export function veteranRank(s: Squad): number {
  if (s.experience >= VETERAN_XP[2]) return 3;
  if (s.experience >= VETERAN_XP[1]) return 2;
  return s.experience >= VETERAN_XP[0] ? 1 : 0;
}

export function earnExperience(s: Squad, amount: number) {
  s.experience = Math.min(VETERAN_XP[2], s.experience + amount);
}

export function loseMorale(s: Squad, amount: number) {
  s.morale = Math.max(0, s.morale - amount * (veteranRank(s) === 3 ? 0.85 : 1));
}
