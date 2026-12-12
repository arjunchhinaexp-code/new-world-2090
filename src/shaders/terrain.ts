import { NOISE } from './common';

// Procedural ground: a flat survey basin under the megastructure rising to worn ridges at the
// edge, drawn as an instrument would draw it: survey grid, contour lines, and a slow sweep.

export const terrainVertex = /* glsl */ `
${NOISE}
uniform float uTime;
varying vec3 vWorld;
varying float vHeight;
float terrainHeight(vec2 p) {
  float r = length(p);
  float rise = smoothstep(95.0, 300.0, r);
  float ridges = fbm(p * 0.012) * 46.0 + fbm(p * 0.05) * 7.0;
  return rise * ridges - (1.0 - smoothstep(0.0, 70.0, r)) * 0.6;
}
void main() {
  vec3 p = position;
  float h = terrainHeight(p.xy);
  p.z += h;
  vHeight = h;
  vec4 w = modelMatrix * vec4(p, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

export const terrainFragment = /* glsl */ `
uniform float uTime;
uniform vec3 uObsidian;
uniform vec3 uTitanium;
uniform vec3 uAmber;
uniform vec3 uEmerald;
varying vec3 vWorld;
varying float vHeight;
float gridLine(vec2 p, float cell, float width) {
  vec2 g = abs(fract(p / cell - 0.5) - 0.5) / fwidth(p / cell);
  return 1.0 - min(min(g.x, g.y) / width, 1.0);
}
void main() {
  float r = length(vWorld.xz);
  float dist = length(cameraPosition - vWorld);
  vec3 col = uObsidian * 1.25 + vec3(0.012, 0.014, 0.018) * vHeight * 0.12;

  // Survey grid: a fine one that fades out early, and a coarse one that carries further.
  float fine = gridLine(vWorld.xz, 5.0, 1.0) * smoothstep(170.0, 40.0, dist);
  float coarse = gridLine(vWorld.xz, 25.0, 1.2) * smoothstep(520.0, 120.0, dist);
  col += uTitanium * (fine * 0.055 + coarse * 0.11);

  // Contours on the ridges.
  float c = abs(fract(vHeight / 3.5 - 0.5) - 0.5) / fwidth(vHeight / 3.5);
  float contour = (1.0 - min(c, 1.0)) * smoothstep(1.0, 4.0, vHeight);
  col += uAmber * contour * 0.11 * smoothstep(600.0, 150.0, dist);

  // A slow survey sweep spreading from the spire.
  float sweep = fract(uTime * 0.035);
  float ring = smoothstep(4.0, 0.0, abs(r - sweep * 330.0)) * (1.0 - sweep);
  col += uEmerald * ring * 0.22;

  // Warm light pooled under the structure.
  col += uAmber * 0.11 * exp(-r * r / 520.0);

  // Haze: everything sinks into the background far away.
  float haze = 1.0 - exp(-dist * dist * 0.0000085);
  col = mix(col, uObsidian * 1.35 + uAmber * 0.035, clamp(haze, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
}
`;
