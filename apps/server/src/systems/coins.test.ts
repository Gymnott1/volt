import {
  COIN_TARGET,
  DROPPED_COIN_TTL,
  GOLD_COIN_VALUE,
  SILVER_COIN_VALUE,
  mulberry32,
} from '@street-arena/shared';
import { describe, expect, it } from 'vitest';
import { World } from '../sim/World.js';
import { CoinSystem, computeDeathDrop } from './coins.js';

describe('computeDeathDrop (points drop)', () => {
  it('drops 50% (floored) as gold first, then silver', () => {
    expect(computeDeathDrop(23)).toEqual({ lost: 11, gold: 2, silver: 1 });
    expect(computeDeathDrop(100)).toEqual({ lost: 50, gold: 10, silver: 0 });
    expect(computeDeathDrop(9)).toEqual({ lost: 4, gold: 0, silver: 4 });
  });
  it('drops nothing for 0 or 1 point', () => {
    expect(computeDeathDrop(0)).toEqual({ lost: 0, gold: 0, silver: 0 });
    expect(computeDeathDrop(1)).toEqual({ lost: 0, gold: 0, silver: 0 });
  });
  it('dropped coin value equals points lost (normal scores)', () => {
    for (let pts = 0; pts < 1000; pts += 7) {
      const d = computeDeathDrop(pts);
      expect(d.gold * GOLD_COIN_VALUE + d.silver * SILVER_COIN_VALUE).toBe(d.lost);
      expect(pts - d.lost).toBeGreaterThanOrEqual(Math.ceil(pts / 2));
    }
  });
  it('bounds the number of coin entities for huge scores', () => {
    const d = computeDeathDrop(1_000_000);
    expect(d.lost).toBe(500_000);
    expect(d.gold + d.silver).toBeLessThanOrEqual(150 + 4);
  });
  it('treats negative / fractional input safely', () => {
    expect(computeDeathDrop(-10).lost).toBe(0);
    expect(computeDeathDrop(10.9).lost).toBe(5);
  });
});

describe('CoinSystem', () => {
  function setup(): { w: World; sys: CoinSystem } {
    const w = new World({ rand: mulberry32(42) });
    const sys = new CoinSystem();
    return { w, sys };
  }

  it('fills the map to the target', () => {
    const { w, sys } = setup();
    sys.fill(w);
    expect(w.coins.size).toBe(COIN_TARGET);
  });

  it('collecting coins gives points by value and tracks peak', () => {
    const { w, sys } = setup();
    const p = w.addPlayer({ id: 'p', accountId: null, name: 'P', isBot: false });
    p.pos = { x: -12, z: 0 };
    w.coins.set('g', { id: 'g', x: -12.3, z: 0.2, gold: true, expiresAt: Infinity });
    w.coins.set('s', { id: 's', x: -11.6, z: 0, gold: false, expiresAt: Infinity });
    w.coins.set('far', { id: 'far', x: 0, z: 0, gold: true, expiresAt: Infinity });
    const got = sys.collect(w, p);
    expect(got).toHaveLength(2);
    expect(p.points).toBe(6);
    expect(p.peakPoints).toBe(6);
    expect(p.coinsCollected).toBe(6);
    expect(w.coins.has('far')).toBe(true);
  });

  it('dead players cannot collect', () => {
    const { w, sys } = setup();
    const p = w.addPlayer({ id: 'p', accountId: null, name: 'P', isBot: false });
    p.alive = false;
    w.coins.set('g', { id: 'g', x: p.pos.x, z: p.pos.z, gold: true, expiresAt: Infinity });
    expect(sys.collect(w, p)).toHaveLength(0);
  });

  it('dropped coins expire after the TTL', () => {
    const { w, sys } = setup();
    sys.drop(w, { x: -12, z: 0 }, { lost: 7, gold: 1, silver: 2 });
    expect(w.coins.size).toBe(3);
    w.time += DROPPED_COIN_TTL + 0.01;
    sys.update(w);
    // map coins may respawn, but the dropped ones are gone
    expect([...w.coins.keys()].filter((k) => k.startsWith('d'))).toHaveLength(0);
  });
});
