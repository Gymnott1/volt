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
        '#include <project_vertex>\nvCutWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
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
    float radius = mix(1.5, 3.6, t);
    float dither = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
    if (t < 0.94 && d < radius - dither * 0.9) discard;
  }`,
      );
  };
  mat.customProgramCacheKey = () => 'cutaway';
  return mat;
}
