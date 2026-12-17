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
void main() {
  vec2 bed = texture2D(uDepth, (vW.xz - uOrigin) / uSize).rg;
  float depth = (bed.r * 255.0 - 128.0) / 63.0;
  if (depth <= 0.0) discard;

  // Akıntı yönünde uzun dalgalar ve çapraz ince kırışıklıklar.
  vec2 p = vW.xz;
  float t = uTime;
  float swell = wvn(p * vec2(0.58, 1.34) - vec2(t * 0.65, 0.0));
  float riffle = wvn(p * vec2(1.7, 4.2) + vec2(-t * 1.52, swell * 1.6));
  vec3 phase = vec3(dot(p, vec2(2.4, 5.2)), dot(p, vec2(4.3, -8.7)),
                    dot(p, vec2(8.9, 15.4))) - t * vec3(2.1, 3.7, 7.3);
  // Uzakta ince dalgaları sönümle, pırıltıların titreşmesini önle.
  float footprint = max(fwidth(p.x), fwidth(p.y));
  vec3 slope = cos(phase + 4.0 * swell + 1.7 * riffle)
             * (1.0 - smoothstep(vec3(.6), vec3(2.8), footprint * vec3(6., 10., 18.)));
  vec3 N = normalize(vec3(dot(slope, vec3(.047, .073, .058)), 1.0,
                          dot(slope, vec3(.094, -.113, .089))));
  vec3 V = normalize(cameraPosition - vW);
  float grazing = 1.0 - clamp(dot(N, V), 0.0, 1.0);
  float fres = .055 + .82 * grazing * grazing * grazing;
  float channel = smoothstep(0.02, .86, depth) * (.36 + .64 * bed.g);
  vec3 col = mix(uShallow, uDeep, channel);
  col *= .79 + .38 * swell + .22 * riffle;
  col = mix(col, uSky, fres);
  float alignment = max(dot(reflect(-uSun, N), V), 0.0);
  float flash = pow(alignment, 96.0) + .13 * pow(alignment, 12.0);
  col += vec3(1., .81, .49) * flash;

  float breaker = smoothstep(.72, .99, sin(depth * 10.0 + t * 2.5 + swell * 2.5))
    * (1.0 - smoothstep(.12, .78, depth)) * (1.0 - bed.g);
  col = mix(col, uFoam, breaker * (.32 + .46 * riffle));
  float edge = 1.0 - smoothstep(.015, .38, depth);
  // Suyun altındaki kıyı ve köprü ayaklarında ortam ışığı azalır.
  col *= 1.0 - (1.0 - smoothstep(.0, .66, depth)) * (.24 + .32 * bed.g);
  float lace = smoothstep(.49, .85, riffle + edge * .26);
  float current = smoothstep(.72, .92, riffle) * smoothstep(.38, .77, swell);
  col = mix(col, uFoam, .28 * edge * lace + .12 * current);
  float alpha = mix(.13, .94, smoothstep(0., .46, depth));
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
    // RG8: işaretli derinlik ve nehir merkezine yakınlık. Float filtreleme gerektirmez.
    const data = new Uint8Array(res * res * 2);
    for (let j = 0; j < res; j++) {
      for (let i = 0; i < res; i++) {
        const x = -SKIRT + i + 0.5;
        const z = -SKIRT + j + 0.5;
        const offset = (j * res + i) * 2;
        const depth = map.waterLevel - groundHeight(map, x, z);
        data[offset] = Math.round(128 + 63 * THREE.MathUtils.clamp(depth, -2, 2));
        data[offset + 1] = Math.round(255 * (1 - THREE.MathUtils.smoothstep(
          Math.abs(z - map.riverZ(x)), .1, map.riverHalfWidth + .45)));
      }
    }
    const tex = new THREE.DataTexture(data, res, res, THREE.RGFormat, THREE.UnsignedByteType);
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
          uShallow: { value: new THREE.Color('#648a73') },
          uDeep: { value: new THREE.Color('#1f5964') },
          uSky: { value: new THREE.Color('#b9d6e5') },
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
