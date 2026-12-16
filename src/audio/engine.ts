import { volleyTimes, clips, effects, type Effect } from './foley';
import type { Mix } from './spatial';

let ctx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let sfxGain: GainNode | null = null;
let musicGain: GainNode | null = null;
let sfxVolume = 0.6;
let musicVolume = 0.3;
let muted = false;
let mutedEffects = new Set<string>();

function ensureCtx(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext();
    masterGain = ctx.createGain();
    masterGain.gain.value = muted ? 0 : 1;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -12;
    compressor.knee.value = 9;
    compressor.ratio.value = 5;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.22;
    masterGain.connect(compressor).connect(ctx.destination);
    sfxGain = ctx.createGain();
    sfxGain.gain.value = sfxVolume;
    sfxGain.connect(masterGain);
    musicGain = ctx.createGain();
    musicGain.gain.value = musicVolume;
    musicGain.connect(masterGain);
    preload(ctx);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

export function initAudio() {
  const unlock = () => {
    ensureCtx();
    document.removeEventListener('click', unlock);
    document.removeEventListener('keydown', unlock);
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) silenceBattle();
    if (masterGain) masterGain.gain.value = muted || document.hidden ? 0 : 1;
  });
  document.addEventListener(
    'click',
    (e) => {
      if (e.target instanceof Element && e.target.closest('button') && !e.target.closest('#sound-test')) notify('click');
    },
    true,
  );
  document.addEventListener('pointerdown', unlock, { once: true });
  document.addEventListener('click', unlock, { once: false });
  document.addEventListener('keydown', unlock, { once: false });
}

export function setSfxVolume(v: number) {
  sfxVolume = Math.max(0, Math.min(1, v));
  if (sfxGain) sfxGain.gain.value = sfxVolume;
}

export function setMusicVolume(v: number) {
  musicVolume = Math.max(0, Math.min(1, v));
  if (musicGain) musicGain.gain.value = musicVolume;
}

/** Tek tek kapatılan efektler (oyun içi ayarlar); ses testi paneli önizlemesi etkilenmez. */
export function setMutedEffects(list: readonly string[]) {
  mutedEffects = new Set(list);
}

export function setMuted(m: boolean) {
  muted = m;
  if (masterGain) masterGain.gain.value = m || document.hidden ? 0 : 1;
}

export function getSfxVolume() {
  return sfxVolume;
}
export function getMusicVolume() {
  return musicVolume;
}
export function isMuted() {
  return muted;
}

const samples = new Map<string, Promise<AudioBuffer | null>>();
let generation = 0;
const variants = new Map<Effect, number>();

function load(c: AudioContext, name: string) {
  const cached = samples.get(name);
  if (cached) return cached;
  const task = fetch(import.meta.env.BASE_URL + 'audio/' + name + '.mp3')
    .then((res) => {
      if (!res.ok) throw new Error(String(res.status));
      return res.arrayBuffer();
    })
    .then((bytes) => c.decodeAudioData(bytes))
    .catch((error) => {
      samples.delete(name);
      console.warn('Ses yüklenemedi', name, error);
      return null;
    });
  samples.set(name, task);
  return task;
}

function preload(c: AudioContext) {
  const keys = Object.keys(effects) as Effect[];
  const names = keys.flatMap((k) => clips(k));
  async function next() {
    while (names.length) await load(c, names.shift()!);
  }
  for (let i = 0; i < 4; i++) void next();
}

export function notify(kind: Effect) {
  return playEffect(kind, () => ({ gain: 1, cutoff: 16000, pan: 0 }));
}
const voices = new Set<{ update: () => void; stop: () => void }>();
const lastPlayed = new Map<Effect, number>();

export function updateVoices() {
  if (document.hidden) return silenceBattle();
  for (const voice of voices) voice.update();
}

export function silenceBattle() {
  for (const voice of voices) voice.stop();
  voices.clear();
  generation++;
}

