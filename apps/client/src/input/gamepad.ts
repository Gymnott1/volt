/**
 * Gamepad support (Standard Gamepad layout: Xbox / PlayStation / most Bluetooth pads).
 * Left stick move · right stick aim · RT attack · LT sprint · A jump · B roll · X use ·
 * Y swap weapon · RB grenade · LB reload · D-pad ←/→ rotate camera, ↑/↓ zoom ·
 * Start pause · Back scoreboard · R3 reset camera.
 */
export interface PadState {
  connected: boolean;
  moveX: number;
  moveZ: number;
  /** Right stick in screen space (x right, z down), magnitude 0..1. */
  aimX: number;
  aimZ: number;
  attack: boolean;
  sprint: boolean;
  /** Edge-triggered presses since the last poll. */
  jump: boolean;
  roll: boolean;
  interact: boolean;
  swap: boolean;
  grenade: boolean;
  reload: boolean;
  crouch: boolean;
  pause: boolean;
  /** R3: reset the camera view. */
  resetView: boolean;
  /** D-pad down held: shield (tap = wall, hold = 360° dome). */
  barrier: boolean;
  /** D-pad up: step the camera zoom (near → default → far). */
  zoomStep: boolean;
  scoreboard: boolean;
  /** Held camera controls. */
  camYaw: number;
  camZoom: number;
}

const DEADZONE = 0.22;

function axis(v: number | undefined): number {
  const x = v ?? 0;
  if (Math.abs(x) < DEADZONE) return 0;
  return Math.sign(x) * ((Math.abs(x) - DEADZONE) / (1 - DEADZONE));
}

const EMPTY: PadState = {
  connected: false,
  moveX: 0,
  moveZ: 0,
  aimX: 0,
  aimZ: 0,
  attack: false,
  sprint: false,
  jump: false,
  roll: false,
  interact: false,
  swap: false,
  grenade: false,
  reload: false,
  crouch: false,
  pause: false,
  resetView: false,
  barrier: false,
  zoomStep: false,
  scoreboard: false,
  camYaw: 0,
  camZoom: 0,
};

export class GamepadInput {
  private prev: boolean[] = [];
  onConnect: (name: string | null) => void = () => {};

  constructor() {
    window.addEventListener('gamepadconnected', (e) => this.onConnect(e.gamepad.id));
    window.addEventListener('gamepaddisconnected', () => this.onConnect(null));
  }

  poll(): PadState {
    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    const pad = Array.from(pads).find((p): p is Gamepad => p !== null && p.connected);
    if (!pad) {
      this.prev = [];
      return EMPTY;
    }
    const b = pad.buttons.map((x) => x.pressed || x.value > 0.5);
    const pressed = (i: number): boolean => (b[i] ?? false) && !(this.prev[i] ?? false);
    const held = (i: number): boolean => b[i] ?? false;
    let mx = axis(pad.axes[0]);
    let mz = axis(pad.axes[1]);
    const ml = Math.hypot(mx, mz);
    if (ml > 1) {
      mx /= ml;
      mz /= ml;
    }
    const state: PadState = {
      connected: true,
      moveX: mx,
      moveZ: mz,
      aimX: axis(pad.axes[2]),
      aimZ: axis(pad.axes[3]),
      attack: (pad.buttons[7]?.value ?? 0) > 0.35,
      sprint: (pad.buttons[6]?.value ?? 0) > 0.35,
      jump: pressed(0),
      roll: pressed(1),
      interact: pressed(2),
      swap: pressed(3),
      grenade: pressed(5),
      reload: pressed(4),
      crouch: pressed(10),
      pause: pressed(9),
      resetView: pressed(11),
      barrier: held(13),
      zoomStep: pressed(12),
      scoreboard: held(8),
      camYaw: (held(15) ? 1 : 0) - (held(14) ? 1 : 0),
      camZoom: 0,
    };
    this.prev = b;
    return state;
  }
}
