/**
 * Server-side bots (spec §8). Bots only produce InputMessages that go through the exact same
 * queue, movement and combat systems as humans — they can't cheat either.
 *
 * State machine: wander → go for nearest coin → pick up weapon if close → attack nearest player
 * in range → flee when HP < 25.
 */
import {
  BOT_FILL_TARGET,
  BOT_FLEE_HP,
  BOT_NAME_PREFIX,
  ITEM_PICKUP_RADIUS,
  WEAPONS,
  distSq,
  findPath,
  blockedBetween,
  CHEST_HEIGHT,
  EYE_HEIGHT,
  neutralInput,
  slotOf,
  walkableLine,
  BOX_PROPS,
  PERCHES,
  HELMETS,
  OUTFIT_COLORS,
  SKIN_TONES,
  packPaint,
  randomFreePoint,
  type InputMessage,
  type Vec2,
} from '@street-arena/shared';
import type { SimCoin, SimItem, SimPlayer } from '../sim/types.js';
import { isHeldWeapon } from '../sim/types.js';

export type BotState = 'wander' | 'coin' | 'weapon' | 'attack' | 'flee';

const BOT_NAMES = [
  'Rusty',
  'Blaze',
  'Nova',
  'Tank',
  'Ziggy',
  'Pixel',
  'Bolt',
  'Mako',
  'Echo',
  'Juno',
  'Rook',
  'Vex',
  'Dozer',
  'Kit',
  'Sable',
  'Moss',
];

const SIGHT_RANGE = 13;
/** Crouched players are noticed much later — sneaking up on a bot works. */
const SIGHT_RANGE_CROUCHED = 7;
const COIN_RANGE = 16;
const WEAPON_RANGE = 12;
const GUN_ENGAGE_RANGE = 9;
/** Bots with a long gun spot targets from further away and hold raised vantage points. */
const LONG_GUNS: ReadonlySet<string> = new Set(['sniper', 'rifle']);
const SIGHT_RANGE_LONG = 40;
/** A bot that was just shot turns on its attacker for this long, wherever they are. */
const RETALIATE_SECONDS = 4;
/** Aim error of a perched long gun, in meters at the target. */
const PERCH_AIM_ERROR_M = 0.6;
const DECKS = BOX_PROPS.filter((b) => b.kind === 'deck');
/** Standing on a roof deck / watchtower (not just somewhere up its stairs). */
function onPerch(bot: SimPlayer): boolean {
  return DECKS.some(
    (d) =>
      bot.mv.y >= d.height - 0.05 &&
      bot.pos.x >= d.minX &&
      bot.pos.x <= d.maxX &&
      bot.pos.z >= d.minZ &&
      bot.pos.z <= d.maxZ,
  );
}
/** Chance that a wandering bot picks a perch as its next goal. */
const PERCH_WANDER_CHANCE = 0.15;
/** Hold a perch this long, then go hunting (and don't climb again for a while). */
const PERCH_HOLD_SECONDS = 35;
const PERCH_COOLDOWN_SECONDS = 25;
/** Stuck detection: less than STUCK_DIST moved in STUCK_SECONDS while heading somewhere. */
const STUCK_SECONDS = 1.5;
const STUCK_DIST = 0.4;
const NUDGE_SECONDS = 0.6;
/** Goals found unreachable are skipped this long. */
const AVOID_SECONDS = 12;
const REPATH_MS = 900;
/** Max aim error (radians) — bots are beatable on purpose. */
const AIM_ERROR = 0.14;
/** Seconds a bot needs to "notice" a new target before attacking. */
const REACTION_TIME = 0.35;

/** Max A* searches across all bots per tick (spreads path-finding cost over ticks). */
const PATH_BUDGET_PER_TICK = 2;
let pathBudget = PATH_BUDGET_PER_TICK;

/** Call once per tick before bots think. */
export function resetBotPathBudget(): void {
  pathBudget = PATH_BUDGET_PER_TICK;
}

export interface BotWorld {
  time: number;
  players: Map<string, SimPlayer>;
  coins: Map<string, SimCoin>;
  items: Map<string, SimItem>;
  rand: () => number;
  /** Server visibility (bots can't see hidden players either). */
  canSee(viewerId: string, targetId: string): boolean;
}

