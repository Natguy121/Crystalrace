// Every sound in the game is synthesised with the Web Audio API: no audio
// files. Positional sounds use HRTF panners that follow the camera.
const A = { ctx: null };

function noiseBuffer(ctx, seconds = 2, color = 'white') {
  const len = Math.floor(ctx.sampleRate * seconds);
  const b = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = b.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    if (color === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
    else if (color === 'pink') { last = 0.97 * last + 0.03 * w; d[i] = (last * 4 + w * 0.3) * 0.6; }
    else d[i] = w;
  }
  return b;
}

function impulse(ctx, seconds = 2.8, decay = 2.6) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const b = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      // Early reflections, then a long diffuse tail, like a stone cavern.
      const early = i < ctx.sampleRate * 0.08 && Math.random() < 0.004 ? (Math.random() * 2 - 1) * 2 : 0;
      d[i] = ((Math.random() * 2 - 1) * Math.pow(1 - t, decay) + early) * 0.6;
    }
  }
  return b;
}

class AudioEngine {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.volume = 0.8;
    this.musicVolume = 0.5;
    this.mode = null;
    this.musicNodes = [];
    this.listenerPos = [0, 0, 0];
  }

  /** Must be called from a user gesture. */
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new Ctx();
    } catch (e) { return; }
    const ctx = this.ctx;
    A.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.25;
    this.master.connect(comp).connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.connect(this.master);
    this.music = ctx.createGain();
    this.music.gain.value = this.musicVolume;
    this.music.connect(this.master);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = impulse(ctx);
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.42;
    this.reverbSend.connect(this.reverb).connect(this.master);
    this.white = noiseBuffer(ctx, 2, 'white');
    this.pink = noiseBuffer(ctx, 3, 'pink');
    this.brown = noiseBuffer(ctx, 4, 'brown');
    this.enabled = true;
    this.startAmbience();
  }

  setVolume(v) { this.volume = v; if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }
  setMusicVolume(v) { this.musicVolume = v; if (this.music) this.music.gain.setTargetAtTime(v, this.ctx.currentTime, 0.1); }

  updateListener(camera) {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    const p = camera.position;
    const f = camera.getWorldDirection(this._f || (this._f = camera.position.clone()));
    const t = this.ctx.currentTime;
    if (l.positionX) {
      l.positionX.setValueAtTime(p.x, t); l.positionY.setValueAtTime(p.y, t); l.positionZ.setValueAtTime(p.z, t);
      l.forwardX.setValueAtTime(f.x, t); l.forwardY.setValueAtTime(f.y, t); l.forwardZ.setValueAtTime(f.z, t);
      l.upX.setValueAtTime(0, t); l.upY.setValueAtTime(1, t); l.upZ.setValueAtTime(0, t);
    } else {
      l.setPosition(p.x, p.y, p.z);
      l.setOrientation(f.x, f.y, f.z, 0, 1, 0);
    }
  }

  /** Output chain for one sound: optional 3D panner, dry + reverb send. */
  out(pos = null, gain = 1, wet = 0.35) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.value = gain;
    let head = g;
    if (pos) {
      const p = ctx.createPanner();
      p.panningModel = 'HRTF';
      p.distanceModel = 'inverse';
      p.refDistance = 2.2;
      p.maxDistance = 60;
      p.rolloffFactor = 1.1;
      if (p.positionX) { p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z; }
      else p.setPosition(pos.x, pos.y, pos.z);
      g.connect(p);
      head = p;
    }
    head.connect(this.sfx);
    if (wet > 0) {
      const s = ctx.createGain();
      s.gain.value = wet;
      head.connect(s).connect(this.reverbSend);
    }
    return g;
  }

  tone(dest, { type = 'sine', freq = 440, freqEnd = null, start = 0, dur = 0.3, attack = 0.005, gain = 0.3, curve = 'exp', detune = 0 }) {
    const ctx = this.ctx;
    const t = ctx.currentTime + start;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.detune.value = detune;
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(Math.max(1, freqEnd), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    if (curve === 'exp') g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    else g.gain.linearRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
    return o;
  }

  noise(dest, { buffer = 'white', start = 0, dur = 0.2, attack = 0.002, gain = 0.3, type = 'bandpass', freq = 1000, freqEnd = null, q = 1, rate = 1 }) {
    const ctx = this.ctx;
    const t = ctx.currentTime + start;
    const src = ctx.createBufferSource();
    src.buffer = this[buffer];
    src.playbackRate.value = rate;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(dest);
    src.start(t, Math.random() * 1.0);
    src.stop(t + dur + 0.05);
  }

  ok() { return this.enabled && this.ctx && this.ctx.state === 'running'; }

  // ----------------------------------------------------------- mining
  pickHit(pos, hitIndex = 0) {
    if (!this.ok()) return;
    const o = this.out(pos, 1, 0.5);
    const base = 1650 + hitIndex * 90 + Math.random() * 60;
    // Ringing stone/crystal: inharmonic partials.
    for (const [m, g, d] of [[1, 0.22, 0.9], [1.51, 0.12, 0.7], [2.37, 0.09, 0.5], [3.12, 0.05, 0.35]]) this.tone(o, { freq: base * m, dur: d, gain: g });
    this.noise(o, { dur: 0.09, gain: 0.55, freq: 2400, q: 0.8 });
    this.tone(o, { freq: 140, freqEnd: 60, dur: 0.18, gain: 0.5 });
    this.noise(o, { buffer: 'brown', dur: 0.25, gain: 0.4, type: 'lowpass', freq: 600 });
  }

  pickMissWall(pos) {
    if (!this.ok()) return;
    const o = this.out(pos, 0.8, 0.45);
    this.noise(o, { dur: 0.12, gain: 0.5, freq: 1300, q: 0.7 });
    this.tone(o, { freq: 120, freqEnd: 70, dur: 0.12, gain: 0.35 });
    this.tone(o, { freq: 900 + Math.random() * 100, dur: 0.25, gain: 0.05 });
  }

  whoosh(gain = 0.15) {
    if (!this.ok()) return;
    const o = this.out(null, gain, 0.05);
    this.noise(o, { dur: 0.22, gain: 0.6, freq: 400, freqEnd: 1800, q: 1.2, attack: 0.08 });
  }

  shatter(pos) {
    if (!this.ok()) return;
    const o = this.out(pos, 1, 0.6);
    for (let i = 0; i < 14; i++) this.tone(o, { freq: 2000 + Math.random() * 5000, start: Math.random() * 0.12, dur: 0.3 + Math.random() * 0.6, gain: 0.05 });
    this.noise(o, { dur: 0.5, gain: 0.6, type: 'highpass', freq: 2500, q: 0.5 });
    this.tone(o, { freq: 90, freqEnd: 40, dur: 0.4, gain: 0.6 });
    this.noise(o, { buffer: 'brown', dur: 0.6, gain: 0.5, type: 'lowpass', freq: 500 });
  }

  // ------------------------------------------------------------- dice
  clack(pos, strength = 1) {
    if (!this.ok()) return;
    const o = this.out(pos, Math.min(1, 0.3 + strength * 0.2), 0.3);
    this.noise(o, { dur: 0.04, gain: 0.7, freq: 2500 + Math.random() * 2000, q: 2.5 });
    this.tone(o, { type: 'triangle', freq: 700 + Math.random() * 500, dur: 0.06, gain: 0.25 });
  }

  slam(step = 0, big = false) {
    if (!this.ok()) return;
    const o = this.out(null, 1, 0.3);
    const f = 220 * Math.pow(2, step / 12);
    this.tone(o, { type: 'triangle', freq: f * 2, dur: 0.35, gain: 0.25 });
    this.tone(o, { type: 'sine', freq: f, dur: 0.5, gain: 0.3 });
    this.tone(o, { type: 'sine', freq: big ? 110 : 160, freqEnd: big ? 35 : 60, dur: big ? 0.6 : 0.25, gain: big ? 0.9 : 0.55 });
    this.noise(o, { dur: big ? 0.4 : 0.15, gain: big ? 0.6 : 0.35, type: 'lowpass', freq: big ? 900 : 2000 });
    if (big) this.tone(o, { type: 'sawtooth', freq: f * 1.5, dur: 0.6, gain: 0.08 });
  }

  perfect() {
    if (!this.ok()) return;
    const o = this.out(null, 0.9, 0.6);
    [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => this.tone(o, { type: 'triangle', freq: f, start: i * 0.06, dur: 1.2, gain: 0.16 }));
    this.noise(o, { dur: 1.2, gain: 0.3, type: 'highpass', freq: 6000 });
    this.tone(o, { freq: 80, freqEnd: 30, dur: 0.9, gain: 0.8 });
  }

  coins(n = 6) {
    if (!this.ok()) return;
    const o = this.out(null, 0.5, 0.2);
    for (let i = 0; i < n; i++) {
      const f = 2400 + Math.random() * 1400;
      this.tone(o, { type: 'triangle', freq: f, start: i * 0.05, dur: 0.18, gain: 0.12 });
      this.tone(o, { type: 'sine', freq: f * 1.5, start: i * 0.05 + 0.01, dur: 0.12, gain: 0.06 });
    }
  }

  ui(kind = 'click') {
    if (!this.ok()) return;
    const o = this.out(null, 0.35, 0.05);
    if (kind === 'click') this.tone(o, { type: 'triangle', freq: 880, dur: 0.06, gain: 0.25 });
    else if (kind === 'open') { this.tone(o, { freq: 520, dur: 0.12, gain: 0.2 }); this.tone(o, { freq: 780, start: 0.05, dur: 0.12, gain: 0.15 }); }
    else if (kind === 'close') { this.tone(o, { freq: 600, dur: 0.1, gain: 0.18 }); this.tone(o, { freq: 400, start: 0.04, dur: 0.12, gain: 0.15 }); }
    else if (kind === 'buy') { [660, 880, 1320].forEach((f, i) => this.tone(o, { type: 'triangle', freq: f, start: i * 0.07, dur: 0.25, gain: 0.25 })); }
    else if (kind === 'deny') { this.tone(o, { type: 'square', freq: 160, dur: 0.18, gain: 0.12 }); this.tone(o, { type: 'square', freq: 120, start: 0.09, dur: 0.2, gain: 0.12 }); }
  }

  // ------------------------------------------------------- environment
  drip(pos) {
    if (!this.ok()) return;
    const o = this.out(pos, 0.5, 0.75);
    const f = 900 + Math.random() * 900;
    this.tone(o, { freq: f, freqEnd: f * 0.45, dur: 0.09, gain: 0.35 });
    this.tone(o, { freq: f * 2.2, freqEnd: f, dur: 0.05, gain: 0.08, start: 0.01 });
  }

  pebble(pos, strength = 1) {
    if (!this.ok()) return;
    const o = this.out(pos, Math.min(0.7, 0.2 + strength * 0.1), 0.6);
    this.noise(o, { dur: 0.05, gain: 0.6, freq: 1800 + Math.random() * 1500, q: 3 });
    this.tone(o, { type: 'triangle', freq: 500 + Math.random() * 400, dur: 0.05, gain: 0.15 });
  }

  footstep(pos, k = 1) {
    if (!this.ok()) return;
    const o = this.out(null, 0.18 + k * 0.1, 0.25);
    this.noise(o, { buffer: 'brown', dur: 0.12, gain: 0.8, type: 'lowpass', freq: 380 + Math.random() * 120 });
    this.noise(o, { dur: 0.06, gain: 0.15, freq: 2600, q: 0.8, start: 0.01 });
  }

  startAmbience() {
    const ctx = this.ctx;
    // Cave wind: two layers of filtered noise with slow movement.
    const mk = (buf, freq, q, gain, lfoRate) => {
      const src = ctx.createBufferSource();
      src.buffer = this[buf];
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = gain;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = lfoRate;
      const lg = ctx.createGain();
      lg.gain.value = freq * 0.4;
      lfo.connect(lg).connect(f.frequency);
      const lfo2 = ctx.createOscillator();
      lfo2.frequency.value = lfoRate * 0.7;
      const lg2 = ctx.createGain();
      lg2.gain.value = gain * 0.6;
      lfo2.connect(lg2).connect(g.gain);
      src.connect(f).connect(g).connect(this.sfx);
      g.connect(this.reverbSend);
      src.start(); lfo.start(); lfo2.start();
      return g;
    };
    this.wind = [mk('pink', 320, 0.8, 0.05, 0.05), mk('brown', 120, 0.6, 0.09, 0.03)];
    this.crowd = null;
  }

  setWind(level) {
    if (!this.wind) return;
    const t = this.ctx.currentTime;
    this.wind[0].gain.setTargetAtTime(0.05 * level, t, 0.5);
    this.wind[1].gain.setTargetAtTime(0.09 * level, t, 0.5);
  }

  // ------------------------------------------------------------ music
  /** 'mine' | 'reveal' | 'race' | 'silent' */
  setMusic(mode) {
    if (!this.ctx || mode === this.mode) return;
    this.mode = mode;
    const t = this.ctx.currentTime;
    for (const n of this.musicNodes) {
      try { n.gain.gain.setTargetAtTime(0, t, 0.6); setTimeout(() => n.stop(), 3000); } catch (e) { /* already stopped */ }
    }
    this.musicNodes = [];
    if (mode === 'mine') this.musicNodes.push(this.pad());
    if (mode === 'race') this.musicNodes.push(this.raceLoop());
    if (mode === 'reveal') this.musicNodes.push(this.drone());
  }

  pad() {
    const ctx = this.ctx;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(0.11, ctx.currentTime, 2);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.5;
    gain.connect(lp).connect(this.music);
    const delay = ctx.createDelay(1.5);
    delay.delayTime.value = 0.6;
    const fb = ctx.createGain();
    fb.gain.value = 0.35;
    lp.connect(delay).connect(fb).connect(delay);
    delay.connect(this.music);
    const chords = [[57, 60, 64, 69], [53, 57, 60, 65], [48, 55, 60, 64], [55, 59, 62, 67], [52, 55, 59, 64]];
    let idx = 0, stopped = false;
    const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);
    const playChord = () => {
      if (stopped) return;
      const t = ctx.currentTime;
      for (const m of chords[idx % chords.length]) {
        for (const det of [-6, 6]) {
          const o = ctx.createOscillator();
          o.type = 'sawtooth';
          o.frequency.value = midi(m - 12);
          o.detune.value = det;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime(0.06, t + 2.5);
          g.gain.linearRampToValueAtTime(0, t + 8.5);
          o.connect(g).connect(gain);
          o.start(t); o.stop(t + 9);
        }
      }
      // Sparse plucks like distant water.
      for (let i = 0; i < 3; i++) {
        const m = chords[idx % chords.length][Math.floor(Math.random() * 4)] + 12;
        this.tone(gain, { type: 'sine', freq: midi(m), start: 1 + Math.random() * 5, dur: 2.5, gain: 0.12 });
      }
      idx++;
      this._padTimer = setTimeout(playChord, 7500);
    };
    playChord();
    return { gain, stop: () => { stopped = true; clearTimeout(this._padTimer); } };
  }

  drone() {
    const ctx = this.ctx;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(0.12, ctx.currentTime, 0.4);
    gain.connect(this.music);
    const oscs = [55, 82.5, 110.5].map((f) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth'; o.frequency.value = f;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 400;
      o.connect(lp).connect(gain);
      o.start();
      return o;
    });
    return { gain, stop: () => oscs.forEach((o) => o.stop()) };
  }

  raceLoop() {
    const ctx = this.ctx;
    const gain = ctx.createGain();
    gain.gain.value = 0.0;
    gain.gain.setTargetAtTime(0.2, ctx.currentTime, 0.5);
    gain.connect(this.music);
    const bpm = 146, step = 60 / bpm / 4;
    let n = 0, stopped = false;
    let next = ctx.currentTime + 0.1;
    const bass = [45, 45, 57, 45, 48, 45, 55, 43];
    const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);
    const sched = () => {
      if (stopped) return;
      while (next < ctx.currentTime + 0.25) {
        const s = n % 16;
        const st = next - ctx.currentTime;
        if (s % 4 === 0) { this.tone(gain, { freq: 150, freqEnd: 45, dur: 0.22, gain: 0.9, start: st }); }
        if (s % 4 === 2) this.noise(gain, { dur: 0.05, gain: 0.25, type: 'highpass', freq: 7000, start: st });
        if (s === 4 || s === 12) this.noise(gain, { dur: 0.16, gain: 0.45, freq: 1800, q: 0.6, start: st });
        if (s % 2 === 0) this.tone(gain, { type: 'sawtooth', freq: midi(bass[(n >> 3) % 8 === 7 ? 7 : Math.floor(s / 2)]), dur: step * 1.8, gain: 0.12, start: st, curve: 'lin' });
        if (s % 8 === 6) this.tone(gain, { type: 'square', freq: midi(69 + [0, 3, 7, 10][(n >> 4) % 4]), dur: step * 2, gain: 0.05, start: st });
        next += step;
        n++;
      }
      this._raceTimer = setTimeout(sched, 60);
    };
    sched();
    return { gain, stop: () => { stopped = true; clearTimeout(this._raceTimer); } };
  }

  // ----------------------------------------------------- reveal sounds
  chime(pitch = 0, gain = 0.3) {
    if (!this.ok()) return;
    const o = this.out(null, gain, 0.6);
    const f = 660 * Math.pow(2, pitch / 12);
    [1, 1.5, 2, 3].forEach((m, i) => this.tone(o, { type: 'sine', freq: f * m, start: i * 0.04, dur: 1.4 - i * 0.2, gain: 0.25 / (i + 1) }));
  }

  sparkle(n = 10, gain = 0.25) {
    if (!this.ok()) return;
    const o = this.out(null, gain, 0.6);
    for (let i = 0; i < n; i++) this.tone(o, { type: 'sine', freq: 2500 + Math.random() * 4000, start: i * 0.04 + Math.random() * 0.03, dur: 0.25, gain: 0.12 });
  }

  boom(gain = 1, low = 50) {
    if (!this.ok()) return;
    const o = this.out(null, gain, 0.7);
    this.tone(o, { freq: low * 2.4, freqEnd: low * 0.6, dur: 1.4, gain: 1 });
    this.noise(o, { buffer: 'brown', dur: 1.6, gain: 0.9, type: 'lowpass', freq: 300 });
    this.noise(o, { dur: 0.4, gain: 0.3, type: 'lowpass', freq: 3000 });
  }

  riser(dur = 2, gain = 0.4, from = 200, to = 2400) {
    if (!this.ok()) return;
    const o = this.out(null, gain, 0.4);
    this.noise(o, { dur, gain: 0.5, freq: from, freqEnd: to, q: 3, attack: dur * 0.9, type: 'bandpass' });
    this.tone(o, { type: 'sawtooth', freq: from / 2, freqEnd: to / 4, dur, gain: 0.08, attack: dur * 0.9, curve: 'lin' });
  }

  shockwave() {
    if (!this.ok()) return;
    const o = this.out(null, 0.9, 0.5);
    this.noise(o, { dur: 0.9, gain: 0.8, freq: 3000, freqEnd: 200, q: 0.7, type: 'lowpass' });
    this.tone(o, { freq: 70, freqEnd: 30, dur: 0.8, gain: 0.8 });
  }

  choir(rootMidi = 60, dur = 4, gain = 0.25) {
    if (!this.ok()) return;
    const o = this.out(null, gain, 0.8);
    const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);
    for (const m of [rootMidi, rootMidi + 4, rootMidi + 7, rootMidi + 12, rootMidi + 16]) {
      for (const det of [-9, 0, 9]) {
        const ctx = this.ctx;
        const t = ctx.currentTime;
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = midi(m);
        osc.detune.value = det;
        // Formant filters for an "aah" vowel.
        const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 800; f1.Q.value = 6;
        const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 1150; f2.Q.value = 8;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.25, t + dur * 0.3);
        g.gain.linearRampToValueAtTime(0, t + dur);
        osc.connect(f1).connect(g); osc.connect(f2).connect(g);
        g.connect(o);
        const vib = ctx.createOscillator(); vib.frequency.value = 5 + Math.random();
        const vg = ctx.createGain(); vg.gain.value = 6;
        vib.connect(vg).connect(osc.detune);
        osc.start(t); vib.start(t); osc.stop(t + dur + 0.1); vib.stop(t + dur + 0.1);
      }
    }
  }

  heartbeat(times = 3, interval = 0.9) {
    if (!this.ok()) return;
    const o = this.out(null, 1, 0.3);
    for (let i = 0; i < times; i++) {
      this.tone(o, { freq: 70, freqEnd: 40, dur: 0.18, gain: 1, start: i * interval });
      this.tone(o, { freq: 60, freqEnd: 35, dur: 0.2, gain: 0.8, start: i * interval + 0.22 });
    }
  }

  glitch(dur = 1, gain = 0.4) {
    if (!this.ok()) return;
    const o = this.out(null, gain, 0.2);
    for (let t = 0; t < dur; t += 0.06 + Math.random() * 0.08) {
      if (Math.random() < 0.5) this.tone(o, { type: 'square', freq: 80 + Math.random() * 2000, start: t, dur: 0.04 + Math.random() * 0.06, gain: 0.15, curve: 'lin' });
      else this.noise(o, { start: t, dur: 0.05, gain: 0.4, freq: 500 + Math.random() * 6000, q: 4 });
    }
  }

  rumble(dur = 2, gain = 0.6) {
    if (!this.ok()) return;
    const o = this.out(null, gain, 0.6);
    this.noise(o, { buffer: 'brown', dur, gain: 1, type: 'lowpass', freq: 140, attack: dur * 0.3 });
  }

  chains() {
    if (!this.ok()) return;
    const o = this.out(null, 0.6, 0.6);
    for (let i = 0; i < 18; i++) this.tone(o, { type: 'triangle', freq: 1200 + Math.random() * 2400, start: i * 0.03 + Math.random() * 0.05, dur: 0.15, gain: 0.12 });
    this.noise(o, { dur: 0.6, gain: 0.4, freq: 3000, q: 1 });
  }

  glassBreak() {
    if (!this.ok()) return;
    const o = this.out(null, 0.9, 0.6);
    for (let i = 0; i < 26; i++) this.tone(o, { freq: 3000 + Math.random() * 6000, start: Math.random() * 0.25, dur: 0.4 + Math.random() * 0.6, gain: 0.07 });
    this.noise(o, { dur: 0.7, gain: 0.7, type: 'highpass', freq: 3500 });
  }

  typeBlips(n = 20, dur = 2) {
    if (!this.ok()) return;
    const o = this.out(null, 0.25, 0.1);
    for (let i = 0; i < n; i++) this.tone(o, { type: 'square', freq: 1200 + Math.floor(Math.random() * 6) * 200, start: (i / n) * dur, dur: 0.03, gain: 0.2, curve: 'lin' });
  }

  roar(kind = 'big', pos = null, gain = 0.8) {
    if (!this.ok()) return;
    const o = this.out(pos, gain, 0.5);
    const base = { mouse: 1800, bat: 2600, mole: 300, fox: 900, salamander: 500, golem: 90, panther: 160, dragon: 110, big: 120 }[kind] || 300;
    if (base > 1500) {
      for (let i = 0; i < 3; i++) this.tone(o, { type: 'triangle', freq: base, freqEnd: base * 1.4, start: i * 0.09, dur: 0.07, gain: 0.3 });
      return;
    }
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(base, t);
    osc.frequency.linearRampToValueAtTime(base * 1.6, t + 0.3);
    osc.frequency.linearRampToValueAtTime(base * 0.8, t + 1.3);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 28;
    const lg = ctx.createGain(); lg.gain.value = base * 0.15;
    lfo.connect(lg).connect(osc.frequency);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = base * 6; f.Q.value = 2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.5, t + 0.15); g.gain.exponentialRampToValueAtTime(0.001, t + 1.5);
    osc.connect(f).connect(g).connect(o);
    osc.start(t); lfo.start(t); osc.stop(t + 1.6); lfo.stop(t + 1.6);
    this.noise(o, { buffer: 'pink', dur: 1.3, gain: 0.5, freq: base * 4, q: 1, attack: 0.15 });
  }

  petVoice(kind, pos) {
    if (!this.ok()) return;
    const o = this.out(pos, 0.35, 0.4);
    const v = { mouse: [2600, 3400], bat: [3800, 5200], mole: [500, 380], fox: [1000, 1500], salamander: [300, 220], golem: [120, 90], panther: [220, 160], dragon: [300, 520] }[kind] || [800, 1000];
    this.tone(o, { type: kind === 'golem' || kind === 'salamander' ? 'sawtooth' : 'triangle', freq: v[0], freqEnd: v[1], dur: 0.16, gain: 0.3 });
    if (kind === 'salamander' || kind === 'panther') this.noise(o, { dur: 0.3, gain: 0.25, freq: 3000, q: 0.8 });
  }

  // ------------------------------------------------------------- race
  setCrowd(level) {
    if (!this.ctx) return;
    if (!this.crowd && level > 0) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.pink; src.loop = true;
      const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.6;
      const g = this.ctx.createGain(); g.gain.value = 0;
      src.connect(f).connect(g).connect(this.sfx);
      g.connect(this.reverbSend);
      src.start();
      this.crowd = { src, g };
    }
    if (this.crowd) this.crowd.g.gain.setTargetAtTime(level * 0.35, this.ctx.currentTime, 0.3);
  }

  cheer() {
    if (!this.ok()) return;
    const o = this.out(null, 0.7, 0.6);
    this.noise(o, { buffer: 'pink', dur: 2.5, gain: 0.8, freq: 1200, q: 0.5, attack: 0.3 });
    for (let i = 0; i < 12; i++) this.tone(o, { type: 'sawtooth', freq: 300 + Math.random() * 500, freqEnd: 600 + Math.random() * 600, start: Math.random() * 0.8, dur: 0.6, gain: 0.03 });
  }

  countBeep(go = false) {
    if (!this.ok()) return;
    const o = this.out(null, 0.6, 0.3);
    this.tone(o, { type: 'square', freq: go ? 1320 : 660, dur: go ? 0.6 : 0.25, gain: 0.2 });
  }

  /** Continuous engine-like gallop/flap sound for the race. Returns a setter. */
  startGallop() {
    if (!this.ctx) return () => {};
    const ctx = this.ctx;
    const g = ctx.createGain(); g.gain.value = 0;
    g.connect(this.sfx);
    let rate = 0, stopped = false, next = ctx.currentTime;
    const tick = () => {
      if (stopped) return;
      while (rate > 0.05 && next < ctx.currentTime + 0.2) {
        const st = next - ctx.currentTime;
        this.noise(g, { buffer: 'brown', dur: 0.08, gain: 0.9, type: 'lowpass', freq: 300, start: st });
        next += 0.5 / (1 + rate * 3.5);
      }
      if (rate <= 0.05) next = ctx.currentTime;
      this._gallopTimer = setTimeout(tick, 50);
    };
    tick();
    const set = (r) => { rate = r; g.gain.setTargetAtTime(Math.min(0.5, r * 0.6), ctx.currentTime, 0.1); };
    set.stop = () => { stopped = true; g.gain.setTargetAtTime(0, ctx.currentTime, 0.1); };
    return set;
  }

  forge(i = 0) {
    if (!this.ok()) return;
    const o = this.out(null, 0.9, 0.6);
    const f = 1100 + i * 40;
    for (const [m, g] of [[1, 0.3], [2.76, 0.15], [5.4, 0.08]]) this.tone(o, { freq: f * m, dur: 1.1, gain: g });
    this.noise(o, { dur: 0.1, gain: 0.5, freq: 3000, q: 1 });
  }

  steam() {
    if (!this.ok()) return;
    const o = this.out(null, 0.5, 0.3);
    this.noise(o, { dur: 1.4, gain: 0.6, type: 'highpass', freq: 3000, attack: 0.05 });
  }
}

export const audio = new AudioEngine();
