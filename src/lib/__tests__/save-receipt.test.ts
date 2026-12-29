import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** What each run of the callback finds when it looks for the receipt, and how the clean-up ends. */
const store = vi.hoisted(() => ({
  found: [] as boolean[],
  cleanUp: (): Promise<unknown> => Promise.resolve(),
}));
vi.mock('@/lib/firebase-admin', () => ({
  getFirebaseAdminDb: () => ({
    collection: () => ({ doc: () => ({ delete: () => store.cleanUp() }) }),
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      let result = await fn({ set: () => undefined });
      for (const exists of store.found) {
        result = await fn({ get: async () => ({ exists }), set: () => undefined });
      }
      return result;
    },
  }),
}));

import { runRecognisedTransaction } from '@/lib/save-receipt';

beforeEach(() => {
  vi.useFakeTimers();
  store.found = [];
  store.cleanUp = () => Promise.resolve();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('runRecognisedTransaction', () => {
  it('still knows its own save when an earlier rerun did not find the receipt', async () => {
    // The first commit can land after the second run has looked for it.
    store.found = [false, true];
    const run = vi
      .fn()
      .mockResolvedValueOnce({ wrote: true, result: 'saved' })
      .mockResolvedValue({ wrote: false, result: 'nothing to save' });
    expect(await runRecognisedTransaction(run)).toBe('saved');
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('waits at most 2 seconds for the receipt to be deleted', async () => {
    store.cleanUp = () => new Promise(() => undefined);
    const done = vi.fn();
    void runRecognisedTransaction(async () => ({ wrote: true, result: 'saved' })).then(done);
    await vi.advanceTimersByTimeAsync(1900);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    expect(done).toHaveBeenCalledWith('saved');
  });

  it('leaves no timer behind, and a failed clean-up does not undo the save', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    store.cleanUp = () => Promise.reject(new Error('secret-host'));
    expect(await runRecognisedTransaction(async () => ({ wrote: true, result: 1 }))).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret-host');
  });
});
