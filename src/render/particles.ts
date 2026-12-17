import * as THREE from 'three';
import { vnoise } from './ground';

// Dumanın kırık kenarlarını bir kez üret. Uzakta mip seviyeleri titreşimi azaltır.
function cloudMask() {
  const size = 64;
  const data = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + .5) / size, v = (y + .5) / size;
      const r = Math.hypot(u - .5, v - .5) * 2;
      const noise = .65 * vnoise(u * 6, v * 6) + .35 * vnoise(u * 16, v * 16);
      const envelope = 1 - THREE.MathUtils.smoothstep(r, .04, .94 + .24 * (noise - .75));
      data[y * size + x] = Math.round(255 * envelope * (.32 + .68 * noise));
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RedFormat);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
const cloud = cloudMask();

/** Tek parçacığın doğuş parametreleri. */
export interface ParticleSpec {
  x: number;
  y: number;
  z: number;
  vx?: number;
  vy?: number;
  vz?: number;
  /** Ömür (sn). */
  life: number;
  /** Başlangıç ve bitiş çapı (m). */
  size: number;
  endSize?: number;
  color: THREE.ColorRepresentation;
  /** Başlangıç saydamlığı (0–1); ömür boyunca söner. */
  alpha?: number;
  /** Hız sönümü (1/sn). */
  drag?: number;
  /** Yerçekimi (m/sn², aşağı pozitif). Duman için negatif = yükselir. */
  gravity?: number;
  /** Doğuştan önce bekleme (sn): bir patlamanın parçaları sırayla belirsin. */
  delay?: number;
}

const VERT = /* glsl */ `
attribute vec3 iPos;
attribute float iSize;
attribute vec4 iColor;
varying vec2 vUv;
varying vec4 vColor;
#include <fog_pars_vertex>
void main() {
  vUv = uv;
  vColor = iColor;
  // Kameraya dönük kare: merkez görüş uzayına taşınır, köşeler ekran düzleminde açılır
  vec4 mvPosition = modelViewMatrix * vec4(iPos, 1.0);
  mvPosition.xy += position.xy * iSize;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const FRAG = /* glsl */ `
