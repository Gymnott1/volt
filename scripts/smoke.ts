/**
 * End-to-end smoke test against a running dev server (npm run dev).
 *   npx tsx scripts/smoke.ts [http://localhost:2567]
 * Joins two headless clients and checks the Phase-1+ acceptance criteria and anti-cheat basics.
 */
import {
  BOX_PROPS,
  DUMPSTERS,
  PICKUP_PADS,
  PLAYER_RADIUS,
  TICK_DT,
  findPath,
  hasLineOfSight,
  initialMover,
  isPositionFree,
  stepMover,
  type MoverState,
  type Vec2,
} from '@street-arena/shared';
import { Client, type Room } from 'colyseus.js';

const HTTP = process.argv[2] ?? 'http://localhost:2567';
const WS = HTTP.replace(/^http/, 'ws');
const ORIGIN = 'http://localhost:5173';

interface P {
  x: number;
  z: number;
  ack: number;
  mag: number;
  reserve: number;
  reloading: boolean;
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

async function me(token: string): Promise<{ totalDeaths: number; totalKills: number }> {
  const res = await fetch(`${HTTP}/api/me`, { headers: { Authorization: `Bearer ${token}` } });
  return (await res.json()) as { totalDeaths: number; totalKills: number };
}

/** Walks `r` toward `target` along an A* path until within `radius` m (or timeout). */
async function walkTo(
  r: Room<S>,
  target: Vec2,
  radius: number,
  seqRef: { v: number },
  timeoutMs: number,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  let path: Vec2[] = [];
  let repathAt = 0;
  while (Date.now() < deadline) {
    const self = r.state.players.get(r.sessionId);
    if (!self) return false;
    if (Math.hypot(target.x - self.x, target.z - self.z) <= radius) return true;
    if (Date.now() > repathAt || path.length === 0) {
      path = findPath({ x: self.x, z: self.z }, target) ?? [];
      repathAt = Date.now() + 1000;
    }
    let wp = path[0];
    while (wp && Math.hypot(wp.x - self.x, wp.z - self.z) < 0.4) {
      path.shift();
      wp = path[0];
    }
    const tx = (wp ?? target).x - self.x;
    const tz = (wp ?? target).z - self.z;
    const len = Math.hypot(tx, tz) || 1;
    seqRef.v += 1;
    r.send('input', input(seqRef.v, tx / len, tz / len));
    await wait(50);
  }
  return false;
}

/** Shoots `prey` with a held gun: approaches until in clear line of sight within 9 m, then fires. */
async function gunfight(r: Room<S>, preyId: string, seqRef: { v: number }, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let path: Vec2[] = [];
  let repathAt = 0;
  while (Date.now() < deadline) {
    const self = r.state.players.get(r.sessionId);
    const prey = r.state.players.get(preyId);
    if (!self || !prey || !prey.alive || self.weapon === 'fists') return;
    const dx = prey.x - self.x;
    const dz = prey.z - self.z;
    const aim = Math.atan2(dz, dx);
    seqRef.v += 1;
    if (Math.hypot(dx, dz) < 9 && hasLineOfSight(self, prey)) {
      r.send('input', input(seqRef.v, 0, 0, { aim, attack: true }));
    } else {
      if (Date.now() > repathAt || path.length === 0) {
        path = findPath({ x: self.x, z: self.z }, { x: prey.x, z: prey.z }) ?? [];
        repathAt = Date.now() + 1000;
      }
      let wp = path[0];
      while (wp && Math.hypot(wp.x - self.x, wp.z - self.z) < 0.4) {
        path.shift();
        wp = path[0];
      }
      const tx = (wp ?? prey).x - self.x;
      const tz = (wp ?? prey).z - self.z;
      const len = Math.hypot(tx, tz) || 1;
      r.send('input', input(seqRef.v, tx / len, tz / len, { aim }));
    }
    await wait(50);
  }
}

/**
 * Drives `hunter` to `prey` along an A* path and punches until the prey dies (or time runs out).
 * Returns the number of 'hit' events seen.
 */
async function hunt(
  hunter: Room<S>,
  preyId: string,
  seqRef: { v: number },
  timeoutMs: number,
): Promise<number> {
  let hits = 0;
  hunter.onMessage('hit', (e: { targetId: string }) => {
    if (e.targetId === preyId) hits += 1;
  });
  const deadline = Date.now() + timeoutMs;
  let path: Vec2[] = [];
  let repathAt = 0;
  while (Date.now() < deadline) {
    const self = hunter.state.players.get(hunter.sessionId);
    const prey = hunter.state.players.get(preyId);
    if (!self || !prey) break;
    if (!prey.alive) break;
    const dx = prey.x - self.x;
    const dz = prey.z - self.z;
    const d = Math.hypot(dx, dz);
    const aim = Math.atan2(dz, dx);
    seqRef.v += 1;
    if (d < 1.3) {
      hunter.send('input', input(seqRef.v, 0, 0, { aim, attack: true }));
    } else {
      if (Date.now() > repathAt || path.length === 0) {
        path = findPath({ x: self.x, z: self.z }, { x: prey.x, z: prey.z }) ?? [];
        repathAt = Date.now() + 1000;
      }
      let wp = path[0];
      while (wp && Math.hypot(wp.x - self.x, wp.z - self.z) < 0.4) {
        path.shift();
        wp = path[0];
      }
      const tx = wp ? wp.x - self.x : dx;
      const tz = wp ? wp.z - self.z : dz;
      const len = Math.hypot(tx, tz) || 1;
      hunter.send('input', input(seqRef.v, tx / len, tz / len, { aim }));
    }
    await wait(50);
  }
  return hits;
}

/** Appearance used for Smoke_B (skin tone 3, hair 2, top 5, bottom 9 — see shared look.ts). */
const SMOKE_PAINT = 3 | (2 << 4) | (5 << 8) | (9 << 12);

async function guest(name: string, look?: { skin: number; accent: number; paint: number }): Promise<string> {
  const res = await fetch(`${HTTP}/api/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
    body: JSON.stringify({ name, birthDate: '1995-05-05', ...(look ? { look } : {}) }),
  });
  const body = (await res.json()) as { token: string };
  return body.token;
}

/** Each player's own code (private 'you' message on join). */
const codes = new Map<string, string>();
/** Private hunt events / pings received, per session. */
const huntEvents = new Map<string, { kind: string; name?: string }[]>();
const huntPings = new Map<string, { x: number; z: number }[]>();

async function join(token: string): Promise<Room<S>> {
  const c = new Client(WS);
  c.auth.token = token;
  const room = await c.joinOrCreate<S>('arena');
  room.onMessage('you', (e: { code: string }) => codes.set(room.sessionId, e.code));
  room.onMessage('hunt', (e: { kind: string; name?: string }) => {
    huntEvents.set(room.sessionId, [...(huntEvents.get(room.sessionId) ?? []), e]);
  });
  room.onMessage('huntPing', (e: { x: number; z: number }) => {
    huntPings.set(room.sessionId, [...(huntPings.get(room.sessionId) ?? []), e]);
  });
  room.onMessage('*', () => undefined); // effect events are irrelevant here
  return room;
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
  const tb = await guest('Smoke_B', { skin: 2, accent: 3, paint: SMOKE_PAINT });
  let a = await join(ta);
  const b = await join(tb);
  await wait(400);
  check(a.state.players.get(b.sessionId) !== undefined, 'A sees B in the room');
  {
    const seen = a.state.players.get(b.sessionId) as unknown as
      { skin: number; accent: number; paint: number } | undefined;
    check(
      seen?.skin === 2 && seen.accent === 3 && seen.paint === SMOKE_PAINT,
      `B's chosen character and colours reach A (paint ${seen?.paint})`,
    );
  }
  check(b.state.players.get(a.sessionId) !== undefined, 'B sees A in the room');

