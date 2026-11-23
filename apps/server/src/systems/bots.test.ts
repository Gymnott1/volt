import { BOT_FILL_TARGET, mulberry32 } from '@street-arena/shared';
import { describe, expect, it } from 'vitest';
import { World } from '../sim/World.js';
import { BotBrain, desiredBotCount, pickBotName, resetBotPathBudget } from './bots.js';
import { freshWeapon } from './pickups.js';

function botWorld(): { w: World; brain: BotBrain } {
  const w = new World({ rand: mulberry32(7) });
  w.init();
  w.addPlayer({ id: 'bot', accountId: null, name: '[BOT] Test', isBot: true });
  return { w, brain: new BotBrain('bot') };
}

function run(w: World, brain: BotBrain, ticks: number): void {
  for (let i = 0; i < ticks; i += 1) {
    const bot = w.players.get('bot');
    resetBotPathBudget();
    if (bot) w.pushInput('bot', brain.think(w, bot));
    w.step();
  }
}

describe('bot fill', () => {
  it('fills to 6 total while fewer than 6 humans play, none when empty', () => {
    expect(desiredBotCount(0)).toBe(0);
    expect(desiredBotCount(1)).toBe(BOT_FILL_TARGET - 1);
    expect(desiredBotCount(5)).toBe(1);
    expect(desiredBotCount(6)).toBe(0);
    expect(desiredBotCount(20)).toBe(0);
  });
  it('bot names carry the [BOT] prefix and are unique', () => {
    const taken = new Set<string>();
    for (let i = 0; i < 10; i += 1) {
      const n = pickBotName(taken, Math.random);
      expect(n.startsWith('[BOT] ')).toBe(true);
      expect(taken.has(n)).toBe(false);
      taken.add(n);
    }
  });
});

describe('bot behaviour (through the real systems)', () => {
  it('collects coins when nothing else is going on', () => {
    const { w, brain } = botWorld();
    run(w, brain, 20 * 30);
    expect(w.players.get('bot')?.points ?? 0).toBeGreaterThan(0);
  }, 30_000);

  it('attacks a nearby visible player and deals damage', () => {
    const { w, brain } = botWorld();
    const bot = w.players.get('bot');
    const victim = w.addPlayer({ id: 'h', accountId: null, name: 'Human', isBot: false });
    if (!bot) throw new Error('bot missing');
    bot.pos = { x: -12, z: 0 };
    victim.pos = { x: -8, z: 0 };
    victim.protectedUntil = 0;
    bot.protectedUntil = 0;
    w.time = 5;
    run(w, brain, 20 * 6);
    expect(brain.state === 'attack' || victim.hp < 100 || !victim.alive).toBe(true);
    expect(victim.hp < 100 || victim.deaths > 0).toBe(true);
  });

  it('flees when HP is low', () => {
    const { w, brain } = botWorld();
    const bot = w.players.get('bot');
    const enemy = w.addPlayer({ id: 'h', accountId: null, name: 'Human', isBot: false });
    if (!bot) throw new Error('bot missing');
    bot.pos = { x: -12, z: 0 };
    enemy.pos = { x: -9, z: 0 };
    enemy.protectedUntil = 0;
    bot.hp = 15;
    w.time = 5;
    const d0 = Math.hypot(bot.pos.x - enemy.pos.x, bot.pos.z - enemy.pos.z);
    run(w, brain, 20);
    expect(brain.state).toBe('flee');
    expect(Math.hypot(bot.pos.x - enemy.pos.x, bot.pos.z - enemy.pos.z)).toBeGreaterThan(d0);
  });

  it('cannot move faster than a human (same movement system)', () => {
    const { w, brain } = botWorld();
    const bot = w.players.get('bot');
    if (!bot) throw new Error('bot missing');
    let prev = { ...bot.pos };
    let maxStep = 0;
    for (let i = 0; i < 200; i += 1) {
      resetBotPathBudget();
      w.pushInput('bot', brain.think(w, bot));
      w.step();
      maxStep = Math.max(maxStep, Math.hypot(bot.pos.x - prev.x, bot.pos.z - prev.z));
      prev = { ...bot.pos };
    }
    expect(maxStep).toBeLessThanOrEqual(6 * (1 / 20) + 1e-6);
  });

  it('uses guns at range', () => {
    const { w, brain } = botWorld();
    const bot = w.players.get('bot');
    const victim = w.addPlayer({ id: 'h', accountId: null, name: 'Human', isBot: false });
    if (!bot) throw new Error('bot missing');
    bot.weapon = freshWeapon('pistol');
    bot.pos = { x: -20, z: 0 };
    victim.pos = { x: -12, z: 0 };
    victim.protectedUntil = 0;
    w.time = 5;
    run(w, brain, 20 * 3);
    expect(bot.weapon.mag + bot.weapon.reserve).toBeLessThan(48);
  });
});

