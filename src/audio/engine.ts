/**
 * Prosedürel ses motoru: Web Audio API ile tüm sesler matematiksel üretilir.
 * Dış dosya gerektirmez — GitHub Pages'te sorunsuz çalışır.
 */

let ctx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let sfxGain: GainNode | null = null;
let musicGain: GainNode | null = null;

let sfxVolume = 0.6;
let musicVolume = 0.3;
let muted = false;

function ensureCtx(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext();
    masterGain = ctx.createGain();
    masterGain.connect(ctx.destination);
    sfxGain = ctx.createGain();
    sfxGain.gain.value = sfxVolume;
    sfxGain.connect(masterGain);
    musicGain = ctx.createGain();
    musicGain.gain.value = musicVolume;
    musicGain.connect(masterGain);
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
  document.addEventListener('click', unlock, { once: false });
  document.addEventListener('keydown', unlock, { once: false });
}

export function setSfxVolume(v: number) {
  sfxVolume = Math.max(0, Math.min(1, v));
  if (sfxGain) sfxGain.gain.value = muted ? 0 : sfxVolume;
}

export function setMusicVolume(v: number) {
  musicVolume = Math.max(0, Math.min(1, v));
  if (musicGain) musicGain.gain.value = muted ? 0 : musicVolume;
}

export function setMuted(m: boolean) {
  muted = m;
  if (masterGain) masterGain.gain.value = m ? 0 : 1;
}

export function getSfxVolume() { return sfxVolume; }
export function getMusicVolume() { return musicVolume; }
export function isMuted() { return muted; }

function noise(ctx: AudioContext, duration: number): AudioBufferSourceNode {
  const len = Math.ceil(ctx.sampleRate * duration);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  return src;
}

// --- Ses efektleri ---