uniform float uSoft;
uniform sampler2D uCloud;
varying vec2 vUv;
varying vec4 vColor;
#include <fog_pars_fragment>
void main() {
  #ifdef CLOUD
  float a = texture2D(uCloud, vUv).r * vColor.a;
  vec3 col = vColor.rgb * (.62 + .64 * vUv.y);
  #else
  vec2 c = vUv * 2.0 - 1.0;
  float r = length(c);
  if (r > 1.0) discard;
  // Yumuşak kenar + üstten ışık: pamuk gibi bulut, alt tarafı biraz koyu
  float a = pow(1.0 - r, uSoft) * vColor.a;
  vec3 col = vColor.rgb * (0.82 + 0.3 * vUv.y);
  #endif
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

/**
 * Kameraya dönük, yumuşak kenarlı parçacıklar (duman, toz, alev, kıvılcım). Tek çizim çağrısı;
 * CPU'da yapı-dizileri (SoA) tutulur, her karede yalnızca canlı parçacıklar GPU'ya yazılır.
 * Görsel efekttir: simülasyonu etkilemez, rastgelelik deterministik olmak zorunda değil.
 */
export class ParticleSystem {
  readonly mesh: THREE.Mesh;
  private n = 0;
  private readonly cap: number;
  private x: Float32Array;
  private y: Float32Array;
  private z: Float32Array;
  private vx: Float32Array;
  private vy: Float32Array;
  private vz: Float32Array;
  private age: Float32Array;
  private life: Float32Array;
  private s0: Float32Array;
  private s1: Float32Array;
  private r: Float32Array;
  private g: Float32Array;
  private b: Float32Array;
  private a0: Float32Array;
  private drag: Float32Array;
  private grav: Float32Array;
  private iPos: THREE.InstancedBufferAttribute;
  private iSize: THREE.InstancedBufferAttribute;
  private iColor: THREE.InstancedBufferAttribute;
  private geo: THREE.InstancedBufferGeometry;
  private tmp = new THREE.Color();
  private all: Float32Array[];

  constructor(cap: number, opts: { cloud?: boolean; additive?: boolean; soft?: number } = {}) {
    this.cap = cap;
    const f = () => new Float32Array(cap);
    this.x = f();
    this.y = f();
    this.z = f();
    this.vx = f();
    this.vy = f();
    this.vz = f();
    this.age = f();
    this.life = f();
    this.s0 = f();
    this.s1 = f();
    this.r = f();
    this.g = f();
    this.b = f();
    this.a0 = f();
    this.drag = f();
    this.grav = f();
    this.all = [this.x, this.y, this.z, this.vx, this.vy, this.vz, this.age, this.life, this.s0, this.s1, this.r, this.g, this.b, this.a0, this.drag, this.grav];

    const quad = new THREE.PlaneGeometry(1, 1);
    this.geo = new THREE.InstancedBufferGeometry();
    this.geo.index = quad.index;
    this.geo.setAttribute('position', quad.getAttribute('position'));
    this.geo.setAttribute('uv', quad.getAttribute('uv'));
    this.iPos = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.iSize = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1).setUsage(THREE.DynamicDrawUsage);
    this.iColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('iPos', this.iPos);
    this.geo.setAttribute('iSize', this.iSize);
    this.geo.setAttribute('iColor', this.iColor);
    this.geo.instanceCount = 0;

    const mat = new THREE.ShaderMaterial({
      defines: opts.cloud ? { CLOUD: 1 } : {},
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uSoft: { value: opts.soft ?? 1.4 } }]),
      transparent: true,
      depthWrite: false,
      fog: true,
      blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    if (opts.cloud) mat.uniforms.uCloud = { value: cloud };
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = opts.additive ? 4 : 3;
  }

  get count() {
    return this.n;
  }

  emit(p: ParticleSpec) {
    // Dolunca en eskinin yerine yaz (0. indeks çoğunlukla en yaşlıdır)
    const i = this.n < this.cap ? this.n++ : Math.floor(Math.random() * this.cap);
    this.x[i] = p.x;
    this.y[i] = p.y;
    this.z[i] = p.z;
    this.vx[i] = p.vx ?? 0;
    this.vy[i] = p.vy ?? 0;
    this.vz[i] = p.vz ?? 0;
    this.age[i] = -(p.delay ?? 0);
    this.life[i] = p.life;
    this.s0[i] = p.size;
    this.s1[i] = p.endSize ?? p.size;
    this.tmp.set(p.color);
    this.r[i] = this.tmp.r;
    this.g[i] = this.tmp.g;
    this.b[i] = this.tmp.b;
    this.a0[i] = p.alpha ?? 1;
    this.drag[i] = p.drag ?? 0;
    this.grav[i] = p.gravity ?? 0;
  }

  update(dt: number) {
    let i = 0;
    while (i < this.n) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) {
        this.kill(i);
        continue;
      }
      if (this.age[i] >= 0) {
        const k = Math.exp(-this.drag[i] * dt);
        this.vx[i] *= k;
        this.vz[i] *= k;
        this.vy[i] = this.vy[i] * k - this.grav[i] * dt;
        this.x[i] += this.vx[i] * dt;
        this.y[i] += this.vy[i] * dt;
        this.z[i] += this.vz[i] * dt;
      }
      i++;
    }
    const pos = this.iPos.array as Float32Array;
    const size = this.iSize.array as Float32Array;
    const col = this.iColor.array as Float32Array;
    let out = 0;
    for (let j = 0; j < this.n; j++) {
      if (this.age[j] < 0) continue;
      const t = this.age[j] / this.life[j];
      // Uzun ömürlü bulutlar yükselirken hafifçe sürüklenir.
      const drift = this.grav[j] <= 0 ? this.age[j] * t : 0;
      pos[out * 3] = this.x[j] + drift * .84;
      pos[out * 3 + 1] = this.y[j];
      pos[out * 3 + 2] = this.z[j] + drift * .36;
      // Büyüme hızlı başlar, yavaşlar (duman açılır)
      size[out] = this.s0[j] + (this.s1[j] - this.s0[j]) * Math.sqrt(t);
      col[out * 4] = this.r[j];
      col[out * 4 + 1] = this.g[j];
      col[out * 4 + 2] = this.b[j];
      // İlk %10'da belirir, ömrünün çoğunda yoğun kalır, sonda söner
      col[out * 4 + 3] = this.a0[j] * Math.min(1, t * 10) * (1 - t * t);
      out++;
    }
    this.geo.instanceCount = out;
    this.mesh.visible = out > 0;
    if (!out) return;
    this.iPos.clearUpdateRanges();
    this.iSize.clearUpdateRanges();
    this.iColor.clearUpdateRanges();
    this.iPos.needsUpdate = true;
    this.iSize.needsUpdate = true;
    this.iColor.needsUpdate = true;
    this.iPos.addUpdateRange(0, out * 3);
    this.iSize.addUpdateRange(0, out);
    this.iColor.addUpdateRange(0, out * 4);
  }

  /** Son canlıyı i'nin yerine taşı (sıra önemli değil). */
  private kill(i: number) {
    const last = --this.n;
    if (i === last) return;
    for (const a of this.all) a[i] = a[last];
  }
}

