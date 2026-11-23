/**
 * Combat (spec §2.1, §2.3, §6): cooldowns, range, arc, line of sight, ammo, reloads, armor,
 * deaths, drops and respawns — all decided here, never by the client.
 */
import {
  ARMOR_ABSORB,
  CHEST_HEIGHT,
  EYE_HEIGHT,
  JUMP_MELEE_IMMUNE_HEIGHT,
  MELEE_REACH_DOWN,
  blockedBetween,
  floorAt,
  raycastAbove,
  KILL_BONUS,
  RECOIL_PATTERN,
  LAG_COMP_HISTORY_MS,
  LAG_COMP_MAX_REWIND_MS,
  MAX_HP,
  PLAYER_RADIUS,
  RESPAWN_DELAY,
  SPAWN_PROTECTION,
  WEAPONS,
  degToRad,
  dirFromAngle,
  dist,
  isInvulnerable,
  isInArc,
  segmentCircle,
  HEADSHOT_RADIUS,
  type HitEvent,
  type HitscanWeapon,
  type MeleeWeapon,
  type Vec2,
  type WeaponId,
} from '@street-arena/shared';
import type { GameEvent } from '../sim/events.js';
import type { SimBarrier, SimGrenade, SimPlayer } from '../sim/types.js';
import { barrierHit, damageBarrier, distToShield } from './barriers.js';
import { addPoints, computeDeathDrop, type CoinDrop } from './coins.js';
import { exitDumpster, reveal } from './hiding.js';
import { onHuntKill } from './hunting.js';
import { freshMoverFields, moverOf, startKnockback } from './movement.js';
import { FISTS, dropInventory, loseActiveWeapon, type ItemWorld } from './pickups.js';

export interface CombatWorld extends ItemWorld {
  players: Map<string, SimPlayer>;
  /** Shield walls: stop bullets and blasts. */
  barriers: Map<string, SimBarrier>;
  emit(e: GameEvent): void;
  dropCoins(at: Vec2, drop: CoinDrop): void;
  pickSpawn(excludeId?: string): Vec2;
}

export interface DamageResult {
  hpDamage: number;
  absorbed: number;
}

/** Armor absorbs 60% of incoming damage until depleted; the rest hits HP. */
export function applyDamage(target: SimPlayer, raw: number): DamageResult {
  const dmg = Math.max(0, raw);
  const absorbed = Math.min(target.armor, dmg * ARMOR_ABSORB);
  target.armor -= absorbed;
  const hpDamage = dmg - absorbed;
  target.hp = Math.max(0, target.hp - hpDamage);
  return { hpDamage, absorbed };
}

export function isProtected(p: SimPlayer, now: number): boolean {
  return now < p.protectedUntil;
}

/** Players hiding in a dumpster can't be shot or hit — only a grenade blast reaches them. */
function canBeHit(p: SimPlayer, now: number, blast = false): boolean {
  return p.alive && !isProtected(p, now) && (blast || p.dumpsterId === null);
}

// --- Lag compensation (hitscan only) ------------------------------------------------

/** Records the current position for lag-compensated hit checks (1 s of history). */
export function recordHistory(p: SimPlayer, now: number): void {
  p.history.push({ t: now, x: p.pos.x, z: p.pos.z });
  const cutoff = now - LAG_COMP_HISTORY_MS / 1000;
  while (p.history.length > 0 && (p.history[0]?.t ?? 0) < cutoff) p.history.shift();
}

/** Position of `p` at sim time `t`, interpolated from history (falls back to the current position). */
export function positionAt(p: SimPlayer, t: number): Vec2 {
  const h = p.history;
  for (let i = h.length - 1; i > 0; i -= 1) {
    const b = h[i];
    const a = h[i - 1];
    if (!a || !b) continue;
    if (t >= a.t && t <= b.t) {
      const k = b.t > a.t ? (t - a.t) / (b.t - a.t) : 1;
      return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k };
    }
  }
  return { x: p.pos.x, z: p.pos.z };
}

/** How far back to rewind targets for a shooter: their RTT, capped at 150 ms. */
export function rewindSeconds(shooter: SimPlayer): number {
  return Math.min(Math.max(0, shooter.rttMs), LAG_COMP_MAX_REWIND_MS) / 1000;
}

// --- Damage / death ---------------------------------------------------------------

