import { beforeEach, describe, expect, it, vi } from 'vitest';

/** In-memory Firestore whose transactions conflict and retry, so races behave like the real one. */
const db = vi.hoisted(() => ({
  docs: new Map<string, unknown>(),
  versions: new Map<string, number>(),
  failNextCommit: false,
}));

vi.mock('@/lib/firebase-admin', () => {
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  const read = (path: string) => {
    const value = structuredClone(db.docs.get(path));
    return { exists: value !== undefined, data: () => value };
  };
  const write = (path: string, value: unknown) => {
    db.docs.set(path, JSON.parse(JSON.stringify(value)));
    db.versions.set(path, (db.versions.get(path) ?? 0) + 1);
  };
  const doc = (path: string) => ({ path, get: async () => read(path) });
  type Ref = ReturnType<typeof doc>;
  return {
    getFirebaseAdminDb: () => ({
      doc,
      runTransaction: async <T,>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
        for (;;) {
          const seen = new Map<string, number>();
          const writes: [string, unknown][] = [];
          const result = await fn({
            get: async (ref: Ref) => {
              if (writes.length > 0) throw new Error('Firestore requires all reads before writes');
              seen.set(ref.path, db.versions.get(ref.path) ?? 0);
              const snap = read(ref.path);
              await tick();
              return snap;
            },
            set: (ref: Ref, value: unknown) => void writes.push([ref.path, value]),
          });
          await tick();
          if ([...seen].some(([path, version]) => (db.versions.get(path) ?? 0) !== version)) continue;
          if (db.failNextCommit) {
            db.failNextCommit = false;
            throw new Error('commit failed');
          }
          for (const [path, value] of writes) write(path, value);
          return result;
        }
      },
    }),
  };
});

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/admin-auth', () => ({
  verifyAdminRequest: async () => ({ ok: true, admin: { uid: 'u1', email: 'admin@linox.test' } }),
}));

import { PUT as putHomepage } from '@/app/api/admin/homepage/route';
import { PUT as putLookbook } from '@/app/api/admin/lookbook/route';
import { HOMEPAGE_DOC_PATH } from '@/lib/homepage-store';
import { LOOKBOOK_DOC_PATH } from '@/lib/lookbook-store';

const STORED = '2026-01-01T00:00:00.000Z';
const OLDER = '2025-01-01T00:00:00.000Z';
const MESSAGE =
  'Someone changed this while you were editing. Load the latest version, then make your changes again.';

const request = (body: unknown) =>
  new Request('https://linox.test/api', { method: 'PUT', body: JSON.stringify(body) });

beforeEach(() => {
  db.docs.clear();
  db.versions.clear();
  db.failNextCommit = false;
});

describe.each([
  { name: 'homepage', PUT: putHomepage, path: HOMEPAGE_DOC_PATH },
  { name: 'lookbook', PUT: putLookbook, path: LOOKBOOK_DOC_PATH },
])('PUT /api/admin/$name', ({ PUT, path }) => {
  beforeEach(() => db.docs.set(path, { updatedAt: STORED }));

  it('answers 409 STALE_SAVE with the message above', async () => {
    const res = await PUT(request({ baseUpdatedAt: OLDER }));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'STALE_SAVE', message: MESSAGE });
    expect(db.docs.get(path)).toEqual({ updatedAt: STORED });
  });

  it("uses baseUpdatedAt from the body, and falls back to the body's updatedAt", async () => {
    expect((await PUT(request({ baseUpdatedAt: OLDER, updatedAt: STORED }))).status).toBe(409);
    expect((await PUT(request({ updatedAt: OLDER }))).status).toBe(409);
    expect((await PUT(request({ baseUpdatedAt: STORED, updatedAt: OLDER }))).status).toBe(200);
    db.docs.set(path, { updatedAt: STORED });
    expect((await PUT(request({ updatedAt: STORED }))).status).toBe(200);
  });

  it('answers 400 INVALID_PAYLOAD when neither is a non-empty string', async () => {
    for (const body of [{}, { baseUpdatedAt: '', updatedAt: '' }, { baseUpdatedAt: 5 }]) {
      const res = await PUT(request(body));
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: 'INVALID_PAYLOAD' });
    }
    expect(db.docs.get(path)).toEqual({ updatedAt: STORED });
  });

  it('does not store baseUpdatedAt', async () => {
    expect((await PUT(request({ baseUpdatedAt: STORED }))).status).toBe(200);
    expect(db.docs.get(path)).not.toHaveProperty('baseUpdatedAt');
  });
});

describe('homepage reply', () => {
  it('the homepage reply contains the saved config and stockKept', async () => {
    db.docs.set(HOMEPAGE_DOC_PATH, { updatedAt: STORED });
    const res = await putHomepage(request({ baseUpdatedAt: STORED }));
    const data = await res.json();
    expect(data.stockKept).toBe(false);
    expect(data.config).toEqual(db.docs.get(HOMEPAGE_DOC_PATH));
  });
});
