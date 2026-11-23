/**
 * Touch controls: floating move stick (left), aim/fire stick (right), action buttons, and
 * drag / pinch on empty screen to rotate / zoom the camera. Multi-touch via Pointer Events.
 */
import { byId } from '../ui/dom';

export interface TouchState {
  active: boolean;
  moveX: number;
  moveZ: number;
  aimX: number;
  aimZ: number;
  /** Aim stick pushed far enough to fire. */
  firing: boolean;
  sprint: boolean;
}

interface Stick {
  id: number | null;
  ox: number;
  oy: number;
  x: number;
  y: number;
  base: HTMLDivElement;
  knob: HTMLDivElement;
}

const STICK_RADIUS = 56;
const FIRE_THRESHOLD = 0.55;
const SPRINT_THRESHOLD = 0.92;

export type TouchAction =
  | 'jump'
  | 'roll'
  | 'grenade'
  | 'interact'
  | 'reload'
  | 'swap'
  | 'crouch'
  | 'barrier'
  | 'camera'
  | 'scope'
  | 'pause'
  | 'scores';

export class TouchControls {
  private readonly root = byId<HTMLDivElement>('touch-ui');
  private readonly move: Stick;
  private readonly aim: Stick;
  private readonly cam = new Map<number, { x: number; y: number }>();
  private camYaw = 0;
  private camZoom = 0;
  private camTilt = 0;
  private pinchDist = 0;
  private visible = false;
  onAction: (a: TouchAction, down: boolean) => void = () => {};
  /** Called on the first touch so the game can switch HUD hints / layout. */
  onUsed: () => void = () => {};

  constructor() {
    this.move = this.stick('touch-move');
    this.aim = this.stick('touch-aim');
    const layer = byId<HTMLDivElement>('touch-layer');
    layer.addEventListener('pointerdown', this.down);
    window.addEventListener('pointermove', this.moveHandler);
    window.addEventListener('pointerup', this.up);
    window.addEventListener('pointercancel', this.up);
    for (const btn of this.root.querySelectorAll<HTMLButtonElement>('[data-touch]')) {
      const action = btn.dataset.touch as TouchAction;
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        btn.classList.add('pressed');
        this.onAction(action, true);
      });
      const release = (): void => {
        btn.classList.remove('pressed');
        this.onAction(action, false);
      };
      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointerleave', release);
      btn.addEventListener('pointercancel', release);
    }
  }

  private stick(id: string): Stick {
    const base = byId<HTMLDivElement>(id);
    const knob = base.querySelector<HTMLDivElement>('.knob') ?? base;
    return { id: null, ox: 0, oy: 0, x: 0, y: 0, base, knob };
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.root.classList.toggle('hidden', !v);
    if (!v) this.reset();
  }

  get isVisible(): boolean {
    return this.visible;
  }

  private reset(): void {
    for (const s of [this.move, this.aim]) {
      s.id = null;
      s.x = 0;
      s.y = 0;
      s.base.classList.remove('engaged');
      s.knob.style.transform = '';
    }
    this.cam.clear();
  }

  private readonly down = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse' || !this.visible) return;
    e.preventDefault();
    this.onUsed();
    const w = window.innerWidth;
    const h = window.innerHeight;
    const lowerArea = e.clientY > h * 0.38;
    const stick = lowerArea ? (e.clientX < w / 2 ? this.move : this.aim) : null;
    if (stick && stick.id === null) {
      stick.id = e.pointerId;
      stick.ox = e.clientX;
      stick.oy = e.clientY;
      stick.x = 0;
      stick.y = 0;
      stick.base.style.left = `${e.clientX}px`;
      stick.base.style.top = `${e.clientY}px`;
      stick.base.classList.add('engaged');
      return;
    }
    this.cam.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.cam.size === 2) this.pinchDist = this.pinchDistance();
  };

  private pinchDistance(): number {
    const [a, b] = [...this.cam.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  private readonly moveHandler = (e: PointerEvent): void => {
    for (const s of [this.move, this.aim]) {
      if (s.id !== e.pointerId) continue;
      let dx = (e.clientX - s.ox) / STICK_RADIUS;
      let dy = (e.clientY - s.oy) / STICK_RADIUS;
      const len = Math.hypot(dx, dy);
      if (len > 1) {
        dx /= len;
        dy /= len;
      }
      s.x = dx;
      s.y = dy;
      s.knob.style.transform = `translate(${dx * STICK_RADIUS}px, ${dy * STICK_RADIUS}px)`;
      return;
    }
    const c = this.cam.get(e.pointerId);
    if (!c) return;
    if (this.cam.size === 1) {
      this.camYaw -= (e.clientX - c.x) * 0.008;
      this.camTilt += (e.clientY - c.y) * 0.25;
    }
    c.x = e.clientX;
    c.y = e.clientY;
    if (this.cam.size === 2) {
      const d = this.pinchDistance();
      if (this.pinchDist > 0) this.camZoom -= (d - this.pinchDist) * 0.04;
      this.pinchDist = d;
    }
  };

  private readonly up = (e: PointerEvent): void => {
    for (const s of [this.move, this.aim]) {
      if (s.id !== e.pointerId) continue;
      s.id = null;
      s.x = 0;
      s.y = 0;
      s.base.classList.remove('engaged');
      s.knob.style.transform = '';
    }
    this.cam.delete(e.pointerId);
  };

  state(): TouchState {
    const aimMag = Math.hypot(this.aim.x, this.aim.y);
    const moveMag = Math.hypot(this.move.x, this.move.y);
    return {
      active: this.visible,
      moveX: this.move.x,
      moveZ: this.move.y,
      aimX: this.aim.x,
      aimZ: this.aim.y,
      firing: aimMag >= FIRE_THRESHOLD,
      sprint: moveMag >= SPRINT_THRESHOLD,
    };
  }

  takeCamera(): { yaw: number; zoom: number; tilt: number } {
    const out = { yaw: this.camYaw, zoom: this.camZoom, tilt: this.camTilt };
    this.camYaw = 0;
    this.camZoom = 0;
    this.camTilt = 0;
    return out;
  }
}
