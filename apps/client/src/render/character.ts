/**
 * A character in the world. Uses the Quaternius GLB (with AnimationMixer) when present, otherwise a
 * procedural low-poly humanoid with code-driven animation. Both expose the same API.
 */
import * as THREE from 'three';
import { isWeaponId, type WeaponId } from '@street-arena/shared';
import type { AnimName, ModelLibrary } from './assets';
import { createWeaponMesh } from './weaponMeshes';

const SHIRTS = [0xe4572e, 0x29a19c, 0xf3a712, 0x5b8def, 0xa23b72, 0x4caf50, 0xff7f50, 0x8e7dbe];
const SKIN = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac];

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

type Action = 'none' | 'punch' | 'swing' | 'shoot' | 'hit';

interface Rig {
  hips: THREE.Group;
  torso: THREE.Group;
  head: THREE.Mesh;
  armL: THREE.Group;
  armR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  hand: THREE.Group;
}

const geo = {
  torso: new THREE.BoxGeometry(0.52, 0.62, 0.3),
  head: new THREE.BoxGeometry(0.34, 0.34, 0.34),
  limb: new THREE.BoxGeometry(0.16, 0.62, 0.16),
  leg: new THREE.BoxGeometry(0.2, 0.82, 0.22),
  hair: new THREE.BoxGeometry(0.36, 0.1, 0.36),
};

export class CharacterView {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private rig: Rig | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<AnimName, THREE.AnimationAction>();
  private current: AnimName | null = null;
  private readonly flashMats: THREE.MeshStandardMaterial[] = [];
  private flashTime = 0;
  private weaponId: WeaponId = 'fists';
  private weaponObj: THREE.Object3D | null = null;
  private handBone: THREE.Object3D | null = null;
  private phase = 0;
  private action: Action = 'none';
  private actionTime = 0;
  private actionDur = 0;
  private dead = false;
  private deathT = 0;
  private speed = 0;
  private protectedBlink = false;
  private time = 0;
  private readonly ring: THREE.Mesh;

