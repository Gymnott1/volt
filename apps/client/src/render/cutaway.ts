/**
 * "X-ray" cutaway for buildings: fragments lying between the camera and the local player are
 * discarded (with a dithered edge) so buildings never hide your character. Shadows are unaffected.
 */
import * as THREE from 'three';

const uniforms = {
  uCutTarget: { value: new THREE.Vector3(0, -1000, 0) },
  uCutCamera: { value: new THREE.Vector3() },
  uCutEnabled: { value: 0 },
};

/** Call each frame with the local player position (or disable when not playing). */
export function updateCutaway(camera: THREE.Camera, target: { x: number; z: number } | null): void {
  if (!target) {
    uniforms.uCutEnabled.value = 0;
    return;
  }
  uniforms.uCutEnabled.value = 1;
  uniforms.uCutTarget.value.set(target.x, 1.0, target.z);
  uniforms.uCutCamera.value.copy(camera.position);
}

/** Patches a standard material so it participates in the cutaway. */
export function applyCutaway<T extends THREE.Material>(mat: T): T {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCutWorld;')
      .replace(
        '#include <project_vertex>',
        [
          '#include <project_vertex>',
          '#ifdef USE_INSTANCING',
          'vCutWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;',
          '#else',
          'vCutWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
          '#endif',
        ].join('\n'),
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vCutWorld;
uniform vec3 uCutTarget;
uniform vec3 uCutCamera;
uniform float uCutEnabled;`,
      )
      .replace(
        'void main() {',
        `void main() {
  if (uCutEnabled > 0.5) {
    vec3 seg = uCutTarget - uCutCamera;
    float t = clamp(dot(vCutWorld - uCutCamera, seg) / max(dot(seg, seg), 1e-4), 0.0, 1.0);
    float d = length(vCutWorld - (uCutCamera + seg * t));
    // Narrow at the player (passages are 3 m wide) …
    float radius = mix(2.0, 2.6, t);
    // … and near the player only what is above head height is cut: the walls beside you stay
    // solid (no holes at street level in narrow passages); roofs / bridges over you still open.
    float nearPlayer = smoothstep(0.7, 0.95, t);
    float keepBelow = mix(-1000.0, uCutTarget.y + 1.2, nearPlayer);
    // Ordered 4x4 Bayer dither: a clean, deliberate-looking fade instead of noise.
    int bx = int(mod(gl_FragCoord.x, 4.0));
    int by = int(mod(gl_FragCoord.y, 4.0));
    int idx = bx + by * 4;
    float bayer = float(
      idx == 0 ? 0 : idx == 1 ? 8 : idx == 2 ? 2 : idx == 3 ? 10 :
      idx == 4 ? 12 : idx == 5 ? 4 : idx == 6 ? 14 : idx == 7 ? 6 :
      idx == 8 ? 3 : idx == 9 ? 11 : idx == 10 ? 1 : idx == 11 ? 9 :
      idx == 12 ? 15 : idx == 13 ? 7 : idx == 14 ? 13 : 5) / 16.0;
    float fade = smoothstep(radius - 1.4, radius, d); // 0 = fully cut, 1 = solid
    if (t < 0.96 && vCutWorld.y > keepBelow && fade < bayer) discard;
  }`,
      );
  };
  mat.customProgramCacheKey = () => 'cutaway';
  return mat;
}