/** Barut dumanı tonları: açık zeminde de seçilsin diye biraz gri. */
const SMOKE = ['#ece8de', '#d8d3c7', '#c4beb1', '#b2ab9e'];

/** Oyunun ortak efektleri: tek yerden doğar, render katmanları paylaşır. */
export class Effects {
  private density = 1;
  private reduced = false;

  // Önce ayak tozunu seyrekleştir. Kare hızı toparlanmadan yoğunluğu artırma.
  setBudget(quality: 'dusuk' | 'orta' | 'yuksek', fps: number) {
    if (fps < 32) this.reduced = true;
    if (fps > 45) this.reduced = false;
    const base = quality === 'dusuk' ? .48 : quality === 'orta' ? .75 : 1;
    this.density = this.reduced ? base * .55 : base;
  }

  private burst(n: number) {
    return Math.max(1, Math.round(n * this.density));
  }

  readonly group = new THREE.Group();
  /** Duman, toz (normal karışım). */
  readonly smoke = new ParticleSystem(4000, { cloud: true });
  /** Namlu alevi, kıvılcım (toplamalı karışım: parlar). */
  readonly glow = new ParticleSystem(600, { additive: true, soft: 2 });

  constructor() {
    this.group.add(this.smoke.mesh, this.glow.mesh);
  }

  update(dt: number) {
    this.smoke.update(dt);
    this.glow.update(dt);
  }

  /** Tüfek atışı: kısa alev + yoğun, yavaş dağılan beyaz duman. */
  musket(x: number, y: number, z: number, dx: number, dz: number) {
    this.glow.emit({ x: x + dx * 0.3, y, z: z + dz * 0.3, life: 0.08, size: 0.9, endSize: 0.5, color: '#ffd27a', alpha: 1 });
    for (let i = 0, count = this.burst(9); i < count; i++) {
      const sp = 1.5 + Math.random() * 4;
      this.smoke.emit({
        x: x + dx * 0.4,
        y: y + (Math.random() - 0.5) * 0.15,
        z: z + dz * 0.4,
        vx: dx * sp + (Math.random() - 0.5) * 1.2,
        vy: 0.15 + Math.random() * 0.35,
        vz: dz * sp + (Math.random() - 0.5) * 1.2,
        drag: 2.2,
        gravity: -0.1,
        life: 6 + Math.random() * 4,
        size: 0.45 + Math.random() * 0.3,
        endSize: 2.4 + Math.random() * 1.6,
        color: SMOKE[Math.floor(Math.random() * SMOKE.length)],
        alpha: 0.6,
        delay: i * 0.012,
      });
    }
  }

  /** Top atışı: büyük alev ve görüşü kapatan duman bulutu. */
  roofFire(x: number, y: number, z: number) {
    if (this.smoke.count > 900 * this.density) return;
    this.glow.emit({x,y,z,vy:2.3,life:.65,size:1.75,endSize:.3,color:'#ff8127',alpha:.95});
    this.smoke.emit({x,y:y+.5,z,vy:1.65,vx:.55,life:5,size:1,endSize:4,color:'#433a32',alpha:.68});
  }

  cannon(x: number, y: number, z: number, dx: number, dz: number) {
    for (let i = 0; i < 3; i++) {
      this.glow.emit({ x: x + dx * (0.5 + i * 0.6), y, z: z + dz * (0.5 + i * 0.6), life: 0.12, size: 2.2 - i * 0.4, endSize: 1, color: '#ffbf5a', alpha: 1 });
    }
    for (let i = 0, count = this.burst(28); i < count; i++) {
      const sp = 3 + Math.random() * 7;
      const side = (Math.random() - 0.5) * 2.5;
      this.smoke.emit({
        x: x + dx * 0.6,
        y: y + Math.random() * 0.3,
        z: z + dz * 0.6,
        vx: dx * sp - dz * side,
        vy: 0.4 + Math.random() * 0.8,
        vz: dz * sp + dx * side,
        drag: 1.4,
        gravity: -0.12,
        life: 9 + Math.random() * 6,
        size: 1.2,
        endSize: 5.5 + Math.random() * 3,
        color: SMOKE[Math.floor(Math.random() * SMOKE.length)],
        alpha: 0.7,
        delay: Math.random() * 0.12,
      });
    }
  }