/** Görünmeyen olaylar ses kotasını tüketmez. Panel aynı ses yolunu kullanır. */
export function playEffect(kind: Effect, locate: () => Mix, preview = false, count = preview ? 6 : 1) {
  const mix = locate();
  if (!mix || muted || !sfxVolume || document.hidden || (!preview && mutedEffects.has(kind))) return;
  if (!preview && (!ctx || ctx.state !== 'running' || document.getElementById('sound-test'))) return;
  const c = ensureCtx();
  const t = c.currentTime;
  const small = ['bow', 'bolt', 'strike', 'steel', 'death'].includes(kind);
  const gap = ['charge', 'rout', 'capture'].includes(kind) ? 0.85 : kind === 'attack' ? 0.25 : small ? 0.16 : 0.07;
  const priority = kind === 'victory' || kind === 'defeat';
  if (!preview && !priority && (voices.size >= (small ? 9 : 16) || t - (lastPlayed.get(kind) ?? -1) < gap)) return;
  if (!preview) lastPlayed.set(kind, t);
  const files = clips(kind);
  const index = ((variants.get(kind) ?? -1) + 1) % files.length;
  variants.set(kind, index);
  const request = generation;
  const times = volleyTimes(kind, count);
  const samples = times.map((_, i) => load(c, files[(index + i) % files.length]));
  void Promise.all(samples).then((buffers) => {
    if (request !== generation || muted || document.hidden || (!preview && !priority && c.currentTime - t > 0.3)) return;
    const position = locate();
    if (!position) return;
    const start = c.currentTime;
    const level = 1 / Math.sqrt(times.length);
    buffers.forEach((sample, i) => {
      if (!sample || (!preview && !priority && voices.size >= 16)) return;
      emit(c, kind, sample, locate, position, start + times[i], level);
    });
  });
  return true;
}

function emit(c: AudioContext, kind: Effect, sample: AudioBuffer, locate: () => Mix, mix: NonNullable<Mix>, start: number, level: number) {
  const src = c.createBufferSource(),
    gain = c.createGain(),
    tone = c.createBiquadFilter(),
    pan = c.createStereoPanner();
  src.buffer = sample;
  src.playbackRate.value = kind === 'attack' ? 0.78 : ['capture', 'victory', 'defeat', 'charge', 'rout'].includes(kind) ? 1 : 0.945 + Math.random() * 0.11;
  tone.type = 'lowpass';
  tone.Q.value = -3;
  tone.frequency.value = mix.cutoff;
  pan.pan.value = mix.pan;
  gain.gain.value = mix.gain * level;
  src.connect(tone).connect(pan).connect(gain).connect(sfxGain!);
  const voice = {
    update() {
      const next = locate();
      if (!next) {
        voice.stop();
        voices.delete(voice);
        return;
      }
      gain.gain.setTargetAtTime(next.gain * level, c.currentTime, 0.025);
      tone.frequency.setTargetAtTime(next.cutoff, c.currentTime, 0.025);
      pan.pan.setTargetAtTime(next.pan, c.currentTime, 0.025);
    },
    stop() {
      gain.gain.setTargetAtTime(0, c.currentTime, 0.008);
      src.stop(c.currentTime + 0.04);
    },
  };
  voices.add(voice);
  src.onended = () => {
    voices.delete(voice);
    gain.disconnect();
  };
  src.start(start);
}

let music: AudioBufferSourceNode | undefined;
let musicPlaying = false;
let musicRequest = 0;
export function startMusic() {
  if (musicPlaying) return;
  const c = ensureCtx();
  musicPlaying = true;
  const request = ++musicRequest;
  void load(c, 'valley').then((buffer) => {
    if (request !== musicRequest) return;
    if (!buffer) {
      musicPlaying = false;
      return;
    }
    music = c.createBufferSource();
    music.buffer = buffer;
    music.loop = true;
    const fade = c.createGain();
    fade.gain.setValueAtTime(0, c.currentTime);
    fade.gain.linearRampToValueAtTime(0.42, c.currentTime + 1.6);
    music.connect(fade).connect(musicGain!);
    music.start();
  });
}

export function stopMusic() {
  musicRequest++;
  musicPlaying = false;
  music?.stop();
  music = undefined;
}
export function isMusicPlaying() {
  return musicPlaying;
}
