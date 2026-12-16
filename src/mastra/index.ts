import fs from 'node:fs';
import path from 'node:path';
import { Mastra } from '@mastra/core/mastra';
import { LibSQLStore } from '@mastra/libsql';
import { activitySummaryAgent } from './agents/activity-summary-agent.ts';
import { dailySummaryWorkflow } from './workflows/daily-summary-workflow.ts';
import { config } from './lib/config.ts';

fs.mkdirSync(config.dataDir, { recursive: true });

export const mastra = new Mastra({
  agents: { activitySummaryAgent },
  workflows: { dailySummaryWorkflow },
  // Local sqlite file for agent memory (threads + working memory) and workflow snapshots.
  storage: new LibSQLStore({
    id: 'activity-summary-storage',
    url: `file:${path.join(config.dataDir, 'mastra.db')}`,
  }),
});
