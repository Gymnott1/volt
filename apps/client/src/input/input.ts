/**
 * Input from every device → one intent snapshot. Keyboard + mouse, gamepad and touch can be
 * mixed; whichever was used last drives HUD hints. Produces intents only — never positions.
 */
import { DOME_HOLD_MS } from '@street-arena/shared';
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
  /** Press: deploy a shield (wall, or a 360° dome when `dome`). */
  barrier: boolean;
  dome: boolean;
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

type Latch = 'interact' | 'reload' | 'attack' | 'jump' | 'roll' | 'throw' | 'drop' | 'barrier';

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
  private tiltAccum = 0;
  /** Mouse button orbiting the camera (1 = middle, 2 = right), or -1. */
  private dragButton = -1;
  private lastDragX = 0;
  private lastDragY = 0;
  private dragDist = 0;
  private dragStart = 0;
  /** Shoulder / first-person camera: mouse-look with pointer lock, sticks turn the view. */
  lookMode = false;
  /** Holding a sniper / rifle: right mouse (or LT / SCOPE) looks through the scope. */
  scopeCapable = false;
  /** Look sensitivity factor (smaller while zoomed through a scope). */
  lookScale = 1;
  private mouseScope = false;
  private touchScope = false;
  private lookYaw = 0;
  private lookPitch = 0;
  /** T / R3 / CAM: next camera mode. */
  onCameraMode: () => void = () => {};
  /** Fires once when the player first rotates the camera (for the "look around" tip). */
  onCameraUsed: () => void = () => {};
  private cameraUsed = false;
  private padScoreboard = false;
  private resetView = false;
  private zoomStepPending = false;
  private padSprint = false;
  private touchHeld = new Set<TouchAction>();
  private readonly pad = new GamepadInput();
  readonly touch = new TouchControls();
  device: InputDevice = 'kbm';
  enabled = false;
  onScoreboard: (visible: boolean) => void = () => {};
  onEscape: () => void = () => {};
  /** H: show / hide the controls panel. */
  onHelp: () => void = () => {};
  /** N: show / hide connection details. */
  onNetPanel: () => void = () => {};
  /** J: targets panel (hunt by code / golden search). */
  onTargets: () => void = () => {};
  onProfile: () => void = () => {};
  onDeviceChange: (d: InputDevice) => void = () => {};

  constructor(private readonly canvas: HTMLCanvasElement) {
    // The device in use is decided by real pointer types (a tap also fires emulated mouse events,
    // which must not flip a touch player back to keyboard & mouse).
    window.addEventListener(
      'pointerdown',
      (e) => {
        if (e.pointerType === 'touch' || e.pointerType === 'pen') {
          this.lastTouchAt = performance.now();
          this.setDevice('touch');
        } else if (e.pointerType === 'mouse' && !this.recentTouch()) {
          this.setDevice('kbm');
        }
      },
      { capture: true },
    );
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

  private lastTouchAt = -1e9;

  /** Mouse events within a second of a touch are the browser's emulated ones. */
  private recentTouch(): boolean {
    return performance.now() - this.lastTouchAt < 1000;
  }

  private setDevice(d: InputDevice): void {
    if (this.device === d) return;
    this.device = d;
    this.onDeviceChange(d);
  }

  private touchAction(a: TouchAction, down: boolean): void {
    if (down) this.touchHeld.add(a);
    else this.touchHeld.delete(a);
    if (!down && a === 'barrier') this.shieldUp();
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
    else if (a === 'barrier') this.shieldDown();
    else if (a === 'camera') this.onCameraMode();
    else if (a === 'scope') this.toggleScope();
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
    if (e.code === 'KeyH' && !e.repeat && !(e.target instanceof HTMLInputElement)) {
      this.onHelp();
      return;
    }
    if (e.code === 'KeyN' && !e.repeat && this.enabled) {
      this.onNetPanel();
      return;
    }
    if (e.code === 'KeyP' && !e.repeat && this.enabled) this.onProfile();
    if (e.code === 'KeyJ' && !e.repeat && this.enabled) {
      this.onTargets();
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
    if (e.code === 'KeyB') this.shieldDown();
    if (e.code === 'Digit1') this.slotLatched = 1;
    if (e.code === 'Digit2') this.slotLatched = 2;
    if (e.code === 'Digit3') this.slotLatched = 3;
    if (e.code === 'KeyQ') this.slotLatched = 4;
    if (e.code === 'KeyT') this.onCameraMode();
    if (e.code === 'Home') this.resetView = true;
  };

  /** Shield key: a tap deploys a wall (on release), holding DOME_HOLD_MS deploys a 360° dome. */
  private shieldAt: number | null = null;
  private shieldDome = false;
  private padShield = false;

  private shieldDown(): void {
    if (this.shieldAt === null) this.shieldAt = performance.now();
  }

  private shieldUp(): void {
    if (this.shieldAt !== null && this.enabled) this.latched.add('barrier'); // tap → wall
    this.shieldAt = null;
  }

  /** Fires the dome as soon as the key has been held long enough. */
  private checkShieldHold(): void {
    if (this.shieldAt !== null && performance.now() - this.shieldAt >= DOME_HOLD_MS) {
      this.shieldAt = null;
      if (this.enabled) {
        this.latched.add('barrier');
        this.shieldDome = true;
      }
    }
  }

  private handleKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'KeyB') this.shieldUp();
    if (e.code === 'Tab') {
      e.preventDefault();
      this.onScoreboard(false);
      return;
    }
    this.keys.delete(e.code);
  };

  /** On-screen SCOPE button / touch SCOPE: toggles the scope (mouse: captures the pointer). */
  toggleScope(): void {
    if (!this.enabled || !this.scopeCapable) return;
    this.touchScope = !this.touchScope;
    if (this.touchScope && this.device === 'kbm' && document.pointerLockElement !== this.canvas) {
      void this.canvas.requestPointerLock?.();
    }
  }

  /** Looking through a scope right now (right mouse held, LT held, or the SCOPE toggle). */
  get scoped(): boolean {
    if (!this.enabled || !this.scopeCapable) {
      this.touchScope = false;
      return false;
    }
    return this.mouseScope || this.touchScope || (this.device === 'gamepad' && this.padSprint);
  }

  private handleMouseDown = (e: MouseEvent): void => {
    if (this.recentTouch()) return; // emulated from a tap
    this.setDevice('kbm');
    if (!this.enabled) return;
    // Scope switched on from the screen: right click switches it off.
    if (e.button === 2 && this.touchScope) {
      e.preventDefault();
      this.touchScope = false;
      return;
    }
    // Long gun: hold right mouse to look through the scope (instead of orbit / roll).
    if (e.button === 2 && this.scopeCapable) {
      e.preventDefault();
      this.mouseScope = true;
      if (document.pointerLockElement !== this.canvas) void this.canvas.requestPointerLock?.();
      return;
    }
    // Look modes capture the mouse on the first click (that click doesn't shoot).
    if (this.lookMode && document.pointerLockElement !== this.canvas) {
      void this.canvas.requestPointerLock?.();
      return;
    }
    if (e.button === 1 || e.button === 2) {
      // Right / middle drag: orbit + tilt the camera. A quick right click (no drag) = dodge roll.
      e.preventDefault();
      this.dragButton = e.button;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      this.dragDist = 0;
      this.dragStart = performance.now();
      return;
    }
    if (e.button !== 0) return;
    this.mouseDown = true;
    this.latched.add('attack');
  };

  private handleMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) this.mouseDown = false;
    if (e.button === 2 && this.mouseScope) {
      this.mouseScope = false;
      return;
    }
    if (e.button === this.dragButton) {
      const click = this.dragDist < 6 && performance.now() - this.dragStart < 350;
      if (e.button === 2 && click && this.enabled) this.latched.add('roll');
      this.dragButton = -1;
    }
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (this.lookMode && document.pointerLockElement === this.canvas) {
      this.lookYaw -= e.movementX * 0.0024 * this.lookScale;
      this.lookPitch -= e.movementY * 0.0024 * this.lookScale;
      this.markCameraUsed();
      return;
    }
    if (this.dragButton >= 0) {
      const dx = e.clientX - this.lastDragX;
      const dy = e.clientY - this.lastDragY;
      this.dragDist += Math.abs(dx) + Math.abs(dy);
      if (this.dragDist >= 6) {
        this.yawAccum -= dx * 0.008;
        this.tiltAccum += dy * 0.2;
        this.markCameraUsed();
      }
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
    }
    const rect = this.canvas.getBoundingClientRect();
    this.mouseNdcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouseNdcY = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
    if (Math.abs(e.movementX) + Math.abs(e.movementY) > 2 && !this.recentTouch()) this.setDevice('kbm');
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

  private markCameraUsed(): void {
    if (this.cameraUsed) return;
    this.cameraUsed = true;
    this.onCameraUsed();
  }

  /** Camera input accumulated since the last call (yaw radians, zoom meters, tilt degrees). */
  takeCamera(dt: number): {
    yaw: number;
    zoom: number;
    tilt: number;
    reset: boolean;
    zoomStep: boolean;
    lookYaw: number;
    lookPitch: number;
  } {
    let yaw = this.yawAccum;
    let zoom = this.zoomAccum;
    let tilt = this.tiltAccum;
    const reset = this.resetView;
    this.resetView = false;
    const zoomStep = this.zoomStepPending;
    this.zoomStepPending = false;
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
      tilt += t.tilt;
      if (t.yaw !== 0 || (pad && pad.camYaw !== 0)) this.markCameraUsed();
      if (this.keys.has('PageUp')) tilt -= 40 * dt;
      if (this.keys.has('PageDown')) tilt += 40 * dt;
    }
    if (yaw !== 0 && (this.keys.has('KeyZ') || this.keys.has('KeyX'))) this.markCameraUsed();
    this.yawAccum = 0;
    this.zoomAccum = 0;
    this.tiltAccum = 0;
    // Look modes: the right stick / touch aim stick turns the view.
    let lookYaw = this.lookYaw;
    let lookPitch = this.lookPitch;
    this.lookYaw = 0;
    this.lookPitch = 0;
    if (this.enabled && this.lookMode) {
      const stick =
        this.device === 'gamepad' && this.lastPad
          ? { x: this.lastPad.aimX, z: this.lastPad.aimZ }
          : this.device === 'touch'
            ? (() => {
                const t = this.touch.state();
                return { x: t.aimX, z: t.aimZ };
              })()
            : null;
      if (stick) {
        lookYaw -= stick.x * 2.8 * dt * this.lookScale;
        lookPitch -= stick.z * 1.6 * dt * this.lookScale;
      }
    }
    return { yaw, zoom, tilt, reset, zoomStep, lookYaw, lookPitch };
  }

  private lastPad: ReturnType<GamepadInput['poll']> | null = null;

  private any(set: Set<string>): boolean {
    for (const k of set) if (this.keys.has(k)) return true;
    return false;
  }

  /** Samples the current intent from every device (consuming latched taps). */
  sample(): InputSnapshot {
    this.checkShieldHold();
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
      if (pad.resetView) this.onCameraMode(); // R3: camera mode
      if (pad.barrier && !this.padShield) this.shieldDown();
      if (!pad.barrier && this.padShield) this.shieldUp();
      this.padShield = pad.barrier;
      if (pad.zoomStep) this.zoomStepPending = true;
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
    if (this.lookMode) aimStick = null; // the stick turns the view instead (see takeCamera)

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
      barrier: enabled && this.latched.has('barrier'),
      dome: enabled && this.latched.has('barrier') && this.shieldDome,
      throw: enabled && this.latched.has('throw'),
      drop: enabled && this.latched.has('drop'),
      slot: enabled ? this.slotLatched : 0,
      mouseNdcX: this.mouseNdcX,
      mouseNdcY: this.mouseNdcY,
      aimStick,
      device: this.device,
    };
    this.latched.clear();
    this.shieldDome = false;
    this.slotLatched = 0;
    if (snap.sprint && this.crouchToggle) this.crouchToggle = false; // sprinting stands you up
    return snap;
  }
}
