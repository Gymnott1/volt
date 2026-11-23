import {
  KILL_BONUS,
  MAX_HP,
  RESPAWN_DELAY,
  SPAWN_PROTECTION,
  TICK_DT,
  WEAPONS,
  slotOf,
  type HeldWeaponId,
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
  throwGrenade,
  tryAttack,
  updateGrenades,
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

/** Puts a weapon into its slot and makes it active (like picking it up). */
function arm(p: SimPlayer, id: HeldWeaponId): void {
  const w = freshWeapon(id);
  const slot = slotOf(id);
  if (slot === 'melee') p.melee = w;
  if (slot === 'gun') p.gun = w;
  p.slot = slot ?? 'fists';
  p.weapon = w;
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
    b.mv.jumpT = 0.31; // apex of a jump
    b.mv.y = 1.1;
    tryAttack(w, a, w.time);
    expect(b.hp).toBe(MAX_HP);
  });
  it('cannot attack while rolling', () => {
    const { w, a } = arena();
    a.mv.rollT = 0.1;
    expect(tryAttack(w, a, w.time)).toBe(false);
  });
});

describe('heights (standing on cars)', () => {
  // Parked car at x -17..-13, z -3.75..-1.45, 1.5 m tall.
  it('a player on a car roof can be shot from the street', () => {
    const { w, a, b } = arena();
    arm(a, 'pistol');
    a.pos = { x: -15, z: -6.5 };
    a.aim = Math.PI / 2;
    b.pos = { x: -15, z: -2.6 };
    b.mv.y = 1.5;
    tryAttack(w, a, w.time);
    expect(b.hp).toBeLessThan(MAX_HP);
  });
  it('the same car still covers someone behind it on the street', () => {
    const { w, a, b } = arena();
    arm(a, 'pistol');
    a.pos = { x: -15, z: -6.5 };
    a.aim = Math.PI / 2;
    b.pos = { x: -15, z: 0 };
    tryAttack(w, a, w.time);
    expect(b.hp).toBe(MAX_HP);
  });
  it("you can't punch down from a car roof", () => {
    const { w, a, b } = arena();
    a.pos = { x: -15, z: -1.7 };
    a.mv.y = 1.5;
    a.aim = Math.PI / 2;
    b.pos = { x: -15, z: -0.9 };
    tryAttack(w, a, w.time);
    expect(b.hp).toBe(MAX_HP);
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
    b.pos = { x: 8, z: 0.2 }; // 20 m down the open lane (off-centre: a body shot)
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

describe('v1.1 weapons', () => {
  it('automatic weapons follow a fixed recoil pattern and the axe hits hard', () => {
    const { w, a, b } = arena();
    arm(a, 'axe');
    tryAttack(w, a, 10);
    expect(b.hp).toBe(MAX_HP - 34);
    arm(a, 'smg');
    b.pos = { x: 0, z: 0 };
    b.hp = 1000;
    let t = 20;
    for (let i = 0; i < 10; i += 1, t += 0.1) tryAttack(w, a, t);
    expect(a.shots).toBe(10);
    expect(b.hp).toBeLessThan(1000);
  });

  it('weapon switching blocks attacks briefly', () => {
    const { w, a } = arena();
    arm(a, 'bat');
    a.switchUntil = w.time + 0.25;
    expect(tryAttack(w, a, w.time)).toBe(false);
    expect(tryAttack(w, a, w.time + 0.3)).toBe(true);
  });

  it('death drops both slots', () => {
    const { w, a, b } = arena();
    arm(b, 'axe');
    arm(b, 'rifle');
    b.hp = 1;
    tryAttack(w, a, w.time);
    expect(b.alive).toBe(false);
    expect(
      [...w.items.values()]
        .filter((i) => i.padId === null)
        .map((i) => i.kind)
        .sort(),
    ).toEqual(['axe', 'rifle']);
  });
});

describe('grenades', () => {
  function grenadeArena(): { w: World; a: SimPlayer; b: SimPlayer } {
    const r = arena();
    r.a.grenades = 2;
    return r;
  }

  it('throws toward the cursor, explodes after the fuse, damages with falloff', () => {
    const { w, a, b } = grenadeArena();
    b.pos = { x: -4, z: 0 }; // 8 m in front of A, open street
    expect(throwGrenade(w, a, 8, 10)).toBe(true);
    expect(a.grenades).toBe(1);
    const g = [...w.grenades.values()][0];
    expect(g?.x1).toBeCloseTo(-4);
    expect(throwGrenade(w, a, 8, 10.1)).toBe(false); // cooldown
    updateGrenades(w, 10.5);
    expect(b.hp).toBe(MAX_HP); // not yet
    updateGrenades(w, 11.7);
    expect(w.grenades.size).toBe(0);
    expect(b.hp).toBeLessThan(MAX_HP - 60); // near the center
    expect(w.events.some((e) => e.type === 'explosion')).toBe(true);
  });

  it('cover blocks the blast; the thrower takes half damage', () => {
    const { w, a, b } = grenadeArena();
    // Car at (-15, -2.6): grenade lands north of it, B hides south of it.
    a.pos = { x: -15, z: -7 };
    a.aim = Math.PI / 2;
    b.pos = { x: -15, z: 0.4 };
    throwGrenade(w, a, 2.5, 10);
    const g = [...w.grenades.values()][0];
    expect(g?.z1).toBeLessThan(-3.75); // stopped short of the car
    a.pos = { x: g?.x1 ?? 0, z: (g?.z1 ?? 0) - 1 };
    updateGrenades(w, 12);
    expect(b.hp).toBe(MAX_HP);
    expect(a.hp).toBeLessThan(MAX_HP);
    expect(a.hp).toBeGreaterThan(MAX_HP - 45);
  });

  it('no grenades, no throw', () => {
    const { w, a } = arena();
    expect(throwGrenade(w, a, 8, 10)).toBe(false);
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

describe('headshots (precision hits, v1.7)', () => {
  it('a bullet through the centre is a headshot with bonus damage; off-centre is a body shot', async () => {
    const { World } = await import('../sim/World.js');
    const { freshWeapon } = await import('./pickups.js');
    const { tryAttack } = await import('./combat.js');
    const { WEAPONS } = await import('@street-arena/shared');
    const mk = (offset: number): { hs: boolean | undefined; dmg: number } => {
      const w = new World({ rand: () => 0.5, clock: () => 240_000 });
      const a = w.addPlayer({ id: 'a', accountId: null, name: 'A', isBot: false });
      const b = w.addPlayer({ id: 'b', accountId: null, name: 'B', isBot: false });
      a.pos = { x: -20, z: 0 };
      b.pos = { x: -10, z: offset };
      a.aim = 0;
      a.protectedUntil = 0;
      b.protectedUntil = 0;
      w.time = 10;
      const gun = freshWeapon('pistol');
      a.gun = gun;
      a.slot = 'gun';
      a.weapon = gun;
      tryAttack(w, a, w.time);
      const hit = w.drainEvents().find((e) => e.type === 'hit');
      return hit && hit.type === 'hit'
        ? { hs: hit.data.headshot, dmg: hit.data.damage }
        : { hs: undefined, dmg: 0 };
    };
    const def = WEAPONS.pistol;
    if (def.kind !== 'hitscan') throw new Error('pistol');
    const centre = mk(0);
    expect(centre.hs).toBe(true);
    expect(centre.dmg).toBeCloseTo(def.damage * def.headshot, 1);
    const body = mk(0.3);
    expect(body.hs).toBeUndefined();
    expect(body.dmg).toBeCloseTo(def.damage, 1);
  });
});

describe('shooting up at a tower (v1.8)', () => {
  it('a player standing on a watchtower can be shot from the street — and can shoot back', async () => {
    const { World } = await import('../sim/World.js');
    const { freshWeapon } = await import('./pickups.js');
    const { tryAttack } = await import('./combat.js');
    const w = new World({ rand: () => 0.5, clock: () => 240_000 });
    const ground = w.addPlayer({ id: 'g', accountId: null, name: 'Ground', isBot: false });
    const top = w.addPlayer({ id: 't', accountId: null, name: 'Top', isBot: false });
    // NE tower deck: x 46..54, z -54..-46, 5 m. Top player in the middle, ground player 14 m away.
    top.pos = { x: 50, z: -50 };
    top.mv.y = 5;
    ground.pos = { x: 36, z: -50.2 };
    ground.aim = 0;
    top.aim = Math.PI;
    for (const p of [ground, top]) {
      p.protectedUntil = 0;
      const gun = freshWeapon('rifle');
      p.gun = gun;
      p.slot = 'gun';
      p.weapon = gun;
    }
    w.time = 10;
    tryAttack(w, ground, w.time);
    expect(top.hp).toBeLessThan(100);
    tryAttack(w, top, w.time);
    expect(ground.hp).toBeLessThan(100);
  });
});