function hit(
  world: CombatWorld,
  attacker: SimPlayer,
  target: SimPlayer,
  raw: number,
  weapon: WeaponId,
  now: number,
  headshot = false,
): void {
  if (isInvulnerable(moverOf(target))) return; // dodge-roll i-frames
  // Getting hit gives you away (and blasts you out of a dumpster).
  exitDumpster(target, now, true);
  reveal(target, now);
  target.lastAttackerId = attacker.id;
  target.lastHitAt = now;
  const res = applyDamage(target, raw);
  const evt: HitEvent = {
    targetId: target.id,
    attackerId: attacker.id,
    damage: Math.round(raw * 10) / 10,
    absorbed: Math.round(res.absorbed * 10) / 10,
    x: target.pos.x,
    z: target.pos.z,
    weapon,
    ...(headshot ? { headshot: true } : {}),
  };
  world.emit({ type: 'hit', data: evt });
  if (target.hp <= 0) killPlayer(world, target, attacker, weapon, now);
}

export function killPlayer(
  world: CombatWorld,
  victim: SimPlayer,
  killer: SimPlayer,
  weapon: WeaponId,
  now: number,
): void {
  if (!victim.alive) return;
  victim.alive = false;
  victim.dumpsterId = null;
  victim.hedgeId = null;
  victim.hp = 0;
  victim.deaths += 1;
  victim.respawnAt = now + RESPAWN_DELAY;
  victim.reloadEndsAt = 0;
  victim.knockback = { x: 0, z: 0 };

  const drop = computeDeathDrop(victim.points);
  victim.points -= drop.lost;
  world.dropCoins(victim.pos, drop);
  dropInventory(world, victim);

  if (killer.id !== victim.id) {
    killer.kills += 1;
    addPoints(killer, KILL_BONUS);
    onHuntKill(world, killer, victim);
  }
  world.emit({
    type: 'kill',
    data: {
      killerId: killer.id,
      killerName: killer.name,
      victimId: victim.id,
      victimName: victim.name,
      weapon,
      pointsLost: drop.lost,
    },
  });
}

export function respawnIfReady(world: CombatWorld, p: SimPlayer, now: number): boolean {
  if (p.alive || now < p.respawnAt) return false;
  p.pos = world.pickSpawn(p.id);
  p.hp = MAX_HP;
  p.armor = 0;
  p.alive = true;
  p.dumpsterId = null;
  p.revealUntil = 0;
  p.crouching = false;
  p.protectedUntil = now + SPAWN_PROTECTION;
  p.weapon = { ...FISTS };
  p.melee = null;
  p.gun = null;
  p.slot = 'fists';
  p.shots = 0;
  p.switchUntil = 0;
  p.nextAttackAt = now;
  p.slowUntil = 0;
  p.reloadEndsAt = 0;
  p.comboCount = 0;
  p.knockback = { x: 0, z: 0 };
  p.history = [];
  p.mv = freshMoverFields();
  return true;
}

// --- Reload -------------------------------------------------------------------------

export function startReload(world: CombatWorld, p: SimPlayer, now: number): boolean {
  const def = WEAPONS[p.weapon.id];
  if (def.kind !== 'hitscan' || !p.alive || p.reloadEndsAt > 0) return false;
  if (p.weapon.mag >= def.magazine || p.weapon.reserve <= 0) return false;
  p.reloadEndsAt = now + def.reloadTime;
  world.emit({ type: 'reload', data: { playerId: p.id } });
  return true;
}

export function updateReload(p: SimPlayer, now: number): void {
  if (p.reloadEndsAt <= 0 || now < p.reloadEndsAt) return;
  const def = WEAPONS[p.weapon.id];
  p.reloadEndsAt = 0;
  if (def.kind !== 'hitscan') return;
  const moved = Math.min(def.magazine - p.weapon.mag, p.weapon.reserve);
  p.weapon.mag += moved;
  p.weapon.reserve -= moved;
}

// --- Attacks ------------------------------------------------------------------------

/** Attempts an attack with the held weapon. Returns true if an attack happened. */
export function tryAttack(world: CombatWorld, p: SimPlayer, now: number): boolean {
  if (!p.alive || now < p.nextAttackAt || now < p.switchUntil || p.reloadEndsAt > 0 || p.mv.rollT >= 0) {
    return false;
  }
  const def = WEAPONS[p.weapon.id];
  if (def.kind === 'hitscan' && p.weapon.mag <= 0) {
    if (!startReload(world, p, now) && p.weapon.reserve <= 0) loseActiveWeapon(p, now);
    return false;
  }
  p.protectedUntil = 0; // attacking ends spawn protection early
  reveal(p, now);
  p.nextAttackAt = now + def.cooldown;
  p.slowUntil = now + def.cooldown;
  if (def.kind === 'melee') meleeAttack(world, p, def, now);
  else if (def.kind === 'hitscan') hitscanAttack(world, p, def, now);
  return true;
}

