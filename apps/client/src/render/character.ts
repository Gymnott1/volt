/**
 * A character in the world: CC0 animated street characters (Quaternius "Ultimate Modular" rig),
 * one variant per player, with a procedural fallback.
 *
 * Animation is layered: legs (idle / walk / run / strafe / sprint / jump / roll) and upper body
 * (punches, kicks, slashes, gun aim / shots, hits) are chosen independently, so you can run while
 * attacking. The body faces where the character runs, and turns toward the aim while attacking.
 */
import * as THREE from 'three';
import {
  ACCENT_COLORS,
  HAIR_COLORS,
  OUTFIT_COLORS,
  SKIN_TONES,
  unpackPaint,
  angleDiff,
  isWeaponId,
  lerpAngle,
  WEAPONS,
  type WeaponId,
} from '@street-arena/shared';
import { findBoneByName, RIGHT_HAND, type AnimName, type CharacterAsset, type ModelLibrary } from './assets';
import { buildProceduralCharacter, PROCEDURAL_HIP_Y, type ProceduralRig } from './proceduralCharacter';
import { PART, setPartColor } from './characterMaterial';
import { restoreCrouch, rotateBoneWorld, type CrouchBones } from './crouchPose';
import { attachHelmet, buildHelmet, HELMET_COLOR, helmetFor } from './helmets';
import { createWeaponMesh } from './weaponMeshes';

const SHIRTS = [0xe4572e, 0x29a19c, 0xf3a712, 0x8e5bd8, 0xa23b72, 0x4caf50, 0xff7f50, 0x2bb3c0];
const SKIN = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac];
const PANTS = [0x2d3142, 0x3b4a5a, 0x4a3b2d, 0x1f2a36];
const HAIR = [0x2b1d14, 0x0f0f0f, 0x6b4423, 0xc9a25f, 0x8a3324];

/** How long after an attack the character keeps facing the aim direction (seconds). */
const AIM_HOLD = 0.9;
const TURN_RATE = 12;
const TURN_RATE_ATTACK = 28;
const RUN_SPEED_REF = 6;

export interface CharacterFrameState {
  x: number;
  z: number;
  /** Aim angle (x/z convention: dir = (cos, sin)). */
  aim: number;
  alive: boolean;
  protected: boolean;
  weapon: string;
  /** Feet height in meters (0 on the street; e.g. 1.5 on a car roof). */
  height: number;
  /** In the air (jumping / falling) — legs freeze mid-stride. */
  airborne: boolean;
  rolling: boolean;
  sprinting: boolean;
  reloading: boolean;
  /** Crouched (sneaking) — legs bend, body lowers. */
  crouching: boolean;
  /** Own stealth level (local player only): 2 = in a hedge (ghosted), 3 = in a dumpster (hidden). */
  stealth: number;
}

export type WeaponClass = 'none' | 'melee' | 'gun';

export function weaponClass(id: string): WeaponClass {
  if (!isWeaponId(id) || id === 'fists') return 'none';
  const kind = WEAPONS[id].kind;
  return kind === 'hitscan' ? 'gun' : kind === 'melee' ? 'melee' : 'none';
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function pick<T>(arr: readonly T[], n: number, fallback: T): T {
  return arr[n % arr.length] ?? fallback;
}

/** One animation layer: crossfades between actions of the same body part. */
class Layer {
  current: THREE.AnimationAction | null = null;

  set(next: THREE.AnimationAction | null, fade: number, timeScale = 1): void {
    if (!next) return;
    next.timeScale = timeScale;
    if (this.current === next) return;
    next.reset().setEffectiveWeight(1).fadeIn(fade).play();
    this.current?.fadeOut(fade);
    this.current = next;
  }
}

interface GlbRig {
  mixer: THREE.AnimationMixer;
  asset: CharacterAsset;
  upper: Layer;
  lower: Layer;
  actions: Map<string, THREE.AnimationAction>;
  wrist: THREE.Object3D | null;
  palm: THREE.Object3D | null;
  crouch: CrouchBones;
}

type OneShot = { anim: AnimName; until: number; fullBody: boolean };

// Scratch objects (no per-frame allocation).
const vA = new THREE.Vector3();
const vB = new THREE.Vector3();
const qHand = new THREE.Quaternion();
const vAxis = new THREE.Vector3();

/** Crouch pose (radians / meters at full crouch), layered on top of the animation. */
const CROUCH_THIGH = 1.05;
const CROUCH_SHIN = -1.7;
const CROUCH_FOOT = 0.55;
const CROUCH_LEAN = -0.38;
const CROUCH_DROP = 0.33;

function findBones(root: THREE.Object3D, ...patterns: RegExp[]): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  for (const re of patterns) {
    const b = findBoneByName(root, re);
    if (b) out.push(b);
  }
  return out;
}

