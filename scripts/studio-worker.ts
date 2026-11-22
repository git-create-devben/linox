import { kickStudioWorker } from '../src/lib/studio-worker';
import { getLookCacheStats, listStudioJobs } from '../src/lib/studio-store';

async function main() {
  console.log('[linox:worker] Draining queued studio asset jobs...');
  await kickStudioWorker();
  const [jobs, stats] = await Promise.all([listStudioJobs(10), getLookCacheStats()]);
  console.log(
    `[linox:worker] Done. Recent jobs: ${jobs.length}, Cached looks: ${stats.totalCachedLooks}`
  );
}

main().catch((err) => {
  console.error('[linox:worker] Fatal error:', err);
  process.exit(1);
});
