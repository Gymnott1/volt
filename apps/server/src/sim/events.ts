/** Events emitted by the simulation and forwarded to clients by the room. */
import type {
  HitEvent,
  KillEvent,
  PickupEvent,
  ReloadEvent,
  ShotEvent,
  SwingEvent,
  ThrowEvent,
  ExplosionEvent,
} from '@street-arena/shared';

export type GameEvent =
  | { type: 'hit'; data: HitEvent }
  | { type: 'kill'; data: KillEvent }
  | { type: 'shot'; data: ShotEvent }
  | { type: 'swing'; data: SwingEvent }
  | { type: 'pickup'; data: PickupEvent }
  | { type: 'reload'; data: ReloadEvent }
  | { type: 'throw'; data: ThrowEvent }
  | { type: 'explosion'; data: ExplosionEvent };
