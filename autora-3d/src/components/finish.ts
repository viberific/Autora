/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import { stepNow } from './quality';

/**
 * The finish: once the picture stands still it is drawn again and again, each time with the lights a little elsewhere and the
 * eye moved by less than a dot, and the average is shown. That gives what one drawing cannot: shadows that soften as they
 * leave what casts them, shade where parts meet, edges without steps, and scenery softly out of focus. While anything moves
 * there is none of it, so moving is as quick as ever.
 */
export interface FinishLights {
  /** The one that casts the shadows; it is spread over a disc, as a lamp or a hazy sun is. */
  key: THREE.DirectionalLight;
  /** The light from all round, which does not reach into corners: unlit but for here. */
  dome: THREE.DirectionalLight;
}

/** It works at it no longer than this, ms: a graphics chip does them all in that time, a computer without one about a dozen. */
const WORK_MS = 1500;
const FEWEST = 8;
/** The longest a kept picture may take, ms: then it is as good as it has got. */
const KEPT_MS = 1500;
/** How much of the light from all round is given by the dome, which casts shade. */
const SHARE = 0.4;

/** Evenly spread numbers from 0 to 1 that never clump (Halton). */
const spread = (i: number, base: number) => {
  let [f, r] = [1, 0];
  for (let n = i; n > 0; n = Math.floor(n / base)) { f /= base; r += f * (n % base); }
  return r;
};

