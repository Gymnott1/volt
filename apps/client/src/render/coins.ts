/** Instanced coins (1 draw call per coin type) that spin, bob and pop in. */
import * as THREE from 'three';
import type { CoinView, SchemaMap } from '../net/stateTypes';

const INITIAL_CAPACITY = 256;
const POP_TIME = 0.25;

function coinMesh(color: number, emissive: number, radius: number, capacity: number): THREE.InstancedMesh {
  const geo = new THREE.CylinderGeometry(radius, radius, 0.07, 18).rotateX(Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({
    color,
    emissive,
    emissiveIntensity: 0.45,
    metalness: 0.7,
    roughness: 0.28,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, capacity);
  mesh.count = 0;
  mesh.castShadow = false;
  mesh.frustumCulled = false;
  return mesh;
}

const tmp = new THREE.Object3D();

export class CoinRenderer {
  readonly group = new THREE.Group();
  private silver: THREE.InstancedMesh;
  private gold: THREE.InstancedMesh;
  private capacity = INITIAL_CAPACITY;
  private readonly firstSeen = new Map<string, number>();

  constructor() {
    this.silver = coinMesh(0xe9eef4, 0x8a96a3, 0.26, this.capacity);
    this.gold = coinMesh(0xffc83d, 0xb36b00, 0.34, this.capacity);
    this.group.add(this.silver, this.gold);
  }

  private grow(needed: number): void {
    while (this.capacity < needed) this.capacity *= 2;
    for (const old of [this.silver, this.gold]) {
      old.removeFromParent();
      old.dispose();
    }
    this.silver = coinMesh(0xe9eef4, 0x8a96a3, 0.26, this.capacity);
    this.gold = coinMesh(0xffc83d, 0xb36b00, 0.34, this.capacity);
    this.group.add(this.silver, this.gold);
  }

  update(coins: SchemaMap<CoinView>, time: number): void {
    if (coins.size > this.capacity) this.grow(coins.size);
    let s = 0;
    let g = 0;
    const seen = new Set<string>();
    coins.forEach((c, id) => {
      seen.add(id);
      let born = this.firstSeen.get(id);
      if (born === undefined) {
        born = time;
        this.firstSeen.set(id, born);
      }
      const age = time - born;
      const pop = age < POP_TIME ? Math.sin((age / POP_TIME) * Math.PI * 0.75) / Math.sin(Math.PI * 0.75) : 1;
      const phase = (c.x * 7.13 + c.z * 3.71) % (Math.PI * 2);
      tmp.position.set(c.x, 0.55 + Math.sin(time * 2.4 + phase) * 0.12, c.z);
      tmp.rotation.set(0, time * 2.2 + phase, 0);
      tmp.scale.setScalar(Math.max(0.001, pop));
      tmp.updateMatrix();
      if (c.gold) this.gold.setMatrixAt(g++, tmp.matrix);
      else this.silver.setMatrixAt(s++, tmp.matrix);
    });
    for (const id of this.firstSeen.keys()) if (!seen.has(id)) this.firstSeen.delete(id);
    this.silver.count = s;
    this.gold.count = g;
    this.silver.instanceMatrix.needsUpdate = true;
    this.gold.instanceMatrix.needsUpdate = true;
  }
}
