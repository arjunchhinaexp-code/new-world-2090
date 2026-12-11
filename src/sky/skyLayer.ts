// A MapLibre custom layer that draws everything in the sky: pods, their light trails, the lane
// network and the player's route. It uses MapLibre's own projection shader code, so the same
// geometry works on the globe, on the flat map, and during the transition between them.

import type { CustomLayerInterface, CustomRenderMethodInput, Map as MlMap } from 'maplibre-gl';
import { mercX, mercY } from '../geo';

const EXTENT = 8192;

/** Where a batch's coordinates live: mercator = origin + xy * scale; z is metres above ground. */
export interface Space {
  ox: number;
  oy: number;
  sx: number;
  sy: number;
}

export const MERCATOR_SPACE: Space = { ox: 0, oy: 0, sx: 1, sy: 1 };

export interface SegStyle {
  /** Multiplies each instance's width. */
  widthScale: number;
  /** Segments shorter than this on screen are stretched to it, so distant pods stay visible. */
  minLenPx: number;
  /** If set, widths are metres and scale with distance; clamped to [minPx, maxPx]. */
  physical: boolean;
  minPx: number;
  maxPx: number;
  alpha: number;
  /** Brightness at the tail end relative to the head. */
  tail: number;
  /** Moving dashes: length in source units, and how far they have moved. 0 length = solid. */
  dashLen: number;
  dashOffset: number;
  depthTest: boolean;
  elevScale: number;
  /** Draw each instance as a soft round dot instead of a ribbon. */
  round: boolean;
}

export const DEFAULT_SEG_STYLE: SegStyle = {
  widthScale: 1,
  minLenPx: 0,
  physical: false,
  minPx: 1,
  maxPx: 64,
  alpha: 1,
  tail: 0,
  dashLen: 0,
  dashOffset: 0,
  depthTest: true,
  elevScale: 1,
  round: false,
};

export const SEG_STRIDE = 12;
export const ARC_STRIDE = 14;
export const MESH_STRIDE = 8;

/** Instanced line segments: [p0 xyz, p1 xyz, rgba, width, dash coordinate]. */
export class SegBatch {
  data: Float32Array;
  count = 0;
  space: Space = MERCATOR_SPACE;
  style: SegStyle = { ...DEFAULT_SEG_STYLE };
  visible = true;
  dirty = true;
  buffer: WebGLBuffer | null = null;
  vao: WebGLVertexArrayObject | null = null;
  capacity = 0;

  constructor(capacity: number, style: Partial<SegStyle> = {}) {
    this.data = new Float32Array(capacity * SEG_STRIDE);
    Object.assign(this.style, style);
  }

  ensure(n: number): void {
    if (n * SEG_STRIDE > this.data.length) {
      const bigger = new Float32Array(Math.ceil(n * 1.5) * SEG_STRIDE);
      bigger.set(this.data);
      this.data = bigger;
    }
  }

  clear(): void {
    this.count = 0;
    this.dirty = true;
  }

  add(
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    r: number, g: number, b: number, a: number,
    width: number, dash = 0,
  ): void {
    this.ensure(this.count + 1);
    const o = this.count * SEG_STRIDE;
    const d = this.data;
    d[o] = x0; d[o + 1] = y0; d[o + 2] = z0;
    d[o + 3] = x1; d[o + 4] = y1; d[o + 5] = z1;
    d[o + 6] = r; d[o + 7] = g; d[o + 8] = b; d[o + 9] = a;
    d[o + 10] = width; d[o + 11] = dash;
    this.count++;
    this.dirty = true;
  }
}

/** Pods that fly great-circle arcs, animated entirely on the GPU. */
export class ArcBatch {
  data = new Float32Array(0);
  count = 0;
  /** How many of the instances to draw (population slider). */
  drawCount = 0;
  dirty = true;
  buffer: WebGLBuffer | null = null;
  vao: WebGLVertexArrayObject | null = null;
  alpha = 1;
}

