/**
 * Walkability height map + A* over the shared map (used by server bots and test tooling).
 * Built once, lazily. Cells are 0.5 m. Each cell has the height a player would stand at there —
 * the street (0), a stair step or a roof deck — and is walkable when a player fits at that height.
 * Neighbouring cells connect only when the height difference can be walked (a step), so paths
 * climb roof decks and watchtowers by their stairs and never "through" a wall.
 */
import { PLAYER_RADIUS, STEP_UP } from './constants.js';
import { BOX_PROPS, INTERIOR, SOLID_BOXES, SOLID_CIRCLES, STAIR_RISE } from './map.js';
import { circleIntersectsAabb, type Vec2 } from './math.js';

export const NAV_CELL = 0.5;
const COLS = Math.round((INTERIOR.maxX - INTERIOR.minX) / NAV_CELL);
const ROWS = Math.round((INTERIOR.maxZ - INTERIOR.minZ) / NAV_CELL);
const CLEARANCE = PLAYER_RADIUS + 0.08;
const STEP_CLEARANCE = PLAYER_RADIUS * 0.5;

let grid: Uint8Array | null = null;
const heights = new Float32Array(COLS * ROWS);
const stairCell = new Uint8Array(COLS * ROWS);
/** Surfaces you can walk on above the street. */
const STANDABLE = BOX_PROPS.filter((b) => b.kind === 'deck' || b.kind === 'step');
const gScore = new Float64Array(COLS * ROWS);
const cameFrom = new Int32Array(COLS * ROWS);
const seen = new Uint32Array(COLS * ROWS);
const closed = new Uint32Array(COLS * ROWS);
let searchStamp = 0;

function buildGrid(): Uint8Array {
  const g = new Uint8Array(COLS * ROWS);
  for (let r = 0; r < ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      const p = cellCenter(c, r);
      const k = r * COLS + c;
      // Stand height: the highest deck / step under the cell center, else the street.
      let top = 0;
      let stair = false;
      for (const b of STANDABLE) {
        if (b.height > top && p.x >= b.minX && p.x <= b.maxX && p.z >= b.minZ && p.z <= b.maxZ) {
          top = b.height;
          stair = b.kind === 'step';
        }
      }
      heights[k] = top;
      stairCell[k] = stair ? 1 : 0;
      g[k] = fitsAt(p, top) ? 1 : 0;
    }
  }
  return g;
}

/** A player fits at `p` standing at height `top`: nothing taller than a step overlaps them. */
function fitsAt(p: Vec2, top: number): boolean {
  const lim = top + STEP_UP;
  if (p.x - CLEARANCE < INTERIOR.minX || p.x + CLEARANCE > INTERIOR.maxX) return false;
  if (p.z - CLEARANCE < INTERIOR.minZ || p.z + CLEARANCE > INTERIOR.maxZ) return false;
  for (const b of SOLID_BOXES) {
    // Stairs are climbed one step at a time: only the feet must clear the next couple of steps
    // up. Higher steps are a wall like anything else (e.g. the side of a staircase).
    const r = b.kind === 'step' && b.height <= top + STAIR_RISE * 2 + 0.01 ? STEP_CLEARANCE : CLEARANCE;
    if (b.height > lim && circleIntersectsAabb(p, r, b)) return false;
  }
  for (const o of SOLID_CIRCLES) {
    if (o.height > lim && (p.x - o.x) ** 2 + (p.z - o.z) ** 2 < (o.r + CLEARANCE) ** 2) return false;
  }
  return true;
}

/** Walking between two neighbouring cells is possible (a step up / down at most). */
function canStep(a: number, b: number): boolean {
  const dh = Math.abs((heights[a] ?? 0) - (heights[b] ?? 0));
  // Stair cells may skip one step between 0.5 m cells (steps are ~0.4 m deep).
  const lim = stairCell[a] === 1 || stairCell[b] === 1 ? STAIR_RISE * 2 + 0.01 : STEP_UP + 0.01;
  return dh <= lim;
}

/** Stand height of the walkable cell nearest to p (street = 0). */
export function navHeight(p: Vec2): number {
  getGrid();
  const [c, r] = toCell(p);
  return heights[r * COLS + c] ?? 0;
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

/** True when every grid cell along the straight segment a→b is walkable, with no wall or drop. */
export function walkableLine(a: Vec2, b: Vec2): boolean {
  const d = Math.hypot(b.x - a.x, b.z - a.z);
  const steps = Math.max(1, Math.ceil(d / (NAV_CELL * 0.5)));
  let prev = -1;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const [c, r] = toCell({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    if (!isWalkableCell(c, r)) return false;
    const k = r * COLS + c;
    if (prev >= 0 && k !== prev && !canStep(prev, k)) return false;
    prev = k;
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
      const nk = nr * COLS + nc;
      if (!canStep(k, nk)) continue;
      // no corner cutting
      if (dc !== 0 && dr !== 0) {
        const a = r * COLS + c + dc;
        const b = (r + dr) * COLS + c;
        if (!isWalkableCell(c + dc, r) || !isWalkableCell(c, r + dr) || !canStep(k, a) || !canStep(k, b))
          continue;
      }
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
