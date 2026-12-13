/**
 * Savaş istatistiği: kim kime ne kadar hasar verdi, kim kaç asker öldürdü, kim kaç asker kaybetti.
 * Yalnız sayar; simülasyonun gidişatını ve rastlantı üretecini etkilemez (belirlenimcilik korunur).
 * Kaynak anahtarı birim türü (ör. 'okcu') ya da birimsiz kaynaklar: 'kule', 'ordugah', 'sur' (surdan düşme).
 */

/** Birimsiz hasar kaynakları. */
export type StatSourceExtra = 'kule' | 'ordugah' | 'sur';

export interface UnitStat {
  /** Öldürdüğü düşman asker. */
  kills: number;
  /** Kaybettiği asker. */
  losses: number;
  /** Düşmana verdiği hasar (can). */
  damageDealt: number;
  /** Düşmandan aldığı hasar (can). */
  damageTaken: number;
}

export interface Gathered {
  asker: number;
  akce: number;
  barut: number;
}

export class BattleStats {
  /** Taraf → kaynak anahtarı → istatistik (ekleme sırası korunur). */
  readonly units: Map<string, UnitStat>[] = [new Map(), new Map()];
  /** Maç boyunca toplanan kaynak (gelirden). */
  readonly gathered: Gathered[] = [
    { asker: 0, akce: 0, barut: 0 },
    { asker: 0, akce: 0, barut: 0 },
  ];

  get(faction: number, key: string): UnitStat {
    const m = this.units[faction];
    let s = m.get(key);
    if (!s) {
      s = { kills: 0, losses: 0, damageDealt: 0, damageTaken: 0 };
      m.set(key, s);
    }
    return s;
  }

  /** Hasarı kaydet (can düşürülmeden önce çağrılır); verilen gerçek hasar kalan canla sınırlıdır. */
  damage(srcFaction: number, srcKey: string, victimFaction: number, victimKey: string, amount: number, victimHp: number) {
    const real = Math.max(0, Math.min(amount, victimHp));
    this.get(srcFaction, srcKey).damageDealt += real;
    this.get(victimFaction, victimKey).damageTaken += real;
  }

  kill(srcFaction: number, srcKey: string) {
    this.get(srcFaction, srcKey).kills++;
  }

  loss(faction: number, key: string) {
    this.get(faction, key).losses++;
  }
}
