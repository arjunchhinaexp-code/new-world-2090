import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { Color, DoubleSide, NormalBlending, ShaderMaterial } from 'three';
import { NOISE, PALETTE } from '../../shaders/common';

const vertex = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const fragment = /* glsl */ `
${NOISE}
uniform float uTime;
uniform float uSeed;
uniform vec3 uTitanium;
uniform vec3 uAmber;
varying vec3 vWorld;
void main() {
  float r = length(vWorld.xz);
  vec2 p = vWorld.xz * 0.011 + vec2(uTime * 0.012, -uTime * 0.008) + uSeed;
  float n = fbm(p) * fbm(p * 2.3 + 4.0);
  float body = smoothstep(0.1, 0.42, n);
  // Thickest in a band round the structure, gone at the far rim and right under the spire.
  float band = smoothstep(18.0, 70.0, r) * smoothstep(330.0, 140.0, r);
  // Sheets seen edge-on would show as lines, so they thin out at grazing angles.
  float facing = abs(normalize(cameraPosition - vWorld).y);
  float a = body * band * smoothstep(0.02, 0.22, facing) * 0.11;
  vec3 col = mix(uTitanium * 0.55, uAmber, exp(-r * r / 9000.0) * 0.7);
  gl_FragColor = vec4(col, a);
}
`;

/** Low mist lying in sheets over the basin: a cheap stand-in for volumetric fog. */
export function Mist() {
  const sheets = useMemo(
    () =>
      [2.2, 5.5, 9.5].map(
        (y, i) =>
          [
            y,
            new ShaderMaterial({
              vertexShader: vertex,
              fragmentShader: fragment,
              transparent: true,
              depthWrite: false,
              side: DoubleSide,
              blending: NormalBlending,
              uniforms: {
                uTime: { value: 0 },
                uSeed: { value: i * 7.3 },
                uTitanium: { value: new Color(PALETTE.titanium) },
                uAmber: { value: new Color(PALETTE.amber) },
              },
            }),
          ] as const,
      ),
    [],
  );
  useFrame((_, dt) => {
    for (const [, m] of sheets) m.uniforms.uTime.value += dt;
  });
  return (
    <>
      {sheets.map(([y, m]) => (
        <mesh key={y} position-y={y} rotation-x={-Math.PI / 2} material={m} renderOrder={2}>
          <circleGeometry args={[340, 48]} />
        </mesh>
      ))}
    </>
  );
}
