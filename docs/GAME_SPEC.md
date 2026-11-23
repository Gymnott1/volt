# STREET ARENA — Game Design & Technical Spec (v1)

> Working title: **Street Arena** (rename freely). **Released name: Volt District** (codename `street-arena`).
> A 3D, browser-based, online multiplayer street brawler. Players spawn in a low-poly city block, collect coins, grab weapons, fight, and climb the leaderboard. The loser drops their points and respawns.
>
> **Target:** playable, polished, and live online within 7 days, built by one developer.
> **Inspiration:** classic 3D street brawlers (melee combos + weapon pickups), rebuilt as a fast online ".io-style" arena. Use only original names, characters and art, and never copy assets from other games.

---

## 1. Pillars

1. **Jump in fast.** Open the link, type a name, and be fighting within 5 seconds. No downloads or sign-up.
2. **Readable, punchy combat.** Every hit should feel good: animation, hit-flash, sound, camera shake, damage numbers.
3. **Fair.** The server decides everything. Cheating from the browser console gives no advantage.
4. **Professional finish.** Main menu, loading screen, HUD, kill feed, death screen, settings, leaderboard. No placeholder look.

---

## 2. Core Gameplay Loop

```
Join → spawn (fists) → grab coins & weapons → fight → kill: +points / die: drop 50% points + weapon → respawn in 3s → repeat
```

### 2.1 Player
| Stat | Value |
|---|---|
| Health (HP) | 100 |
| Armor | 0–50 (absorbs 60% of incoming damage until depleted) |
| Move speed | 6.0 m/s (4.5 m/s while attacking/reloading) |
| Collision radius | 0.45 m |
| Respawn delay | 3 s |
| Spawn protection | 2 s (ends early if the player attacks) |

### 2.2 Points & Coins
| Event | Effect |
|---|---|
| Pick up silver coin | +1 point |
| Pick up gold coin | +5 points |
| Kill a player | +10 points bonus (direct) |
| Die | Lose **50%** of points. They drop as coins at the death spot (gold first, then silver), so whoever fights over them gets them. |
| Coin spawning | Server keeps ~60 coins on the map, respawning at random valid spawn points every 2 s if below target |
| Dropped coins | Despawn after 30 s |

### 2.3 Weapons (v1)
| Weapon | Type | Damage | Range | Cooldown | Ammo | Notes |
|---|---|---|---|---|---|---|
| Fists | Melee | 10 | 1.4 m | 0.40 s | ∞ | 3-hit combo: 3rd hit deals 18 and knocks back 1.5 m |
| Baseball Bat | Melee | 22 | 1.9 m | 0.70 s | ∞ (12 swings durability) | 90° frontal arc |
| Knife | Melee | 16 | 1.5 m | 0.35 s | ∞ (20 swings durability) | Fast |
| Pistol | Hitscan | 18 | 30 m | 0.30 s | 12 / mag, 36 reserve | 1.2 s reload |
| Shotgun | Hitscan ×6 pellets | 9 per pellet | 12 m (falloff after 6 m) | 0.90 s | 6 / mag, 12 reserve | 2.0 s reload, 12° spread |

- A player holds **one weapon** + fists. Picking up a new weapon drops the current one.
- Weapons spawn at fixed **weapon spawn pads** (respawn 20 s after pickup).
- On death, the held weapon drops at the death spot.
- All numbers live in `packages/shared/src/weapons.ts` so balancing is one file.

### 2.4 Pickups
| Pickup | Effect | Respawn |
|---|---|---|
| Armor vest | +25 armor (max 50) | 25 s |
| Medkit | +40 HP (max 100) | 25 s |

### 2.5 Cars (v1 = NOT drivable)
- Cars are **static props**: parked along the street, used as **cover**.
- They **block movement and bullets** (server collision boxes).
- Driving and destructible cars are **v2 features**.

---

## 3. World & Camera

