/** Simülasyona giren tek veri: tick numarasıyla damgalanmış komutlar. */
export interface MoveCommand {
  kind: 'move';
  squadIds: number[];
  x: number;
  z: number;
  /** Takımın varışta bakacağı yön (normalize edilmemiş olabilir). */
  faceX: number;
  faceZ: number;
}

export interface StopCommand {
  kind: 'stop';
  squadIds: number[];
}

/** Hedef takıma saldır: menzile girene kadar yaklaş, sonra ona ateş et. */
export interface AttackCommand {
  kind: 'attack';
  squadIds: number[];
  targetId: number;
}

/** Üste birim üretimi (kaynaklar yetiyorsa kuyruğa girer). */
export interface ProduceCommand {
  kind: 'produce';
  faction: number;
  unitType: string;
}

/** Üretim iptali: kuyruktaki o türden en son birim çıkar, bedeli tam olarak geri verilir. */
export interface CancelProduceCommand {
  kind: 'cancelProduce';
  faction: number;
  unitType: string;
}

/**
 * Toplanma noktası: tarafın üssünde üretilen takımlar doğunca buraya yürür.
 * clear verilirse (ya da nokta üssün dibindeyse) toplanma noktası kalkar.
 */
export interface RallyCommand {
  kind: 'rally';
  faction: number;
  x: number;
  z: number;
  clear?: boolean;
}

/** Kayıp tamamlama: dost bölgede takım tam kadroya ulaşana kadar asker eklenir. */
export interface ReinforceCommand {
  kind: 'reinforce';
  squadIds: number[];
}

/** Kuşatma silahıyla bir sur parçasını döv. */
export interface AttackWallCommand {
  kind: 'attackWall';
  squadIds: number[];
  wallId: number;
}

/**
 * Sura çık: takım surun iç tarafındaysa merdivenden (mevzi), dış tarafındaysa merdiven dayayarak (yalnızca yakın dövüş piyadesi).
 */
export interface MountWallCommand {
  kind: 'mountWall';
  squadIds: number[];
  wallId: number;
}

/** Şehir kapısını aç / kapat (yalnızca kapının sahibi). */
export interface GateCommand {
  kind: 'gate';
  faction: number;
  open: boolean;
  /** Yalnız bu kapı (ana kapı ya da poterne); verilmezse tarafın tüm kapıları. */
  wallId?: number;
}

/** Geri çekil: takım üsse koşar, yolda az hasar alır; üste canı ve morali yenilenir. */
export interface RetreatCommand {
  kind: 'retreat';
  squadIds: number[];
}

/** Pazar: bir parti akçe verip asker ya da barut al. */
export interface TradeCommand {
  kind: 'trade';
  faction: number;
  good: string;
}

/** Teknoloji araştır. */
export interface ResearchCommand {
  kind: 'research';
  faction: number;
  techId: string;
}

export type Command =
  | import('./commanders').CommanderOrder
  | MoveCommand
  | StopCommand
  | AttackCommand
  | ProduceCommand
  | CancelProduceCommand
  | RallyCommand
  | ReinforceCommand
  | AttackWallCommand
  | MountWallCommand
  | GateCommand
  | ResearchCommand
  | RetreatCommand
  | TradeCommand;

export interface StampedCommand {
  tick: number;
  command: Command;
}
