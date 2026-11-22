import crypto from 'node:crypto';
import { getFirebaseAdminDb } from '@/lib/firebase-admin';
import { assertDocId, updateDocInTransaction } from '@/lib/firestore-transact';
import type { StudioJob } from './studio-types';

export const STUDIO_JOBS_COLLECTION = 'studio_jobs';
/** Only the newest jobs are kept; older ones are pruned on create. */
export const MAX_STORED_JOBS = 80;

function jobsCol() {
  return getFirebaseAdminDb().collection(STUDIO_JOBS_COLLECTION);
}

/** Oldest queued job first (FIFO), or `null` if none are queued. */
export function pickOldestQueued(jobs: StudioJob[]): StudioJob | null {
  let oldest: StudioJob | null = null;
  for (const job of jobs) {
    if (job.status !== 'queued') continue;
    if (!oldest || job.createdAt < oldest.createdAt) oldest = job;
  }
  return oldest;
}

export async function listStudioJobs(limit = 40): Promise<StudioJob[]> {
  const snap = await jobsCol().orderBy('createdAt', 'desc').limit(limit).get();
  return snap.docs.map((d) => d.data() as StudioJob);
}

async function pruneOldJobs(): Promise<void> {
  const stale = await jobsCol()
    .orderBy('createdAt', 'desc')
    .offset(MAX_STORED_JOBS)
    .select()
    .get();
  if (stale.empty) return;
  const batch = getFirebaseAdminDb().batch();
  for (const doc of stale.docs) batch.delete(doc.ref);
  await batch.commit();
}

export async function createStudioJob(
  input: Omit<StudioJob, 'id' | 'createdAt' | 'updatedAt' | 'logs' | 'status' | 'progress'>
): Promise<StudioJob> {
  const now = new Date().toISOString();
  const job: StudioJob = {
    ...input,
    id: `job-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    status: 'queued',
    progress: 0,
    logs: [`[${now}] Job queued (${input.type})`],
    createdAt: now,
    updatedAt: now,
  };
  await jobsCol().doc(job.id).set(job);
  await pruneOldJobs();
  return job;
}

export async function updateStudioJob(
  jobId: string,
  updater: (job: StudioJob) => StudioJob
): Promise<StudioJob | null> {
  return updateDocInTransaction<StudioJob>(jobsCol().doc(assertDocId(jobId)), (job) => ({
    ...updater(job),
    updatedAt: new Date().toISOString(),
  }));
}

/** Atomically move the oldest queued job to `running` and return it. */
export async function claimNextQueuedJob(): Promise<StudioJob | null> {
  return getFirebaseAdminDb().runTransaction(async (tx) => {
    const snap = await tx.get(jobsCol().where('status', '==', 'queued'));
    const next = pickOldestQueued(snap.docs.map((d) => d.data() as StudioJob));
    if (!next) return null;
    const now = new Date().toISOString();
    const claimed: StudioJob = {
      ...next,
      status: 'running',
      updatedAt: now,
      logs: [...next.logs.slice(-30), `[${now}] Worker claimed job`],
    };
    tx.set(jobsCol().doc(next.id), claimed);
    return claimed;
  });
}