export class BotBrain {
  state: BotState = 'wander';
  private seq = 0;
  private path: Vec2[] = [];
  private goal: Vec2 | null = null;
  private repathAt = 0;
  private targetId: string | null = null;
  private targetSince = 0;
  private aimJitter = 0;
  private interactLatch = false;
  private strafe = 1;
  private strafeUntil = 0;
  // Getting unstuck: progress check, sidestep, and goals that turned out unreachable.
  private progressAt = 0;
  private progressPos: Vec2 = { x: 0, z: 0 };
  private nudgeUntil = 0;
  private nudgeDir: Vec2 = { x: 0, z: 0 };
  private avoid: { x: number; z: number; until: number }[] = [];
  /** Perch: when this bot got up there, and when it may climb one again. */
  private perchSince = -1;
  private perchCooldownUntil = 0;

  constructor(readonly id: string) {}

  /** Produces this tick's input for the bot. */
  think(world: BotWorld, bot: SimPlayer): InputMessage {
    this.seq += 1;
    const idle: InputMessage = neutralInput(this.seq, bot.aim);
    if (!bot.alive) {
      this.reset();
      return idle;
    }
    const now = world.time;
    const moving = this.checkProgress(world, bot);
    if (now < this.nudgeUntil) {
      // Sidestep out of whatever we were pushing against.
      return { ...idle, moveX: this.nudgeDir.x, moveZ: this.nudgeDir.z, sprint: true };
    }
    if (!moving) {
      // Stuck against something: forget the goal (avoid it for a while) and sidestep.
      if (this.goal) this.avoid.push({ x: this.goal.x, z: this.goal.z, until: now + AVOID_SECONDS });
      this.goal = null;
      this.path = [];
      const a = world.rand() * Math.PI * 2;
      this.nudgeDir = { x: Math.cos(a), z: Math.sin(a) };
      this.nudgeUntil = now + NUDGE_SECONDS;
    }
    this.avoid = this.avoid.filter((v) => v.until > now);
    const enemy = this.pickEnemy(world, bot);
    if (enemy?.id !== this.targetId) {
      this.targetId = enemy?.id ?? null;
      this.targetSince = now;
      this.aimJitter = (world.rand() * 2 - 1) * AIM_ERROR;
    }

    // 1) Flee when hurt (sprint away, dodge-roll if they're right on us).
    if (bot.hp < BOT_FLEE_HP && enemy) {
      this.state = 'flee';
      const away = { x: bot.pos.x - enemy.pos.x, z: bot.pos.z - enemy.pos.z };
      const len = Math.hypot(away.x, away.z) || 1;
      const medkit = this.nearestItem(world, bot, (it) => it.kind === 'medkit', 20);
      const dest = medkit ?? { x: bot.pos.x + (away.x / len) * 8, z: bot.pos.z + (away.z / len) * 8 };
      const out = this.moveToward(world, bot, dest, { ...idle, sprint: true }, Math.atan2(away.z, away.x));
      if (len < 2.5 && world.rand() < 0.08) out.roll = true;
      return out;
    }

    // 2) Attack the nearest visible player in range.
    if (enemy) {
      this.state = 'attack';
      const dx = enemy.pos.x - bot.pos.x;
      const dz = enemy.pos.z - bot.pos.z;
      const d = Math.hypot(dx, dz);
      // Pick the right tool: gun at range (if it has ammo), melee up close, else fists.
      const gunReady = bot.gun !== null && bot.gun.mag + bot.gun.reserve > 0;
      const wantSlot = gunReady && (d > 2.6 || !bot.melee) ? 3 : bot.melee ? 2 : gunReady ? 3 : 1;
      const slotNow = bot.slot === 'gun' ? 3 : bot.slot === 'melee' ? 2 : 1;
      const slot = wantSlot !== slotNow ? wantSlot : 0;
      const def = WEAPONS[bot.weapon.id];
      const aim = Math.atan2(dz, dx) + this.aimJitter * (def.kind === 'hitscan' ? 1 : 0.3);
      const ready = now - this.targetSince >= REACTION_TIME;
      // Under fire from a gun and hurt: sometimes throw up a shield wall toward the shooter.
      const enemyGun = WEAPONS[enemy.weapon.id].kind === 'hitscan';
      if (enemyGun && bot.hp < 70 && d > 4 && now >= bot.nextBarrierAt && ready && world.rand() < 0.04) {
        return { ...idle, aim: Math.atan2(dz, dx), barrier: true };
      }
      // Occasionally lob a grenade at mid range.
      if (bot.grenades > 0 && d > 5 && d < 13 && ready && world.rand() < 0.02) {
        return { ...idle, aim: Math.atan2(dz, dx), throw: true, aimDist: d };
      }
      if (def.kind === 'hitscan') {
        // Sniping from a perch: hold position (no strafing off the roof) and shoot.
        if (onPerch(bot) && LONG_GUNS.has(bot.weapon.id) && d <= def.range) {
          // Steady from a perch: a fresh error every shot, about ±0.6 m at the target.
          const err = (world.rand() * 2 - 1) * Math.min(AIM_ERROR, PERCH_AIM_ERROR_M / Math.max(1, d));
          return { ...idle, aim: Math.atan2(dz, dx) + err, attack: ready, slot };
        }
        if (d <= GUN_ENGAGE_RANGE) {
          if (now > this.strafeUntil) {
            this.strafe = world.rand() < 0.5 ? -1 : 1;
            this.strafeUntil = now + 0.6 + world.rand() * 0.8;
            this.aimJitter = (world.rand() * 2 - 1) * AIM_ERROR;
          }
          const px = (-dz / (d || 1)) * this.strafe * 0.6;
          const pz = (dx / (d || 1)) * this.strafe * 0.6;
          return { ...idle, moveX: px, moveZ: pz, aim, attack: ready, slot };
        }
        return { ...this.moveToward(world, bot, enemy.pos, idle, aim), slot };
      }
      const reach = def.range + 0.25;
      if (d <= reach) return { ...idle, aim, attack: ready, slot };
      return { ...this.moveToward(world, bot, enemy.pos, { ...idle, sprint: d > 7 }, aim), slot };
    }
    this.targetId = null;

    // 3) Grab a weapon for an empty slot (or grenades) if one is close.
    const weapon = this.nearestItem(
      world,
      bot,
      (it) =>
        (isHeldWeapon(it.kind) && (slotOf(it.kind) === 'melee' ? !bot.melee : !bot.gun)) ||
        (it.kind === 'grenade' && bot.grenades < 2),
      WEAPON_RANGE,
    );
    if (weapon) {
      this.state = 'weapon';
      if (weapon.kind !== 'grenade' && Math.sqrt(distSq(bot.pos, weapon)) <= ITEM_PICKUP_RADIUS * 0.8) {
        // toggle interact so the server sees a fresh key press
        this.interactLatch = !this.interactLatch;
        return { ...idle, interact: this.interactLatch };
      }
      return this.moveToward(world, bot, weapon, idle);
    }

    // 3b) Long gun: climb to the nearest perch and hold it (for a while, then go hunting).
    if (bot.gun && LONG_GUNS.has(bot.gun.id) && now >= this.perchCooldownUntil) {
      if (onPerch(bot)) {
        this.state = 'wander';
        if (this.perchSince < 0) this.perchSince = now;
        if (now - this.perchSince > PERCH_HOLD_SECONDS) {
          this.perchSince = -1;
          this.perchCooldownUntil = now + PERCH_COOLDOWN_SECONDS;
        } else {
          this.progressAt = now; // holding still on purpose
          return { ...idle, aim: bot.aim + 0.6 * (1 / 20) }; // slowly scan the street
        }
      } else {
        this.perchSince = -1;
      }
      const perch = now >= this.perchCooldownUntil ? nearestPerch(bot.pos) : null;
      if (perch && !this.avoided(perch)) {
        this.state = 'wander';
        return this.moveToward(world, bot, perch, idle);
      }
    }

    // 4) Go for the nearest coin.
    const coin = this.nearestCoin(world, bot);
    if (coin) {
      this.state = 'coin';
      return this.moveToward(world, bot, coin, idle);
    }

    // 5) Wander.
    this.state = 'wander';
    if (!this.goal || distSq(bot.pos, this.goal) < 1) {
      const perch = PERCHES[Math.floor(world.rand() * PERCHES.length)];
      this.goal =
        perch && !this.avoided(perch) && world.rand() < PERCH_WANDER_CHANCE
          ? { ...perch }
          : randomFreePoint(0.6, world.rand, 2);
      this.path = [];
    }
    return this.goal ? this.moveToward(world, bot, this.goal, idle) : idle;
  }

