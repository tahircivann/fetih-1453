/**
 * Gerçekçi prosedürel ses motoru.
 * Fiziksel modelleme: metalik rezonans, patlama basıncı, taş kırılması.
 * Dış dosya gerektirmez.
 */

let ctx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let sfxGain: GainNode | null = null;
let musicGain: GainNode | null = null;
let reverbNode: ConvolverNode | null = null;
let reverbGain: GainNode | null = null;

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
    reverbNode = createReverb(ctx, 1.8);
    reverbGain = ctx.createGain();
    reverbGain.gain.value = 0.15;
    reverbNode.connect(reverbGain).connect(masterGain);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function createReverb(c: AudioContext, duration: number): ConvolverNode {
  const len = Math.ceil(c.sampleRate * duration);
  const buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      const decay = Math.exp(-3.5 * i / len);
      data[i] = (Math.random() * 2 - 1) * decay;
    }
  }
  const conv = c.createConvolver();
  conv.buffer = buf;
  return conv;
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

function shapedNoise(c: AudioContext, duration: number, shaper: (i: number, len: number) => number): AudioBufferSourceNode {
  const len = Math.ceil(c.sampleRate * duration);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * shaper(i, len);
  const src = c.createBufferSource();
  src.buffer = buf;
  return src;
}

function sendToReverb(node: AudioNode) {
  if (reverbNode) node.connect(reverbNode);
}

function rnd(min: number, max: number) { return min + Math.random() * (max - min); }

// --- Ses efektleri ---

export function playRifleShot() {
  const c = ensureCtx();
  const t = c.currentTime;
  const vary = rnd(0.9, 1.1);

  // Ani patlama: barut ateşleme (kısa, keskin)
  const crack = shapedNoise(c, 0.04, (i, len) => {
    const p = i / len;
    return Math.exp(-15 * p);
  });
  const crackHp = c.createBiquadFilter();
  crackHp.type = 'highpass';
  crackHp.frequency.value = 1500 * vary;
  const crackG = c.createGain();
  crackG.gain.value = 0.4;
  crack.connect(crackHp).connect(crackG).connect(sfxGain!);
  sendToReverb(crackG);
  crack.start(t);
  crack.stop(t + 0.04);

  // Orta frekans patlama gövdesi
  const body = shapedNoise(c, 0.08, (i, len) => Math.exp(-10 * i / len));
  const bodyBp = c.createBiquadFilter();
  bodyBp.type = 'bandpass';
  bodyBp.frequency.value = 800 * vary;
  bodyBp.Q.value = 1.5;
  const bodyG = c.createGain();
  bodyG.gain.value = 0.3;
  body.connect(bodyBp).connect(bodyG).connect(sfxGain!);
  body.start(t);
  body.stop(t + 0.08);

  // Alt basınç: namlu patlaması
  const sub = c.createOscillator();
  sub.type = 'sine';
  sub.frequency.setValueAtTime(120 * vary, t);
  sub.frequency.exponentialRampToValueAtTime(50, t + 0.12);
  const subG = c.createGain();
  subG.gain.setValueAtTime(0.2, t);
  subG.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
  sub.connect(subG).connect(sfxGain!);
  sub.start(t);
  sub.stop(t + 0.12);

  // Duman kuyruğu
  const tail = shapedNoise(c, 0.2, (i, len) => {
    const p = i / len;
    return p < 0.05 ? p / 0.05 : Math.exp(-5 * (p - 0.05));
  });
  const tailBp = c.createBiquadFilter();
  tailBp.type = 'bandpass';
  tailBp.frequency.value = 400;
  tailBp.Q.value = 0.8;
  const tailG = c.createGain();
  tailG.gain.value = 0.1;
  tail.connect(tailBp).connect(tailG).connect(sfxGain!);
  tail.start(t + 0.01);
  tail.stop(t + 0.21);
}

