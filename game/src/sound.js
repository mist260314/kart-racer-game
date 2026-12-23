// GRIDDLE GP — procedural WebAudio. No samples, no network: engine
// putter tracks speed, drift sizzle rises with the tier, items pop,
// peppers whistle, the countdown beeps and SIZZLE! gets a little
// diner-bell arpeggio. Everything is created lazily on first input so
// autoplay policies never block the race.

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineOsc = null;
    this.engineGain = null;
    this.sizzleGain = null;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
    // Engine: two detuned saws through a lowpass, pitch follows speed.
    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc2 = this.ctx.createOscillator();
    this.engineOsc2.type = 'square';
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 720;
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc.connect(filter);
    this.engineOsc2.connect(filter);
    filter.connect(this.engineGain);
    this.engineGain.connect(this.master);
    this.engineOsc.start();
    this.engineOsc2.start();
    // Drift sizzle: filtered noise, gain follows drift tier.
    const noiseLen = this.ctx.sampleRate;
    const buffer = this.ctx.createBuffer(1, noiseLen, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < noiseLen; i += 1) data[i] = Math.random() * 2 - 1;
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    const band = this.ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 3400;
    band.Q.value = 0.7;
    this.sizzleGain = this.ctx.createGain();
    this.sizzleGain.gain.value = 0;
    noise.connect(band);
    band.connect(this.sizzleGain);
    this.sizzleGain.connect(this.master);
    noise.start();
    return true;
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }

  updateEngine(speed, boosting, drifting, tier) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = 55 + speed * 3.1 + (boosting ? 38 : 0);
    this.engineOsc.frequency.setTargetAtTime(rpm, t, 0.06);
    this.engineOsc2.frequency.setTargetAtTime(rpm * 0.5 + 2, t, 0.06);
    this.engineGain.gain.setTargetAtTime(speed > 0.5 ? 0.045 : 0.012, t, 0.09);
    this.sizzleGain.gain.setTargetAtTime(drifting ? 0.028 + tier * 0.022 : 0, t, 0.05);
  }

  tone(freq, dur, type = 'sine', vol = 0.16, slideTo = null, delay = 0) {
    if (!this.ensure()) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  countdown(final) {
    if (final) {
      [880, 1174, 1568].forEach((f, i) => this.tone(f, 0.34, 'triangle', 0.2, null, i * 0.09));
    } else {
      this.tone(440, 0.16, 'triangle', 0.18);
    }
  }

  pickup() { this.tone(660, 0.12, 'triangle', 0.16, 990); }
  item() { this.tone(520, 0.18, 'square', 0.1, 1040); }
  boost(tier) { this.tone(300 + tier * 120, 0.42, 'sawtooth', 0.13, 900 + tier * 260); }
  pad() { this.tone(740, 0.2, 'triangle', 0.15, 1480); }
  spin() { this.tone(720, 0.5, 'sine', 0.17, 140); }
  pop() { this.tone(180, 0.24, 'sine', 0.26, 60); }
  pepper() { this.tone(1500, 0.34, 'sine', 0.11, 2400); }
  lap(final) {
    this.tone(final ? 1046 : 784, 0.22, 'triangle', 0.18);
    this.tone(final ? 1568 : 1046, 0.3, 'triangle', 0.18, null, 0.13);
  }
  finish(win) {
    const notes = win ? [523, 659, 784, 1046, 1318] : [392, 370, 349, 311];
    notes.forEach((f, i) => this.tone(f, 0.36, 'triangle', 0.19, null, i * 0.14));
  }
  click() { this.tone(880, 0.07, 'triangle', 0.1); }
}
