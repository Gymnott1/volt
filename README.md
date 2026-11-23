# Volt District

> Codename `street-arena` (package names, database name) — the player-facing name is **Volt District**.

A fast, browser-based 3D online street brawler. Open the link, type a name, fight. Grab coins and
weapons, knock out other players, and climb the leaderboard. When you die you drop half your points.

- **Play anywhere:** keyboard & mouse, gamepad or touch (twin sticks), on any screen in landscape.
  Press **H** in game (or the **?** button) for every control on your device; key prompts at the
  bottom of the screen teach the basics.
- **Controls (keyboard):** WASD move · Shift sprint · Space jump · V / right click dodge roll ·
  C crouch / sneak · mouse aim · left click attack · F grenade · B shield (tap = wall, hold = 360°
  dome) · 1/2/3 or Q switch fists / melee / gun · E pick up / hide in a dumpster · G drop ·
  R reload · right-drag or Z/X look around · wheel zoom · M big map · J targets · N connection ·
  Tab scoreboard · Esc menu.
- **Features:** climbing (stand on cars, crates and dumpsters; stairs up to a roof deck), camera
  modes (top-down, over the shoulder, first person — T), character picker, hiding (hedges,
  crouch-sneaking, dumpsters — hidden players are never sent to other clients), shared day / night cycle, shield walls and domes, hunt-by-code bounties, the golden
  tracker (live route to any player), an aerial minimap, invite links, auto-reconnect and a
  connection monitor. Rated 15+ (one international age gate).
- **Server-authoritative:** the browser sends only inputs. The server decides movement, hits, ammo,
  pickups, points and every database write.
- **Stack:** TypeScript everywhere, with Vite + Three.js on the client, Colyseus 0.16 + Express on the server, and Prisma +
  PostgreSQL for persistence.
- **Spec:** [docs/GAME_SPEC.md](docs/GAME_SPEC.md) is the source of truth. [CLAUDE.md](CLAUDE.md) holds the working rules.

---

## Local setup

Requirements: **Node 22+** (24 recommended) and **PostgreSQL 14+** running locally.

```bash
npm install
cp .env.example .env              # then edit DATABASE_URL (and JWT_SECRET)
npm run db:migrate                # creates the tables (prisma migrate dev)
npm run dev                       # server on :2567, client on :5173
```

Open http://localhost:5173. Open a second tab or browser to play against yourself. Bots fill the room
up to 6 players while there are fewer than 6 humans.

`DATABASE_URL` examples:

```bash
# password auth
DATABASE_URL="postgresql://USER:PASSWORD@localhost:5432/street_arena?schema=public"
# local peer auth over the unix socket (no password)
DATABASE_URL="postgresql://USER@localhost/street_arena?host=/var/run/postgresql&schema=public"
```

Generate a JWT secret with `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Server (tsx watch) + client (Vite) with hot reload |
| `npm run build` | Production builds: server bundle (`apps/server/dist`) and static client (`apps/client/dist`) |
| `npm run typecheck` | `tsc --noEmit` across all workspaces |
| `npm run lint` / `npm run format` | ESLint (strict, bans `any`, `innerHTML` and raw SQL) / Prettier |
| `npm test` | Vitest unit + integration tests. The DB test runs when `.env` has a `DATABASE_URL`. |
| `npm run test:perf` | Tick benchmark: 24 humans + 6 bots, run in isolation |
| `npm run db:migrate` | `prisma migrate dev` (local development) |
| `npm run db:deploy` | `prisma migrate deploy` (production) |
| `npm run smoke [url]` | Headless end-to-end test: auth, prediction, a full fight, guns, anti-cheat. Run it against a server started with `DISABLE_BOTS=true` so bots don't interfere. |
| `npm run smoke:bots [url]` | Checks that bots fill the room, move and score |
| `npm run smoke:browser [dir]` | Two headless Chrome tabs play the game, take screenshots and fail on console errors |
| `npm run smoke:mobile [dir]` | Phone + tablet (touch) in headless Chrome; checks the landscape prompt and touch controls |
| `npm run db:clean-test [-- --yes]` | Lists (or deletes) the accounts created by the automated tests from a local database |
| `npm run reports [-- --kind cheat\|--all\|--close <ref>]` | Reads player reports (bugs, cheaters, ideas) from the database; mark them seen / closed |
| `npm run assets [-- --only vehicles\|characters\|props] [--dry-run]` | Realistic asset pipeline: `public/assets/raw/` → optimised LOD files + `manifest.json`, with a license check and a budget report ([docs/ASSET_SHORTLIST.md](docs/ASSET_SHORTLIST.md)) |
| `npx tsx scripts/visual-shots.ts <dir> [low\|medium\|high]` | Fixed-camera screenshots + render stats (day / night cars, street, character picker). `GPU=1` uses this machine's GPU for real FPS. |

Example deterministic smoke run:

```bash
PORT=2568 DISABLE_BOTS=true npx tsx --env-file=.env apps/server/src/index.ts &
npm run smoke -- http://localhost:2568
```

## Project layout

```
packages/shared/src/   constants, weapons (balance), map (collision + spawns), math, collision/LOS,
                       movement (shared by server + client prediction), nav-grid (A*), protocol (zod)