function meleeAttack(world: CombatWorld, p: SimPlayer, def: MeleeWeapon, now: number): void {
  let damage = def.damage;
  let knockback = 0;
  let comboIndex = 1;
  if (def.combo) {
    if (now - p.lastMeleeAt > def.combo.resetAfter) p.comboCount = 0;
    p.comboCount += 1;
    comboIndex = p.comboCount;
    if (p.comboCount >= def.combo.hits) {
      damage = def.combo.finisherDamage;
      knockback = def.combo.knockback;
      p.comboCount = 0;
    }
  }
  p.lastMeleeAt = now;
  world.emit({ type: 'swing', data: { attackerId: p.id, weapon: def.id, combo: comboIndex } });

  const arc = degToRad(def.arcDeg);
  const reach = def.range + PLAYER_RADIUS;
  const targets = [...world.players.values()]
    .filter((t) => {
      if (t.id === p.id || !canBeHit(t, now)) return false;
      const dy = t.mv.y - p.mv.y; // same level only (jumping still dodges)
      return dy < JUMP_MELEE_IMMUNE_HEIGHT && dy > -MELEE_REACH_DOWN;
    })
    .map((t) => ({ t, d: dist(p.pos, t.pos) }))
    .filter(
      ({ t, d }) =>
        d <= reach &&
        isInArc(p.pos, p.aim, arc, t.pos) &&
        !blockedBetween(p.pos, p.mv.y + CHEST_HEIGHT, t.pos, t.mv.y + CHEST_HEIGHT),
    )
    .sort((a, b) => a.d - b.d)
    .slice(0, def.maxTargets);

  for (const { t } of targets) {
    if (knockback > 0) startKnockback(t, p.pos.x, p.pos.z, knockback);
    hit(world, p, t, damage, def.id, now);
  }

  if (p.weapon.durability > 0) {
    p.weapon.durability -= 1;
    if (p.weapon.durability === 0) loseActiveWeapon(p, now);
  }
}

/** Damage multiplier for distance (shotgun falloff after `falloffStart`). */
export function falloffMultiplier(def: HitscanWeapon, distance: number): number {
  if (def.falloffStart === null || distance <= def.falloffStart) return 1;
  const k = Math.min(1, (distance - def.falloffStart) / Math.max(1e-6, def.range - def.falloffStart));
  return 1 - k * (1 - def.minFalloffMultiplier);
}

/** Evenly spread pellet angles across the spread cone (deterministic → fair and testable). */
export function pelletAngles(aim: number, def: HitscanWeapon): number[] {
  if (def.pellets <= 1) return [aim];
  const spread = degToRad(def.spreadDeg);
  return Array.from({ length: def.pellets }, (_, i) => aim - spread / 2 + (spread * i) / (def.pellets - 1));
}

function hitscanAttack(world: CombatWorld, p: SimPlayer, def: HitscanWeapon, now: number): void {
  p.weapon.mag -= 1;
  const rewindTo = now - rewindSeconds(p);
  const targets = [...world.players.values()]
    .filter((t) => t.id !== p.id && canBeHit(t, now))
    .map((t) => ({ t, at: positionAt(t, rewindTo) }));

  const damageBy = new Map<string, number>();
  const headshots = new Set<string>();
  const ends: number[] = [];
  // Deterministic recoil for automatic weapons (fixed pattern → fair and testable).
  const deviation = degToRad(def.inaccuracyDeg / 2) * (RECOIL_PATTERN[p.shots % RECOIL_PATTERN.length] ?? 0);
  p.shots += 1;
  for (const angle of pelletAngles(p.aim + deviation, def)) {
    const dir = dirFromAngle(angle);
    const to = { x: p.pos.x + dir.x * def.range, z: p.pos.z + dir.z * def.range };
    // Height-aware: from a car roof you shoot over cars; people on roofs can be hit.
    const eye = p.mv.y + EYE_HEIGHT;
    const staticT = raycastAbove(p.pos, to, eye) ?? 1;
    const shield = barrierHit(world.barriers, p.pos, to);
    const shieldT = shield ? shield.t : 1;
    const wallT = Math.min(staticT, shieldT);
    let best: { id: string; t: number; core: boolean } | null = null;
    for (const { t, at } of targets) {
      const ht = segmentCircle(p.pos, to, { x: at.x, z: at.z, r: PLAYER_RADIUS });
      if (ht === null || ht >= shieldT || (best && ht >= best.t)) continue;
      if (blockedBetween(p.pos, eye, at, t.mv.y + CHEST_HEIGHT)) continue;
      // How close the bullet's line passes to the target's centre (precision → headshot).
      const miss = Math.abs(dir.x * (at.z - p.pos.z) - dir.z * (at.x - p.pos.x));
      best = { id: t.id, t: ht, core: miss <= HEADSHOT_RADIUS };
    }
    const endT = best ? best.t : wallT;
    ends.push(
      Math.round((p.pos.x + dir.x * def.range * endT) * 100) / 100,
      Math.round((p.pos.z + dir.z * def.range * endT) * 100) / 100,
    );
    if (best) {
      const d = def.range * best.t;
      const mult = best.core ? def.headshot : 1;
      if (best.core) headshots.add(best.id);
      damageBy.set(best.id, (damageBy.get(best.id) ?? 0) + def.damage * falloffMultiplier(def, d) * mult);
    } else if (shield && shieldT < staticT) {
      // The shield wall takes the bullet.
      damageBarrier(world.barriers, shield.id, def.damage * falloffMultiplier(def, def.range * shield.t));
    }
  }

  world.emit({
    type: 'shot',
    data: { shooterId: p.id, weapon: def.id, fromX: p.pos.x, fromZ: p.pos.z, ends },
  });
  for (const [id, dmg] of damageBy) {
    const t = world.players.get(id);
    if (t && t.alive) hit(world, p, t, dmg, def.id, now, headshots.has(id));
  }

  if (p.weapon.mag <= 0) {
    if (!startReload(world, p, now) && p.weapon.reserve <= 0) loseActiveWeapon(p, now);
  }
}

