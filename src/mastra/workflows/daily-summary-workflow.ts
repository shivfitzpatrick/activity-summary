import fs from 'node:fs/promises';
import path from 'node:path';
import { createStep, createWorkflow } from '@mastra/core/workflows';
import { z } from 'zod';
import { config } from '../lib/config.ts';
import { dayBounds, digestVisits, localDateString, readHistory } from '../lib/browser-history.ts';
import { rebuildActivityIndex } from '../lib/org-index.ts';

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const collectHistory = createStep({
  id: 'collect-history',
  inputSchema: z.object({
    date: dateSchema.optional().describe('Local date to summarize (YYYY-MM-DD). Defaults to yesterday.'),
  }),
  outputSchema: z.object({ date: dateSchema, visitCount: z.number(), digest: z.string() }),
  execute: async ({ inputData }) => {
    // Calendar yesterday (not now minus 24h, which is off by a day around DST changes).
    const now = new Date();
    const date = inputData.date ?? localDateString(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
    const { start, end } = dayBounds(date);
    const { visits, errors } = readHistory(start, end, config.browsers);
    for (const e of errors) console.warn(`[collect-history] ${e}`);
    return { date, visitCount: visits.length, digest: digestVisits(visits) };
  },
});

/** activity/YYYY/MM/YYYY-MM-DD<suffix>, relative to the org workspace. */
const dayPath = (date: string, suffix: string) => {
  const [year, month] = date.split('-');
  return `activity/${year}/${month}/${date}${suffix}`;
};

// Saves the exact text the LLM will see, next to the summary. Runs before the LLM
// step so the digest is kept even if summarizing fails.
const saveDigest = createStep({
  id: 'save-digest',
  inputSchema: collectHistory.outputSchema,
  outputSchema: collectHistory.outputSchema,
  execute: async ({ inputData }) => {
    if (inputData.visitCount > 0) {
      const file = path.join(config.orgDir, dayPath(inputData.date, '.digest.txt'));
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, inputData.digest + '\n', 'utf8');
    }
    return inputData;
  },
});

const summarizeAndFile = createStep({
  id: 'summarize-and-file',
  inputSchema: saveDigest.outputSchema,
  outputSchema: z.object({ date: dateSchema, file: z.string().nullable() }),
  execute: async ({ inputData, mastra }) => {
    const { date, visitCount, digest } = inputData;
    if (visitCount === 0) {
      console.log(`[summarize] ${date}: no browser activity, nothing to file`);
      return { date, file: null };
    }
    const weekday = new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' });
    const relPath = dayPath(date, '.org');
    const header = [
      `#+TITLE: Activity Summary ${date}`,
      `#+DATE: <${date} ${weekday}>`,
      `#+FILETAGS: :activity:`,
      `#+PROPERTY: VISITS ${visitCount}`,
      `#+PROPERTY: MODEL ${config.model}`,
    ].join('\n');

    const agent = mastra.getAgent('activitySummaryAgent');
    // Re-running a day replaces the earlier run instead of appending to it. Working memory
    // is stored per resource, not per thread, so it survives this.
    const threadId = `activity-${date}`;
    const memory = await agent.getMemory();
    if (await memory?.getThreadById({ threadId })) await memory!.deleteThread(threadId);

    const res = await agent.generate(
      `Write and file the activity summary for ${date} (${weekday}).\n` +
        `Daily file: ${relPath}\n` +
        `Header (use verbatim):\n${header}\n\n` +
        `Browser history digest:\n${digest}`,
      { memory: { resource: config.memoryResource, thread: threadId }, maxSteps: 12 },
    );

    // The agent writes through the workspace; verify the result instead of trusting its reply.
    const file = path.join(config.orgDir, relPath);
    const written = await fs.readFile(file, 'utf8').catch(() => null);
    if (!written?.startsWith(`#+TITLE: Activity Summary ${date}`) || !written.includes('* Overview')) {
      throw new Error(`Agent did not write a valid ${relPath}. Agent reply: ${res.text.slice(0, 500)}`);
    }
    return { date, file };
  },
});

// Regenerated from the daily files on every run, by code (no LLM).
const rebuildIndex = createStep({
  id: 'rebuild-index',
  inputSchema: summarizeAndFile.outputSchema,
  outputSchema: z.object({ date: dateSchema, file: z.string().nullable(), index: z.string() }),
  execute: async ({ inputData }) => ({ ...inputData, index: await rebuildActivityIndex(config.orgDir) }),
});

export const dailySummaryWorkflow = createWorkflow({
  id: 'daily-summary-workflow',
  inputSchema: collectHistory.inputSchema,
  outputSchema: rebuildIndex.outputSchema,
})
  .then(collectHistory)
  .then(saveDigest)
  .then(summarizeAndFile)
  .then(rebuildIndex)
  .commit();