  constructor(
    readonly id: string,
    private readonly models: ModelLibrary,
    isLocal: boolean,
    isBot: boolean,
  ) {
    this.root.add(this.body);
    const h = hash(id);
    const shirt = isLocal ? 0x3d8bff : isBot ? 0x9aa0a6 : (SHIRTS[h % SHIRTS.length] ?? 0xe4572e);
    const asset = models.character;
    if (asset) {
      const obj = asset.create();
      obj.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.castShadow = true;
          o.frustumCulled = false;
          const src = Array.isArray(o.material) ? o.material : [o.material];
          const cloned = src.map((m: THREE.Material) => {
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
        if (name === 'death') {
          a.setLoop(THREE.LoopOnce, 1);
          a.clampWhenFinished = true;
        } else if (name !== 'idle' && name !== 'run') {
          a.setLoop(THREE.LoopOnce, 1);
        }
        this.actions.set(name, a);
      }
      this.play('idle');
    } else {
      this.rig = this.buildRig(shirt, SKIN[(h >>> 8) % SKIN.length] ?? 0xf1c27d);
    }

    // Ground ring: blue for you, red for enemies — readable from the isometric camera.
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.5, 0.62, 28).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: isLocal ? 0x3d8bff : 0xff4d4d, transparent: true, opacity: 0.75 }),
    );
    this.ring.position.y = 0.06;
    this.root.add(this.ring);
  }

  private buildRig(shirtColor: number, skinColor: number): Rig {
    const shirt = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.8 });
    const skin = new THREE.MeshStandardMaterial({ color: skinColor, roughness: 0.7 });
    const pants = new THREE.MeshStandardMaterial({ color: 0x2d3142, roughness: 0.9 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x2b1d14, roughness: 0.9 });
    this.flashMats.push(shirt, skin, pants);

    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, y: number): THREE.Mesh => {
      const x = new THREE.Mesh(g, m);
      x.position.y = y;
      x.castShadow = true;
      return x;
    };
    const hips = new THREE.Group();
    hips.position.y = 0.86;
    const torso = new THREE.Group();
    torso.add(mesh(geo.torso, shirt, 0.31));
    hips.add(torso);
    const head = mesh(geo.head, skin, 0.82);
    head.add(mesh(geo.hair, hairMat, 0.19));
    torso.add(head);

    const limb = (
      x: number,
      y: number,
      m: THREE.Material,
      g: THREE.BufferGeometry,
      len: number,
    ): THREE.Group => {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, 0);
      const part = mesh(g, m, -len / 2);
      pivot.add(part);
      return pivot;
    };
    const armL = limb(-0.35, 0.56, shirt, geo.limb, 0.62);
    const armR = limb(0.35, 0.56, shirt, geo.limb, 0.62);
    torso.add(armL, armR);
    const hand = new THREE.Group();
    hand.position.set(0, -0.6, 0.04);
    armR.add(hand);
    const legL = limb(-0.13, 0, pants, geo.leg, 0.82);
    const legR = limb(0.13, 0, pants, geo.leg, 0.82);
    hips.add(legL, legR);
    this.body.add(hips);
    return { hips, torso, head, armL, armR, legL, legR, hand };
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
      // Hand points down (-Y); the weapon's forward (+Z) should point along the forearm.
      this.weaponObj.rotation.x = Math.PI / 2;
      this.rig.hand.add(this.weaponObj);
    } else if (this.handBone) {
      this.handBone.add(this.weaponObj);
    } else {
      this.weaponObj.position.set(0.3, 1.0, 0.35);
      this.body.add(this.weaponObj);
    }
  }

  /** Aim angle (x/z convention) → yaw. */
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
    this.ring.visible = !dead;
    if (this.mixer) {
      if (dead) this.play('death', 0.1);
      else {
        this.current = null;
        this.mixer.stopAllAction();
        this.play('idle', 0);
      }
    }
    if (!dead) this.body.rotation.x = 0;
  }

  playAttack(weapon: string, combo: number): void {
    const kind: Action =
      weapon === 'pistol' || weapon === 'shotgun' ? 'shoot' : weapon === 'fists' ? 'punch' : 'swing';
    this.action = kind;
    this.actionTime = 0;
    this.actionDur = kind === 'shoot' ? 0.18 : kind === 'punch' ? (combo >= 3 ? 0.32 : 0.22) : 0.36;
    this.phase += combo === 2 ? Math.PI : 0;
    if (this.mixer) {
      const a = this.actions.get(kind) ?? this.actions.get('punch');
      if (a) {
        a.reset().setEffectiveWeight(1).fadeIn(0.05).play();
      }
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
    // hit flash
    if (this.flashTime > 0) this.flashTime = Math.max(0, this.flashTime - dt);
    const f = this.flashTime > 0 ? 1 : 0;
    for (const m of this.flashMats) {
      m.emissive.setRGB(f, f * 0.25, f * 0.2);
    }
    // spawn protection blink
    this.body.visible = !this.protectedBlink || Math.floor(this.time * 8) % 2 === 0;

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
      this.deathT = Math.min(1, this.deathT + dt / 0.4);
      const e = 1 - (1 - this.deathT) ** 3;
      this.body.rotation.x = -e * (Math.PI / 2);
      this.body.position.y = e * 0.15;
      return;
    }
    this.body.position.y = 0;

    const running = this.speed > 0.5;
    this.phase += dt * (running ? 11 : 2);
    const swing = running ? Math.sin(this.phase) * 0.8 : 0;
    rig.legL.rotation.x = swing;
    rig.legR.rotation.x = -swing;
    rig.hips.position.y =
      0.86 + (running ? Math.abs(Math.cos(this.phase)) * 0.06 : Math.sin(this.phase) * 0.01);
    rig.torso.rotation.x = running ? 0.12 : 0;
    rig.armL.rotation.set(-swing * 0.8, 0, 0);

    const holdingGun = this.weaponId === 'pistol' || this.weaponId === 'shotgun';
    let armR = holdingGun ? -Math.PI / 2 : swing * 0.8;
    let armRz = 0;
    let torsoY = 0;
    const t = this.actionDur > 0 ? this.actionTime / this.actionDur : 0;
    switch (this.action) {
      case 'punch': {
        const k = Math.sin(Math.min(1, t) * Math.PI);
        armR = (-Math.PI / 2) * k - 0.2;
        torsoY = -0.35 * k;
        if (this.phase % (Math.PI * 2) > Math.PI) {
          rig.armL.rotation.x = (-Math.PI / 2) * k;
          armR = swing * 0.5;
          torsoY = 0.35 * k;
        }
        break;
      }
      case 'swing': {
        const k = Math.min(1, t);
        armR = -Math.PI / 2;
        armRz = 0;
        torsoY = 1.1 - 2.2 * k;
        break;
      }
      case 'shoot':
        armR = -Math.PI / 2 - Math.sin(Math.min(1, t) * Math.PI) * 0.35;
        break;
      case 'hit':
        rig.torso.rotation.x = -0.35 * Math.sin(Math.min(1, t) * Math.PI);
        break;
      case 'none':
        break;
    }
    rig.armR.rotation.set(armR, 0, armRz);
    rig.torso.rotation.y = torsoY;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.mixer?.stopAllAction();
  }
}
