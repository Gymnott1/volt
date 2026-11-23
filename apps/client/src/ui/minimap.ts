/**
 * Minimap: an aerial image of the real district (rendered from the 3D scene, see
 * render/mapSnapshot.ts) that rotates with the camera, showing you, other humans and AI.
 * Only players the server sends you are drawn — hidden players stay hidden here too.
 *
 * Click / tap (or M) toggles the large north-up map. Zoom: mouse wheel over the map, the + / −
 * buttons, or the + / − keys.
 */
import { BOX_PROPS, GROUND_ZONES, HEDGES, INTERIOR, ROUND_PROPS, WORLD_HALF } from '@street-arena/shared';
import { byId } from './dom';

const WORLD = WORLD_HALF * 2;
/** Fallback vector map resolution (px per meter) until the aerial image is ready. */
const VECTOR_PX_PER_M = 4;
/** Small map: meters from the center to the edge, per zoom step. */
const SMALL_RADII = [12, 18, 26, 36, 50] as const;
/** Large map: zoom factors (1 = whole district). */
const LARGE_ZOOMS = [1, 1.6, 2.5] as const;

/** Target overlays: last hunt ping, golden-tracker target and its route. */
export interface MinimapMarks {
  hunt: { x: number; z: number; lost: boolean; age: number } | null;
  track: { x: number; z: number } | null;
  route: readonly { x: number; z: number }[];
}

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
  private base: HTMLCanvasElement;
  private basePx: number;
  private large = false;
  private smallZoom = 2;
  private largeZoom = 0;
  private night = 0;

  constructor() {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas not supported');
    this.ctx = ctx;
    this.base = this.renderVectorBase();
    this.basePx = VECTOR_PX_PER_M;
    this.canvas.addEventListener('click', () => this.toggle());
    this.wrap.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.zoom(e.deltaY < 0 ? 1 : -1);
      },
      { passive: false },
    );
    byId<HTMLButtonElement>('minimap-zoom-in').addEventListener('click', (e) => {
      e.stopPropagation();
      this.zoom(1);
    });
    byId<HTMLButtonElement>('minimap-zoom-out').addEventListener('click', (e) => {
      e.stopPropagation();
      this.zoom(-1);
    });
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.code === 'KeyM') this.toggle();
      else if (e.code === 'Equal' || e.code === 'NumpadAdd') this.zoom(1);
      else if (e.code === 'Minus' || e.code === 'NumpadSubtract') this.zoom(-1);
    });
    this.fitResolution();
  }

  /** 0 day … 1 night: the map image darkens at night like the street. */
  setNight(n: number): void {
    this.night = n;
  }

  /** Uses the aerial image of the district (north up, covering the whole world square). */
  setAerial(image: HTMLCanvasElement): void {
    this.base = image;
    this.basePx = image.width / WORLD;
  }

  toggle(force?: boolean): void {
    this.large = force ?? !this.large;
    this.wrap.classList.toggle('large', this.large);
    this.fitResolution();
  }

  /** +1 = zoom in, -1 = zoom out. */
  zoom(dir: number): void {
    if (this.large) {
      this.largeZoom = Math.max(0, Math.min(LARGE_ZOOMS.length - 1, this.largeZoom + dir));
    } else {
      this.smallZoom = Math.max(0, Math.min(SMALL_RADII.length - 1, this.smallZoom - dir));
    }
  }

  /** Canvas pixels follow its on-screen size so the big map stays sharp. */
  private fitResolution(): void {
    requestAnimationFrame(() => {
      const css = this.canvas.getBoundingClientRect().width || 170;
      const px = Math.round(Math.min(1100, Math.max(200, css * Math.min(2, window.devicePixelRatio || 1))));
      if (this.canvas.width !== px) {
        this.canvas.width = px;
        this.canvas.height = px;
      }
    });
  }

  /** Simple vector map (used until the aerial image is ready). */
  private renderVectorBase(): HTMLCanvasElement {
    const P = VECTOR_PX_PER_M;
    const c = document.createElement('canvas');
    c.width = WORLD * P;
    c.height = WORLD * P;
    const g = c.getContext('2d');
    if (!g) return c;
    const tx = (x: number): number => (x + WORLD_HALF) * P;
    const rect = (b: { minX: number; minZ: number; maxX: number; maxZ: number }): void =>
      g.fillRect(tx(b.minX), tx(b.minZ), (b.maxX - b.minX) * P, (b.maxZ - b.minZ) * P);
    g.fillStyle = '#1b2030';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#2b3246';
    rect(INTERIOR);
    const zoneColor: Record<string, string> = {
      road: '#3b4257',
      sidewalk: '#4a5268',
      plaza: '#57506a',
      lot: '#384054',
      alley: '#30374a',
    };
    for (const z of GROUND_ZONES) {
      g.fillStyle = zoneColor[z.kind] ?? '#333';
      rect(z);
    }
    for (const b of BOX_PROPS) {
      g.fillStyle =
        b.kind === 'building'
          ? '#0d1019'
          : b.kind === 'car'
            ? '#5d6b86'
            : b.kind === 'dumpster'
              ? '#3f8a5a'
              : '#4d5670';
      rect(b);
    }
    g.fillStyle = '#2f7d4a';
    for (const h of HEDGES) rect(h);
    for (const p of ROUND_PROPS) {
      g.fillStyle = p.kind === 'tree' ? '#2f6b4a' : '#55607a';
      g.beginPath();
      g.arc(tx(p.x), tx(p.z), Math.max(2, p.r * P), 0, Math.PI * 2);
      g.fill();
    }
    return c;
  }

  /**
   * Draws the map around (x, z). `yaw` = camera yaw (the small map rotates so the view direction
   * is up); `aim` = your aim angle (x/z convention).
   */
  draw(
    x: number,
    z: number,
    yaw: number,
    aim: number,
    others: MinimapPlayer[],
    marks: MinimapMarks = { hunt: null, track: null, route: [] },
  ): void {
    const g = this.ctx;
    const size = this.canvas.width;
    const half = size / 2;
    const u = size / 300; // marker scale (canvas resolution follows the on-screen size)
    g.clearRect(0, 0, size, size);
    g.save();
    if (!this.large) {
      g.beginPath();
      g.arc(half, half, half, 0, Math.PI * 2);
      g.clip();
    }
    // Large map: north up, whole district (or zoomed around you). Small map: rotates with the camera.
    const lz = LARGE_ZOOMS[this.largeZoom] ?? 1;
    const radius = SMALL_RADII[this.smallZoom] ?? 26;
    const scale = this.large ? (size / WORLD) * lz : half / radius;
    const rot = this.large ? 0 : yaw;
    let cx = x;
    let cz = z;
    if (this.large) {
      const lim = WORLD_HALF - WORLD_HALF / lz;
      cx = Math.max(-lim, Math.min(lim, x));
      cz = Math.max(-lim, Math.min(lim, z));
    }
    g.fillStyle = '#0b0e14';
    g.fillRect(0, 0, size, size);
    g.translate(half, half);
    g.rotate(rot);
    g.scale(scale / this.basePx, scale / this.basePx);
    g.imageSmoothingQuality = 'high';
    g.drawImage(this.base, -(cx + WORLD_HALF) * this.basePx, -(cz + WORLD_HALF) * this.basePx);
    g.restore();
    // Slight tint so the markers pop over the photo-like image.
    g.fillStyle = `rgba(6, 14, 30, ${(0.18 + 0.42 * this.night).toFixed(3)})`;
    g.fillRect(0, 0, size, size);

    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const toScreen = (wx: number, wz: number): [number, number] => {
      const dx = wx - cx;
      const dz = wz - cz;
      return [half + (dx * c - dz * s) * scale, half + (dx * s + dz * c) * scale];
    };

    // Gold route (golden tracker).
    if (marks.route.length > 0) {
      g.save();
      g.strokeStyle = '#ffd25a';
      g.lineWidth = 3 * u;
      g.setLineDash([6 * u, 4 * u]);
      g.beginPath();
      const [sx0, sy0] = toScreen(x, z);
      g.moveTo(sx0, sy0);
      for (const p of marks.route) {
        const [sx, sy] = toScreen(p.x, p.z);
        g.lineTo(sx, sy);
      }
      g.stroke();
      g.restore();
    }
    // Clamp markers to the rim of the round map so off-screen targets still show a direction.
    const clampToRim = (sx: number, sy: number): [number, number] => {
      if (this.large) return [sx, sy];
      const dx = sx - half;
      const dy = sy - half;
      const d = Math.hypot(dx, dy);
      const max = half - 10 * u;
      return d > max ? [half + (dx / d) * max, half + (dy / d) * max] : [sx, sy];
    };
    if (marks.hunt) {
      const [hx, hy] = clampToRim(...toScreen(marks.hunt.x, marks.hunt.z));
      const fresh = Math.max(0, 1 - marks.hunt.age / 3);
      g.strokeStyle = marks.hunt.lost ? '#8a93a6' : '#ff4d4d';
      g.lineWidth = 2.5 * u;
      g.beginPath();
      g.arc(hx, hy, (7 + 10 * (1 - fresh)) * u, 0, Math.PI * 2); // expanding ping ring
      g.globalAlpha = 0.35 + 0.65 * fresh;
      g.stroke();
      g.globalAlpha = 1;
      g.beginPath(); // crosshair
      g.moveTo(hx - 6 * u, hy);
      g.lineTo(hx + 6 * u, hy);
      g.moveTo(hx, hy - 6 * u);
      g.lineTo(hx, hy + 6 * u);
      g.stroke();
    }
    if (marks.track) {
      const [tx2, ty2] = clampToRim(...toScreen(marks.track.x, marks.track.z));
      g.fillStyle = '#ffc83d';
      g.strokeStyle = '#ffffff';
      g.lineWidth = 1.5 * u;
      g.beginPath();
      g.arc(tx2, ty2, 7 * u, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }

    g.lineWidth = 1.5 * u;
    g.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    for (const p of others) {
      const [sx, sy] = toScreen(p.x, p.z);
      if (!this.large && Math.hypot(sx - half, sy - half) > half - 6 * u) continue;
      g.globalAlpha = p.alive ? 1 : 0.35;
      const r = 5.5 * u;
      g.beginPath();
      if (p.isBot) {
        g.fillStyle = '#b9c1cf';
        g.moveTo(sx, sy - r);
        g.lineTo(sx + r, sy);
        g.lineTo(sx, sy + r);
        g.lineTo(sx - r, sy);
        g.closePath();
      } else {
        g.fillStyle = '#ffb02e';
        g.arc(sx, sy, r, 0, Math.PI * 2);
      }
      g.fill();
      g.stroke();
    }
    g.globalAlpha = 1;

    // You: an arrow pointing where you aim.
    const [mx, my] = toScreen(x, z);
    g.save();
    g.translate(mx, my);
    g.rotate(aim + rot);
    g.scale(u, u);
    g.fillStyle = '#2fe4ff';
    g.shadowColor = '#2fe4ff';
    g.shadowBlur = 8;
    g.beginPath();
    g.moveTo(10, 0);
    g.lineTo(-6, 7);
    g.lineTo(-3, 0);
    g.lineTo(-6, -7);
    g.closePath();
    g.fill();
    g.shadowBlur = 0;
    g.lineWidth = 1.5;
    g.strokeStyle = '#ffffff';
    g.stroke();
    g.restore();

    // North marker on the rim of the rotating map.
    if (!this.large) {
      const nx = half + Math.sin(rot) * (half - 11 * u);
      const ny = half - Math.cos(rot) * (half - 11 * u);
      g.fillStyle = 'rgba(8, 10, 16, 0.85)';
      g.beginPath();
      g.arc(nx, ny, 8 * u, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#ff5d5d';
      g.font = `800 ${11 * u}px system-ui, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('N', nx, ny + 0.5 * u);
    }
  }
}
