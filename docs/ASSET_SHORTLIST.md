# Realistic asset shortlist

What to download (by hand — these sites need a login), where to put each file, and the one command
to run afterwards. License rules are in [CREDITS.md](../CREDITS.md#license-policy): **CC0, CC-BY or
Mixamo only; no NC / ND / editorial / ripped / unclear licenses; no real car brands.**

Everything goes under `apps/client/public/assets/raw/` (gitignored, never shipped):

```
raw/
  vehicles/     <id>/scene.gltf (+ textures)  or  <id>.glb / <id>.fbx      + <id>.json
  characters/   <id>.fbx                                                      + <id>.json
  animations/   idle.fbx run.fbx punch-1.fbx …   (file names below; no sidecar needed)
  props/        <id>/<file>.gltf  or  <id>.glb                                + <id>.json
```

## The sidecar (`<id>.json`, next to each vehicle / character / prop)

The pipeline skips any asset without one, or with a license it doesn't allow.

```json
{
  "name": "Corsa Line Sedan",
  "role": "sedan",
  "license": "CC-BY-4.0",
  "title": "Low-poly sedan (exact title from the site)",
  "author": "author's display name",
  "url": "https://sketchfab.com/3d-models/…",
  "hero": false
}
```

| Field | Values |
|---|---|
| `name` | A **fictional** name (shown in the Credits screen). Never a real brand or model name. |
| `role` | Vehicles: `sedan`, `hatchback`, `taxi`, `van`, `pickup`. Props: `crate`, `crateLarge`, `barrel`, `dumpster`, `lamp`, `trafficLight`, `sign`, `barrier`, `cone`, `tree`, `treeSmall`, `planter`, `hydrant`, `trash`. Characters: anything (e.g. `street-1`). |
| `license` | `CC0`, `CC-BY-3.0`, `CC-BY-4.0` or `Mixamo`. Anything else is rejected. |
| `title`, `author`, `url` | Copied exactly from the download page (needed for CC-BY credits). |
| `hero` | Vehicles only: `true` allows 2048 px textures (use for at most two cars). |
| `forward` | Optional, if a model ends up facing the wrong way: `+z`, `-z`, `+x` or `-x` (the axis the front of the model points along in the file). |
| `scale` | Optional, if the size comes out wrong: a multiplier applied after automatic unit detection. |
| `brandFree` | Only when the original title names a real car (e.g. a downloaded "… BMW …"): set `true` after checking that **no logo, badge or brand name is visible** on the model or in its textures. |
| `targetTriangles` | Optional: simplify the full-detail model to about this many triangles first (e.g. raw 3D scans with millions of triangles; drastic reductions use topology-free simplification). |
| `textureMax` | Optional: lower texture size cap (px) for models with many texture sets. |
| `creditTitle` | The credit title shown in the game. Required with `brandFree` (it must not name the brand). CC-BY 4.0 credits need the author, license and link, not the original title. |

---

## 0. Realism checklist — every element and what to import

✓ = drop the files in and run `npm run assets` (swapped in automatically). **code** = tell me when
the files are in `raw/` and I add that role to the pipeline + loader (small change each).
Licenses: CC0 / CC-BY / Mixamo only, no real brands (for guns: no maker names or logos either).

| Element | Now | Import (search term → site) | Folder / role | Status |
|---|---|---|---|---|
| Characters (9) | Quaternius low-poly | 3–4 realistic people → Mixamo (§3a) | `raw/characters/` | ✓ |
| Animations | Quaternius set | 13 clips on Y Bot → Mixamo (§3b) | `raw/animations/` | ✓ |
| Helmets (5 types) | modelled in code | `tactical helmet`, `motorcycle helmet`, `bicycle helmet`, `hard hat`, `riot helmet` → Sketchfab (≤ 5k tris, PBR) | `raw/props/helmet-<type>/`, role `helmet-tactical`… | code |
| Cars (5 types) | Kenney + 1 realistic wreck | sedan, hatchback, taxi, van, pickup → Sketchfab (§1) | `raw/vehicles/` | ✓ |
| Police car | Kenney | `police car pbr` with a **fictional** livery → Sketchfab | `raw/vehicles/`, role `police` | code |
| Buildings / facades | Kenney city kit | `modular building pbr`, `apartment building low poly pbr`, `storefront pbr` → Sketchfab; facades → Poly Haven | `raw/buildings/` | code |
| Watchtowers, roof decks, stairs | modelled in code | `watchtower`, `scaffolding`, `fire escape stairs`, `shipping container` → Sketchfab | `raw/props/`, role `tower` | code |
| Guns (pistol, SMG, shotgun, rifle, sniper) | Quaternius toon | `pistol pbr`, `submachine gun`, `pump shotgun`, `assault rifle`, `sniper rifle` → Sketchfab (no brand names) | `raw/weapons/<id>/` | code |
| Melee (bat, knife, axe) + grenade | Quaternius | `baseball bat`, `combat knife`, `fire axe`, `frag grenade` → Sketchfab / Poly Haven | `raw/weapons/<id>/` | code |
| Street props (hydrant, barrel, crates, cone, barrier, trash bags, lamp, traffic light, sign, dumpster, planter) | Kenney | Poly Haven (§2) | `raw/props/`, roles in §2 | ✓ |
| Trees | Kenney low-poly | `tree`, `street tree` → Poly Haven / Sketchfab | `raw/props/`, role `tree` / `treeSmall` | ✓ |
| Hedges, benches, fountain | modelled in code | `hedge`, `park bench`, `city fountain` → Poly Haven / Sketchfab | `raw/props/`, roles `hedge` `bench` `fountain` | code |
| Pickups: coins, medkit, armor vest, golden tracker | modelled in code / Quaternius | `gold coin pbr`, `first aid kit`, `bulletproof vest` → Sketchfab | `raw/props/` | code |
| Ground (asphalt, pavers, tiles) | ambientCG 512 px PBR | same sets at 1–2k → ambientCG | `public/assets/textures/ground/` | ✓ (replace files) |
| Sky + reflections | colour gradient + captured district | an urban HDRI → Poly Haven (`hdri`, 2k) | `raw/hdri/` | code |
| Sounds | synthesised | `gunshot`, `punch`, `footsteps`, `city ambience` → freesound.org (CC0 filter) | `public/assets/audio/<name>.ogg` (names in README) | ✓ |

## 1. Vehicles — Sketchfab (5–6 models)

**Search page:** https://sketchfab.com/search?type=models

**Filters (left panel / "Filters" button):**
- **Downloadable** ✓
- **License:** tick **CC Attribution** and **CC0 Public Domain** only. Leave everything else unticked
  (No: *Attribution-NonCommercial*, *NoDerivs*, *ShareAlike*, *Editorial*, *Standard* / *Store*).
- **Face count:** *10k – 50k*, then open the model and check **Triangles ≤ 30k** in the model info.
- **Sort by:** Most liked.

**Before downloading, check on the model page:**
- Triangles ≤ 30,000 (≤ 45,000 is OK for one hero car).
- PBR materials: the material inspector shows *Base Color + Roughness/Metalness + Normal*.
- **No badges, logos or brand names** on the body or in the textures, and no brand in the title.
  Generic "city car", "sedan", "taxi" models are what we want. Skip anything named after a real brand
  or model even if it looks generic.
- Static (no interior needed; cars are cover, not drivable).

**Download:** *Download 3D Model* → **glTF** (the auto-converted one is fine). Pick a **1k or 2k**
texture size if you're offered one. Unzip into `raw/vehicles/<id>/`, keeping `scene.gltf`,
`scene.bin` and `textures/` together, and write `raw/vehicles/<id>.json`.

| # | Search term | `role` | Folder | Fictional `name` (suggestion) |
|---|---|---|---|---|
| 1 | `sedan car pbr` | `sedan` | `raw/vehicles/sedan-a/` | Corsa Line Sedan |
| 2 | `hatchback car pbr` | `hatchback` | `raw/vehicles/hatch-a/` | Volta Hatch |
| 3 | `taxi car low poly pbr` (yellow city taxi, no company logo) | `taxi` | `raw/vehicles/taxi-a/` | Metro Cab |
| 4 | `van pbr` (delivery / panel van) | `van` | `raw/vehicles/van-a/` | Dray Courier Van |
| 5 | `pickup truck pbr` | `pickup` | `raw/vehicles/pickup-a/` | Ridge Hauler |
| 6 | *(optional)* a second `sedan car pbr` | `sedan` | `raw/vehicles/sedan-b/` | Aurel Saloon |

The cars fill the existing 4.0 × 2.3 m parking boxes (proportions kept, centred). Nothing about
collision or cover changes. Each `role` replaces only the Kenney car of that type (sedan →
sedan, hatchback → sports hatchback, taxi → taxi, van → van, pickup → SUV; the police car stays), so
a single download never turns every parked car into the same model. Two models with the same role
alternate.

## 2. Street props + vehicles — Poly Haven (all CC0)

**Search page:** https://polyhaven.com/models — every model there is **CC0**, so `license: "CC0"`.

**Filters:** category **Props** (also look at the **Urban** / **Industrial** tags). Poly Haven has
almost no vehicles. Check the category list for *vehicles*, and if any show up use them like the
Sketchfab ones above.

**Download:** on the model page choose **glTF**, resolution **1k**. Unzip into `raw/props/<id>/` and
write `raw/props/<id>.json` with the `role` it replaces.

| Search term | `role` | Folder |
|---|---|---|
| `fire hydrant` | `hydrant` | `raw/props/hydrant/` |
| `barrel` (metal / oil drum) | `barrel` | `raw/props/barrel/` |
| `wooden crate` / `cardboard box` | `crate` (and `crateLarge` for a bigger one) | `raw/props/crate/`, `raw/props/crate-large/` |
| `traffic cone` | `cone` | `raw/props/cone/` |
| `concrete barrier` / `road barrier` | `barrier` | `raw/props/barrier/` |
| `trash bag` / `garbage bags` | `trash` | `raw/props/trash/` |
| `street lamp` / `lamp post` | `lamp` | `raw/props/lamp/` |
| `dumpster` / `skip` (if available) | `dumpster` | `raw/props/dumpster/` |
| `potted plant` / `planter` | `planter` | `raw/props/planter/` |

Any role you don't download keeps its current Kenney model.

## 3. Characters + animations — Mixamo

**Site:** https://www.mixamo.com (free Adobe account). Mixamo assets are fine to use inside the game,
but the raw files must not be redistributed. That's why `raw/` is gitignored and removed from builds.

### 3a. Characters (3–4)

**Characters** tab → pick realistic civilian / street-style people. Good picks (names on Mixamo can
change; any realistic person in everyday clothes works): **Remy**, **Kate**, **Malcolm**, **Michelle**,
**Jody**, **Shannon**. Skip uniforms (police, military), zombies, fantasy and cartoon characters.

**Export settings (Download button, with no animation applied):**

| Setting | Value |
|---|---|
| Format | **FBX for Unity (.fbx)** |
| Pose | **T-pose** |

Save as `raw/characters/<id>.fbx` (e.g. `street-1.fbx` … `street-4.fbx`), each with a sidecar:

```json
{ "name": "Rae", "role": "street-1", "license": "Mixamo", "title": "Remy", "author": "Adobe Mixamo", "url": "https://www.mixamo.com" }
```

### 3b. Animations (one shared set)

Select **one** character first (**Y Bot** is ideal) and download **every** animation on it. The pipeline
then retargets the whole set onto each character (same Mixamo bone names; the hips height is scaled
per character), so all characters share the same moves.

**Export settings for every animation:**

| Setting | Value |
|---|---|
| Format | **FBX for Unity (.fbx)** |
| Skin | **Without Skin** |
| Frames per second | **30** |
| Keyframe reduction | **none** |
| In Place | **✓ on for run / walk / strafe clips** (the checkbox appears on locomotion clips) |

Save each one into `raw/animations/` with **exactly** this file name (the search term is what to type in
Mixamo; any similar clip is fine if that exact one isn't there):

| File name | Mixamo search | Notes |
|---|---|---|
| `idle.fbx` | `Breathing Idle` | |
| `run.fbx` | `Running` | In Place ✓ |
| `punch-1.fbx` | `Lead Jab` | combo hit 1 |
| `punch-2.fbx` | `Cross Punch` | combo hit 2 |
| `punch-3.fbx` | `Hook Punch` | combo hit 3 (finisher) |
| `bat-swing.fbx` | `Baseball Hit` (or `Great Sword Slash`) | bat / axe |
| `knife-slash.fbx` | `Stabbing` (or `Sword Slash`) | knife |
| `pistol-idle.fbx` | `Pistol Idle` | also used for aiming |
| `pistol-shoot.fbx` | `Shooting` (the pistol one) | |
| `shotgun-shoot.fbx` | `Shotgun Shoot` (or `Firing Rifle`) | shotgun / rifles |
| `hit.fbx` | `Hit Reaction` | |
| `death.fbx` | `Dying` (or `Death From The Front`) | |
| `pickup.fbx` | `Picking Up` | E / interact |

Optional (better movement; missing ones fall back to `run`): `walk.fbx` (`Walking`, In Place ✓),
`run-back.fbx` (`Running Backward`, In Place ✓), `strafe-left.fbx` / `strafe-right.fbx`
(`Left Strafe` / `Right Strafe`, In Place ✓), `roll.fbx` (`Sprinting Forward Roll`).

---

## 4. Tools to install (once)

| Tool | Why | Install (Ubuntu) |
|---|---|---|
| **FBX2glTF** | FBX → glTF | Nothing to do: installed with `npm install` (the `fbx2gltf` package ships a Linux binary). |
| **KTX-Software** (`ktx`, v4.3+) | KTX2 / Basis GPU texture compression | Download `KTX-Software-*-Linux-x86_64.deb` from https://github.com/KhronosGroup/KTX-Software/releases and run `sudo apt install ./KTX-Software-*-Linux-x86_64.deb`. Without it the pipeline still works but writes **WebP** textures (smaller downloads, but more GPU memory). |
| **Blender** (optional) | Fallback FBX converter if FBX2glTF fails on a file | `sudo snap install blender --classic` |

## 5. Run it

```bash
npm run assets            # everything in raw/ → apps/client/public/assets/optimized/ + manifest.json
npm run dev               # reload the page: the realistic models replace the old ones
```

Useful options: `npm run assets -- --only vehicles` (or `characters`, `props`), `--dry-run`
(check the licenses and report, write nothing). The report lists triangles, texture memory and file
size per asset and LOD, and flags anything over budget:

| Budget (per asset, LOD 0) | Vehicle | Hero vehicle | Character | Prop |
|---|---|---|---|---|
| Triangles | 30k | 45k | 40k | 8k |
| Texture memory | 24 MB | 48 MB | 24 MB | 8 MB |
| File size | 3 MB | 6 MB | 4 MB | 1 MB |

Then add one row per asset to the table in `CREDITS.md`, and run the usual checks before committing.