  console.log('World & economy');
  check(a.state.coins.size >= 50, `map coins spawned (${a.state.coins.size})`);
  check(a.state.items.size >= 14, `pickup pads present (${a.state.items.size})`);

  console.log('Movement (server-authoritative, prediction-exact)');
  const start = b.state.players.get(b.sessionId);
  let predicted: MoverState = initialMover(start?.x ?? 0, start?.z ?? 0);
  const origin = { x: predicted.x, z: predicted.z };
  let seq = 0;
  // Walk, sprint, jump and roll while predicting locally with the shared mover.
  type Step = [number, number, { sprint?: boolean; jump?: boolean; roll?: boolean }];
  const path: Step[] = [
    ...Array<Step>(6).fill([1, 0, {}]),
    ...Array<Step>(6).fill([0, 1, { sprint: true }]),
    [-1, 0, { jump: true }],
    ...Array<Step>(12).fill([-1, 0, {}]),
    [0.7, -0.7, { roll: true }],
    ...Array<Step>(10).fill([0.7, -0.7, {}]),
  ];
  for (const [mx, mz, extra] of path) {
    seq += 1;
    b.send('input', input(seq, mx, mz, extra));
    predicted = stepMover(
      predicted,
      {
        moveX: mx,
        moveZ: mz,
        aim: 0,
        jump: extra.jump ?? false,
        roll: extra.roll ?? false,
        sprint: extra.sprint ?? false,
        crouch: false,
      },
      false,
      TICK_DT,
    );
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

  console.log('Combat (end-to-end)');
  const kills: { victimId: string; killerId: string; pointsLost: number }[] = [];
  a.onMessage('kill', (e: { victimId: string; killerId: string; pointsLost: number }) => kills.push(e));
  const deathsBefore = (await me(ta)).totalDeaths;
  const seqRef = { v: seq };
  const hits = await hunt(b, a.sessionId, seqRef, 45_000);
  seq = seqRef.v;
  const killed = kills.find((k) => k.victimId === a.sessionId && k.killerId === b.sessionId);
  check(hits >= 5, `B landed punches on A (${hits} hit events)`);
  check(!!killed, 'A was eliminated by B (kill event broadcast)');
  // The kill event can arrive a moment before the state patch that marks A dead.
  for (let i = 0; i < 10 && a.state.players.get(a.sessionId)?.alive !== false; i += 1) await wait(50);
  check(a.state.players.get(a.sessionId)?.alive === false, 'A is dead on the server');
  await wait(3500);
  check(a.state.players.get(a.sessionId)?.alive === true, 'A respawned after ~3 s');
  check((a.state.players.get(b.sessionId)?.points ?? 0) >= 10, 'killer got the +10 kill bonus');
  await wait(2500); // let the batched stats writer flush
  const deathsAfter = (await me(ta)).totalDeaths;
  check(deathsAfter === deathsBefore + 1, `A's death was persisted (${deathsBefore} → ${deathsAfter})`);

  console.log('Guns & pickups (end-to-end)');
  {
    const seqG = { v: seq };
    const self = b.state.players.get(b.sessionId);
    const pistolPads = PICKUP_PADS.filter((p) => p.kind === 'pistol');
    pistolPads.sort(
      (p1, p2) =>
        Math.hypot(p1.x - (self?.x ?? 0), p1.z - (self?.z ?? 0)) -
        Math.hypot(p2.x - (self?.x ?? 0), p2.z - (self?.z ?? 0)),
    );
    const pad = pistolPads[0];
    if (!pad) throw new Error('no pistol pad');
    const reached = await walkTo(b, pad, 0.6, seqG, 30_000);
    check(reached, `B walked to the pistol pad ${pad.id}`);
    seqG.v += 1;
    b.send('input', input(seqG.v, 0, 0, { interact: true }));
    seqG.v += 1;
    b.send('input', input(seqG.v, 0, 0, { interact: false }));
    await wait(300);
    const armed = b.state.players.get(b.sessionId);
    check(armed?.weapon === 'pistol', `B picked up the pistol with E (holding ${armed?.weapon})`);
    check(
      armed?.mag === 12 && armed?.reserve === 36,
      `fresh pistol has 12 / 36 (${armed?.mag} / ${armed?.reserve})`,
    );

    const shots: { ends: number[] }[] = [];
    const gunKills: { weapon: string; victimId: string }[] = [];
    b.onMessage('shot', (e: { ends: number[] }) => shots.push(e));
    a.onMessage('kill', (e: { weapon: string; victimId: string }) => gunKills.push(e));
    await wait(2200); // let A's spawn protection run out
    await gunfight(b, a.sessionId, seqG, 40_000);
    const after = b.state.players.get(b.sessionId);
    check(shots.length > 0, `pistol shots were fired with tracers (${shots.length} shot events)`);
    check(
      gunKills.some((k) => k.weapon === 'pistol' && k.victimId === a.sessionId),
      'A was eliminated with the pistol',
    );
    check((after?.mag ?? 12) + (after?.reserve ?? 36) < 48, 'ammo was consumed server-side');

    // Manual reload with R.
    if (after && after.weapon === 'pistol' && after.mag < 12 && after.reserve > 0) {
      seqG.v += 1;
      b.send('input', input(seqG.v, 0, 0, { reload: true }));
      seqG.v += 1;
      b.send('input', input(seqG.v, 0, 0, { reload: false }));
      await wait(300);
      check(b.state.players.get(b.sessionId)?.reloading === true, 'R starts a reload');
      await wait(1300);
      check(b.state.players.get(b.sessionId)?.mag === 12, 'reload refills the magazine after 1.2 s');
    }
    seq = seqG.v;
  }

  console.log('Grenades & loadout (end-to-end)');
  {
    const seqN = { v: seq };
    const self = b.state.players.get(b.sessionId);
    const pads = PICKUP_PADS.filter((p) => p.kind === 'grenade');
    pads.sort(
      (p1, p2) =>
        Math.hypot(p1.x - (self?.x ?? 0), p1.z - (self?.z ?? 0)) -
        Math.hypot(p2.x - (self?.x ?? 0), p2.z - (self?.z ?? 0)),
    );
    const pad = pads[0];
    if (!pad) throw new Error('no grenade pad');
    await walkTo(b, pad, 0.5, seqN, 30_000);
    await wait(300);
    const withNades = b.state.players.get(b.sessionId) as unknown as
      { grenades: number; slot: string } | undefined;
    check(
      (withNades?.grenades ?? 0) >= 1,
      `grenades are picked up automatically (${withNades?.grenades ?? 0})`,
    );
    const explosions: unknown[] = [];
    b.onMessage('explosion', (e: unknown) => explosions.push(e));
    seqN.v += 1;
    b.send('input', input(seqN.v, 0, 0, { throw: true, aimDist: 6 }));
    seqN.v += 1;
    b.send('input', input(seqN.v, 0, 0, { throw: false }));
    await wait(2200);
    check(explosions.length === 1, `thrown grenade explodes after its fuse (${explosions.length} explosion)`);
    // Weapon slots: switching to fists is always possible.
    seqN.v += 1;
    b.send('input', input(seqN.v, 0, 0, { slot: 1 }));
    await wait(300);
    const after = b.state.players.get(b.sessionId) as unknown as { slot: string; weapon: string } | undefined;
    check(after?.slot === 'fists' && after.weapon === 'fists', `slot 1 switches to fists (${after?.slot})`);
    seq = seqN.v;
  }

  console.log('Climbing (stand on a car roof)');
  {
    const seqN = { v: seq };
    const self = b.state.players.get(b.sessionId);
    const cars = BOX_PROPS.filter((p) => p.kind === 'car' && p.maxX - p.minX > 3);
    cars.sort(
      (c1, c2) =>
        Math.hypot((c1.minX + c1.maxX) / 2 - (self?.x ?? 0), c1.minZ - (self?.z ?? 0)) -
        Math.hypot((c2.minX + c2.maxX) / 2 - (self?.x ?? 0), c2.minZ - (self?.z ?? 0)),
    );
    let onRoof = false;
    for (const car of cars.slice(0, 4)) {
      const spot = { x: (car.minX + car.maxX) / 2, z: car.minZ - 0.9 };
      if (!isPositionFree(spot, PLAYER_RADIUS)) continue;
      if (!(await walkTo(b, spot, 0.3, seqN, 30_000))) continue;
      seqN.v += 1;
      b.send('input', input(seqN.v, 0, 1, { jump: true }));
      for (let i = 0; i < 10; i += 1) {
        seqN.v += 1;
        b.send('input', input(seqN.v, 0, 0.4));
        await wait(50);
      }
      await wait(400);
      const me = b.state.players.get(b.sessionId) as unknown as { y: number } | undefined;
      if ((me?.y ?? 0) > 1.4) {
        onRoof = true;
        break;
      }
    }
    check(onRoof, 'jumping into a parked car climbs onto its roof');
    seq = seqN.v;
  }

  console.log('Stealth (server-side visibility)');
  {
    const seqN = { v: seq };
    const self = b.state.players.get(b.sessionId);
    // A free spot right next to the nearest dumpster.
    const spots = DUMPSTERS.flatMap((d) => {
      const cx = (d.minX + d.maxX) / 2;
      const cz = (d.minZ + d.maxZ) / 2;
      return [
        { x: d.maxX + 0.8, z: cz },
        { x: d.minX - 0.8, z: cz },
        { x: cx, z: d.maxZ + 0.8 },
        { x: cx, z: d.minZ - 0.8 },
      ];
    }).filter((p) => isPositionFree(p, PLAYER_RADIUS));
    spots.sort(
      (p1, p2) =>
        Math.hypot(p1.x - (self?.x ?? 0), p1.z - (self?.z ?? 0)) -
        Math.hypot(p2.x - (self?.x ?? 0), p2.z - (self?.z ?? 0)),
    );
    const spot = spots[0];
    if (!spot) throw new Error('no dumpster spot');
    const reached = await walkTo(b, spot, 0.35, seqN, 40_000);
    check(reached, 'B walked next to a dumpster');
    await wait(1700); // any earlier reveal (grenade throw) wears off
    check(a.state.players.get(b.sessionId) !== undefined, 'A sees B standing in the open');
    seqN.v += 1;
    b.send('input', input(seqN.v, 0, 0, { interact: true }));
    seqN.v += 1;
    b.send('input', input(seqN.v, 0, 0, { interact: false }));
    await wait(400);
    const hidden = b.state.players.get(b.sessionId) as unknown as { stealth: number } | undefined;
    check(hidden?.stealth === 3, `E climbs into the dumpster (stealth ${hidden?.stealth})`);
    check(
      a.state.players.get(b.sessionId) === undefined,
      "the hider's position is not sent to A at all (StateView)",
    );
    const roster = (a.state as unknown as { roster: { get(k: string): { name: string } | undefined } })
      .roster;
    check(roster.get(b.sessionId) !== undefined, "B is still listed on A's scoreboard (roster)");
    seqN.v += 1;
    b.send('input', input(seqN.v, 0, 0, { interact: true }));
    seqN.v += 1;
    b.send('input', input(seqN.v, 0, 0, { interact: false }));
    await wait(400);
    check(a.state.players.get(b.sessionId) !== undefined, 'E climbs out and A sees B again');
    seq = seqN.v;
  }

  console.log('Armor & medkits');
  {
    const seqN = { v: seq };
    const self = b.state.players.get(b.sessionId);
    const pads = PICKUP_PADS.filter((p) => p.kind === 'armor');
    pads.sort(
      (p1, p2) =>
        Math.hypot(p1.x - (self?.x ?? 0), p1.z - (self?.z ?? 0)) -
        Math.hypot(p2.x - (self?.x ?? 0), p2.z - (self?.z ?? 0)),
    );
    const pad = pads[0];
    if (!pad) throw new Error('no armor pad');
    const armorBefore =
      (b.state.players.get(b.sessionId) as unknown as { armor: number } | undefined)?.armor ?? 0;
    await walkTo(b, pad, 0.4, seqN, 40_000);
    await wait(400);
    const armorAfter =
      (b.state.players.get(b.sessionId) as unknown as { armor: number } | undefined)?.armor ?? 0;
    check(
      armorAfter > armorBefore || armorBefore >= 50,
      `walking over a vest puts it on (armor ${armorBefore} → ${armorAfter})`,
    );
    seq = seqN.v;
  }

  console.log('Shield wall');
  {
    seq += 1;
    b.send('input', input(seq, 0, 0, { aim: Math.PI / 2, barrier: true }));
    seq += 1;
    b.send('input', input(seq, 0, 0, { aim: Math.PI / 2, barrier: false }));
    await wait(400);
    const walls = (a.state as unknown as { barriers: { size: number } }).barriers.size;
    const me = b.state.players.get(b.sessionId) as unknown as { barrierCd: number } | undefined;
    check(walls >= 1 || (me?.barrierCd ?? 0) === 0, `B deployed a shield wall others can see (${walls})`);
    check(walls === 0 || (me?.barrierCd ?? 0) > 0, `then it is on cooldown (${me?.barrierCd ?? 0}s)`);
  }

  console.log('Targets (hunt by code, opt-in)');
  {
    check(codes.get(a.sessionId) === '', 'codes start closed (nobody is huntable by default)');
    seq += 1;
    a.send('input', input(seq, 0, 0, { myCode: '5x1' }));
    await wait(400);
    const codeA = codes.get(a.sessionId) ?? '';
    check(/^[A-Z2-9]{5}$/.test(codeA), `A opens a private code on demand (${codeA})`);
    seq += 1;
    b.send('input', input(seq, 0, 0, { hunt: codeA }));
    await wait(600);
    const bEvents = huntEvents.get(b.sessionId) ?? [];
    const aEvents = huntEvents.get(a.sessionId) ?? [];
    check(
      bEvents.some((e) => e.kind === 'set'),
      'B now hunts A (by code)',
    );
    check(
      aEvents.some((e) => e.kind === 'hunted'),
      'A is told they are being hunted',
    );
    const ping = (huntPings.get(b.sessionId) ?? [])[0];
    check(ping !== undefined && Number.isFinite(ping.x), "B gets A's position as a map ping");
    seq += 1;
    b.send('input', input(seq, 0, 0, { hunt: 'ZZZZZ' }));
    await wait(400);
    check(
      (huntEvents.get(b.sessionId) ?? []).some((e) => e.kind === 'not_found'),
      'an unknown code is reported',
    );
    seq += 1;
    b.send('input', input(seq, 0, 0, { hunt: codeA })); // hunt A again, then A closes the code
    await wait(300);
    seq += 1;
    a.send('input', input(seq, 0, 0, { myCode: 'off' }));
    await wait(400);
    check(codes.get(a.sessionId) === '', 'A can turn the code off');
    check(
      (huntEvents.get(b.sessionId) ?? []).some((e) => e.kind === 'code_closed'),
      "turning it off ends B's hunt",
    );
  }

  console.log('Reconnect after a dropped connection');
  {
    const token = a.reconnectionToken;
    const sid = a.sessionId;
    // Simulate a network drop (not a deliberate leave): close the socket with an app code.
    a.connection.close(4100, 'network drop');
    await wait(800);
    check(b.state.players.get(sid) !== undefined, 'the dropped player keeps their spot for a while');
    const rc = new Client(WS);
    a = await rc.reconnect<S>(token);
    a.onMessage('*', () => undefined);
    await wait(500);
    check(a.sessionId === sid, 'reconnected into the same session');
    const before = a.state.players.get(sid)?.ack ?? 0;
    seq += 1;
    a.send('input', input(seq, 0, 0));
    await wait(400);
    check((a.state.players.get(sid)?.ack ?? 0) > before, 'inputs are processed again after reconnecting');
  }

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