- **Map:** one city block, ~80 × 80 m. Buildings form the outer boundary. It has a main street, two alleys, a small plaza, parked cars, crates and dumpsters as cover.
- **Collision geometry** is a list of axis-aligned boxes + circles defined **once** in `packages/shared/src/map.ts`. The server uses it for collision and line-of-sight, and the client uses it to place 3D models. One source of truth.
- **Camera:** fixed angled third-person / isometric (≈55° pitch, ~14 m distance), smoothly following the player. No free orbit in v1.
- **Controls (desktop):** WASD move · mouse aim · left click attack/shoot · R reload · E pick up · Tab scoreboard · Esc menu.
- **Mobile:** show a "Desktop recommended" notice in v1. Touch controls come in v2.

---

## 4. Art, Audio & Feel ("professional" checklist)

- **Style:** consistent **low-poly** look. Use ONE asset family for consistency:
  - Characters / animations: Quaternius (CC0) — idle, run, punch, swing, shoot, hit, death.
  - City, cars, props, weapons: Kenney (CC0) city / car / weapon kits.
  - Keep a `CREDITS.md` listing every pack and its license.
  - *Amended in v1.3 (§14):* licenses widened to CC0 + CC-BY (credited) + Mixamo, with an optional
    realistic asset set (pipeline + manifest) that replaces the low-poly models when present.
- **Lighting:** one directional light with soft shadows (only it casts shadows) + hemisphere light. Light fog for depth.
- **Juice:** hit-flash on the damaged character, floating damage numbers, small camera shake on hits taken, muzzle flash + tracer for guns, a particle burst on death, coins spin & bob, and a pickup "pop" scale animation.
- **Audio:** punch, swing, gunshot, reload, coin pickup, death, UI click; ambient city loop. Master + SFX volume sliders.
- **UI screens:**
  1. Loading screen with progress bar (asset preloading).
  2. Main menu: name input, Play button, all-time leaderboard, controls, settings.
  3. HUD: HP bar, armor bar, current weapon + ammo, points, kill feed (top-right), live top-5 leaderboard, ping indicator.
  4. Death screen: "Eliminated by <name> with <weapon>", points lost, respawn countdown.
  5. Settings: volume, graphics quality (shadows on/off, pixel ratio), camera shake on/off.
- **Performance budget:** 60 FPS on a mid-range laptop, ≥30 FPS on a weak laptop. Reuse geometries/materials, instanced meshes for coins, < 150 draw calls.

---

## 5. Technical Architecture

```
┌────────────── Browser ──────────────┐        ┌──────────────── Server (Node) ────────────────┐
│ Vite + TypeScript + Three.js        │  WS    │ Colyseus ArenaRoom (authoritative, 20 Hz tick)│
│  - input → sends INPUTS only        │ ─────► │  - movement, collision, combat, pickups       │
│  - renders interpolated state       │ ◄───── │  - coins/points, deaths, bots                 │
│  - predicts own movement            │ state  │ Express HTTP API (auth, leaderboard)          │
└─────────────────────────────────────┘        │ Prisma → PostgreSQL                           │
                                               └───────────────────────────────────────────────┘
```

### 5.1 Stack
| Layer | Choice |
|---|---|
| Language | TypeScript everywhere (strict mode) |
| Monorepo | npm workspaces |
| Client | Vite, Three.js (GLTFLoader, AnimationMixer), plain TS + HTML/CSS UI (no heavy UI framework needed) |
| Networking | Colyseus (server) + colyseus.js (client), `@colyseus/schema` state sync |
| Server HTTP | Express (same process as Colyseus) |
| Validation | zod for all HTTP bodies and room messages |
| Database | **PostgreSQL** (local in dev; managed Postgres in prod) via **Prisma** |
| Auth | Guest accounts + signed JWT (no passwords in v1) |
| Tests | Vitest for shared logic + server systems |
| Lint/format | ESLint + Prettier |

