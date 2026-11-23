/**
 * Pooled visual effects: particle bursts, expanding rings, tracers, muzzle flashes and floating
 * damage numbers. Each effect type is a single draw call regardless of how many are active.
 */
import * as THREE from 'three';
import { byId } from '../ui/dom';

const MAX_PARTICLES = 600;
const MAX_TRACERS = 48;
const MAX_RINGS = 24;
const MAX_FLASHES = 16;
const MAX_NUMBERS = 24;

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  r: number;
  g: number;
  b: number;
}

interface Tracer {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  life: number;
}

interface Ring {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  maxScale: number;
}

interface Flash {
  x: number;
  y: number;
  z: number;
  life: number;
}

interface FloatingNumber {
  node: HTMLDivElement;
  x: number;
  z: number;
  life: number;
}

const TRACER_LIFE = 0.09;
const FLASH_LIFE = 0.06;
const NUMBER_LIFE = 0.8;

function softDotTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.8)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }
  return new THREE.CanvasTexture(c);
}

const v = new THREE.Vector3();

export class Effects {
  readonly group = new THREE.Group();
  private readonly particles: Particle[] = [];
  private readonly pPositions = new Float32Array(MAX_PARTICLES * 3);
  private readonly pColors = new Float32Array(MAX_PARTICLES * 3);
  private readonly points: THREE.Points;
  private readonly pPosAttr: THREE.BufferAttribute;
  private readonly pColAttr: THREE.BufferAttribute;
  private readonly tPosAttr: THREE.BufferAttribute;
  private readonly tColAttr: THREE.BufferAttribute;
  private readonly fPosAttr: THREE.BufferAttribute;
  private readonly tracers: Tracer[] = [];
  private readonly tPositions = new Float32Array(MAX_TRACERS * 6);
  private readonly tColors = new Float32Array(MAX_TRACERS * 6);
  private readonly lines: THREE.LineSegments;
  private readonly rings: Ring[] = [];
  private readonly flashes: Flash[] = [];
  private readonly fPositions = new Float32Array(MAX_FLASHES * 3);
  private readonly flashPoints: THREE.Points;
  private readonly numberLayer = byId<HTMLDivElement>('damage-numbers');
  private readonly numbers: FloatingNumber[] = [];

