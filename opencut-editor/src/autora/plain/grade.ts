/**
 * Light and colour on one picture (../adjust.ts), by the graphics card through WebGL 2, which every browser the editor runs in has.
 * One small drawing of its own, kept: the picture goes in, and comes out on the canvas it is given.
 */
import type { Grade } from "../adjust";

const VERTEX = `#version 300 es
out vec2 at;
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); at = vec2(p.x, 1.0 - p.y); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 at; out vec4 colour;
uniform sampler2D picture;
uniform float exposure, contrast, highlights, shadows, saturation, warmth, tint, fade, vignette;
const vec3 LIGHT = vec3(0.2126, 0.7152, 0.0722);
void main() {
  vec4 from = texture(picture, at);
  if (from.a <= 0.0) { colour = vec4(0.0); return; }
  vec3 c = from.rgb / from.a;
  c = pow(pow(c, vec3(2.2)) * exp2(exposure * 2.0), vec3(1.0 / 2.2));
  c *= vec3(1.0 + warmth * 0.18 + tint * 0.06, 1.0 - tint * 0.14, 1.0 - warmth * 0.18 + tint * 0.06);
  float light = clamp(dot(c, LIGHT), 0.0, 1.0);
  c += shadows * 0.45 * (1.0 - smoothstep(0.0, 0.6, light)) * (light + 0.08);
  c += highlights * 0.45 * smoothstep(0.4, 1.0, light) * (highlights < 0.0 ? light : 1.08 - light);
  c = (c - 0.5) * (contrast < 0.0 ? 1.0 + contrast * 0.8 : 1.0 + contrast * 1.2) + 0.5;
  c = mix(vec3(dot(c, LIGHT)), c, 1.0 + saturation);
  c = c * (1.0 - fade * 0.3) + fade * 0.16;
  c *= 1.0 - vignette * 0.85 * smoothstep(0.35, 0.95, length((at - 0.5) * 1.35));
  colour = vec4(clamp(c, 0.0, 1.0) * from.a, from.a);
}`;

interface Painter { canvas: OffscreenCanvas; gl: WebGL2RenderingContext; at: (name: string) => WebGLUniformLocation | null }
let painter: Painter | null | undefined;

function start(): Painter | null {
  const canvas = new OffscreenCanvas(2, 2), gl = canvas.getContext("webgl2", { premultipliedAlpha: true, antialias: false });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { console.warn("Light and colour cannot be drawn:", gl.getProgramInfoLog(program)); return null; }
  gl.useProgram(program);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const [what, how] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, what, how);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  // A phone takes the card away from a page out of sight: a new one is made the next time.
  canvas.addEventListener("webglcontextlost", () => { painter = undefined; }, { once: true });
  const places = new Map<string, WebGLUniformLocation | null>();
  return { canvas, gl, at: (name) => { if (!places.has(name)) places.set(name, gl.getUniformLocation(program, name)); return places.get(name) ?? null; } };
}

/** Draws `picture` with that light and colour (one after another) on `onto`, over what was there. Where it cannot be done the picture is as it was. */
export function drawGraded(onto: OffscreenCanvas, picture: TexImageSource & CanvasImageSource, grades: readonly Grade[]): void {
  const ctx = onto.getContext("2d"), { width, height } = onto;
  if (!ctx) return;
  ctx.clearRect(0, 0, width, height);
  if (painter === undefined || painter?.gl.isContextLost()) painter = start();
  if (!painter) { ctx.drawImage(picture, 0, 0, width, height); return; }
  const { canvas, gl, at } = painter;
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
  gl.viewport(0, 0, width, height);
  let from = picture;
  for (const grade of grades) {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, from);
    for (const [name, value] of Object.entries(grade)) gl.uniform1f(at(name), value);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(canvas, 0, 0);
    from = onto;
  }
}
