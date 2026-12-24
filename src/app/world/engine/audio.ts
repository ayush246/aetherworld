import * as THREE from 'three';

type Wave = OscillatorType;

/** Procedural synthesized sound effects; no audio assets needed. */
export class Sfx {
  private ac: AudioContext | null = null;
  private master!: GainNode;
  private noiseBuf!: AudioBuffer;
  private readonly listener = new THREE.Vector3();
  private last = new Map<string, number>();
  muted = false;

  resume(): void {
    if (!this.ac) {
      this.ac = new AudioContext();
      this.master = this.ac.createGain();
      this.master.gain.value = 0.5;
      const comp = this.ac.createDynamicsCompressor();
      this.master.connect(comp).connect(this.ac.destination);
      const len = this.ac.sampleRate * 2;
      this.noiseBuf = this.ac.createBuffer(1, len, this.ac.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.startWind();
      this.startRain();
    }
    void this.ac.resume();
  }

  setListener(p: THREE.Vector3): void {
    this.listener.copy(p);
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.ac) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }

  dispose(): void {
    void this.ac?.close();
    this.ac = null;
  }

  private rainGain: GainNode | null = null;
  private windGain: GainNode | null = null;

  /** Weather bed: rain hiss (0…1) and wind strength (0…1). */
  setWeather(rain: number, wind: number): void {
    if (!this.ac || !this.rainGain || !this.windGain) return;
    const t = this.ac.currentTime;
    this.rainGain.gain.setTargetAtTime(rain * 0.09, t, 0.8);
    this.windGain.gain.setTargetAtTime(0.02 + wind * 0.06, t, 1.2);
  }

  private startRain(): void {
    const ac = this.ac!;
    const src = ac.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    src.playbackRate.value = 0.7;
    const hp = ac.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 900;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 7000;
    const g = ac.createGain();
    g.gain.value = 0;
    src.connect(hp).connect(lp).connect(g).connect(this.master);
    src.start();
    this.rainGain = g;
  }

  private startWind(): void {
    const ac = this.ac!;
    const src = ac.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = ac.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 400;
    const g = ac.createGain();
    g.gain.value = 0.035;
    const lfo = ac.createOscillator();
    lfo.frequency.value = 0.08;
    const lg = ac.createGain();
    lg.gain.value = 250;
    lfo.connect(lg).connect(f.frequency);
    src.connect(f).connect(g).connect(this.master);
    src.start();
    lfo.start();
    this.windGain = g;
  }

  private out(pos: THREE.Vector3 | undefined, vol: number): GainNode | null {
    if (!this.ac || this.muted) return null;
    const g = this.ac.createGain();
    let v = vol;
    if (pos) {
      const d = pos.distanceTo(this.listener);
      v *= 1 / (1 + d * d * 0.004);
      if (v < 0.01) return null;
    }
    g.gain.value = v;
    g.connect(this.master);
    return g;
  }