  /** Gülle / taş düşüşü: toprak sıçraması ve toz. Sura isabet daha büyük ve taş rengi. */
  impact(x: number, y: number, z: number, wall: boolean) {
    const n = this.burst(wall ? 18 : 12);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1.5 + Math.random() * (wall ? 4 : 3);
      this.smoke.emit({
        x,
        y: y + Math.random() * 0.4,
        z,
        vx: Math.cos(a) * sp,
        vy: 1 + Math.random() * (wall ? 4 : 3),
        vz: Math.sin(a) * sp,
        drag: 1.8,
        gravity: 1.2,
        life: 2 + Math.random() * 2,
        size: wall ? 1.4 : 1,
        endSize: wall ? 4.5 : 3.2,
        color: wall ? (Math.random() < 0.5 ? '#c9bfae' : '#a99f8f') : Math.random() < 0.5 ? '#b9a27c' : '#9c8662',
        alpha: 0.75,
      });
    }
    // Havaya fırlayan toprak / taş parçaları
    for (let i = 0, count = this.burst(10); i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 3 + Math.random() * 4;
      this.smoke.emit({
        x,
        y: y + 0.2,
        z,
        vx: Math.cos(a) * sp,
        vy: 4 + Math.random() * 5,
        vz: Math.sin(a) * sp,
        gravity: 14,
        life: 0.9,
        size: 0.22,
        color: wall ? '#8a8172' : '#6e5b40',
        alpha: 1,
      });
    }
  }

  /** Koşan askerin ayağından kalkan toz. */
  footDust(x: number, y: number, z: number, vx: number, vz: number) {
    if (this.smoke.count >= 420 * this.density) return;
    this.smoke.emit({
      x: x + (Math.random() - 0.5) * 0.3,
      y: y + 0.1,
      z: z + (Math.random() - 0.5) * 0.3,
      vx: -vx * 0.15,
      vy: 0.3,
      vz: -vz * 0.15,
      drag: 2,
      life: .68 + Math.random() * .42,
      size: 0.35,
      endSize: .87 + Math.random() * .22,
      color: '#c4aa7f',
      alpha: .39,
    });
  }

  /** Yakın dövüş darbesi: kılıç / kalkan çarpışmasının kıvılcımları. */
  clash(x: number, y: number, z: number) {
    for (let i = 0, count = this.burst(5); i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 2 + Math.random() * 3;
      this.glow.emit({ x, y, z, vx: Math.cos(a) * sp, vy: 1 + Math.random() * 2.5, vz: Math.sin(a) * sp, gravity: 9, life: 0.25 + Math.random() * 0.15, size: 0.12, color: '#ffe2a0' });
    }
  }

  /** Alevli ok izi: küçük, hızla sönen kor. */
  ember(x: number, y: number, z: number) {
    this.glow.emit({ x, y, z, vy: 0.3, life: 0.22 + Math.random() * 0.15, size: 0.32, endSize: 0.08, color: Math.random() < 0.5 ? '#ffb347' : '#ff6a1f', alpha: 0.9 });
  }

  /** Kuşatma Ustası güllesi: isabette kısa ateş topu ve kıvılcım. */
  fireball(x: number, y: number, z: number) {
    this.glow.emit({ x, y: y + 0.6, z, life: 0.28, size: 3.2, endSize: 1.4, color: '#ffb54a', alpha: 1 });
    this.glow.emit({ x, y: y + 0.4, z, life: 0.18, size: 2, endSize: 0.8, color: '#fff0b0', alpha: 1 });
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 3 + Math.random() * 5;
      this.glow.emit({ x, y: y + 0.3, z, vx: Math.cos(a) * sp, vy: 2 + Math.random() * 4, vz: Math.sin(a) * sp, gravity: 9, life: 0.5 + Math.random() * 0.3, size: 0.16, color: '#ffcf70' });
    }
  }

  /** Okun / kurşunun düştüğü yerde küçük toz. */
  hitDust(x: number, y: number, z: number) {
    this.smoke.emit({ x, y: y + 0.1, z, vy: 0.5, drag: 2, life: 0.8, size: 0.25, endSize: 0.8, color: '#b8a682', alpha: 0.5 });
  }

  /** Düşen askerin kaldırdığı toz. */
  fallDust(x: number, y: number, z: number) {
    for (let i = 0; i < 3; i++) {
      const a = Math.random() * Math.PI * 2;
      this.smoke.emit({ x: x + Math.cos(a) * 0.4, y: y + 0.15, z: z + Math.sin(a) * 0.4, vx: Math.cos(a) * 0.6, vy: 0.25, vz: Math.sin(a) * 0.6, drag: 2.5, life: 1.4, size: 0.4, endSize: 1.3, color: '#b5a27e', alpha: 0.4 });
    }
  }
}
