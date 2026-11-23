/**
 * PBR shading for the merged low-poly characters (no UVs, colours per vertex): per-vertex roughness
 * (skin and leather smoother than cloth), fine roughness variation and a subtle procedural surface
 * grain (bump from 3D noise in bind-pose space, so it sticks to the body while animating and fades
 * with distance). Cheap: no textures, one shader variant shared by all characters.
 */
import * as THREE from 'three';

/** Per-vertex attribute: roughness multiplier (see `surfaceRoughness`). */
export const SURFACE_ROUGHNESS_ATTR = 'surfaceRough';

const NOISE = /* glsl */ `
  varying float vSurfaceRough;
  varying vec3 vBindPos;
  float vHash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float vNoise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(vHash(i), vHash(i + vec3(1, 0, 0)), f.x), mix(vHash(i + vec3(0, 1, 0)), vHash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(vHash(i + vec3(0, 0, 1)), vHash(i + vec3(1, 0, 1)), f.x), mix(vHash(i + vec3(0, 1, 1)), vHash(i + vec3(1, 1, 1)), f.x), f.y),
      f.z);
  }
`;

class CharacterSkinMaterial extends THREE.MeshStandardMaterial {
  /** Meters per bind-space unit (models come in different units), so the grain has a real size. */
  bindScale = 1;

  constructor(params?: THREE.MeshStandardMaterialParameters) {
    super(params);
    this.onBeforeCompile = (shader) => {
      shader.uniforms.uBindScale = { value: this.bindScale };
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute float ${SURFACE_ROUGHNESS_ATTR};
          uniform float uBindScale;
          varying float vSurfaceRough;
          varying vec3 vBindPos;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vSurfaceRough = ${SURFACE_ROUGHNESS_ATTR};
          vBindPos = position * uBindScale;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${NOISE}`)
        .replace(
          '#include <roughnessmap_fragment>',
          `float roughnessFactor = roughness * vSurfaceRough;
          roughnessFactor = clamp(roughnessFactor * (0.88 + 0.24 * vNoise(vBindPos * 14.0)), 0.04, 1.0);`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          {
            // Surface grain: bump mapping from screen-space derivatives of a 3D noise height (in
            // meters: 3 mm folds every 2.5 cm, 6 mm every 8 cm). Each octave fades out once a pixel
            // covers more than ~a quarter of its period, so it never turns into speckle.
            float px = length(fwidth(vBindPos)); // meters per pixel on the body
            float fine = clamp(1.0 - px * 40.0 * 4.0, 0.0, 1.0);
            float coarse = clamp(1.0 - px * 12.0 * 4.0, 0.0, 1.0);
            float hgt = vNoise(vBindPos * 40.0) * 0.003 * fine + vNoise(vBindPos * 12.0) * 0.006 * coarse;
            vec3 dpdx = dFdx(-vViewPosition);
            vec3 dpdy = dFdy(-vViewPosition);
            float dhx = dFdx(hgt);
            float dhy = dFdy(hgt);
            vec3 r1 = cross(dpdy, normal);
            vec3 r2 = cross(normal, dpdx);
            float det = dot(dpdx, r1);
            normal = normalize(abs(det) * normal - sign(det) * (dhx * r1 + dhy * r2));
          }`,
        );
    };
  }

  override copy(source: this): this {
    super.copy(source);
    this.bindScale = source.bindScale;
    return this;
  }

  override customProgramCacheKey(): string {
    return 'volt-character-skin-v3';
  }
}

/**
 * Shared base material for merged characters (cloned per character by CharacterView).
 * `bindScale` = meters per unit of the mesh's bind-space positions.
 */
export function characterSkinMaterial(bindScale: number): THREE.MeshStandardMaterial {
  const m = new CharacterSkinMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 });
  m.bindScale = bindScale;
  return m;
}

/**
 * Roughness multiplier for a vertex colour (linear RGB): skin tones and very dark parts (hair,
 * shoes, leather) are smoother than cloth.
 */
export function surfaceRoughness(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const sat = max > 0 ? (max - min) / max : 0;
  if (lum < 0.012) return 0.62; // near-black: hair, shoes, leather
  const skinLike = r >= g && g >= b && sat > 0.18 && sat < 0.75 && lum > 0.03 && lum < 0.6;
  if (skinLike) return 0.66;
  if (sat < 0.08 && lum > 0.5) return 0.9; // white cotton
  return 1;
}