  private reset(): void {
    this.path = [];
    this.goal = null;
    this.targetId = null;
  }

  /** Was this point marked unreachable recently? */
  private avoided(p: Vec2): boolean {
    return this.avoid.some((v) => (v.x - p.x) ** 2 + (v.z - p.z) ** 2 < 1.5 * 1.5);
  }

  /**
   * True while the bot makes progress (or isn't trying to move). Checked every STUCK_SECONDS:
   * less than STUCK_DIST moved while it has a goal = stuck.
   */
  private checkProgress(world: BotWorld, bot: SimPlayer): boolean {
    const now = world.time;
    if (now - this.progressAt < STUCK_SECONDS) return true;
    const moved = Math.hypot(bot.pos.x - this.progressPos.x, bot.pos.z - this.progressPos.z);
    this.progressAt = now;
    this.progressPos = { x: bot.pos.x, z: bot.pos.z };
    return moved >= STUCK_DIST || this.goal === null || this.state === 'attack';
  }

  private pickEnemy(world: BotWorld, bot: SimPlayer): SimPlayer | null {
    let best: SimPlayer | null = null;
    const sight = bot.gun && LONG_GUNS.has(bot.gun.id) && bot.slot === 'gun' ? SIGHT_RANGE_LONG : SIGHT_RANGE;
    let bestD = sight * sight;
    for (const p of world.players.values()) {
      if (p.id === bot.id || !p.alive || world.time < p.protectedUntil) continue;
      if (!world.canSee(bot.id, p.id)) continue;
      const d = distSq(bot.pos, p.pos);
      const revealed = world.time < p.revealUntil;
      if (p.crouching && !revealed && d > SIGHT_RANGE_CROUCHED * SIGHT_RANGE_CROUCHED) continue;
      // Height-aware: from a tower / roof you see (and are seen) over the props below.
      if (d < bestD && !blockedBetween(bot.pos, bot.mv.y + EYE_HEIGHT, p.pos, p.mv.y + CHEST_HEIGHT)) {
        bestD = d;
        best = p;
      }
    }
    if (best) return best;
    // Shot from beyond sight range (a sniper on a tower, a long street): turn on the attacker.
    const a = bot.lastAttackerId ? world.players.get(bot.lastAttackerId) : undefined;
    if (
      a &&
      a.alive &&
      world.time - bot.lastHitAt < RETALIATE_SECONDS &&
      world.canSee(bot.id, a.id) &&
      !blockedBetween(bot.pos, bot.mv.y + EYE_HEIGHT, a.pos, a.mv.y + CHEST_HEIGHT)
    ) {
      return a;
    }
    return null;
  }

