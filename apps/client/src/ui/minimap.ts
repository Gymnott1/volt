/**
 * Minimap: rotates with the camera (up = where the camera looks), shows you, other humans and AI.
 * Only players the server sends you are drawn — hidden players stay hidden here too.
 * Click / tap (or press M) to toggle the large, north-up map of the whole district.
 */
import { BOX_PROPS, GROUND_ZONES, HEDGES, INTERIOR, ROUND_PROPS, WORLD_HALF } from '@street-arena/shared';
import { byId } from './dom';

const PX_PER_M = 4;
const WORLD = WORLD_HALF * 2;
const VIEW_RADIUS_M = 30;

export interface MinimapPlayer {
  x: number;
  z: number;
  isBot: boolean;
  alive: boolean;
}

export class Minimap {
  private readonly canvas = byId<HTMLCanvasElement>('minimap');
  private readonly wrap = byId<HTMLDivElement>('minimap-wrap');
  private readonly ctx: CanvasRenderingContext2D;
  private readonly base: HTMLCanvasElement;
  private large = false;

  constructor() {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas not supported');
    this.ctx = ctx;
    this.base = this.renderBase();
    this.wrap.addEventListener('click', () => this.toggle());
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyM' && !(e.target instanceof HTMLInputElement)) this.toggle();
    });
  }

  toggle(force?: boolean): void {
    this.large = force ?? !this.large;
    this.wrap.classList.toggle('large', this.large);
  }

  /** Static layer: ground, roads, buildings, cars (drawn once). */
  private renderBase(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = WORLD * PX_PER_M;
    c.height = WORLD * PX_PER_M;
    const g = c.getContext('2d');
    if (!g) return c;
    const tx = (x: number): number => (x + WORLD_HALF) * PX_PER_M;
    g.fillStyle = '#1b2030';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#2b3246';
    g.fillRect(
      tx(INTERIOR.minX),
      tx(INTERIOR.minZ),
      (INTERIOR.maxX - INTERIOR.minX) * PX_PER_M,
      (INTERIOR.maxZ - INTERIOR.minZ) * PX_PER_M,
    );
    const zoneColor: Record<string, string> = {
      road: '#3b4257',
      sidewalk: '#4a5268',
      plaza: '#57506a',
      lot: '#384054',
      alley: '#30374a',
    };
    for (const z of GROUND_ZONES) {
      g.fillStyle = zoneColor[z.kind] ?? '#333';
      g.fillRect(tx(z.minX), tx(z.minZ), (z.maxX - z.minX) * PX_PER_M, (z.maxZ - z.minZ) * PX_PER_M);
    }
    for (const b of BOX_PROPS) {
      g.fillStyle =
        b.kind === 'building'
          ? '#0d1019'
          : b.kind === 'barrier'
            ? '#6b5a2e'
            : b.kind === 'car'
              ? '#5d6b86'
              : b.kind === 'dumpster'
                ? '#3f8a5a'
                : '#4d5670';
      g.fillRect(tx(b.minX), tx(b.minZ), (b.maxX - b.minX) * PX_PER_M, (b.maxZ - b.minZ) * PX_PER_M);
      if (b.kind === 'building') {
        g.strokeStyle = 'rgba(47, 228, 255, 0.18)';
        g.strokeRect(
          tx(b.minX) + 0.5,
          tx(b.minZ) + 0.5,
          (b.maxX - b.minX) * PX_PER_M - 1,
          (b.maxZ - b.minZ) * PX_PER_M - 1,
        );
      }
    }
    // Hedges: hide spots.
    g.fillStyle = '#2f7d4a';
    for (const h of HEDGES) {
      g.fillRect(tx(h.minX), tx(h.minZ), (h.maxX - h.minX) * PX_PER_M, (h.maxZ - h.minZ) * PX_PER_M);
    }
    for (const p of ROUND_PROPS) {
      g.fillStyle = p.kind === 'tree' ? '#2f6b4a' : '#55607a';
      g.beginPath();
      g.arc(tx(p.x), tx(p.z), Math.max(2, p.r * PX_PER_M), 0, Math.PI * 2);
      g.fill();
    }
    return c;
  }

  /**
   * Draws the map around (x, z). `yaw` = camera yaw (map rotates so the view direction is up);
   * `aim` = your aim angle (x/z convention).
   */
  draw(x: number, z: number, yaw: number, aim: number, others: MinimapPlayer[]): void {
    const g = this.ctx;
    const size = this.canvas.width;
    const half = size / 2;
    g.clearRect(0, 0, size, size);
    g.save();
    if (!this.large) {
      g.beginPath();
      g.arc(half, half, half, 0, Math.PI * 2);
      g.clip();
    }
    // Large map: whole district, north-up. Small map: around you, rotated with the camera.
    const scale = this.large ? size / WORLD : half / VIEW_RADIUS_M;
    const rot = this.large ? 0 : yaw;
    const cx = this.large ? 0 : x;
    const cz = this.large ? 0 : z;
    g.translate(half, half);
    g.rotate(rot);
    g.scale(scale / PX_PER_M, scale / PX_PER_M);
    g.drawImage(this.base, -(cx + WORLD_HALF) * PX_PER_M, -(cz + WORLD_HALF) * PX_PER_M);
    g.restore();

    const toScreen = (wx: number, wz: number): [number, number] => {
      const dx = wx - cx;
      const dz = wz - cz;
      const c = Math.cos(rot);
      const s = Math.sin(rot);
      return [half + (dx * c - dz * s) * scale, half + (dx * s + dz * c) * scale];
    };

    for (const p of others) {
      const [sx, sy] = toScreen(p.x, p.z);
      if (!this.large && Math.hypot(sx - half, sy - half) > half - 4) continue;
      g.globalAlpha = p.alive ? 1 : 0.35;
      if (p.isBot) {
        g.fillStyle = '#a7afbd';
        g.beginPath();
        g.moveTo(sx, sy - 5);
        g.lineTo(sx + 5, sy);
        g.lineTo(sx, sy + 5);
        g.lineTo(sx - 5, sy);
        g.closePath();
        g.fill();
      } else {
        g.fillStyle = '#ffb02e';
        g.beginPath();
        g.arc(sx, sy, 5, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.globalAlpha = 1;

    // You: an arrow pointing where you aim.
    const [mx, my] = toScreen(x, z);
    const a = aim + rot;
    g.save();
    g.translate(mx, my);
    g.rotate(a);
    g.fillStyle = '#2fe4ff';
    g.shadowColor = '#2fe4ff';
    g.shadowBlur = 8;
    g.beginPath();
    g.moveTo(9, 0);
    g.lineTo(-6, 6);
    g.lineTo(-3, 0);
    g.lineTo(-6, -6);
    g.closePath();
    g.fill();
    g.restore();
  }
}
