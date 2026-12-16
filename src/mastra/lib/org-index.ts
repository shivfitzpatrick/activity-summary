import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Rebuilds activity/index.org from the daily summary files on disk. No LLM.
 * Each entry's gist is the first sentence of that day's * Overview section.
 * Cost is one small read per day file: decades of daily files is tens of thousands
 * of reads of a few KB each, well under a second.
 */
export async function rebuildActivityIndex(orgDir: string): Promise<string> {
  const activityDir = path.join(orgDir, 'activity');
  const days: { date: string; weekday: string; rel: string; gist: string }[] = [];

  for (const year of await subdirs(activityDir, /^\d{4}$/)) {
    for (const month of await subdirs(path.join(activityDir, year), /^\d{2}$/)) {
      const dir = path.join(activityDir, year, month);
      for (const name of await fs.readdir(dir)) {
        const m = name.match(/^(\d{4}-\d{2}-\d{2})\.org$/);
        if (!m) continue;
        const text = await fs.readFile(path.join(dir, name), 'utf8');
        days.push({
          date: m[1],
          weekday: text.match(/^#\+DATE:\s*<\d{4}-\d{2}-\d{2} (\w+)>/m)?.[1] ?? '',
          rel: `${year}/${month}/${name}`,
          gist: overviewGist(text),
        });
      }
    }
  }

  days.sort((a, b) => b.date.localeCompare(a.date)); // newest first
  const lines = ['#+TITLE: Activity Summaries', '# Generated from the daily files on every run. Edits here are overwritten.', ''];
  let year = '';
  let month = '';
  for (const d of days) {
    const [y, mo] = d.date.split('-');
    if (y !== year) {
      lines.push(`* ${y}`);
      year = y;
      month = '';
    }
    if (mo !== month) {
      const monthName = new Date(Number(y), Number(mo) - 1, 1).toLocaleDateString('en-US', { month: 'long' });
      lines.push(`** ${y}-${mo} ${monthName}`);
      month = mo;
    }
    const label = d.weekday ? `${d.date} ${d.weekday}` : d.date;
    lines.push(`- [[file:${d.rel}][${label}]]${d.gist ? ` — ${d.gist}` : ''}`);
  }

  const file = path.join(activityDir, 'index.org');
  await fs.mkdir(activityDir, { recursive: true });
  // Write-then-rename so a crash mid-write never leaves a half-written index.
  await fs.writeFile(`${file}.tmp`, lines.join('\n') + '\n', 'utf8');
  await fs.rename(`${file}.tmp`, file);
  return file;
}

async function subdirs(dir: string, pattern: RegExp): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  return entries.filter((e) => e.isDirectory() && pattern.test(e.name)).map((e) => e.name);
}

/** First sentence of the * Overview section, on one line. */
export function overviewGist(text: string): string {
  const body = text.match(/^\* Overview[^\n]*\n([\s\S]*?)(?=^\* |(?![\s\S]))/m)?.[1] ?? '';
  const para = body.replace(/\s+/g, ' ').trim();
  return (para.match(/^.+?[.!?](?=\s|$)/)?.[0] ?? para).slice(0, 200);
}
