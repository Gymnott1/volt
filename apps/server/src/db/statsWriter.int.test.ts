/** Integration test against the real database (runs only when DATABASE_URL is configured). */
import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import { StatsWriter } from './statsWriter.js';

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)('StatsWriter (Postgres)', () => {
  const prisma = new PrismaClient();
  const created: string[] = [];

  afterAll(async () => {
    await prisma.killEvent.deleteMany({ where: { killerId: { in: created } } });
    await prisma.cheatFlag.deleteMany({ where: { playerId: { in: created } } });
    await prisma.session.deleteMany({ where: { playerId: { in: created } } });
    await prisma.player.deleteMany({ where: { id: { in: created } } });
    await prisma.$disconnect();
  });

  it('persists sessions, kills, totals, best score and cheat flags in one batched flush', async () => {
    const killer = await prisma.player.create({ data: { displayName: 'IT_Killer' } });
    const victim = await prisma.player.create({ data: { displayName: 'IT_Victim' } });
    created.push(killer.id, victim.id);

    const w = new StatsWriter(prisma, 60_000);
    const s1 = w.startSession(killer.id, 'room-it');
    const s2 = w.startSession(victim.id, 'room-it');
    w.recordKill({ killerId: killer.id, victimId: victim.id, weapon: 'bat', pointsTaken: 11 });
    w.addPlayerDelta(killer.id, { kills: 1, best: 34 });
    w.addPlayerDelta(victim.id, { deaths: 1, best: 23 });
    w.addPlayerDelta(killer.id, { coins: 7 });
    w.updateSession(s1, { peakScore: 34, kills: 1, deaths: 0, ended: false });
    w.updateSession(s2, { peakScore: 23, kills: 0, deaths: 1, ended: true });
    w.flag({ playerId: killer.id, type: 'kill_rate', details: { test: true } });
    await w.flush();

    const k = await prisma.player.findUniqueOrThrow({ where: { id: killer.id } });
    expect(k).toMatchObject({ totalKills: 1, totalCoins: 7, bestScore: 34 });
    const v = await prisma.player.findUniqueOrThrow({ where: { id: victim.id } });
    expect(v).toMatchObject({ totalDeaths: 1, bestScore: 23 });
    expect(
      await prisma.killEvent.count({ where: { killerId: killer.id, weapon: 'bat', pointsTaken: 11 } }),
    ).toBe(1);
    const sess = await prisma.session.findUniqueOrThrow({ where: { id: s2 } });
    expect(sess.endedAt).not.toBeNull();
    expect(sess.deaths).toBe(1);
    expect(await prisma.cheatFlag.count({ where: { playerId: killer.id } })).toBe(1);

    // bestScore only ever goes up
    w.addPlayerDelta(killer.id, { best: 5 });
    await w.flush();
    expect((await prisma.player.findUniqueOrThrow({ where: { id: killer.id } })).bestScore).toBe(34);
  });
});