export function playSwordClash() {
  const c = ensureCtx();
  const t = c.currentTime;
  const vary = rnd(0.9, 1.1);

  // Metalik çarpışma: birden fazla rezonans frekansı (çelik tınısı)
  const partials = [2800, 4200, 5600, 7100, 8900];
  for (const freq of partials) {
    const osc = c.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq * vary;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq * vary;
    bp.Q.value = 30;
    const g = c.createGain();
    const vol = 0.06 / (1 + (freq - 2800) / 3000);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + rnd(0.08, 0.15));
    osc.connect(bp).connect(g).connect(sfxGain!);
    osc.start(t);
    osc.stop(t + 0.2);
  }

  // İlk darbe gürültüsü
  const impact = shapedNoise(c, 0.025, (i, len) => {
    const env = 1 - i / len;
    return env * env * env;
  });
  const impHp = c.createBiquadFilter();
  impHp.type = 'highpass';
  impHp.frequency.value = 2000;
  const impG = c.createGain();
  impG.gain.value = 0.35;
  impact.connect(impHp).connect(impG).connect(sfxGain!);
  sendToReverb(impG);
  impact.start(t);
  impact.stop(t + 0.025);

  // Düşük beden çarpma
  const body = c.createOscillator();
  body.type = 'triangle';
  body.frequency.setValueAtTime(180 * vary, t);
  body.frequency.exponentialRampToValueAtTime(60, t + 0.06);
  const bodyG = c.createGain();
  bodyG.gain.setValueAtTime(0.12, t);
  bodyG.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
  body.connect(bodyG).connect(sfxGain!);
  body.start(t);
  body.stop(t + 0.06);
}

export function playArrowShoot() {
  const c = ensureCtx();
  const t = c.currentTime;
  const vary = rnd(0.85, 1.15);

  // Yay gerimi (kısa, gergin)
  const snap = shapedNoise(c, 0.04, (i, len) => {
    const p = i / len;
    return Math.exp(-8 * p);
  });
  const snapBp = c.createBiquadFilter();
  snapBp.type = 'bandpass';
  snapBp.frequency.value = 1200 * vary;
  snapBp.Q.value = 3;
  const snapG = c.createGain();
  snapG.gain.value = 0.18;
  snap.connect(snapBp).connect(snapG).connect(sfxGain!);
  snap.start(t);
  snap.stop(t + 0.04);

  // Ok uçuşu: vızıltı
  const whoosh = shapedNoise(c, 0.2, (i, len) => {
    const p = i / len;
    return Math.sin(p * Math.PI) * 0.7;
  });
  const whooshBp = c.createBiquadFilter();
  whooshBp.type = 'bandpass';
  whooshBp.frequency.value = 3000 * vary;
  whooshBp.Q.value = 1;
  const whooshG = c.createGain();
  whooshG.gain.value = 0.08;
  whoosh.connect(whooshBp).connect(whooshG).connect(sfxGain!);
  whoosh.start(t + 0.03);
  whoosh.stop(t + 0.23);
}

export function playArrowHit() {
  const c = ensureCtx();
  const t = c.currentTime;

  // Kalkan/zırhta ok saplandı: kısa, keskin
  const thud = shapedNoise(c, 0.03, (i, len) => Math.exp(-12 * i / len));
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 1500;
  const thudG = c.createGain();
  thudG.gain.value = 0.25;
  thud.connect(lp).connect(thudG).connect(sfxGain!);
  thud.start(t);
  thud.stop(t + 0.03);

  // Ahşap titreşim (ok çubuğu)
  const osc = c.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(rnd(400, 600), t);
  const oscG = c.createGain();
  oscG.gain.setValueAtTime(0.06, t);
  oscG.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
  osc.connect(oscG).connect(sfxGain!);
  osc.start(t);
  osc.stop(t + 0.12);
}

