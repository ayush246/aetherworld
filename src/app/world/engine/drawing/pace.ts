/**
 * Keeps the picture moving smoothly on whatever the graphics card can give just now. How fast the
 * card runs is not ours to say: the driver lowers its clock when it sees fit, and the same view can
 * then take twice as long. So when frames come too slowly because of the card, the world is drawn
 * a step smaller (the HUD stays sharp), and larger again once there is time to spare.
 */

/** Share of the window's width and height the world is drawn at, best first. */
export const SCALES = [1, 0.85, 0.72, 0.6] as const;
/** Frames a second below which it is drawn smaller, and what a larger size has to promise. */
const TOO_FEW = 80;
const PLENTY = 90;
/** The share of a frame's time that depends on its size; the rest is shapes and shadows. */
const BY_SIZE = 0.3;
/** Good seconds before a larger size is tried, and the most it gets to when trying keeps failing. */
const PATIENCE = 8;
const MOST_PATIENCE = 120;

export class Pace {
  private step = 0;
  private time = 0;
  private work = 0;
  private frames = 0;
  private slow = 0;
  private good = 0;
  private patience = PATIENCE;
  /** Seconds since it was last drawn larger. */
  private since = Infinity;

  get scale(): number {
    return SCALES[this.step];
  }

  /** Forget what was measured (the world was covered, or something else held it up). */
  rest(): void {
    this.time = this.work = this.frames = this.slow = this.good = 0;
  }

  /** Count a frame that took `dt` seconds, `work` of them the processor's. Returns whether the size has changed. */
  frame(dt: number, work: number): boolean {
    this.time += dt;
    this.work += work;
    this.frames++;
    if (this.time < 1) return false;
    const each = this.time / this.frames;
    // When the processor is what holds things up, a smaller picture would not help.
    const card = this.work < this.time * 0.75;
    this.since += this.time;
    this.time = this.work = this.frames = 0;

    if (1 / each < TOO_FEW) {
      this.good = 0;
      this.slow = card ? this.slow + 1 : 0;
      if (this.slow < 2 || this.step === SCALES.length - 1) return false;
      this.slow = 0;
      this.step++;
      // Trying a larger size went wrong at once: wait longer before the next try.
      this.patience = this.since < 20 ? Math.min(MOST_PATIENCE, this.patience * 2) : PATIENCE;
      return true;
    }
    this.slow = 0;
    if (!this.step) return false;
    const larger = (SCALES[this.step - 1] / SCALES[this.step]) ** 2;
    if (1 / (each * (1 - BY_SIZE + BY_SIZE * larger)) < PLENTY) {
      this.good = 0;
      return false;
    }
    if (++this.good < this.patience) return false;
    this.good = 0;
    this.since = 0;
    this.step--;
    return true;
  }
}
