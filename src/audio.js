// Procedural Web Audio engine: jet turbine, afterburner rumble, sonic boom, Vulcan cannon, missiles, radar lock, explosions

export class FlightAudio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.ready = false;
    this.lastLockBeep = 0;
  }

  unlock() {
    if (this.ready) {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.enabled ? 0.36 : 0.0;
    this.master.connect(this.ctx.destination);

    // Reusable noise buffer
    const len = this.ctx.sampleRate * 2;
    this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    // Turbine whine oscillator
    this.turbineOsc = this.ctx.createOscillator();
    this.turbineOsc.type = 'sawtooth';
    this.turbineOsc.frequency.value = 185;

    this.turbineFilter = this.ctx.createBiquadFilter();
    this.turbineFilter.type = 'bandpass';
    this.turbineFilter.frequency.value = 720;
    this.turbineFilter.Q.value = 3.2;

    this.turbineGain = this.ctx.createGain();
    this.turbineGain.gain.value = 0.0;

    this.turbineOsc.connect(this.turbineFilter);
    this.turbineFilter.connect(this.turbineGain);
    this.turbineGain.connect(this.master);
    this.turbineOsc.start();

    // Jet exhaust / afterburner roar
    this.roarSrc = this.ctx.createBufferSource();
    this.roarSrc.buffer = this.noiseBuffer;
    this.roarSrc.loop = true;

    this.roarFilter = this.ctx.createBiquadFilter();
    this.roarFilter.type = 'lowpass';
    this.roarFilter.frequency.value = 260;

    this.roarGain = this.ctx.createGain();
    this.roarGain.gain.value = 0.0;

    this.roarSrc.connect(this.roarFilter);
    this.roarFilter.connect(this.roarGain);
    this.roarGain.connect(this.master);
    this.roarSrc.start();

    // High-speed airflow hiss
    this.windSrc = this.ctx.createBufferSource();
    this.windSrc.buffer = this.noiseBuffer;
    this.windSrc.loop = true;

    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 1100;
    this.windFilter.Q.value = 0.9;

    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0.0;

    this.windSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    this.windSrc.start();

    this.ready = true;
  }

  setEnabled(on) {
    this.enabled = on;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(on ? 0.36 : 0.0, this.ctx.currentTime, 0.05);
    }
  }

  updateEngine(throttle, mach, active) {
    if (!this.ready || !this.ctx) return;
    const t = this.ctx.currentTime;
    const gainScale = active && this.enabled ? 1.0 : 0.08;

    const ab = Math.max(0, (throttle - 0.78) / 0.22);
    this.turbineOsc.frequency.setTargetAtTime(140 + throttle * 310 + mach * 85, t, 0.08);
    this.turbineFilter.frequency.setTargetAtTime(520 + throttle * 1100, t, 0.08);
    this.turbineGain.gain.setTargetAtTime((0.025 + throttle * 0.05) * gainScale, t, 0.08);

    this.roarFilter.frequency.setTargetAtTime(180 + throttle * 340 + ab * 620, t, 0.09);
    this.roarGain.gain.setTargetAtTime((0.12 + throttle * 0.24 + ab * 0.26) * gainScale, t, 0.09);

    this.windFilter.frequency.setTargetAtTime(650 + mach * 1250, t, 0.1);
    this.windGain.gain.setTargetAtTime(Math.min(0.16, mach * 0.09) * gainScale, t, 0.1);
  }

  playSonicBoom() {
    if (!this.ready || !this.enabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1400, t);
    filter.frequency.exponentialRampToValueAtTime(85, t + 0.55);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.01, t);
    g.gain.linearRampToValueAtTime(0.85, t + 0.018);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.85);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    src.start(t);
    src.stop(t + 0.9);
  }

  playCannonPulse() {
    if (!this.ready || !this.enabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(150 + Math.random() * 25, t);
    osc.frequency.exponentialRampToValueAtTime(52, t + 0.055);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.16, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);

    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.065);
  }

  playMissileLaunch() {
    if (!this.ready || !this.enabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1800, t);
    filter.frequency.exponentialRampToValueAtTime(420, t + 0.65);
    filter.Q.value = 1.4;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.01, t);
    g.gain.linearRampToValueAtTime(0.45, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    src.start(t);
    src.stop(t + 0.75);
  }

  playFlare() {
    if (!this.ready || !this.enabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 2400;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.28, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    src.start(t);
    src.stop(t + 0.25);
  }

  playExplosion(distance = 100) {
    if (!this.ready || !this.enabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    const vol = Math.min(1.0, Math.max(0.18, 280 / Math.max(60, distance)));

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(920, t);
    filter.frequency.exponentialRampToValueAtTime(55, t + 1.15);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.01, t);
    g.gain.linearRampToValueAtTime(0.85 * vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.25);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    src.start(t);
    src.stop(t + 1.3);
  }

  playLockBeep(locked) {
    if (!this.ready || !this.enabled || !this.ctx) return;
    const now = performance.now();
    const minInterval = locked ? 180 : 460;
    if (now - this.lastLockBeep < minInterval) return;
    this.lastLockBeep = now;

    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = locked ? 1320 : 880;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.065, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.09);
  }
}
