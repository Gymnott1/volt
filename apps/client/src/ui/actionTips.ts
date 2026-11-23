/**
 * Context-sensitive key prompts ("Shift  Sprint", "C  Crouch to stay hidden"…) shown at the
 * bottom of the screen for the current device. Teaching tips disappear once the player has used
 * that action a few times (remembered locally); situational ones (reload, climb out) always show.
 */
import { BINDINGS, keysFor, type Action } from '../input/bindings';
import type { InputDevice } from '../input/input';
import { keyCaps } from './components/keyCaps';
import { byId, clear, el } from './dom';

export interface TipContext {
  device: InputDevice;
  alive: boolean;
  moving: boolean;
  sprinting: boolean;
  stamina: number;
  crouching: boolean;
  /** 0 visible, 1 sneaking, 2 hedge, 3 dumpster. */
  stealth: number;
  /** Standing in a hedge footprint (hidden or not). */
  inHedge: boolean;
  hp: number;
  gunEmpty: boolean;
  grenades: number;
  barrierReady: boolean;
  /** Golden tracker charges. */
  trackers: number;
  /** Over-the-shoulder / first-person camera (the mouse already looks around). */
  lookMode: boolean;
  enemyNear: boolean;
  /** Seconds since the match started for this player. */
  elapsed: number;
  /** Info line (e.g. "Armor full") shown without a key. */
  notice: string | null;
}

interface Tip {
  id: string;
  action: Action | null;
  text: string;
  when: (c: TipContext) => boolean;
  /** Hidden after this many uses of `action` (0 = always shown when relevant). */
  learnAfter: number;
}

const TIPS: Tip[] = [
  { id: 'out', action: 'interact', text: 'Climb out', when: (c) => c.stealth === 3, learnAfter: 0 },
  { id: 'ambush', action: 'attack', text: 'Ambush', when: (c) => c.stealth === 3, learnAfter: 0 },
  { id: 'reload', action: 'reload', text: 'Reload', when: (c) => c.gunEmpty, learnAfter: 0 },
  {
    id: 'hedge',
    action: 'crouch',
    text: 'Crouch to stay hidden',
    when: (c) => c.inHedge && !c.crouching && c.stealth !== 3,
    learnAfter: 4,
  },
  { id: 'roll', action: 'roll', text: 'Dodge roll', when: (c) => c.hp < 45 && c.enemyNear, learnAfter: 5 },
  {
    id: 'look',
    action: 'look',
    text: 'Look around',
    when: (c) => c.elapsed > 3 && !c.lookMode,
    learnAfter: 1,
  },
  {
    id: 'camera',
    action: 'cameraMode',
    text: 'First-person / shoulder camera',
    when: (c) => c.elapsed > 40 && !c.lookMode,
    learnAfter: 1,
  },
  { id: 'help', action: 'help', text: 'All controls', when: (c) => c.elapsed < 20, learnAfter: 1 },
  {
    id: 'sprint',
    action: 'sprint',
    text: 'Sprint',
    when: (c) => c.moving && !c.sprinting && !c.crouching && c.stamina > 60,
    learnAfter: 3,
  },
  { id: 'tracker', action: 'targets', text: 'Golden search', when: (c) => c.trackers > 0, learnAfter: 0 },
  {
    id: 'barrier',
    action: 'barrier',
    text: 'Shield (hold: 360° dome)',
    when: (c) => c.enemyNear && c.barrierReady && c.stealth !== 3,
    learnAfter: 2,
  },
  { id: 'grenade', action: 'grenade', text: 'Throw grenade', when: (c) => c.grenades > 0, learnAfter: 2 },
  { id: 'jump', action: 'jump', text: 'Jump — climb onto cars', when: (c) => c.elapsed > 12, learnAfter: 2 },
  {
    id: 'sneak',
    action: 'crouch',
    text: 'Sneak (off the radar)',
    when: (c) => c.elapsed > 25 && !c.crouching,
    learnAfter: 3,
  },
];

const MAX_TIPS = 3;
const STORE_KEY = 'volt-district.learned';

export class ActionTips {
  private readonly root = byId<HTMLDivElement>('action-tips');
  private readonly used = new Map<Action, number>();
  private lastKey = '';

  constructor() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
          if (k in BINDINGS && typeof v === 'number') this.used.set(k as Action, v);
        }
      }
    } catch {
      // storage unavailable — tips just show again next time
    }
  }

  /** Counts a use of an action (press, not hold). */
  markUsed(action: Action): void {
    const n = (this.used.get(action) ?? 0) + 1;
    this.used.set(action, n);
    if (n <= 6) this.save();
  }

  private save(): void {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(Object.fromEntries(this.used)));
    } catch {
      // ignore
    }
  }

  update(c: TipContext): void {
    const shown: Tip[] = [];
    if (c.alive) {
      for (const t of TIPS) {
        if (shown.length >= MAX_TIPS) break;
        if (t.action && keysFor(t.action, c.device).length === 0) continue;
        if (t.learnAfter > 0 && t.action && (this.used.get(t.action) ?? 0) >= t.learnAfter) continue;
        if (shown.some((s) => s.action === t.action)) continue;
        if (t.when(c)) shown.push(t);
      }
    }
    const notice = c.alive ? c.notice : null;
    const key = `${c.device}|${shown.map((t) => t.id).join(',')}|${notice ?? ''}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    clear(this.root);
    if (notice) this.root.appendChild(el('div', { class: 'tip notice', text: notice }));
    for (const t of shown) {
      const keys = t.action ? keysFor(t.action, c.device).slice(0, 1) : [];
      this.root.appendChild(
        el('div', { class: 'tip' }, [keyCaps(keys, c.device), el('span', { text: t.text })]),
      );
    }
  }

  reset(): void {
    this.lastKey = '';
    clear(this.root);
  }
}