export function playCannonFire() {
  const c = ensureCtx();
  const t = c.currentTime;

  // Patlama çekirdeği: ani basınç dalgası
  const boom = shapedNoise(c, 0.15, (i, len) => {
    const p = i / len;
    return Math.exp(-6 * p);
  });
  const boomLp = c.createBiquadFilter();
  boomLp.type = 'lowpass';
  boomLp.frequency.setValueAtTime(800, t);
  boomLp.frequency.exponentialRampToValueAtTime(80, t + 0.15);
  const boomG = c.createGain();
  boomG.gain.value = 0.7;
  boom.connect(boomLp).connect(boomG).connect(sfxGain!);
  sendToReverb(boomG);
  boom.start(t);
  boom.stop(t + 0.15);

  // Alt basınç: derin güm
  const sub = c.createOscillator();
  sub.type = 'sine';
  sub.frequency.setValueAtTime(55, t);
  sub.frequency.exponentialRampToValueAtTime(25, t + 0.6);
  const subG = c.createGain();
  subG.gain.setValueAtTime(0.5, t);
  subG.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
  sub.connect(subG).connect(sfxGain!);
  sub.start(t);
  sub.stop(t + 0.6);

  // İkinci harmonik
  const harm = c.createOscillator();
  harm.type = 'sine';
  harm.frequency.setValueAtTime(110, t);
  harm.frequency.exponentialRampToValueAtTime(35, t + 0.4);
  const harmG = c.createGain();
  harmG.gain.setValueAtTime(0.2, t);
  harmG.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
  harm.connect(harmG).connect(sfxGain!);
  harm.start(t);
  harm.stop(t + 0.4);

  // Duman/barut bulutu: uzun kuyruk gürültüsü
  const tail = shapedNoise(c, 0.8, (i, len) => {
    const p = i / len;
    return p < 0.1 ? p / 0.1 : Math.exp(-3 * (p - 0.1));
  });
  const tailBp = c.createBiquadFilter();
  tailBp.type = 'bandpass';
  tailBp.frequency.value = 300;
  tailBp.Q.value = 0.5;
  const tailG = c.createGain();
  tailG.gain.value = 0.2;
  tail.connect(tailBp).connect(tailG).connect(sfxGain!);
  sendToReverb(tailG);
  tail.start(t + 0.02);
  tail.stop(t + 0.82);
}

export function playCatapultLaunch() {
  const c = ensureCtx();
  const t = c.currentTime;

  // Ahşap kol gerilmesi ve serbest kalma
  const creak = shapedNoise(c, 0.08, (i, len) => {
    const p = i / len;
    return Math.exp(-5 * p) * (1 + 0.5 * Math.sin(p * 300));
  });
  const creakBp = c.createBiquadFilter();
  creakBp.type = 'bandpass';
  creakBp.frequency.value = 500;
  creakBp.Q.value = 2;
  const creakG = c.createGain();
  creakG.gain.value = 0.2;
  creak.connect(creakBp).connect(creakG).connect(sfxGain!);
  creak.start(t);
  creak.stop(t + 0.08);

  // Kol çarptığında: ağır tahta darbe
  const whack = shapedNoise(c, 0.06, (i, len) => Math.exp(-10 * i / len));
  const whackLp = c.createBiquadFilter();
  whackLp.type = 'lowpass';
  whackLp.frequency.value = 400;
  const whackG = c.createGain();
  whackG.gain.value = 0.35;
  whack.connect(whackLp).connect(whackG).connect(sfxGain!);
  sendToReverb(whackG);
  whack.start(t + 0.06);
  whack.stop(t + 0.12);

  // Taş havaya fırlıyor: vızıltı
  const fling = shapedNoise(c, 0.3, (i, len) => {
    const p = i / len;
    return Math.sin(p * Math.PI) * 0.5;
  });
  const flingBp = c.createBiquadFilter();
  flingBp.type = 'bandpass';
  flingBp.frequency.setValueAtTime(600, t + 0.08);
  flingBp.frequency.linearRampToValueAtTime(200, t + 0.38);
  flingBp.Q.value = 1;
  const flingG = c.createGain();
  flingG.gain.value = 0.1;
  fling.connect(flingBp).connect(flingG).connect(sfxGain!);
  fling.start(t + 0.08);
  fling.stop(t + 0.38);

  // Alt tınlama
  const thud = c.createOscillator();
  thud.type = 'sine';
  thud.frequency.setValueAtTime(100, t + 0.06);
  thud.frequency.exponentialRampToValueAtTime(40, t + 0.25);
  const thudG = c.createGain();
  thudG.gain.setValueAtTime(0.2, t + 0.06);
  thudG.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
  thud.connect(thudG).connect(sfxGain!);
  thud.start(t + 0.06);
  thud.stop(t + 0.25);
}

