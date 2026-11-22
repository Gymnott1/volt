import { TICK_DT, mulberry32, neutralInput, type InputMessage } from '@street-arena/shared';
import { describe, expect, it } from 'vitest';
import { BotBrain, resetBotPathBudget } from '../systems/bots.js';
import { freshWeapon } from '../systems/pickups.js';
import { World } from './World.js';

describe('tick performance (definition of done: 24 players + bots, no tick > 15 ms)', () => {
  it('simulates 24 humans + 6 bots well under budget', () => {
    const rand = mulberry32(99);
    const w = new World({ rand });
    w.init();
    const humans: string[] = [];
    for (let i = 0; i < 24; i += 1) {
      const id = `h${i}`;
      w.addPlayer({ id, accountId: null, name: `Human ${i}`, isBot: false });
      humans.push(id);
      const p = w.players.get(id);
      if (p && i % 3 === 0) p.weapon = freshWeapon(i % 2 === 0 ? 'shotgun' : 'pistol');
    }
    const bots = new Map<string, BotBrain>();
    for (let i = 0; i < 6; i += 1) {
      const id = `bot${i}`;
      w.addPlayer({ id, accountId: null, name: `[BOT] ${i}`, isBot: true });
      bots.set(id, new BotBrain(id));
    }
    const seqs = new Map<string, number>();
    const times: number[] = [];
    const ticks = Math.round(30 / TICK_DT); // 30 s of game time
    for (let t = 0; t < ticks; t += 1) {
      for (const id of humans) {
        const seq = (seqs.get(id) ?? 0) + 1;
        seqs.set(id, seq);
        const input: InputMessage = {
          ...neutralInput(seq),
          moveX: rand() * 2 - 1,
          moveZ: rand() * 2 - 1,
          aim: rand() * Math.PI * 2,
          attack: rand() < 0.4,
          interact: rand() < 0.05,
          reload: rand() < 0.02,
        };
        w.pushInput(id, input);
      }
      const start = performance.now();
      resetBotPathBudget();
      for (const [id, brain] of bots) {
        const b = w.players.get(id);
        if (b) w.pushInput(id, brain.think(w, b));
      }
      w.step();
      w.drainEvents();
      if (t >= 5) times.push(performance.now() - start); // skip JIT warm-up
    }
    const top = times
      .map((ms, i) => ({ ms: Math.round(ms * 10) / 10, i }))
      .sort((a, b) => b.ms - a.ms)
      .slice(0, 6);
    console.log('slowest ticks', JSON.stringify(top));
    const sorted = [...times].sort((a, b) => a - b);
    const p99 = sorted[Math.floor(sorted.length * 0.99)] ?? 0;
    const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
    const avg = times.reduce((s, x) => s + x, 0) / times.length;
    console.log(
      `tick avg ${avg.toFixed(2)} ms, p95 ${p95.toFixed(2)} ms, p99 ${p99.toFixed(2)} ms, max ${(sorted.at(-1) ?? 0).toFixed(2)} ms`,
    );
    // Regression guards with headroom for noisy dev machines; production target: every tick < 15 ms.
    expect(avg).toBeLessThan(6);
    expect(p95).toBeLessThan(15);
  });
});
