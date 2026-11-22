import {
  KILL_BONUS,
  MAX_HP,
  RESPAWN_DELAY,
  SPAWN_PROTECTION,
  TICK_DT,
  WEAPONS,
  type WeaponId,
} from '@street-arena/shared';
import { describe, expect, it } from 'vitest';
import { World } from '../sim/World.js';
import type { SimPlayer } from '../sim/types.js';
import {
  applyDamage,
  falloffMultiplier,
  pelletAngles,
  positionAt,
  recordHistory,
  startReload,
  tryAttack,
  updateReload,
} from './combat.js';
import { applyKnockback } from './movement.js';
import { freshWeapon } from './pickups.js';

/** World with players placed on the open street lane (z = 0 is clear from x = -31 to 31). */
function arena(): { w: World; a: SimPlayer; b: SimPlayer } {
  const w = new World({ rand: () => 0.5 });
  const a = w.addPlayer({ id: 'a', accountId: null, name: 'Attacker', isBot: false });
  const b = w.addPlayer({ id: 'b', accountId: null, name: 'Target', isBot: false });
  a.pos = { x: -12, z: 0 };
  a.aim = 0; // facing +X
  b.pos = { x: -11, z: 0 };
  a.protectedUntil = 0;
  b.protectedUntil = 0;
  w.time = 10;
  return { w, a, b };
}

function arm(p: SimPlayer, id: WeaponId): void {
  p.weapon = freshWeapon(id);
}

describe('armor / damage', () => {
  it('armor absorbs 60% of damage until depleted', () => {
    const { a } = arena();
    a.armor = 50;
    const r = applyDamage(a, 20);
    expect(r.absorbed).toBeCloseTo(12);
    expect(a.armor).toBeCloseTo(38);
    expect(a.hp).toBeCloseTo(92); // 20 - 12 absorbed
  });
  it('partially depleted armor absorbs only what is left', () => {
    const { a } = arena();
    a.armor = 5;
    applyDamage(a, 20);
    expect(a.armor).toBe(0);
    expect(a.hp).toBeCloseTo(85);
  });
  it('no armor: full damage to HP, never below 0', () => {
    const { a } = arena();
    applyDamage(a, 250);
    expect(a.hp).toBe(0);
  });
});

describe('melee', () => {
  it('fists hit in range and respect the cooldown', () => {
    const { w, a, b } = arena();
    expect(tryAttack(w, a, w.time)).toBe(true);
    expect(b.hp).toBe(MAX_HP - 10);
    expect(tryAttack(w, a, w.time + 0.1)).toBe(false); // cooldown 0.4 s
    expect(b.hp).toBe(MAX_HP - 10);
    expect(tryAttack(w, a, w.time + 0.41)).toBe(true);
    expect(b.hp).toBe(MAX_HP - 20);
  });

  it('out of range or outside the arc does not hit', () => {
    const { w, a, b } = arena();
    b.pos = { x: -12 + 1.4 + 0.45 + 0.05, z: 0 };
    tryAttack(w, a, w.time);
    expect(b.hp).toBe(MAX_HP);
    b.pos = { x: -13, z: 0 }; // behind
    tryAttack(w, a, w.time + 1);
    expect(b.hp).toBe(MAX_HP);
  });

  it('fists 3-hit combo: third hit deals 18 and knocks back 1.5 m', () => {
    const { w, a, b } = arena();
    tryAttack(w, a, 10);
    tryAttack(w, a, 10.45);
    expect(b.hp).toBe(80);
    const x0 = b.pos.x;
    tryAttack(w, a, 10.9);
    expect(b.hp).toBe(62);
    for (let i = 0; i < 40; i += 1) applyKnockback(b);
    expect(b.pos.x - x0).toBeCloseTo(1.5, 1);
  });

  it('combo resets after a pause', () => {
    const { w, a, b } = arena();
    tryAttack(w, a, 10);
    tryAttack(w, a, 10.45);
    tryAttack(w, a, 12); // > 1 s later → combo restarts at hit 1
    expect(b.hp).toBe(70);
  });

  it('melee is blocked by cover (line of sight)', () => {
    const { w, a, b } = arena();
    arm(a, 'bat');
    // Crate at (2, -12), 1.2 m wide: attacker north of it, target south, 2.12 m apart (< bat reach).
    a.pos = { x: 2, z: -13.06 };
    a.aim = Math.PI / 2;
    b.pos = { x: 2, z: -10.94 };
    tryAttack(w, a, w.time);
    expect(b.hp).toBe(MAX_HP);
  });

  it('bat hits up to 3 targets in its 90° arc and breaks after 12 swings', () => {
    const { w, a, b } = arena();
    arm(a, 'bat');
    const c = w.addPlayer({ id: 'c', accountId: null, name: 'C', isBot: false });
    c.protectedUntil = 0;
    c.pos = { x: -10.8, z: 0.8 };
    tryAttack(w, a, 10);
    expect(b.hp).toBe(MAX_HP - 22);
    expect(c.hp).toBe(MAX_HP - 22);
    expect(a.weapon.durability).toBe(11);
    for (let i = 1; i < 12; i += 1) tryAttack(w, a, 10 + i * 0.71);
    expect(a.weapon.id).toBe('fists');
  });

  it('knife deals 16', () => {
    const { w, a, b } = arena();
    arm(a, 'knife');
    tryAttack(w, a, 10);
    expect(b.hp).toBe(MAX_HP - 16);
    expect(a.weapon.durability).toBe(19);
  });
});