  private tone(dst: AudioNode, type: Wave, f0: number, f1: number, dur: number, vol = 1, delay = 0): void {
    const ac = this.ac!;
    const t = ac.currentTime + delay;
    const o = ac.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.02, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dst);
    o.onended = () => {
      o.disconnect();
      g.disconnect();
    };
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private noise(dst: AudioNode, type: BiquadFilterType, f0: number, f1: number, dur: number, vol = 1, q = 1, delay = 0): void {
    const ac = this.ac!;
    const t = ac.currentTime + delay;
    const src = ac.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ac.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.03, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(dst);
    src.onended = () => {
      src.disconnect();
      f.disconnect();
      g.disconnect();
    };
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.05);
  }

  play(name: string, pos?: THREE.Vector3, vol = 1): void {
    if (!this.ac) return;
    // Rate-limit identical sounds so rapid fire does not clip.
    const now = this.ac.currentTime;
    if ((this.last.get(name) ?? -1) > now - 0.04) return;
    this.last.set(name, now);
    const o = this.out(pos, vol);
    if (!o) return;
    // Let go of the sound's output once even the longest effect (thunder) has rung out.
    setTimeout(() => o.disconnect(), 7000);
    const r = 0.9 + Math.random() * 0.2;
    switch (name) {
      case 'fire':
        this.noise(o, 'lowpass', 2500, 300, 0.45, 0.8);
        this.tone(o, 'sine', 300 * r, 80, 0.35, 0.4);
        break;
      case 'explosion':
        this.noise(o, 'lowpass', 1400, 60, 1.1, 1.2);
        this.tone(o, 'sine', 90, 30, 0.8, 1);
        break;
      case 'bigboom':
        this.noise(o, 'lowpass', 900, 40, 2.2, 1.4);
        this.tone(o, 'sine', 70, 20, 1.6, 1.2);
        this.tone(o, 'triangle', 140, 30, 1, 0.4);
        break;
      case 'zap':
        this.tone(o, 'sawtooth', 1800 * r, 200, 0.22, 0.25);
        this.noise(o, 'highpass', 3000, 6000, 0.25, 0.5);
        break;
      case 'ice':
        this.tone(o, 'sine', 2400 * r, 900, 0.3, 0.3);
        this.noise(o, 'highpass', 5000, 2000, 0.35, 0.4);
        break;
      case 'psi':
        this.tone(o, 'sine', 500 * r, 1200, 0.25, 0.35);
        this.tone(o, 'triangle', 750 * r, 300, 0.3, 0.2);
        break;
      case 'shock':
        this.tone(o, 'sine', 160, 40, 0.7, 0.9);
        this.noise(o, 'bandpass', 600, 120, 0.7, 0.7, 2);
        break;
      case 'slash':
        this.noise(o, 'bandpass', 800 * r, 4000, 0.22, 0.8, 3);
        break;
      case 'arcane':
        this.tone(o, 'sine', 880 * r, 1760, 0.3, 0.25);
        this.tone(o, 'sine', 1320 * r, 660, 0.35, 0.15, 0.03);
        break;
      case 'laser':
        this.tone(o, 'square', 1400 * r, 300, 0.12, 0.12);
        this.noise(o, 'highpass', 4000, 4000, 0.08, 0.2);
        break;
      case 'beam':
        this.tone(o, 'sawtooth', 110, 55, 1.4, 0.4);
        this.noise(o, 'bandpass', 2000, 500, 1.4, 0.8, 1.5);
        break;
      case 'blink':
        this.tone(o, 'sine', 300, 2400, 0.25, 0.4);
        break;
      case 'summon':
        for (const [i, f] of [523, 659, 784, 1046].entries()) this.tone(o, 'triangle', f, f * 1.01, 0.6, 0.15, i * 0.05);
        this.noise(o, 'highpass', 2000, 8000, 0.6, 0.25);
        break;
      case 'dismiss':
        this.tone(o, 'triangle', 784, 300, 0.3, 0.15);
        break;
      case 'dark':
        this.tone(o, 'sawtooth', 70, 40, 0.9, 0.35);
        this.noise(o, 'lowpass', 500, 100, 0.9, 0.5);
        break;
      case 'hit':
        this.noise(o, 'lowpass', 1500, 200, 0.12, 0.6);
        break;
      case 'hurt':
        this.tone(o, 'square', 220, 110, 0.18, 0.2);
        break;
      case 'jump':
        this.noise(o, 'bandpass', 400, 1200, 0.18, 0.3, 2);
        break;
      case 'pickup':
        this.tone(o, 'sine', 900, 1800, 0.15, 0.2);
        break;
      case 'deploy':
        this.tone(o, 'square', 200, 400, 0.15, 0.2);
        this.tone(o, 'square', 400, 800, 0.15, 0.2, 0.12);
        break;
      case 'attune':
        for (const [i, f] of [392, 494, 587, 784, 988].entries()) this.tone(o, 'sine', f, f, 1.6, 0.18, i * 0.12);
        break;
      case 'thunder':
        // A crack, then a long rolling rumble.
        this.noise(o, 'highpass', 3000, 800, 0.25, 0.6);
        this.noise(o, 'lowpass', 600, 40, 3.5, 1.3, 1, 0.08);
        this.noise(o, 'lowpass', 300, 30, 4.5, 0.9, 1, 0.6);
        this.tone(o, 'sine', 55, 25, 2.5, 0.8, 0.1);
        break;
      case 'spawn':
        this.tone(o, 'sawtooth', 50, 120, 0.8, 0.3);
        this.noise(o, 'bandpass', 200, 1500, 0.8, 0.5, 4);
        break;
      default:
        this.tone(o, 'sine', 440, 440, 0.1, 0.2);
    }
  }
}
