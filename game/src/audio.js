// SENJA GP — fully synthesised audio (WebAudio, no assets): engine pitch
// follows speed, drift hiss, item jingles, countdown beeps and a small
// per-biome bass/arp loop. Starts only after a user gesture; M mutes.

export class GameAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.musicTimer = null;
    this.step = 0;
  }

  ensure() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5;
    this.master.connect(this.ctx.destination);
    // Engine: two detuned saws through a lowpass, pitch set per frame.
    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc2 = this.ctx.createOscillator();
    this.engineOsc2.type = 'square';
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 700;
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.master);
    this.engineOsc.start();
    this.engineOsc2.start();
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.5;
  }

  engine(speedRatio, racing, drifting) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const freq = 55 + speedRatio * 165 + (drifting ? 18 : 0);
    this.engineOsc.frequency.setTargetAtTime(freq, t, 0.05);
    this.engineOsc2.frequency.setTargetAtTime(freq * 1.5 + 3, t, 0.05);
    this.engineFilter.frequency.setTargetAtTime(500 + speedRatio * 1500, t, 0.08);
    this.engineGain.gain.setTargetAtTime(racing ? 0.055 : 0, t, 0.12);
  }

  tone(freq, dur = 0.14, type = 'sine', gain = 0.16, when = 0, slideTo = null) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + dur + 0.02);
  }

  noise(dur = 0.25, gain = 0.12, freq = 1200) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass'; filter.frequency.value = freq;
    const g = this.ctx.createGain(); g.gain.value = gain;
    src.connect(filter); filter.connect(g); g.connect(this.master);
    src.start(t);
  }

  event(type) {
    if (!this.ctx) return;
    switch (type) {
      case 'countBeep': this.tone(440, 0.16, 'square', 0.12); break;
      case 'go': this.tone(880, 0.42, 'square', 0.16); break;
      case 'rocketStart': this.tone(520, 0.5, 'sawtooth', 0.14, 0, 1320); this.noise(0.4, 0.08, 900); break;
      case 'bogged': this.tone(220, 0.5, 'sawtooth', 0.13, 0, 90); break;
      case 'coin': this.tone(1320, 0.09, 'sine', 0.11); this.tone(1760, 0.14, 'sine', 0.10, 0.06); break;
      case 'itemBox': this.tone(760, 0.10, 'triangle', 0.13); break;
      case 'itemGet': [660, 880, 1100].forEach((f, i) => this.tone(f, 0.13, 'triangle', 0.13, i * 0.08)); break;
      case 'boost': case 'pad': this.noise(0.45, 0.13, 700); this.tone(340, 0.45, 'sawtooth', 0.08, 0, 980); break;
      case 'driftBoost': this.noise(0.5, 0.15, 1000); this.tone(440, 0.5, 'sawtooth', 0.10, 0, 1400); break;
      case 'slipstream': this.noise(0.55, 0.10, 1600); break;
      case 'hit': this.noise(0.35, 0.20, 420); this.tone(180, 0.4, 'square', 0.14, 0, 70); break;
      case 'shieldBlock': this.tone(990, 0.2, 'sine', 0.15); break;
      case 'shield': this.tone(620, 0.3, 'sine', 0.12, 0, 930); break;
      case 'star': [880, 1108, 1318, 1760].forEach((f, i) => this.tone(f, 0.16, 'square', 0.08, i * 0.09)); break;
      case 'rocket': this.noise(0.6, 0.12, 1800); break;
      case 'drop': this.tone(500, 0.16, 'sine', 0.10, 0, 260); break;
      case 'rain': this.noise(0.9, 0.08, 2600); break;
      case 'magnet': this.tone(392, 0.35, 'triangle', 0.12, 0, 784); break;
      case 'wings': this.tone(587, 0.5, 'triangle', 0.12, 0, 1174); break;
      case 'trick': [784, 1046].forEach((f, i) => this.tone(f, 0.14, 'triangle', 0.12, i * 0.09)); break;
      case 'air': this.noise(0.3, 0.06, 1200); break;
      case 'lap': this.tone(784, 0.16, 'square', 0.10); this.tone(1046, 0.22, 'square', 0.10, 0.14); break;
      case 'finalLap': [659, 784, 1046].forEach((f, i) => this.tone(f, 0.18, 'square', 0.11, i * 0.13)); break;
      case 'finish': [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, 0.34, 'triangle', 0.15, i * 0.16)); break;
    }
  }

  // Tiny loop: bass line + pentatonic arp, tempo/scale per biome.
  startMusic(biomeId) {
    if (!this.ctx) return;
    this.stopMusic();
    const scales = {
      pantai: { tempo: 132, root: 196.0, notes: [0, 2, 4, 7, 9, 12, 9, 7] },
      neon: { tempo: 142, root: 174.6, notes: [0, 3, 5, 7, 10, 12, 10, 7] },
      kabut: { tempo: 112, root: 164.8, notes: [0, 2, 3, 7, 9, 12, 9, 7] },
      pasar: { tempo: 126, root: 185.0, notes: [0, 2, 5, 7, 9, 12, 9, 5] },
    };
    const cfg = scales[biomeId] || scales.pantai;
    const stepMs = 60000 / cfg.tempo / 2;
    this.step = 0;
    this.musicTimer = setInterval(() => {
      if (!this.ctx || this.muted) return;
      const i = this.step++;
      const semi = cfg.notes[i % cfg.notes.length];
      const freq = cfg.root * 2 * Math.pow(2, semi / 12);
      this.tone(freq, 0.16, 'triangle', 0.045);
      if (i % 4 === 0) this.tone(cfg.root / 2, 0.42, 'sine', 0.11);
      if (i % 8 === 4) this.tone(cfg.root * 0.75, 0.42, 'sine', 0.09);
      if (i % 2 === 1) this.noise(0.04, 0.018, 6000);
    }, stepMs);
  }

  stopMusic() {
    if (this.musicTimer) clearInterval(this.musicTimer);
    this.musicTimer = null;
  }
}
