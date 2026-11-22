/**
 * Input from every device → one intent snapshot. Keyboard + mouse, gamepad and touch can be
 * mixed; whichever was used last drives HUD hints. Produces intents only — never positions.
 */
import { GamepadInput } from './gamepad';
import { TouchControls, type TouchAction } from './touch';

export type InputDevice = 'kbm' | 'gamepad' | 'touch';

export interface InputSnapshot {
  /** Screen-space move (x right, z down), magnitude ≤ 1 — converted to world space by the camera. */
  moveX: number;
  moveZ: number;
  attack: boolean;
  interact: boolean;
  reload: boolean;
  jump: boolean;
  roll: boolean;
  sprint: boolean;
  crouch: boolean;
  throw: boolean;
  drop: boolean;
  /** 0 = none, 1 fists, 2 melee, 3 gun, 4 next. */
  slot: number;
  /** Mouse position in normalized device coordinates (-1..1). */
  mouseNdcX: number;
  mouseNdcY: number;
  /** Stick / touch aim in screen space (x right, z down), or null when aiming with the mouse. */
  aimStick: { x: number; z: number } | null;
  device: InputDevice;
}

const KEY_UP = new Set(['KeyW', 'ArrowUp']);
const KEY_DOWN = new Set(['KeyS', 'ArrowDown']);
const KEY_LEFT = new Set(['KeyA', 'ArrowLeft']);
const KEY_RIGHT = new Set(['KeyD', 'ArrowRight']);

type Latch = 'interact' | 'reload' | 'attack' | 'jump' | 'roll' | 'throw' | 'drop';

export class InputController {
  private keys = new Set<string>();
  private mouseDown = false;
  private mouseNdcX = 0;
  private mouseNdcY = 0;
  /** Edge-triggered actions are latched until the next sample so quick taps are never lost. */
  private latched = new Set<Latch>();
  private slotLatched = 0;
  private crouchToggle = false;
  private yawAccum = 0;
  private zoomAccum = 0;
  private dragging = false;
  private lastDragX = 0;
  private padScoreboard = false;
  private padSprint = false;
  private touchHeld = new Set<TouchAction>();
  private readonly pad = new GamepadInput();
  readonly touch = new TouchControls();
  device: InputDevice = 'kbm';
  enabled = false;
  onScoreboard: (visible: boolean) => void = () => {};
  onEscape: () => void = () => {};
  onDeviceChange: (d: InputDevice) => void = () => {};

