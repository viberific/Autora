/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import type { Body3D } from '../types';
import { matterOf } from '../physics/matter';
import type { Warm, WarmField } from '../physics/warm';
import { FILM } from '../physics/seeThrough';
import { WARM_RAMP, XRAY_INKS, xrayOf } from '../utils/ramp';

/**
 * Two ways of seeing the model that are not how it looks. X-ray: how much stuff there is behind every dot, worked out by the
 * graphics chip in one extra drawing (each shape's far side added, its near side taken off, times how dense it is). Heat: every
 * shape in the colour of its temperature there, read from a small grid of its own, so parts can go on moving.
 */
export type Scan = 'xray' | 'heat' | null;
export interface ScanOptions { kind: Scan; /** X-ray: one ink as on film, or by kind of material. */ inks: 'film' | 'kinds'; /** More shows light things, less shows into heavy ones. */ exposure: number }

const vertexShader = `
  centroid varying float far;
  #include <clipping_planes_pars_vertex>
  void main() {
    #include <begin_vertex>
    #include <project_vertex>
    #include <clipping_planes_vertex>
    far = length(mvPosition.xyz);
  }`;
/** Counted from about the middle of the model, so that small differences are not lost in big numbers. */
const fragmentShader = `
  uniform vec3 takes; uniform float from; uniform float unit;
  centroid varying float far;
  #include <clipping_planes_pars_fragment>
  void main() {
    #include <clipping_planes_fragment>
    gl_FragColor = vec4(takes * ((gl_FrontFacing ? -1.0 : 1.0) * (far - from) / unit), 1.0);
  }`;

