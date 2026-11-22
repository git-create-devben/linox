import {
  claimNextQueuedJob,
  createStudioJob,
  getLookCacheStats,
  listStudioJobs,
} from '../src/lib/studio-store';
import { processSingleJob } from '../src/lib/studio-worker';

async function main() {
  const args = process.argv.slice(2);
  const modeArg = args.find((a) => a.startsWith('--mode='));
  const capArg = args.find((a) => a.startsWith('--budget='));
  const mode = modeArg?.split('=')[1] === 'ai-tryon' ? 'ai-tryon' : 'composite';
  const budgetCap = Number(capArg?.split('=')[1]) || 650;

  console.log(`[linox:prebake] Starting look pre-bake (mode=${mode}, budgetCap=$${budgetCap})...`);
  const created = await createStudioJob({
    type: 'prebake-looks',
    prebakeOptions: { mode, budgetCap },
    step: 'Queued CLI pre-bake',
  });

  // Process any pending jobs sequentially until ours finishes
  while (true) {
    const nextJob = await claimNextQueuedJob();
    if (!nextJob) break;
    await processSingleJob(nextJob);
  }

  const jobs = await listStudioJobs(10);
  const finished = jobs.find((j) => j.id === created.id);
  const stats = await getLookCacheStats();

  console.log('[linox:prebake] Status:', finished?.status ?? 'unknown', finished?.step ?? '');
  console.log('[linox:prebake] Cache stats:', JSON.stringify(stats));
  if (finished?.status === 'failed') {
    console.error('[linox:prebake] Error:', finished.error);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[linox:prebake] Fatal error:', err);
  process.exit(1);
});
