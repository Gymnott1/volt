/**
 * Client game session: sends inputs at 20 Hz, predicts the local player, interpolates others,
 * renders the world and drives the HUD. It never decides game outcomes — the server does.
 */
import * as THREE from 'three';
import {
  ClientMsg,
  INTERPOLATION_DELAY_MS,
  INPUT_SEND_RATE,
  ServerMsg,
  TICK_MS,
  angleFromDir,
  type InputMessage,
  type KickedEvent,
} from '@street-arena/shared';
import type { InputController } from '../input/input';
import type { ArenaRoom } from '../net/connection';
import { SnapshotBuffer } from '../net/interpolation';
import { Predictor } from '../net/prediction';
import type { PlayerView } from '../net/stateTypes';
import type { ModelLibrary } from '../render/assets';
import { FollowCamera } from '../render/camera';
import { CharacterView } from '../render/character';
import type { SceneContext } from '../render/scene';
import type { Hud } from '../ui/hud';
import type { NameTags } from '../ui/nameTags';

const STEP_MS = 1000 / INPUT_SEND_RATE;
const MAX_STEPS_PER_FRAME = 4;
/** Assumed server-side holding time (queue wait + patch interval) subtracted from ack RTT. */
const SERVER_HOLD_MS = TICK_MS / 2;
const MAX_PING_SAMPLE_MS = 1500;

interface RemoteEntity {
  view: CharacterView;
  buffer: SnapshotBuffer;
  lastX: number;
  lastZ: number;
}

export interface GameCallbacks {
  onExit: (reason: string | null) => void;
}

