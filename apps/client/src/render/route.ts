/**
 * Target markers in the world: the golden-tracker route (dashed gold line along the A* path) with a
 * gold light beam on the tracked player, and a red beam where your hunt target was last pinged.
 */
import * as THREE from 'three';
import type { Vec2 } from '@street-arena/shared';

const MAX_POINTS = 256;

function beam(color: number): { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial } {
  const geo = new THREE.CylinderGeometry(0.32, 0.55, 14, 16, 1, true).translate(0, 7, 0);
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.visible = false;
  mesh.renderOrder = 3;
  return { mesh, mat };
}

export class RouteRenderer {
  readonly group = new THREE.Group();
  private readonly positions = new Float32Array(MAX_POINTS * 3);
  private readonly geometry = new THREE.BufferGeometry();
  private readonly line: THREE.Line;
  private readonly goldBeam = beam(0xffc83d);
  private readonly huntBeam = beam(0xff4d4d);
  private lastKey = '';

  constructor() {
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setDrawRange(0, 0);
    this.line = new THREE.Line(
      this.geometry,
      new THREE.LineDashedMaterial({
        color: 0xffd25a,
        dashSize: 0.7,
        gapSize: 0.45,
        transparent: true,
        opacity: 0.95,
        depthTest: false,
      }),
    );
    this.line.frustumCulled = false;
    this.line.renderOrder = 4;
    this.group.add(this.line, this.goldBeam.mesh, this.huntBeam.mesh);
  }

  update(
    from: Vec2,
    route: readonly Vec2[],
    tracked: Vec2 | null,
    hunt: { x: number; z: number; lost: boolean; age: number } | null,
    t: number,
  ): void {
    // Route line: you → waypoints (rebuilt only when the path changes).
    const pts = route.length > 0 ? [from, ...route] : [];
    const key = pts.map((p) => `${p.x.toFixed(1)},${p.z.toFixed(1)}`).join(';');
    if (key !== this.lastKey) {
      this.lastKey = key;
      const n = Math.min(MAX_POINTS, pts.length);
      for (let i = 0; i < n; i += 1) {
        const p = pts[i];
        if (!p) continue;
        this.positions[i * 3] = p.x;
        this.positions[i * 3 + 1] = 0.12;
        this.positions[i * 3 + 2] = p.z;
      }
      const attr = this.geometry.getAttribute('position');
      attr.needsUpdate = true;
      this.geometry.setDrawRange(0, n);
      this.geometry.computeBoundingSphere();
      this.line.computeLineDistances();
    }
    this.line.visible = pts.length > 1;

    const pulse = 0.75 + 0.25 * Math.sin(t * 5);
    this.goldBeam.mesh.visible = tracked !== null;
    if (tracked) {
      this.goldBeam.mesh.position.set(tracked.x, 0, tracked.z);
      this.goldBeam.mat.opacity = 0.45 * pulse;
    }
    this.huntBeam.mesh.visible = hunt !== null;
    if (hunt) {
      this.huntBeam.mesh.position.set(hunt.x, 0, hunt.z);
      const mat = this.huntBeam.mat;
      mat.color.set(hunt.lost ? 0x8a93a6 : 0xff4d4d);
      // Bright right after each ping, fading until the next one.
      mat.opacity = Math.max(0.12, 0.6 - hunt.age * 0.16) * pulse;
    }
  }
}
