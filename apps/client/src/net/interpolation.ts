/** Snapshot interpolation for remote entities (~100 ms render delay). */
import { lerp, lerpAngle } from '@street-arena/shared';

interface Snapshot {
  t: number;
  x: number;
  z: number;
  aim: number;
  /** Feet height (m), roll flag and airborne flag at this snapshot. */
  h: number;
  roll: boolean;
  air: boolean;
}

export interface Sample {
  x: number;
  z: number;
  aim: number;
  h: number;
  roll: boolean;
  air: boolean;
}

const MAX_SNAPSHOTS = 32;
/** If two consecutive snapshots are further apart than this, don't interpolate (respawn / teleport). */
const TELEPORT_DISTANCE = 4;

export class SnapshotBuffer {
  private snaps: Snapshot[] = [];

  push(t: number, x: number, z: number, aim: number, h = 0, roll = false, air = false): void {
    this.snaps.push({ t, x, z, aim, h, roll, air });
    if (this.snaps.length > MAX_SNAPSHOTS) this.snaps.shift();
  }

  /** Samples the state at `renderTime` (ms, performance.now() timeline). */
  sample(renderTime: number): Sample | null {
    const s = this.snaps;
    if (s.length === 0) return null;
    const first = s[0];
    if (!first) return null;
    if (renderTime <= first.t)
      return { x: first.x, z: first.z, aim: first.aim, h: first.h, roll: first.roll, air: first.air };
    for (let i = s.length - 1; i >= 1; i -= 1) {
      const a = s[i - 1];
      const b = s[i];
      if (!a || !b) continue;
      if (renderTime >= a.t && renderTime <= b.t) {
        if (Math.hypot(b.x - a.x, b.z - a.z) > TELEPORT_DISTANCE) return { ...b };
        const span = b.t - a.t;
        const k = span > 0 ? (renderTime - a.t) / span : 1;
        return {
          x: lerp(a.x, b.x, k),
          z: lerp(a.z, b.z, k),
          aim: lerpAngle(a.aim, b.aim, k),
          h: lerp(a.h, b.h, k),
          roll: k < 0.5 ? a.roll : b.roll,
          air: k < 0.5 ? a.air : b.air,
        };
      }
    }
    const last = s[s.length - 1];
    return last ? { x: last.x, z: last.z, aim: last.aim, h: last.h, roll: last.roll, air: last.air } : null;
  }
}
