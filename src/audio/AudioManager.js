// Procedural Web Audio Manager with 5 independent volume channels (Master, Engine, Effects, Music, Voice),
// startup spool, idle/thrust/AB roar, wind, gear hydraulics, runway touchdown, warning alarms, combat SFX, and clean pause muting.

export class AudioManager {
  constructor(initialVolumes) {
    this.ctx = null;
    this.ready = false;
    this.paused = false;
    this.muted = false;
    this.volumes = {
      master: 0.72,
      engine: 0.68,
      effects: 0.85,
      music: 0.42,
      voice: 0.80,
      ...(initialVolumes || {})
    };
    this.lastAlarm = 0;
    this.lastLock = 0;
    this.musicTimer = null;
  }

  unlock() {
    if (this.ready) {
      if (this.ctx && this.ctx.state === 'suspended' && !this.paused) {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.engineBus = this.ctx.createGain();
    this.fxBus = this.ctx.createGain();
    this.musicBus = this.ctx.createGain();
    this.voiceBus = this.ctx.createGain();

    this.engineBus.connect(this.masterGain);
    this.fxBus.connect(this.masterGain);
    this.musicBus.connect(this.masterGain);
    this.voiceBus.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);
    this.applyVolumes();

    // Reusable noise buffer
    const len = this.ctx.sampleRate * 2;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // Turbine whine
    this.turbineOsc = this.ctx.createOscillator();
    this.turbineOsc.type = 'sawtooth';
    this.turbineOsc.frequency.value = 160;
    this.turbineFilter = this.ctx.createBiquadFilter();
    this.turbineFilter.type = 'bandpass';
    this.turbineFilter.Q.value = 3.0;
    this.turbineGain = this.ctx.createGain();
    this.turbineGain.gain.value = 0;
    this.turbineOsc.connect(this.turbineFilter).connect(this.turbineGain).connect(this.engineBus);
    this.turbineOsc.start();

    // Exhaust / afterburner roar
    this.roarSrc = this.ctx.createBufferSource();
    this.roarSrc.buffer = this.noiseBuf;
    this.roarSrc.loop = true;
    this.roarFilter = this.ctx.createBiquadFilter();
    this.roarFilter.type = 'lowpass';
    this.roarGain = this.ctx.createGain();
    this.roarGain.gain.value = 0;
    this.roarSrc.connect(this.roarFilter).connect(this.roarGain).connect(this.engineBus);
    this.roarSrc.start();

    // Airflow wind / cockpit ambience
    this.windSrc = this.ctx.createBufferSource();
    this.windSrc.buffer = this.noiseBuf;
    this.windSrc.loop = true;
    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.Q.value = 0.85;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;
    this.windSrc.connect(this.windFilter).connect(this.windGain).connect(this.engineBus);
    this.windSrc.start();

    // Subtle atmospheric ambient pad music loop
    this.startAmbientPad();
    this.ready = true;
  }

  startAmbientPad() {
    if (!this.ctx) return;
    const notes = [110, 130.81, 146.83, 164.81, 196.0];
    let step = 0;
    const playChord = () => {
      if (!this.ctx || this.paused || this.muted || this.volumes.music <= 0.01) return;
      const t = this.ctx.currentTime;
      const f = notes[step % notes.length];
      step++;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = f;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 340;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.09, t + 1.4);
      g.gain.exponentialRampToValueAtTime(0.001, t + 5.2);
      osc.connect(filter).connect(g).connect(this.musicBus);
      osc.start(t);
      osc.stop(t + 5.4);
    };
    playChord();
    this.musicTimer = setInterval(playChord, 4800);
  }

  applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const active = !this.muted && !this.paused;
    this.masterGain.gain.setTargetAtTime(active ? this.volumes.master : 0, t, 0.05);
    this.engineBus.gain.setTargetAtTime(this.volumes.engine, t, 0.05);
    this.fxBus.gain.setTargetAtTime(this.volumes.effects, t, 0.05);
    this.musicBus.gain.setTargetAtTime(this.volumes.music, t, 0.05);
    this.voiceBus.gain.setTargetAtTime(this.volumes.voice, t, 0.05);
  }

  setVolume(channel, val) {
    if (channel in this.volumes) {
      this.volumes[channel] = Math.max(0, Math.min(1, val));
      this.applyVolumes();
    }
  }

  setPaused(p) {
    this.paused = p;
    this.applyVolumes();
  }

  setMuted(m) {
    this.muted = m;
    this.applyVolumes();
  }

  updateEngine(throttle, afterburner, mach, active) {
    if (!this.ready || !this.ctx) return;
    const t = this.ctx.currentTime;
    const scale = active && !this.paused && !this.muted ? 1.0 : 0.06;
    const ab = afterburner ? 1.0 : 0.0;

    this.turbineOsc.frequency.setTargetAtTime(125 + throttle * 280 + mach * 85, t, 0.08);
    this.turbineFilter.frequency.setTargetAtTime(480 + throttle * 1150, t, 0.08);
    this.turbineGain.gain.setTargetAtTime((0.03 + throttle * 0.065) * scale, t, 0.08);

    this.roarFilter.frequency.setTargetAtTime(160 + throttle * 360 + ab * 650, t, 0.08);
    this.roarGain.gain.setTargetAtTime((0.08 + throttle * 0.25 + ab * 0.28) * scale, t, 0.08);

    this.windFilter.frequency.setTargetAtTime(620 + mach * 1350, t, 0.09);
    this.windGain.gain.setTargetAtTime(Math.min(0.18, mach * 0.1) * scale, t, 0.09);
  }

  playTone(freq, dur, type = 'sine', bus = this.fxBus, vol = 0.22) {
    if (!this.ready || !this.ctx || this.paused || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g).connect(bus);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  playNoiseBurst(filterFreq, endFreq, dur, vol = 0.45, type = 'lowpass') {
    if (!this.ready || !this.ctx || this.paused || this.muted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(filterFreq, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.01, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(this.fxBus);
    src.start(t);
    src.stop(t + dur + 0.05);
  }

  playStartup() {
    if (!this.ready || !this.ctx) return;
    this.playTone(180, 1.1, 'sawtooth', this.engineBus, 0.08);
    setTimeout(() => this.playTone(340, 0.7, 'triangle', this.engineBus, 0.08), 350);
  }

  playCannon() {
    this.playTone(145 + Math.random() * 25, 0.06, 'sawtooth', this.fxBus, 0.14);
  }

  playMissile() {
    this.playNoiseBurst(1850, 420, 0.68, 0.42, 'bandpass');
  }

  playSonicBoom() {
    this.playNoiseBurst(1500, 80, 0.75, 0.78, 'lowpass');
  }

  playExplosion(dist = 150) {
    const scale = Math.min(1, Math.max(0.15, 320 / Math.max(60, dist)));
    this.playNoiseBurst(860, 50, 1.25, 0.78 * scale, 'lowpass');
  }

  playGearToggle() {
    this.playNoiseBurst(620, 280, 0.42, 0.22, 'bandpass');
  }

  playTouchdown() {
    this.playNoiseBurst(1100, 320, 0.24, 0.34, 'bandpass');
  }

  playVictory() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
      setTimeout(() => this.playTone(f, 0.45, 'triangle', this.voiceBus, 0.18), idx * 140);
    });
  }

  playThunder() {
    this.playNoiseBurst(340, 42, 2.2, 0.62, 'lowpass');
  }

  playWarning(kind) {
    const now = performance.now();
    if (now - this.lastAlarm < 680) return;
    this.lastAlarm = now;
    if (kind === 'MISSILE') {
      this.playTone(1580, 0.12, 'square', this.voiceBus, 0.14);
    } else if (kind === 'TERRAIN' || kind === 'PULL_UP') {
      this.playTone(980, 0.18, 'sawtooth', this.voiceBus, 0.16);
    } else if (kind === 'STALL') {
      this.playTone(540, 0.24, 'triangle', this.voiceBus, 0.15);
    } else {
      this.playTone(760, 0.12, 'sine', this.voiceBus, 0.1);
    }
  }

  playLock(locked) {
    const now = performance.now();
    if (now - this.lastLock < (locked ? 190 : 480)) return;
    this.lastLock = now;
    this.playTone(locked ? 1320 : 880, 0.08, 'sine', this.voiceBus, 0.075);
  }
}