describe('jump & roll in combat', () => {
  it('rolling players are invulnerable during the i-frames', () => {
    const { w, a, b } = arena();
    b.mv.rollT = 0.05;
    tryAttack(w, a, w.time);
    expect(b.hp).toBe(MAX_HP);
  });
  it('melee misses a player high in a jump', () => {
    const { w, a, b } = arena();
    b.mv.jumpT = 0.31; // apex
    tryAttack(w, a, w.time);
    expect(b.hp).toBe(MAX_HP);
  });
  it('cannot attack while rolling', () => {
    const { w, a } = arena();
    a.mv.rollT = 0.1;
    expect(tryAttack(w, a, w.time)).toBe(false);
  });
});

describe('spawn protection', () => {
  it('protected players cannot be damaged', () => {
    const { w, a, b } = arena();
    b.protectedUntil = w.time + SPAWN_PROTECTION;
    tryAttack(w, a, w.time);
    expect(b.hp).toBe(MAX_HP);
  });
  it('attacking ends your own protection early', () => {
    const { w, a } = arena();
    a.protectedUntil = w.time + SPAWN_PROTECTION;
    tryAttack(w, a, w.time);
    expect(a.protectedUntil).toBe(0);
  });
  it('new players join with spawn protection', () => {
    const w = new World();
    w.time = 5;
    const p = w.addPlayer({ id: 'n', accountId: null, name: 'N', isBot: false });
    expect(p.protectedUntil).toBeCloseTo(5 + SPAWN_PROTECTION);
  });
});

describe('death, drops and respawn', () => {
  it('killing drops 50% of points as coins + the weapon, gives the killer +10, respawns after 3 s', () => {
    const { w, a, b } = arena();
    b.points = 23;
    b.hp = 5;
    arm(b, 'shotgun');
    tryAttack(w, a, w.time);
    expect(b.alive).toBe(false);
    expect(b.points).toBe(12); // lost floor(23 / 2) = 11
    expect([...w.coins.values()].filter((c) => c.gold)).toHaveLength(2);
    expect([...w.coins.values()].filter((c) => !c.gold)).toHaveLength(1);
    expect([...w.items.values()].some((i) => i.kind === 'shotgun' && i.padId === null)).toBe(true);
    expect(b.weapon.id).toBe('fists');
    expect(a.kills).toBe(1);
    expect(a.points).toBe(KILL_BONUS);
    expect(b.deaths).toBe(1);
    const kill = w.events.find((e) => e.type === 'kill');
    expect(kill?.data).toMatchObject({ killerId: 'a', victimId: 'b', weapon: 'fists', pointsLost: 11 });

    // dead players can't act
    expect(tryAttack(w, b, w.time + 1)).toBe(false);

    // respawn after RESPAWN_DELAY with fresh state + protection
    const steps = Math.ceil(RESPAWN_DELAY / TICK_DT) + 1;
    for (let i = 0; i < steps; i += 1) w.step();
    expect(b.alive).toBe(true);
    expect(b.hp).toBe(MAX_HP);
    expect(b.protectedUntil).toBeGreaterThan(w.time);
  });
});

