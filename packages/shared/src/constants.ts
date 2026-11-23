/** Single source of truth for simulation numbers (spec §2, §5.3, §6). */

// --- Simulation / networking -------------------------------------------------
export const TICK_RATE = 20;
export const TICK_DT = 1 / TICK_RATE;
export const TICK_MS = 1000 / TICK_RATE;
/** Client sends one input per server tick (well below the 30/s cap). */
export const INPUT_SEND_RATE = 20;
/** Max queued inputs per player; older ones are dropped (prevents speed-up via flooding). */
export const MAX_INPUT_QUEUE = 4;
export const MAX_PLAYERS_PER_ROOM = 24;
export const INTERPOLATION_DELAY_MS = 100;
export const RECONCILE_SNAP_DISTANCE = 0.5;

// --- Player -----------------------------------------------------------------
export const MAX_HP = 100;
export const MAX_ARMOR = 50;
/** Fraction of incoming damage absorbed by armor while armor > 0. */
export const ARMOR_ABSORB = 0.6;
export const MOVE_SPEED = 6.0;
export const MOVE_SPEED_ATTACKING = 4.5;
export const PLAYER_RADIUS = 0.45;
export const RESPAWN_DELAY = 3;

// --- Jump / sprint / roll (v1.1) ----------------------------------------------
export const SPRINT_SPEED = 8.2;
export const STAMINA_MAX = 100;
export const SPRINT_DRAIN = 28; // per second
export const STAMINA_REGEN = 22; // per second, after the delay below
export const STAMINA_REGEN_DELAY = 0.8;
export const JUMP_DURATION = 0.62;
export const JUMP_HEIGHT = 1.1;
export const JUMP_COOLDOWN = 0.15;
/** Gravity (m/s²) and take-off speed (m/s) giving the 1.1 m, 0.62 s jump above. */
export const GRAVITY = (2 * JUMP_HEIGHT) / (JUMP_DURATION / 2) ** 2;
export const JUMP_VELOCITY = (GRAVITY * JUMP_DURATION) / 2;
/** Height you walk up onto without jumping (kerbs, tops of things you stand next to). */
export const STEP_UP = 0.3;
/** Mid-jump you can climb onto anything whose top is within this of your feet (cars, dumpsters, crates). */
export const MANTLE_REACH = 0.75;
/** Melee only connects when the target's feet are less than this above yours (jumping dodges)… */
export const JUMP_MELEE_IMMUNE_HEIGHT = 0.55;
/** …and less than this below yours (you can't punch someone from a car roof). */
export const MELEE_REACH_DOWN = 0.7;
/** Shot heights above the feet: where guns fire from, and where they aim at. */
export const EYE_HEIGHT = 1.3;
export const CHEST_HEIGHT = 1.1;
export const ROLL_DURATION = 0.45;
export const ROLL_SPEED = 11;
export const ROLL_STAMINA = 30;
export const ROLL_COOLDOWN = 0.9;
/** Invulnerable for the first part of a roll. */
export const ROLL_IFRAMES = 0.32;
/** Momentum: how fast velocity changes toward the input (m/s²). */
export const MOVE_ACCEL = 48;
export const MOVE_DECEL = 36;
export const SPAWN_PROTECTION = 2;

// --- Stealth: crouch, hedges, dumpsters (v1.2) ---------------------------------
/** Crouch-walk speed (quiet; can't sprint while crouched). */
export const CROUCH_SPEED = 3.2;
/** In a hedge, crouched or standing still: only seen from this close. */
export const HEDGE_REVEAL_STILL = 2.2;
/** In a hedge, moving upright (the leaves rustle): seen from this close. */
export const HEDGE_REVEAL_MOVING = 5.5;
/** Crouched in the open: off the radar beyond this range or without line of sight. */
export const SNEAK_REVEAL_RANGE = 15;
/** Attacking, throwing or taking damage reveals you for this long (seconds). */
export const REVEAL_AFTER_ACTION = 1.5;
/** Extra range (m) before a visible player disappears again (stops edge flicker). */
export const VISIBILITY_HYSTERESIS = 1;
/** Max gap (m) between the player's edge and a dumpster to climb in or search it. */
export const DUMPSTER_RANGE = 1.0;
/** Longest stay in a dumpster before you're pushed out (seconds). */
export const DUMPSTER_MAX_TIME = 20;
/** Wait before you can climb into a dumpster again (seconds). */
export const DUMPSTER_COOLDOWN = 5;
/** Hedge height (m): a standing player's head shows above it, a crouched one doesn't. */
export const HEDGE_HEIGHT = 1.25;

// --- Shield wall (deployable barrier, v1.2) -----------------------------------
/** Long side of the wall (m). */
export const BARRIER_LENGTH = 2.6;
export const BARRIER_THICKNESS = 0.35;
/** Waist-high: crouch behind it; too high to jump over. */
export const BARRIER_HEIGHT = 1.25;
/** Damage it absorbs before breaking. */
export const BARRIER_HP = 160;
/** Seconds before it fades on its own. */
export const BARRIER_DURATION = 10;
/** Seconds between deployments (one wall at a time per player). */
export const BARRIER_COOLDOWN = 14;
/** Distance from the player's center to the wall's center (m). */
export const BARRIER_DISTANCE = 1.3;
/** 360° dome (hold the shield key): radius around you, strength, lifetime. Shares the cooldown. */
export const DOME_RADIUS = 1.9;
export const DOME_HP = 220;
export const DOME_DURATION = 7;
/** Holding the shield key this long (ms) deploys the dome instead of a wall. */
export const DOME_HOLD_MS = 350;

