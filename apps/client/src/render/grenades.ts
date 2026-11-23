/** Grenades in flight: arc from the throw to the landing spot, then a blinking fuse. */
import * as THREE from 'three';
import type { GrenadeView, SchemaMap } from '../net/stateTypes';
import type { ModelLibrary } from './assets';
import { createWeaponMesh } from './weaponMeshes';

interface Entry {
  obj: THREE.Object3D;
  light: THREE.Mesh;
}

const ARC_HEIGHT = 2.2;

export class GrenadeRenderer {
  readonly group = new THREE.Group();
  private readonly entries = new Map<string, Entry>();
  private readonly blinkMat = new THREE.MeshBasicMaterial({ color: 0xff3b3b });
  private readonly blinkGeo = new THREE.SphereGeometry(0.06, 8, 6);

  constructor(private readonly models: ModelLibrary) {}

  /** `serverTime` = the client's estimate of the server simulation time (seconds). */
  update(grenades: SchemaMap<GrenadeView>, serverTime: number, time: number): void {
    const seen = new Set<string>();
    grenades.forEach((g, id) => {
      seen.add(id);
      let e = this.entries.get(id);
      if (!e) {
        const obj = new THREE.Group();
        const mesh = createWeaponMesh('grenade', this.models);
        if (mesh) {
          mesh.scale.multiplyScalar(1.6);
          obj.add(mesh);
        }
        const light = new THREE.Mesh(this.blinkGeo, this.blinkMat);
        light.position.y = 0.2;
        obj.add(light);
        this.group.add(obj);
        e = { obj, light };
        this.entries.set(id, e);
      }
      const t = Math.max(0, serverTime - g.t0);
      const k = Math.min(1, g.flight > 0 ? t / g.flight : 1);
      const dist = Math.hypot(g.x1 - g.x0, g.z1 - g.z0);
      const h = 4 * (ARC_HEIGHT * Math.min(1, dist / 10) + 0.4) * k * (1 - k);
      // From the thrower's hand height to the landing height (car roofs etc.).
      const base = (g.y0 + 1.2) * (1 - k) + g.y1 * k;
      e.obj.position.set(g.x0 + (g.x1 - g.x0) * k, 0.12 + base + h, g.z0 + (g.z1 - g.z0) * k);
      e.obj.rotation.set(time * 9 * (1 - k), time * 4 * (1 - k), 0);
      const left = g.explodeAt - serverTime;
      e.light.visible = Math.floor(time * (left < 0.6 ? 16 : 6)) % 2 === 0;
    });
    for (const [id, e] of this.entries) {
      if (!seen.has(id)) {
        e.obj.removeFromParent();
        this.entries.delete(id);
      }
    }
  }
}
