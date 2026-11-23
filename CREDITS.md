# Credits

Volt District uses only original work and **CC0 (public domain)** assets. Never add assets, names
or characters copied from other games.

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