### 5.2 Repository Layout
```
street-arena/
├─ package.json              # workspaces
├─ .env.example
├─ CREDITS.md
├─ docs/GAME_SPEC.md         # this file
├─ packages/shared/src/
│   ├─ constants.ts          # tick rate, speeds, HP, limits
│   ├─ weapons.ts            # weapon definitions (single source of balance)
│   ├─ map.ts                # collision boxes, spawn points, pickup pads
│   ├─ protocol.ts           # message types + zod schemas
│   └─ math.ts               # vector, collision, raycast helpers (shared + tested)
├─ apps/server/
│   ├─ prisma/schema.prisma
│   └─ src/
│       ├─ index.ts          # Express + Colyseus bootstrap
│       ├─ http/             # auth.ts, leaderboard.ts, health.ts
│       ├─ rooms/ArenaRoom.ts
│       ├─ schema/           # Colyseus state classes
│       ├─ systems/          # movement.ts, combat.ts, pickups.ts, coins.ts, bots.ts, anticheat.ts
│       └─ db/               # prisma client, stats writer (batched)
└─ apps/client/
    ├─ index.html
    ├─ public/assets/        # .glb models, audio, textures
    └─ src/
        ├─ main.ts
        ├─ net/              # connection, interpolation, prediction
        ├─ render/           # scene, camera, characters, effects, map builder
        ├─ input/            # keyboard/mouse → input messages
        ├─ ui/               # menu, HUD, kill feed, death screen, settings
        └─ audio/
```

### 5.3 Networking Model
- **Server tick:** 20 Hz simulation (`setSimulationInterval`), state patches at 20 Hz.
- **Client → server:** only `input` messages, max 30/s:
  ```ts
  { seq: number, moveX: number, moveZ: number, aim: number, attack: boolean, interact: boolean, reload: boolean }
  ```
  The server clamps `moveX/moveZ` to [-1, 1], normalizes the vector, and uses **its own** delta time.
- **Server → client:** Colyseus state (players, coins, pickups, weapon drops) + events (`hit`, `kill`, `shot`) for effects.
- **Own player:** client-side prediction + reconciliation using `seq` (snap/smooth to the server position if error > 0.5 m).
- **Other players:** interpolation with a ~100 ms buffer.
- **Room size:** max 24 players per room. Rooms auto-create when full.

---

## 6. Security & Anti-Cheat (non-negotiable)

**Rule #1: the server is the only authority.** The client never sends positions, hits, damage, scores, ammo, or pickups. It sends intentions (inputs) only.

| Threat | Defense |
|---|---|
| Speed hack / teleport | Server computes movement from inputs with its own max speed and dt. Client positions are ignored. |
| Fake hits / damage | Server checks cooldown, range, arc and **line of sight against map geometry** before applying damage. |
| Rapid fire / infinite ammo | Fire rate, magazine, reserve and reload timers tracked server-side only. |
| Fake coin / weapon pickup | Pickup only if the server sees the player within radius of a server-owned entity. |
| Message flooding | Per-client rate limit (max 30 inputs/s, burst 45). Exceeding the limit 3 times in 10 s → disconnect + `CheatFlag` row. |
| Malformed payloads | Every message validated with zod. Invalid → dropped; repeated → disconnect. Unknown message types ignored. |
| Spoofed identity | Join requires a server-signed JWT checked in `onAuth`. Player id comes from the token, never from the client body. |
| Name abuse / XSS | Names: 3–16 chars, `[A-Za-z0-9_ ]`, basic profanity filter. All UI text rendered with `textContent`, never `innerHTML`. |
| Bot farms / DoS | Max 3 concurrent connections per IP, HTTP rate limiting (`express-rate-limit`), `helmet`, strict CORS to the game origin. |
| SQL injection | Prisma only, no raw string SQL. |
| Secrets leak | `DATABASE_URL`, `JWT_SECRET` in `.env` (gitignored); `.env.example` committed with placeholders. |
| Stat tampering | DB writes happen only on the server (on kill, death, leave), batched and async so they never block the tick. |

**Anomaly logging (for later bans):** record a `CheatFlag` when inputs exceed rate limits, invalid messages repeat, or kill rates are statistically absurd (e.g. > 10 kills / 30 s).

**Gun fairness (stretch, Friday):** basic lag compensation: keep 1 s of position history per player and rewind targets by the shooter's measured RTT (capped at 150 ms) for hitscan checks.

---

## 7. Database (PostgreSQL via Prisma)

Local dev uses your existing Postgres:
```
DATABASE_URL="postgresql://USER:PASSWORD@localhost:5432/street_arena?schema=public"
JWT_SECRET="change-me-to-a-long-random-string"
CLIENT_ORIGIN="http://localhost:5173"
PORT=2567
```