  constructor(private readonly canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.clear);
    canvas.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('mousemove', this.handleMouseMove);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', this.handleWheel, { passive: true });
    this.touch.onUsed = () => this.setDevice('touch');
    this.touch.onAction = (a, down) => this.touchAction(a, down);
    this.pad.onConnect = (name) => {
      if (name) this.setDevice('gamepad');
    };
  }

  private setDevice(d: InputDevice): void {
    if (this.device === d) return;
    this.device = d;
    this.onDeviceChange(d);
  }

  private touchAction(a: TouchAction, down: boolean): void {
    if (down) this.touchHeld.add(a);
    else this.touchHeld.delete(a);
    if (!down || !this.enabled) {
      if (a === 'scores') this.onScoreboard(down);
      return;
    }
    if (a === 'jump') this.latched.add('jump');
    else if (a === 'roll') this.latched.add('roll');
    else if (a === 'grenade') this.latched.add('throw');
    else if (a === 'interact') this.latched.add('interact');
    else if (a === 'reload') this.latched.add('reload');
    else if (a === 'swap') this.slotLatched = 4;
    else if (a === 'crouch') this.crouchToggle = !this.crouchToggle;
    else if (a === 'pause') this.onEscape();
    else if (a === 'scores') this.onScoreboard(true);
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    this.setDevice('kbm');
    if (e.code === 'Tab') {
      e.preventDefault();
      if (this.enabled) this.onScoreboard(true);
      return;
    }
    if (e.code === 'Escape') {
      this.onEscape();
      return;
    }
    if (!this.enabled) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (e.code === 'Space') e.preventDefault(); // don't scroll the page
    this.keys.add(e.code);
    if (e.repeat) return;
    if (e.code === 'KeyE') this.latched.add('interact');
    if (e.code === 'KeyR') this.latched.add('reload');
    if (e.code === 'Space') this.latched.add('jump');
    if (e.code === 'KeyV') this.latched.add('roll');
    if (e.code === 'KeyC') this.crouchToggle = !this.crouchToggle;
    if (e.code === 'KeyF') this.latched.add('throw');
    if (e.code === 'KeyG') this.latched.add('drop');
    if (e.code === 'Digit1') this.slotLatched = 1;
    if (e.code === 'Digit2') this.slotLatched = 2;
    if (e.code === 'Digit3') this.slotLatched = 3;
    if (e.code === 'KeyQ') this.slotLatched = 4;
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'Tab') {
      e.preventDefault();
      this.onScoreboard(false);
      return;
    }
    this.keys.delete(e.code);
  };

  private handleMouseDown = (e: MouseEvent): void => {
    this.setDevice('kbm');
    if (!this.enabled) return;
    if (e.button === 1) {
      e.preventDefault(); // middle mouse: drag to rotate the camera
      this.dragging = true;
      this.lastDragX = e.clientX;
      return;
    }
    if (e.button === 2) {
      this.latched.add('roll'); // right click = dodge roll
      return;
    }
    if (e.button !== 0) return;
    this.mouseDown = true;
    this.latched.add('attack');
  };

  private handleMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) this.mouseDown = false;
    if (e.button === 1) this.dragging = false;
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (this.dragging) {
      this.yawAccum -= (e.clientX - this.lastDragX) * 0.008;
      this.lastDragX = e.clientX;
    }
    const rect = this.canvas.getBoundingClientRect();
    this.mouseNdcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouseNdcY = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
    if (Math.abs(e.movementX) + Math.abs(e.movementY) > 2) this.setDevice('kbm');
  };

  private handleWheel = (e: WheelEvent): void => {
    if (!this.enabled || Math.abs(e.deltaY) < 1) return;
    this.zoomAccum += Math.sign(e.deltaY) * 1.5;
  };

  readonly clear = (): void => {
    this.keys.clear();
    this.mouseDown = false;
    this.latched.clear();
    this.slotLatched = 0;
    this.touchHeld.clear();
  };

  /** Camera input accumulated since the last call (yaw radians, zoom meters). */
  takeCamera(dt: number): { yaw: number; zoom: number } {
    let yaw = this.yawAccum;
    let zoom = this.zoomAccum;
    if (this.enabled) {
      if (this.keys.has('KeyZ')) yaw -= 2.2 * dt;
      if (this.keys.has('KeyX')) yaw += 2.2 * dt;
      const pad = this.lastPad;
      if (pad) {
        yaw += pad.camYaw * 2.2 * dt;
        zoom += pad.camZoom * 10 * dt;
      }
      const t = this.touch.takeCamera();
      yaw += t.yaw;
      zoom += t.zoom;
    }
    this.yawAccum = 0;
    this.zoomAccum = 0;
    return { yaw, zoom };
  }

  private lastPad: ReturnType<GamepadInput['poll']> | null = null;

  private any(set: Set<string>): boolean {
    for (const k of set) if (this.keys.has(k)) return true;
    return false;
  }

  /** Samples the current intent from every device (consuming latched taps). */
  sample(): InputSnapshot {
    const enabled = this.enabled;
    const pad = this.pad.poll();
    this.lastPad = pad.connected ? pad : null;
    const touch = this.touch.state();

    // Gamepad / touch activity switches the "current device" (HUD hints, aim mode).
    if (pad.connected) {
      const active =
        Math.hypot(pad.moveX, pad.moveZ) > 0 || Math.hypot(pad.aimX, pad.aimZ) > 0 || pad.attack || pad.jump;
      if (active) this.setDevice('gamepad');
      if (pad.pause) this.onEscape();
    }
    if (pad.connected && this.enabled) {
      if (pad.jump) this.latched.add('jump');
      if (pad.roll) this.latched.add('roll');
      if (pad.interact) this.latched.add('interact');
      if (pad.reload) this.latched.add('reload');
      if (pad.grenade) this.latched.add('throw');
      if (pad.swap) this.slotLatched = 4;
      if (pad.crouch) this.crouchToggle = !this.crouchToggle;
      if (pad.scoreboard !== this.padScoreboard) this.onScoreboard(pad.scoreboard);
      this.padScoreboard = pad.scoreboard;
      this.padSprint = pad.sprint;
    }

    let mx = (this.any(KEY_RIGHT) ? 1 : 0) - (this.any(KEY_LEFT) ? 1 : 0);
    let mz = (this.any(KEY_DOWN) ? 1 : 0) - (this.any(KEY_UP) ? 1 : 0);
    if (mx === 0 && mz === 0 && pad.connected) {
      mx = pad.moveX;
      mz = pad.moveZ;
    }
    if (mx === 0 && mz === 0 && touch.active) {
      mx = touch.moveX;
      mz = touch.moveZ;
    }

    let aimStick: { x: number; z: number } | null = null;
    if (this.device === 'gamepad' && Math.hypot(pad.aimX, pad.aimZ) > 0.3)
      aimStick = { x: pad.aimX, z: pad.aimZ };
    if (this.device === 'touch' && Math.hypot(touch.aimX, touch.aimZ) > 0.25)
      aimStick = { x: touch.aimX, z: touch.aimZ };

    const snap: InputSnapshot = {
      moveX: enabled ? mx : 0,
      moveZ: enabled ? mz : 0,
      attack:
        enabled &&
        (this.mouseDown || this.latched.has('attack') || (pad.connected && pad.attack) || touch.firing),
      interact: enabled && this.latched.has('interact'),
      reload: enabled && this.latched.has('reload'),
      jump: enabled && this.latched.has('jump'),
      roll: enabled && this.latched.has('roll'),
      sprint:
        enabled &&
        (this.keys.has('ShiftLeft') ||
          this.keys.has('ShiftRight') ||
          (pad.connected && this.padSprint) ||
          touch.sprint),
      crouch: enabled && this.crouchToggle,
      throw: enabled && this.latched.has('throw'),
      drop: enabled && this.latched.has('drop'),
      slot: enabled ? this.slotLatched : 0,
      mouseNdcX: this.mouseNdcX,
      mouseNdcY: this.mouseNdcY,
      aimStick,
      device: this.device,
    };
    this.latched.clear();
    this.slotLatched = 0;
    if (snap.sprint && this.crouchToggle) this.crouchToggle = false; // sprinting stands you up
    return snap;
  }
}
