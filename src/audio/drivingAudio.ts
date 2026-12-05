// Procedural Web Audio API synthesizer for engine sound and driving FX (zero external audio files)

class DrivingAudioEngine {
  private ctx: AudioContext | null = null;
  private oscPrimary: OscillatorNode | null = null;
  private oscHarmonic: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private muted = false;
  private initialized = false;

  public init() {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.45;
    this.masterGain.connect(this.ctx.destination);

    // Continuous engine oscillators
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 180;
    this.engineFilter.Q.value = 2.4;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.0;

    this.oscPrimary = this.ctx.createOscillator();
    this.oscPrimary.type = 'sawtooth';
    this.oscPrimary.frequency.value = 55;

    this.oscHarmonic = this.ctx.createOscillator();
    this.oscHarmonic.type = 'triangle';
    this.oscHarmonic.frequency.value = 110;

    this.oscPrimary.connect(this.engineFilter);
    this.oscHarmonic.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);

    this.oscPrimary.start();
    this.oscHarmonic.start();
    this.initialized = true;
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.45, this.ctx.currentTime, 0.04);
    }
  }

  public updateEngine(speedKmh: number, throttle: boolean, boostActive: boolean, active: boolean) {
    if (!this.initialized || !this.ctx || !this.oscPrimary || !this.oscHarmonic || !this.engineFilter || !this.engineGain) {
      return;
    }
    const now = this.ctx.currentTime;
    if (!active) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    // Simulate 6-speed gear cadence for realistic RPM rises
    const normSpeed = Math.min(speedKmh / 240, 1);
    const gearBand = (normSpeed * 5.2) % 1;
    const baseFreq = 46 + normSpeed * 85 + gearBand * 36 + (boostActive ? 28 : 0);

    this.oscPrimary.frequency.setTargetAtTime(baseFreq, now, 0.05);
    this.oscHarmonic.frequency.setTargetAtTime(baseFreq * 1.98, now, 0.05);

    const filterCutoff = 160 + normSpeed * 540 + (throttle ? 240 : 0) + (boostActive ? 420 : 0);
    this.engineFilter.frequency.setTargetAtTime(filterCutoff, now, 0.06);

    const targetGain = 0.07 + (throttle ? 0.07 : 0.02) + (boostActive ? 0.06 : 0);
    this.engineGain.gain.setTargetAtTime(targetGain, now, 0.06);
  }

  public playPickup() {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.045);
      gain.gain.setValueAtTime(0.001, now + idx * 0.045);
      gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.045 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.045 + 0.22);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + idx * 0.045);
      osc.stop(now + idx * 0.045 + 0.24);
    });
  }

  public playNearMiss() {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.18);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  private getNoiseBuffer(): AudioBuffer | null {
    if (!this.ctx) return null;
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * 0.7);
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  public playCollision(intensity = 1) {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const level = Math.min(1.3, Math.max(0.4, intensity));

    // 1. Deep chassis impact thud
    const subOsc = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    subOsc.type = 'triangle';
    subOsc.frequency.setValueAtTime(135, now);
    subOsc.frequency.exponentialRampToValueAtTime(26, now + 0.28);
    subGain.gain.setValueAtTime(0.42 * level, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    subOsc.connect(subGain);
    subGain.connect(this.masterGain);
    subOsc.start(now);
    subOsc.stop(now + 0.34);

    // 2. Metallic crunch + glass/debris noise burst
    const noiseBuf = this.getNoiseBuffer();
    if (noiseBuf) {
      const crunchSrc = this.ctx.createBufferSource();
      crunchSrc.buffer = noiseBuf;
      const crunchFilter = this.ctx.createBiquadFilter();
      crunchFilter.type = 'bandpass';
      crunchFilter.frequency.setValueAtTime(1650, now);
      crunchFilter.frequency.exponentialRampToValueAtTime(340, now + 0.36);
      crunchFilter.Q.value = 1.1;

      const crunchGain = this.ctx.createGain();
      crunchGain.gain.setValueAtTime(0.38 * level, now);
      crunchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);

      crunchSrc.connect(crunchFilter);
      crunchFilter.connect(crunchGain);
      crunchGain.connect(this.masterGain);
      crunchSrc.start(now);
      crunchSrc.stop(now + 0.4);

      // 3. Brief tire skid screech during spinout
      const skidSrc = this.ctx.createBufferSource();
      skidSrc.buffer = noiseBuf;
      const skidFilter = this.ctx.createBiquadFilter();
      skidFilter.type = 'bandpass';
      skidFilter.frequency.setValueAtTime(980, now + 0.04);
      skidFilter.frequency.exponentialRampToValueAtTime(620, now + 0.48);
      skidFilter.Q.value = 6.5;

      const skidGain = this.ctx.createGain();
      skidGain.gain.setValueAtTime(0.001, now);
      skidGain.gain.linearRampToValueAtTime(0.14 * level, now + 0.08);
      skidGain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);

      skidSrc.connect(skidFilter);
      skidFilter.connect(skidGain);
      skidGain.connect(this.masterGain);
      skidSrc.start(now + 0.03);
      skidSrc.stop(now + 0.52);
    }
  }

  public playScrape() {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const noiseBuf = this.getNoiseBuffer();
    if (!noiseBuf) return;

    const src = this.ctx.createBufferSource();
    src.buffer = noiseBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1150, now);
    filter.Q.value = 2.2;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.15);
  }

  public playStageComplete() {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const chord = [523.25, 659.25, 783.99, 1046.5];
    chord.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.08;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.exponentialRampToValueAtTime(0.2, t + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.6);
    });
  }

  public dispose() {
    try {
      this.oscPrimary?.stop();
      this.oscHarmonic?.stop();
      void this.ctx?.close();
    } catch {
      // ignore teardown errors
    }
    this.initialized = false;
    this.ctx = null;
  }
}

export const drivingAudio = new DrivingAudioEngine();