export function playWallHit() {
  const c = ensureCtx();
  const t = c.currentTime;

  // Taş çarpması: kısa, ağır, küt
  const hit = shapedNoise(c, 0.08, (i, len) => Math.exp(-8 * i / len));
  const hitLp = c.createBiquadFilter();
  hitLp.type = 'lowpass';
  hitLp.frequency.value = 500;
  const hitG = c.createGain();
  hitG.gain.value = 0.4;
  hit.connect(hitLp).connect(hitG).connect(sfxGain!);
  sendToReverb(hitG);
  hit.start(t);
  hit.stop(t + 0.08);

  // Taş kırıntıları (yüksek frekanslı parçacıklar)
  const debris = shapedNoise(c, 0.25, (i, len) => {
    const p = i / len;
    return Math.exp(-4 * p) * (0.3 + 0.7 * Math.random());
  });
  const debrisBp = c.createBiquadFilter();
  debrisBp.type = 'bandpass';
  debrisBp.frequency.value = 2500;
  debrisBp.Q.value = 0.8;
  const debrisG = c.createGain();
  debrisG.gain.value = 0.12;
  debris.connect(debrisBp).connect(debrisG).connect(sfxGain!);
  debris.start(t + 0.02);
  debris.stop(t + 0.27);

  // Yapısal titreşim
  const rumble = c.createOscillator();
  rumble.type = 'sine';
  rumble.frequency.setValueAtTime(80, t);
  rumble.frequency.exponentialRampToValueAtTime(35, t + 0.3);
  const rumG = c.createGain();
  rumG.gain.setValueAtTime(0.25, t);
  rumG.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
  rumble.connect(rumG).connect(sfxGain!);
  rumble.start(t);
  rumble.stop(t + 0.3);
}

export function playWallCollapse() {
  const c = ensureCtx();
  const t = c.currentTime;

  // Uzun çöküntü: ağır taş kütleleri
  const crash = shapedNoise(c, 1.5, (i, len) => {
    const p = i / len;
    const env = p < 0.05 ? p / 0.05 : Math.exp(-2.0 * (p - 0.05));
    return env * (0.4 + 0.6 * Math.random());
  });
  const crashLp = c.createBiquadFilter();
  crashLp.type = 'lowpass';
  crashLp.frequency.setValueAtTime(1200, t);
  crashLp.frequency.exponentialRampToValueAtTime(80, t + 1.5);
  const crashG = c.createGain();
  crashG.gain.value = 0.5;
  crash.connect(crashLp).connect(crashG).connect(sfxGain!);
  sendToReverb(crashG);
  crash.start(t);
  crash.stop(t + 1.5);

  // Derin yapısal çöküş
  const sub = c.createOscillator();
  sub.type = 'sine';
  sub.frequency.setValueAtTime(50, t);
  sub.frequency.exponentialRampToValueAtTime(18, t + 1.2);
  const subG = c.createGain();
  subG.gain.setValueAtTime(0.6, t + 0.03);
  subG.gain.exponentialRampToValueAtTime(0.001, t + 1.2);
  sub.connect(subG).connect(sfxGain!);
  sub.start(t);
  sub.stop(t + 1.2);

  // Taş kırıntıları yağmuru
  for (let i = 0; i < 4; i++) {
    const delay = rnd(0.1, 0.6);
    const grain = shapedNoise(c, 0.15, (j, len) => Math.exp(-6 * j / len));
    const grainBp = c.createBiquadFilter();
    grainBp.type = 'bandpass';
    grainBp.frequency.value = rnd(1500, 4000);
    grainBp.Q.value = 1.5;
    const grainG = c.createGain();
    grainG.gain.value = rnd(0.06, 0.12);
    grain.connect(grainBp).connect(grainG).connect(sfxGain!);
    grain.start(t + delay);
    grain.stop(t + delay + 0.15);
  }

  // İkincil harmonik
  const harm = c.createOscillator();
  harm.type = 'triangle';
  harm.frequency.setValueAtTime(100, t);
  harm.frequency.exponentialRampToValueAtTime(30, t + 0.8);
  const harmG = c.createGain();
  harmG.gain.setValueAtTime(0.15, t + 0.05);
  harmG.gain.exponentialRampToValueAtTime(0.001, t + 0.8);
  harm.connect(harmG).connect(sfxGain!);
  harm.start(t);
  harm.stop(t + 0.8);
}

export function playDeath() {
  const c = ensureCtx();
  const t = c.currentTime;

  // Zırh/vücut düşme sesi
  const fall = shapedNoise(c, 0.06, (i, len) => Math.exp(-10 * i / len));
  const fallLp = c.createBiquadFilter();
  fallLp.type = 'lowpass';
  fallLp.frequency.value = 600;
  const fallG = c.createGain();
  fallG.gain.value = 0.15;
  fall.connect(fallLp).connect(fallG).connect(sfxGain!);
  fall.start(t);
  fall.stop(t + 0.06);

  // Hafif metalik tıkırtı (zırh)
  const clink = c.createOscillator();
  clink.type = 'sine';
  clink.frequency.value = rnd(1800, 3000);
  const clinkG = c.createGain();
  clinkG.gain.setValueAtTime(0.04, t);
  clinkG.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
  clink.connect(clinkG).connect(sfxGain!);
  clink.start(t);
  clink.stop(t + 0.08);
}

