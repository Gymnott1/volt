/**
 * Bot smoke test against a server with bots enabled (npm run dev).
 *   npx tsx scripts/smoke-bots.ts [http://localhost:2567]
 */
import { Client } from 'colyseus.js';

const HTTP = process.argv[2] ?? 'http://localhost:2567';
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
interface P {
  x: number;
  z: number;
  name: string;
  isBot: boolean;
  points: number;
  kills: number;
  alive: boolean;
}
interface S {
  players: { forEach(cb: (p: P, k: string) => void): void };
}

let failures = 0;
const check = (cond: boolean, label: string): void => {
  console.log(`  ${cond ? '✔' : '✘'} ${label}`);
  if (!cond) failures += 1;
};

async function main(): Promise<void> {
  const res = await fetch(`${HTTP}/api/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Bot_Watcher', birthDate: '1995-05-05' }),
  });
  const { token } = (await res.json()) as { token: string };
  const c = new Client(HTTP.replace(/^http/, 'ws'));
  c.auth.token = token;
  const room = await c.joinOrCreate<S>('arena');
  room.onMessage('*', () => undefined);
  await wait(600);
  const bots = (): P[] => {
    const out: P[] = [];
    room.state.players.forEach((p) => {
      if (p.isBot) out.push(p);
    });
    return out;
  };
  const first = bots().map((b) => ({ name: b.name, x: b.x, z: b.z }));
  // Count from the public roster (`players` only holds the players this client can see).
  let humans = 0;
  let botCount = 0;
  (
    room.state as unknown as { roster: { forEach(cb: (r: { isBot: boolean }) => void): void } }
  ).roster.forEach((r) => {
    if (r.isBot) botCount += 1;
    else humans += 1;
  });
  const want = Math.max(0, 6 - humans); // BOT_FILL_TARGET
  check(botCount === want, `bots fill the room up to 6 (${humans} human(s), ${botCount} bots)`);
  check(
    first.every((b) => b.name.startsWith('[BOT] ')),
    'bot names are prefixed with [BOT]',
  );
  // Stand still (send idle inputs) and watch the bots for 15 s.
  let seq = 0;
  const end = Date.now() + 15_000;
  while (Date.now() < end) {
    seq += 1;
    room.send('input', { seq, moveX: 0, moveZ: 0, aim: 0, attack: false, interact: false, reload: false });
    await wait(50);
  }
  const later = bots();
  const moved = later.filter((b) => {
    const f = first.find((x) => x.name === b.name);
    return f && Math.hypot(f.x - b.x, f.z - b.z) > 2;
  }).length;
  const points = later.reduce((s, b) => s + b.points, 0);
  check(moved >= 3, `bots move around the map (${moved}/5 moved > 2 m)`);
  check(points > 0, `bots collect coins / score (${points} total points)`);
  await room.leave();
  console.log(failures === 0 ? '\nBOT CHECKS PASSED' : `\n${failures} BOT CHECK(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
