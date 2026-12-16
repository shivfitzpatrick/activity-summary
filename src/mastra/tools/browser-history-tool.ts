import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { config } from '../lib/config.ts';
import { dayBounds, digestVisits, readHistory } from '../lib/browser-history.ts';

export const browserHistoryTool = createTool({
  id: 'get-browser-history',
  description:
    'Read the local browser history (Firefox, Chrome, Chromium) for one day and return a compact digest: top domains and a chronological timeline of page titles.',
  inputSchema: z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('Local date, YYYY-MM-DD'),
  }),
  outputSchema: z.object({
    date: z.string(),
    visitCount: z.number(),
    digest: z.string(),
    errors: z.array(z.string()),
  }),
  execute: async ({ date }) => {
    const { start, end } = dayBounds(date);
    const { visits, errors } = readHistory(start, end, config.browsers);
    return { date, visitCount: visits.length, digest: digestVisits(visits), errors };
  },
});