export function playOrderGiven() {
  const c = ensureCtx();
  const t = c.currentTime;

  // Kısa boru/düdük sesi
  const osc = c.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(880, t);
  osc.frequency.setValueAtTime(1100, t + 0.04);
  osc.frequency.setValueAtTime(880, t + 0.08);
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.1, t + 0.01);
  g.gain.setValueAtTime(0.1, t + 0.08);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
  osc.connect(g).connect(sfxGain!);
  osc.start(t);
  osc.stop(t + 0.12);
}

export function playCharge() {
  const c = ensureCtx();
  const t = c.currentTime;

  // Savaş borusu: mehter davulu + zurna tınısı
  const osc1 = c.createOscillator();
  osc1.type = 'sawtooth';
  osc1.frequency.setValueAtTime(220, t);
  osc1.frequency.linearRampToValueAtTime(440, t + 0.25);
  osc1.frequency.setValueAtTime(440, t + 0.5);
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 800;
  bp.Q.value = 2;
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.15, t + 0.05);
  g.gain.setValueAtTime(0.15, t + 0.4);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
  osc1.connect(bp).connect(g).connect(sfxGain!);
  sendToReverb(g);
  osc1.start(t);
  osc1.stop(t + 0.6);

  // Davul vuruşu
  const drum = shapedNoise(c, 0.08, (i, len) => Math.exp(-8 * i / len));
  const drumLp = c.createBiquadFilter();
  drumLp.type = 'lowpass';
  drumLp.frequency.value = 300;
  const drumG = c.createGain();
  drumG.gain.value = 0.2;
  drum.connect(drumLp).connect(drumG).connect(sfxGain!);
  drum.start(t);
  drum.stop(t + 0.08);
}

export function playRouted() {
  const c = ensureCtx();
  const t = c.currentTime;

  // Düşen moral: inen ton + kalabalık kaçış sesi
  const horn = c.createOscillator();
  horn.type = 'triangle';
  horn.frequency.setValueAtTime(600, t);
  horn.frequency.exponentialRampToValueAtTime(150, t + 0.5);
  const hornG = c.createGain();
  hornG.gain.setValueAtTime(0.12, t);
  hornG.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
  horn.connect(hornG).connect(sfxGain!);
  horn.start(t);
  horn.stop(t + 0.5);

  // Koşuşma gürültüsü
  const run = shapedNoise(c, 0.4, (i, len) => {
    const p = i / len;
    return p < 0.1 ? p / 0.1 : Math.exp(-2 * (p - 0.1));
  });
  const runBp = c.createBiquadFilter();
  runBp.type = 'bandpass';
  runBp.frequency.value = 500;
  runBp.Q.value = 0.5;
  const runG = c.createGain();
  runG.gain.value = 0.08;
  run.connect(runBp).connect(runG).connect(sfxGain!);
  run.start(t);
  run.stop(t + 0.4);
}

export function playPointCaptured() {
  const c = ensureCtx();
  const t = c.currentTime;

  // Zafer fanfarı: kısa, belirgin üç nota
  const notes = [392, 523, 659]; // G4, C5, E5
  for (let i = 0; i < notes.length; i++) {
    const osc = c.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = notes[i];
    const g = c.createGain();
    const start = t + i * 0.12;
    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(0.12, start + 0.02);
    g.gain.setValueAtTime(0.12, start + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, start + 0.2);
    osc.connect(g).connect(sfxGain!);
    osc.start(start);
    osc.stop(start + 0.2);
  }
}

