/** Keyboard + mouse → intent state. Produces input messages; never positions. */
export interface InputSnapshot {
  moveX: number;
  moveZ: number;
  attack: boolean;
  interact: boolean;
  reload: boolean;
  jump: boolean;
  roll: boolean;
  sprint: boolean;
  throw: boolean;
  drop: boolean;
  /** 0 = none, 1 fists, 2 melee, 3 gun, 4 next. */
  slot: number;
  /** Mouse position in normalized device coordinates (-1..1). */
  mouseNdcX: number;
  mouseNdcY: number;
}

const KEY_UP = new Set(['KeyW', 'ArrowUp']);
const KEY_DOWN = new Set(['KeyS', 'ArrowDown']);
const KEY_LEFT = new Set(['KeyA', 'ArrowLeft']);
const KEY_RIGHT = new Set(['KeyD', 'ArrowRight']);

export class InputController {
  private keys = new Set<string>();
  private mouseDown = false;
  private mouseNdcX = 0;
  private mouseNdcY = 0;
  /** Edge-triggered actions are latched until the next sample so quick taps are never lost. */
  private interactLatched = false;
  private reloadLatched = false;
  private attackLatched = false;
  private jumpLatched = false;
  private rollLatched = false;
  private throwLatched = false;
  private dropLatched = false;
  private slotLatched = 0;
  private yawAccum = 0;
  private zoomAccum = 0;
  private dragging = false;
  private lastDragX = 0;
  enabled = false;
  onScoreboard: (visible: boolean) => void = () => {};
  onEscape: () => void = () => {};

  constructor(private readonly canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.clear);
    canvas.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('mousemove', this.handleMouseMove);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', this.handleWheel, { passive: true });
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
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
    if (e.target instanceof HTMLInputElement) return;
    if (e.code === 'Space') e.preventDefault(); // don't scroll the page
    this.keys.add(e.code);
    if (e.repeat) return;
    if (e.code === 'KeyE') this.interactLatched = true;
    if (e.code === 'KeyR') this.reloadLatched = true;
    if (e.code === 'Space') this.jumpLatched = true;
    if (e.code === 'KeyC' || e.code === 'ControlLeft') this.rollLatched = true;
    if (e.code === 'KeyF') this.throwLatched = true;
    if (e.code === 'KeyG') this.dropLatched = true;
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
    if (!this.enabled) return;
    if (e.button === 1) {
      // middle mouse: drag to rotate the camera
      e.preventDefault();
      this.dragging = true;
      this.lastDragX = e.clientX;
      return;
    }
    if (e.button === 2) {
      this.rollLatched = true; // right click = dodge roll
      return;
    }
    if (e.button !== 0) return;
    this.mouseDown = true;
    this.attackLatched = true;
  };

  private handleWheel = (e: WheelEvent): void => {
    if (!this.enabled || Math.abs(e.deltaY) < 1) return;
    this.zoomAccum += Math.sign(e.deltaY) * 1.5; // zoom the camera
  };

  /** Camera input accumulated since the last call (yaw radians, zoom meters). */
  takeCamera(dt: number): { yaw: number; zoom: number } {
    let yaw = this.yawAccum;
    if (this.enabled) {
      if (this.keys.has('KeyZ')) yaw -= 2.2 * dt;
      if (this.keys.has('KeyX')) yaw += 2.2 * dt;
    }
    const out = { yaw, zoom: this.zoomAccum };
    this.yawAccum = 0;
    this.zoomAccum = 0;
    return out;
  }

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
  };

  readonly clear = (): void => {
    this.keys.clear();
    this.mouseDown = false;
    this.interactLatched = false;
    this.reloadLatched = false;
    this.attackLatched = false;
    this.jumpLatched = false;
    this.rollLatched = false;
    this.throwLatched = false;
    this.dropLatched = false;
    this.slotLatched = 0;
  };

  private any(set: Set<string>): boolean {
    for (const k of set) if (this.keys.has(k)) return true;
    return false;
  }

  /** Samples the current intent (consuming latched taps). */
  sample(): InputSnapshot {
    const enabled = this.enabled;
    const x = enabled ? (this.any(KEY_RIGHT) ? 1 : 0) - (this.any(KEY_LEFT) ? 1 : 0) : 0;
    const z = enabled ? (this.any(KEY_DOWN) ? 1 : 0) - (this.any(KEY_UP) ? 1 : 0) : 0;
    const snap: InputSnapshot = {
      moveX: x,
      moveZ: z,
      attack: enabled && (this.mouseDown || this.attackLatched),
      interact: enabled && this.interactLatched,
      reload: enabled && this.reloadLatched,
      jump: enabled && this.jumpLatched,
      roll: enabled && this.rollLatched,
      sprint: enabled && (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')),
      throw: enabled && this.throwLatched,
      drop: enabled && this.dropLatched,
      slot: enabled ? this.slotLatched : 0,
      mouseNdcX: this.mouseNdcX,
      mouseNdcY: this.mouseNdcY,
    };
    this.attackLatched = false;
    this.interactLatched = false;
    this.reloadLatched = false;
    this.jumpLatched = false;
    this.rollLatched = false;
    this.throwLatched = false;
    this.dropLatched = false;
    this.slotLatched = 0;
    return snap;
  }
}
