/**
 * A character in the world. Uses the CC0 animated humans (Quaternius) when present — one of the
 * variants is picked per player — otherwise the procedural single-mesh humanoid.
 * Both expose the same API.
 */
import * as THREE from 'three';
import { isWeaponId, type WeaponId } from '@street-arena/shared';
import type { AnimName, ModelLibrary } from './assets';
import { buildProceduralCharacter, PROCEDURAL_HIP_Y, type ProceduralRig } from './proceduralCharacter';
import { createWeaponMesh } from './weaponMeshes';

const SHIRTS = [0xe4572e, 0x29a19c, 0xf3a712, 0x8e5bd8, 0xa23b72, 0x4caf50, 0xff7f50, 0x2bb3c0];
const SKIN = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac];
const PANTS = [0x2d3142, 0x3b4a5a, 0x4a3b2d, 0x1f2a36];
const HAIR = [0x2b1d14, 0x0f0f0f, 0x6b4423, 0xc9a25f, 0x8a3324];
const LOCAL_SHIRT = 0x3d8bff;
const BOT_SHIRT = 0x8f969e;

/** One-shot clip durations (seconds), matched to the weapon cooldowns. */
const ONE_SHOT_DURATION: Partial<Record<AnimName, number>> = { punch: 0.38, swing: 0.5, hit: 0.3 };

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function pick<T>(arr: readonly T[], n: number, fallback: T): T {
  return arr[n % arr.length] ?? fallback;
}

type Action = 'none' | 'punch' | 'swing' | 'shoot' | 'hit';

interface GlbRig {
  mixer: THREE.AnimationMixer;
  actions: Map<AnimName, THREE.AnimationAction>;
  upperR: THREE.Object3D | null;
  lowerR: THREE.Object3D | null;
  handR: THREE.Object3D | null;
  upperL: THREE.Object3D | null;
  lowerL: THREE.Object3D | null;
  handL: THREE.Object3D | null;
}

// Scratch objects (no per-frame allocation).
const vA = new THREE.Vector3();
const vB = new THREE.Vector3();
const vDir = new THREE.Vector3();
const vFwd = new THREE.Vector3();
const vUp = new THREE.Vector3(0, 1, 0);
const vRight = new THREE.Vector3();
const qDelta = new THREE.Quaternion();
const qWorld = new THREE.Quaternion();
const qParent = new THREE.Quaternion();
const mLook = new THREE.Matrix4();
const ORIGIN = new THREE.Vector3();

/** Rotates `bone` (in world space) so the direction bone → child points along `dir`. */
function pointBone(bone: THREE.Object3D, child: THREE.Object3D, dir: THREE.Vector3): void {
  const parent = bone.parent;
  if (!parent) return;
  bone.getWorldPosition(vA);
  child.getWorldPosition(vB);
  const cur = vB.sub(vA);
  if (cur.lengthSq() < 1e-10) return;
  qDelta.setFromUnitVectors(cur.normalize(), dir);
  bone.getWorldQuaternion(qWorld).premultiply(qDelta);
  parent.getWorldQuaternion(qParent).invert();
  bone.quaternion.copy(qParent.multiply(qWorld));
  bone.updateMatrixWorld(true);
}

function findBone(root: THREE.Object3D, pattern: RegExp): THREE.Object3D | null {
  let found: THREE.Object3D | null = null;
  root.traverse((o) => {
    if (!found && o instanceof THREE.Bone && pattern.test(o.name)) found = o;
  });
  return found;
}

export class CharacterView {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private rig: ProceduralRig | null = null;
  private glb: GlbRig | null = null;
  private current: AnimName | null = null;
  private oneShot: AnimName | null = null;
  private readonly flashMats: THREE.MeshStandardMaterial[] = [];
  private flashTime = 0;
  private weaponId: WeaponId = 'fists';
  private weaponObj: THREE.Object3D | null = null;
  private ringMesh: THREE.Mesh | null = null;
  private phase = 0;
  private action: Action = 'none';
  private actionTime = 0;
  private actionDur = 0;
  private altHand = false;
  private dead = false;
  private deathT = 0;
  private speed = 0;
  private protectedBlink = false;
  private time = 0;
  private castsShadow = true;