### 7.1 Schema
```prisma
model Player {
  id          String     @id @default(uuid())
  displayName String     @db.VarChar(16)
  createdAt   DateTime   @default(now())
  lastSeenAt  DateTime   @default(now())
  totalKills  Int        @default(0)
  totalDeaths Int        @default(0)
  totalCoins  Int        @default(0)
  bestScore   Int        @default(0)
  isBanned    Boolean    @default(false)
  sessions    Session[]
  kills       KillEvent[] @relation("killer")
  deaths      KillEvent[] @relation("victim")
  flags       CheatFlag[]
  @@index([bestScore])
}

model Session {
  id        String    @id @default(uuid())
  playerId  String
  player    Player    @relation(fields: [playerId], references: [id])
  roomId    String
  startedAt DateTime  @default(now())
  endedAt   DateTime?
  peakScore Int       @default(0)
  kills     Int       @default(0)
  deaths    Int       @default(0)
  @@index([playerId])
}

model KillEvent {
  id        String   @id @default(uuid())
  killerId  String
  victimId  String
  killer    Player   @relation("killer", fields: [killerId], references: [id])
  victim    Player   @relation("victim", fields: [victimId], references: [id])
  weapon    String   @db.VarChar(24)
  pointsTaken Int
  createdAt DateTime @default(now())
  @@index([createdAt])
}

model CheatFlag {
  id        String   @id @default(uuid())
  playerId  String
  player    Player   @relation(fields: [playerId], references: [id])
  type      String   @db.VarChar(32)
  details   Json
  createdAt DateTime @default(now())
}
```
Bots are not stored in the DB.

### 7.2 HTTP API
| Method | Path | Purpose |
|---|---|---|
| POST | `/api/guest` | `{ name }` → create/refresh guest `Player`, return `{ token, playerId, name }` |
| GET | `/api/leaderboard?period=all\|today` | Top 20 by best score (all-time) or by session peak (today); cached 30 s |
| GET | `/api/me` | Stats for the token owner |
| GET | `/health` | Liveness check for hosting |

The token is stored in `localStorage` so returning players keep their stats.

---

## 8. Bots (so the game never feels empty)

- When a room has fewer than **6 humans**, server-side bots fill it up to 6 total. They leave as humans join.
- Bot behavior (simple state machine): wander → go for nearest coin → pick up weapon if close → attack the nearest player in range → flee when HP < 25.
- Bots go through **the same systems** (movement, combat) as humans, so they can't cheat either.
- Bot names are prefixed with `[BOT]` so players know who's real.

---

## 9. Seven-Day Roadmap

| Day | Phase | Deliverable / acceptance criteria |
|---|---|---|
| **1** | Foundation | Monorepo, shared package, Prisma migrated on local Postgres, Express + Colyseus running, Vite client shows the 3D street block (placeholder boxes OK). Two tabs see each other's capsules move smoothly with prediction + interpolation. |
| **2** | World & economy | Real map from `map.ts` with CC0 models, collision vs buildings/cars, animated characters (idle/run), coins (instanced, spin), pickups, points, live top-5 HUD. |
| **3** | Combat | Fists combo, bat, knife, HP/armor, hit effects, death, dropping 50% points + weapon, respawn + spawn protection, kill feed, death screen. KillEvent + stats written to DB. |
| **4** | Guns & pickups | Pistol + shotgun (hitscan, LOS vs map/cars, ammo, reload), muzzle flash + tracers, weapon pads, armor vest, medkit, sounds. |
| **5** | Hardening & bots | Full anti-cheat table (section 6) implemented + tested, bots, guest auth + leaderboard API, main menu, settings, loading screen, perf pass. Stretch: lag compensation. |
| **6** | Deploy & playtest | Production build, deploy server (Fly.io / Railway / Render) + managed Postgres + static client host, HTTPS/WSS, playtest with 5–10 real people on real networks. |
| **7** | Polish & launch | Fix bugs from playtest, balance numbers, favicon/OG image/share link, `CREDITS.md`, launch posts. |

### Definition of Done (v1)
- [ ] Join from a link to playing in < 5 s on broadband.
- [ ] 24 players + bots stable at 20 Hz with no server tick > 15 ms.
- [ ] Editing values in the browser console changes nothing on the server.
- [ ] All room messages and HTTP bodies validated; rate limits active.
- [ ] Stats persist in Postgres; leaderboard works.
- [ ] 60 FPS on a mid-range laptop.
- [ ] No placeholder art or text left in the shipped build.
- [ ] Unit tests pass for movement, collision, combat, damage/armor, points-drop logic, rate limiter.

