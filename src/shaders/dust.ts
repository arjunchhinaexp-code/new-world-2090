// Drifting motes that carry the light. They part around the pointer.

export const dustVertex = /* glsl */ `
uniform float uTime;
uniform vec2 uPointer;
uniform float uPointerOn;
uniform float uPixelRatio;
attribute vec4 aSeed;
varying float vAlpha;
varying float vWarm;
void main() {
  vec3 p = position;
  float t = uTime * (0.25 + aSeed.x * 0.5);
  p.x += sin(t * 0.7 + aSeed.y * 30.0) * 2.2;
  p.z += cos(t * 0.6 + aSeed.z * 30.0) * 2.2;
  p.y += mod(t * 0.9 + aSeed.w * 60.0, 60.0) - 6.0;
  vec4 view = viewMatrix * vec4(p, 1.0);
  vec4 clip = projectionMatrix * view;
  // Push motes away from the pointer, in screen space.
  vec2 ndc = clip.xy / clip.w;
  vec2 away = ndc - uPointer;
  float d = length(away);
  float push = uPointerOn * smoothstep(0.32, 0.0, d);
  clip.xy += normalize(away + 1e-5) * push * 0.16 * clip.w;
  gl_Position = clip;
  float size = (1.2 + aSeed.x * 2.6) * (1.0 + push * 2.0);
  gl_PointSize = size * uPixelRatio * clamp(90.0 / -view.z, 0.25, 3.0);
  vAlpha = (0.2 + 0.5 * aSeed.z) * smoothstep(420.0, 60.0, -view.z) * (0.55 + 0.45 * sin(t * 2.0 + aSeed.w * 12.0)) + push * 0.5;
  vWarm = step(0.72, aSeed.y);
}
`;

export const dustFragment = /* glsl */ `
uniform vec3 uTitanium;
uniform vec3 uAmber;
varying float vAlpha;
varying float vWarm;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d);
  gl_FragColor = vec4(mix(uTitanium, uAmber, vWarm) * a * vAlpha, a * vAlpha);
}
`;

// A soft additive point used for every car's running light.
export const lightVertex = /* glsl */ `
uniform float uPixelRatio;
uniform float uScale;
attribute vec3 color;
attribute float size;
varying vec3 vColor;
void main() {
  vColor = color;
  vec4 view = viewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * view;
  gl_PointSize = clamp(size * uScale * uPixelRatio / -view.z, 1.5 * uPixelRatio, 28.0 * uPixelRatio);
}
`;

export const lightFragment = /* glsl */ `
varying vec3 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = pow(max(0.0, 1.0 - d), 2.2);
  gl_FragColor = vec4(vColor * a, a);
}
`;