export function playSwordClash() {
  const c = ensureCtx();
  const t = c.currentTime;
  const n = noise(c, 0.08);
  const hp = c.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 3000;
  const g = c.createGain();
  g.gain.setValueAtTime(0.4, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
  n.connect(hp).connect(g).connect(sfxGain!);
  n.start(t);
  n.stop(t + 0.08);

  const osc = c.createOscillator();
  osc.type = 'square';
  osc.frequency.setValueAtTime(1200, t);
  osc.frequency.exponentialRampToValueAtTime(300, t + 0.06);
  const g2 = c.createGain();
  g2.gain.setValueAtTime(0.15, t);
  g2.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
  osc.connect(g2).connect(sfxGain!);
  osc.start(t);
  osc.stop(t + 0.06);
}

export function playArrowShoot() {
  const c = ensureCtx();
  const t = c.currentTime;
  const n = noise(c, 0.12);
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 2000;
  bp.Q.value = 1.5;
  const g = c.createGain();
  g.gain.setValueAtTime(0.2, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
  n.connect(bp).connect(g).connect(sfxGain!);
  n.start(t);
  n.stop(t + 0.12);
}

export function playArrowHit() {
  const c = ensureCtx();
  const t = c.currentTime;
  const n = noise(c, 0.05);
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 800;
  bp.Q.value = 2;
  const g = c.createGain();
  g.gain.setValueAtTime(0.3, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
  n.connect(bp).connect(g).connect(sfxGain!);
  n.start(t);
  n.stop(t + 0.05);
}

export function playCannonFire() {
  const c = ensureCtx();
  const t = c.currentTime;

  const osc = c.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(80, t);
  osc.frequency.exponentialRampToValueAtTime(30, t + 0.5);
  const g = c.createGain();
  g.gain.setValueAtTime(0.6, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
  osc.connect(g).connect(sfxGain!);
  osc.start(t);
  osc.stop(t + 0.5);

  const n = noise(c, 0.3);
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(1000, t);
  lp.frequency.exponentialRampToValueAtTime(100, t + 0.3);
  const gn = c.createGain();
  gn.gain.setValueAtTime(0.5, t);
  gn.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
  n.connect(lp).connect(gn).connect(sfxGain!);
  n.start(t);
  n.stop(t + 0.3);
}

export function playCatapultLaunch() {
  const c = ensureCtx();
  const t = c.currentTime;

  const osc = c.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(200, t);
  osc.frequency.exponentialRampToValueAtTime(60, t + 0.25);
  const g = c.createGain();
  g.gain.setValueAtTime(0.3, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
  osc.connect(g).connect(sfxGain!);
  osc.start(t);
  osc.stop(t + 0.25);

  const n = noise(c, 0.15);
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 400;
  const gn = c.createGain();
  gn.gain.setValueAtTime(0.25, t + 0.02);
  gn.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
  n.connect(bp).connect(gn).connect(sfxGain!);
  n.start(t + 0.02);
  n.stop(t + 0.15);
}

export function playWallHit() {
  const c = ensureCtx();
  const t = c.currentTime;

  const osc = c.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(120, t);
  osc.frequency.exponentialRampToValueAtTime(40, t + 0.3);
  const g = c.createGain();
  g.gain.setValueAtTime(0.4, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
  osc.connect(g).connect(sfxGain!);
  osc.start(t);
  osc.stop(t + 0.3);

  const n = noise(c, 0.2);
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 600;
  const gn = c.createGain();
  gn.gain.setValueAtTime(0.35, t);
  gn.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
  n.connect(lp).connect(gn).connect(sfxGain!);
  n.start(t);
  n.stop(t + 0.2);
}

export function playWallCollapse() {
  const c = ensureCtx();
  const t = c.currentTime;

  const osc = c.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(60, t);
  osc.frequency.exponentialRampToValueAtTime(20, t + 1.0);
  const g = c.createGain();
  g.gain.setValueAtTime(0.7, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 1.0);
  osc.connect(g).connect(sfxGain!);
  osc.start(t);
  osc.stop(t + 1.0);

  const n = noise(c, 0.8);
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(800, t);
  lp.frequency.exponentialRampToValueAtTime(60, t + 0.8);
  const gn = c.createGain();
  gn.gain.setValueAtTime(0.5, t);
  gn.gain.exponentialRampToValueAtTime(0.001, t + 0.8);
  n.connect(lp).connect(gn).connect(sfxGain!);
  n.start(t);
  n.stop(t + 0.8);
}

export function playDeath() {
  const c = ensureCtx();
  const t = c.currentTime;
  const osc = c.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(400, t);
  osc.frequency.exponentialRampToValueAtTime(100, t + 0.15);
  const g = c.createGain();
  g.gain.setValueAtTime(0.12, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
  osc.connect(g).connect(sfxGain!);
  osc.start(t);
  osc.stop(t + 0.15);
}

export function playOrderGiven() {
  const c = ensureCtx();
  const t = c.currentTime;
  const osc = c.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(600, t);
  osc.frequency.setValueAtTime(800, t + 0.05);
  const g = c.createGain();
  g.gain.setValueAtTime(0.15, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
  osc.connect(g).connect(sfxGain!);
  osc.start(t);
  osc.stop(t + 0.1);
}

export function playCharge() {
  const c = ensureCtx();
  const t = c.currentTime;
  const osc = c.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(300, t);
  osc.frequency.linearRampToValueAtTime(600, t + 0.3);
  const g = c.createGain();
  g.gain.setValueAtTime(0.2, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
  osc.connect(g).connect(sfxGain!);
  osc.start(t);
  osc.stop(t + 0.3);
}

export function playRouted() {
  const c = ensureCtx();
  const t = c.currentTime;
  const osc = c.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(500, t);
  osc.frequency.linearRampToValueAtTime(200, t + 0.4);
  const g = c.createGain();
  g.gain.setValueAtTime(0.2, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
  osc.connect(g).connect(sfxGain!);
  osc.start(t);
  osc.stop(t + 0.4);
}

export function playPointCaptured() {
  const c = ensureCtx();
  const t = c.currentTime;
  for (let i = 0; i < 3; i++) {
    const osc = c.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = 400 + i * 200;
    const g = c.createGain();
    const start = t + i * 0.1;
    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(0.15, start + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, start + 0.15);
    osc.connect(g).connect(sfxGain!);
    osc.start(start);
    osc.stop(start + 0.15);
  }
}

export function playVictory() {
  const c = ensureCtx();
  const t = c.currentTime;
  const notes = [523, 659, 784, 1047];
  for (let i = 0; i < notes.length; i++) {
    const osc = c.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = notes[i];
    const g = c.createGain();
    const start = t + i * 0.15;
    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(0.2, start + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, start + 0.4);
    osc.connect(g).connect(sfxGain!);
    osc.start(start);
    osc.stop(start + 0.4);
  }
}

export function playDefeat() {
  const c = ensureCtx();
  const t = c.currentTime;
  const notes = [392, 330, 262, 196];
  for (let i = 0; i < notes.length; i++) {
    const osc = c.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = notes[i];
    const g = c.createGain();
    const start = t + i * 0.2;
    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(0.2, start + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, start + 0.5);
    osc.connect(g).connect(sfxGain!);
    osc.start(start);
    osc.stop(start + 0.5);
  }
}

export function playUIClick() {
  const c = ensureCtx();
  const t = c.currentTime;
  const osc = c.createOscillator();
  osc.type = 'sine';
  osc.frequency.value = 1000;
  const g = c.createGain();
  g.gain.setValueAtTime(0.08, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
  osc.connect(g).connect(sfxGain!);
  osc.start(t);
  osc.stop(t + 0.04);
}

// --- Arka plan müziği: prosedürel Osmanlı / savaş temalı drone + ritim ---

let musicPlaying = false;
let musicNodes: { stop: () => void }[] = [];

export function startMusic() {
  if (musicPlaying) return;
  const c = ensureCtx();
  musicPlaying = true;

  // Drone: düşük, sürekli, Osmanlı makam hissi
  const drone = c.createOscillator();
  drone.type = 'sawtooth';
  drone.frequency.value = 73.4; // D2
  const droneG = c.createGain();
  droneG.gain.value = 0.08;
  const droneLp = c.createBiquadFilter();
  droneLp.type = 'lowpass';
  droneLp.frequency.value = 200;
  drone.connect(droneLp).connect(droneG).connect(musicGain!);
  drone.start();

  // Drone 2: beşli
  const drone2 = c.createOscillator();
  drone2.type = 'sawtooth';
  drone2.frequency.value = 110; // A2
  const drone2G = c.createGain();
  drone2G.gain.value = 0.05;
  const drone2Lp = c.createBiquadFilter();
  drone2Lp.type = 'lowpass';
  drone2Lp.frequency.value = 250;
  drone2.connect(drone2Lp).connect(drone2G).connect(musicGain!);
  drone2.start();

  // LFO: drone'un ses seviyesini sallar
  const lfo = c.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.value = 0.15;
  const lfoG = c.createGain();
  lfoG.gain.value = 0.03;
  lfo.connect(lfoG).connect(droneG.gain);
  lfo.start();

  // Davul ritmi: düzenli puls
  const drumLen = ctx!.sampleRate * 0.08;
  const drumBuf = c.createBuffer(1, drumLen, c.sampleRate);
  const drumData = drumBuf.getChannelData(0);
  for (let i = 0; i < drumLen; i++) {
    const env = 1 - i / drumLen;
    drumData[i] = Math.sin(2 * Math.PI * (80 - 50 * (i / drumLen)) * (i / c.sampleRate)) * env * env;
  }

  let drumTimer: number;
  let beat = 0;
  const BPM = 72;
  const beatMs = (60 / BPM) * 1000;

  function playDrum() {
    if (!musicPlaying) return;
    const pattern = [1, 0, 0.5, 0, 1, 0, 0.3, 0.6];
    const vol = pattern[beat % pattern.length];
    beat++;
    if (vol > 0) {
      const src = c.createBufferSource();
      src.buffer = drumBuf;
      const dg = c.createGain();
      dg.gain.value = vol * 0.12;
      src.connect(dg).connect(musicGain!);
      src.start();
    }
    drumTimer = window.setTimeout(playDrum, beatMs);
  }
  drumTimer = window.setTimeout(playDrum, 100);

  musicNodes = [
    { stop: () => { drone.stop(); drone.disconnect(); } },
    { stop: () => { drone2.stop(); drone2.disconnect(); } },
    { stop: () => { lfo.stop(); lfo.disconnect(); } },
    { stop: () => { clearTimeout(drumTimer); musicPlaying = false; } },
  ];
}

export function stopMusic() {
  musicPlaying = false;
  for (const n of musicNodes) n.stop();
  musicNodes = [];
}

export function isMusicPlaying() { return musicPlaying; }
