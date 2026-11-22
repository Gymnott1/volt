/** Keyboard + mouse → intent state. Produces input messages; never positions. */
export interface InputSnapshot {
  moveX: number;
  moveZ: number;
  attack: boolean;
  interact: boolean;
  reload: boolean;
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
    this.keys.add(e.code);
    if (e.code === 'KeyE' && !e.repeat) this.interactLatched = true;
    if (e.code === 'KeyR' && !e.repeat) this.reloadLatched = true;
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
    if (!this.enabled || e.button !== 0) return;
    this.mouseDown = true;
    this.attackLatched = true;
  };

  private handleMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) this.mouseDown = false;
  };

  private handleMouseMove = (e: MouseEvent): void => {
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
      mouseNdcX: this.mouseNdcX,
      mouseNdcY: this.mouseNdcY,
    };
    this.attackLatched = false;
    this.interactLatched = false;
    this.reloadLatched = false;
    return snap;
  }
}
