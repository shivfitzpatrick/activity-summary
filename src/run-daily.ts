/**
 * Entry point for the daily job: summarizes yesterday (or the date given as argv[2]).
 *   npm run summarize            # yesterday
 *   npm run summarize 2026-12-14 # specific day
 */
import { mastra } from './mastra/index.ts';

const date = process.argv[2];
if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
  console.error(`Invalid date "${date}", expected YYYY-MM-DD`);
  process.exit(2);
}

const run = await mastra.getWorkflow('dailySummaryWorkflow').createRun();
const result = await run.start({ inputData: date ? { date } : {} });

if (result.status === 'success') {
  console.log(result.result.file ? `Wrote ${result.result.file}` : `No activity for ${result.result.date}`);
  process.exit(0);
}
console.error(`Workflow ${result.status}`, result.status === 'failed' ? result.error : '');
process.exit(1);