export function playVictory() {
  const c = ensureCtx();
  const t = c.currentTime;

  // Mehter marşı tınısı: zafer borusu
  const melody = [392, 440, 523, 587, 659, 784, 880, 1047]; // G4..C6
  for (let i = 0; i < melody.length; i++) {
    const osc = c.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = melody[i];
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = melody[i] * 1.5;
    bp.Q.value = 3;
    const g = c.createGain();
    const start = t + i * 0.12;
    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(0.1, start + 0.02);
    g.gain.setValueAtTime(0.1, start + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, start + 0.25);
    osc.connect(bp).connect(g).connect(sfxGain!);
    sendToReverb(g);
    osc.start(start);
    osc.stop(start + 0.25);
  }

  // Davul vuruşları
  for (let i = 0; i < 4; i++) {
    const drum = shapedNoise(c, 0.06, (j, len) => Math.exp(-10 * j / len));
    const drumLp = c.createBiquadFilter();
    drumLp.type = 'lowpass';
    drumLp.frequency.value = 250;
    const drumG = c.createGain();
    drumG.gain.value = 0.15;
    drum.connect(drumLp).connect(drumG).connect(sfxGain!);
    drum.start(t + i * 0.24);
    drum.stop(t + i * 0.24 + 0.06);
  }
}

export function playDefeat() {
  const c = ensureCtx();
  const t = c.currentTime;

  // Karanlık, inen melodü
  const melody = [440, 392, 349, 330, 294, 262];
  for (let i = 0; i < melody.length; i++) {
    const osc = c.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = melody[i];
    const g = c.createGain();
    const start = t + i * 0.2;
    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(0.1, start + 0.03);
    g.gain.setValueAtTime(0.1, start + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, start + 0.4);
    osc.connect(g).connect(sfxGain!);
    sendToReverb(g);
    osc.start(start);
    osc.stop(start + 0.4);
  }
}

