/**
 * Reads player reports from the database (POST /api/reports).
 *
 *   npm run reports                     # open reports, newest first
 *   npm run reports -- --kind cheat     # only one kind (bug | cheat | feature | other)
 *   npm run reports -- --all            # include seen / closed ones
 *   npm run reports -- --close <ref>    # mark a report closed (ref = the 8-character reference)
 *   npm run reports -- --seen <ref>     # mark it seen
 *
 * Report text is printed as plain text (it was stripped of control characters on the way in).
 */
import { PrismaClient } from '@prisma/client';
import { REPORT_KINDS } from '@street-arena/shared';

const prisma = new PrismaClient();
const args = process.argv.slice(2);
const opt = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

async function setStatus(ref: string, status: 'seen' | 'closed'): Promise<void> {
  if (!/^[0-9a-f-]{8,36}$/i.test(ref))
    throw new Error('A reference is the 8 characters shown to the player.');
  const r = await prisma.report.updateMany({
    where: { id: { startsWith: ref.toLowerCase() } },
    data: { status },
  });
  console.log(r.count === 1 ? `Report ${ref} → ${status}` : `${r.count} reports matched "${ref}"`);
}

async function main(): Promise<void> {
  const close = opt('close');
  const seen = opt('seen');
  if (close) return setStatus(close, 'closed');
  if (seen) return setStatus(seen, 'seen');
  const kind = opt('kind');
  if (kind && !(REPORT_KINDS as readonly string[]).includes(kind))
    throw new Error(`--kind must be one of ${REPORT_KINDS.join(', ')}`);
  const reports = await prisma.report.findMany({
    where: { ...(kind ? { kind } : {}), ...(args.includes('--all') ? {} : { status: 'open' }) },
    orderBy: { createdAt: 'desc' },
    take: 50,
    include: { reporter: { select: { displayName: true } } },
  });
  if (reports.length === 0) console.log('No reports.');
  for (const r of reports) {
    const who = r.reporter?.displayName ?? 'anonymous';
    console.log(
      `\n#${r.id.slice(0, 8)}  ${r.kind.toUpperCase()}  ${r.status}  ${r.createdAt.toISOString()}  from ${who}` +
        (r.suspect ? `  suspect: ${r.suspect}` : '') +
        (r.roomId ? `  room: ${r.roomId}` : ''),
    );
    console.log(`  ${r.message.replace(/\n/g, '\n  ')}`);
    if (r.context) console.log(`  context: ${JSON.stringify(r.context)}`);
  }
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());
