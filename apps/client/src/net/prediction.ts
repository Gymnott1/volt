/**
 * Own-player client-side prediction + server reconciliation.
 * Runs the exact shared mover (walk / sprint / jump / roll) the server uses, with the same dt.
 */
import {
  RECONCILE_SNAP_DISTANCE,
  TICK_DT,
  initialMover,
  stepMover,
  type InputMessage,
  type MoverState,
  type Vec2,
} from '@street-arena/shared';

interface PendingInput {
  input: InputMessage;
  slowed: boolean;
}

/** Exponential decay rate for the visual correction offset (1/s). */
const CORRECTION_DECAY = 12;

export class Predictor {
  /** Predicted mover state after the latest local input. */
  state: MoverState = initialMover(0, 0);
  /** Position before the latest local input (for render interpolation between steps). */
  prevPos: Vec2 = { x: 0, z: 0 };
  /** Visual-only offset that smoothly hides small reconciliation corrections. */
  offset: Vec2 = { x: 0, z: 0 };
  private pending: PendingInput[] = [];
  private initialized = false;

  get pos(): Vec2 {
    return { x: this.state.x, z: this.state.z };
  }

  reset(server: MoverState): void {
    this.state = { ...server };
    this.prevPos = { x: server.x, z: server.z };
    this.offset = { x: 0, z: 0 };
    this.pending = [];
    this.initialized = true;
  }

  get isInitialized(): boolean {
    return this.initialized;
  }

  /** Applies a just-sent input locally. */
  applyLocal(input: InputMessage, slowed: boolean): void {
    this.prevPos = this.pos;
    this.state = stepMover(this.state, input, slowed, TICK_DT);
    this.pending.push({ input, slowed });
    if (this.pending.length > 120) this.pending.shift();
  }

  /** Reconciles against the authoritative mover state for input `ack`. */
  reconcile(server: MoverState, ack: number): void {
    if (!this.initialized) {
      this.reset(server);
      return;
    }
    this.pending = this.pending.filter((p) => p.input.seq > ack);
    let s: MoverState = { ...server };
    for (const pi of this.pending) s = stepMover(s, pi.input, pi.slowed, TICK_DT);

    const ex = this.state.x - s.x;
    const ez = this.state.z - s.z;
    const err = Math.hypot(ex, ez);
    if (err > RECONCILE_SNAP_DISTANCE) {
      // Large error: snap to the authoritative result.
      this.offset = { x: 0, z: 0 };
      this.prevPos = { x: s.x, z: s.z };
    } else if (err > 1e-4) {
      // Small error: correct the simulation now, smooth it out visually.
      this.offset = { x: this.offset.x + ex, z: this.offset.z + ez };
      this.prevPos = { x: this.prevPos.x - ex, z: this.prevPos.z - ez };
    }
    this.state = s;
  }

  /** Render position: interpolated between steps, plus the decaying correction offset. */
  renderPos(alpha: number, dt: number): Vec2 {
    const k = Math.exp(-CORRECTION_DECAY * dt);
    this.offset = { x: this.offset.x * k, z: this.offset.z * k };
    return {
      x: this.prevPos.x + (this.state.x - this.prevPos.x) * alpha + this.offset.x,
      z: this.prevPos.z + (this.state.z - this.prevPos.z) * alpha + this.offset.z,
    };
  }

  get pendingCount(): number {
    return this.pending.length;
  }
}