  constructor() {
    const dot = softDotTexture();

    const pGeo = new THREE.BufferGeometry();
    this.pPosAttr = new THREE.BufferAttribute(this.pPositions, 3);
    this.pColAttr = new THREE.BufferAttribute(this.pColors, 3);
    pGeo.setAttribute('position', this.pPosAttr);
    pGeo.setAttribute('color', this.pColAttr);
    pGeo.setDrawRange(0, 0);
    this.points = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({
        size: 0.22,
        map: dot,
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.points.frustumCulled = false;

    const tGeo = new THREE.BufferGeometry();
    this.tPosAttr = new THREE.BufferAttribute(this.tPositions, 3);
    this.tColAttr = new THREE.BufferAttribute(this.tColors, 3);
    tGeo.setAttribute('position', this.tPosAttr);
    tGeo.setAttribute('color', this.tColAttr);
    tGeo.setDrawRange(0, 0);
    this.lines = new THREE.LineSegments(
      tGeo,
      new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.lines.frustumCulled = false;

    const fGeo = new THREE.BufferGeometry();
    this.fPosAttr = new THREE.BufferAttribute(this.fPositions, 3);
    fGeo.setAttribute('position', this.fPosAttr);
    fGeo.setDrawRange(0, 0);
    this.flashPoints = new THREE.Points(
      fGeo,
      new THREE.PointsMaterial({
        size: 1.1,
        map: dot,
        color: 0xffd27a,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.flashPoints.frustumCulled = false;

    const ringGeo = new THREE.RingGeometry(0.8, 1, 32).rotateX(-Math.PI / 2);
    for (let i = 0; i < MAX_RINGS; i += 1) {
      const mat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: 0 });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.rings.push({ mesh, mat, life: 0, maxLife: 1, maxScale: 1 });
    }
    this.group.add(this.points, this.lines, this.flashPoints);
  }

  /** Radial particle burst (hits, deaths, pickups). */
  burst(x: number, y: number, z: number, color: number, count: number, speed: number, life = 0.5): void {
    const c = new THREE.Color(color);
    for (let i = 0; i < count; i += 1) {
      if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
      const a = Math.random() * Math.PI * 2;
      const up = Math.random() * 0.8 + 0.2;
      const s = speed * (0.4 + Math.random() * 0.6);
      this.particles.push({
        x,
        y,
        z,
        vx: Math.cos(a) * s,
        vy: up * s,
        vz: Math.sin(a) * s,
        life,
        maxLife: life,
        r: c.r,
        g: c.g,
        b: c.b,
      });
    }
  }

  ring(x: number, z: number, color: number, maxScale = 1.4, life = 0.35): void {
    const r = this.rings.find((ring) => ring.life <= 0) ?? this.rings[0];
    if (!r) return;
    r.life = life;
    r.maxLife = life;
    r.maxScale = maxScale;
    r.mat.color.set(color);
    r.mesh.position.set(x, 0.08, z);
    r.mesh.visible = true;
  }

  tracer(x0: number, z0: number, x1: number, z1: number): void {
    if (this.tracers.length >= MAX_TRACERS) this.tracers.shift();
    this.tracers.push({ x0, z0, x1, z1, life: TRACER_LIFE });
  }

  muzzleFlash(x: number, z: number): void {
    if (this.flashes.length >= MAX_FLASHES) this.flashes.shift();
    this.flashes.push({ x, y: 1.25, z, life: FLASH_LIFE });
  }

  damageNumber(x: number, z: number, amount: number, mine: boolean, headshot = false): void {
    let n = this.numbers.length >= MAX_NUMBERS ? this.numbers.shift() : undefined;
    if (!n) {
      const node = document.createElement('div');
      node.className = 'dmg-number';
      this.numberLayer.appendChild(node);
      n = { node, x, z, life: NUMBER_LIFE };
    }
    n.x = x + (Math.random() - 0.5) * 0.6;
    n.z = z;
    n.life = NUMBER_LIFE;
    n.node.textContent = headshot ? `HEADSHOT ${Math.round(amount)}` : `${Math.round(amount)}`;
    n.node.classList.toggle('mine', mine);
    n.node.classList.toggle('headshot', headshot);
    n.node.style.display = '';
    this.numbers.push(n);
  }

  update(dt: number, camera: THREE.Camera): void {
    // particles
    let pi = 0;
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      if (!p) continue;
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= 9 * dt;
      p.x += p.vx * dt;
      p.y = Math.max(0.05, p.y + p.vy * dt);
      p.z += p.vz * dt;
    }
    for (const p of this.particles) {
      const k = p.life / p.maxLife;
      this.pPositions.set([p.x, p.y, p.z], pi * 3);
      this.pColors.set([p.r * k, p.g * k, p.b * k], pi * 3);
      pi += 1;
    }
    this.points.geometry.setDrawRange(0, pi);
    this.pPosAttr.needsUpdate = true;
    this.pColAttr.needsUpdate = true;

    // tracers
    let ti = 0;
    for (let i = this.tracers.length - 1; i >= 0; i -= 1) {
      const t = this.tracers[i];
      if (!t) continue;
      t.life -= dt;
      if (t.life <= 0) this.tracers.splice(i, 1);
    }
    for (const t of this.tracers) {
      const k = t.life / TRACER_LIFE;
      this.tPositions.set([t.x0, 1.25, t.z0, t.x1, 1.25, t.z1], ti * 6);
      this.tColors.set([1 * k, 0.85 * k, 0.45 * k, 1 * k, 0.95 * k, 0.7 * k], ti * 6);
      ti += 1;
    }
    this.lines.geometry.setDrawRange(0, ti * 2);
    this.tPosAttr.needsUpdate = true;
    this.tColAttr.needsUpdate = true;

    // muzzle flashes
    let fi = 0;
    for (let i = this.flashes.length - 1; i >= 0; i -= 1) {
      const f = this.flashes[i];
      if (!f) continue;
      f.life -= dt;
      if (f.life <= 0) this.flashes.splice(i, 1);
    }
    for (const f of this.flashes) this.fPositions.set([f.x, f.y, f.z], fi++ * 3);
    this.flashPoints.geometry.setDrawRange(0, fi);
    this.fPosAttr.needsUpdate = true;

    // rings
    for (const r of this.rings) {
      if (r.life <= 0) continue;
      r.life -= dt;
      const t = 1 - Math.max(0, r.life) / r.maxLife;
      r.mesh.scale.setScalar(0.3 + t * r.maxScale);
      r.mat.opacity = (1 - t) * 0.9;
      if (r.life <= 0) r.mesh.visible = false;
    }

    // damage numbers (HTML overlay)
    for (let i = this.numbers.length - 1; i >= 0; i -= 1) {
      const n = this.numbers[i];
      if (!n) continue;
      n.life -= dt;
      if (n.life <= 0) {
        n.node.style.display = 'none';
        continue;
      }
      const t = 1 - n.life / NUMBER_LIFE;
      v.set(n.x, 2.2 + t * 1.2, n.z).project(camera);
      const sx = ((v.x + 1) / 2) * window.innerWidth;
      const sy = ((1 - v.y) / 2) * window.innerHeight;
      n.node.style.transform = `translate(-50%, -50%) translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) scale(${(1.25 - t * 0.35).toFixed(2)})`;
      n.node.style.opacity = `${Math.min(1, n.life / 0.3)}`;
    }
  }

  clear(): void {
    this.particles.length = 0;
    this.tracers.length = 0;
    this.flashes.length = 0;
    for (const r of this.rings) {
      r.life = 0;
      r.mesh.visible = false;
    }
    for (const n of this.numbers) n.node.style.display = 'none';
  }
}
