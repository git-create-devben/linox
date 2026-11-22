import { describe, expect, it } from 'vitest';
import { contentTypeForFile } from '@/lib/content-type';
import { resolveStorageBucketName } from '@/lib/firebase-storage';
import { assertDocId } from '@/lib/firestore-transact';
import { computeLookCacheStats } from '@/lib/look-cache-stats';
import { lookCacheDocId } from '@/lib/look-cache-store';
import { MAISON_DEFAULT_LOOKS } from '@/lib/maison-data';
import { pickOldestQueued } from '@/lib/studio-jobs-store';
import { buildLookSignature, type LookCacheEntry, type StudioJob } from '@/lib/studio-types';
import { isInProcessStudioWorkerEnabled } from '@/lib/studio-worker-flag';

function job(id: string, status: StudioJob['status'], createdAt: string): StudioJob {
  return { id, type: 'prebake-looks', status, createdAt, updatedAt: createdAt, progress: 0, logs: [] };
}

describe('pickOldestQueued', () => {
  it('returns the oldest queued job (FIFO), ignoring other statuses', () => {
    const jobs = [
      job('new', 'queued', '2026-11-22T10:00:00.000Z'),
      job('run', 'running', '2026-11-22T08:00:00.000Z'),
      job('old', 'queued', '2026-11-22T09:00:00.000Z'),
    ];
    expect(pickOldestQueued(jobs)?.id).toBe('old');
    expect(pickOldestQueued([job('x', 'completed', '2026-01-01')])).toBeNull();
  });
});

describe('computeLookCacheStats', () => {
  it('counts sources, GLBs, preset coverage and latest prebake', () => {
    const presetKey = buildLookSignature('female', 'sora', MAISON_DEFAULT_LOOKS.female);
    const base = {
      gender: 'female' as const,
      influencerId: 'sora',
      look: MAISON_DEFAULT_LOOKS.female,
      frontImageUrl: '/x',
      spinFrames: [],
    };
    const entries: LookCacheEntry[] = [
      { ...base, key: presetKey, source: 'prebaked', glbUrl: '/g', updatedAt: '2026-11-02' },
      { ...base, key: 'other', source: 'prebaked', updatedAt: '2026-11-05' },
      { ...base, key: 'try', source: 'tryon', updatedAt: '2026-11-09' },
    ];
    const stats = computeLookCacheStats(entries);
    expect(stats).toMatchObject({
      totalCachedLooks: 3,
      prebakedCount: 2,
      tryonCount: 1,
      glbCount: 1,
      lastPrebakedAt: '2026-11-05',
    });
    expect(stats.presetCoverage.cached).toBe(1);
  });
});

describe('Firestore ids', () => {
  it('hashes look signatures into slash-free ids', () => {
    const id = lookCacheDocId('female|sora|t1|k/2|s|g');
    expect(id).toMatch(/^[a-f0-9]{64}$/);
    expect(lookCacheDocId('female|sora|t1|k/2|s|g')).toBe(id);
  });

  it('rejects document ids Firestore forbids', () => {
    expect(assertDocId('adm-tops-shirt-ab12')).toBe('adm-tops-shirt-ab12');
    for (const bad of ['', 'a/b', '.', '..', '__x__']) {
      expect(() => assertDocId(bad)).toThrow();
    }
  });
});

const env = (vars: Record<string, string>) => vars as unknown as NodeJS.ProcessEnv;

describe('resolveStorageBucketName', () => {
  it('prefers explicit config, then the project default bucket', () => {
    expect(resolveStorageBucketName(env({ FIREBASE_STORAGE_BUCKET: 'gs://custom' }))).toBe('custom');
    expect(
      resolveStorageBucketName(env({ NEXT_PUBLIC_FIREBASE_PROJECT_ID: 'linox-566da' }))
    ).toBe('linox-566da.firebasestorage.app');
    expect(() => resolveStorageBucketName(env({}))).toThrow();
  });
});

describe('isInProcessStudioWorkerEnabled', () => {
  it('is off in production unless explicitly enabled', () => {
    expect(isInProcessStudioWorkerEnabled(env({ NODE_ENV: 'production' }))).toBe(false);
    expect(isInProcessStudioWorkerEnabled(env({ NODE_ENV: 'production', STUDIO_WORKER_ENABLED: 'true' }))).toBe(true);
    expect(isInProcessStudioWorkerEnabled(env({ NODE_ENV: 'development' }))).toBe(true);
    expect(isInProcessStudioWorkerEnabled(env({ NODE_ENV: 'development', STUDIO_WORKER_ENABLED: '0' }))).toBe(false);
  });
});

describe('contentTypeForFile', () => {
  it('maps known extensions and falls back to octet-stream', () => {
    expect(contentTypeForFile('a.WEBP')).toBe('image/webp');
    expect(contentTypeForFile('m.glb')).toBe('model/gltf-binary');
    expect(contentTypeForFile('x.bin')).toBe('application/octet-stream');
  });
});