describe('bots and high ground (v1.5)', () => {
  it('a bot with a sniper walks up a watchtower and holds it', () => {
    const { w, brain } = botWorld();
    const bot = w.players.get('bot');
    if (!bot) throw new Error('bot');
    w.coins.clear(); // nothing to distract it
    for (const it of w.items.values()) it.active = false;
    bot.pos = { x: 40, z: -44 };
    bot.protectedUntil = 0;
    const gun = freshWeapon('sniper');
    bot.gun = gun;
    bot.slot = 'gun';
    bot.weapon = gun;
    let top = 0;
    for (let i = 0; i < 20 * 25 && top < 4.9; i += 1) {
      run(w, brain, 1);
      top = Math.max(top, bot.mv.y);
    }
    expect(top).toBeGreaterThanOrEqual(4.9); // on the 5 m tower
  });
});

describe('bots shoot from high ground (v1.7)', () => {
  it('a sniper bot on a watchtower hits a player in the street below', () => {
    const { w, brain } = botWorld();
    const bot = w.players.get('bot');
    if (!bot) throw new Error('bot');
    const human = w.addPlayer({ id: 'h', accountId: null, name: 'Walker', isBot: false });
    w.coins.clear();
    bot.pos = { x: 50, z: -50 }; // NE tower deck (5 m)
    bot.mv.y = 5;
    bot.protectedUntil = 0;
    const gun = freshWeapon('sniper');
    bot.gun = gun;
    bot.slot = 'gun';
    bot.weapon = gun;
    human.pos = { x: 30, z: -44 };
    human.protectedUntil = 0;
    let hurt = false;
    for (let i = 0; i < 20 * 6 && !hurt; i += 1) {
      run(w, brain, 1);
      human.pos = { x: 30, z: -44 }; // keep the target still
      hurt = human.hp < 100 || !human.alive;
    }
    expect(hurt).toBe(true);
  });
});

describe('bots keep moving (v1.8)', () => {
  it('no bot stands still for long (outside a perch hold) over two minutes', () => {
    const w = new World({ rand: mulberry32(7), clock: () => 240_000 });
    w.init();
    const brains = new Map<string, BotBrain>();
    for (let i = 0; i < 6; i += 1) {
      const id = `b${i}`;
      w.addPlayer({ id, accountId: null, name: `[BOT] B${i}`, isBot: true });
      brains.set(id, new BotBrain(id));
    }
    const anchor = new Map<string, { x: number; z: number; t: number }>();
    let worst = 0;
    for (let tick = 0; tick < 20 * 120; tick += 1) {
      resetBotPathBudget();
      for (const [id, brain] of brains) {
        const p = w.players.get(id);
        if (p) w.pushInput(id, brain.think(w, p));
      }
      w.step();
      for (const id of brains.keys()) {
        const p = w.players.get(id);
        if (!p) continue;
        const a = anchor.get(id);
        if (!p.alive || p.mv.y > 3.9 || !a || Math.hypot(p.pos.x - a.x, p.pos.z - a.z) > 1) {
          anchor.set(id, { x: p.pos.x, z: p.pos.z, t: w.time });
          continue;
        }
        worst = Math.max(worst, w.time - a.t);
      }
    }
    expect(worst).toBeLessThan(8);
  }, 30_000);
});