apps/server/src/       index.ts (bootstrap), http/ (auth, leaderboard, health), rooms/ArenaRoom.ts,
                       schema/ (Colyseus state), sim/World.ts, systems/ (movement, combat, coins,
                       pickups, bots, anticheat, rtt), db/ (Prisma client, batched stats writer)
apps/server/prisma/    schema.prisma + migrations
apps/client/src/       main.ts, game/ (session, feedback), net/ (API, connection, prediction,
                       interpolation), render/ (scene, camera, map, characters, coins, items,
                       effects, cutaway), input/, ui/ (menu, HUD, death screen, settings), audio/
scripts/               smoke tests
```

## Security model (spec §6)

| Threat | Defense in this codebase |
|---|---|
| Speed hack / teleport | The client sends intent only. The server clamps and normalizes it, applies its own fixed dt, and processes at most one input per tick (plus 2 catch-up credits). |
| Fake hits | Server checks cooldown, range, arc and line of sight against `map.ts` before any damage |
| Rapid fire / ammo | Magazine, reserve, reload timers and cooldowns are tracked on the server only |
| Fake pickups | Pickups only happen when the server sees the player within reach of a server-owned entity |
| Flooding | Token bucket: 30 msgs/s, burst 45. 3 violations in 10 s → disconnect + `CheatFlag`. |
| Malformed payloads | Strict zod schemas. Invalid messages are dropped; 5 in 10 s → disconnect + `CheatFlag`. Unknown message types are ignored. |
| Spoofed identity | Signed JWT verified in `onAuth`. The player id comes from the token only. |
| Name abuse / XSS | 3–16 chars of `[A-Za-z0-9_ ]` plus a profanity filter. UI uses `textContent` only (lint-enforced, plus a test). |
| Bot farms / DoS | Max 3 connections per IP (proxy-aware), `express-rate-limit`, `helmet`, strict CORS (API + matchmaking), 4 KB WebSocket frames |
| SQL injection | Prisma only. Raw SQL methods are lint-banned. |
| Stat tampering | DB writes are server-only, batched and async (never on the tick) |
| Anomalies | `CheatFlag` rows for rate limits, invalid-message floods and > 10 kills / 30 s |

Lag compensation (stretch goal) is in: the server measures each player's RTT with WebSocket ping
frames, so no extra client message is needed. Hitscan checks rewind targets by that RTT, capped at 150 ms.

## Assets

The game uses real **CC0** models: 9 animated street characters, guns, melee weapons, grenades and a medkit from Quaternius,
plus cars, buildings, street furniture and crates from Kenney. They live in `apps/client/public/assets/models/`,
with every pack listed in [CREDITS.md](CREDITS.md). Sounds are synthesised in code.

How models are used:

- **Discovery:** files are found at build time (`virtual:asset-list`), and each folder is a pool:
  `characters/`, `cars/`, `buildings/` and `buildings-low/`. Dropping in more CC0 `.glb` files of
  the same kind adds variety automatically.
- **Fitting:** every model is fitted to the collision footprint defined in `packages/shared/src/map.ts`.
  What you see matches what blocks movement and bullets.
- **Draw calls:** repeated models are instanced and merged per material, about 1 draw call per model
  type. Each character's color parts are merged into one skinned mesh, so 1 draw call per player.
- **Building detail:** buildings tile each block, with detailed facades facing the street and
  low-detail blocks behind.
- **Fallback:** a missing file falls back to the procedural low-poly version, so nothing ever breaks.
- **Sounds:** to use recorded sounds, add CC0 files as `apps/client/public/assets/audio/<name>.ogg` (or
  `.mp3`/`.wav`). Names: `punch`, `swing`, `swing_light`, `pistol`, `shotgun`, `reload`, `empty`,
  `coin`, `pickup`, `death`, `impact`, `kill_confirm`, `click`, `ambient`.

**Realistic assets (optional):** CC0 / CC-BY / Mixamo files downloaded by hand go in
`apps/client/public/assets/raw/` (gitignored, never shipped) and `npm run assets` turns them into
`public/assets/optimized/` + `manifest.json`. The loader then swaps them in for the matching
Kenney / Quaternius models (vehicles, characters with a shared Mixamo clip set, street props),
fitted to the same collision boxes. Anything not listed keeps the base model. What to download,
filters and export settings: [docs/ASSET_SHORTLIST.md](docs/ASSET_SHORTLIST.md). License rules:
[CREDITS.md](CREDITS.md#license-policy). The in-game **Credits** screen lists them.

**Graphics presets:** Settings → Graphics (Low / Medium / High) switches model LOD, shadow-map
resolution, bloom, render scale, car reflections and ground detail. First run picks Low for touch
devices and integrated GPUs; if a session runs below ~26 FPS it switches to Low once and says so.
Budget: < 200 draw calls, < 1.5M triangles, < 400 MB textures (`render/budget.ts`, enforced by the
browser smoke). Dev builds show an FPS / draw-call / triangle / texture overlay (F3 toggles it).

**Dev tool:** with `npm run dev` running, open http://localhost:5173/asset-preview.html to see every
model with axes, or `?mode=characters` to see the in-game characters holding each weapon. Neither
page is part of the production build.

---

## Deploying

The production setup has three parts:

1. **Game server**: one Docker container (Express + Colyseus) on Fly.io, Railway or Render, with HTTPS/WSS.
2. **Database**: managed Postgres (Neon, Supabase or Railway Postgres).
3. **Client**: a static build (`apps/client/dist`) on Netlify, Vercel or Cloudflare Pages.

### Production environment

See [`.env.production.example`](.env.production.example).

| Variable | Where | Notes |
|---|---|---|
| `DATABASE_URL` | server (secret) | Managed Postgres URL. Add `sslmode=require` for most providers. |
| `JWT_SECRET` | server (secret) | 48+ random bytes. Rotating it logs every guest out, but their stats stay. |
| `CLIENT_ORIGIN` | server | Exact client origin(s), comma-separated, e.g. `https://streetarena.example` |
| `TRUST_PROXY` | server | `1` behind the Fly / Railway / Render edge proxy. This makes per-IP limits use the real client IP. |
| `PORT` | server | `2567` (or what your platform injects) |
| `VITE_SERVER_URL` | client build | Public HTTPS origin of the server, e.g. `https://street-arena.fly.dev`. The client derives `wss://` from it. |