export function playUIClick() {
  const c = ensureCtx();
  const t = c.currentTime;
  const osc = c.createOscillator();
  osc.type = 'sine';
  osc.frequency.value = 1000;
  const g = c.createGain();
  g.gain.setValueAtTime(0.06, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
  osc.connect(g).connect(sfxGain!);
  osc.start(t);
  osc.stop(t + 0.03);
}

// --- Arka plan müziği: Osmanlı mehter temalı ---

let musicPlaying = false;
let musicNodes: { stop: () => void }[] = [];

export function startMusic() {
  if (musicPlaying) return;
  const c = ensureCtx();
  musicPlaying = true;

  // Hicaz makamı drone: D2 kök
  const drone = c.createOscillator();
  drone.type = 'sawtooth';
  drone.frequency.value = 73.4;
  const droneLp = c.createBiquadFilter();
  droneLp.type = 'lowpass';
  droneLp.frequency.value = 150;
  const droneG = c.createGain();
  droneG.gain.value = 0.06;
  drone.connect(droneLp).connect(droneG).connect(musicGain!);
  drone.start();

  // Beşli drone: A2
  const drone5 = c.createOscillator();
  drone5.type = 'sawtooth';
  drone5.frequency.value = 110;
  const drone5Lp = c.createBiquadFilter();
  drone5Lp.type = 'lowpass';
  drone5Lp.frequency.value = 180;
  const drone5G = c.createGain();
  drone5G.gain.value = 0.04;
  drone5.connect(drone5Lp).connect(drone5G).connect(musicGain!);
  drone5.start();

  // LFO: nefesli enstrüman hissi
  const lfo = c.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.value = 0.12;
  const lfoG = c.createGain();
  lfoG.gain.value = 0.02;
  lfo.connect(lfoG).connect(droneG.gain);
  lfo.start();

  // Davul kalıbı: davul-i kebir + nakkare
  const BPM = 80;
  const beatMs = (60 / BPM) * 1000;
  const sr = c.sampleRate;

  // Büyük davul sesi (davul-i kebir)
  const bigDrumLen = Math.ceil(sr * 0.12);
  const bigDrumBuf = c.createBuffer(1, bigDrumLen, sr);
  const bigD = bigDrumBuf.getChannelData(0);
  for (let i = 0; i < bigDrumLen; i++) {
    const p = i / bigDrumLen;
    const env = Math.exp(-5 * p);
    bigD[i] = Math.sin(2 * Math.PI * (60 - 30 * p) * (i / sr)) * env + (Math.random() * 2 - 1) * env * 0.2;
  }

  // Küçük davul sesi (nakkare)
  const nakLen = Math.ceil(sr * 0.05);
  const nakBuf = c.createBuffer(1, nakLen, sr);
  const nakD = nakBuf.getChannelData(0);
  for (let i = 0; i < nakLen; i++) {
    const p = i / nakLen;
    const env = Math.exp(-12 * p);
    nakD[i] = Math.sin(2 * Math.PI * 300 * (i / sr)) * env * 0.5 + (Math.random() * 2 - 1) * env * 0.5;
  }

  // Zil sesi (kısa metalik)
  const zilLen = Math.ceil(sr * 0.08);
  const zilBuf = c.createBuffer(1, zilLen, sr);
  const zilD = zilBuf.getChannelData(0);
  for (let i = 0; i < zilLen; i++) {
    const p = i / zilLen;
    const env = Math.exp(-8 * p);
    zilD[i] = (Math.sin(2 * Math.PI * 6000 * (i / sr)) + Math.sin(2 * Math.PI * 8500 * (i / sr))) * env * 0.3;
  }

  let drumTimer: number;
  let beat = 0;
  //             Kebir  Nak   Zil
  // Kalıp: DÜM  .  tek  .  DÜM DÜM tek  .   (8 vuruş)
  const pattern: [number, number, number][] = [
    [0.9, 0, 0],     // DÜM
    [0, 0, 0.3],     // zil
    [0, 0.6, 0],     // tek
    [0, 0, 0.2],     // zil
    [0.7, 0, 0],     // DÜM
    [0.9, 0, 0],     // DÜM
    [0, 0.5, 0.3],   // tek + zil
    [0, 0.3, 0],     // tek hafif
  ];

  function playDrumBeat() {
    if (!musicPlaying) return;
    const [big, nak, zil] = pattern[beat % pattern.length];
    beat++;
    if (big > 0) {
      const src = c.createBufferSource();
      src.buffer = bigDrumBuf;
      const dg = c.createGain();
      dg.gain.value = big * 0.18;
      src.connect(dg).connect(musicGain!);
      src.start();
    }
    if (nak > 0) {
      const src = c.createBufferSource();
      src.buffer = nakBuf;
      const ng = c.createGain();
      ng.gain.value = nak * 0.14;
      src.connect(ng).connect(musicGain!);
      src.start();
    }
    if (zil > 0) {
      const src = c.createBufferSource();
      src.buffer = zilBuf;
      const zg = c.createGain();
      zg.gain.value = zil * 0.08;
      src.connect(zg).connect(musicGain!);
      src.start();
    }
    drumTimer = window.setTimeout(playDrumBeat, beatMs);
  }
  drumTimer = window.setTimeout(playDrumBeat, 200);

  // Zurna melodisi: hicaz makamı periyodik notalar
  // D E♭ F# G A B♭ C# D (hicaz)
  const hicaz = [293.7, 311.1, 370.0, 392.0, 440.0, 466.2, 554.4, 587.3];
  let melodyTimer: number;
  let noteIdx = 0;
  const melodyPattern = [0, 2, 3, 4, 3, 2, 4, 5, 4, 3, 2, 0, 7, 5, 4, 3];

  function playMelodyNote() {
    if (!musicPlaying) return;
    const idx = melodyPattern[noteIdx % melodyPattern.length];
    noteIdx++;
    const freq = hicaz[idx];
    const osc = c.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = freq;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq * 2;
    bp.Q.value = 4;
    const g = c.createGain();
    const dur = beatMs * rnd(0.8, 1.5) / 1000;
    g.gain.setValueAtTime(0, c.currentTime);
    g.gain.linearRampToValueAtTime(0.04, c.currentTime + 0.02);
    g.gain.setValueAtTime(0.04, c.currentTime + dur * 0.6);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur);
    osc.connect(bp).connect(g).connect(musicGain!);
    if (reverbNode) g.connect(reverbNode);
    osc.start(c.currentTime);
    osc.stop(c.currentTime + dur);
    melodyTimer = window.setTimeout(playMelodyNote, beatMs * rnd(0.9, 1.3));
  }
  melodyTimer = window.setTimeout(playMelodyNote, beatMs * 4);

  musicNodes = [
    { stop: () => { drone.stop(); drone.disconnect(); } },
    { stop: () => { drone5.stop(); drone5.disconnect(); } },
    { stop: () => { lfo.stop(); lfo.disconnect(); } },
    { stop: () => { clearTimeout(drumTimer); clearTimeout(melodyTimer); musicPlaying = false; } },
  ];
}

export function stopMusic() {
  musicPlaying = false;
  for (const n of musicNodes) n.stop();
  musicNodes = [];
}

export function isMusicPlaying() { return musicPlaying; }