---

## 10. Out of Scope for v1 (v2 backlog)

Drivable cars · destructible cars · mobile touch controls · accounts with passwords / OAuth · skins & cosmetics shop · in-game chat · multiple maps · regions / matchmaking · teams / squads · replays · any real-money or crypto value attached to coins.

> ⚠️ Keep coins/points purely for fun. Attaching real-money value would raise cheating stakes dramatically and may bring gambling regulations into play.

---

## 11. Deployment Notes

- **Server:** one Node process (Express + Colyseus) in a Docker container on Fly.io / Railway / Render. Expose WSS over HTTPS.
- **Database:** managed Postgres (Neon, Supabase, Railway). Run `prisma migrate deploy` on release.
- **Client:** static build (`vite build`) on Netlify / Vercel / Cloudflare Pages, with `VITE_SERVER_URL` pointing at the server.
- **Monitoring:** log room count, player count, tick time, and errors. `/health` endpoint for uptime checks.

---

## 12. v1.1 additions (requested after v1)

These extend or override v1 rules where noted. Numbers live in `packages/shared` as before.

### 12.1 Movement
| Action | Key | Rules |
|---|---|---|
| Sprint | Shift (hold) | 8.2 m/s; stamina 100, drains 28/s, regenerates 22/s after 0.8 s without spending. No sprint while attacking/reloading. |
| Jump | Space | 0.62 s arc, 1.1 m high. Clears props lower than 0.85 m (benches, trash bags, hydrants), not crates or cars. Melee can't hit a player above 0.55 m. |
| Dodge roll | C / right click | 11 m/s for 0.45 s in the move direction (or the aim direction). Invulnerable for the first 0.32 s. Costs 30 stamina, 0.9 s cooldown. No attacking mid-roll. |

All of it is simulated by the server from inputs (`jump`, `roll` and `sprint` intents) and predicted by the client with the same shared code (`mover.ts`).

### 12.2 Weapons and loadout (overrides "one weapon + fists")
- A player carries **fists, one melee weapon and one gun**, plus up to 3 grenades. Switch with 1 / 2 / 3, Q or the mouse wheel; a switch takes 0.25 s. **G** drops the active weapon.
- Picking up a weapon puts it in its slot. The weapon previously in that slot drops with its ammo or durability. On death, both slots drop.
- New weapons:

| Weapon | Type | Damage | Range | Cooldown | Ammo / durability | Notes |
|---|---|---|---|---|---|---|
| Fire Axe | Melee | 34 | 1.9 m | 0.95 s | 10 swings | 100° arc, 2 targets |
| SMG | Hitscan | 9 | 22 m | 0.085 s | 30 / 90, 1.7 s reload | Fixed recoil pattern, 6°. Falloff after 12 m. |
| Assault Rifle | Hitscan | 15 | 32 m | 0.13 s | 25 / 75, 2.1 s reload | Recoil 2.5° |
| Sniper Rifle | Hitscan | 85 | 50 m | 1.35 s | 5 / 10, 2.6 s reload | |
| Grenade | Throwable (F) | 80 → 15 | 3–15 m throw, 4.5 m blast | 0.8 s | Carry 3, +2 per pickup | 1.6 s fuse. Blast is blocked by walls and cars. Knockback. Thrower takes 50%. |

- Grenades travel toward the cursor distance (the `aimDist` intent, clamped by the server) and stop short of walls. The server decides the landing point and the blast.
- New pads: SMG ×2, rifle, sniper, axe, grenades ×2.

### 12.3 Presentation
- Characters: 9 CC0 Quaternius "Ultimate Modular" street characters with layered animation (legs and upper body). The body faces the run direction and turns to the aim while attacking or standing with a gun.
- Cars are 4.0 × 2.3 m (matching the CC0 car models). Fire hydrants and trash bags are low props that don't stop bullets.

## 13. v1.2 additions ("Volt District")
Requested after v1.1. Numbers live in `packages/shared/src/constants.ts` as before; everything below
is decided by the server from intents in the `input` message (still the only gameplay message).