  constructor(
    readonly id: string,
    private readonly models: ModelLibrary,
    isLocal: boolean,
    isBot: boolean,
  ) {
    this.root.add(this.body);
    const h = hash(id);
    const ringColor = isLocal ? 0x3d8bff : 0xff4d4d;
    const asset = models.characters.length > 0 ? models.characters[h % models.characters.length] : undefined;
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
      const mixer = new THREE.AnimationMixer(obj);
      const actions = new Map<AnimName, THREE.AnimationAction>();
      for (const [name, clip] of Object.entries(asset.clips) as [AnimName, THREE.AnimationClip][]) {
        const a = mixer.clipAction(clip);
        if (name !== 'idle' && name !== 'run') {
          a.setLoop(THREE.LoopOnce, 1);
          a.clampWhenFinished = name === 'death';
          const d = ONE_SHOT_DURATION[name];
          if (d) a.setDuration(d);
        }
        actions.set(name, a);
      }
      mixer.addEventListener('finished', (e) => {
        if (this.oneShot && e.action === actions.get(this.oneShot)) this.oneShot = null;
      });
      this.glb = {
        mixer,
        actions,
        upperR: findBone(obj, /upper.?arm.?r$/i),
        lowerR: findBone(obj, /lower.?arm.?r$/i),
        handR: findBone(obj, /hand.?r$/i),
        upperL: findBone(obj, /upper.?arm.?l$/i),
        lowerL: findBone(obj, /lower.?arm.?l$/i),
        handL: findBone(obj, /hand.?l$/i),
      };
      this.play('idle', 0);
      this.ringMesh = new THREE.Mesh(
        new THREE.RingGeometry(0.52, 0.64, 28).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: ringColor }),
      );
      this.ringMesh.position.y = 0.06;
      this.root.add(this.ringMesh);
    } else {
      this.rig = buildProceduralCharacter({
        shirt: isLocal ? LOCAL_SHIRT : isBot ? BOT_SHIRT : pick(SHIRTS, h, 0xe4572e),
        skin: pick(SKIN, h >>> 8, 0xf1c27d),
        pants: pick(PANTS, h >>> 12, 0x2d3142),
        hair: pick(HAIR, h >>> 16, 0x2b1d14),
        ring: ringColor,
      });
      this.flashMats.push(this.rig.material);
      this.body.add(this.rig.mesh);
    }
  }

  /** Crossfades to a looping/base animation (GLB only). */
  private play(name: AnimName, fade = 0.15): void {
    const g = this.glb;
    if (!g || this.current === name) return;
    const next = g.actions.get(name);
    if (!next) return;
    const prev = this.current ? g.actions.get(this.current) : undefined;
    next.reset().setEffectiveWeight(1).fadeIn(fade).play();
    if (prev && prev !== next) prev.fadeOut(fade);
    this.current = name;
  }

  private playOneShot(name: AnimName): boolean {
    const g = this.glb;
    const a = g?.actions.get(name);
    if (!g || !a) return false;
    this.oneShot = name;
    this.play(name, 0.06);
    a.reset().play();
    return true;
  }

  setWeapon(id: string): void {
    const wid: WeaponId = isWeaponId(id) ? id : 'fists';
    if (wid === this.weaponId) return;
    this.weaponId = wid;
    if (this.weaponObj) this.weaponObj.removeFromParent();
    this.weaponObj = createWeaponMesh(wid, this.models);
    if (!this.weaponObj) return;
    if (this.rig) {
      // The procedural hand bone points down (-Y); lay the weapon's forward (+Z) along the forearm.
      this.weaponObj.rotation.x = Math.PI / 2;
      this.rig.hand.add(this.weaponObj);
    } else {
      // GLB characters: the weapon follows the hand in world space each frame (see update()).
      this.root.add(this.weaponObj);
    }
  }

  /** Aim angle (x/z convention: dir = (cos, sin)) → yaw. Models face +Z. */
  setTransform(x: number, z: number, aim: number): void {
    this.root.position.set(x, 0, z);
    this.body.rotation.y = Math.PI / 2 - aim;
  }

  /** Toggle shadow casting (far-away characters skip the shadow pass to save draw calls). */
  setCastShadow(cast: boolean): void {
    if (cast === this.castsShadow) return;
    this.castsShadow = cast;
    this.body.traverse((o) => {
      if (o instanceof THREE.Mesh) o.castShadow = cast;
    });
    if (this.weaponObj)
      this.weaponObj.traverse((o) => {
        if (o instanceof THREE.Mesh) o.castShadow = cast;
      });
  }

  setMoving(speed: number): void {
    this.speed = speed;
  }

  setProtected(p: boolean): void {
    this.protectedBlink = p;
  }

  setDead(dead: boolean): void {
    if (dead === this.dead) return;
    this.dead = dead;
    this.deathT = 0;
    if (this.ringMesh) this.ringMesh.visible = !dead;
    if (this.rig) this.rig.ring.scale.setScalar(dead ? 0.0001 : 1);
    if (this.glb) {
      this.oneShot = null;
      if (dead) {
        this.play('death', 0.1);
      } else {
        this.glb.mixer.stopAllAction();
        this.current = null;
        this.play('idle', 0);
      }
    }
  }

  playAttack(weapon: string, combo: number): void {
    const kind: Action =
      weapon === 'pistol' || weapon === 'shotgun' ? 'shoot' : weapon === 'fists' ? 'punch' : 'swing';
    this.action = kind;
    this.actionTime = 0;
    this.actionDur = kind === 'shoot' ? 0.18 : kind === 'punch' ? (combo >= 3 ? 0.34 : 0.22) : 0.36;
    this.altHand = kind === 'punch' && combo === 2;
    if (this.glb && kind !== 'shoot') this.playOneShot(kind);
  }

  flash(): void {
    this.flashTime = 0.14;
    if (this.glb) {
      if (!this.oneShot) this.playOneShot('hit');
    } else if (this.action === 'none') {
      this.action = 'hit';
      this.actionTime = 0;
      this.actionDur = 0.2;
    }
  }

  update(dt: number): void {
    this.time += dt;
    if (this.flashTime > 0) this.flashTime = Math.max(0, this.flashTime - dt);
    const f = this.flashTime > 0 ? 0.9 : 0;
    for (const m of this.flashMats) m.emissive.setRGB(f, f * 0.2, f * 0.15);
    this.body.visible = this.dead || !this.protectedBlink || Math.floor(this.time * 8) % 2 === 0;
    if (this.weaponObj) this.weaponObj.visible = this.body.visible && !this.dead;

    if (this.action !== 'none') {
      this.actionTime += dt;
      if (this.actionTime >= this.actionDur) this.action = 'none';
    }

    if (this.glb) {
      this.updateGlb(dt, this.glb);
      return;
    }
    this.updateProcedural(dt);
  }

  private updateGlb(dt: number, g: GlbRig): void {
    if (!this.dead && !this.oneShot) {
      this.play(this.speed > 0.5 ? 'run' : 'idle');
    }
    g.mixer.update(dt);
    this.root.updateMatrixWorld(true);
    if (this.dead) return;

    // Gun pose: aim the arms forward (solved in world space, independent of the rig's bone axes).
    const holdingGun = this.weaponId === 'pistol' || this.weaponId === 'shotgun';
    if (holdingGun && !this.oneShot) {
      this.body.getWorldDirection(vFwd);
      const recoil =
        this.action === 'shoot' ? Math.sin(Math.min(1, this.actionTime / this.actionDur) * Math.PI) : 0;
      vDir
        .copy(vFwd)
        .addScaledVector(vUp, -0.08 + recoil * 0.35)
        .normalize();
      if (g.upperR && g.lowerR) pointBone(g.upperR, g.lowerR, vDir);
      if (g.lowerR && g.handR) pointBone(g.lowerR, g.handR, vDir);
      if (this.weaponId === 'shotgun' && g.upperL && g.lowerL && g.handL) {
        vRight.crossVectors(vFwd, vUp).normalize(); // character's right (= -X when facing +Z)
        vDir.copy(vFwd).addScaledVector(vRight, 0.45).addScaledVector(vUp, -0.05).normalize();
        pointBone(g.upperL, g.lowerL, vDir);
        pointBone(g.lowerL, g.handL, vDir);
      }
    }

    // Weapon follows the right hand: forward along the forearm, held up a little for melee.
    const w = this.weaponObj;
    if (w && g.handR && g.lowerR) {
      g.handR.getWorldPosition(vB);
      g.lowerR.getWorldPosition(vA);
      vDir.subVectors(vB, vA).normalize();
      if (!holdingGun) {
        this.body.getWorldDirection(vFwd);
        vDir.addScaledVector(vFwd, 0.9).addScaledVector(vUp, 0.35).normalize();
      }
      const up = Math.abs(vDir.dot(vUp)) > 0.95 ? this.body.getWorldDirection(vFwd) : vUp;
      mLook.lookAt(vDir, ORIGIN, up);
      w.quaternion.setFromRotationMatrix(mLook);
      w.position.copy(this.root.worldToLocal(vB));
    }
  }

  private updateProcedural(dt: number): void {
    const rig = this.rig;
    if (!rig) return;

    if (this.dead) {
      this.deathT = Math.min(1, this.deathT + dt / 0.45);
      const e = 1 - (1 - this.deathT) ** 3;
      rig.hips.rotation.set(-e * (Math.PI / 2), 0, 0);
      rig.hips.position.y = PROCEDURAL_HIP_Y - e * 0.62;
      rig.armL.rotation.set(-e * 2.6, 0, 0);
      rig.armR.rotation.set(-e * 2.6, 0, 0);
      rig.legL.rotation.x = 0;
      rig.legR.rotation.x = 0;
      return;
    }

    const running = this.speed > 0.5;
    this.phase += dt * (running ? 11 : 2);
    const swing = running ? Math.sin(this.phase) * 0.8 : 0;
    rig.legL.rotation.x = swing;
    rig.legR.rotation.x = -swing;
    rig.hips.rotation.set(0, 0, 0);
    rig.hips.position.y =
      PROCEDURAL_HIP_Y + (running ? Math.abs(Math.cos(this.phase)) * 0.06 : Math.sin(this.phase) * 0.01);
    rig.torso.rotation.set(running ? 0.12 : 0, 0, 0);
    rig.armL.rotation.set(-swing * 0.8, 0, 0);

    const holdingGun = this.weaponId === 'pistol' || this.weaponId === 'shotgun';
    let armR = holdingGun ? -Math.PI / 2 : swing * 0.8;
    let torsoY = 0;
    const t = this.actionDur > 0 ? Math.min(1, this.actionTime / this.actionDur) : 0;
    const k = Math.sin(t * Math.PI);
    switch (this.action) {
      case 'punch':
        if (this.altHand) {
          rig.armL.rotation.set((-Math.PI / 2) * k - 0.1, 0, 0);
          torsoY = 0.35 * k;
        } else {
          armR = (-Math.PI / 2) * k - 0.1;
          torsoY = -0.35 * k;
        }
        break;
      case 'swing':
        armR = -Math.PI / 2;
        torsoY = 1.1 - 2.2 * t;
        break;
      case 'shoot':
        armR = -Math.PI / 2 - k * 0.35;
        break;
      case 'hit':
        rig.torso.rotation.x = -0.35 * k;
        break;
      case 'none':
        break;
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
