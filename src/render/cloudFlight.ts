import * as THREE from 'three';
import type { RtsCamera } from './camera';

// Dikişsiz yoğunluk alanı. Aynı doku farklı ölçeklerde örneklenir.
function cloudNoise() {
  const size = 64;
  let seed = 1453;
  const data = new Uint8Array(size ** 3);
  for (const cells of [4, 8, 16, 32, 64]) {
    const grid = new Float32Array(cells ** 3);
    for (let i = 0; i < grid.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      grid[i] = seed / 4294967296;
    }
    const step = size / cells;
    const axis = Array.from({ length: size }, (_, i) => {
      const t = (i % step) / step;
      return [Math.floor(i / step), (Math.floor(i / step) + 1) % cells, t * t * (3 - 2 * t)];
    });
    for (let z = 0; z < size; z++)
      for (let y = 0; y < size; y++) {
        const [a, b, v] = axis[y],
          [c, d, w] = axis[z];
        const ac = (c * cells + a) * cells,
          bc = (c * cells + b) * cells;
        const ad = (d * cells + a) * cells,
          bd = (d * cells + b) * cells;
        for (let x = 0; x < size; x++) {
          const [i, j, u] = axis[x];
          const lo = ((1 - u) * grid[ac + i] + u * grid[ac + j]) * (1 - v) + ((1 - u) * grid[bc + i] + u * grid[bc + j]) * v;
          const hi = ((1 - u) * grid[ad + i] + u * grid[ad + j]) * (1 - v) + ((1 - u) * grid[bd + i] + u * grid[bd + j]) * v;
          data[(z * size + y) * size + x] += Math.round((lo * (1 - w) + hi * w) * step * 8);
        }
      }
  }
  const tex = new THREE.Data3DTexture(data, size, size, size);
  tex.format = THREE.RedFormat;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

// Düşük çözünürlükte gerçek kamera ışınlarını bulut katmanı boyunca yürüt.
// Dünya uzayındaki yoğunluk sabit kaldığı için yakın ve uzak bulutlar farklı hızlarda geçer.
const fragmentShader = /* glsl */ `
  varying vec2 coord;
  uniform highp sampler3D field;
  uniform mat4 pose;
  uniform vec2 lens;
  uniform float progress;
  float density(vec3 p) {
    vec3 q = p * vec3(.005, .006, .005);
    float n = texture(field,q).r * .70 + texture(field,q*3.23).r * .23 + texture(field,q*9.15).r * .07;
    float h = (p.y-136.)/36.;
    return smoothstep(.374,.60,n-.27*h*h);
  }
  void main() {
    vec3 eye = pose[3].xyz;
    vec3 ray = normalize(mat3(pose) * vec3(coord*lens,-1.));
    vec3 sun = normalize(mat3(pose) * vec3(-.61,.39,-1.));
    float glow = pow(max(0.,dot(ray,sun)),6.);
    float down = max(.001,-ray.y);
    float entry = max(0.,(eye.y-172.)/down);
    float exitAt = min(520.,(eye.y-100.)/down);
    float stride = max(0.,exitAt-entry)/float(SAMPLES);
    float jitter = fract(52.982 * fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    vec3 sum = vec3(0.);
    float trans = 1.;
    if (stride > 0.) for (int i=0; i<SAMPLES; ++i) {
      vec3 p = eye + ray*(entry+(float(i)+.25+.5*jitter)*stride);
      float rho = density(p);
      if (rho > .008) {
        float light = clamp(.40+1.75*(rho-density(p+sun*9.)) + (p.y-140.)*.014,0.,1.);
        vec3 c = mix(vec3(.09,.17,.32),vec3(1.,.88,.72),light);
        c += vec3(1.,.67,.32)*glow*(.21+light*.64);
        float a = 1.-exp(-rho*stride*.147);
        sum += trans*a*c;
        trans *= 1.-a;
        if (trans < .015) break;
      }
    }
    float high = smoothstep(128.,193.,eye.y);
    vec3 horizon = mix(vec3(.055,.20,.43),vec3(1.,.65,.37),1.-smoothstep(-.18,.24,ray.y));
    horizon += vec3(1.,.77,.45)*pow(glow,5.)*1.6;
    sum += trans*high*horizon;
    float alpha = 1.-trans*(1.-high);
    gl_FragColor = vec4(sum/max(alpha,.001),alpha*(1.-smoothstep(.48,.62,progress)));
  }`;

export class CloudFlight {
  private readonly field = cloudNoise();
  private readonly buffer = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  private readonly quad = new THREE.PlaneGeometry(2, 2);
  private readonly lens = new THREE.Vector2();
  private readonly pose = new THREE.Matrix4();
  private readonly layer = new THREE.Scene();
  private readonly screen = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2);
  private readonly volume: THREE.ShaderMaterial;
  private readonly composite = new THREE.MeshBasicMaterial({
    map: this.buffer.texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  private readonly plane: THREE.Mesh;
  private readonly width: number;
  private readonly yaw: number;
  private readonly end: THREE.Vector3;
  private readonly height: number;
  private readonly fov: number;

  constructor(
    private rts: RtsCamera,
    compact: boolean,
  ) {
    this.yaw = rts.yaw;
    this.height = rts.height;
    this.fov = rts.camera.fov;
    this.end = rts.target.clone();
    this.width = compact ? 420 : 720;
    this.volume = new THREE.ShaderMaterial({
      defines: { SAMPLES: compact ? 20 : 30 },
      uniforms: { field: { value: this.field }, pose: { value: this.pose }, lens: { value: this.lens }, progress: { value: 0 } },
      depthWrite: false,
      depthTest: false,
      vertexShader: 'varying vec2 coord; void main(){coord=position.xy;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader,
    });
    this.plane = new THREE.Mesh(this.quad, this.volume);
    this.plane.frustumCulled = false;
    this.layer.add(this.plane);
  }

  move(t: number) {
    const { camera, pitch } = this.rts;
    const { smoothstep, lerp, degToRad } = THREE.MathUtils;
    const dive = smoothstep(t, 0, 0.72),
      settle = smoothstep(t, 0.52, 1);
    const yaw = this.yaw + 0.48 * (1 - smoothstep(t, 0.04, 0.94));
    const angle = lerp(degToRad(14), pitch, smoothstep(t, 0.09, 0.96));
    const y = lerp(208, 90, dive) + (this.height - 90) * settle;
    const back = lerp(204, 73, dive) + (this.height / Math.tan(pitch) - 73) * settle;
    const x = lerp(64, this.end.x, settle),
      z = lerp(64, this.end.z, settle);
    camera.position.set(x + Math.sin(yaw) * back, y, z + Math.cos(yaw) * back);
    camera.lookAt(x, y - back * Math.tan(angle), z);
    camera.rotateZ(-0.038 * Math.sin(t * Math.PI * 2) * (1 - t));
    camera.fov = lerp(54, this.fov, smoothstep(t, 0.25, 1));
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    this.rts.height = y;
    this.pose.copy(camera.matrixWorld);
    const f = Math.tan(degToRad(camera.fov) * 0.5);
    this.lens.set(camera.aspect * f, f);
    this.volume.uniforms.progress.value = t;
  }

  draw(renderer: THREE.WebGLRenderer, t: number) {
    if (t >= 0.62) return;
    const aspect = this.rts.camera.aspect;
    const scale = Math.min(this.width / Math.max(1, aspect), window.innerHeight);
    this.buffer.setSize(Math.max(1, Math.round(scale * aspect)), Math.max(1, Math.round(scale)));
    this.plane.material = this.volume;
    renderer.setRenderTarget(this.buffer);
    renderer.render(this.layer, this.screen);
    renderer.setRenderTarget(null);
    this.plane.material = this.composite;
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.render(this.layer, this.screen);
    renderer.autoClear = auto;
  }

  dispose() {
    this.field.dispose();
    this.buffer.dispose();
    this.volume.dispose();
    this.composite.dispose();
    this.quad.dispose();
    this.rts.height = this.height;
    this.rts.camera.fov = this.fov;
    this.rts.camera.updateProjectionMatrix();
    this.rts.update(0);
    this.rts.camera.updateMatrixWorld();
  }
}
