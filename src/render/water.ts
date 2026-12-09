import * as THREE from 'three';
import type { GameMap } from '../sim/map';
import { groundHeight, SKIRT } from './ground';

const VERT = /* glsl */ `
varying vec3 vW;
#include <fog_pars_vertex>
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vW = wp.xyz;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform sampler2D uDepth;
uniform vec2 uOrigin;
uniform vec2 uSize;
uniform vec3 uSun;
uniform vec3 uShallow;
uniform vec3 uDeep;
uniform vec3 uSky;
uniform vec3 uFoam;
varying vec3 vW;
#include <fog_pars_fragment>
float wh21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wvn(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(wh21(i), wh21(i + vec2(1.0, 0.0)), u.x), mix(wh21(i + vec2(0.0, 1.0)), wh21(i + vec2(1.0, 1.0)), u.x), u.y);
}
float waves(vec2 q) {
  float t = uTime;
  return wvn(q * 0.6 - vec2(t * 0.45, 0.0)) * 0.5
       + wvn(q * 1.7 + vec2(-t * 0.8, t * 0.22)) * 0.3
       + wvn(q * 4.1 - vec2(t * 1.6, -t * 0.3)) * 0.2;
}
void main() {
  float depth = texture2D(uDepth, (vW.xz - uOrigin) / uSize).r;
  if (depth <= 0.0) discard;
  vec2 p = vW.xz;
  float e = 0.12;
  float dx = (waves(p + vec2(e, 0.0)) - waves(p - vec2(e, 0.0))) / (2.0 * e);
  float dz = (waves(p + vec2(0.0, e)) - waves(p - vec2(0.0, e))) / (2.0 * e);
  vec3 N = normalize(vec3(-dx * 0.14, 1.0, -dz * 0.14));
  vec3 V = normalize(cameraPosition - vW);
  float fres = 0.04 + 0.7 * pow(1.0 - max(dot(N, V), 0.0), 4.0);
  vec3 col = mix(uShallow, uDeep, smoothstep(0.0, 0.9, depth));
  col = mix(col, uSky, fres);
  float spec = pow(max(dot(reflect(-uSun, N), V), 0.0), 140.0);
  col += spec * vec3(1.0, 0.94, 0.82) * 0.45;
  // Kıyı köpüğü ve akıntı çizgileri
  float edge = 1.0 - smoothstep(0.02, 0.28, depth);
  float fn = wvn(p * 2.6 - vec2(uTime * 1.2, 0.0));
  float streak = smoothstep(0.78, 0.92, wvn(vec2(p.x * 0.35 - uTime * 0.9, p.y * 2.2)));
  col = mix(col, uFoam, clamp(edge * smoothstep(0.45, 0.8, fn + edge * 0.25) * 0.6 + streak * 0.08, 0.0, 1.0));
  float alpha = mix(0.35, 0.92, smoothstep(0.0, 0.5, depth));
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

/** Akan dere: derinlik dokusundan renk, kıyı köpüğü, dalga normali, güneş parıltısı. */
export class Water {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;

  constructor(map: GameMap, sunDir: THREE.Vector3) {
    const size = map.width + SKIRT * 2;
    const res = size; // 1 m
    const data = new Float32Array(res * res);
    for (let j = 0; j < res; j++) {
      for (let i = 0; i < res; i++) {
        const x = -SKIRT + i + 0.5;
        const z = -SKIRT + j + 0.5;
        data[j * res + i] = map.waterLevel - groundHeight(map, x, z);
      }
    }
    const tex = new THREE.DataTexture(data, res, res, THREE.RedFormat, THREE.FloatType);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      fog: true,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          uTime: { value: 0 },
          uDepth: { value: null },
          uOrigin: { value: new THREE.Vector2(-SKIRT, -SKIRT) },
          uSize: { value: new THREE.Vector2(size, size) },
          uSun: { value: sunDir.clone().normalize() },
          uShallow: { value: new THREE.Color('#6b7f62') },
          uDeep: { value: new THREE.Color('#2c5868') },
          uSky: { value: new THREE.Color('#c4d3d8') },
          uFoam: { value: new THREE.Color('#eef0ea') },
        },
      ]),
    });
    this.mat.uniforms.uDepth.value = tex;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), this.mat);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.set(map.width / 2, map.waterLevel, map.depth / 2);
    this.mesh.renderOrder = 0;
    this.mesh.name = 'water';
  }

  update(time: number) {
    this.mat.uniforms.uTime.value = time;
  }
}
