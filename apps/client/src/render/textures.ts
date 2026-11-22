/** Small procedural canvas textures for the low-poly look (no external files needed). */
import * as THREE from 'three';

function canvasTexture(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, s: number) => void,
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas not supported');
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** One facade tile = one 3 m × 3 m window bay. */
export function facadeTexture(wall: string, trim: string, glass: string): THREE.CanvasTexture {
  return canvasTexture(128, (ctx, s) => {
    ctx.fillStyle = wall;
    ctx.fillRect(0, 0, s, s);
    // subtle brick/noise
    for (let i = 0; i < 220; i += 1) {
      ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.05})`;
      ctx.fillRect(Math.random() * s, Math.random() * s, 6, 3);
    }
    // floor line
    ctx.fillStyle = trim;
    ctx.fillRect(0, s - 10, s, 10);
    // window
    const wx = s * 0.22;
    const wy = s * 0.2;
    const ww = s * 0.56;
    const wh = s * 0.5;
    ctx.fillStyle = trim;
    ctx.fillRect(wx - 5, wy - 5, ww + 10, wh + 12);
    const g = ctx.createLinearGradient(0, wy, 0, wy + wh);
    g.addColorStop(0, glass);
    g.addColorStop(1, '#1d2a36');
    ctx.fillStyle = g;
    ctx.fillRect(wx, wy, ww, wh);
    ctx.fillStyle = trim;
    ctx.fillRect(wx + ww / 2 - 2, wy, 4, wh);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(wx + 4, wy + 4, ww / 2 - 10, 6);
  });
}

export function roofTexture(): THREE.CanvasTexture {
  return canvasTexture(64, (ctx, s) => {
    ctx.fillStyle = '#6d6a66';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 120; i += 1) {
      ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.08})`;
      ctx.fillRect(Math.random() * s, Math.random() * s, 3, 3);
    }
  });
}

export function asphaltTexture(): THREE.CanvasTexture {
  return canvasTexture(256, (ctx, s) => {
    ctx.fillStyle = '#3a3d42';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 2500; i += 1) {
      const v = 40 + Math.random() * 40;
      ctx.fillStyle = `rgba(${v},${v},${v + 4},0.35)`;
      ctx.fillRect(Math.random() * s, Math.random() * s, 2, 2);
    }
  });
}

export function tileTexture(base: string, line: string, tiles: number): THREE.CanvasTexture {
  return canvasTexture(128, (ctx, s) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, s, s);
    const step = s / tiles;
    for (let y = 0; y < tiles; y += 1) {
      for (let x = 0; x < tiles; x += 1) {
        ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.06})`;
        ctx.fillRect(x * step, y * step, step, step);
      }
    }
    ctx.strokeStyle = line;
    ctx.lineWidth = 2;
    for (let i = 0; i <= tiles; i += 1) {
      ctx.beginPath();
      ctx.moveTo(i * step, 0);
      ctx.lineTo(i * step, s);
      ctx.moveTo(0, i * step);
      ctx.lineTo(s, i * step);
      ctx.stroke();
    }
  });
}

export function crateTexture(): THREE.CanvasTexture {
  return canvasTexture(64, (ctx, s) => {
    ctx.fillStyle = '#a8773f';
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#8a5f2f';
    for (let i = 0; i < 4; i += 1) ctx.fillRect(0, i * 16 + 7, s, 2);
    ctx.strokeStyle = '#6b4520';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, s - 6, s - 6);
    ctx.beginPath();
    ctx.moveTo(4, 4);
    ctx.lineTo(s - 4, s - 4);
    ctx.stroke();
  });
}
