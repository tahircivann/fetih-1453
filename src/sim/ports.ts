import type { Command } from './commands';
import type { DomainEvent } from './events';

/** İçeri port: oyuncu girdisi, yapay zeka, ağ veya replay bu arayüzü uygular. */
export interface CommandSource {
  drain(tick: number): Command[];
}

/** Dışarı port: ses, HUD, kamera gibi adapter'lar olayları buradan alır. */
export interface DomainEventSink {
  publish(event: DomainEvent): void;
}
