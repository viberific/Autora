/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SceneLook } from '../types';
import type { PlaceKind } from '../physics/about';

/**
 * Somewhere for a model to be while it is tried: a road under a bicycle, a room round a shelf, a workbench under a toy. All of
 * it is drawn here, at its true size, so it also shows how big the model is. It is only scenery: nothing in it is picked,
 * bumped into, or kept with the model.
 */
export interface PlaceOptions {
  kind: PlaceKind;
  /** The hour: light by day, dusk in a dark window; `night` when the model's own light says so. */
  hour: 'day' | 'dusk' | 'night';
  /** The model: its longest side and height, mm, the middle of its foot in the scene, and which way it rolls (degrees round from x). */
  size: number;
  height: number;
  at: THREE.Vector3;
  heading: number;
  /** The boat on the water: where its hull is as drawn, and how it has moved since. No water is drawn inside it. */
  hull?: { columns: { x: number; y: number }[]; cell: [number, number]; moved: () => THREE.Matrix4 | null };
}

const M = 1000;
const FADE_MS = 450;

/** The same picture every time: numbers that look random and are not. */
function dice(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function picture(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, tiles = true): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w, h];
  draw(canvas.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  if (tiles) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** A ball of leaves: clumps standing out of it, light on their backs and dark in between and underneath. */
function crown(): THREE.BufferGeometry {
  const ball = mergeVertices(new THREE.IcosahedronGeometry(1, 5).deleteAttribute('uv').deleteAttribute('normal'), 1e-4);
  const roll = dice(23);
  const clumps = Array.from({ length: 42 }, () => ({ at: new THREE.Vector3().setFromSphericalCoords(1, Math.acos(1 - 2 * roll()), roll() * Math.PI * 2), wide: 0.3 + roll() * 0.22 }));
  const at = ball.getAttribute('position');
  const tones = new Float32Array(at.count * 3);
  const p = new THREE.Vector3();
  for (let i = 0; i < at.count; i++) {
    p.fromBufferAttribute(at, i).normalize();
    let out = 0;
    for (const c of clumps) { const d = p.distanceTo(c.at) / c.wide; if (d < 1) out = Math.max(out, Math.sqrt(1 - d * d) * c.wide); }
    const fine = Math.sin(p.x * 41 + p.y * 17) * Math.sin(p.y * 37 + p.z * 23) * Math.sin(p.z * 43 + p.x * 13) * 0.05;
    const tone = Math.min(1.15, 0.42 + out * 1.9 + fine * 3) * (0.72 + 0.28 * p.y);
    tones.set([tone, tone, tone * 0.92], i * 3);
    p.multiplyScalar(0.8 + out * 0.75 + fine);
    at.setXYZ(i, p.x, p.y, p.z);
  }
  ball.setAttribute('color', new THREE.BufferAttribute(tones, 3));
  ball.computeVertexNormals();
  return ball;
}

/** Specks over a colour: gravel, soil, cloth. */
function grain(g: CanvasRenderingContext2D, w: number, h: number, base: string, much: number, seed: number) {
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  const image = g.getImageData(0, 0, w, h);
  const roll = dice(seed);
  for (let i = 0; i < image.data.length; i += 4) {
    const d = (roll() - 0.5) * much;
    for (let k = 0; k < 3; k++) image.data[i + k] += d;
  }
  g.putImageData(image, 0, 0);
}

/** Boards side by side, each with its own tone and a few lines of grain. */
function boards(g: CanvasRenderingContext2D, w: number, h: number, count: number, tones: string[], seed: number, gap: string) {
  const roll = dice(seed);
  const wide = h / count;
  for (let i = 0; i < count; i++) {
    let x = -roll() * w * 0.5;
    while (x < w) {
      const long = w * (0.45 + roll() * 0.4);
      g.fillStyle = tones[Math.floor(roll() * tones.length)];
      g.fillRect(x, i * wide, long, wide);
      g.globalAlpha = 0.07;
      g.strokeStyle = '#000';
      for (let n = 0; n < 9; n++) {
        const y = i * wide + roll() * wide;
        g.lineWidth = 0.6 + roll() * 1.6;
        g.beginPath();
        g.moveTo(x, y);
        g.bezierCurveTo(x + long * 0.3, y + (roll() - 0.5) * 7, x + long * 0.6, y + (roll() - 0.5) * 7, x + long, y);
        g.stroke();
      }
      g.globalAlpha = 1;
      g.fillStyle = gap;
      g.fillRect(x + long - 1, i * wide, 1.5, wide);
      x += long;
    }
    g.fillStyle = gap;
    g.fillRect(0, i * wide, w, 1.5);
  }
}

/** `ground` is what the land fades into far off: the nearest hills, so there is no seam where the two meet. */
interface Sky { top: string; low: string; ground: string }
const SKIES: Record<PlaceOptions['hour'], Sky> = {
  day: { top: '#5d9bd8', low: '#e4f0f8', ground: '#97b78c' },
  dusk: { top: '#1c2547', low: '#e39a72', ground: '#4a4152' },
  night: { top: '#050812', low: '#1d2743', ground: '#101726' },
};

function stars(g: CanvasRenderingContext2D, w: number, h: number, count: number, seed: number) {
  const roll = dice(seed);
  for (let i = 0; i < count; i++) {
    g.globalAlpha = 0.25 + roll() * 0.75;
    g.fillStyle = roll() > 0.85 ? '#ffe9c8' : '#ffffff';
    const r = roll() ** 6 * 1.5 + 0.45;
    g.beginPath();
    g.arc(roll() * w, roll() * h, r, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;
}

/** The sky all round, with hills along the bottom of it and a cloud or two. */
function outside(hour: PlaceOptions['hour']): THREE.CanvasTexture {
  return picture(2048, 1024, (g, w, h) => {
    const sky = SKIES[hour];
    const shade = g.createLinearGradient(0, 0, 0, h / 2);
    shade.addColorStop(0, sky.top);
    shade.addColorStop(hour === 'dusk' ? 0.62 : 0.55, hour === 'dusk' ? '#6b4d78' : sky.top);
    shade.addColorStop(1, sky.low);
    g.fillStyle = shade;
    g.fillRect(0, 0, w, h / 2 + 1);
    g.fillStyle = sky.ground;
    g.fillRect(0, h / 2, w, h / 2);
    if (hour !== 'day') {
      g.save();
      g.beginPath();
      g.rect(0, 0, w, h * (hour === 'night' ? 0.46 : 0.26));
      g.clip();
      stars(g, w, h * 0.46, hour === 'night' ? 900 : 260, 5);
      g.restore();
    }
    const roll = dice(11);
    if (hour !== 'night') for (let c = 0; c < 9; c++) {
      const [x, y, big] = [(c + roll() * 0.7) * (w / 9), h * (0.24 + roll() * 0.15), 26 + roll() * 34];
      for (let n = 0; n < 16; n++) {
        const [cx, cy, r] = [x + (roll() - 0.5) * big * 5, y + (roll() - 0.5) * big * 0.6, big * (0.35 + roll() * 0.75)];
        for (const turn of [-w, 0, w]) {
          const puff = g.createRadialGradient(cx + turn, cy, 0, cx + turn, cy, r);
          const tone = hour === 'day' ? '255,255,255' : '255,190,170';
          puff.addColorStop(0, `rgba(${tone},${hour === 'day' ? 0.34 : 0.13})`);
          puff.addColorStop(1, `rgba(${tone},0)`);
          g.fillStyle = puff;
          g.fillRect(cx + turn - r, cy - r, r * 2, r * 2);
        }
      }
    }
    // Hills, the further ones paler; whole waves round, so the two ends of the picture meet.
    const hills = hour === 'day' ? ['#b5cbd3', '#9fbcb0', sky.ground] : hour === 'dusk' ? ['#a5707a', '#6f5268', sky.ground] : ['#19223a', '#141c30', sky.ground];
    hills.forEach((tone, i) => {
      g.fillStyle = tone;
      g.beginPath();
      g.moveTo(0, h / 2 + 2);
      for (let x = 0; x <= w; x += 4) {
        const a = (x / w) * Math.PI * 2;
        const up = 0.5 + 0.28 * Math.sin(a * (3 + i * 2) + i * 2.1) + 0.16 * Math.sin(a * (7 + i * 3) + i) + 0.06 * Math.sin(a * (19 + i * 4));
        g.lineTo(x, h / 2 - up * (44 - i * 13));
      }
      g.lineTo(w, h / 2 + 2);
      g.fill();
    });
  }, false);
}

/** Black, with stars; the Earth low over the Moon. */
function heavens(earth: boolean): THREE.CanvasTexture {
  return picture(4096, 2048, (g, w, h) => {
    g.fillStyle = '#04050a';
    g.fillRect(0, 0, w, h);
    const band = g.createLinearGradient(0, 0, w, h);
    for (const [at, a] of [[0.2, 0], [0.42, 0.1], [0.5, 0.17], [0.6, 0.08], [0.8, 0]]) band.addColorStop(at, `rgba(120,130,190,${a})`);
    g.fillStyle = band;
    g.fillRect(0, 0, w, h);
    stars(g, w, h, 4200, 3);
    if (!earth) return;
    // Seen behind the model in the view a model opens in.
    const [x, y, r] = [w * 0.60, h * 0.40, 70];
    const glow = g.createRadialGradient(x, y, r * 0.9, x, y, r * 1.7);
    glow.addColorStop(0, 'rgba(120,180,255,0.45)');
    glow.addColorStop(1, 'rgba(120,180,255,0)');
    g.fillStyle = glow;
    g.fillRect(x - r * 2, y - r * 2, r * 4, r * 4);
    g.save();
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = '#2f6fb5';
    g.fillRect(x - r, y - r, r * 2, r * 2);
    const roll = dice(8);
    for (const [tone, n, big] of [['#4f8a4c', 9, 0.34], ['rgba(255,255,255,0.72)', 26, 0.17]] as const) {
      g.fillStyle = tone;
      for (let i = 0; i < n; i++) {
        g.beginPath();
        g.ellipse(x + (roll() - 0.5) * r * 2, y + (roll() - 0.5) * r * 2, r * big * (0.5 + roll()), r * big * 0.4 * (0.4 + roll()), roll() * 3, 0, Math.PI * 2);
        g.fill();
      }
    }
    const dark = g.createLinearGradient(x - r, y - r, x + r, y + r);
    dark.addColorStop(0.45, 'rgba(0,0,10,0)');
    dark.addColorStop(0.85, 'rgba(0,0,10,0.85)');
    g.fillStyle = dark;
    g.fillRect(x - r, y - r, r * 2, r * 2);
    g.restore();
  }, false);
}

/** A workshop out of focus: a plain wall, darker below, with a few soft lights. */
function workshop(hour: PlaceOptions['hour']): THREE.CanvasTexture {
  return picture(1024, 512, (g, w, h) => {
    const wall = g.createLinearGradient(0, 0, 0, h);
    const [a, b, c] = hour === 'day' ? ['#e9e3d8', '#d3cabb', '#a99a86'] : ['#2b2825', '#3b322b', '#241d19'];
    wall.addColorStop(0, a);
    wall.addColorStop(0.42, b);
    wall.addColorStop(0.55, c);
    g.fillStyle = wall;
    g.fillRect(0, 0, w, h);
    const roll = dice(21);
    for (let i = 0; i < 26; i++) {
      const [x, y, r] = [roll() * w, h * (0.24 + roll() * 0.22), 12 + roll() * 26];
      const spot = g.createRadialGradient(x, y, 0, x, y, r);
      const tone = hour === 'day' ? '255,250,235' : ['255,190,110', '255,150,90', '150,180,255'][i % 3];
      spot.addColorStop(0, `rgba(${tone},${hour === 'day' ? 0.4 : 0.28})`);
      spot.addColorStop(0.75, `rgba(${tone},${hour === 'day' ? 0.3 : 0.2})`);
      spot.addColorStop(1, `rgba(${tone},0)`);
      g.fillStyle = spot;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }, false);
}

export type Place = ReturnType<typeof createPlace>;

export function createPlace(scene: THREE.Scene, camera: THREE.Camera, o: PlaceOptions) {
  const { kind, hour, size } = o;
  const group = new THREE.Group();
  /** What stays round the eye, and what stays under the model as it goes. */
  const dome = new THREE.Group();
  const ground = new THREE.Group();
  group.add(dome, ground);
  const used: { dispose: () => void }[] = [];
  const keep = <T extends { dispose: () => void }>(x: T): T => { used.push(x); return x; };
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, into: THREE.Object3D = group) => {
    const x = new THREE.Mesh(keep(g), m);
    x.raycast = () => {};
    into.add(x);
    return x;
  };
  const paint = (color: string, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => keep(new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0, ...extra }));
  const [from, until, far] = kind === 'bench' ? [1.1 * M + size, 3.4 * M + size * 3, 9 * M] : kind === 'room' ? [60 * M, 90 * M, 40 * M] : [14 * M + size * 2, 75 * M + size * 4, 95 * M + size * 5];
  /** How far anything may stand from the middle without being in the way of the model. */
  const clear = Math.max(size * 0.75, 60);

  /** A flat ground out to where it fades, in a picture `tile` mm wide. */
  const flat = (texture: THREE.Texture, tile: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}, w = until * 2.2, d = w, lift = 0, order = 0) => {
    keep(texture);
    texture.repeat.set(w / tile, d / tile);
    const m = paint('#ffffff', { map: texture, ...extra });
    if (order) { m.polygonOffset = true; m.polygonOffsetFactor = m.polygonOffsetUnits = -order * 0.5; }
    const x = mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), m, ground);
    x.position.y = lift;
    x.receiveShadow = true;
    x.renderOrder = -9 + order;
    return x;
  };
  const sky = (texture: THREE.Texture) => {
    const m = keep(new THREE.MeshBasicMaterial({ map: keep(texture), side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false }));
    mesh(new THREE.SphereGeometry(far * 0.96, 48, 24), m, dome).renderOrder = -20;
  };

  /** A tree of a few round masses, many at once. */
  const trees = (places: { x: number; z: number; tall: number }[], into: THREE.Object3D) => {
    const tones = hour === 'day' ? ['#79ad62', '#93bf6a', '#649d5e'] : hour === 'dusk' ? ['#3c4a45', '#4a5248', '#34423f'] : ['#17231f', '#1c2a22', '#14201d'];
    const bark = paint(hour === 'day' ? '#7a5f49' : '#2f2830');
    const leaf = paint('#ffffff', { vertexColors: true, roughness: 1 });
    const trunks = new THREE.InstancedMesh(keep(new THREE.CylinderGeometry(0.035, 0.055, 0.5, 7).translate(0, 0.25, 0)), bark, places.length);
    const crowns = new THREE.InstancedMesh(keep(crown()), leaf, places.length * 4);
    const roll = dice(31);
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    places.forEach((p, i) => {
      trunks.setMatrixAt(i, m.makeScale(p.tall, p.tall, p.tall).setPosition(p.x, 0, p.z));
      const tone = tones[Math.floor(roll() * tones.length)];
      [[0, 0.62, 0, 0.25], [0.15, 0.52, 0.06, 0.18], [-0.14, 0.55, -0.05, 0.19], [0.02, 0.8, -0.02, 0.17]].forEach(([x, y, z, r], k) => {
        const s = r * p.tall * (0.9 + roll() * 0.25);
        crowns.setMatrixAt(i * 4 + k, m.makeRotationY(roll() * 6.3).scale(new THREE.Vector3(s, s * 0.92, s)).setPosition(p.x + x * p.tall, y * p.tall, p.z + z * p.tall));
        crowns.setColorAt(i * 4 + k, c.set(tone).offsetHSL(0, 0, (roll() - 0.5) * 0.05));
      });
    });
    const spot = keep(picture(64, 64, (g, w, h) => {
      const s = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      s.addColorStop(0, 'rgba(0,0,0,0.42)');
      s.addColorStop(0.5, 'rgba(0,0,0,0.24)');
      s.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = s;
      g.fillRect(0, 0, w, h);
    }, false));
    const shade = new THREE.InstancedMesh(keep(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), keep(new THREE.MeshBasicMaterial({ map: spot, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1.5, polygonOffsetUnits: -1.5 })), places.length);
    shade.renderOrder = -6;
    places.forEach((p, i) => shade.setMatrixAt(i, m.makeScale(p.tall * 0.85, 1, p.tall * 0.85).setPosition(p.x, 0, p.z)));
    for (const x of [trunks, crowns, shade]) { x.raycast = () => {}; x.castShadow = false; x.frustumCulled = false; used.push(x); into.add(x); }
  };
  const lawn = () => picture(256, 256, (g, w, h) => {
    grain(g, w, h, hour === 'day' ? '#8fb268' : hour === 'dusk' ? '#4b5347' : '#18211e', hour === 'day' ? 26 : 12, 2);
    const roll = dice(6);
    g.lineWidth = 1;
    for (let i = 0; i < 700; i++) {
      const [x, y] = [roll() * w, roll() * h];
      g.strokeStyle = roll() > 0.5 ? 'rgba(20,40,10,0.13)' : 'rgba(230,250,190,0.10)';
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (roll() - 0.5) * 5, y - 3 - roll() * 7);
      g.stroke();
    }
  });

  /** No water is drawn inside a hull, wherever it has got to. */
  const inside = (water: THREE.Material, hull: NonNullable<PlaceOptions['hull']>) => {
    const { columns, cell, moved } = hull;
    const [x0, y0] = [Math.min(...columns.map((c) => c.x)) - cell[0] / 2, Math.min(...columns.map((c) => c.y)) - cell[1] / 2];
    const [nx, ny] = [Math.round((Math.max(...columns.map((c) => c.x)) + cell[0] / 2 - x0) / cell[0]), Math.round((Math.max(...columns.map((c) => c.y)) + cell[1] / 2 - y0) / cell[1])];
    const data = new Uint8Array(nx * ny * 4);
    for (const c of columns) { const k = (Math.floor((c.y - y0) / cell[1]) * nx + Math.floor((c.x - x0) / cell[0])) * 4; data.fill(255, k, k + 4); }
    const mask = keep(new THREE.DataTexture(data, nx, ny));
    mask.magFilter = mask.minFilter = THREE.LinearFilter;
    mask.needsUpdate = true;
    const back = { value: new THREE.Matrix4() };
    /** From the scene to the hull as drawn, each frame. */
    hullMoves = () => { const m = moved(); if (m) back.value.copy(m).invert(); else back.value.identity(); };
    water.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { hullMask: { value: mask }, hullBack: back, hullBox: { value: new THREE.Vector4(x0, y0, nx * cell[0], ny * cell[1]) } });
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 hullBack;\nvarying vec3 vHull;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvHull = (hullBack * modelMatrix * vec4(position, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D hullMask;\nuniform vec4 hullBox;\nvarying vec3 vHull;').replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nvec2 hullAt = (vec2(vHull.x, -vHull.z) - hullBox.xy) / hullBox.zw;\nif (all(greaterThan(hullAt, vec2(0.0))) && all(lessThan(hullAt, vec2(1.0))) && texture2D(hullMask, hullAt).r > 0.5) discard;');
    };
  };
  let hullMoves: (() => void) | null = null;

  /** How far the ground goes before it looks the same again: it moves on by whole ones, so it seems to stay. */
  let step = 0;
  let look: SceneLook = { environment: hour === 'day' ? 'daylight' : 'studio', exposure: hour === 'day' ? 1 : hour === 'dusk' ? 0.8 : 0.55 };
  /** A sun of its own, from the left of the view a model opens in: low and warm in the evening, so the model stays as clear to see as by day. */
  let sun: { color: string; intensity: number; position: [number, number, number] } | null = hour === 'day' ? { color: '#fff1d6', intensity: 3, position: [-270, 400, 220] } : hour === 'dusk' ? { color: '#ffc094', intensity: 2.6, position: [-330, 250, 220] } : { color: '#a9bcff', intensity: 0.9, position: [-240, 380, 240] };
  let haze = SKIES[hour].ground;

  if (kind === 'road') {
    sky(outside(hour));
    step = 24 * M;
    const along = new THREE.Group();
    along.rotation.y = (o.heading * Math.PI) / 180;
    const wide = Math.max(3.4 * M, o.size * 1.5);
    flat(lawn(), 2 * M);
    const tar = picture(512, 512, (g, w, h) => {
      grain(g, w, h, hour === 'day' ? '#73767c' : hour === 'dusk' ? '#41404b' : '#1c2029', 20, 4);
      const roll = dice(14);
      for (let i = 0; i < 900; i++) {
        g.fillStyle = roll() > 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.12)';
        g.fillRect(roll() * w, roll() * h, 1 + roll() * 2, 1 + roll() * 2);
      }
    });
    const length = until * 2.2;
    const road = flat(tar, 2 * M, { roughness: 0.95 }, length, wide, 0, 1);
    along.add(road);
    const line = paint(hour === 'day' ? '#f3f1ea' : '#b9b5ae', { roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const bar = (w: number, d: number, z: number, x = 0) => {
      const b = mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), line, along);
      b.position.set(x, 0, z);
      b.receiveShadow = true;
      b.renderOrder = -7;
    };
    for (const s of [-1, 1]) bar(length, 90, s * (wide / 2 - 160));
    // The model stands beside the middle line, not on it.
    const middle = Math.min(wide * 0.28, 950);
    const dashes = new THREE.InstancedMesh(keep(new THREE.PlaneGeometry(2 * M, 100).rotateX(-Math.PI / 2)), line, Math.ceil(length / (4 * M)));
    for (let i = 0; i < dashes.count; i++) dashes.setMatrixAt(i, new THREE.Matrix4().setPosition((i - dashes.count / 2) * 4 * M, 0, -middle));
    dashes.raycast = () => {};
    dashes.frustumCulled = false;
    dashes.receiveShadow = true;
    dashes.renderOrder = -7;
    used.push(dashes);
    along.add(dashes);
    const row: { x: number; z: number; tall: number }[] = [];
    // Three trees that come round again and again, so the road can go on for ever.
    for (let n = -3; n <= 3; n++) for (const [x, off, tall] of [[1.5, 1.6, 4.4], [9.5, 3.6, 5.6], [17, 2.3, 4.9]]) for (const s of [-1, 1]) row.push({ x: (n * 24 + x + (s > 0 ? 4 : 0)) * M, z: s * (wide / 2 + (off + (s > 0 ? 0.8 : 0)) * M), tall: tall * M * (s > 0 ? 0.92 : 1.05) });
    trees(row, along);
    ground.add(along);
  } else if (kind === 'water') {
    sky(outside(hour));
    step = 3 * M;
    const tone = hour === 'day' ? '#4f8fa8' : hour === 'dusk' ? '#2c4a5c' : '#0f2230';
    haze = hour === 'day' ? '#b9d3da' : haze;
    // Waves that run through each other, as how the surface leans: whole waves to a tile, so it meets itself.
    const waves = picture(256, 256, (g, w, h) => {
      const roll = dice(40);
      const all = Array.from({ length: 14 }, (_, i) => ({ u: Math.round((roll() - 0.5) * (5 + i)), v: 2 + Math.round(roll() * (3 + i)), a: 1 / (3 + i), p: roll() * 6.3 }));
      const data = g.createImageData(w, h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let [dx, dy] = [0, 0];
        for (const { u, v, a, p } of all) { const c = Math.cos(((x * u + y * v) / w) * 2 * Math.PI + p) * a; dx += c * u * 0.16; dy += c * v * 0.16; }
        const l = Math.hypot(dx, dy, 1);
        data.data.set([(dx / l + 1) * 127.5, (dy / l + 1) * 127.5, (1 / l + 1) * 127.5, 255], (y * w + x) * 4);
      }
      g.putImageData(data, 0, 0);
    });
    waves.colorSpace = THREE.NoColorSpace;
    keep(waves);
    const wide = until * 2.2;
    waves.repeat.set(wide / step, wide / step);
    const water = paint(tone, { normalMap: waves, normalScale: new THREE.Vector2(0.55, 0.55), roughness: 0.16, metalness: 0.1, transparent: true, opacity: 0.86, depthWrite: false });
    if (o.hull) inside(water, o.hull);
    const top = mesh(new THREE.PlaneGeometry(wide, wide).rotateX(-Math.PI / 2), water, ground);
    top.receiveShadow = true;
    top.renderOrder = -7;
    // What lies under it: dark, so that the keel fades into it.
    const bed = mesh(new THREE.PlaneGeometry(wide, wide).rotateX(-Math.PI / 2), keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(tone).multiplyScalar(0.45) })), ground);
    bed.position.y = -Math.max(size * 0.6, 400);
    bed.renderOrder = -9;
  } else if (kind === 'park') {
    sky(outside(hour));
    flat(lawn(), 2 * M);
    const roll = dice(77);
    const spots: { x: number; z: number; tall: number }[] = [];
    for (let i = 0; i < 46; i++) {
      const [a, far] = [roll() * Math.PI * 2, clear + 3.5 * M + size * 0.6 + roll() ** 0.7 * 34 * M];
      spots.push({ x: Math.cos(a) * far, z: Math.sin(a) * far, tall: (3.6 + roll() * 3.2) * M });
    }
    trees(spots, group);
    const petals = new THREE.InstancedMesh(keep(new THREE.SphereGeometry(1, 6, 4)), paint('#ffffff'), 260);
    const c = new THREE.Color();
    for (let i = 0; i < petals.count; i++) {
      const [a, off] = [roll() * Math.PI * 2, clear + 0.3 * M + roll() * 9 * M];
      const r = 14 + roll() * 12;
      petals.setMatrixAt(i, new THREE.Matrix4().makeScale(r, r * 0.6, r).setPosition(Math.cos(a) * off, 26, Math.sin(a) * off));
      petals.setColorAt(i, c.set(['#ffffff', '#ffe27a', '#f4a9c0', '#c9b6f2'][i % 4]).multiplyScalar(hour === 'day' ? 1 : 0.45));
    }
    petals.raycast = () => {};
    petals.frustumCulled = false;
    used.push(petals);
    group.add(petals);
  } else if (kind === 'moon' || kind === 'space') {
    sky(heavens(kind === 'moon'));
    look = { environment: 'studio', exposure: 0.9 };
    sun = { color: '#ffffff', intensity: 2, position: [380, 260, 180] };
    haze = '#04050a';
    if (kind === 'moon') {
      step = 0;
      // Pits with a raised edge, drawn twice: how high the ground is, which the light then shapes, and a little of its colour.
      const pits = (g: CanvasRenderingContext2D, w: number, h: number, stops: [number, string][]) => {
        const roll = dice(13);
        for (let i = 0; i < 260; i++) {
          const [x, y, r] = [roll() * w, roll() * h, 3 + roll() ** 7 * 90];
          for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) {
            const pit = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
            for (const [at, tone] of stops) pit.addColorStop(at, tone);
            g.fillStyle = pit;
            g.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
          }
        }
      };
      const dust = picture(1024, 1024, (g, w, h) => {
        grain(g, w, h, '#8b8a87', 16, 9);
        pits(g, w, h, [[0, 'rgba(70,70,72,0.16)'], [0.7, 'rgba(70,70,72,0.12)'], [0.84, 'rgba(215,212,205,0.14)'], [1, 'rgba(150,150,146,0)']]);
      });
      const high = keep(picture(1024, 1024, (g, w, h) => {
        grain(g, w, h, '#808080', 10, 10);
        pits(g, w, h, [[0, 'rgba(20,20,20,0.6)'], [0.45, 'rgba(30,30,30,0.55)'], [0.78, 'rgba(225,225,225,0.55)'], [1, 'rgba(128,128,128,0)']]);
      }));
      high.colorSpace = THREE.NoColorSpace;
      const wideAs = Math.max(6 * M, size * 3);
      high.repeat.setScalar((until * 2.2) / wideAs);
      flat(dust, wideAs, { bumpMap: high, bumpScale: 12 });
      const roll = dice(19);
      const rocks = new THREE.InstancedMesh(keep(new THREE.IcosahedronGeometry(1, 0)), paint('#8b8a86', { flatShading: true }), 130);
      for (let i = 0; i < rocks.count; i++) {
        const [a, r] = [roll() * Math.PI * 2, (0.03 + roll() ** 5 * 0.55) * Math.max(M, size * 0.6)];
        const off = clear + r * 2 + roll() ** 0.6 * 24 * Math.max(M, size * 0.6);
        rocks.setMatrixAt(i, new THREE.Matrix4().makeRotationY(roll() * 6).scale(new THREE.Vector3(r, r * 0.7, r * 0.85)).setPosition(Math.cos(a) * off, r * 0.2, Math.sin(a) * off));
      }
      rocks.raycast = () => {};
      rocks.frustumCulled = false;
      rocks.castShadow = true;
      used.push(rocks);
      group.add(rocks);
    }
  } else if (kind === 'room') {
    const [w, d] = [Math.max(4.6 * M, size * 2.6), Math.max(4 * M, size * 2.4)];
    const h = Math.max(2.5 * M, o.height * 1.35);
    const day = hour === 'day';
    look = { environment: 'studio', exposure: day ? 1.02 : 0.72 };
    sun = null;
    haze = day ? '#efeae1' : '#2a2624';
    const floor = flat(picture(1024, 1024, (g, a, b) => boards(g, a, b, 8, day ? ['#c69f73', '#bd9468', '#cfa97e', '#b88f63'] : ['#6d5441', '#654d3b', '#755b47', '#5f4837'], 41, 'rgba(40,24,10,0.55)')), 1.1 * M, { roughness: 0.6 }, w, d);
    floor.renderOrder = -9;
    // Walls are seen from the inside only: the ones between the eye and the model are not there.
    const wall = paint(day ? '#ece6da' : '#4a4643', { side: THREE.BackSide, roughness: 1 });
    const box = mesh(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), [wall, wall, keep(new THREE.MeshBasicMaterial({ visible: false })), keep(new THREE.MeshBasicMaterial({ visible: false })), wall, wall] as unknown as THREE.Material);
    box.renderOrder = -10;
    box.receiveShadow = true;
    /** Something flat on a wall, facing in: only seen when its wall is. 0 is the back wall, then round to the left, the front, the right. */
    const onWall = (side: 0 | 1 | 2 | 3, x: number, y: number, wide: number, high: number, m: THREE.Material, out = 6) => {
      const p = mesh(new THREE.PlaneGeometry(wide, high), m);
      const deep = (side % 2 ? w : d) / 2 - out;
      p.rotation.y = side * (Math.PI / 2);
      p.position.set(0, y, 0).add(new THREE.Vector3(x, 0, -deep).applyAxisAngle(new THREE.Vector3(0, 1, 0), p.rotation.y));
      p.receiveShadow = true;
      return p;
    };
    const skirting = paint(day ? '#fbf9f4' : '#5d5854', { roughness: 0.7 });
    for (const s of [0, 1, 2, 3] as const) onWall(s, 0, 55, s % 2 ? d : w, 110, skirting, 14);
    const glass = keep(new THREE.MeshBasicMaterial({ map: keep(outside(hour)), toneMapped: false, fog: false }));
    glass.map!.repeat.set(0.16, 0.3);
    glass.map!.offset.set(0.1, 0.48);
    for (const s of [0, 3] as const) {
      const at = s ? -d * 0.05 : -w * 0.17;
      const [ww, hh, y] = [1.35 * M, 1.25 * M, Math.min(1.62 * M, h * 0.62)];
      onWall(s, at, y, ww + 150, hh + 150, skirting, 10);
      onWall(s, at, y, ww, hh, glass, 16);
      onWall(s, at, y, 38, hh, skirting, 22);
      onWall(s, at, y, ww, 38, skirting, 22);
    }
    const art = picture(256, 320, (g, a, b) => {
      g.fillStyle = '#f4ede0'; g.fillRect(0, 0, a, b);
      for (const [x, y, r, tone] of [[92, 118, 58, '#d98a5b'], [158, 170, 70, '#6e97a3'], [110, 226, 46, '#e3bd62']] as const) { g.globalAlpha = 0.9; g.fillStyle = tone; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
      g.globalAlpha = 1;
    }, false);
    onWall(0, w * 0.27, Math.min(1.6 * M, h * 0.6), 560, 690, paint('#54463b'), 10);
    onWall(0, w * 0.27, Math.min(1.6 * M, h * 0.6), 500, 630, paint(day ? '#ffffff' : '#8a8580', { map: keep(art) }), 16);
    // A plant in the corner.
    const corner = new THREE.Vector3(-w / 2 + 420, 0, -d / 2 + 420);
    const pot = mesh(new THREE.CylinderGeometry(150, 115, 260, 28), paint(day ? '#d9d2c5' : '#6b655e'));
    pot.position.copy(corner).setY(130);
    pot.castShadow = true;
    const roll = dice(51);
    const leafy = new THREE.Shape().moveTo(0, 0).quadraticCurveTo(0.24, 0.45, 0, 1).quadraticCurveTo(-0.24, 0.45, 0, 0);
    const leaves = new THREE.InstancedMesh(keep(new THREE.ShapeGeometry(leafy, 8)), paint(day ? '#5f8b5c' : '#32473a', { side: THREE.DoubleSide }), 22);
    for (let i = 0; i < leaves.count; i++) {
      const long = 420 + roll() * 430;
      const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.15 + roll() * 0.75, (i / 22) * Math.PI * 4 + roll(), 0, 'YXZ'));
      leaves.setMatrixAt(i, new THREE.Matrix4().compose(corner.clone().setY(250), turn, new THREE.Vector3(long, long, long)));
    }
    leaves.raycast = () => {};
    leaves.castShadow = true;
    used.push(leaves);
    group.add(leaves);
  } else {
    // A workbench, with what lies on one: true sizes, so a small thing is seen to be small.
    const day = hour === 'day';
    sky(workshop(hour));
    look = { environment: 'studio', exposure: day ? 1 : 0.7 };
    sun = null;
    haze = day ? '#b9ac99' : '#2b231e';
    flat(picture(1024, 1024, (g, a, b) => boards(g, a, b, 4, day ? ['#c9a477', '#c39c6e', '#d0ac80'] : ['#7a5f47', '#715741', '#82664d'], 61, 'rgba(50,30,12,0.4)')), 620, { roughness: 0.55 });
    const back = -clear;
    const rule = picture(1024, 96, (g, a, b) => {
      grain(g, a, b, '#c9cdd2', 10, 71);
      g.fillStyle = '#23262b';
      g.font = '22px sans-serif';
      g.textAlign = 'center';
      for (let mm = 0; mm <= 300; mm++) {
        const x = 10 + (mm / 300) * (a - 20);
        g.fillRect(x - 0.6, 0, 1.2, mm % 10 === 0 ? 34 : mm % 5 === 0 ? 24 : 15);
        if (mm % 10 === 0 && mm && mm < 300) g.fillText(String(mm / 10), x, 58);
      }
    }, false);
    const steel = paint('#ffffff', { map: keep(rule), metalness: 0.35, roughness: 0.42 });
    const plain = paint('#b9bec4', { metalness: 0.5, roughness: 0.4 });
    const ruler = mesh(new THREE.BoxGeometry(310, 1.4, 29), [plain, plain, steel, plain, plain, plain] as unknown as THREE.Material);
    ruler.position.set(-20, 0.7, back - 34);
    const pencil = new THREE.Group();
    const wood = mesh(new THREE.CylinderGeometry(3.7, 3.7, 150, 6), paint('#e2a73b', { roughness: 0.45, flatShading: true }), pencil);
    const tip = mesh(new THREE.ConeGeometry(3.7, 16, 6), paint('#e9cfa8'), pencil);
    tip.position.y = 83;
    const lead = mesh(new THREE.ConeGeometry(1.2, 5, 6), paint('#2c2c30'), pencil);
    lead.position.y = 88.8;
    const rubber = mesh(new THREE.CylinderGeometry(3.7, 3.7, 12, 12), paint('#d98b86'), pencil);
    rubber.position.y = -80;
    pencil.rotation.set(0, 0.5, Math.PI / 2, 'YXZ');
    pencil.position.set(clear + 78, 3.4, clear * 0.25 + 20);
    group.add(pencil);
    const mug = new THREE.Group();
    const glaze = paint(day ? '#5b7f95' : '#4a6879', { roughness: 0.3, side: THREE.DoubleSide });
    const profile = [[0, 0], [37, 0], [40, 4], [41, 92], [39, 95], [37, 92], [36, 8], [0, 7]].map(([x, y]) => new THREE.Vector2(x, y));
    const cup = mesh(new THREE.LatheGeometry(profile, 44), glaze, mug);
    const tea = mesh(new THREE.CircleGeometry(36.6, 36).rotateX(-Math.PI / 2), paint('#5a3520', { roughness: 0.15 }), mug);
    tea.position.y = 76;
    const handle = mesh(new THREE.TorusGeometry(25, 5.5, 12, 28, Math.PI), glaze, mug);
    handle.position.set(39, 50, 0);
    handle.rotation.z = -Math.PI / 2;
    mug.position.set(-clear - 95, 0, back - 70);
    mug.rotation.y = 0.6;
    group.add(mug);
    for (const x of [ruler, wood, tip, lead, rubber, cup, handle]) x.castShadow = x.receiveShadow = true;
  }

  group.position.copy(o.at);
  const fog = new THREE.Fog(haze, from, until);
  // It comes up out of nothing: everything see-through for a moment, then solid.
  const materials = new Map<THREE.Material, { opacity: number; transparent: boolean }>();
  group.traverse((x) => {
    const m = (x as THREE.Mesh).material;
    for (const each of Array.isArray(m) ? m : m ? [m] : []) materials.set(each, { opacity: each.opacity, transparent: each.transparent });
  });
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let shown = still ? 1 : 0;
  let to = 1;
  let last = performance.now();
  let fading: boolean | null = null;
  const fade = () => {
    const now = shown < 1;
    materials.forEach((was, m) => {
      m.opacity = was.opacity * shown;
      if (now !== fading) { m.transparent = now || was.transparent; m.needsUpdate = true; }
    });
    fading = now;
  };
  fade();
  scene.add(group);
  dome.position.copy(camera.position).sub(group.position);

  return {
    /** The light that goes with it, and how far one sees. */
    look,
    sun,
    fog,
    far,
    /** The highest one looks down on it from, degrees: low enough outdoors to see the sky. */
    eye: kind === 'bench' ? 24 : kind === 'room' ? 20 : 9,
    /** Whether shadows and the floor are its own (there is none in space). */
    grounded: kind !== 'space',

    /** The model has gone this far from where it began (in the scene): the ground goes along under it, by whole steps. */
    follow(gone: THREE.Vector3) {
      const way = new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), (o.heading * Math.PI) / 180);
      if (step) ground.position.copy(way).multiplyScalar(Math.round(gone.dot(way) / step) * step);
    },

    /** One frame. True while it is coming or going. */
    frame(now: number): boolean {
      hullMoves?.();
      dome.position.copy(camera.position).sub(group.position);
      const passed = now - last;
      last = now;
      if (shown === to) return false;
      shown = still ? to : to > shown ? Math.min(to, shown + passed / FADE_MS) : Math.max(to, shown - passed / FADE_MS);
      fade();
      return true;
    },

    leave() {
      to = 0;
      last = performance.now();
    },

    get done() {
      return to === 0 && shown === 0;
    },

    dispose() {
      scene.remove(group);
      used.forEach((x) => x.dispose());
    },
  };
}