  private nearestCoin(world: BotWorld, bot: SimPlayer): SimCoin | null {
    let best: SimCoin | null = null;
    let bestScore = COIN_RANGE * COIN_RANGE;
    for (const c of world.coins.values()) {
      // Gold is worth a small detour.
      const score = distSq(bot.pos, c) / (c.gold ? 2 : 1);
      if (score < bestScore && !this.avoided(c)) {
        bestScore = score;
        best = c;
      }
    }
    return best;
  }

  private nearestItem(
    world: BotWorld,
    bot: SimPlayer,
    filter: (it: SimItem) => boolean,
    range: number,
  ): SimItem | null {
    let best: SimItem | null = null;
    let bestD = range * range;
    for (const it of world.items.values()) {
      if (!it.active || !filter(it)) continue;
      const d = distSq(bot.pos, it);
      if (d < bestD && !this.avoided(it)) {
        bestD = d;
        best = it;
      }
    }
    return best;
  }

  /** Follows an A* path toward `dest` (re-planned periodically or when the goal moves). */
  private moveToward(
    world: BotWorld,
    bot: SimPlayer,
    dest: Vec2,
    base: InputMessage,
    aim?: number,
  ): InputMessage {
    const now = world.time * 1000;
    const goalMoved = !this.goal || distSq(this.goal, dest) > 2.25;
    if (goalMoved || now >= this.repathAt || this.path.length === 0) {
      if (walkableLine(bot.pos, dest)) {
        this.goal = { x: dest.x, z: dest.z };
        this.path = [{ x: dest.x, z: dest.z }];
        this.repathAt = now + REPATH_MS;
      } else if (pathBudget > 0) {
        pathBudget -= 1;
        this.goal = { x: dest.x, z: dest.z };
        const found = findPath(bot.pos, dest, 12_000);
        if (!found) {
          // Unreachable (or too far to plan this tick): avoid it for a while, pick something else.
          this.avoid.push({ x: dest.x, z: dest.z, until: world.time + AVOID_SECONDS });
          this.goal = null;
          this.path = [];
          return base;
        }
        this.path = found;
        this.repathAt = now + REPATH_MS + world.rand() * 300;
      }
      // else: budget exhausted this tick — keep following the old path, retry next tick.
    }
    let wp = this.path[0];
    while (wp && distSq(wp, bot.pos) < 0.16) {
      this.path.shift();
      wp = this.path[0];
    }
    const target = wp ?? dest;
    const dx = target.x - bot.pos.x;
    const dz = target.z - bot.pos.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) return { ...base, aim: aim ?? base.aim };
    return { ...base, moveX: dx / len, moveZ: dz / len, aim: aim ?? Math.atan2(dz, dx) };
  }
}