// --- Targets: hunt codes + golden tracker (v1.2) --------------------------------
/** Player codes: 5 characters, no look-alikes (0/O, 1/I). */
export const PLAYER_CODE_LENGTH = 5;
export const PLAYER_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/**
 * Your code is OFF until you open it (opt-in): you pick how long it stays open (minutes) and how
 * many players may hunt you through it at once. Closing it (or expiry) ends every hunt on you, and
 * each opening issues a new code, so old shared codes stop working.
 */
export const HUNT_CODE_MINUTES = [5, 15, 30, 60] as const;
export const HUNT_CODE_MAX_HUNTERS = [1, 3, 10] as const;
/** Seconds between map pings of your hunt target. */
export const HUNT_PING_INTERVAL = 3;
/** Extra points for taking out your hunt target. */
export const BOUNTY_BONUS = 15;
/** Golden tracker: live position + route to any player for this long (seconds). */
export const TRACKER_DURATION = 30;
export const TRACKER_RESPAWN = 60;
/** Golden trackers you can carry. */
export const TRACKER_MAX = 1;

// --- Precision hits (v1.7) ----------------------------------------------------------------
/** A bullet whose line passes this close (m) to the target's centre is a headshot. */
export const HEADSHOT_RADIUS = 0.13;

// --- Grab: take the weapon out of an enemy's hands (E, v1.6) --------------------------------
/** Reach (m) and half-angle of the cone in front of you (radians). */
export const GRAB_RANGE = 1.6;
export const GRAB_CONE = 0.9;
/** Seconds between grab attempts that succeed. */
export const GRAB_COOLDOWN = 5;
/** The disarmed player can't attack for this long (seconds). */
export const GRAB_STAGGER = 0.6;

// --- District themes (v1.5) --------------------------------------------------
/**
 * Every match is one themed district; the server picks it when the room is created (rotating),
 * so everyone in a match sees the same theme. The client turns the id into colours and art.
 */
export const MATCH_THEMES = ['gold', 'bitcoin', 'ethereum', 'tether', 'solana'] as const;
export type MatchTheme = (typeof MATCH_THEMES)[number];

// --- Points & coins ---------------------------------------------------------
export const SILVER_COIN_VALUE = 1;
export const GOLD_COIN_VALUE = 5;
export const KILL_BONUS = 10;
export const DEATH_DROP_FRACTION = 0.5;
export const COIN_TARGET = 110; // v1.5: 112 m district (was 60 for the 64 m block)
export const COIN_RESPAWN_INTERVAL = 2;
export const DROPPED_COIN_TTL = 30;
/** Fraction of map-spawned coins that are gold. */
export const GOLD_COIN_SPAWN_CHANCE = 0.1;
/** Player center → coin center distance for pickup. */
export const COIN_PICKUP_RADIUS = 0.9;
/** Max gold coin entities spawned by one death drop (bounds room state for huge scores). */
export const MAX_DROP_COINS = 150;
/** Radius over which dropped coins scatter around the death spot. */
export const DROP_SCATTER_RADIUS = 1.8;

// --- Pickups ----------------------------------------------------------------
export const ITEM_PICKUP_RADIUS = 1.3;
export const WEAPON_PAD_RESPAWN = 20;
export const ARMOR_VEST_AMOUNT = 25;
export const MEDKIT_AMOUNT = 40;
export const HEALTH_PICKUP_RESPAWN = 25;
/** Weapons dropped by dying / swapping players despawn after this many seconds. */
export const DROPPED_WEAPON_TTL = 30;

// --- Bots -------------------------------------------------------------------
export const BOT_FILL_TARGET = 6;
export const BOT_NAME_PREFIX = '[BOT] ';
export const BOT_FLEE_HP = 25;

// --- Anti-cheat -------------------------------------------------------------
export const INPUT_RATE_LIMIT = 30;
export const INPUT_RATE_BURST = 45;
export const RATE_VIOLATIONS_TO_KICK = 3;
export const RATE_VIOLATION_WINDOW_MS = 10_000;
export const INVALID_MESSAGES_TO_KICK = 5;
export const INVALID_MESSAGE_WINDOW_MS = 10_000;
export const MAX_CONNECTIONS_PER_IP = 3;
export const KILL_RATE_FLAG_COUNT = 10;
export const KILL_RATE_FLAG_WINDOW_MS = 30_000;
export const LAG_COMP_HISTORY_MS = 1000;
export const LAG_COMP_MAX_REWIND_MS = 150;

// --- Character customization (v1.2) ------------------------------------------
/** Character models a player can pick from (index into the client's model list). */
export const SKIN_COUNT = 16;
/** Accent colours (ground ring + name tag). */
export const ACCENT_COLORS: readonly number[] = [
  0x2fe4ff, 0xff3fd0, 0x7cff6b, 0xffc83d, 0xff6b4a, 0x9b7bff, 0xffffff, 0x3d8bff,
];

// --- Names ------------------------------------------------------------------
export const NAME_MIN = 3;
export const NAME_MAX = 16;
export const NAME_PATTERN = /^[A-Za-z0-9_ ]+$/;

// --- Camera (client) --------------------------------------------------------
export const CAMERA_PITCH_DEG = 55;
export const CAMERA_DISTANCE = 14;
