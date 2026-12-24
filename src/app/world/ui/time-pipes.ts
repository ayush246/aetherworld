import { Pipe, PipeTransform } from '@angular/core';

/** Universe time: "04:09", or "2:04:09" past the first hour. */
@Pipe({ name: 'clock' })
export class ClockPipe implements PipeTransform {
  transform(t: number): string {
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const s = Math.floor(t % 60);
    const mm = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return h > 0 ? `${h}:${mm}` : mm;
  }
}

/** "3d 4h", "2h 14m", "5m", "40s". */
@Pipe({ name: 'duration' })
export class DurationPipe implements PipeTransform {
  transform(sec: number): string {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    if (h >= 24) return `${Math.floor(h / 24)}d ${h % 24}h`;
    if (h > 0) return `${h}h ${m}m`;
    return m > 0 ? `${m}m` : `${Math.round(sec)}s`;
  }
}