/** Instanced pod bodies: [centre xyz, heading, tint rgb, scale]. */
export class MeshBatch {
  data: Float32Array;
  count = 0;
  space: Space = MERCATOR_SPACE;
  buffer: WebGLBuffer | null = null;
  vao: WebGLVertexArrayObject | null = null;
  capacity = 0;
  alpha = 1;
  constructor(capacity: number) {
    this.data = new Float32Array(capacity * MESH_STRIDE);
  }
  ensure(n: number): void {
    if (n * MESH_STRIDE > this.data.length) {
      const bigger = new Float32Array(Math.ceil(n * 1.5) * MESH_STRIDE);
      bigger.set(this.data);
      this.data = bigger;
    }
  }
  add(x: number, y: number, z: number, heading: number, r: number, g: number, b: number, scale: number): void {
    this.ensure(this.count + 1);
    const o = this.count * MESH_STRIDE;
    const d = this.data;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = heading;
    d[o + 4] = r; d[o + 5] = g; d[o + 6] = b; d[o + 7] = scale;
    this.count++;
  }
}

const PROJ_COMMON = /* glsl */ `
uniform vec2 u_viewport;
vec4 projectAt(vec2 tile, float elev, out float hidden) {
  vec4 c = projectTileFor3D(tile, elev);
  hidden = 0.0;
#ifdef GLOBE
  vec4 h = projectTileWithElevation(tile, elev);
  if (h.z > h.w) hidden = 1.0;
#endif
  if (c.w <= 0.0001) hidden = 1.0;
  return c;
}
// Screen-space quad around the segment from clip point c0 (tail) to c1 (head).
vec4 ribbon(vec4 c0, vec4 c1, vec2 quad, float halfWidth, float minLen, out vec2 uv) {
  vec2 half_vp = u_viewport * 0.5;
  vec2 s0 = c0.xy / c0.w * half_vp;
  vec2 s1 = c1.xy / c1.w * half_vp;
  vec2 d = s1 - s0;
  float len = length(d);
  vec2 dir = len > 0.001 ? d / len : vec2(1.0, 0.0);
  float ext = max(0.0, (minLen - len) * 0.5) + halfWidth;
  vec2 nrm = vec2(-dir.y, dir.x);
  vec2 p = mix(s0 - dir * ext, s1 + dir * ext, quad.x) + nrm * quad.y * halfWidth;
  float w = mix(c0.w, c1.w, quad.x);
  float z = mix(c0.z / c0.w, c1.z / c1.w, quad.x);
  uv = quad;
  return vec4(p / half_vp * w, z * w, w);
}
`;

function segVertex(prelude: string, define: string): string {
  return `#version 300 es
precision highp float;
${prelude}
${define}
${PROJ_COMMON}
layout(location=0) in vec2 a_quad;
layout(location=1) in vec3 a_p0;
layout(location=2) in vec3 a_p1;
layout(location=3) in vec4 a_color;
layout(location=4) in vec2 a_style;
uniform vec2 u_off;
uniform vec2 u_scale;
uniform vec4 u_size;      // widthScale, minLenPx, minPx, maxPx
uniform vec2 u_phys;      // physical flag, elevation scale
out vec2 v_uv;
out vec4 v_color;
out float v_s;
void main() {
  float h0; float h1;
  vec2 t0 = u_off + a_p0.xy * u_scale;
  vec2 t1 = u_off + a_p1.xy * u_scale;
  vec4 c0 = projectAt(t0, a_p0.z * u_phys.y, h0);
  vec4 c1 = projectAt(t1, a_p1.z * u_phys.y, h1);
  if (h0 + h1 > 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float width = a_style.x * u_size.x;
  if (u_phys.x > 0.5) {
    // Metres to pixels at this depth: project a point five metres east and five metres north.
    float hh;
    vec4 ce = projectAt(t1 + vec2(5.0, 0.0) * abs(u_scale), a_p1.z * u_phys.y, hh);
    vec4 cn = projectAt(t1 + vec2(0.0, 5.0) * abs(u_scale), a_p1.z * u_phys.y, hh);
    vec2 s1 = c1.xy / c1.w;
    float ppm = max(length((ce.xy / ce.w - s1) * u_viewport), length((cn.xy / cn.w - s1) * u_viewport)) * 0.1;
    width = clamp(width * ppm, u_size.z, u_size.w);
  }
  gl_Position = ribbon(c0, c1, a_quad, width, u_size.y, v_uv);
  v_color = a_color;
  v_s = a_style.y + a_quad.x * length(a_p1 - a_p0);
}`;
}