export class Game {
  private readonly cameraRig: FollowCamera;
  private readonly predictor = new Predictor();
  private readonly remotes = new Map<string, RemoteEntity>();
  private local: CharacterView | null = null;
  private seq = 0;
  private acc = 0;
  private lastFrame = 0;
  private rafId = 0;
  private running = false;
  private readonly sentAt = new Map<number, number>();
  private lastAck = 0;
  private pingMs: number | null = null;
  private aim = 0;
  private readonly raycaster = new THREE.Raycaster();
  private readonly aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.9);
  private readonly aimPoint = new THREE.Vector3();
  private readonly ndc = new THREE.Vector2();
  private kickReason: string | null = null;
  private localRender = { x: 0, z: 0 };

  constructor(
    private readonly ctx: SceneContext,
    private readonly models: ModelLibrary,
    private readonly room: ArenaRoom,
    private readonly input: InputController,
    private readonly hud: Hud,
    private readonly tags: NameTags,
    private readonly callbacks: GameCallbacks,
  ) {
    this.cameraRig = new FollowCamera(ctx.camera);
  }

  get localId(): string {
    return this.room.sessionId;
  }

  start(): void {
    this.room.onStateChange(() => this.onPatch());
    this.room.onMessage(ServerMsg.Kicked, (m: KickedEvent) => {
      this.kickReason = m.reason;
    });
    this.room.onMessage('*', () => {
      // Effect events are handled by later systems; unknown types are ignored.
    });
    this.room.onLeave((code) => {
      const reason =
        this.kickReason !== null
          ? 'You were disconnected by the server.'
          : code === 1000 || code === 4000
            ? null
            : 'Connection lost.';
      this.stop();
      this.callbacks.onExit(reason);
    });
    this.input.enabled = true;
    this.input.onScoreboard = (v) => this.hud.setScoreboard(v);
    this.hud.reset();
    this.hud.setVisible(true);
    this.running = true;
    this.lastFrame = performance.now();
    this.rafId = requestAnimationFrame(this.frame);
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    cancelAnimationFrame(this.rafId);
    this.input.enabled = false;
    this.input.clear();
    this.hud.setVisible(false);
    this.tags.clearAll();
    for (const r of this.remotes.values()) r.view.dispose();
    this.remotes.clear();
    this.local?.dispose();
    this.local = null;
  }

  async leave(): Promise<void> {
    this.stop();
    await this.room.leave(true).catch(() => undefined);
  }

  private onPatch(): void {
    const now = performance.now();
    const state = this.room.state;
    state.players.forEach((p, id) => {
      if (id === this.localId) {
        this.onLocalPatch(p, now);
        return;
      }
      let r = this.remotes.get(id);
      if (!r) {
        const view = new CharacterView(id, this.models, false, p.isBot);
        this.ctx.scene.add(view.root);
        r = { view, buffer: new SnapshotBuffer(), lastX: p.x, lastZ: p.z };
        this.remotes.set(id, r);
      }
      r.buffer.push(now, p.x, p.z, p.aim);
    });
    for (const id of [...this.remotes.keys()]) {
      if (!state.players.get(id)) {
        this.remotes.get(id)?.view.dispose();
        this.remotes.delete(id);
        this.tags.remove(id);
      }
    }
  }

  private onLocalPatch(p: PlayerView, now: number): void {
    if (!this.local) {
      this.local = new CharacterView(this.localId, this.models, true, false);
      this.ctx.scene.add(this.local.root);
      this.predictor.reset(p.x, p.z);
      this.cameraRig.snapTo(p.x, p.z);
    }
    if (!p.alive) {
      this.predictor.reset(p.x, p.z);
    } else {
      this.predictor.reconcile(p.x, p.z, p.ack);
    }
    if (p.ack > this.lastAck) {
      const sent = this.sentAt.get(p.ack);
      if (sent !== undefined) {
        const sample = Math.max(1, now - sent - SERVER_HOLD_MS);
        // Ignore samples from stalled frames / backgrounded tabs.
        if (sample < MAX_PING_SAMPLE_MS) {
          this.pingMs = this.pingMs === null ? sample : this.pingMs * 0.85 + sample * 0.15;
        }
      }
      for (const s of this.sentAt.keys()) if (s <= p.ack) this.sentAt.delete(s);
      this.lastAck = p.ack;
    }
  }

  private localState(): PlayerView | undefined {
    return this.room.state.players.get(this.localId);
  }

  private updateAim(): void {
    this.raycaster.setFromCamera(this.ndc, this.ctx.camera);
    if (this.raycaster.ray.intersectPlane(this.aimPlane, this.aimPoint)) {
      const dx = this.aimPoint.x - this.localRender.x;
      const dz = this.aimPoint.z - this.localRender.z;
      if (dx * dx + dz * dz > 0.04) this.aim = angleFromDir(dx, dz);
    }
  }

  /** One fixed input step: sample → send → predict. */
  private inputStep(now: number): void {
    const me = this.localState();
    const s = this.input.sample();
    this.ndc.set(s.mouseNdcX, s.mouseNdcY);
    this.updateAim();
    this.seq += 1;
    const msg: InputMessage = {
      seq: this.seq,
      moveX: s.moveX,
      moveZ: s.moveZ,
      aim: Math.round(this.aim * 1000) / 1000,
      attack: s.attack,
      interact: s.interact,
      reload: s.reload,
    };
    this.room.send(ClientMsg.Input, msg);
    this.sentAt.set(this.seq, now);
    if (this.sentAt.size > 200) {
      const first = this.sentAt.keys().next().value;
      if (first !== undefined) this.sentAt.delete(first);
    }
    if (me?.alive && this.predictor.isInitialized) {
      this.predictor.applyLocal(msg, me.slowed || s.attack);
    }
  }

  private readonly frame = (now: number): void => {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, Math.max(0, now - this.lastFrame) / 1000);
    this.lastFrame = now;

    this.acc += dt * 1000;
    let steps = 0;
    while (this.acc >= STEP_MS && steps < MAX_STEPS_PER_FRAME) {
      this.inputStep(now);
      this.acc -= STEP_MS;
      steps += 1;
    }
    if (steps === MAX_STEPS_PER_FRAME) this.acc = 0;

    this.renderFrame(now, dt);
  };

  private renderFrame(now: number, dt: number): void {
    const state = this.room.state;
    const me = this.localState();
    const camera = this.ctx.camera;

    // Local player (predicted).
    if (me && this.local) {
      const alpha = Math.min(1, this.acc / STEP_MS);
      const pos = me.alive ? this.predictor.renderPos(alpha, dt) : { x: me.x, z: me.z };
      const moved = Math.hypot(pos.x - this.localRender.x, pos.z - this.localRender.z) / Math.max(dt, 1e-3);
      this.localRender = pos;
      this.local.setTransform(pos.x, pos.z, me.alive ? this.aim : me.aim);
      this.local.setMoving(moved);
      this.local.setDead(!me.alive);
      this.local.setProtected(me.protected);
      this.local.setWeapon(me.weapon);
      this.local.update(dt);
      this.cameraRig.update(pos.x, pos.z, dt);
      this.hud.updateLocal(me);
      this.tags.update(this.localId, me.name, pos.x, pos.z, me.hp / 100, me.alive, false, camera);
    }

    // Remote players (interpolated ~100 ms in the past).
    const renderTime = now - INTERPOLATION_DELAY_MS;
    for (const [id, r] of this.remotes) {
      const p = state.players.get(id);
      const s = r.buffer.sample(renderTime);
      if (!p || !s) continue;
      const speed = Math.hypot(s.x - r.lastX, s.z - r.lastZ) / Math.max(dt, 1e-3);
      r.lastX = s.x;
      r.lastZ = s.z;
      r.view.setTransform(s.x, s.z, s.aim);
      r.view.setMoving(speed);
      r.view.setDead(!p.alive);
      r.view.setProtected(p.protected);
      r.view.setWeapon(p.weapon);
      r.view.update(dt);
      this.tags.update(id, p.name, s.x, s.z, p.hp / 100, p.alive, p.isBot, camera);
    }

    const all: PlayerView[] = [];
    state.players.forEach((p) => all.push(p));
    this.hud.updatePlayers(all, this.localId);
    this.hud.setPing(this.pingMs);
    this.hud.tick(now);

    this.ctx.render();
  }
}
