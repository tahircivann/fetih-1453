/** Domain event'ler: simülasyon yayınlar, ses / HUD / kamera dinler. Tick sonunda toplu yayınlanır. */
export type DomainEvent =
  | { kind: 'TakimEmirAldi'; tick: number; squadId: number; x: number; z: number }
  | { kind: 'TakimHedefeUlasti'; tick: number; squadId: number }
  | { kind: 'TakimDurdu'; tick: number; squadId: number }
  | { kind: 'TakimSaldiriyor'; tick: number; squadId: number; targetId: number }
  | { kind: 'AskerOldu'; tick: number; squadId: number; entity: number }
  | { kind: 'TakimYokOldu'; tick: number; squadId: number }
  | { kind: 'TakimSarsildi'; tick: number; squadId: number }
  | { kind: 'TakimBozgunaUgradi'; tick: number; squadId: number }
  | { kind: 'TakimToparlandi'; tick: number; squadId: number }
  | { kind: 'TakimGeriCekiliyor'; tick: number; squadId: number }
  | { kind: 'TakimUsseVardi'; tick: number; squadId: number }
  | { kind: 'TakimHucumEtti'; tick: number; squadId: number; targetId: number }
  | { kind: 'TakviyeGeldi'; tick: number; squadId: number }
  | { kind: 'TakviyeReddedildi'; tick: number; squadId: number; reason: string }
  | { kind: 'TopAtesi'; tick: number; squadId: number; x: number; z: number }
  | { kind: 'MermiDustu'; tick: number; x: number; z: number; wall: boolean }
  | { kind: 'OkIsabeti' | 'KilicTemasi'; tick: number; x: number; z: number }
  | { kind: 'MenzilliAtes'; count: number; x: number; z: number; tick: number; squadId: number; projectile: string }
  | { kind: 'SurDovuluyor'; tick: number; squadId: number; wallId: number }
  | { kind: 'SurHasarAldi'; tick: number; wallId: number; hpPct: number }
  | { kind: 'SurYikildi'; tick: number; wallId: number; x: number; z: number }
  | { kind: 'KapiDurumu'; tick: number; faction: number; open: boolean }
  | { kind: 'KapiZorlaniyor'; tick: number; squadId: number }
  | { kind: 'SuraCikti'; tick: number; squadId: number; wallId: number }
  | { kind: 'MerdivenDayandi'; tick: number; squadId: number; wallId: number }
  | { kind: 'SurdanDustu'; tick: number; squadId: number; count: number }
  | { kind: 'SurEmriReddedildi'; tick: number; squadId: number; reason: string }
  | { kind: 'NoktaElegecti'; tick: number; pointId: number; faction: number }
  | { kind: 'NoktaNotrlesti'; tick: number; pointId: number; previous: number }
  | { kind: 'UretimBasladi'; tick: number; faction: number; unitType: string }
  | { kind: 'UretimTamamlandi'; tick: number; faction: number; squadId: number }
  | { kind: 'UretimIptalEdildi'; tick: number; faction: number; unitType: string }
  | { kind: 'UretimReddedildi'; tick: number; faction: number; unitType: string; reason: string }
  | { kind: 'TeknolojBasladi'; tick: number; faction: number; techId: string }
  | { kind: 'TeknolojiTamamlandi'; tick: number; faction: number; techId: string }
  | { kind: 'TeknolojReddedildi'; tick: number; faction: number; techId: string; reason: string }
  | { kind: 'TicaretYapildi'; tick: number; faction: number; good: string; akce: number; got: number }
  | { kind: 'TicaretReddedildi'; tick: number; faction: number; good: string; reason: string }
  | { kind: 'Yagma'; tick: number; faction: number; asker: number; akce: number; barut: number }
  | { kind: 'MerkezAtesi'; tick: number; faction: number }
  | { kind: 'MerkezHasarAldi'; tick: number; faction: number; hpPct: number }
  | { kind: 'MerkezYikildi'; tick: number; faction: number }
  | { kind: 'MacBitti'; tick: number; winner: number; reason: 'zafer' | 'imha' | 'merkez' };