const SEG_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_uv;
in vec4 v_color;
in float v_s;
uniform vec4 u_look; // alpha, tail, dashLen, dashOffset
out vec4 fragColor;
void main() {
  float across = 1.0 - abs(v_uv.y);
  float glow = across * across * (0.35 + 0.65 * across * across);
  float along = mix(u_look.y, 1.0, v_uv.x * v_uv.x);
  if (u_look.y < 0.0) {
    float r = clamp(1.0 - length(vec2(v_uv.x * 2.0 - 1.0, v_uv.y)), 0.0, 1.0);
    glow = r * r * (0.3 + 0.7 * r * r);
    along = 1.0;
  }
  float a = glow * along * v_color.a * u_look.x;
  if (u_look.z > 0.0) {
    float ph = fract((v_s - u_look.w) / u_look.z);
    a *= smoothstep(0.0, 0.08, ph) * smoothstep(0.5, 0.42, ph) * 0.9 + 0.1;
  }
  fragColor = vec4(v_color.rgb * a, a);
}`;

function arcVertex(prelude: string, define: string): string {
  return `#version 300 es
precision highp float;
${prelude}
${define}
${PROJ_COMMON}
layout(location=0) in vec2 a_quad;
layout(location=1) in vec3 a_a;
layout(location=2) in vec3 a_b;
layout(location=3) in vec4 a_prm;   // angle between endpoints, phase, 1 / period, cruise altitude (m)
layout(location=4) in vec4 a_col;   // rgb, width px
uniform vec3 u_tile;     // tile origin in mercator (xy), tile units per mercator unit (z)
uniform vec4 u_anim;     // time, trail length (earth radians), altitude exaggeration, size scale
uniform float u_minLen;
out vec2 v_uv;
out vec4 v_color;
out float v_s;
vec4 along(float t, out float hidden) {
  float w = a_prm.x;
  float s = sin(w);
  vec3 p = (sin((1.0 - t) * w) * a_a + sin(t * w) * a_b) / s;
  float lng = atan(p.x, p.z);
  float lat = asin(clamp(p.y, -1.0, 1.0));
  vec2 merc = vec2(lng / 6.283185307 + 0.5, 0.5 - log(tan(0.785398163 + lat * 0.5)) / 6.283185307);
  vec2 d = merc - u_tile.xy;
  d.x -= floor(d.x + 0.5);
  float alt = a_prm.w * pow(max(sin(3.14159265 * t), 0.0), 0.55) * u_anim.z;
  return projectAt(d * u_tile.z, alt, hidden);
}
void main() {
  float t = fract(a_prm.y + u_anim.x * a_prm.z);
  float dt = min(u_anim.y / a_prm.x, 0.25);
  float h0; float h1;
  vec4 c1 = along(t, h1);
  vec4 c0 = along(max(t - dt, 0.0), h0);
  if (h0 + h1 > 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  gl_Position = ribbon(c0, c1, a_quad, a_col.a * u_anim.w, u_minLen, v_uv);
  float fade = smoothstep(0.0, 0.04, t) * smoothstep(1.0, 0.96, t);
  v_color = vec4(a_col.rgb, fade);
  v_s = 0.0;
}`;
}

function meshVertex(prelude: string, define: string): string {
  return `#version 300 es
precision highp float;
${prelude}
${define}
layout(location=0) in vec3 a_pos;
layout(location=1) in vec3 a_nrm;
layout(location=2) in vec4 a_inst;  // centre xyz, heading (radians clockwise from north)
layout(location=3) in vec4 a_tint;  // rgb, scale
uniform vec2 u_off;
uniform vec2 u_scale;
uniform vec2 u_upm;                 // tile units per metre east / north
out vec3 v_nrm;
out vec3 v_tint;
out vec3 v_local;
void main() {
  float c = cos(a_inst.w);
  float s = sin(a_inst.w);
  // Model: x forward, y left, z up. Heading 0 = north.
  vec3 m = a_pos * a_tint.a;
  vec2 en = vec2(m.x * s - m.y * c, m.x * c + m.y * s);
  vec2 tile = u_off + a_inst.xy * u_scale + en * u_upm;
  gl_Position = projectTileFor3D(tile, a_inst.z + m.z);
  v_nrm = vec3(a_nrm.x * s - a_nrm.y * c, a_nrm.x * c + a_nrm.y * s, a_nrm.z);
  v_tint = a_tint.rgb;
  v_local = a_pos;
}`;
}

const MESH_FRAGMENT = `#version 300 es
precision highp float;
in vec3 v_nrm;
in vec3 v_tint;
in vec3 v_local;
uniform float u_alpha;
out vec4 fragColor;
void main() {
  vec3 n = normalize(v_nrm);
  float sun = max(dot(n, normalize(vec3(0.35, 0.45, 0.82))), 0.0);
  vec3 shell = vec3(0.78, 0.83, 0.93) * (0.22 + 0.78 * sun) + vec3(0.9) * pow(sun, 24.0) * 0.5;
  // Dark glass canopy over the front half of the roof.
  float canopy = smoothstep(0.22, 0.34, v_local.z) * smoothstep(-1.1, -0.5, v_local.x) * smoothstep(2.3, 1.6, v_local.x);
  vec3 col = mix(shell, vec3(0.03, 0.06, 0.12) + 0.35 * pow(sun, 6.0), canopy * 0.92);
  // A thin light strip along the waist in the lane colour.
  col = mix(col, v_tint * 1.3, smoothstep(0.1, 0.02, abs(v_local.z - 0.04)) * 0.7);
  // Lift ring: the underside glows in the lane colour.
  float under = smoothstep(-0.05, -0.55, n.z);
  col = mix(col, v_tint * 1.6, under * 0.9);
  col += v_tint * 0.12;
  fragColor = vec4(col * u_alpha, u_alpha);
}`;

interface Programs {
  seg: WebGLProgram;
  arc: WebGLProgram;
  mesh: WebGLProgram;
  uniforms: Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>;
}

function compile(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const make = (type: number, src: string) => {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error(`Shader compile failed: ${gl.getShaderInfoLog(sh)}`);
    }
    return sh;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, make(gl.VERTEX_SHADER, vs));
  gl.attachShader(prog, make(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error(`Shader link failed: ${gl.getProgramInfoLog(prog)}`);
  }
  return prog;
}

/** A low-poly pod: a stretched ellipsoid, flatter underneath. x forward, y left, z up, in metres. */
function podMesh(): { verts: Float32Array; index: Uint16Array } {
  const rings = 12;
  const sectors = 16;
  const verts: number[] = [];
  const index: number[] = [];
  const L = 2.6;
  const W = 1.15;
  const H = 0.8;
  for (let i = 0; i <= rings; i++) {
    const v = i / rings;
    const phi = v * Math.PI;
    for (let j = 0; j <= sectors; j++) {
      const th = (j / sectors) * Math.PI * 2;
      let x = Math.cos(phi);
      const y = Math.sin(phi) * Math.cos(th);
      let z = Math.sin(phi) * Math.sin(th);
      // A teardrop: rounded nose, long tapered tail, flat belly.
      const taper = x < 0 ? 1 - 0.55 * x * x : 1 - 0.12 * x * x;
      if (z < 0) z *= 0.45;
      x = x < 0 ? x * 1.3 : x;
      const px = x * L;
      const py = y * W * taper;
      const pz = z * H * taper;
      const nx = x / L;
      const ny = y / W;
      const nz = z / (H * (z < 0 ? 0.45 : 1));
      const nl = Math.hypot(nx, ny, nz) || 1;
      verts.push(px, py, pz, nx / nl, ny / nl, nz / nl);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < sectors; j++) {
      const a = i * (sectors + 1) + j;
      const b = a + sectors + 1;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  return { verts: new Float32Array(verts), index: new Uint16Array(index) };
}

export class SkyLayer implements CustomLayerInterface {
  readonly id = 'sky-traffic';
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;

  /** Drawn in order. */
  readonly segBatches: SegBatch[] = [];
  readonly arcs = new ArcBatch();
  readonly meshBatches: MeshBatch[] = [];

  /** Called at the start of every frame, before anything is drawn. */
  onFrame: (() => void) | null = null;

  time = 0;
  /** Trail length for GPU arcs, in metres on the ground. */
  arcTrailMetres = 40000;
  arcExaggeration = 1;
  arcSizeScale = 1;
  arcMinLen = 3;
  failed: string | null = null;

  private map!: MlMap;
  private gl!: WebGL2RenderingContext;
  private programs = new Map<string, Programs>();
  private quad: WebGLBuffer | null = null;
  private meshVbo: WebGLBuffer | null = null;
  private meshIbo: WebGLBuffer | null = null;
  private meshIndexCount = 0;

  onAdd(map: MlMap, gl: WebGL2RenderingContext): void {
    this.map = map;
    this.gl = gl;
    this.initStatic();
    map.on('webglcontextrestored', () => {
      this.programs.clear();
      for (const b of this.segBatches) {
        b.buffer = null;
        b.vao = null;
        b.dirty = true;
      }
      for (const b of this.meshBatches) {
        b.buffer = null;
        b.vao = null;
      }
      this.arcs.buffer = null;
      this.arcs.vao = null;
      this.arcs.dirty = true;
      this.initStatic();
    });
  }

  private initStatic(): void {
    const gl = this.gl;
    this.quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]), gl.STATIC_DRAW);
    const mesh = podMesh();
    this.meshVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.meshVbo);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.verts, gl.STATIC_DRAW);
    this.meshIbo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.meshIbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.index, gl.STATIC_DRAW);
    this.meshIndexCount = mesh.index.length;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
  }

  private getPrograms(args: CustomRenderMethodInput): Programs {
    const key = args.shaderData.variantName;
    let p = this.programs.get(key);
    if (!p) {
      const gl = this.gl;
      const { vertexShaderPrelude: pre, define } = args.shaderData;
      p = {
        seg: compile(gl, segVertex(pre, define), SEG_FRAGMENT),
        arc: compile(gl, arcVertex(pre, define), SEG_FRAGMENT),
        mesh: compile(gl, meshVertex(pre, define), MESH_FRAGMENT),
        uniforms: new Map(),
      };
      this.programs.set(key, p);
    }
    return p;
  }

  private loc(p: Programs, prog: WebGLProgram, name: string): WebGLUniformLocation | null {
    let m = p.uniforms.get(prog);
    if (!m) {
      m = new Map();
      p.uniforms.set(prog, m);
    }
    if (!m.has(name)) m.set(name, this.gl.getUniformLocation(prog, name));
    return m.get(name)!;
  }

  private setProjection(p: Programs, prog: WebGLProgram, pd: ReturnType<CustomRenderMethodInput['getProjectionData']>): void {
    const gl = this.gl;
    gl.uniformMatrix4fv(this.loc(p, prog, 'u_projection_matrix'), false, pd.mainMatrix as Float32Array);
    gl.uniformMatrix4fv(this.loc(p, prog, 'u_projection_fallback_matrix'), false, pd.fallbackMatrix as Float32Array);
    gl.uniform4f(this.loc(p, prog, 'u_projection_tile_mercator_coords'), ...pd.tileMercatorCoords);
    gl.uniform4f(this.loc(p, prog, 'u_projection_clipping_plane'), ...pd.clippingPlane);
    gl.uniform4f(this.loc(p, prog, 'u_projection_tile_origin'), ...pd.tileOrigin);
    gl.uniform2f(this.loc(p, prog, 'u_projection_tile_origin_position'), ...pd.tileOriginPosition);
    gl.uniform1f(this.loc(p, prog, 'u_projection_transition'), pd.projectionTransition);
    gl.uniform2f(this.loc(p, prog, 'u_viewport'), gl.drawingBufferWidth, gl.drawingBufferHeight);
  }

  render(gl: WebGL2RenderingContext, args: CustomRenderMethodInput): void {
    if (this.failed) return;
    try {
      this.onFrame?.();
      this.draw(gl, args);
    } catch (err) {
      this.failed = err instanceof Error ? err.message : String(err);
      console.error('Sky layer stopped:', err);
    }
  }

  private draw(gl: WebGL2RenderingContext, args: CustomRenderMethodInput): void {
    const map = this.map;
    const p = this.getPrograms(args);
    const dpr = gl.drawingBufferWidth / Math.max(1, map.getCanvas().clientWidth);

    // Anchor tile: positions are sent relative to a tile near the camera so 32-bit floats stay precise.
    const zoom = map.getZoom();
    const z = Math.max(0, Math.min(14, Math.floor(zoom)));
    const n = 2 ** z;
    const c = map.getCenter();
    const cmx = mercX(c.lng);
    const cmy = mercY(c.lat);
    const tx = Math.max(0, Math.min(n - 1, Math.floor(cmx * n)));
    const ty = Math.max(0, Math.min(n - 1, Math.floor(cmy * n)));
    const pd = args.getProjectionData({ tileID: { wrap: 0, canonical: { z, x: tx, y: ty } }, applyGlobeMatrix: true });
    const S = n * EXTENT;
    const tileMx = tx / n;
    const tileMy = ty / n;

    const affine = (prog: WebGLProgram, space: Space) => {
      let dx = space.ox - tileMx;
      dx -= Math.round(dx - (cmx - tileMx));
      gl.uniform2f(this.loc(p, prog, 'u_off'), dx * S, (space.oy - tileMy) * S);
      gl.uniform2f(this.loc(p, prog, 'u_scale'), space.sx * S, space.sy * S);
    };

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);

    // ---- pods on great-circle arcs
    const arcs = this.arcs;
    if (arcs.drawCount > 0 && arcs.alpha > 0.003) {
      gl.useProgram(p.arc);
      this.setProjection(p, p.arc, pd);
      if (!arcs.vao) {
        arcs.vao = gl.createVertexArray();
        arcs.buffer = gl.createBuffer();
        gl.bindVertexArray(arcs.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, arcs.buffer);
        const stride = ARC_STRIDE * 4;
        const sizes = [3, 3, 4, 4];
        let off = 0;
        sizes.forEach((sz, i) => {
          gl.enableVertexAttribArray(i + 1);
          gl.vertexAttribPointer(i + 1, sz, gl.FLOAT, false, stride, off);
          gl.vertexAttribDivisor(i + 1, 1);
          off += sz * 4;
        });
        arcs.dirty = true;
      }
      gl.bindVertexArray(arcs.vao);
      if (arcs.dirty) {
        gl.bindBuffer(gl.ARRAY_BUFFER, arcs.buffer);
        gl.bufferData(gl.ARRAY_BUFFER, arcs.data, gl.STATIC_DRAW);
        arcs.dirty = false;
      }
      gl.disable(gl.DEPTH_TEST);
      gl.uniform3f(this.loc(p, p.arc, 'u_tile'), tileMx, tileMy, S);
      gl.uniform4f(
        this.loc(p, p.arc, 'u_anim'),
        this.time,
        this.arcTrailMetres / 6371008.8,
        this.arcExaggeration,
        this.arcSizeScale * dpr,
      );
      gl.uniform1f(this.loc(p, p.arc, 'u_minLen'), this.arcMinLen * dpr);
      gl.uniform4f(this.loc(p, p.arc, 'u_look'), arcs.alpha, 0.0, 0, 0);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.min(arcs.drawCount, arcs.count));
    }

    // ---- line segments: lanes, trails, routes
    gl.useProgram(p.seg);
    this.setProjection(p, p.seg, pd);
    for (const b of this.segBatches) {
      if (!b.visible || b.count === 0 || b.style.alpha <= 0.003) continue;
      if (!b.vao) {
        b.vao = gl.createVertexArray();
        b.buffer = gl.createBuffer();
        gl.bindVertexArray(b.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, b.buffer);
        const stride = SEG_STRIDE * 4;
        const sizes = [3, 3, 4, 2];
        let off = 0;
        sizes.forEach((sz, i) => {
          gl.enableVertexAttribArray(i + 1);
          gl.vertexAttribPointer(i + 1, sz, gl.FLOAT, false, stride, off);
          gl.vertexAttribDivisor(i + 1, 1);
          off += sz * 4;
        });
        b.capacity = 0;
        b.dirty = true;
      }
      gl.bindVertexArray(b.vao);
      if (b.dirty) {
        gl.bindBuffer(gl.ARRAY_BUFFER, b.buffer);
        if (b.capacity < b.data.length) {
          gl.bufferData(gl.ARRAY_BUFFER, b.data, gl.DYNAMIC_DRAW);
          b.capacity = b.data.length;
        } else {
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, b.data, 0, b.count * SEG_STRIDE);
        }
        b.dirty = false;
      }
      const st = b.style;
      if (st.depthTest) gl.enable(gl.DEPTH_TEST);
      else gl.disable(gl.DEPTH_TEST);
      affine(p.seg, b.space);
      gl.uniform4f(this.loc(p, p.seg, 'u_size'), st.widthScale * (st.physical ? 1 : dpr), st.minLenPx * dpr, st.minPx * dpr, st.maxPx * dpr);
      gl.uniform2f(this.loc(p, p.seg, 'u_phys'), st.physical ? 1 : 0, st.elevScale);
      gl.uniform4f(this.loc(p, p.seg, 'u_look'), st.alpha, st.round ? -1 : st.tail, st.dashLen, st.dashOffset);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, b.count);
    }

    // ---- pod bodies
    gl.useProgram(p.mesh);
    this.setProjection(p, p.mesh, pd);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    for (const b of this.meshBatches) {
      if (b.count === 0 || b.alpha <= 0.003) continue;
      if (!b.vao) {
        b.vao = gl.createVertexArray();
        b.buffer = gl.createBuffer();
        gl.bindVertexArray(b.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.meshVbo);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.meshIbo);
        gl.bindBuffer(gl.ARRAY_BUFFER, b.buffer);
        gl.enableVertexAttribArray(2);
        gl.vertexAttribPointer(2, 4, gl.FLOAT, false, MESH_STRIDE * 4, 0);
        gl.vertexAttribDivisor(2, 1);
        gl.enableVertexAttribArray(3);
        gl.vertexAttribPointer(3, 4, gl.FLOAT, false, MESH_STRIDE * 4, 16);
        gl.vertexAttribDivisor(3, 1);
        b.capacity = 0;
      }
      gl.bindVertexArray(b.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, b.buffer);
      if (b.capacity < b.data.length) {
        gl.bufferData(gl.ARRAY_BUFFER, b.data, gl.DYNAMIC_DRAW);
        b.capacity = b.data.length;
      } else {
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, b.data, 0, b.count * MESH_STRIDE);
      }
      affine(p.mesh, b.space);
      // Tile units per metre, from the batch's own scale if it is in metres, else from latitude.
      const upm = S / (40075016.686 * Math.cos((c.lat * Math.PI) / 180));
      gl.uniform2f(this.loc(p, p.mesh, 'u_upm'), upm, -upm);
      gl.uniform1f(this.loc(p, p.mesh, 'u_alpha'), b.alpha);
      gl.drawElementsInstanced(gl.TRIANGLES, this.meshIndexCount, gl.UNSIGNED_SHORT, 0, b.count);
    }

    gl.bindVertexArray(null);
    gl.depthMask(true);
    map.triggerRepaint();
  }
}