export function createScan(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
  const shared = { from: { value: 0 }, unit: { value: 1 } };
  const rays = new Map<string, THREE.ShaderMaterial>();
  const warm = new Map<string, THREE.MeshStandardMaterial>();
  let target: THREE.WebGLRenderTarget | null = null;
  const size = new THREE.Vector2();
  const eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const sheet = new THREE.Scene();
  const film = new THREE.ShaderMaterial({
    uniforms: { sum: { value: null }, much: { value: 1 }, inks: { value: XRAY_INKS.map((c) => new THREE.Color(c)) }, kinds: { value: 0 }, ink: { value: new THREE.Color('#dfeaff') }, dark: { value: 1 } },
    vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      uniform sampler2D sum; uniform float much; uniform vec3 inks[3]; uniform float kinds; uniform vec3 ink; uniform float dark; varying vec2 at;
      void main() {
        vec3 v = max(texture2D(sum, at).rgb, 0.0) * much;
        float all = v.r + v.g + v.b;
        float dense = min(1.0, log(1.0 + ${FILM.gain.toFixed(1)} * all) / ${FILM.most.toFixed(1)});
        vec3 own = all > 1e-5 ? (inks[0] * v.r + inks[1] * v.g + inks[2] * v.b) / all : ink;
        // By kind of material it goes from its pale ink to a deep one; on film the ink is one and only how much of it differs.
        vec3 c = mix(ink, own * mix(1.0, 0.45, dense * dense * (1.0 - dark)) + vec3(0.25 * dark * dense), kinds);
        gl_FragColor = vec4(c, dense);
        #include <colorspace_fragment>
        gl_FragColor.rgb *= dense;
      }`,
    transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), film);
  quad.frustumCulled = false;
  sheet.add(quad);
  const able = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');

  const rayOf = (body: Body3D) => {
    let m = rays.get(body.id);
    if (!m) {
      m = new THREE.ShaderMaterial({
        uniforms: { takes: { value: new THREE.Vector3() }, ...shared }, vertexShader, fragmentShader, side: THREE.DoubleSide, clipping: true,
        transparent: true, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      });
      rays.set(body.id, m);
    }
    const { dims, kind } = xrayOf(matterOf(body));
    (m.uniforms.takes.value as THREE.Vector3).set(kind === 0 ? dims : 0, kind === 1 ? dims : 0, kind === 2 ? dims : 0);
    return m;
  };

  const heatOf = (body: Body3D, field: WarmField | undefined, scale: [number, number]) => {
    const old = warm.get(body.id);
    if (old) { (old.userData.grid as THREE.Texture | undefined)?.dispose(); old.dispose(); }
    const m = new THREE.MeshStandardMaterial({ color: field ? '#ffffff' : '#7a7f88', roughness: 0.7, metalness: 0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    warm.set(body.id, m);
    if (!field) return m;
    const [lo, hi] = scale;
    const grid = new THREE.Data3DTexture(Uint8Array.from(field.values, (v) => Math.round(255 * Math.max(0, Math.min(1, (v - lo) / (hi - lo))))), ...field.size);
    grid.format = THREE.RedFormat;
    grid.minFilter = grid.magFilter = THREE.LinearFilter;
    grid.unpackAlignment = 1;
    grid.needsUpdate = true;
    m.userData.grid = grid;
    const uniforms = {
      heatGrid: { value: grid }, heatLo: { value: new THREE.Vector3(...field.lo) }, heatStep: { value: new THREE.Vector3(...field.step) }, heatSize: { value: new THREE.Vector3(...field.size) },
      /** From the mesh's own numbers to where it is drawn at rest: a shape on a wall is turned. */
      heatRest: { value: new THREE.Matrix4() },
    };
    m.userData.rest = uniforms.heatRest.value;
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uniforms);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 heatRest; varying vec3 heatAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nheatAt = (heatRest * vec4(position, 1.0)).xyz;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>
          precision highp sampler3D;
          uniform sampler3D heatGrid; uniform vec3 heatLo; uniform vec3 heatStep; uniform vec3 heatSize; varying vec3 heatAt;
          vec3 heatColour(float v) {
            vec3 c = vec3(${new THREE.Color(WARM_RAMP[0][1]).toArray().map((x) => x.toFixed(4)).join(',')});
            ${WARM_RAMP.slice(1).map(([at, c], i) => `c = mix(c, vec3(${new THREE.Color(c).toArray().map((x) => x.toFixed(4)).join(',')}), clamp((v - ${WARM_RAMP[i][0].toFixed(2)}) / ${(at - WARM_RAMP[i][0]).toFixed(2)}, 0.0, 1.0));`).join('\n')}
            return c;
          }`)
        .replace('#include <color_fragment>', 'vec3 heatP = (vec3(heatAt.x, -heatAt.z, heatAt.y) - heatLo) / heatStep;\nvec3 heatC = heatColour(texture(heatGrid, (heatP + 0.5) / heatSize).r);\ndiffuseColor.rgb = heatC * 0.75;')
        // Mostly its own light, so that a colour means the same in the shade as in the sun.
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += heatC * 0.45;');
    };
    m.customProgramCacheKey = () => 'heat';
    return m;
  };

  return {
    able,
    /** The temperatures its heat colours were made from. */
    warmFor: null as Warm | null,
    rayOf,
    heatOf,
    /** What a shape is drawn with while the heat is shown; null when it has not been worked out yet. */
    warmOf: (id: string) => warm.get(id) ?? null,
    /** Draws the model as X-ray film, with what is picked and its handles over it. */
    xray(group: THREE.Object3D, extras: THREE.Object3D[], centre: THREE.Vector3, reach: number, thick: number, o: ScanOptions, light: boolean) {
      renderer.getDrawingBufferSize(size);
      if (!target || target.width !== size.x || target.height !== size.y) {
        target?.dispose();
        target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, depthBuffer: false, samples: 4 });
      }
      shared.from.value = camera.position.distanceTo(centre);
      shared.unit.value = Math.max(1, reach);
      const [clears, tone] = [renderer.autoClear, renderer.getClearAlpha()];
      const hidden: THREE.Object3D[] = [];
      group.traverse((c) => { if (c.visible && !(c instanceof THREE.Mesh && c.material instanceof THREE.ShaderMaterial) && !(c instanceof THREE.Group)) { hidden.push(c); c.visible = false; } });
      const clear = renderer.getClearColor(new THREE.Color());
      renderer.setRenderTarget(target);
      renderer.setClearColor('#000000', 0);
      renderer.autoClear = true;
      renderer.render(group, camera);
      renderer.setRenderTarget(null);
      // The sheet it is seen on is the bare backdrop: no floor, no surroundings.
      if (scene.background instanceof THREE.Color) renderer.setClearColor(scene.background, 1);
      renderer.clear();
      renderer.setClearColor(clear, tone);
      hidden.forEach((c) => (c.visible = true));
      film.uniforms.sum.value = target.texture;
      // As much ink where the model is as thick as it usually is, whatever it is made of.
      film.uniforms.much.value = (shared.unit.value * o.exposure) / Math.max(1e-9, thick);
      film.uniforms.kinds.value = o.inks === 'kinds' ? 1 : 0;
      film.uniforms.dark.value = light ? 0 : 1;
      (film.uniforms.ink.value as THREE.Color).set(light ? '#1d2a44' : '#dfeaff');
      renderer.autoClear = false;
      renderer.render(sheet, eye);
      // What is picked, and the handles on it, are seen through everything.
      rays.forEach((m) => (m.visible = false));
      for (const x of [group, ...extras]) if (x.visible) renderer.render(x, camera);
      rays.forEach((m) => (m.visible = true));
      renderer.autoClear = clears;
    },
    /** Lets go of what belonged to shapes that are gone. */
    keep(ids: Set<string>) {
      for (const all of [rays, warm]) for (const [id, m] of all) if (!ids.has(id)) { (m.userData.grid as THREE.Texture | undefined)?.dispose(); m.dispose(); all.delete(id); }
    },
    dispose() {
      target?.dispose();
      film.dispose();
      quad.geometry.dispose();
      for (const all of [rays, warm]) { all.forEach((m) => { (m.userData.grid as THREE.Texture | undefined)?.dispose(); m.dispose(); }); all.clear(); }
    },
  };
}
export type ScanView = ReturnType<typeof createScan>;

/** Whose temperature it is at a spot of a shape, in words. */
export const warmText = (w: Warm, id: string, at: number) => `${w.parts.find((p) => p.id === id)?.name ?? ''} · ${Math.abs(at) < 10 ? at.toFixed(1) : Math.round(at)} °C`;
