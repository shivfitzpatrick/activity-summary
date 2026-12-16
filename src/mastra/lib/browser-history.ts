import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.ts';

export type Visit = {
  browser: string;
  profile: string;
  time: Date;
  url: string;
  title: string;
};

type HistorySource = { browser: string; profile: string; file: string; kind: 'firefox' | 'chromium' };

function firefoxSources(root: string): HistorySource[] {
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => ({ browser: 'firefox', profile: d.name, file: path.join(root, d.name, 'places.sqlite'), kind: 'firefox' as const }))
    .filter((s) => fs.existsSync(s.file));
}

function chromiumSources(browser: string, root: string): HistorySource[] {
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && (d.name === 'Default' || d.name.startsWith('Profile ')))
    .map((d) => ({ browser, profile: d.name, file: path.join(root, d.name, 'History'), kind: 'chromium' as const }))
    .filter((s) => fs.existsSync(s.file));
}

export function findHistorySources(filter: string[] = []): HistorySource[] {
  const all = [
    ...firefoxSources(config.browserDirs.firefox),
    ...chromiumSources('chrome', config.browserDirs.chrome),
    ...chromiumSources('chromium', config.browserDirs.chromium),
  ];
  return filter.length ? all.filter((s) => filter.includes(s.browser)) : all;
}

/**
 * Browsers hold a lock on their history db while running, so copy it (plus any
 * WAL/journal sidecar so recent visits are included) to a temp dir and read the copy.
 */
function withSnapshot<T>(file: string, fn: (db: DatabaseSync) => T): T {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'activity-summary-'));
  try {
    const dest = path.join(tmp, 'history.sqlite');
    fs.copyFileSync(file, dest);
    for (const suffix of ['-wal', '-journal']) {
      if (fs.existsSync(file + suffix)) fs.copyFileSync(file + suffix, dest + suffix);
    }
    const db = new DatabaseSync(dest);
    try {
      return fn(db);
    } finally {
      db.close();
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// Firefox: microseconds since Unix epoch.
// Chromium: microseconds since 1601-01-01 (WebKit epoch).
const WEBKIT_EPOCH_OFFSET_US = 11_644_473_600_000_000n;

function readSource(src: HistorySource, start: Date, end: Date): Visit[] {
  const startUs = BigInt(start.getTime()) * 1000n;
  const endUs = BigInt(end.getTime()) * 1000n;

  return withSnapshot(src.file, (db) => {
    let rows: { t: number | bigint; url: string; title: string | null }[];
    if (src.kind === 'firefox') {
      rows = db
        .prepare(
          `SELECT v.visit_date AS t, p.url AS url, p.title AS title
             FROM moz_historyvisits v JOIN moz_places p ON p.id = v.place_id
            WHERE v.visit_date >= ? AND v.visit_date < ?
            ORDER BY v.visit_date`,
        )
        .all(startUs, endUs) as typeof rows;
      return rows.map((r) => ({
        browser: src.browser,
        profile: src.profile,
        time: new Date(Number(BigInt(r.t) / 1000n)),
        url: r.url,
        title: r.title ?? '',
      }));
    }
    rows = db
      .prepare(
        `SELECT v.visit_time AS t, u.url AS url, u.title AS title
           FROM visits v JOIN urls u ON u.id = v.url
          WHERE v.visit_time >= ? AND v.visit_time < ?
          ORDER BY v.visit_time`,
      )
      .all(startUs + WEBKIT_EPOCH_OFFSET_US, endUs + WEBKIT_EPOCH_OFFSET_US) as typeof rows;
    return rows.map((r) => ({
      browser: src.browser,
      profile: src.profile,
      time: new Date(Number((BigInt(r.t) - WEBKIT_EPOCH_OFFSET_US) / 1000n)),
      url: r.url,
      title: r.title ?? '',
    }));
  });
}

const IGNORED_SCHEMES = /^(about|chrome|chrome-extension|moz-extension|file|data|blob|view-source):/i;

export function readHistory(start: Date, end: Date, filter: string[] = []) {
  const visits: Visit[] = [];
  const errors: string[] = [];
  for (const src of findHistorySources(filter)) {
    try {
      visits.push(...readSource(src, start, end));
    } catch (err) {
      errors.push(`${src.browser}/${src.profile}: ${(err as Error).message}`);
    }
  }
  return {
    visits: visits.filter((v) => !IGNORED_SCHEMES.test(v.url)).sort((a, b) => a.time.getTime() - b.time.getTime()),
    errors,
  };
}

/** Local-time [start, end) bounds for a YYYY-MM-DD date. */
export function dayBounds(date: string): { start: Date; end: Date } {
  const [y, m, d] = date.split('-').map(Number);
  return { start: new Date(y, m - 1, d), end: new Date(y, m - 1, d + 1) };
}

export function localDateString(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const hhmm = (d: Date) => d.toTimeString().slice(0, 5);

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/**
 * Compact, token-friendly digest of a day's visits for the LLM:
 * per-domain totals plus a chronological timeline with consecutive repeats collapsed.
 */
export function digestVisits(visits: Visit[], maxTimelineEntries = 1500): string {
  if (!visits.length) return 'No browser history recorded for this day.';

  const byHost = new Map<string, number>();
  for (const v of visits) byHost.set(hostOf(v.url), (byHost.get(hostOf(v.url)) ?? 0) + 1);
  const topHosts = [...byHost.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40);

  const timeline: string[] = [];
  let prevKey = '';
  for (const v of visits) {
    const host = hostOf(v.url);
    const title = v.title.trim() || new URL(v.url).pathname;
    const key = `${host}|${title}`;
    if (key === prevKey) continue; // collapse reloads / in-page navigations
    prevKey = key;
    timeline.push(`${hhmm(v.time)} [${host}] ${title.slice(0, 160)}`);
  }
  const truncated = timeline.length > maxTimelineEntries;
  const shown = truncated ? timeline.slice(-maxTimelineEntries) : timeline;

  return [
    `Total visits: ${visits.length} (first ${hhmm(visits[0].time)}, last ${hhmm(visits.at(-1)!.time)})`,
    '',
    'Top domains (visits):',
    ...topHosts.map(([h, n]) => `- ${h}: ${n}`),
    '',
    `Timeline${truncated ? ` (last ${maxTimelineEntries} of ${timeline.length} entries)` : ''}:`,
    ...shown,
  ].join('\n');
}