describe('hitscan guns', () => {
  it('pistol hits at range with line of sight and uses ammo', () => {
    const { w, a, b } = arena();
    arm(a, 'pistol');
    b.pos = { x: 8, z: 0 }; // 20 m down the open lane
    tryAttack(w, a, 10);
    expect(b.hp).toBe(MAX_HP - 18);
    expect(a.weapon.mag).toBe(11);
    const shot = w.events.find((e) => e.type === 'shot');
    expect(shot).toBeDefined();
  });

  it('cars block bullets', () => {
    const { w, a, b } = arena();
    arm(a, 'pistol');
    a.pos = { x: -15, z: -5.2 };
    a.aim = Math.PI / 2; // facing +Z, through the car parked at (-15, -2.6)
    b.pos = { x: -15, z: 0.5 };
    tryAttack(w, a, 10);
    expect(b.hp).toBe(MAX_HP);
  });

  it('fire rate is limited and an empty magazine reloads (1.2 s) instead of firing', () => {
    const { w, a, b } = arena();
    arm(a, 'pistol');
    b.pos = { x: 8, z: 0 };
    b.hp = 10_000; // keep the target alive
    let t = 10;
    let shots = 0;
    for (let i = 0; i < 200; i += 1, t += 0.05) {
      updateReload(a, t);
      if (tryAttack(w, a, t)) shots += 1;
    }
    // 10 s of holding the trigger: cooldown 0.3 s + reloads of 1.2 s per 12 rounds, 48 rounds total.
    expect(shots).toBeLessThanOrEqual(48);
    expect(shots).toBeGreaterThan(12);
    expect(a.weapon.mag + a.weapon.reserve).toBe(48 - shots);
  });

  it('cannot shoot while reloading; reload moves reserve into the magazine', () => {
    const { w, a } = arena();
    arm(a, 'pistol');
    a.weapon.mag = 2;
    expect(startReload(w, a, 10)).toBe(true);
    expect(tryAttack(w, a, 10.5)).toBe(false);
    updateReload(a, 11.21);
    expect(a.weapon.mag).toBe(12);
    expect(a.weapon.reserve).toBe(26);
  });

  it('shotgun: 6 pellets × 9 point-blank, falloff after 6 m', () => {
    const { w, a, b } = arena();
    arm(a, 'shotgun');
    b.pos = { x: -10.5, z: 0 };
    tryAttack(w, a, 10);
    expect(b.hp).toBeCloseTo(MAX_HP - 54);
    const def = WEAPONS.shotgun;
    if (def.kind !== 'hitscan') throw new Error('shotgun must be hitscan');
    expect(falloffMultiplier(def, 6)).toBe(1);
    expect(falloffMultiplier(def, 12)).toBeCloseTo(0.4);
    expect(falloffMultiplier(def, 9)).toBeCloseTo(0.7);
    const angles = pelletAngles(0, def);
    expect(angles).toHaveLength(6);
    expect((angles[5] ?? 0) - (angles[0] ?? 0)).toBeCloseTo((12 * Math.PI) / 180);
  });

  it('weapons with no ammo left turn back into fists', () => {
    const { w, a } = arena();
    arm(a, 'pistol');
    a.weapon.mag = 1;
    a.weapon.reserve = 0;
    tryAttack(w, a, 10);
    expect(a.weapon.id).toBe('fists');
  });
});

describe('lag compensation', () => {
  it('interpolates positions from history and caps the rewind at 150 ms', () => {
    const { b } = arena();
    for (let i = 0; i <= 20; i += 1) {
      b.pos = { x: i, z: 0 };
      recordHistory(b, i * 0.05);
    }
    expect(positionAt(b, 0.525).x).toBeCloseTo(10.5);
    expect(positionAt(b, 99).x).toBe(20); // outside history → current
  });
});
