/**
 * Shield walls: translucent cyan energy panels (additive hex / scanline texture + bright edges).
 * They rise when deployed, flicker when hit, dim as they weaken and fade out at the end.
 */
import * as THREE from 'three';
import { BARRIER_HEIGHT, BARRIER_LENGTH, BARRIER_THICKNESS, DOME_RADIUS } from '@street-arena/shared';
import type { BarrierView, SchemaMap } from '../net/stateTypes';

function energyTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, 'rgba(120, 240, 255, 0.95)');
    grad.addColorStop(0.5, 'rgba(47, 228, 255, 0.35)');
    grad.addColorStop(1, 'rgba(47, 228, 255, 0.7)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 128);
    // Hex cells.
    g.strokeStyle = 'rgba(210, 252, 255, 0.55)';
    g.lineWidth = 1.5;
    const r = 11;
    for (let row = -1; row < 8; row += 1) {
      for (let col = -1; col < 14; col += 1) {
        const cx = col * r * 1.75 + (row % 2) * r * 0.87;
        const cy = row * r * 1.5;
        g.beginPath();
        for (let k = 0; k < 6; k += 1) {
          const a = (Math.PI / 3) * k + Math.PI / 6;
          const x = cx + Math.cos(a) * r;
          const y = cy + Math.sin(a) * r;
          if (k === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.closePath();
        g.stroke();
      }
    }
    // Scanlines.
    g.fillStyle = 'rgba(255, 255, 255, 0.12)';
    for (let y = 0; y < 128; y += 4) g.fillRect(0, y, 256, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

const BASE_TINT = new THREE.Color(0x35d8ff);
const FLASH_TINT = new THREE.Color(0xffffff);

interface WallMesh {
  group: THREE.Group;
  panel: THREE.MeshBasicMaterial;
  edges: THREE.LineBasicMaterial;
  born: number;
  lastHealth: number;
  flash: number;
}

export class BarrierRenderer {
  readonly group = new THREE.Group();
  private readonly walls = new Map<string, WallMesh>();
  private readonly texture = energyTexture();
  private readonly geometry = new THREE.BoxGeometry(BARRIER_LENGTH, BARRIER_HEIGHT, BARRIER_THICKNESS);
  private readonly edgeGeometry = new THREE.EdgesGeometry(this.geometry);
  /** 360° dome: a hemisphere with a bright rim on the ground. */
  private readonly domeGeometry = new THREE.SphereGeometry(
    DOME_RADIUS,
    32,
    14,
    0,
    Math.PI * 2,
    0,
    Math.PI / 2,
  );
  private readonly rimGeometry = new THREE.EdgesGeometry(
    new THREE.CircleGeometry(DOME_RADIUS, 48).rotateX(-Math.PI / 2),
  );

  /** `serverTime` = estimated current server sim time (seconds); `t` = wall clock (s). */
  update(barriers: SchemaMap<BarrierView>, serverTime: number, t: number, dt: number): void {
    const seen = new Set<string>();
    barriers.forEach((b, id) => {
      seen.add(id);
      let w = this.walls.get(id);
      if (!w) {
        // Normal blending with a cyan tint: additive washes out to white on bright pavement.
        const panel = new THREE.MeshBasicMaterial({
          map: this.texture,
          color: BASE_TINT,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const edges = new THREE.LineBasicMaterial({ color: 0x7ff3ff, transparent: true, opacity: 0 });
        const group = new THREE.Group();
        if (b.dome) {
          group.add(
            new THREE.Mesh(this.domeGeometry, panel),
            new THREE.LineSegments(this.rimGeometry, edges),
          );
        } else {
          group.add(new THREE.Mesh(this.geometry, panel), new THREE.LineSegments(this.edgeGeometry, edges));
          group.rotation.y = b.alongX ? 0 : Math.PI / 2;
        }
        group.position.set(b.x, 0, b.z);
        this.group.add(group);
        w = { group, panel, edges, born: t, lastHealth: b.health, flash: 0 };
        this.walls.set(id, w);
      }
      if (b.health < w.lastHealth - 0.001) w.flash = 0.15; // took a hit
      w.lastHealth = b.health;
      w.flash = Math.max(0, w.flash - dt);
      // Rise from the ground when deployed, fade over the last 1.5 s.
      const rise = Math.min(1, (t - w.born) / 0.25);
      const left = b.expiresAt - serverTime;
      const fade = Math.max(0, Math.min(1, left / 1.5));
      const flicker = left < 1.5 ? 0.75 + 0.25 * Math.sin(t * 40) : 1;
      const strength = (0.35 + 0.65 * b.health) * fade * flicker;
      if (b.dome) {
        w.group.scale.setScalar(Math.max(0.01, rise)); // grows out from you
      } else {
        w.group.scale.set(1, Math.max(0.01, rise), 1);
        w.group.position.y = (BARRIER_HEIGHT / 2) * rise;
      }
      w.panel.opacity = Math.min(0.85, ((b.dome ? 0.32 : 0.5) * strength + w.flash * 2) * rise);
      w.panel.color.copy(BASE_TINT).lerp(FLASH_TINT, Math.min(1, w.flash * 6));
      w.edges.opacity = Math.min(1, 0.9 * strength + w.flash * 4);
      this.texture.offset.x = (t * 0.05) % 1; // slow shimmer
    });
    for (const [id, w] of this.walls) {
      if (seen.has(id)) continue;
      w.group.removeFromParent();
      w.panel.dispose();
      w.edges.dispose();
      this.walls.delete(id);
    }
  }

  clear(): void {
    for (const w of this.walls.values()) {
      w.group.removeFromParent();
      w.panel.dispose();
      w.edges.dispose();
    }
    this.walls.clear();
  }
}
