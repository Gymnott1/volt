import { GRAB_COOLDOWN, neutralInput, slotOf } from '@street-arena/shared';
import { describe, expect, it } from 'vitest';
import { World } from '../sim/World.js';
import type { GameEvent } from '../sim/events.js';
import type { SimPlayer } from '../sim/types.js';
import { tryAttack } from './combat.js';
import { tryGrab } from './grab.js';
import { freshWeapon } from './pickups.js';

function setup(): { w: World; a: SimPlayer; b: SimPlayer } {
  const w = new World({ rand: () => 0.5, clock: () => 240_000 });
  const a = w.addPlayer({ id: 'a', accountId: null, name: 'Grabber', isBot: false });
  const b = w.addPlayer({ id: 'b', accountId: null, name: 'Holder', isBot: false });
  a.pos = { x: -20, z: 0 };
  b.pos = { x: -19, z: 0 };
  a.aim = 0; // facing B
  b.aim = Math.PI;
  a.protectedUntil = 0;
  b.protectedUntil = 0;
  w.time = 10;
  const gun = freshWeapon('pistol');
  b.gun = gun;
  b.slot = slotOf('pistol') ?? 'gun';
  b.weapon = gun;
  return { w, a, b };
}

describe('grab (E on an armed enemy)', () => {
  it('takes the weapon out of their hands; they fall back to fists and are staggered', () => {
    const { w, a, b } = setup();
    expect(tryGrab(w, a, w.time)).toBe(true);
    expect(a.weapon.id).toBe('pistol');
    expect(a.gun?.id).toBe('pistol');
    expect(b.gun).toBeNull();
    expect(b.slot).toBe('fists');
    expect(tryAttack(w, b, w.time + 0.1)).toBe(false); // staggered
    const ev = w.drainEvents().find((e): e is Extract<GameEvent, { type: 'grab' }> => e.type === 'grab');
    expect(ev?.data).toMatchObject({ byId: 'a', fromId: 'b', weapon: 'pistol' });
  });

  it('only close, in front, and not again before the cooldown', () => {
    const { w, a, b } = setup();
    a.aim = Math.PI; // facing away
    expect(tryGrab(w, a, w.time)).toBe(false);
    a.aim = 0;
    b.pos = { x: -16, z: 0 }; // too far
    expect(tryGrab(w, a, w.time)).toBe(false);
    b.pos = { x: -19, z: 0 };
    expect(tryGrab(w, a, w.time)).toBe(true);
    const shotgun = freshWeapon('shotgun');
    b.gun = shotgun;
    b.slot = 'gun';
    b.weapon = shotgun;
    expect(tryGrab(w, a, w.time + 1)).toBe(false); // cooldown
    expect(tryGrab(w, a, w.time + GRAB_COOLDOWN + 0.1)).toBe(true);
    // The pistol A held in its gun slot was dropped at A's feet.
    expect([...w.items.values()].some((it) => it.kind === 'pistol')).toBe(true);
  });

  it('nothing to take from bare hands; E still works through the input', () => {
    const { w, a, b } = setup();
    b.gun = null;
    b.slot = 'fists';
    b.weapon = { id: 'fists', mag: 0, reserve: 0, durability: -1 };
    expect(tryGrab(w, a, w.time)).toBe(false);
    const gun = freshWeapon('smg');
    b.gun = gun;
    b.slot = 'gun';
    b.weapon = gun;
    w.pushInput('a', { ...neutralInput(1, 0), interact: true });
    w.step();
    expect(a.weapon.id).toBe('smg');
  });
});