function nearestPerch(p: Vec2): Vec2 | null {
  let best: Vec2 | null = null;
  let bestD = Infinity;
  for (const q of PERCHES) {
    const d = distSq(p, q);
    if (d < bestD) {
      bestD = d;
      best = q;
    }
  }
  return best;
}

/** How many bots a room should have for a given number of humans. */
export function desiredBotCount(humans: number): number {
  if (humans <= 0) return 0;
  return Math.max(0, BOT_FILL_TARGET - humans);
}

/** Picks a bot name not currently in use. */
/** Character models (index into the client's sorted list) used for police bots. */
const COP_MODELS = [4, 0, 1]; // SWAT (own helmet), business, casual
/** Share of bots that spawn as police. */
export const COP_BOT_SHARE = 0.4;

/**
 * A police bot's look: the SWAT model, or an officer in a navy uniform with a peaked cap.
 * Packed like player looks (shared look.ts).
 */
export function copLook(rand: () => number): { skin: number; accent: number; paint: number; gear: number } {
  const skin = COP_MODELS[Math.floor(rand() * COP_MODELS.length)] ?? 4;
  const navy = OUTFIT_COLORS.indexOf(0x1f2f5c) + 1;
  const black = OUTFIT_COLORS.indexOf(0x1b1c20) + 1;
  const tone = 1 + Math.floor(rand() * SKIN_TONES.length);
  const police = HELMETS.indexOf('police') + 2;
  return skin === 4
    ? { skin, accent: 7, paint: packPaint({ tone, hair: 0, top: 0, bottom: 0 }), gear: 0 }
    : { skin, accent: 7, paint: packPaint({ tone, hair: 0, top: navy, bottom: black }), gear: police };
}

export function pickBotName(taken: Set<string>, rand: () => number, cop = false): string {
  if (cop) {
    const free = BOT_NAMES.filter((n) => !taken.has(`${BOT_NAME_PREFIX}Officer ${n}`));
    const base = free[Math.floor(rand() * free.length)] ?? `${Math.floor(rand() * 100)}`;
    return `${BOT_NAME_PREFIX}Officer ${base}`;
  }
  const free = BOT_NAMES.filter((n) => !taken.has(`${BOT_NAME_PREFIX}${n}`));
  const base = free[Math.floor(rand() * free.length)] ?? `Bot${Math.floor(rand() * 1000)}`;
  return `${BOT_NAME_PREFIX}${base}`;
}
