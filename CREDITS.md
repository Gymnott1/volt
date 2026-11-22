# Credits

Street Arena uses only original work and **CC0 (public domain)** assets. Never add assets, names
or characters copied from other games.

## 3D models (CC0 1.0)

All files live in `apps/client/public/assets/models/`. Each pack's license file confirms CC0 1.0
(Kenney: `License.txt` in every pack; Quaternius: "CC0 1.0" on each poly.pizza model page).

| Folder | Pack | Author | Source |
|---|---|---|---|
| `characters/` (8 animated people: idle, run, punch, sword slash, death) | Animated Men Pack + Animated Women Pack | Quaternius | quaternius.com · poly.pizza/bundle/Animated-Men-Pack-DAC9SDgMQT · poly.pizza/bundle/Animated-Women-Pack-HHSKxnk1mY |
| `weapons/pistol.glb`, `shotgun.glb`, `knife.glb`, `items/medkit.glb` | Toon Shooter Game Kit | Quaternius | poly.pizza/bundle/Toon-Shooter-Game-Kit-qraiSXoAru |
| `weapons/bat.glb`, `street/hydrant.glb`, `street/trash-bags.glb` | Post-Apocalypse Pack | Quaternius | poly.pizza/bundle/Post-Apocolypse-Pack-jg0We8Clu0 |
| `cars/` | Car Kit | Kenney | kenney.nl/assets/car-kit |
| `buildings/`, `buildings-low/` | City Kit (Commercial) | Kenney | kenney.nl/assets/city-kit-commercial |
| `street/dumpster.glb`, `light-curved.glb`, `construction-barrier.glb`, `construction-cone.glb` | City Kit (Roads) | Kenney | kenney.nl/assets/city-kit-roads |
| `crates/` | Survival Kit | Kenney | kenney.nl/assets/survival-kit |
| `nature/` | City Kit (Suburban) | Kenney | kenney.nl/assets/city-kit-suburban |

Only the CC0 models of these bundles are used (a few CC-BY models in the Post-Apocalypse pack were
deliberately left out).

## Original work

| Asset | Notes |
|---|---|
| Procedural fallbacks for every model (characters, buildings, cars, props, weapons) | `apps/client/src/render/*`, used when a model file is missing |
| Ground/road/plaza textures, armor vest, fountain, benches | Generated in code |
| Sound effects + ambient loop | Synthesised with WebAudio (`apps/client/src/audio/audio.ts`) |
| Share image `og-image.png`, favicon | Rendered from the game / hand-written SVG |

## Libraries

Three.js (MIT), Colyseus (MIT), Express (MIT), Prisma (Apache-2.0), zod (MIT), Vite (MIT).

Thank you Kenney (kenney.nl) and Quaternius (quaternius.com) for releasing your work as CC0.
