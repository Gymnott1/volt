# Credits

Volt District uses original work plus third-party assets under the license policy below. Never add
assets, names or characters copied from other games.

## License policy

| Allowed | Conditions |
|---|---|
| **CC0 1.0** (public domain) | List the source here. |
| **CC-BY 3.0 / 4.0** | Credit title, author, license and link here **and** in the in-game Credits screen (the asset pipeline copies the credit from the asset's `.json` sidecar into the manifest, and the Credits screen shows it). |
| **Mixamo** (Adobe) characters / animations | Free to use inside the game. The **raw files can't be redistributed**: `apps/client/public/assets/raw/` is gitignored and removed from production builds; only the optimised in-game files ship. |

| Not allowed |
|---|
| CC-BY-NC (non-commercial), CC-BY-ND (no derivatives — we convert and optimise every model), "editorial use only", ripped / extracted game assets, anything whose license is unclear or missing. |

**No real car brands.** Remove or replace logos, badges and brand names on vehicle models (the
pipeline drops nodes named like logos / badges / emblems, renames every node and material, and
refuses files whose names mention a real brand); vehicles get fictional names (set in each
sidecar's `name`). Textures with a visible logo must be edited before they go in.

`npm run assets` enforces the allowed licenses: an asset without a sidecar, or with a forbidden or
unknown license, is skipped with an error.

## Optional realistic assets (pipeline)

Downloaded by hand (see `docs/ASSET_SHORTLIST.md`) and listed in
`apps/client/public/assets/optimized/manifest.json` with their credits. Add one row per asset here
when you add it:

| File | Title | Author | License | Source |
|---|---|---|---|---|
| `optimized/vehicles/wreck-sedan.lod*.glb` ("Rustline Saloon", the rusty wreck in the sedan slot) | Abandoned Car (sedan) — original title names the real car; checked: no logos or badges visible, plate shows the author's site | ROH3D (https://sketchfab.com/roh3d) | CC-BY-4.0 | https://sketchfab.com/3d-models/abandoned-car-bmw-e30-sedan-32498418a32d43a78d0847ce4c55fcb0 |

## 3D models (CC0 1.0)

All files live in `apps/client/public/assets/models/`. Each pack's license file confirms CC0 1.0
(Kenney: `License.txt` in every pack; Quaternius: "CC0 1.0" on each poly.pizza model page).

| Folder | Pack | Author | Source |
|---|---|---|---|
| `characters/` (9 street characters: casual, hoodie, punk, business, worker, SWAT, women casual/punk/dress) + `animations/humanoid.glb` (shared clips: idle, walk, run, strafe, punches, kick, slash, gun idle/aim/shoot, roll, hit, death) | Ultimate Modular Men Pack + Ultimate Modular Women Pack | Quaternius | quaternius.com · poly.pizza/bundle/Ultimate-Modular-Men-Pack-ZiH8muWqwQ · poly.pizza/bundle/Ultimate-Modular-Women-Pack-aCBDXDdTNN (CC0 models only) |
| `weapons/pistol.glb`, `shotgun.glb`, `knife.glb`, `smg.glb`, `rifle.glb`, `sniper.glb`, `grenade.glb`, `items/medkit.glb` | Toon Shooter Game Kit | Quaternius | poly.pizza/bundle/Toon-Shooter-Game-Kit-qraiSXoAru |
| `weapons/bat.glb`, `axe.glb`, `street/hydrant.glb`, `street/trash-bags.glb` | Post-Apocalypse Pack | Quaternius | poly.pizza/bundle/Post-Apocolypse-Pack-jg0We8Clu0 |
| `cars/` | Car Kit | Kenney | kenney.nl/assets/car-kit |
| `buildings/`, `buildings-low/` | City Kit (Commercial) | Kenney | kenney.nl/assets/city-kit-commercial |
| `street/dumpster.glb`, `light-curved.glb`, `traffic-light.glb`, `road-sign-warning.glb`, `construction-barrier.glb`, `construction-cone.glb` | City Kit (Roads) | Kenney | kenney.nl/assets/city-kit-roads |
| `crates/` | Survival Kit | Kenney | kenney.nl/assets/survival-kit |
| `nature/` | City Kit (Suburban) | Kenney | kenney.nl/assets/city-kit-suburban |
| `textures/ground/` (road, lot, sidewalk, plaza, alley: colour + normal + roughness, resized to 512 px) | Asphalt033, Asphalt031, PavingStones128, Tiles143, Concrete049 | ambientCG (Lennart Demes) | ambientcg.com (CC0 1.0) |

Only the CC0 models of these bundles are used (models listed as CC-BY on poly.pizza were
deliberately left out). Character files were optimised for the web: animations stripped from each
model and shared in one file, skin weights/joints stored as bytes — geometry is unchanged.

## Original work

| Asset | Notes |
|---|---|
| Procedural fallbacks for every model (characters, buildings, cars, props, weapons) | `apps/client/src/render/*`, used when a model file is missing |
| Ground fallback textures, armor vest, fountain, benches, shield walls / domes, golden tracker | Generated in code |
| Sound effects + ambient loop | Synthesised with WebAudio (`apps/client/src/audio/audio.ts`) |
| Share image `og-image.png`, favicon | Rendered from the game / hand-written SVG |

## Libraries

Three.js (MIT), Colyseus (MIT), Express (MIT), Prisma (Apache-2.0), zod (MIT), Vite (MIT).

Thank you Kenney (kenney.nl) and Quaternius (quaternius.com) for releasing your work as CC0.
