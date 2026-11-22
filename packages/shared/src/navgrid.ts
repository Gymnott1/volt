/**
 * Walkability grid + A* over the shared map (used by server bots and test tooling).
 * Built once, lazily. Cells are 0.5 m; a cell is walkable when a player fits at its center.
 */
import { PLAYER_RADIUS } from './constants.js';
import { INTERIOR, isPositionFree } from './map.js';
import type { Vec2 } from './math.js';

export const NAV_CELL = 0.5;
const COLS = Math.round((INTERIOR.maxX - INTERIOR.minX) / NAV_CELL);
const ROWS = Math.round((INTERIOR.maxZ - INTERIOR.minZ) / NAV_CELL);
const CLEARANCE = PLAYER_RADIUS + 0.08;

let grid: Uint8Array | null = null;
const gScore = new Float64Array(COLS * ROWS);
const cameFrom = new Int32Array(COLS * ROWS);
const seen = new Uint32Array(COLS * ROWS);
const closed = new Uint32Array(COLS * ROWS);
let searchStamp = 0;

function buildGrid(): Uint8Array {
  const g = new Uint8Array(COLS * ROWS);
  for (let r = 0; r < ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      g[r * COLS + c] = isPositionFree(cellCenter(c, r), CLEARANCE) ? 1 : 0;
    }
  }
  return g;
}

function getGrid(): Uint8Array {
  grid ??= buildGrid();
  return grid;
}

/** Builds the grid up front (≈100 ms) so it never happens inside a simulation tick. */
export function prepareNavGrid(): void {
  getGrid();
}

function cellCenter(c: number, r: number): Vec2 {
  return { x: INTERIOR.minX + (c + 0.5) * NAV_CELL, z: INTERIOR.minZ + (r + 0.5) * NAV_CELL };
}

function toCell(p: Vec2): [number, number] {
  const c = Math.min(COLS - 1, Math.max(0, Math.floor((p.x - INTERIOR.minX) / NAV_CELL)));
  const r = Math.min(ROWS - 1, Math.max(0, Math.floor((p.z - INTERIOR.minZ) / NAV_CELL)));
  return [c, r];
}

export function isWalkableCell(c: number, r: number): boolean {
  if (c < 0 || r < 0 || c >= COLS || r >= ROWS) return false;
  return getGrid()[r * COLS + c] === 1;
}

/** Nearest walkable cell to a point (spiral search). */
function nearestWalkable(p: Vec2): [number, number] | null {
  const [c0, r0] = toCell(p);
  for (let rad = 0; rad < 12; rad += 1) {
    for (let dr = -rad; dr <= rad; dr += 1) {
      for (let dc = -rad; dc <= rad; dc += 1) {
        if (Math.max(Math.abs(dr), Math.abs(dc)) !== rad) continue;
        if (isWalkableCell(c0 + dc, r0 + dr)) return [c0 + dc, r0 + dr];
      }
    }
  }
  return null;
}

/** True when every grid cell along the straight segment a→b is walkable. */
export function walkableLine(a: Vec2, b: Vec2): boolean {
  const d = Math.hypot(b.x - a.x, b.z - a.z);
  const steps = Math.max(1, Math.ceil(d / (NAV_CELL * 0.5)));
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const [c, r] = toCell({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    if (!isWalkableCell(c, r)) return false;
  }
  return true;
}

/** Binary min-heap keyed by f-score. */
class Heap {
  private items: { k: number; f: number }[] = [];
  get size(): number {
    return this.items.length;
  }
  push(k: number, f: number): void {
    const a = this.items;
    a.push({ k, f });
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      const ai = a[i];
      const ap = a[p];
      if (!ai || !ap || ap.f <= ai.f) break;
      a[i] = ap;
      a[p] = ai;
      i = p;
    }
  }
  pop(): number | undefined {
    const a = this.items;
    const top = a[0];
    const last = a.pop();
    if (a.length > 0 && last) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if ((a[l]?.f ?? Infinity) < (a[m]?.f ?? Infinity)) m = l;
        if ((a[r]?.f ?? Infinity) < (a[m]?.f ?? Infinity)) m = r;
        if (m === i) break;
        const am = a[m];
        const ai = a[i];
        if (!am || !ai) break;
        a[m] = ai;
        a[i] = am;
        i = m;
      }
    }
    return top?.k;
  }
}

const DIRS: readonly [number, number, number][] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

/**
 * A* path from `from` to `to`. Returns smoothed waypoints (excluding the start), or null if
 * unreachable. `maxNodes` bounds the work per call.
 */
export function findPath(from: Vec2, to: Vec2, maxNodes = 6000): Vec2[] | null {
  const start = nearestWalkable(from);
  const goal = nearestWalkable(to);
  if (!start || !goal) return null;
  const startK = start[1] * COLS + start[0];
  const goalK = goal[1] * COLS + goal[0];

  // Typed-array scratch space reused across searches (generation stamps avoid clearing).
  searchStamp += 1;
  if (searchStamp === 0xffffffff) {
    seen.fill(0);
    closed.fill(0);
    searchStamp = 1;
  }
  const stamp = searchStamp;
  const gOf = (k: number): number => (seen[k] === stamp ? (gScore[k] ?? Infinity) : Infinity);

  seen[startK] = stamp;
  gScore[startK] = 0;
  cameFrom[startK] = -1;
  const open = new Heap();
  const h = (c: number, r: number): number => Math.hypot(c - goal[0], r - goal[1]);
  open.push(startK, h(start[0], start[1]));
  let expanded = 0;
  let found = startK === goalK;
  while (!found && open.size > 0 && expanded < maxNodes) {
    const k = open.pop();
    if (k === undefined) break;
    if (k === goalK) {
      found = true;
      break;
    }
    if (closed[k] === stamp) continue;
    closed[k] = stamp;
    expanded += 1;
    const c = k % COLS;
    const r = (k - c) / COLS;
    const gk = gOf(k);
    for (const [dc, dr, cost] of DIRS) {
      const nc = c + dc;
      const nr = r + dr;
      if (!isWalkableCell(nc, nr)) continue;
      // no corner cutting
      if (dc !== 0 && dr !== 0 && (!isWalkableCell(c + dc, r) || !isWalkableCell(c, r + dr))) continue;
      const nk = nr * COLS + nc;
      const ng = gk + cost;
      if (ng < gOf(nk)) {
        seen[nk] = stamp;
        gScore[nk] = ng;
        cameFrom[nk] = k;
        open.push(nk, ng + h(nc, nr));
      }
    }
  }
  if (!found) return null;

  const cells: Vec2[] = [];
  let cur = goalK;
  while (cur !== startK && cur >= 0) {
    const c = cur % COLS;
    cells.push(cellCenter(c, (cur - c) / COLS));
    cur = cameFrom[cur] ?? -1;
  }
  cells.reverse();
  cells.push({ x: to.x, z: to.z });

  // String-pulling: skip waypoints that are directly reachable.
  const out: Vec2[] = [];
  let anchor: Vec2 = from;
  let i = 0;
  while (i < cells.length) {
    let j = cells.length - 1;
    while (j > i) {
      const cj = cells[j];
      if (cj && walkableLine(anchor, cj)) break;
      j -= 1;
    }
    const wp = cells[j];
    if (!wp) break;
    out.push(wp);
    anchor = wp;
    i = j + 1;
  }
  return out;
}
