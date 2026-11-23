import {
  BARRIER_COOLDOWN,
  BARRIER_DURATION,
  BARRIER_HP,
  DOME_HP,
  WEAPONS,
  slotOf,
} from '@street-arena/shared';
import { describe, expect, it } from 'vitest';
import { World } from '../sim/World.js';
import type { SimPlayer } from '../sim/types.js';
import { deployBarrier, updateBarriers } from './barriers.js';
import { throwGrenade, tryAttack, updateGrenades } from './combat.js';
import { freshWeapon } from './pickups.js';

/** Shooter A in the open street, B 6 m east of A behind a wall B deploys toward A. */
function setup(): { w: World; a: SimPlayer; b: SimPlayer } {
  const w = new World({ rand: () => 0.5, clock: () => 240_000 });
  const a = w.addPlayer({ id: 'a', accountId: null, name: 'Shooter', isBot: false });
  const b = w.addPlayer({ id: 'b', accountId: null, name: 'Defender', isBot: false });
  a.pos = { x: -16, z: 0 };
  b.pos = { x: -10, z: 0 };
  a.aim = 0;
  b.aim = Math.PI;
  a.protectedUntil = 0;
  b.protectedUntil = 0;
  w.time = 10;
  return { w, a, b };
}

function arm(p: SimPlayer): void {
  const gun = freshWeapon('pistol');
  p.gun = gun;
  p.slot = slotOf('pistol') ?? 'gun';
  p.weapon = gun;
}

describe('shield walls', () => {
  it('deploy in front of you, then a cooldown', () => {
    const { w, b } = setup();
    const wall = deployBarrier(w, b, w.time);
    expect(wall).not.toBeNull();
    expect(wall?.x).toBeLessThan(b.pos.x); // toward the aim (west)
    expect(deployBarrier(w, b, w.time + 1)).toBeNull();
    expect(w.barriers.size).toBe(1);
    expect(b.nextBarrierAt).toBeCloseTo(w.time + BARRIER_COOLDOWN);
  });

  it('stop bullets: the wall takes the damage, the player behind it none', () => {
    const { w, a, b } = setup();
    const wall = deployBarrier(w, b, w.time);
    arm(a);
    expect(tryAttack(w, a, w.time)).toBe(true);
    expect(b.hp).toBe(100);
    expect(wall?.hp).toBeLessThan(BARRIER_HP);
    // Without the wall the same shot hits.
    w.barriers.clear();
    tryAttack(w, a, w.time + 5);
    expect(b.hp).toBeLessThan(100);
  });

  it('break after enough damage and fade after their duration', () => {
    const { w, a, b } = setup();
    const wall = deployBarrier(w, b, w.time);
    arm(a);
    const def = WEAPONS.pistol;
    if (def.kind !== 'hitscan') throw new Error('pistol');
    let t = w.time;
    for (let i = 0; i < 30 && w.barriers.size > 0; i += 1) {
      a.weapon.mag = 12;
      t += def.cooldown + 0.01;
      tryAttack(w, a, t);
      updateBarriers(w, t);
    }
    expect(w.barriers.size).toBe(0);
    expect(wall?.hp).toBe(0);
    const again = deployBarrier(w, b, w.time + BARRIER_COOLDOWN + 1);
    expect(again).not.toBeNull();
    updateBarriers(w, w.time + BARRIER_COOLDOWN + 1 + BARRIER_DURATION);
    expect(w.barriers.size).toBe(0);
  });

  it('block grenade blasts from the other side', () => {
    const { w, a, b } = setup();
    deployBarrier(w, b, w.time);
    a.grenades = 1;
    // Lands just short of the wall on A's side; the blast would reach B without the wall.
    expect(throwGrenade(w, a, 4.2, w.time)).toBe(true);
    const def = WEAPONS.grenade;
    if (def.kind !== 'throwable') throw new Error('grenade');
    updateGrenades(w, w.time + def.fuse + 0.01);
    expect(b.hp).toBe(100);
  });

  it('deploying reveals you and works only when alive', () => {
    const { w, b } = setup();
    b.alive = false;
    expect(deployBarrier(w, b, w.time)).toBeNull();
    b.alive = true;
    deployBarrier(w, b, w.time);
    expect(b.revealUntil).toBeGreaterThan(w.time);
  });

  it('a 360° dome blocks shots from every side, but you can shoot out of it', () => {
    const { w, a, b } = setup();
    const dome = deployBarrier(w, b, w.time, true);
    expect(dome?.dome).toBe(true);
    arm(a);
    // From the west…
    tryAttack(w, a, w.time);
    expect(b.hp).toBe(100);
    // …and from the north.
    a.pos = { x: b.pos.x, z: b.pos.z - 6 };
    a.aim = Math.PI / 2;
    a.weapon.mag = 12;
    tryAttack(w, a, w.time + 1);
    expect(b.hp).toBe(100);
    expect(dome?.hp).toBeLessThan(DOME_HP);
    // B shoots out of the dome and hits A.
    arm(b);
    b.aim = -Math.PI / 2;
    tryAttack(w, b, w.time + 2);
    expect(a.hp).toBeLessThan(100);
  });

  it('a dome keeps grenade blasts out', () => {
    const { w, a, b } = setup();
    deployBarrier(w, b, w.time, true);
    a.grenades = 1;
    expect(throwGrenade(w, a, 3.5, w.time)).toBe(true);
    const def = WEAPONS.grenade;
    if (def.kind !== 'throwable') throw new Error('grenade');
    updateGrenades(w, w.time + def.fuse + 0.01);
    expect(b.hp).toBe(100);
  });
});
