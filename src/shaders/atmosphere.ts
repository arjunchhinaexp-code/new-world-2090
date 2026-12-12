// Atmospheric glow: a rim-lit shell that brightens where the surface turns away from the eye.
// Used for the terrace dome, the halo round the crown, and the far sky.

export const glowVertex = /* glsl */ `
varying vec3 vNormal;
varying vec3 vView;
varying vec3 vLocal;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vNormal = normalize(mat3(modelMatrix) * normal);
  vView = normalize(cameraPosition - w.xyz);
  vLocal = position;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

export const glowFragment = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uCore;
uniform float uPower;
uniform float uStrength;
uniform float uTime;
varying vec3 vNormal;
varying vec3 vView;
varying vec3 vLocal;
void main() {
  float facing = abs(dot(normalize(vNormal), normalize(vView)));
  float rim = pow(1.0 - facing, uPower);
  // Faint latitude bands drifting upward, like panes catching light.
  float bands = 0.75 + 0.25 * sin(vLocal.y * 5.0 - uTime * 0.6);
  vec3 col = mix(uCore, uColor, rim) * rim * uStrength * bands;
  gl_FragColor = vec4(col, rim * uStrength);
}
`;

export const skyVertex = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0);
  gl_Position = p.xyww;
}
`;

export const skyFragment = /* glsl */ `
uniform vec3 uObsidian;
uniform vec3 uAmber;
uniform vec3 uEmerald;
uniform float uTime;
varying vec3 vDir;
float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  // A thin band of afterglow on the horizon, warmest toward one side.
  float band = exp(-pow(max(h, 0.0) * 9.0, 1.35));
  float side = 0.5 + 0.5 * dot(normalize(d.xz + 1e-4), normalize(vec2(-0.75, -0.66)));
  vec3 col = uObsidian;
  col += uAmber * band * (0.03 + 0.17 * pow(side, 3.0));
  col += uEmerald * band * 0.035 * (1.0 - side);
  // Sparse stars above the haze.
  vec3 cell = floor(d * 190.0);
  float star = step(0.9965, hash(cell)) * smoothstep(0.08, 0.4, h);
  col += vec3(0.83, 0.84, 0.87) * star * (0.35 + 0.3 * sin(uTime * 1.3 + hash(cell + 3.0) * 40.0));
  // Below the horizon, fall to the ground colour.
  col = mix(col, uObsidian * 1.35 + uAmber * 0.035, smoothstep(0.0, -0.06, h));
  gl_FragColor = vec4(col, 1.0);
}
`;