export function createFinish(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, lights: FinishLights) {
  const { key, dome } = lights;
  const size = new THREE.Vector2();
  let shot: THREE.FramebufferTexture | null = null;
  let plain: THREE.FramebufferTexture | null = null;
  let sum: THREE.WebGLRenderTarget | null = null;
  // The average needs finer steps than a screen's. Every graphics chip of the last ten years has them; without, the plain picture stays.
  const able = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
  let done = 0;
  let began = 0;
  let enough = false;

  const eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const sheet = new THREE.Scene();
  const vertexShader = 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  // Adds one drawing to the average.
  const add = new THREE.ShaderMaterial({
    uniforms: { shot: { value: null } }, vertexShader, fragmentShader: 'uniform sampler2D shot; varying vec2 at; void main() { gl_FragColor = texture2D(shot, at); }',
    depthTest: false, depthWrite: false, transparent: true, toneMapped: false,
    blending: THREE.CustomBlending, blendSrc: THREE.ConstantAlphaFactor, blendDst: THREE.OneMinusConstantAlphaFactor, blendSrcAlpha: THREE.ConstantAlphaFactor, blendDstAlpha: THREE.OneMinusConstantAlphaFactor,
  });
  // Shows it: out of the plain drawing into the fine one, so it settles and never jumps.
  const show = new THREE.ShaderMaterial({
    uniforms: { sum: { value: null }, plain: { value: null }, much: { value: 0 } }, vertexShader,
    fragmentShader: 'uniform sampler2D sum; uniform sampler2D plain; uniform float much; varying vec2 at; void main() { gl_FragColor = mix(texture2D(plain, at), texture2D(sum, at), much); }',
    depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), add);
  quad.frustumCulled = false;
  sheet.add(quad);

  const letGo = () => {
    [shot, plain, sum].forEach((x) => x?.dispose());
    shot = plain = sum = null;
  };
  const fit = () => {
    renderer.getDrawingBufferSize(size);
    if (shot && shot.image.width === size.x && shot.image.height === size.y) return;
    letGo();
    shot = new THREE.FramebufferTexture(size.x, size.y);
    plain = new THREE.FramebufferTexture(size.x, size.y);
    sum = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, depthBuffer: false });
  };
  const over = (material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) => {
    const [clears, was] = [renderer.autoClear, renderer.getRenderTarget()];
    renderer.autoClear = false;
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(sheet, eye);
    renderer.setRenderTarget(was);
    renderer.autoClear = clears;
  };

  /** Draws the scene once with everything a little elsewhere, and puts it all back. */
  const draw = (i: number, look: { focus: number; lens: number }) => {
    const [a, b, c, d, e, f] = [2, 3, 5, 7, 11, 13].map((n) => spread(i, n));
    const was = { key: key.position.clone(), lit: scene.environmentIntensity, strong: dome.intensity, at: camera.position.clone() };
    const target = key.target.position;
    const reach = was.key.distanceTo(target);
    // The key light: somewhere on a disc.
    const to = was.key.clone().sub(target).normalize();
    const side = new THREE.Vector3(0, 1, 0).cross(to).normalize();
    const up = to.clone().cross(side);
    const [r, turn] = [Math.sqrt(a) * reach * 0.13, b * Math.PI * 2];
    key.position.addScaledVector(side, Math.cos(turn) * r).addScaledVector(up, Math.sin(turn) * r);
    // The dome: from anywhere above, more from overhead.
    const [high, round] = [Math.sqrt(1 - c * 0.8), d * Math.PI * 2];
    const flat = Math.sqrt(1 - high * high);
    dome.position.set(Math.cos(round) * flat, high, Math.sin(round) * flat).multiplyScalar(reach).add(target);
    dome.target.position.copy(target);
    dome.target.updateMatrixWorld();
    Object.assign(dome.shadow.camera, { near: key.shadow.camera.near, far: key.shadow.camera.far, left: key.shadow.camera.left, right: key.shadow.camera.right, top: key.shadow.camera.top, bottom: key.shadow.camera.bottom });
    dome.shadow.camera.updateProjectionMatrix();
    dome.shadow.normalBias = key.shadow.normalBias;
    dome.shadow.intensity = 0.75;
    dome.visible = true;
    dome.shadow.needsUpdate = true;
    dome.intensity = was.lit * SHARE * 2.6;
    scene.environmentIntensity = was.lit * (1 - SHARE);
    // The eye: less than a dot aside, and across the lens, turned so that what it looks at stays put.
    const p = camera.projectionMatrix;
    const kept = p.clone();
    p.elements[8] += ((e - 0.5) * 2) / size.x;
    p.elements[9] += ((f - 0.5) * 2) / size.y;
    if (look.lens) {
      const [far, way] = [Math.sqrt(spread(i, 17)) * look.lens * look.focus, spread(i, 19) * Math.PI * 2];
      const [x, y] = [Math.cos(way) * far, Math.sin(way) * far];
      camera.position.addScaledVector(new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion), x).addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion), y);
      p.elements[8] -= (x / look.focus) * p.elements[0];
      p.elements[9] -= (y / look.focus) * p.elements[5];
    }
    camera.projectionMatrixInverse.copy(p).invert();
    camera.updateMatrixWorld();
    key.shadow.needsUpdate = true;
    renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
    p.copy(kept);
    camera.projectionMatrixInverse.copy(p).invert();
    camera.position.copy(was.at);
    camera.updateMatrixWorld();
    key.position.copy(was.key);
    dome.intensity = was.strong;
    dome.visible = false;
    scene.environmentIntensity = was.lit;
  };

  const pass = (look: { focus: number; lens: number }) => {
    fit();
    if (!done) {
      renderer.render(scene, camera);
      renderer.copyFramebufferToTexture(plain!);
    }
    draw(done + 1, look);
    renderer.copyFramebufferToTexture(shot!);
    done++;
    add.uniforms.shot.value = shot;
    add.blendAlpha = 1 / done;
    over(add, sum);
  };
  const present = (much: number) => {
    show.uniforms.sum.value = sum!.texture;
    show.uniforms.plain.value = plain;
    show.uniforms.much.value = much;
    over(show, null);
  };

  return {
    /** Something changed: what was gathered is of another picture. */
    reset() {
      done = 0;
      enough = false;
    },
    /** One more pass. False when it is as good as it gets. */
    step(look: { focus: number; lens: number }): boolean {
      if (!able || enough || !stepNow().finish) return false;
      if (!done) began = performance.now();
      pass(look);
      const spent = performance.now() - began;
      enough = done >= stepNow().finish || (done >= FEWEST && spent > WORK_MS);
      const t = enough ? 1 : Math.min(1, Math.max(done / 24, spent / WORK_MS));
      present(t * t * (3 - 2 * t));
      return true;
    },
    /** All of it at once, for a picture that is kept. */
    now(look: { focus: number; lens: number }, count = 32) {
      if (!able) return void renderer.render(scene, camera);
      const from = performance.now();
      done = 0;
      while (done < count && (done < 4 || performance.now() - from < KEPT_MS)) {
        pass(look);
        renderer.getContext().finish();
      }
      present(1);
      done = 0;
    },
    dispose() {
      letGo();
      add.dispose();
      show.dispose();
      quad.geometry.dispose();
    },
  };
}
