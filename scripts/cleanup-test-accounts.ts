/**
 * Removes the accounts created by the automated tests (smoke / browser / mobile / integration)
 * from a LOCAL database so they stop cluttering the leaderboard. Real players are never touched:
 * only exact test names / prefixes are matched.
 *
 *   npm run db:clean-test           # dry run: lists what would be deleted
 *   npm run db:clean-test -- --yes  # deletes them
 *
 * Refuses to run with NODE_ENV=production.
 */
import { PrismaClient } from '@prisma/client';

const EXACT = [
  'Smoke_A',
  'Smoke_B',
  'Bot_Watcher',
  'UiShots',
  'Probe',
  'IT_Killer',
  'IT_Victim',
  'Crouch_Check',
  'Prof_Check',
  'Swap_Check',
  'Visual_Check',
  'Look_Check',
];
const PREFIXES = ['Browser_', 'Phone_'];

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to delete accounts in production.');
  process.exit(1);
}

const prisma = new PrismaClient();
const where = {
  OR: [{ displayName: { in: EXACT } }, ...PREFIXES.map((p) => ({ displayName: { startsWith: p } }))],
};

const players = await prisma.player.findMany({ where, select: { id: true, displayName: true } });
const byName = new Map<string, number>();
for (const p of players) byName.set(p.displayName, (byName.get(p.displayName) ?? 0) + 1);
console.log(`${players.length} test accounts:`);
for (const [name, n] of [...byName].sort()) console.log(`  ${name} × ${n}`);

if (!process.argv.includes('--yes')) {
  console.log('Dry run — add --yes to delete them.');
} else if (players.length > 0) {
  const ids = players.map((p) => p.id);
  // Related rows first (no cascading deletes in the schema).
  const [kills, sessions, flags, deleted] = await prisma.$transaction([
    prisma.killEvent.deleteMany({ where: { OR: [{ killerId: { in: ids } }, { victimId: { in: ids } }] } }),
    prisma.session.deleteMany({ where: { playerId: { in: ids } } }),
    prisma.cheatFlag.deleteMany({ where: { playerId: { in: ids } } }),
    prisma.player.deleteMany({ where: { id: { in: ids } } }),
  ]);
  console.log(
    `Deleted ${deleted.count} accounts (${sessions.count} sessions, ${kills.count} kill events, ${flags.count} flags).`,
  );
}
await prisma.$disconnect();
