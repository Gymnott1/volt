# Volt District (codename: street-arena) — rules for working in this repo

The source of truth is [docs/GAME_SPEC.md](docs/GAME_SPEC.md). Follow its stack, layout, numbers,
security rules and DB schema exactly. If something there looks unclear or wrong, **ask before changing it**.

## Non-negotiable rules

1. **Server-authoritative.** The server (Colyseus `ArenaRoom`, 20 Hz fixed tick) owns movement,
   collision, hits, line of sight, ammo, cooldowns, reloads, pickups, coins, points, deaths and all
   DB writes. The client only renders, predicts its own movement and plays effects.
2. **Inputs only from the client.** The only gameplay message is
   `input { seq, moveX, moveZ, aim, attack, interact, reload }`. Never add a message that carries
   positions, hits, damage, scores, ammo or pickup claims.
3. **zod on every boundary.** Every room message and every HTTP body/query is parsed with a zod schema
   from `packages/shared/src/protocol.ts`. Invalid → drop (and count toward disconnect). Unknown
   message types are ignored.
4. **Shared constants live in `packages/shared`.** Tick rate, speeds, HP, limits → `constants.ts`;
   weapon balance → `weapons.ts`; collision boxes/circles, spawns, pads → `map.ts`; vectors,
   collision and raycasts → `math.ts`. Never duplicate a gameplay number in client or server code.
5. **Asset licenses (policy in `CREDITS.md`).** Allowed: **CC0**, **CC-BY** (credited in `CREDITS.md`
   and the in-game Credits screen) and **Mixamo** characters/animations (OK inside the game; raw
   files are never redistributed, so `public/assets/raw/` is gitignored and stripped from builds).
   Not allowed: CC-BY-NC, CC-BY-ND, "editorial only", ripped game assets, anything with an unclear
   license. **No real car brands**: no logos, badges or brand names; vehicles get fictional names.
   Never copy assets, names or characters from existing games. Realistic assets go through
   `npm run assets` (docs/ASSET_SHORTLIST.md); the loader uses them when the manifest lists them
   and falls back to the Kenney/Quaternius models otherwise. Collision boxes in `map.ts` never change
   for visuals. Render budget: < 200 draw calls, < 1.5M triangles, < 400 MB textures
   (`render/budget.ts`, checked by the browser smoke); instance repeated models
   (`render/placement.ts`), merge character parts. Preview models at
   http://localhost:5173/asset-preview.html (dev only).
6. **Anti-cheat table (spec §6) is fully implemented and unit-tested.** Rate limit 30 inputs/s
   with a burst of 45; 3 violations in 10 s → disconnect + `CheatFlag`. JWT checked in `onAuth`;
   player id comes from the token only. Max 3 connections per IP. helmet, express-rate-limit, strict CORS.

## Code standards

- TypeScript `strict` everywhere. No `any`, no `@ts-ignore`, no non-null assertions to paper over bugs.
- Small focused modules. Game logic in `apps/server/src/systems/*` stays as pure functions of state and
  is unit-tested with Vitest. That covers movement, collision, combat, armor, the points drop and the rate limiter.
- UI text is set with `textContent` / DOM APIs. **Never `innerHTML`** with user-controlled text.
- Database access goes through Prisma only. **No raw SQL strings** (`$queryRaw`/`$executeRaw` are banned).
- DB writes are batched and async. They must never block the tick.
- Secrets live in `.env` (gitignored). Only `.env.example` with placeholders is committed. **Never commit `.env`.**
- No debug UI or `console.log` noise in production builds (gate dev-only code on `import.meta.env.DEV`).

## Layout

```
packages/shared/src/   constants.ts weapons.ts map.ts protocol.ts math.ts
apps/server/src/       index.ts http/ rooms/ArenaRoom.ts schema/ systems/ db/
apps/server/prisma/    schema.prisma
apps/client/src/       main.ts net/ render/ input/ ui/ audio/
apps/client/public/assets/   .glb models, audio (loader falls back to procedural placeholders)
```

## Commands

```
npm install
npm run dev          # server (:2567) + client (:5173)
npm run typecheck    # tsc --noEmit across workspaces
npm run lint         # eslint
npm test             # vitest (DB integration test runs when .env has DATABASE_URL)
npm run test:perf    # tick benchmark, run in isolation
npm run db:migrate   # prisma migrate dev (needs .env)
npm run build        # production builds
npm run smoke -- http://localhost:2568      # e2e vs a server started with DISABLE_BOTS=true PORT=2568
npm run smoke:bots                          # bots vs the normal dev server
npm run smoke:browser -- <screenshot-dir>   # headless Chrome, fails on console errors
```

Before every commit, run typecheck, lint, tests **and the browser smoke test** (unit tests don't catch
client boot errors) and make them pass.

## Implementation decisions (where the spec leaves room)

- Inputs are sent at a fixed **20 Hz** (under the 30/s cap). The server queues them and applies at most
  one per tick with its own fixed `dt = 1/20 s`, so sending more inputs can never make a player faster.
- Weapons are picked up with **E**. Coins, armor vests and medkits are picked up automatically on touch.
  All pickups are validated by server distance.
- Death drop = `floor(points * 0.5)`, paid out as gold (5) first, then silver (1).
- Colyseus 0.16 (`@colyseus/core` + `@colyseus/ws-transport`, client `colyseus.js` 0.16), Prisma 6, TypeScript 5.9.
- Ping is estimated client-side from input acks (no ping message). Lag compensation uses server-side
  WebSocket ping frames (protocol level), so the client still sends inputs only.
- Death drops above 150 gold coins are capped (excess value leaves play) to bound room state.
- One server process: rooms are in memory (no Redis presence in v1).
- v1.1 (see spec §12): jump / sprint / roll live in shared `mover.ts` (server + prediction);
  loadout = fists + melee + gun + grenades; grenades are server entities (landing + blast decided
  server-side). Characters share one animation file (`models/animations/humanoid.glb`).
- v1.2 (see spec §13): extra intents `crouch`, `barrier`/`dome`, `hunt`, `track` (still inside the one
  `input` message). `players` is filtered per client with a StateView — apply the tag with
  `view()(ArenaState.prototype, 'players')` (`defineTypes` ignores `view: true`). Private server events
  (`you`, `hunt`, `huntPing`) carry a `to` field and go to that client only. UI controls come from
  `apps/client/src/ui/components` (no native select / checkbox / range / date inputs).