### 13.1 Product
- Name **Volt District** (codename `street-arena`). Landscape only on every screen.
- Age gate: one international rating, **15+** (date of birth, checked by the server; only an
  "age verified" flag is kept in the token).
- Any controls: keyboard & mouse, gamepad (standard mapping) and touch (twin sticks + buttons).
  One bindings table (`apps/client/src/input/bindings.ts`) drives the controls panel (H), the menu
  list and the context key prompts.
- UI is built from reusable components (`ui/components`): no native selects, checkboxes, ranges or
  date inputs.

### 13.2 New intents (`input` fields)
| Field | Meaning |
|---|---|
| `crouch` (held) | Crouch-walk 3.2 m/s; sprint stands you up |
| `barrier` + `dome` (press) | Shield wall (tap) or 360° dome (hold 350 ms) |
| `hunt` | A player code to hunt (`-` stops) |
| `myCode` | Open your own code: `"<minutes>x<max hunters>"` (5/15/30/60 × 1/3/10), or `off` |
| `track` | Player id to use a golden tracker on |

### 13.3 Stealth and visibility
- Hedges (walk-through): seen from 2.2 m when crouched / still, 5.5 m when walking upright; players
  in the same hedge see each other. Crouched in the open: only seen within 15 m with line of sight.
  Night shrinks the sneak / rustle ranges by up to 35 %.
- Dumpsters: E climbs in (20 s max, 5 s cooldown, not right after attacking); E / jump / attack
  climbs out; another player's E flushes you out; grenades reach inside.
- Attacking, throwing, deploying a shield or getting hit reveals you for 1.5 s.
- The server filters `players` per client (Colyseus StateView); a public `roster` carries names and
  scores. Events that give away a position only go to clients that can see the actor.

### 13.3b Height and climbing
- The shared mover has feet height `y` and vertical speed `vy`: jumping is physics with the same
  1.1 m / 0.62 s arc. You stand on prop tops, walk off edges and fall; mid-jump you climb onto
  anything whose top is within 0.75 m of your feet (cars, dumpsters, crates, the fountain).
  Steps of up to 0.3 m are walked up and down.
