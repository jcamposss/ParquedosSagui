// Ambiente sonoro procedural (Web Audio): vento, pássaros, saguis, córrego, trânsito, chuva e passos.
export class Ambience {
  constructor() { this.ctx = null; }
  start() {
    if (this.ctx) return;
    const C = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
    const noise = C.createBuffer(1, C.sampleRate * 2, C.sampleRate);
    const d = noise.getChannelData(0); let b = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = (b + 0.02 * w) / 1.02; d[i] = b * 3.5; }
    const white = C.createBuffer(1, C.sampleRate * 2, C.sampleRate);
    const wd = white.getChannelData(0); for (let i = 0; i < wd.length; i++) wd[i] = Math.random() * 2 - 1;
    this.master = C.createGain(); this.master.gain.value = 0.7; this.master.connect(C.destination);
    const loop = (buf, freq, type, q = 0.7) => {
      const s = C.createBufferSource(); s.buffer = buf; s.loop = true;
      const f = C.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = C.createGain(); g.gain.value = 0;
      s.connect(f); f.connect(g); g.connect(this.master); s.start();
      return { g, f };
    };
    this.wind = loop(noise, 500, 'lowpass');
    this.water = loop(white, 1800, 'bandpass', 0.6);
    this.traffic = loop(noise, 260, 'lowpass');
    this.rain = loop(white, 5000, 'highpass');
    this.white = white;
    this.nextBird = 0; this.nextStep = 0;
  }
  chirp(freq, dur, vol = 0.05, kind = 'bird') {
    const C = this.ctx; if (!C) return;
    const t = C.currentTime;
    const o = C.createOscillator(); const g = C.createGain();
    o.type = 'sine';
    if (kind === 'sagui') {
      // assobio agudo e trinado, característico dos saguis
      o.frequency.setValueAtTime(freq, t);
      for (let k = 0; k < 6; k++) o.frequency.linearRampToValueAtTime(freq * (k % 2 ? 1.12 : 0.96), t + (k + 1) * dur / 6);
    } else {
      o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(freq * (1.3 + Math.random() * 0.6), t + dur * 0.5);
      o.frequency.exponentialRampToValueAtTime(freq * 0.9, t + dur);
    }
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.05);
  }
  step(vol = 0.04) {
    const C = this.ctx; if (!C) return;
    const s = C.createBufferSource(); s.buffer = this.white;
    const f = C.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900 + Math.random() * 400; f.Q.value = 1.2;
    const g = C.createGain(); const t = C.currentTime;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t, Math.random()); s.stop(t + 0.1);
  }
  update(dt, st) {
    if (!this.ctx) return;
    const k = Math.min(1, dt * 2);
    const set = (n, v) => { n.g.gain.value += (v - n.g.gain.value) * k; };
    set(this.wind, 0.05 + st.height * 0.004 + st.rain * 0.05);
    set(this.water, Math.max(0, 1 - st.dWater / 25) * 0.035);
    set(this.traffic, Math.max(0, 1 - st.dRoad / 140) ** 2 * 0.5);
    set(this.rain, st.rain * 0.12);
    this.nextBird -= dt;
    if (this.nextBird <= 0 && st.night < 0.6 && st.rain < 0.5) {
      this.nextBird = 0.4 + Math.random() * 2.2;
      const f = 2200 + Math.random() * 2600;
      const n = 1 + Math.floor(Math.random() * 4);
      for (let i = 0; i < n; i++) setTimeout(() => this.chirp(f * (0.9 + Math.random() * 0.2), 0.08 + Math.random() * 0.1, 0.015 + Math.random() * 0.02), i * 120);
    }
    for (const c of st.saguiCalls || []) if (Math.random() < 0.5) {
      const vol = Math.max(0, 1 - c.dist / 30) * 0.05; if (vol > 0.002) this.chirp(6500 + Math.random() * 1500, 0.35, vol, 'sagui');
    }
    if (st.speed > 0.5 && st.onGround && !st.biking) {
      this.nextStep -= dt * st.speed;
      if (this.nextStep <= 0) { this.nextStep = 1.25; this.step(0.03 + st.speed * 0.006); }
    }
  }
}
