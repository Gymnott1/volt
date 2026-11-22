/** 2D (x/z ground plane) vector, collision and raycast helpers shared by server and client. */

export interface Vec2 {
  x: number;
  z: number;
}

/** Axis-aligned box on the ground plane. */
export interface Aabb {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export interface Circle {
  x: number;
  z: number;
  r: number;
}

export const EPSILON = 1e-6;

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function length(x: number, z: number): number {
  return Math.hypot(x, z);
}

export function distSq(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return dx * dx + dz * dz;
}

export function dist(a: Vec2, b: Vec2): number {
  return Math.sqrt(distSq(a, b));
}

/** Wraps an angle to (-PI, PI]. */
export function wrapAngle(a: number): number {
  const twoPi = Math.PI * 2;
  let r = a % twoPi;
  if (r <= -Math.PI) r += twoPi;
  else if (r > Math.PI) r -= twoPi;
  return r;
}

/** Shortest signed difference b - a. */
export function angleDiff(a: number, b: number): number {
  return wrapAngle(b - a);
}

/** Lerp between angles along the shortest path. */
export function lerpAngle(a: number, b: number, t: number): number {
  return wrapAngle(a + angleDiff(a, b) * t);
}

/**
 * Aim angle convention: angle 0 faces +X, angle PI/2 faces +Z.
 * direction = (cos(aim), sin(aim)).
 */
export function dirFromAngle(angle: number): Vec2 {
  return { x: Math.cos(angle), z: Math.sin(angle) };
}

export function angleFromDir(x: number, z: number): number {
  return Math.atan2(z, x);
}

/** Clamps each axis to [-1, 1] and normalizes if the vector is longer than 1. Non-finite → 0. */
export function sanitizeMoveVector(x: number, z: number): Vec2 {
  const cx = Number.isFinite(x) ? clamp(x, -1, 1) : 0;
  const cz = Number.isFinite(z) ? clamp(z, -1, 1) : 0;
  const len = Math.hypot(cx, cz);
  if (len > 1) return { x: cx / len, z: cz / len };
  return { x: cx, z: cz };
}

export function pointInAabb(p: Vec2, b: Aabb): boolean {
  return p.x >= b.minX && p.x <= b.maxX && p.z >= b.minZ && p.z <= b.maxZ;
}

export function circleIntersectsAabb(c: Vec2, r: number, b: Aabb): boolean {
  const nx = clamp(c.x, b.minX, b.maxX);
  const nz = clamp(c.z, b.minZ, b.maxZ);
  const dx = c.x - nx;
  const dz = c.z - nz;
  return dx * dx + dz * dz < r * r;
}

export function circleIntersectsCircle(c: Vec2, r: number, o: Circle): boolean {
  const rr = r + o.r;
  return distSq(c, o) < rr * rr;
}

/**
 * Pushes a circle out of a box. Returns the corrected position, or null when there is no overlap.
 * Handles the center-inside-box case by pushing out along the shallowest axis.
 */
export function resolveCircleAabb(p: Vec2, r: number, b: Aabb): Vec2 | null {
  const nx = clamp(p.x, b.minX, b.maxX);
  const nz = clamp(p.z, b.minZ, b.maxZ);
  const dx = p.x - nx;
  const dz = p.z - nz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= r * r) return null;
  if (d2 > EPSILON * EPSILON) {
    const d = Math.sqrt(d2);
    const push = r - d;
    return { x: p.x + (dx / d) * push, z: p.z + (dz / d) * push };
  }
  // Center is inside the box: exit through the nearest face.
  const left = p.x - b.minX;
  const right = b.maxX - p.x;
  const top = p.z - b.minZ;
  const bottom = b.maxZ - p.z;
  const m = Math.min(left, right, top, bottom);
  if (m === left) return { x: b.minX - r, z: p.z };
  if (m === right) return { x: b.maxX + r, z: p.z };
  if (m === top) return { x: p.x, z: b.minZ - r };
  return { x: p.x, z: b.maxZ + r };
}

/** Pushes a circle (p, r) out of another circle. Returns null when there is no overlap. */
export function resolveCircleCircle(p: Vec2, r: number, o: Circle): Vec2 | null {
  const dx = p.x - o.x;
  const dz = p.z - o.z;
  const rr = r + o.r;
  const d2 = dx * dx + dz * dz;
  if (d2 >= rr * rr) return null;
  const d = Math.sqrt(d2);
  if (d < EPSILON) return { x: o.x + rr, z: o.z };
  const push = rr - d;
  return { x: p.x + (dx / d) * push, z: p.z + (dz / d) * push };
}

/**
 * Segment (from → to) vs AABB using the slab method.
 * Returns the entry parameter t in [0, 1], or null if no hit. A segment starting inside returns 0.
 */
export function segmentAabb(from: Vec2, to: Vec2, b: Aabb): number | null {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dx) < EPSILON) {
    if (from.x < b.minX || from.x > b.maxX) return null;
  } else {
    const inv = 1 / dx;
    let t1 = (b.minX - from.x) * inv;
    let t2 = (b.maxX - from.x) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(dz) < EPSILON) {
    if (from.z < b.minZ || from.z > b.maxZ) return null;
  } else {
    const inv = 1 / dz;
    let t1 = (b.minZ - from.z) * inv;
    let t2 = (b.maxZ - from.z) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }
  return tMin;
}

/** Segment (from → to) vs circle. Returns the first hit parameter t in [0, 1], or null. */
export function segmentCircle(from: Vec2, to: Vec2, c: Circle): number | null {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const fx = from.x - c.x;
  const fz = from.z - c.z;
  const a = dx * dx + dz * dz;
  const cc = fx * fx + fz * fz - c.r * c.r;
  if (cc <= 0) return 0; // starts inside
  if (a < EPSILON) return null;
  const b = 2 * (fx * dx + fz * dz);
  const disc = b * b - 4 * a * cc;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? t : null;
}

/** True when `target` lies within a frontal arc of `arcRad` (full angle) around `facing`. */
export function isInArc(origin: Vec2, facing: number, arcRad: number, target: Vec2): boolean {
  const dx = target.x - origin.x;
  const dz = target.z - origin.z;
  if (dx * dx + dz * dz < EPSILON) return true;
  const ang = Math.atan2(dz, dx);
  return Math.abs(angleDiff(facing, ang)) <= arcRad / 2;
}

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** Deterministic, seedable PRNG (mulberry32) — handy for tests and bot behaviour. */
export function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
