/**
 * The past, in a small SQLite database beside the save (SQLite is built into Node). Each save adds
 * a sample of the numbers worth charting, and whatever is new in the chronicle, of which the save
 * itself only holds the last few dozen lines.
 */
import { statSync } from 'node:fs';
import type { DatabaseSync, StatementSync } from 'node:sqlite';
import type { UniverseSave } from '../app/world/engine/save';
import { sampleOf, type ChronicleEvent, type ChroniclePage, type Sample } from '../shared/stats';

// Asked for by hand: the bundler drops the "node:" from imports, and without it this module can't be found.
const sqlite = process.getBuiltinModule('node:sqlite');

/** Universe seconds between samples. */
const SAMPLE_EVERY = 60;
const MAX_SAMPLES = 20_000;
const MAX_EVENTS = 100_000;

export interface ChronicleQuery {
  text?: string;
  kind?: string;
  realm?: string;
  /** Only events older than this row, for loading further back. */
  before?: { time: number; id: number };
  limit: number;
}

export class History {
  private readonly db: DatabaseSync;
  private readonly lastSample: StatementSync;
  private readonly addSample: StatementSync;
  private readonly addEvent: StatementSync;

  constructor(private readonly file: string) {
    this.db = new sqlite.DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS samples (t INTEGER PRIMARY KEY, data TEXT NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY, time REAL NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, color TEXT NOT NULL, realm TEXT NOT NULL,
        UNIQUE (time, text)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS events_by_kind ON events (kind, time);
    `);
    this.lastSample = this.db.prepare('SELECT max(t) AS t FROM samples');
    this.addSample = this.db.prepare('INSERT OR REPLACE INTO samples (t, data) VALUES (?, ?)');
    this.addEvent = this.db.prepare('INSERT OR IGNORE INTO events (time, kind, text, color, realm) VALUES (?, ?, ?, ?, ?)');
  }

  record(save: UniverseSave): void {
    this.together(() => {
      let last = (this.lastSample.get() as { t: number | null }).t;
      // An older save was put back: what came after it never happened.
      if (last !== null && save.simTime < last - SAMPLE_EVERY) {
        this.db.prepare('DELETE FROM samples WHERE t > ?').run(save.simTime);
        this.db.prepare('DELETE FROM events WHERE time > ?').run(save.simTime);
        last = null;
      }
      if (last === null || save.simTime - last >= SAMPLE_EVERY) {
        const s = sampleOf(save);
        this.addSample.run(s.t, JSON.stringify(s));
        this.db.prepare('DELETE FROM samples WHERE t <= (SELECT t FROM samples ORDER BY t DESC LIMIT 1 OFFSET ?)').run(MAX_SAMPLES);
      }
      // Oldest first, so that rows are numbered in the order things happened.
      for (const e of save.events.toReversed()) this.addEvent.run(e.time, String(e.kind), String(e.text), String(e.color), String(e.realm ?? ''));
      this.db.prepare('DELETE FROM events WHERE id <= (SELECT id FROM events ORDER BY id DESC LIMIT 1 OFFSET ?)').run(MAX_EVENTS);
    });
  }

  /** Samples from the last `seconds` of universe time (0: all), thinned to about `most`, always with the newest. */
  samples(seconds: number, most: number): Sample[] {
    const rows = this.db
      .prepare(
        `WITH part AS (
           SELECT data, row_number() OVER (ORDER BY t DESC) - 1 AS back, count(*) OVER () AS n
           FROM samples WHERE t >= (SELECT max(t) FROM samples) - ?
         )
         SELECT data FROM part WHERE back % max(1, (n + ? - 1) / ?) = 0 ORDER BY back DESC`,
      )
      .all(seconds > 0 ? seconds : Number.MAX_SAFE_INTEGER, most, most) as { data: string }[];
    return rows.map((r) => JSON.parse(r.data) as Sample);
  }

  chronicle(q: ChronicleQuery): ChroniclePage {
    const where: string[] = [];
    const args: (string | number)[] = [];
    if (q.text) {
      // Everything typed is matched as it is, including % and _.
      where.push(`text LIKE ? ESCAPE '\\'`);
      args.push(`%${q.text.replace(/[\\%_]/g, '\\$&')}%`);
    }
    if (q.kind) {
      where.push('kind = ?');
      args.push(q.kind);
    }
    if (q.realm) {
      where.push('realm = ?');
      args.push(q.realm);
    }
    const match = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const { total } = this.db.prepare(`SELECT count(*) AS total FROM events ${match}`).get(...args) as { total: number };
    const page = q.before ? `${match ? `${match} AND` : 'WHERE'} (time, id) < (?, ?)` : match;
    if (q.before) args.push(q.before.time, q.before.id);
    const events = this.db.prepare(`SELECT id, time, kind, text, color, realm FROM events ${page} ORDER BY time DESC, id DESC LIMIT ?`).all(...args, q.limit);
    return { total, events: events as unknown as ChronicleEvent[] };
  }

  info(): { bytes: number; samples: number; events: number } {
    const n = this.db.prepare('SELECT (SELECT count(*) FROM samples) AS samples, (SELECT count(*) FROM events) AS events').get() as { samples: number; events: number };
    return { ...n, bytes: statSync(this.file, { throwIfNoEntry: false })?.size ?? 0 };
  }

  clear(): void {
    this.together(() => this.db.exec('DELETE FROM samples; DELETE FROM events;'));
  }

  close(): void {
    this.db.close();
  }

  /** All of it or none of it, and much faster than one write at a time. */
  private together(job: () => void): void {
    this.db.exec('BEGIN');
    try {
      job();
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }
}
