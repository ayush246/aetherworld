/**
 * Learned combat tactics (TensorFlow.js).
 *
 * Each discipline has a small neural network (26 inputs → 16 tanh → 7 outputs) that, given
 * what a fighter sees, decides how to move (close in / strafe / back off) and whether each
 * of its four abilities should be used now. Legality (range, cooldown, energy) is still
 * enforced by the game; the network only chooses among legal options.
 *
 * The networks start as an exact copy of the hand-written rules: the rules' own suggestions
 * are inputs, and the initial weights pass them straight through. Training (trainer.ts,
 * driven by tools/train.mjs) then evolves the weights with evolution strategies, so a
 * discipline can learn to use its other inputs (health, energy, distance, the target's
 * state...) whenever that wins more fights.
 *
 * Inference is batched: fighters queue their inputs, and once every BRAIN_TICK seconds all
 * queued rows for every slot run through one batched matMul on TensorFlow.js's CPU backend
 * (faster than WebGL for networks this small, and it leaves the GPU to three.js).
 */
import * as tf from '@tensorflow/tfjs-core';
import '@tensorflow/tfjs-backend-cpu';

export const N_IN = 26;
const N_HIDDEN = 16;
export const N_OUT = 7;
/** Parameters in one network: W1, b1, W2, b2, flattened in that order. */
export const N_PARAMS = N_IN * N_HIDDEN + N_HIDDEN + N_HIDDEN * N_OUT + N_OUT;
/** Seconds of simulation between batched decisions. */
export const BRAIN_TICK = 0.1;

/** Input indices (documented for the trainer and for anyone reading saved weights). */
export const IN = {
  bias: 0,
  dist: 1,
  hp: 2,
  targetHp: 3,
  energy: 4,
  ready: 5, // 5..8: ability i usable right now (±1)
  rule: 9, // 9..12: the hand-written rule wants ability i (±1)
  ruleMove: 13, // 13..15: rule's movement (approach, strafe, retreat) one-hot ±1
  duel: 16,
  targetHollow: 17,
  targetBig: 18,
  crowd: 19,
  near: 20,
  impaired: 21,
  targetImpaired: 22,
  defence: 23,
  targetMelee: 24,
  hpLead: 25,
} as const;

/** Output indices: 0..3 ability gates (cast if > 0), 4..6 movement logits (argmax). */
const OUT_MOVE = 4;
export type Move = 0 | 1 | 2; // approach, strafe, retreat

export interface BrainFile {
  version: 1;
  generation: number;
  /** Discipline id → flattened parameters (length N_PARAMS). */
  brains: Record<string, number[]>;
  trainedAt?: string;
  notes?: string;
}

/**
 * Initial weights that reproduce the hand-written rules: hidden units 0..3 copy the rule's
 * ability suggestions, 4..6 copy its movement choice, and the output layer reads them back.
 * Hidden units 7..15 start with small random input weights but zero influence, so training
 * has spare capacity to recruit.
 */
export function ruleParams(seed = 1): Float32Array {
  const p = new Float32Array(N_PARAMS);
  let s = seed;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return (s / 2147483647) * 2 - 1;
  };
  const w1 = (i: number, h: number) => i * N_HIDDEN + h;
  const b1 = N_IN * N_HIDDEN;
  const w2 = (h: number, o: number) => b1 + N_HIDDEN + h * N_OUT + o;
  for (let i = 0; i < N_IN; i++) for (let h = 7; h < N_HIDDEN; h++) p[w1(i, h)] = rnd() * 0.3;
  for (let k = 0; k < 4; k++) {
    p[w1(IN.rule + k, k)] = 1.5;
    p[w2(k, k)] = 3;
  }
  for (let k = 0; k < 3; k++) {
    p[w1(IN.ruleMove + k, 4 + k)] = 1.5;
    p[w2(4 + k, OUT_MOVE + k)] = 3;
  }
  return p;
}

interface Pending {
  slot: number;
  out: Float32Array;
  input: Float32Array;
}

/** A set of networks ("slots") evaluated together. Slot i usually belongs to discipline i. */
export class Brains {
  private slots: Float32Array[] = [];
  private w1: tf.Tensor3D | null = null;
  private b1: tf.Tensor3D | null = null;
  private w2: tf.Tensor3D | null = null;
  private b2: tf.Tensor3D | null = null;
  private pending: Pending[] = [];
  private acc = 0;
  generation = 0;
  /** Total batched forward passes run (for diagnostics). */
  passes = 0;
  ready = false;

  async init(): Promise<void> {
    await tf.setBackend('cpu');
    await tf.ready();
    this.ready = true;
  }

