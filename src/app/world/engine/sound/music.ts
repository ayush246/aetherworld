/**
 * Generative ambient music (Tone.js). Each realm has its own key and mode; a slow pad
 * drifts through chords, a soft bell picks out notes above it and a low drone holds the
 * floor. Daylight opens the filter and lifts the register; night makes it sparse and low.
 * When a rift is open in the realm you are watching, a pulsing bass and darker chords
 * creep in. Tone.js loads lazily after the universe starts; the M key mutes it with the
 * rest of the sound.
 */
import type * as ToneNS from 'tone';

type Tone = typeof ToneNS;

/** Root (MIDI note) and scale (semitones) per realm. */
const KEYS: Record<string, { root: number; scale: number[] }> = {
  void: { root: 48, scale: [0, 3, 5, 7, 10] },
  nexus: { root: 48, scale: [0, 2, 4, 6, 7, 9, 11] }, // C lydian
  ember: { root: 50, scale: [0, 1, 3, 5, 7, 8, 10] }, // D phrygian
  mind: { root: 52, scale: [0, 2, 3, 5, 7, 9, 10] }, // E dorian
  arcane: { root: 53, scale: [0, 2, 4, 6, 7, 9, 11] }, // F lydian
  forge: { root: 45, scale: [0, 2, 3, 5, 7, 8, 10] }, // A aeolian
  umbra: { root: 47, scale: [0, 1, 3, 5, 6, 8, 10] }, // B locrian
  citadel: { root: 55, scale: [0, 2, 4, 5, 7, 9, 11] }, // G ionian
  mirage: { root: 50, scale: [0, 1, 4, 5, 7, 8, 10] }, // D phrygian dominant
  circuit: { root: 52, scale: [0, 3, 5, 7, 10] }, // E minor pentatonic
  shatter: { root: 57, scale: [0, 2, 4, 6, 7, 9, 11] }, // A lydian
  wild: { root: 55, scale: [0, 2, 4, 5, 7, 9, 10] }, // G mixolydian
  abyss: { root: 46, scale: [0, 2, 3, 5, 7, 8, 10] }, // B flat aeolian
  aerie: { root: 57, scale: [0, 2, 4, 7, 9] }, // A major pentatonic
  under: { root: 43, scale: [0, 2, 3, 6, 7, 9, 10] }, // G, with a raised fourth
};

const midiHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export class Music {
  private T: Tone | null = null;
  private loading = false;
  private pad!: ToneNS.PolySynth;
  private bell!: ToneNS.PolySynth;
  private bass!: ToneNS.MonoSynth;
  private drone!: ToneNS.Oscillator;
  private droneGain!: ToneNS.Gain;
  private filter!: ToneNS.Filter;
  private master!: ToneNS.Volume;
  private key = KEYS['void'];
  private keyName = 'void';
  private chordT = 0;
  private bellT = 2;
  private bassT = 0;
  private rampT = 0;
  private degree = 0;
  private muted = false;

  /** Start loading Tone.js (call after a user gesture so audio may play). */
  start(): void {
    if (this.T || this.loading) return;
    this.loading = true;
    import('tone')
      .then(async (T) => {
        await T.start();
        this.T = T;
        this.build(T);
      })
      .catch((err) => console.warn('[Aetherfall] Music unavailable.', err));
  }

  private build(T: Tone): void {
    this.master = new T.Volume(-20).toDestination();
    this.master.mute = this.muted;
    const reverb = new T.Reverb({ decay: 9, wet: 0.55 }).connect(this.master);
    const delay = new T.FeedbackDelay({ delayTime: '4n.', feedback: 0.35, wet: 0.25 }).connect(reverb);
    this.filter = new T.Filter({ frequency: 1400, type: 'lowpass', rolloff: -24 }).connect(reverb);
    this.pad = new T.PolySynth(T.AMSynth, {
      harmonicity: 1.5,
      oscillator: { type: 'sine' },
      envelope: { attack: 3.5, decay: 1, sustain: 0.8, release: 6 },
      modulation: { type: 'triangle' },
      modulationEnvelope: { attack: 4, decay: 0, sustain: 1, release: 6 },
    }).connect(this.filter);
    this.pad.volume.value = -10;
    this.bell = new T.PolySynth(T.FMSynth, {
      harmonicity: 3.01,
      modulationIndex: 6,
      envelope: { attack: 0.01, decay: 1.6, sustain: 0, release: 2.5 },
      modulationEnvelope: { attack: 0.01, decay: 0.8, sustain: 0, release: 1 },
    }).connect(delay);
    this.bell.volume.value = -16;
    this.bass = new T.MonoSynth({
      oscillator: { type: 'sawtooth' },
      filter: { Q: 2, type: 'lowpass' },
      filterEnvelope: { attack: 0.01, decay: 0.3, sustain: 0.2, baseFrequency: 80, octaves: 2.5 },
      envelope: { attack: 0.02, decay: 0.3, sustain: 0.4, release: 0.6 },
    }).connect(reverb);
    this.bass.volume.value = -60;
    this.droneGain = new T.Gain(0.05).connect(this.filter);
    this.drone = new T.Oscillator({ frequency: midiHz(this.key.root - 12), type: 'triangle' }).connect(this.droneGain);
    this.drone.start();
  }

  private note(degree: number, octave = 0): number {
    const s = this.key.scale;
    const d = ((degree % s.length) + s.length) % s.length;
    const o = Math.floor(degree / s.length) + octave;
    return this.key.root + s[d] + o * 12;
  }

  /**
   * @param realmId realm the camera is in (null in the void)
   * @param daylight 0 night … 1 day
   * @param tension 0 calm … 1 a rift is open here
   */
  update(dt: number, realmId: string | null, daylight: number, tension: number, muted: boolean): void {
    const T = this.T;
    if (muted !== this.muted) {
      this.muted = muted;
      if (T) this.master.mute = muted;
    }
    if (!T || muted) return;
    const now = T.now();
    // A new realm: change key, glide the drone, start a fresh chord soon.
    const id = realmId ?? 'void';
    if (id !== this.keyName && KEYS[id]) {
      this.keyName = id;
      this.key = KEYS[id];
      this.drone.frequency.rampTo(midiHz(this.key.root - 12), 4);
      this.chordT = Math.min(this.chordT, 1.5);
    }
    // Brighter by day, darker and closer at night and under threat. (A few times a second
    // is plenty for multi-second ramps; every frame would pile up automation events.)
    this.rampT -= dt;
    if (this.rampT <= 0) {
      this.rampT = 0.25;
      const bright = 500 + daylight * 1700 - tension * 300;
      this.filter.frequency.rampTo(Math.max(300, bright), 2);
      this.droneGain.gain.rampTo(0.04 + tension * 0.05, 2);
      this.bass.volume.rampTo(tension > 0.05 ? -22 + tension * 6 : -60, 3);
    }

    this.chordT -= dt;
    if (this.chordT <= 0) {
      this.chordT = 9 + Math.random() * 5;
      // Wander the chord root by small steps; threat pulls toward the darker degrees.
      const steps = tension > 0.3 ? [-1, 1, 5] : [-2, -1, 1, 2, 3, 4];
      this.degree = (this.degree + steps[Math.floor(Math.random() * steps.length)] + 70) % 7;
      const lift = daylight > 0.5 ? 0 : -1;
      const chord = [0, 2, 4, daylight > 0.6 ? 6 : 7].map((i) => midiHz(this.note(this.degree + i, lift)));
      this.pad.releaseAll(now);
      this.pad.triggerAttackRelease(chord, this.chordT * 0.9, now + 0.05, 0.35);
    }
    // Bells: more by day, rarer at night; quicker under threat.
    this.bellT -= dt;
    if (this.bellT <= 0) {
      this.bellT = (daylight > 0.5 ? 1.8 : 3.5) * (0.5 + Math.random()) * (1 - tension * 0.4);
      const up = daylight > 0.5 ? 2 : 1;
      const deg = this.degree + [0, 2, 4, 5, 7][Math.floor(Math.random() * 5)];
      this.bell.triggerAttackRelease(midiHz(this.note(deg, up)), 1.2, now + 0.02, 0.2 + Math.random() * 0.25);
    }
    // Threat: a pulsing low ostinato.
    if (tension > 0.05) {
      this.bassT -= dt;
      if (this.bassT <= 0) {
        this.bassT = 0.42;
        this.bass.triggerAttackRelease(midiHz(this.note(this.degree, -2)), 0.25, now + 0.01, 0.6);
      }
    }
  }

  dispose(): void {
    if (!this.T) return;
    this.drone.stop();
    for (const n of [this.pad, this.bell, this.bass, this.drone, this.droneGain, this.filter, this.master]) n.dispose();
    this.T = null;
  }
}