- The west half of S2 is a 4 m roof deck reached by 16 steps along its north wall (bots don't
  climb: it's a human vantage point).
- Shots and blasts are height-aware: a prop only blocks a shot that passes below its top (shoot
  over cars from a roof, hit players standing on cars). Melee only connects at the same level.
  Coins and pickups are collected from street level only.

### 13.4 Shields
- Wall: 2.6 × 0.35 × 1.25 m across your aim, 1.3 m ahead, 160 HP, 10 s. Dome: 1.9 m radius around
  you, 220 HP, 7 s. One shared 14 s cooldown. They stop bullets and grenade blasts (shots fired from
  inside ignore them); players and melee pass through.

### 13.5 Targets
- Codes are **opt-in** (changed 2026-11-23 at the user's request): nobody can be hunted by code
  until they open their own code, for 5 / 15 / 30 / 60 minutes and for at most 1 / 3 / 10 hunters at
  once. Turning it off or expiry ends every hunt on them; each opening issues a new 5-character code
  (old shared codes stop working). A target link (`?room=…&hunt=CODE`) joins the match and starts
  the hunt.
- Hunting an open code pings the target's position to the hunter every 3 s (last known position
  while they hide in a dumpster), warns the target (they see the hunter count) and pays a +15
  bounty on the kill.
- Golden tracker: one pad, 60 s respawn, carry 1. Using it on any player shows them live for 30 s;
  the client draws an A* route on the minimap and the ground.

### 13.6 World and presentation
- Shared day / night cycle (20-minute day from the wall clock; server syncs the time of day).
- Realistic CC0 PBR ground (ambientCG), lit windows and street lamps at night, bloom + colour
  grading (setting), traffic lights, zebra crossings, aerial zoomable minimap.
- Rotatable / tiltable camera (right-drag, Z/X, PgUp/PgDn, touch drag, gamepad).
- Camera modes (T / R3 / CAM, also in Settings): top-down, over the shoulder, first person
  (mouse-look with pointer lock; aim = where you look).
- Character picker: 9 CC0 characters + 8 accent colours, sent with sign-in (zod-validated), carried
  in the session token and synced as `skin` / `accent`.
- 360° shield dome: hold the shield key (wall on a tap).

### 13.7 Networking
- Dropped connections keep the player's spot for 20 s (`allowReconnection`); the client reconnects
  automatically. Heartbeat tolerance ~15 s.
- Invite links (`?room=…`) join a friend's running match. A connection panel shows ping, jitter,
  update rate, stalls and frame rate.

## 14. v1.3 — realistic assets (visual only)

No server, netcode, anti-cheat or gameplay changes; collision boxes in `map.ts` stay exactly as they are.

- **Licenses:** CC0, CC-BY (credited in `CREDITS.md` + in-game Credits screen) and Mixamo (in-game use
  only, raw files never redistributed). Forbidden: CC-BY-NC, CC-BY-ND, editorial-only, ripped game
  assets, unclear licenses. No real car brands (logos, badges, names) — vehicles use fictional names.
- **Pipeline (`npm run assets`):** `apps/client/public/assets/raw/{vehicles,characters,animations,props}`
  → FBX→glTF, Mixamo animations merged onto each character (retargeted by bone name, hips scaled),
  scale 1 unit = 1 m, forward +Z, pivot at the ground centre / feet, meshopt geometry, KTX2 (or WebP)
  textures ≤ 1024 px (2048 for hero cars), dedup / prune, LODs at ~50 % and ~15 % →
  `public/assets/optimized/` + `manifest.json` + a budget report. See `docs/ASSET_SHORTLIST.md`.
- **Auto-swap:** the client reads the manifest; listed realistic assets replace the Kenney /
  Quaternius models, fitted to the existing collision boxes. Cars stay static cover.
- **Interim look:** PBR car materials (clearcoat paint, reflective glass, rubber, chrome, night
  head / tail lights with bloom), reflections captured from the district, contact shadows under cars
  and characters, PBR character shading with roughness variation and fine surface detail.
- **Budget:** < 1.5M visible triangles, < 200 draw calls, < 400 MB GPU texture memory; 60 FPS on a
  mid-range laptop, ≥ 30 FPS on a weak one. Graphics preset Low / Medium / High switches LOD, shadow
  resolution, bloom, resolution and texture size. Dev builds show an FPS / draw-call / triangle overlay.

## 15. v1.4 — themes, reports, appearance

- **District themes**: Gold, Bitcoin, Ethereum, Tether, Solana. CSS variables + generated SVG art
  (coin medallion with the currency sign, menu artwork, pattern). Original art only — no official
  crypto logos. *v1.5:* the theme belongs to the match (server state, see §16), not to the player.
- **Reports** (main menu footer, pause menu): bug / cheater / idea / other → `POST /api/reports`
  (zod `ReportRequestSchema`, 10–1000 characters, control characters stripped, optional suspect
  name + room id + opt-in diagnostics). Reporter from the token only (optional); no IP stored;
  8 per 15 min per IP and 6 per hour per account. Prisma `Report` table; `npm run reports` CLI.
  Reports written offline are queued locally and sent when the connection is back.
- **Appearance**: on top of the model and ring colour, skin tone (6), hair (8), top (12) and bottom
  (12) colours, packed into a 16-bit `paint` (shared `look.ts`) carried like the look: guest body
  (zod) → token claim `pt` → `PlayerState.paint` → everyone. Rendered by recolouring body parts in
  the character shader (no extra draw calls). Bots get random appearances.
- **Realistic vehicles** replace only the Kenney car of their role (sedan, hatchback, taxi, van,
  pickup ↔ SUV); the police car stays.

## 16. v1.5 — bigger district, high ground, scope, helmets, match themes

- **District**: 128 × 128 m world, playable 112 × 112 m (`INTERIOR` ±56). The original block's
  outer ring now stands inside with passages (north alley, plaza, parking lot, south alley, main
  street); a 16 m outer belt adds lanes, parked cars, cover, hedges, lamps, spawns and pads.
  `COIN_TARGET` 110.
- **High ground**: four 5 m corner watchtowers (8 × 8 m decks, 20-step stairs along a wall) plus the
  S2 deck. `PERCHES` lists deck centres.
- **Bot navigation** is a height map: each 0.5 m cell has a stand height (street, stair step,
  deck) and neighbours connect only within a walkable step, so A* climbs stairs and never paths
  through a wall. Bots with a sniper / rifle climb to the nearest perch and hold it (sight 28 m,
  no strafing up there); wandering bots sometimes visit perches.
- **Scope**: with a sniper or rifle, hold right mouse / LT / SCOPE → first person along the aim,
  14° (sniper) or 26° (rifle) field of view, slower look, scope overlay. Client-only view; the
  server's visibility rules are unchanged.
- **Helmets**: tactical, motorbike, cycling, hard hat, riot (modelled in code, fitted to the head
  bone). `gear` (0 = model default, 1 = none, 2.. = type) rides like `paint`; bots get random ones.
- **Match theme**: the server picks the district theme when a room is created (rotating, Gold
  first) and syncs it in `ArenaState.theme`; everyone in a match sees the same theme. Menus are Gold.

## 17. v1.6 — grab, scope switch, police bots, passages

- **Grab** (E / gamepad X / USE with no item in reach): take the weapon out of an armed enemy's
  hands — within `GRAB_RANGE` 1.6 m, inside `GRAB_CONE` 0.9 rad in front of you, similar height,
  not protected / rolling; cooldown `GRAB_COOLDOWN` 5 s; the victim falls back to fists and can't
  attack for `GRAB_STAGGER` 0.6 s; your old weapon of that slot drops. Server-only
  (`systems/grab.ts`), `grab` event to clients that can see it.
- **Scope switch on screen**: a SCOPE button (all devices) toggles the scope; right click exits.
- **Police bots**: 40 % of bots are police — the SWAT model or an officer (navy uniform, black
  trousers, peaked cap = helmet type `police`), named "[BOT] Officer …".
- **Walk-through passages** under four buildings (N1, N2, S1, S3 and the ring behind them), 3 m
  wide, with a covered bridge drawn over each (`PASSAGES`, visual only).
- **Women's animations**: the shared clips are retargeted at load to the women's rig (different
  bone rest orientations), so their arms hang naturally.

## 18. v1.7 — long shots, headshots, high-ground bots, profile, detail

- **Ranges** for the 112 m district: pistol 38 m, SMG 28 m, rifle 60 m, sniper 110 m.
- **Headshots** (precision hits): a bullet whose line passes within `HEADSHOT_RADIUS` 0.13 m of the
  target's centre deals `headshot` × damage (pistol 1.5, SMG 1.3, rifle 1.6, sniper 2.0; shotgun
  pellets 1). Server-decided from the aim angle; `HitEvent.headshot`; "HEADSHOT" callout.