  /** Replace every slot's parameters. */
  setSlots(params: Float32Array[]): void {
    this.slots = params.map((p) => Float32Array.from(p));
    this.rebuild();
  }

  /** Change one slot (used by the trainer for candidate networks). */
  setSlot(i: number, params: Float32Array): void {
    this.slots[i] = Float32Array.from(params);
    this.rebuild();
  }

  slotCount(): number {
    return this.slots.length;
  }

  getSlot(i: number): Float32Array {
    return this.slots[i];
  }

  private rebuild(): void {
    for (const t of [this.w1, this.b1, this.w2, this.b2]) t?.dispose();
    const S = this.slots.length;
    if (!S) return;
    const W1 = new Float32Array(S * N_IN * N_HIDDEN);
    const B1 = new Float32Array(S * N_HIDDEN);
    const W2 = new Float32Array(S * N_HIDDEN * N_OUT);
    const B2 = new Float32Array(S * N_OUT);
    const o1 = N_IN * N_HIDDEN;
    const o2 = o1 + N_HIDDEN;
    const o3 = o2 + N_HIDDEN * N_OUT;
    this.slots.forEach((p, s) => {
      W1.set(p.subarray(0, o1), s * o1);
      B1.set(p.subarray(o1, o2), s * N_HIDDEN);
      W2.set(p.subarray(o2, o3), s * N_HIDDEN * N_OUT);
      B2.set(p.subarray(o3, N_PARAMS), s * N_OUT);
    });
    this.w1 = tf.tensor3d(W1, [S, N_IN, N_HIDDEN]);
    this.b1 = tf.tensor3d(B1, [S, 1, N_HIDDEN]);
    this.w2 = tf.tensor3d(W2, [S, N_HIDDEN, N_OUT]);
    this.b2 = tf.tensor3d(B2, [S, 1, N_OUT]);
  }

  /** Queue a decision; `out` is filled at the next flush. */
  request(slot: number, input: Float32Array, out: Float32Array): void {
    if (!this.ready || slot < 0 || slot >= this.slots.length) return;
    this.pending.push({ slot, input, out });
  }

  /** Called every simulation step; runs a batched pass every BRAIN_TICK seconds. */
  update(dt: number): void {
    this.acc += dt;
    if (this.acc < BRAIN_TICK) return;
    this.acc = 0;
    this.flush();
  }

  flush(): void {
    if (!this.pending.length || !this.w1) return;
    const S = this.slots.length;
    const rows: Pending[][] = Array.from({ length: S }, () => []);
    for (const p of this.pending) rows[p.slot]?.push(p);
    this.pending = [];
    const B = Math.max(...rows.map((r) => r.length));
    if (!B) return;
    const X = new Float32Array(S * B * N_IN);
    rows.forEach((list, s) => list.forEach((p, b) => X.set(p.input, (s * B + b) * N_IN)));
    const y = tf.tidy(() => {
      const x = tf.tensor3d(X, [S, B, N_IN]);
      const h = tf.tanh(tf.add(tf.matMul(x, this.w1!), this.b1!));
      return tf.add(tf.matMul(h, this.w2!), this.b2!);
    });
    const Y = y.dataSync() as Float32Array;
    y.dispose();
    this.passes++;
    rows.forEach((list, s) => list.forEach((p, b) => p.out.set(Y.subarray((s * B + b) * N_OUT, (s * B + b + 1) * N_OUT))));
  }

  toFile(ids: string[], generation = this.generation): BrainFile {
    const brains: Record<string, number[]> = {};
    ids.forEach((id, i) => (brains[id] = Array.from(this.slots[i], (v) => +v.toFixed(5))));
    return { version: 1, generation, brains };
  }

  dispose(): void {
    for (const t of [this.w1, this.b1, this.w2, this.b2]) t?.dispose();
    this.w1 = this.b1 = this.w2 = this.b2 = null;
  }
}

export function isBrainFile(v: unknown): v is BrainFile {
  const f = v as BrainFile;
  return !!f && f.version === 1 && typeof f.brains === 'object' && Object.values(f.brains).every((a) => Array.isArray(a) && a.length === N_PARAMS);
}

const leaned = new Float32Array(N_OUT);
/** A decision, shifted by a fighter's habits. The array is reused. */
export function lean(out: Float32Array, habits: Float32Array): Float32Array {
  for (let i = 0; i < N_OUT; i++) leaned[i] = out[i] + habits[i];
  return leaned;
}

/** Pick the movement with the highest logit. */
export function moveOf(out: Float32Array): Move {
  const a = out[OUT_MOVE];
  const b = out[OUT_MOVE + 1];
  const c = out[OUT_MOVE + 2];
  return a >= b && a >= c ? 0 : b >= c ? 1 : 2;
}
