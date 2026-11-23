/**
 * Street detail (visual only, no collision; every kind is one instanced mesh): curbs along the
 * sidewalks, manhole covers and storm drains on the roads, parking-bay lines next to parked cars,
 * wet patches that catch reflections, and lit billboards on poles in the outer belt (district
 * colour, glowing at night).
 */
import * as THREE from 'three';
import { BOX_PROPS, GROUND_ZONES, INTERIOR } from '@street-arena/shared';

function hash(n: number): number {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

function instancedOf(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  mats: THREE.Matrix4[],
  shadows = false,
): THREE.InstancedMesh {
  const im = new THREE.InstancedMesh(geo, mat, Math.max(1, mats.length));
  mats.forEach((m, i) => im.setMatrixAt(i, m));
  im.count = mats.length;
  im.castShadow = shadows;
  im.receiveShadow = true;
  im.instanceMatrix.needsUpdate = true;
  im.computeBoundingSphere();
  return im;
}

const m4 = (x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0): THREE.Matrix4 =>
  new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry),
    new THREE.Vector3(sx, sy, sz),
  );

/** Billboard face: "VOLT // DISTRICT" with an accent stripe, also used as its glow map. */
function billboardTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 192;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createLinearGradient(0, 0, 512, 192);
    grad.addColorStop(0, '#15121c');
    grad.addColorStop(1, '#2a2233');
    g.fillStyle = grad;
    g.fillRect(0, 0, 512, 192);
    g.fillStyle = '#ffffff';
    g.font = 'italic 900 64px system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText('VOLT // DISTRICT', 256, 108);
    g.font = '600 18px system-ui, sans-serif';
    g.fillStyle = 'rgba(255,255,255,0.75)';
    g.fillText('GRAB COINS · GRAB WEAPONS · RULE THE DISTRICT', 256, 150);
    g.fillStyle = '#ffffff';
    g.fillRect(0, 176, 512, 16);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export class StreetDetails {
  readonly group = new THREE.Group();
  /** Billboard faces: their glow takes the district colour. */
  private readonly boardMat: THREE.MeshStandardMaterial;

  constructor() {
    this.group.name = 'street-details';
    const box = new THREE.BoxGeometry(1, 1, 1);

    // Curbs: a 15 cm lip along both long edges of every sidewalk strip.
    const curbs: THREE.Matrix4[] = [];
    for (const z of GROUND_ZONES.filter((g) => g.kind === 'sidewalk')) {
      const w = z.maxX - z.minX;
      const cx = (z.minX + z.maxX) / 2;
      for (const edge of [z.minZ, z.maxZ]) curbs.push(m4(cx, 0.06, edge, w, 0.12, 0.18));
    }
    this.group.add(
      instancedOf(box, new THREE.MeshStandardMaterial({ color: 0xb7b9bd, roughness: 0.85 }), curbs),
    );

    // Manholes + storm drains on the roads.
    const manholes: THREE.Matrix4[] = [];
    const drains: THREE.Matrix4[] = [];
    for (const r of GROUND_ZONES.filter((g) => g.kind === 'road')) {
      for (let x = r.minX + 7; x < r.maxX - 4; x += 13) {
        manholes.push(
          m4(x + hash(x) * 3, 0.012, (r.minZ + r.maxZ) / 2 + (hash(x + 1) - 0.5) * 3, 0.75, 1, 0.75),
        );
        drains.push(
          m4(x + 4, 0.012, r.minZ + 0.35, 0.9, 0.02, 0.35),
          m4(x - 2, 0.012, r.maxZ - 0.35, 0.9, 0.02, 0.35),
        );
      }
    }
    this.group.add(
      instancedOf(
        new THREE.CylinderGeometry(1, 1, 0.02, 24),
        new THREE.MeshStandardMaterial({ color: 0x2c2d30, roughness: 0.45, metalness: 0.7 }),
        manholes,
      ),
      instancedOf(
        box,
        new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: 0.5, metalness: 0.6 }),
        drains,
      ),
    );

    // Parking-bay lines around every parked car.
    const lines: THREE.Matrix4[] = [];
    for (const c of BOX_PROPS.filter((b) => b.kind === 'car')) {
      const w = c.maxX - c.minX;
      const d = c.maxZ - c.minZ;
      const cx = (c.minX + c.maxX) / 2;
      const cz = (c.minZ + c.maxZ) / 2;
      if (w > d) {
        for (const x of [c.minX - 0.5, c.maxX + 0.5]) lines.push(m4(x, 0.011, cz, 0.12, 1, d + 0.6));
      } else {
        for (const z of [c.minZ - 0.5, c.maxZ + 0.5]) lines.push(m4(cx, 0.011, z, w + 0.6, 1, 0.12));
      }
    }
    this.group.add(
      instancedOf(
        new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
        new THREE.MeshStandardMaterial({
          color: 0xe9e9e4,
          roughness: 0.7,
          polygonOffset: true,
          polygonOffsetFactor: -1,
        }),
        lines,
      ),
    );

    // Wet patches: glossy dark ellipses that pick up the sky and the lamps.
    const puddles: THREE.Matrix4[] = [];
    for (let i = 0; i < 26; i += 1) {
      const x = INTERIOR.minX + 6 + hash(i * 3.1) * (INTERIOR.maxX - INTERIOR.minX - 12);
      const z = INTERIOR.minZ + 6 + hash(i * 7.7) * (INTERIOR.maxZ - INTERIOR.minZ - 12);
      const s = 0.8 + hash(i * 1.3) * 1.6;
      puddles.push(m4(x, 0.008, z, s, 1, s * (0.5 + hash(i) * 0.4), hash(i * 2.2) * Math.PI));
    }
    this.group.add(
      instancedOf(
        new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2),
        new THREE.MeshStandardMaterial({
          color: 0x111316,
          roughness: 0.05,
          metalness: 0.4,
          transparent: true,
          opacity: 0.55,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
        }),
        puddles,
      ),
    );

    // Billboards on poles in the outer belt, facing into the district.
    const spots: [number, number, number][] = [
      [-30, -55, 0],
      [30, -55, 0],
      [-30, 55, Math.PI],
      [30, 55, Math.PI],
      [-55, -30, Math.PI / 2],
      [55, 30, -Math.PI / 2],
    ];
    const poles: THREE.Matrix4[] = [];
    const frames: THREE.Matrix4[] = [];
    const faces: THREE.Matrix4[] = [];
    for (const [x, z, ry] of spots) {
      poles.push(m4(x, 3, z, 0.25, 6, 0.25, ry));
      frames.push(m4(x, 6.6, z, 6.4, 2.6, 0.3, ry));
      const fwd = new THREE.Vector3(Math.sin(ry), 0, Math.cos(ry)).multiplyScalar(0.17);
      faces.push(m4(x + fwd.x, 6.6, z + fwd.z, 6, 2.25, 1, ry));
    }
    const metal = new THREE.MeshStandardMaterial({ color: 0x2b2e33, roughness: 0.5, metalness: 0.7 });
    const tex = billboardTexture();
    this.boardMat = new THREE.MeshStandardMaterial({
      map: tex,
      emissiveMap: tex,
      emissive: new THREE.Color(0xf5c451),
      emissiveIntensity: 0.25,
      roughness: 0.4,
    });
    this.group.add(
      instancedOf(box, metal, poles, true),
      instancedOf(box, metal, frames, true),
      instancedOf(new THREE.PlaneGeometry(1, 1), this.boardMat, faces),
    );
  }

  /** District colour + day / night glow (0 day … 1 night). */
  update(accent: string, night: number): void {
    this.boardMat.emissive.set(accent);
    this.boardMat.emissiveIntensity = 0.25 + night * 1.6;
  }
}