- **Bots** see with the height-aware line of sight (towers no longer block their own view), shoot
  back at an attacker for 4 s even beyond sight range, and aim steadily from a perch.
- **Passages**: the building cutaway stays narrow near you and only cuts above head height, so
  walls beside you in a passage no longer get holes.
- **Profile** (P, menu, pause): account (rank, member since, favourite weapon from `GET /api/me`),
  this match (points, health / armour, weapons, grenades, trackers), recent matches, rename,
  customise, report, copy player id, sign out of this device.
- **UI**: dropdown popups take the district theme; Golden search rows redesigned.
- **Street detail** (visual only, instanced): curbs, manholes, storm drains, parking-bay lines,
  wet patches, lit billboards in the outer belt (district colour, glowing at night).

## 19. v1.8 — fair high ground, bots that keep moving, more cars

- **Line of sight** ignores the surface the shooter / target stands on (a roof deck, car, step):
  players on watchtowers can be shot from the street, not only shoot down.
- **Bots** detect being stuck (< 0.4 m in 1.5 s while heading somewhere): they sidestep, drop the
  goal and avoid it (and any goal A* can't reach) for 12 s. Long-gun bots hold a perch for at most
  35 s, then go hunting (25 s before climbing again).
- **Cars**: four more CC-BY models (taxi with logos edited out, graffiti van, pickup, a scanned
  wreck simplified from 2.5M to ~18k triangles). Parked cars pick their type from a stable
  per-car hash so every type appears. The BMW M4 GT3 download was not used (CC-BY-NC-SA).
