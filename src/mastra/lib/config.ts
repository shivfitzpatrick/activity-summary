import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const expandHome = (p: string) => (p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p);

/** Resolve symlinks (e.g. ~/Documents -> /mnt/...) so workspace containment checks see real paths. */
const real = (p: string) => (fs.existsSync(p) ? fs.realpathSync(p) : p);

const xdgData = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
const xdgConfig = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');

export const config = {
  /** Mastra model router string: "<provider>/<model>". */
  model: process.env.ACTIVITY_MODEL || 'openai/gpt-6.2-sol',
  /**
   * The agent's workspace: the only directory its file tools can read or write.
   * Summaries are filed under <orgDir>/activity/.
   */
  orgDir: real(expandHome(process.env.ACTIVITY_ORG_DIR || '~/Documents/org/agent')),
  /** Where the sqlite memory/storage database lives. Absolute so `mastra dev` (which runs from .mastra/output) uses the same file. */
  dataDir: real(expandHome(process.env.ACTIVITY_DATA_DIR || path.join(xdgData, 'activity-summary'))),
  /** Browser profile roots (Linux defaults). History is read from the profiles inside them. */
  browserDirs: {
    firefox: expandHome(process.env.ACTIVITY_FIREFOX_DIR || path.join(os.homedir(), '.mozilla', 'firefox')),
    chrome: expandHome(process.env.ACTIVITY_CHROME_DIR || path.join(xdgConfig, 'google-chrome')),
    chromium: expandHome(process.env.ACTIVITY_CHROMIUM_DIR || path.join(xdgConfig, 'chromium')),
  },
  /** Comma-separated browser filter (firefox, chrome, chromium). Empty = autodetect all. */
  browsers: (process.env.ACTIVITY_BROWSERS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
  /** Stable resource id so working memory accumulates across daily runs. */
  memoryResource: 'local-user',
};