// --- Grenades ----------------------------------------------------------------------

export interface GrenadeWorld extends CombatWorld {
  grenades: Map<string, SimGrenade>;
}

/**
 * F pressed: throw a grenade toward the cursor distance (clamped). The landing point is decided
 * here and stops short of walls / cars; it explodes `fuse` seconds after the throw.
 */
export function throwGrenade(world: GrenadeWorld, p: SimPlayer, aimDist: number, now: number): boolean {
  const def = WEAPONS.grenade;
  if (def.kind !== 'throwable') return false;
  if (!p.alive || p.grenades <= 0 || now < p.nextThrowAt || p.mv.rollT >= 0) return false;
  const dist = Math.min(def.range, Math.max(def.minRange, Number.isFinite(aimDist) ? aimDist : def.minRange));
  const dir = dirFromAngle(p.aim);
  const target = { x: p.pos.x + dir.x * dist, z: p.pos.z + dir.z * dist };
  const t = raycastAbove(p.pos, target, p.mv.y + EYE_HEIGHT);
  const travel = t === null ? dist : Math.max(0.6, dist * t - 0.45);
  p.grenades -= 1;
  p.nextThrowAt = now + def.cooldown;
  p.protectedUntil = 0;
  reveal(p, now);
  const id = world.nextId('g');
  world.grenades.set(id, {
    id,
    ownerId: p.id,
    x0: p.pos.x,
    z0: p.pos.z,
    x1: p.pos.x + dir.x * travel,
    z1: p.pos.z + dir.z * travel,
    y0: p.mv.y,
    // Lands on top of whatever it hits the ground on (a car roof, a crate…).
    y1: floorAt({ x: p.pos.x + dir.x * travel, z: p.pos.z + dir.z * travel }, 20),
    t0: now,
    flight: 0.3 + travel / 20,
    explodeAt: now + def.fuse,
  });
  world.emit({ type: 'throw', data: { playerId: p.id } });
  return true;
}

/** Explodes grenades whose fuse ran out: falloff damage, line of sight, knockback. */
export function updateGrenades(world: GrenadeWorld, now: number): void {
  const def = WEAPONS.grenade;
  if (def.kind !== 'throwable') return;
  for (const [id, g] of world.grenades) {
    if (now < g.explodeAt) continue;
    world.grenades.delete(id);
    const at = { x: g.x1, z: g.z1 };
    world.emit({ type: 'explosion', data: { ownerId: g.ownerId, x: at.x, z: at.z, radius: def.radius } });
    const owner = world.players.get(g.ownerId);
    // Walls in the blast take damage.
    for (const w of world.barriers.values()) {
      if (distToShield(w, at) <= def.radius) damageBarrier(world.barriers, w.id, def.damage);
    }
    for (const target of [...world.players.values()]) {
      if (!canBeHit(target, now, true)) continue;
      const d = dist(at, target.pos);
      if (d > def.radius + PLAYER_RADIUS || Math.abs(target.mv.y - g.y1) > 2.2) continue;
      if (blockedBetween(at, g.y1 + 0.4, target.pos, target.mv.y + CHEST_HEIGHT)) continue;
      if (barrierHit(world.barriers, at, target.pos)) continue; // a shield wall is in the way
      const k = Math.min(1, d / def.radius);
      let dmg = def.damage + (def.edgeDamage - def.damage) * k;
      if (target.id === g.ownerId) dmg *= def.selfDamage;
      if (dmg <= 0) continue;
      startKnockback(target, at.x, at.z, def.knockback * (1 - k));
      hit(world, owner ?? target, target, dmg, 'grenade', now);
    }
  }
}