export class CharacterView {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private rig: ProceduralRig | null = null;
  private glb: GlbRig | null = null;
  private readonly flashMats: THREE.MeshStandardMaterial[] = [];
  private readonly ringMesh: THREE.Mesh;
  private flashTime = 0;
  private weaponId: WeaponId = 'fists';
  private weaponObj: THREE.Object3D | null = null;
  private time = 0;
  private yaw = 0;
  private yawInit = false;
  private lastX = 0;
  private lastZ = 0;
  private velX = 0;
  private velZ = 0;
  private lastAttackAt = -10;
  private oneShot: OneShot | null = null;
  private dead = false;
  private castsShadow = true;
  /** 0 = standing, 1 = fully crouched (smoothed). */
  private crouchW = 0;
  private ghost = 1;
  // procedural fallback animation state
  private phase = 0;
  private deathT = 0;
  private actionT = 0;
  private actionDur = 0;
  private actionKind: 'none' | 'punch' | 'swing' | 'shoot' | 'hit' = 'none';

  constructor(
    readonly id: string,
    private readonly models: ModelLibrary,
    isLocal: boolean,
    isBot: boolean,
    /** Chosen character model + accent colour (from the server); random by id if absent. */
    look?: { skin: number; accent: number; paint?: number; gear?: number },
  ) {
    this.root.add(this.body);
    const h = hash(id);
    const ringColor = look ? (ACCENT_COLORS[look.accent] ?? 0x3d8bff) : isLocal ? 0x3d8bff : 0xff4d4d;
    const n = models.characters.length;
    const asset = n > 0 ? models.characters[(look ? look.skin : h) % n] : undefined;
    if (asset) {
      const obj = asset.create();
      obj.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.castShadow = true;
          o.frustumCulled = false;
          const src: THREE.Material[] = Array.isArray(o.material) ? o.material : [o.material];
          const cloned = src.map((m) => {
            const c = m.clone();
            if (c instanceof THREE.MeshStandardMaterial) this.flashMats.push(c);
            return c;
          });
          o.material = cloned.length === 1 ? (cloned[0] ?? o.material) : cloned;
        }
      });
      this.body.add(obj);
      // Helmet on the head bone (fitted in the rest pose, then it follows the head).
      const model = (look ? look.skin : h) % n;
      const type = helmetFor(model, look?.gear ?? 0);
      const headBone = findBoneByName(obj, /^head$/i);
      if (type && headBone) {
        const color = type === 'moto' || type === 'bike' ? ringColor : HELMET_COLOR[type];
        const helmet = buildHelmet(type, color);
        attachHelmet(obj, headBone, helmet);
        helmet.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          o.frustumCulled = false;
          // Opaque parts fade / flash with the body; the clear riot shield keeps its own opacity.
          if (o.material instanceof THREE.MeshStandardMaterial && !o.material.transparent) {
            this.flashMats.push(o.material);
          }
        });
      }
      this.glb = {
        mixer: new THREE.AnimationMixer(obj),
        asset,
        upper: new Layer(),
        lower: new Layer(),
        actions: new Map(),
        wrist: findBoneByName(obj, RIGHT_HAND),
        palm: findBoneByName(obj, /middle1\.?r$|^righthandmiddle1$/i),
        // Quaternius names | Mixamo names (realistic characters).
        crouch: {
          thighs: findBones(obj, /upperleg\.?l$|^leftupleg$/i, /upperleg\.?r$|^rightupleg$/i),
          shins: findBones(obj, /lowerleg\.?l$|^leftleg$/i, /lowerleg\.?r$|^rightleg$/i),
          feet: findBones(obj, /^foot\.?l$|^leftfoot$/i, /^foot\.?r$|^rightfoot$/i),
          spine: findBoneByName(obj, /^abdomen$|^spine$/i),
          saved: [],
        },
      };
    } else {
      this.rig = buildProceduralCharacter({
        shirt: isLocal ? 0x3d8bff : isBot ? 0x8f969e : pick(SHIRTS, h, 0xe4572e),
        skin: pick(SKIN, h >>> 8, 0xf1c27d),
        pants: pick(PANTS, h >>> 12, 0x2d3142),
        hair: pick(HAIR, h >>> 16, 0x2b1d14),
        ring: ringColor,
      });
      this.flashMats.push(this.rig.material);
      this.body.add(this.rig.mesh);
    }
    // Ground ring: blue for you, red for everyone else.
    this.ringMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.52, 0.64, 28).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: ringColor, transparent: true, opacity: 0.85 }),
    );
    this.ringMesh.position.y = 0.06;
    if (!this.rig) this.root.add(this.ringMesh);
    if (look?.paint) this.setPaint(look.paint);
  }

  /** Appearance: skin tone, hair, top and bottom colours (packed, shared look.ts). */
  setPaint(paint: number): void {
    const p = unpackPaint(paint);
    const pick = (palette: readonly number[], i: number): number | null =>
      i > 0 ? (palette[i - 1] ?? null) : null;
    for (const m of this.flashMats) {
      setPartColor(m, PART.skin, pick(SKIN_TONES, p.tone));
      setPartColor(m, PART.hair, pick(HAIR_COLORS, p.hair));
      setPartColor(m, PART.top, pick(OUTFIT_COLORS, p.top));
      setPartColor(m, PART.bottom, pick(OUTFIT_COLORS, p.bottom));
    }
  }

  /** Action for a clip part (cached per mixer). */
  private action(
    name: AnimName,
    part: 'upper' | 'lower' | 'full',
    once = false,
  ): THREE.AnimationAction | null {
    const g = this.glb;
    const set = g?.asset.clips[name];
    if (!g || !set) return null;
    const key = `${name}:${part}`;
    let a = g.actions.get(key);
    if (!a) {
      a = g.mixer.clipAction(set[part]);
      if (once) {
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
      }
      g.actions.set(key, a);
    }
    return a;
  }

  setWeapon(id: string): void {
    const wid: WeaponId = isWeaponId(id) ? id : 'fists';
    if (wid === this.weaponId) return;
    this.weaponId = wid;
    this.weaponObj?.removeFromParent();
    this.weaponObj = createWeaponMesh(wid, this.models);
    if (!this.weaponObj) return;
    if (this.rig) {
      this.weaponObj.rotation.x = Math.PI / 2;
      this.rig.hand.add(this.weaponObj);
    } else {
      this.root.add(this.weaponObj); // follows the hand in world space (see attachWeapon)
    }
    this.weaponObj.traverse((o) => {
      if (o instanceof THREE.Mesh) o.castShadow = this.castsShadow;
    });
  }

  /** Far-away characters skip the shadow pass (draw-call budget). */
  setCastShadow(cast: boolean): void {
    if (cast === this.castsShadow) return;
    this.castsShadow = cast;
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh && o !== this.ringMesh) o.castShadow = cast;
    });
  }

  /** Attack feedback (called for predicted local attacks and server swing/shot events). */
  playAttack(weapon: string, combo: number): void {
    this.lastAttackAt = this.time;
    const cls = weaponClass(weapon);
    if (cls === 'gun')
      this.startOneShot(weapon === 'pistol' || weapon === 'smg' ? 'shootGun' : 'shootShotgun', 0.22, false);
    else if (cls === 'melee') this.startOneShot(weapon === 'knife' ? 'slash' : 'swing', 0.5, false);
    else if (combo >= 3) this.startOneShot('kick', 0.5, true);
    else this.startOneShot(combo === 2 ? 'punchLeft' : 'punchRight', 0.36, false);
    this.actionKind = cls === 'gun' ? 'shoot' : cls === 'melee' ? 'swing' : 'punch';
    this.actionT = 0;
    this.actionDur = cls === 'gun' ? 0.18 : cls === 'melee' ? 0.36 : combo >= 3 ? 0.34 : 0.22;
  }

  /** Throw / interact gesture (grenades, pickups). */
  playGesture(): void {
    this.lastAttackAt = this.time;
    this.startOneShot('interact', 0.45, false);
  }

  flash(): void {
    this.flashTime = 0.14;
    if (!this.oneShot) this.startOneShot('hit', 0.3, false);
    if (this.actionKind === 'none') {
      this.actionKind = 'hit';
      this.actionT = 0;
      this.actionDur = 0.2;
    }
  }

  private startOneShot(anim: AnimName, duration: number, fullBody: boolean): void {
    const g = this.glb;
    if (!g || this.dead) return;
    const up = this.action(anim, 'upper', true);
    if (!up) return;
    const clipDur = up.getClip().duration || duration;
    g.upper.current = null; // force a restart even if the same one-shot repeats
    g.upper.set(up, 0.06, clipDur / duration);
    if (fullBody) {
      const low = this.action(anim, 'lower', true);
      if (low) {
        g.lower.current = null;
        g.lower.set(low, 0.06, clipDur / duration);
      }
    }
    this.oneShot = { anim, until: this.time + duration, fullBody };
  }

  update(dt: number, st: CharacterFrameState): void {
    this.time += dt;
    this.setWeapon(st.weapon);
    this.root.position.set(st.x, Math.max(0, st.height), st.z);

    // Velocity from position deltas (works for predicted and interpolated characters alike).
    if (dt > 0 && this.yawInit) {
      const k = 1 - Math.exp(-14 * dt);
      this.velX += ((st.x - this.lastX) / dt - this.velX) * k;
      this.velZ += ((st.z - this.lastZ) / dt - this.velZ) * k;
    }
    this.lastX = st.x;
    this.lastZ = st.z;
    const speed = Math.hypot(this.velX, this.velZ);
    const moving = speed > 0.6;
    const moveAngle = Math.atan2(this.velZ, this.velX);

    // Facing: run direction, unless attacking / aiming a gun while standing.
    const cls = weaponClass(this.weaponId);
    const aiming = this.time - this.lastAttackAt < AIM_HOLD || (cls === 'gun' && !moving);
    const target = st.rolling || (moving && !aiming) ? moveAngle : st.aim;
    if (!this.yawInit) {
      this.yaw = st.aim;
      this.yawInit = true;
    }
    if (st.alive && (moving || aiming || st.rolling)) {
      const rate = aiming ? TURN_RATE_ATTACK : TURN_RATE;
      this.yaw = lerpAngle(this.yaw, target, Math.min(1, rate * dt));
    }
    this.body.rotation.y = Math.PI / 2 - this.yaw;

    // Hit flash + spawn-protection blink.
    if (this.flashTime > 0) this.flashTime = Math.max(0, this.flashTime - dt);
    const f = this.flashTime > 0 ? 0.9 : 0;
    for (const m of this.flashMats) m.emissive.setRGB(f, f * 0.2, f * 0.15);
    const blinkOn = !st.alive || !st.protected || Math.floor(this.time * 8) % 2 === 0;
    const inDumpster = st.alive && st.stealth === 3;
    const visible = blinkOn && !inDumpster;
    this.body.visible = visible;
    this.ringMesh.visible = st.alive;
    this.setGhost(st.alive && st.stealth === 2 ? 0.5 : inDumpster ? 0.35 : 1, dt);
    const wantCrouch = st.alive && st.crouching && !st.rolling && !st.airborne ? 1 : 0;
    this.crouchW += (wantCrouch - this.crouchW) * Math.min(1, dt * 12);
    if (this.weaponObj) this.weaponObj.visible = visible && st.alive;
    if (this.oneShot && this.time >= this.oneShot.until) this.oneShot = null;
    if (this.actionKind !== 'none') {
      this.actionT += dt;
      if (this.actionT >= this.actionDur) this.actionKind = 'none';
    }

    if (this.glb) this.updateGlb(dt, this.glb, st, speed, moving, moveAngle, aiming, cls);
    else this.updateProcedural(dt, st, speed);
  }

  private updateGlb(
    dt: number,
    g: GlbRig,
    st: CharacterFrameState,
    speed: number,
    moving: boolean,
    moveAngle: number,
    aiming: boolean,
    cls: WeaponClass,
  ): void {
    if (!st.alive) {
      if (!this.dead) {
        this.dead = true;
        this.oneShot = null;
        g.lower.set(this.action('death', 'lower', true), 0.1);
        g.upper.set(this.action('death', 'upper', true), 0.1);
      }
      restoreCrouch(g.crouch);
      g.mixer.update(dt);
      return;
    }
    if (this.dead) {
      this.dead = false;
      g.mixer.stopAllAction();
      g.lower.current = null;
      g.upper.current = null;
    }

    // ---- Legs ----
    let legs: AnimName = 'idle';
    let legScale = 1;
    let legFrozen = false;
    if (st.rolling) {
      legs = 'roll';
      legScale = 1.6;
    } else if (st.airborne) {
      legs = 'run';
      legFrozen = true; // mid-stride pose while airborne
    } else if (moving) {
      const rel = angleDiff(this.yaw, moveAngle);
      const a = Math.abs(rel);
      legs =
        a < Math.PI / 4
          ? speed < 3
            ? 'walk'
            : 'run'
          : a > (3 * Math.PI) / 4
            ? 'runBack'
            : rel > 0
              ? 'runRight'
              : 'runLeft';
      legScale = Math.max(0.6, Math.min(1.6, speed / RUN_SPEED_REF)) * (st.sprinting ? 1.15 : 1);
    }
    if (this.oneShot?.fullBody !== true) {
      const legAction = this.action(legs, 'lower');
      g.lower.set(legAction, 0.15, legFrozen ? 0 : legScale);
      if (legFrozen && legAction) legAction.time = legAction.getClip().duration * 0.3;
    }

    // ---- Upper body ----
    if (!this.oneShot) {
      let arms: AnimName = legs;
      let armScale = legScale;
      if (!st.rolling && !st.airborne) {
        if (cls === 'gun') {
          arms = aiming ? (moving ? 'runShoot' : 'aimGun') : moving ? 'run' : 'idleGun';
          armScale = moving ? legScale : 1;
        } else if (cls === 'melee' && !moving) {
          arms = 'idleMelee';
          armScale = 1;
        }
      }
      g.upper.set(this.action(arms, 'upper'), 0.15, legFrozen ? 0 : armScale);
    }

    restoreCrouch(g.crouch);
    g.mixer.update(dt);
    this.applyCrouch(g);
    this.attachWeapon(g);
  }

  /** Bends the legs and lowers the body on top of whatever the animation is doing. */
  private applyCrouch(g: GlbRig): void {
    const w = this.crouchW;
    this.body.position.y = -CROUCH_DROP * w;
    if (w < 0.01) return;
    const c = g.crouch;
    for (const bone of [c.spine, ...c.thighs, ...c.shins, ...c.feet]) {
      if (bone) c.saved.push({ bone, q: bone.quaternion.clone() });
    }
    this.root.updateMatrixWorld(true);
    // Pitch axis in world space (body faces +Z locally; positive = bend forward).
    vAxis.set(-1, 0, 0).applyQuaternion(this.body.getWorldQuaternion(qHand)).normalize();
    if (g.crouch.spine) rotateBoneWorld(g.crouch.spine, vAxis, CROUCH_LEAN * w);
    for (const b of g.crouch.thighs) rotateBoneWorld(b, vAxis, CROUCH_THIGH * w);
    for (const b of g.crouch.shins) rotateBoneWorld(b, vAxis, CROUCH_SHIN * w);
    for (const b of g.crouch.feet) rotateBoneWorld(b, vAxis, CROUCH_FOOT * w);
  }

  /** Fades the character (your own body while hidden), so you can still see yourself. */
  private setGhost(target: number, dt: number): void {
    this.ghost += (target - this.ghost) * Math.min(1, dt * 10);
    if (Math.abs(this.ghost - target) < 0.01) this.ghost = target;
    const transparent = this.ghost < 0.999;
    for (const m of this.flashMats) {
      if (m.transparent !== transparent) {
        m.transparent = transparent;
        m.needsUpdate = true;
      }
      m.opacity = this.ghost;
      m.depthWrite = !transparent;
    }
    const ring = this.ringMesh.material;
    if (ring instanceof THREE.MeshBasicMaterial) ring.opacity = 0.85 * this.ghost;
  }

  /** Held weapon follows the right hand (grip between wrist and palm, calibrated rotation). */
  private attachWeapon(g: GlbRig): void {
    const w = this.weaponObj;
    if (!w || !g.wrist) return;
    this.root.updateMatrixWorld(true);
    g.wrist.getWorldPosition(vA);
    if (g.palm) {
      g.palm.getWorldPosition(vB);
      vA.lerp(vB, 0.55);
    }
    g.wrist.getWorldQuaternion(qHand).multiply(g.asset.gripOffset);
    w.position.copy(this.root.worldToLocal(vA));
    w.quaternion.copy(qHand);
  }

  private updateProcedural(dt: number, st: CharacterFrameState, speed: number): void {
    const rig = this.rig;
    if (!rig) return;
    rig.ring.scale.setScalar(st.alive ? 1 : 0.0001);
    if (!st.alive) {
      this.deathT = Math.min(1, this.deathT + dt / 0.45);
      const e = 1 - (1 - this.deathT) ** 3;
      rig.hips.rotation.set(-e * (Math.PI / 2), 0, 0);
      rig.hips.position.y = PROCEDURAL_HIP_Y - e * 0.62;
      rig.armL.rotation.set(-e * 2.6, 0, 0);
      rig.armR.rotation.set(-e * 2.6, 0, 0);
      return;
    }
    this.deathT = 0;
    const running = speed > 0.5;
    this.phase += dt * (running ? 11 : 2);
    const swing = running ? Math.sin(this.phase) * 0.8 : 0;
    rig.legL.rotation.x = swing;
    rig.legR.rotation.x = -swing;
    rig.hips.rotation.set(st.rolling ? -this.phase * 2 : 0, 0, 0);
    rig.hips.position.y = PROCEDURAL_HIP_Y + (running ? Math.abs(Math.cos(this.phase)) * 0.06 : 0);
    rig.torso.rotation.set(running ? 0.12 : 0, 0, 0);
    rig.armL.rotation.set(-swing * 0.8, 0, 0);
    const holdingGun = weaponClass(this.weaponId) === 'gun';
    let armR = holdingGun ? -Math.PI / 2 : swing * 0.8;
    let torsoY = 0;
    const t = this.actionDur > 0 ? Math.min(1, this.actionT / this.actionDur) : 0;
    const k = Math.sin(t * Math.PI);
    if (this.actionKind === 'punch') {
      armR = (-Math.PI / 2) * k - 0.1;
      torsoY = -0.35 * k;
    } else if (this.actionKind === 'swing') {
      armR = -Math.PI / 2;
      torsoY = 1.1 - 2.2 * t;
    } else if (this.actionKind === 'shoot') {
      armR = -Math.PI / 2 - k * 0.35;
    } else if (this.actionKind === 'hit') {
      rig.torso.rotation.x = -0.35 * k;
    }
    rig.armR.rotation.set(armR, 0, 0);
    rig.torso.rotation.y = torsoY;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.glb?.mixer.stopAllAction();
    if (this.rig) {
      this.rig.mesh.geometry.dispose();
      this.rig.material.dispose();
    }
  }
}
