/**
 * A character in the world. Uses the Quaternius GLB (AnimationMixer) when present, otherwise the
 * procedural single-mesh humanoid with code-driven animation. Both expose the same API.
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

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function pick<T>(arr: readonly T[], n: number, fallback: T): T {
  return arr[n % arr.length] ?? fallback;
}

type Action = 'none' | 'punch' | 'swing' | 'shoot' | 'hit';

export class CharacterView {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private rig: ProceduralRig | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<AnimName, THREE.AnimationAction>();
  private current: AnimName | null = null;
  private readonly flashMats: THREE.MeshStandardMaterial[] = [];
  private flashTime = 0;
  private weaponId: WeaponId = 'fists';
  private weaponObj: THREE.Object3D | null = null;
  private handBone: THREE.Object3D | null = null;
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

  constructor(
    readonly id: string,
    private readonly models: ModelLibrary,
    isLocal: boolean,
    isBot: boolean,
  ) {
    this.root.add(this.body);
    const h = hash(id);
    const ringColor = isLocal ? 0x3d8bff : 0xff4d4d;
    const asset = models.character;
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
        if (!this.handBone && /hand.?r|righthand|hand_r|wrist.?r/i.test(o.name)) this.handBone = o;
      });
      this.body.add(obj);
      this.mixer = new THREE.AnimationMixer(obj);
      for (const [name, clip] of Object.entries(asset.clips) as [AnimName, THREE.AnimationClip][]) {
        const a = this.mixer.clipAction(clip);
        if (name !== 'idle' && name !== 'run') {
          a.setLoop(THREE.LoopOnce, 1);
          a.clampWhenFinished = name === 'death';
        }
        this.actions.set(name, a);
      }
      this.play('idle');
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

  private play(name: AnimName, fade = 0.15): void {
    if (this.current === name) return;
    const next = this.actions.get(name);
    if (!next) return;
    const prev = this.current ? this.actions.get(this.current) : undefined;
    next.reset().fadeIn(fade).play();
    if (prev && prev !== next) prev.fadeOut(fade);
    this.current = name;
  }

  setWeapon(id: string): void {
    const wid: WeaponId = isWeaponId(id) ? id : 'fists';
    if (wid === this.weaponId) return;
    this.weaponId = wid;
    if (this.weaponObj) this.weaponObj.removeFromParent();
    this.weaponObj = createWeaponMesh(wid, this.models);
    if (!this.weaponObj) return;
    if (this.rig) {
      // The hand bone points down (-Y); lay the weapon's forward (+Z) along the forearm.
      this.weaponObj.rotation.x = Math.PI / 2;
      this.rig.hand.add(this.weaponObj);
    } else if (this.handBone) {
      this.handBone.add(this.weaponObj);
    } else {
      this.weaponObj.position.set(0.3, 1.0, 0.35);
      this.body.add(this.weaponObj);
    }
  }

  /** Aim angle (x/z convention: dir = (cos, sin)) → yaw. Models face +Z. */
  setTransform(x: number, z: number, aim: number): void {
    this.root.position.set(x, 0, z);
    this.body.rotation.y = Math.PI / 2 - aim;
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
    if (this.mixer) {
      if (dead) this.play('death', 0.1);
      else {
        this.current = null;
        this.mixer.stopAllAction();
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
    if (this.mixer) {
      const a = this.actions.get(kind) ?? this.actions.get('punch');
      a?.reset().fadeIn(0.05).play();
    }
  }

  flash(): void {
    this.flashTime = 0.14;
    if (this.mixer) this.actions.get('hit')?.reset().fadeIn(0.05).play();
    else if (this.action === 'none') {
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

    if (this.action !== 'none') {
      this.actionTime += dt;
      if (this.actionTime >= this.actionDur) this.action = 'none';
    }

    if (this.mixer) {
      if (!this.dead) this.play(this.speed > 0.5 ? 'run' : 'idle');
      this.mixer.update(dt);
      return;
    }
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
    this.mixer?.stopAllAction();
    if (this.rig) {
      this.rig.mesh.geometry.dispose();
      this.rig.material.dispose();
    }
  }
}