### Option A: Fly.io + Neon (or Supabase)

```bash
# 1. Database: create a Neon/Supabase project and copy its connection string.
# 2. Server
fly launch --no-deploy --copy-config        # uses ./fly.toml; pick an app name + region
fly secrets set DATABASE_URL="postgresql://…?sslmode=require" \
                JWT_SECRET="$(node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))")" \
                CLIENT_ORIGIN="https://your-client.netlify.app"
fly deploy                                  # builds apps/server/Dockerfile and runs `prisma migrate deploy` as the release command
fly scale count 1                           # rooms are in-memory: run exactly one machine
curl https://<app>.fly.dev/health
```

### Option B: Railway (server + Postgres in one project)

1. Create a project, then add a **PostgreSQL** service.
2. Add a service from this repo. Railway reads [`railway.json`](railway.json): it builds the Dockerfile, runs
   `prisma migrate deploy` before each deploy and health-checks `/health`.
3. Set the variables: `DATABASE_URL=${{Postgres.DATABASE_URL}}`, `JWT_SECRET`, `CLIENT_ORIGIN`, `TRUST_PROXY=1`.
4. Generate a public domain for the service. That domain is your `VITE_SERVER_URL`.

### Client (Netlify, Vercel or Cloudflare Pages)

- **Build command:** `npm ci && npm run build -w @street-arena/client`
- **Output directory:** `apps/client/dist`
- **Environment:** `VITE_SERVER_URL=https://<your-server-domain>`

[`netlify.toml`](netlify.toml) is ready to use. After the client is live, put its exact origin in the server's
`CLIENT_ORIGIN` and redeploy the server.

### Running the Docker image yourself

```bash
docker build -f apps/server/Dockerfile -t street-arena-server .
docker run -p 2567:2567 -e DATABASE_URL=… -e JWT_SECRET=… -e CLIENT_ORIGIN=… \
           -e TRUST_PROXY=1 -e RUN_MIGRATIONS=true street-arena-server
```

`RUN_MIGRATIONS=true` runs `prisma migrate deploy` on boot. Use it when your platform has no release step.

### Monitoring and scaling

- `GET /health` returns `{ ok, uptime, rooms, players }`. Point uptime checks at it.
- Every 60 s the server logs a JSON `status` line with room count, player count and worst tick time. A tick over 15 ms logs `slow tick`.
- **One server instance.** Rooms are in memory; each holds 24 humans, and new rooms are created automatically when full.
  Scaling past one process needs Colyseus' Redis presence/driver, which is not part of v1.
# volt
