/** Round steps for an axis from 0 to at least `max`, about `want` of them. */
export function ticks(max: number, want = 4): number[] {
  if (!(max > 0)) return [0, 1];
  const rough = max / want;
  const mag = 10 ** Math.floor(Math.log10(rough));
  // Counts of things come whole, so never step by less than one... unless everything is below one.
  const step = Math.max([1, 2, 5, 10].find((m) => m * mag >= rough)! * mag, max >= 1 ? 1 : 0);
  const out: number[] = [];
  for (let v = 0; ; v += step) {
    out.push(Number(v.toFixed(10)));
    if (v >= max) return out;
  }
}

/** Round moments between `from` and `to` seconds, about `want` of them. */
export function timeTicks(from: number, to: number, want: number): number[] {
  const steps = [60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400];
  let step = steps.find((s) => (to - from) / s <= want) ?? 86400;
  while ((to - from) / step > want) step *= 2;
  const out: number[] = [];
  for (let t = Math.ceil(from / step) * step; t <= to; t += step) out.push(t);
  return out;
}

/** "7:05" as hours and minutes of universe time. */
export const clockLabel = (t: number): string => `${Math.floor(t / 3600)}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}`;

/** Runs of neighbouring samples: a gap longer than `most` seconds is not bridged, as nothing is known of it. */
export function runs(times: readonly number[], most: number): [number, number][] {
  const out: [number, number][] = [];
  let from = 0;
  for (let i = 1; i <= times.length; i++) {
    if (i < times.length && times[i] - times[i - 1] <= most) continue;
    out.push([from, i - 1]);
    from = i;
  }
  return times.length ? out : [];
}

/** Runs of samples without a gap. They come a minute apart, or further when thinned out: a gap is several times the usual step. */
export function stretches(times: readonly number[]): [number, number][] {
  const usual = times.length > 1 ? (times[times.length - 1] - times[0]) / (times.length - 1) : 0;
  return runs(times, Math.max(900, usual * 4));
}

/** How fast a running total grew, per minute, up to each sample. */
export function perMinute(times: readonly number[], totals: readonly number[]): number[] {
  const rate = totals.map((v, i) => (i && times[i] > times[i - 1] ? Math.max(0, ((v - totals[i - 1]) / (times[i] - times[i - 1])) * 60) : 0));
  // Nothing is known of the time before the first sample; start level rather than from nought.
  if (rate.length > 1) rate[0] = rate[1];
  return rate;
}

/** Index of the time nearest to `t` in a rising list. */
export function nearest(times: readonly number[], t: number): number {
  let [lo, hi] = [0, times.length - 1];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= t) lo = mid;
    else hi = mid;
  }
  return t - times[lo] <= times[hi] - t ? lo : hi;
}
