/**
 * Turns authoritative server events into feedback: animations, hit flashes, damage numbers,
 * camera shake, tracers, kill feed, death screen and sounds. Purely cosmetic.
 */
import type {
  ExplosionEvent,
  ThrowEvent,
  HitEvent,
  KillEvent,
  PickupEvent,
  ReloadEvent,
  ShotEvent,
  SwingEvent,
} from '@street-arena/shared';
import type { AudioEngine } from '../audio/audio';
import type { FollowCamera } from '../render/camera';
import type { CharacterView } from '../render/character';
import type { Effects } from '../render/effects';
import type { DeathScreen } from '../ui/deathScreen';
import type { Hud } from '../ui/hud';
import { toast } from '../ui/share';

export interface FeedbackContext {
  localId: () => string;
  character: (id: string) => CharacterView | undefined;
  /** Rendered position of a player (for positional sounds / effects). */
  position: (id: string) => { x: number; z: number } | undefined;
  listener: () => { x: number; z: number };
  effects: Effects;
  hud: Hud;
  camera: FollowCamera;
  death: DeathScreen;
  audio: AudioEngine;
}

export class Feedback {
  constructor(private readonly ctx: FeedbackContext) {}

  private distanceToListener(x: number, z: number): number {
    const l = this.ctx.listener();
    return Math.hypot(x - l.x, z - l.z);
  }

  onSwing(e: SwingEvent): void {
    if (e.attackerId === this.ctx.localId()) return; // already predicted locally
    this.ctx.character(e.attackerId)?.playAttack(e.weapon, e.combo);
    const p = this.ctx.position(e.attackerId);
    if (p)
      this.ctx.audio.play(e.weapon === 'fists' ? 'swing_light' : 'swing', this.distanceToListener(p.x, p.z));
  }

  onShot(e: ShotEvent): void {
    const local = e.shooterId === this.ctx.localId();
    for (let i = 0; i + 1 < e.ends.length; i += 2) {
      this.ctx.effects.tracer(e.fromX, e.fromZ, e.ends[i] ?? e.fromX, e.ends[i + 1] ?? e.fromZ);
    }
    if (!local) {
      this.ctx.character(e.shooterId)?.playAttack(e.weapon, 1);
      this.ctx.effects.muzzleFlash(e.fromX, e.fromZ);
      this.ctx.audio.play(
        e.weapon === 'shotgun' ? 'shotgun' : 'pistol',
        this.distanceToListener(e.fromX, e.fromZ),
      );
    }
    // small impact puffs at the ends
    for (let i = 0; i + 1 < e.ends.length; i += 2) {
      this.ctx.effects.burst(e.ends[i] ?? 0, 1.1, e.ends[i + 1] ?? 0, 0xd8cfc0, 3, 1.5, 0.25);
    }
  }

  onHit(e: HitEvent): void {
    const localId = this.ctx.localId();
    const target = this.ctx.character(e.targetId);
    target?.flash();
    const mine = e.targetId === localId;
    this.ctx.effects.burst(e.x, 1.2, e.z, e.absorbed > 0 ? 0x7fc4ff : 0xff3b3b, 10, 3.5, 0.4);
    this.ctx.effects.damageNumber(e.x, e.z, e.damage, mine, e.headshot === true);
    if (e.headshot && e.attackerId === localId) this.ctx.audio.play('kill_confirm', 0);
    const dist = this.distanceToListener(e.x, e.z);
    this.ctx.audio.play(e.weapon === 'pistol' || e.weapon === 'shotgun' ? 'impact' : 'punch', dist);
    if (mine) {
      this.ctx.camera.shake(0.35);
      this.ctx.hud.damageFlash();
    } else if (e.attackerId === localId) {
      this.ctx.camera.shake(0.08);
    }
  }

  onKill(e: KillEvent): void {
    const localId = this.ctx.localId();
    this.ctx.hud.addKill(e, localId);
    const p = this.ctx.position(e.victimId);
    if (p) {
      this.ctx.effects.burst(p.x, 1.0, p.z, 0xff5a36, 36, 5, 0.8);
      this.ctx.effects.ring(p.x, p.z, 0xff5a36, 2.4, 0.5);
      this.ctx.audio.play('death', this.distanceToListener(p.x, p.z));
    }
    if (e.victimId === localId) {
      this.ctx.death.showFor(e);
      this.ctx.camera.shake(0.6);
    } else if (e.killerId === localId) {
      this.ctx.audio.play('kill_confirm', 0);
    }
  }

  onThrow(e: ThrowEvent): void {
    if (e.playerId !== this.ctx.localId()) this.ctx.character(e.playerId)?.playGesture();
    const p = this.ctx.position(e.playerId);
    if (p) this.ctx.audio.play('throw', this.distanceToListener(p.x, p.z));
  }

  onExplosion(e: ExplosionEvent): void {
    const fx = this.ctx.effects;
    fx.burst(e.x, 0.6, e.z, 0xffa53a, 60, 9, 0.7);
    fx.burst(e.x, 0.4, e.z, 0x6b6b6b, 40, 4, 1.2);
    fx.ring(e.x, e.z, 0xffcf6b, e.radius, 0.45);
    fx.muzzleFlash(e.x, e.z);
    const d = this.distanceToListener(e.x, e.z);
    this.ctx.audio.play('explosion', Math.max(0, d - 4));
    if (d < 14) this.ctx.camera.shake(0.8 * (1 - d / 14) + 0.15);
  }

  onReload(e: ReloadEvent): void {
    const p = this.ctx.position(e.playerId);
    if (p) this.ctx.audio.play('reload', this.distanceToListener(p.x, p.z));
  }

  onPickup(e: PickupEvent): void {
    const mine = e.playerId === this.ctx.localId();
    const fx = this.ctx.effects;
    switch (e.kind) {
      case 'coin_gold':
        fx.burst(e.x, 0.6, e.z, 0xffc83d, mine ? 14 : 8, 3, 0.45);
        break;
      case 'coin_silver':
        fx.burst(e.x, 0.6, e.z, 0xdfe6ee, mine ? 8 : 5, 2.5, 0.35);
        break;
      case 'armor':
        fx.ring(e.x, e.z, 0x4aa8ff, 1.6);
        fx.burst(e.x, 0.8, e.z, 0x4aa8ff, 16, 3);
        break;
      case 'medkit':
        fx.ring(e.x, e.z, 0x3ecf6b, 1.6);
        fx.burst(e.x, 0.8, e.z, 0x3ecf6b, 16, 3);
        break;
      case 'tracker':
        fx.ring(e.x, e.z, 0xffc83d, 2.2);
        fx.burst(e.x, 0.9, e.z, 0xffc83d, 26, 4);
        if (mine) toast('Golden tracker! Open Targets (J / pause menu) to find any player');
        break;
      default:
        fx.ring(e.x, e.z, 0xffb627, 1.4);
        break;
    }
    if (mine) {
      const sound = e.kind === 'coin_gold' || e.kind === 'coin_silver' ? 'coin' : 'pickup';
      this.ctx.audio.play(sound, 0, e.kind === 'coin_gold' ? 1.25 : 1);
    }
  }
}
