/**
 * End-to-end smoke test against a running dev server (npm run dev).
 *   npx tsx scripts/smoke.ts [http://localhost:2567]
 * Joins two headless clients and checks the Phase-1+ acceptance criteria and anti-cheat basics.
 */
import { TICK_DT, stepMovement, type Vec2 } from '@street-arena/shared';
import { Client, type Room } from 'colyseus.js';

const HTTP = process.argv[2] ?? 'http://localhost:2567';
const WS = HTTP.replace(/^http/, 'ws');
const ORIGIN = 'http://localhost:5173';

interface P {
  x: number;
  z: number;
  ack: number;
  name: string;
  alive: boolean;
  points: number;
  hp: number;
  weapon: string;
  isBot: boolean;
}
interface S {
  players: { get(k: string): P | undefined; forEach(cb: (p: P, k: string) => void): void; size: number };
  coins: { size: number };
  items: { size: number };
}

let failures = 0;
function check(cond: boolean, label: string): void {
  if (cond) console.log(`  ✔ ${label}`);
  else {
    failures += 1;
    console.log(`  ✘ ${label}`);
  }
}

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function guest(name: string): Promise<string> {
  const res = await fetch(`${HTTP}/api/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
    body: JSON.stringify({ name }),
  });
  const body = (await res.json()) as { token: string };
  return body.token;
}

async function join(token: string): Promise<Room<S>> {
  const c = new Client(WS);
  c.auth.token = token;
  return c.joinOrCreate<S>('arena');
}

function input(
  seq: number,
  moveX: number,
  moveZ: number,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return { seq, moveX, moveZ, aim: 0, attack: false, interact: false, reload: false, ...extra };
}

async function main(): Promise<void> {
  console.log(`Smoke test against ${HTTP}`);

  console.log('Auth');
  const bad = await new Client(WS).joinOrCreate('arena').then(
    () => true,
    () => false,
  );
  check(!bad, 'joining without a token is rejected');

  const ta = await guest('Smoke_A');
  const tb = await guest('Smoke_B');
  const a = await join(ta);
  const b = await join(tb);
  await wait(400);
  check(a.state.players.get(b.sessionId) !== undefined, 'A sees B in the room');
  check(b.state.players.get(a.sessionId) !== undefined, 'B sees A in the room');

  console.log('World & economy');
  check(a.state.coins.size >= 50, `map coins spawned (${a.state.coins.size})`);
  check(a.state.items.size >= 14, `pickup pads present (${a.state.items.size})`);

  console.log('Movement (server-authoritative, prediction-exact)');
  const start = b.state.players.get(b.sessionId);
  let predicted: Vec2 = { x: start?.x ?? 0, z: start?.z ?? 0 };
  const origin = { ...predicted };
  let seq = 0;
  // Walk a little square at 20 Hz while predicting locally with the shared movement code.
  const path: [number, number][] = [
    ...Array<[number, number]>(8).fill([1, 0]),
    ...Array<[number, number]>(8).fill([0, 1]),
    ...Array<[number, number]>(8).fill([-1, 0]),
    ...Array<[number, number]>(8).fill([0.7, -0.7]),
  ];
  for (const [mx, mz] of path) {
    seq += 1;
    b.send('input', input(seq, mx, mz));
    predicted = stepMovement(predicted, { moveX: mx, moveZ: mz }, false, TICK_DT);
    await wait(50);
  }
  await wait(400);
  const seenByA = a.state.players.get(b.sessionId);
  const own = b.state.players.get(b.sessionId);
  const moved = seenByA ? Math.hypot(seenByA.x - origin.x, seenByA.z - origin.z) : 0;
  check(
    !!seenByA && (seenByA.x !== origin.x || seenByA.z !== origin.z),
    `A sees B move (net ${moved.toFixed(2)} m)`,
  );
  check((own?.ack ?? 0) === seq, 'server acks the last input seq');
  const err = own ? Math.hypot(own.x - predicted.x, own.z - predicted.z) : 99;
  check(err < 0.02, `client prediction matches the server exactly (error ${err.toFixed(3)} m)`);

  console.log('Anti-cheat');
  const before = b.state.players.get(b.sessionId);
  seq += 1;
  b.send('input', input(seq, 0, 0, { x: 999, z: 999 })); // smuggled position → invalid, dropped
  b.send('input', { seq: seq + 1, moveX: 'fast' }); // malformed
  b.send('teleport', { x: 0, z: 0 }); // unknown type → ignored
  await wait(300);
  const after = b.state.players.get(b.sessionId);
  check(
    !!before && !!after && Math.hypot(after.x - before.x, after.z - before.z) < 0.01,
    'smuggled position / malformed inputs are ignored',
  );

  // Speed hack: 1000 huge inputs at once must not move B more than the per-tick budget.
  // Huge values are clamped and normalised; flooding inputs can't buy extra movement.
  const p0 = b.state.players.get(b.sessionId);
  const t0 = Date.now();
  for (let i = 0; i < 40; i += 1) {
    seq += 1;
    b.send('input', input(seq, i % 2 === 0 ? 1e6 : -1e6, 0));
  }
  await wait(300);
  const elapsed = (Date.now() - t0) / 1000;
  const p1 = b.state.players.get(b.sessionId);
  const burst = p0 && p1 ? Math.abs(p1.x - p0.x) : 99;
  check(
    burst <= 6 * (elapsed + 0.15),
    `input flood can't outrun the server tick (${burst.toFixed(2)} m in ${elapsed.toFixed(2)} s)`,
  );

  // Flooding → disconnect.
  let kicked = false;
  b.onMessage('kicked', () => undefined);
  b.onLeave(() => {
    kicked = true;
  });
  for (let round = 0; round < 4 && !kicked; round += 1) {
    for (let i = 0; i < 120; i += 1) {
      seq += 1;
      b.send('input', input(seq, 0, 0));
    }
    await wait(1100);
  }
  check(kicked, 'flooding client is disconnected');

  await a.leave();
  console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
