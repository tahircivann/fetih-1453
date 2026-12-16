import type * as THREE from 'three';

/**
 * Sur örgüsü: dünya koordinatında yontma kireçtaşı bloklar ve aralarda kırmızı tuğla hatıllar
 * (Theodosius surlarının tipik örgüsü). Doku dosyası yok; malzemenin rengiyle çarpılır,
 * böylece hasar kararması (renk lerp) aynen çalışır.
 */
export function applyMasonry<T extends THREE.MeshStandardMaterial>(mat: T, masked = false): T {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMPos;\nvarying vec3 vMNormal;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvMPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvMNormal = normalize(mat3(modelMatrix) * objectNormal);',
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
varying vec3 vMPos;
varying vec3 vMNormal;
float mh21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float mvn(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mh21(i), mh21(i + vec2(1.0, 0.0)), u.x), mix(mh21(i + vec2(0.0, 1.0)), mh21(i + vec2(1.0, 1.0)), u.x), u.y);
}
/** Dikdörtgen örgü: (renk çarpanı, derz maskesi) */
vec2 courses(vec2 uv, vec2 size, float joint) {
  vec2 g = uv / size;
  g.x += step(1.0, mod(floor(g.y), 2.0)) * 0.5;
  vec2 cell = floor(g);
  vec2 f = fract(g);
  float m = min(min(f.x, 1.0 - f.x) * size.x, min(f.y, 1.0 - f.y) * size.y);
  return vec2(mh21(cell), smoothstep(joint * 0.5, joint, m));
}`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        {
          vec3 n = normalize(vMNormal);
          vec2 uv;
          if (abs(n.y) > 0.6) uv = vMPos.xz;
          else uv = vec2(abs(n.x) > abs(n.z) ? vMPos.z : vMPos.x, vMPos.y);
          vec3 col = diffuseColor.rgb;
          float band = fract(uv.y / 2.3);
          bool brick = abs(n.y) < 0.6 && band < 0.24;
          vec2 c;
          if (brick) {
            c = courses(uv, vec2(0.42, 0.11), 0.03);
            vec3 br = vec3(0.62, 0.33, 0.22) * (0.85 + 0.3 * c.x);
            col = mix(col * vec3(0.9, 0.87, 0.82), br * (col.r / 0.8), c.y);
          } else {
            c = courses(uv, vec2(0.95, 0.5), 0.06);
            col *= (0.84 + 0.26 * c.x) * mix(0.68, 1.0, c.y);
          }
          // Yıpranma: lekeler ve dipte koyulaşma
          float w = mvn(uv * 1.7) * 0.6 + mvn(uv * 6.0) * 0.4;
          col *= 0.82 + 0.28 * w;
          float damp = (1.0 - smoothstep(0.1, 2.8, vMPos.y)) * (1.0 - w);
          col *= mix(vec3(1.0), vec3(0.54, 0.68, 0.39), damp);
          col *= mix(0.78, 1.0, smoothstep(-0.5, 2.0, vMPos.y));
          diffuseColor.rgb = col;
        }`,
      );
    if (masked) {
      sh.vertexShader = 'attribute float masonry; varying float vStone;\n' +
        sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvStone = masonry;');
      sh.fragmentShader = 'varying float vStone;\n' +
        sh.fragmentShader.replace('diffuseColor.rgb = col;', 'diffuseColor.rgb = mix(diffuseColor.rgb, col, vStone);');
    }
  };
  mat.customProgramCacheKey = () => masked ? 'masonry-masked' : 'masonry';
  return mat;
}
