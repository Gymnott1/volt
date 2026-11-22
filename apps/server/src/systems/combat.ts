/**
 * Combat (spec §2.1, §2.3, §6): cooldowns, range, arc, line of sight, ammo, reloads, armor,
 * deaths, drops and respawns — all decided here, never by the client.
 */
import {
  ARMOR_ABSORB,
  JUMP_MELEE_IMMUNE_HEIGHT,
  KILL_BONUS,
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
  hasLineOfSight,
  isInvulnerable,
  jumpHeight,
  isInArc,
  raycastWorld,
  segmentCircle,
  type HitEvent,
  type HitscanWeapon,
  type MeleeWeapon,
  type Vec2,
  type WeaponId,
} from '@street-arena/shared';
import type { GameEvent } from '../sim/events.js';
import type { SimPlayer } from '../sim/types.js';
import { addPoints, computeDeathDrop, type CoinDrop } from './coins.js';
import { freshMoverFields, moverOf, startKnockback } from './movement.js';
import { FISTS, dropWeapon, type ItemWorld } from './pickups.js';

export interface CombatWorld extends ItemWorld {
  players: Map<string, SimPlayer>;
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

function canBeHit(p: SimPlayer, now: number): boolean {
  return p.alive && !isProtected(p, now);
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
): void {
  if (isInvulnerable(moverOf(target))) return; // dodge-roll i-frames
  const res = applyDamage(target, raw);
  const evt: HitEvent = {
    targetId: target.id,
    attackerId: attacker.id,
    damage: Math.round(raw * 10) / 10,
    absorbed: Math.round(res.absorbed * 10) / 10,
    x: target.pos.x,
    z: target.pos.z,
    weapon,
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
  victim.hp = 0;
  victim.deaths += 1;
  victim.respawnAt = now + RESPAWN_DELAY;
  victim.reloadEndsAt = 0;
  victim.knockback = { x: 0, z: 0 };

  const drop = computeDeathDrop(victim.points);
  victim.points -= drop.lost;
  world.dropCoins(victim.pos, drop);
  dropWeapon(world, victim.weapon, victim.pos.x, victim.pos.z);
  victim.weapon = { ...FISTS };

  if (killer.id !== victim.id) {
    killer.kills += 1;
    addPoints(killer, KILL_BONUS);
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
  p.protectedUntil = now + SPAWN_PROTECTION;
  p.weapon = { ...FISTS };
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
  if (!p.alive || now < p.nextAttackAt || p.reloadEndsAt > 0 || p.mv.rollT >= 0) return false;
  const def = WEAPONS[p.weapon.id];
  if (def.kind === 'hitscan' && p.weapon.mag <= 0) {
    if (!startReload(world, p, now) && p.weapon.reserve <= 0) p.weapon = { ...FISTS };
    return false;
  }
  p.protectedUntil = 0; // attacking ends spawn protection early
  p.nextAttackAt = now + def.cooldown;
  p.slowUntil = now + def.cooldown;
  if (def.kind === 'melee') meleeAttack(world, p, def, now);
  else hitscanAttack(world, p, def, now);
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
    .filter((t) => t.id !== p.id && canBeHit(t, now) && jumpHeight(t.mv.jumpT) < JUMP_MELEE_IMMUNE_HEIGHT)
    .map((t) => ({ t, d: dist(p.pos, t.pos) }))
    .filter(({ t, d }) => d <= reach && isInArc(p.pos, p.aim, arc, t.pos) && hasLineOfSight(p.pos, t.pos))
    .sort((a, b) => a.d - b.d)
    .slice(0, def.maxTargets);

  for (const { t } of targets) {
    if (knockback > 0) startKnockback(t, p.pos.x, p.pos.z, knockback);
    hit(world, p, t, damage, def.id, now);
  }

  if (p.weapon.durability > 0) {
    p.weapon.durability -= 1;
    if (p.weapon.durability === 0) p.weapon = { ...FISTS };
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
  const ends: number[] = [];
  for (const angle of pelletAngles(p.aim, def)) {
    const dir = dirFromAngle(angle);
    const to = { x: p.pos.x + dir.x * def.range, z: p.pos.z + dir.z * def.range };
    const wallT = raycastWorld(p.pos, to) ?? 1;
    let best: { id: string; t: number } | null = null;
    for (const { t, at } of targets) {
      const ht = segmentCircle(p.pos, to, { x: at.x, z: at.z, r: PLAYER_RADIUS });
      if (ht !== null && ht < wallT && (!best || ht < best.t)) best = { id: t.id, t: ht };
    }
    const endT = best ? best.t : wallT;
    ends.push(
      Math.round((p.pos.x + dir.x * def.range * endT) * 100) / 100,
      Math.round((p.pos.z + dir.z * def.range * endT) * 100) / 100,
    );
    if (best) {
      const d = def.range * best.t;
      damageBy.set(best.id, (damageBy.get(best.id) ?? 0) + def.damage * falloffMultiplier(def, d));
    }
  }

  world.emit({
    type: 'shot',
    data: { shooterId: p.id, weapon: def.id, fromX: p.pos.x, fromZ: p.pos.z, ends },
  });
  for (const [id, dmg] of damageBy) {
    const t = world.players.get(id);
    if (t && t.alive) hit(world, p, t, dmg, def.id, now);
  }

  if (p.weapon.mag <= 0) {
    if (!startReload(world, p, now) && p.weapon.reserve <= 0) p.weapon = { ...FISTS };
  }
}
