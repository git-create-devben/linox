/** A save was based on an older version than the one now stored. */
export class StaleSaveError extends Error {
  readonly code = 'STALE_SAVE';

  constructor() {
    super(
      'Someone changed this while you were editing. Load the latest version, then make your changes again.'
    );
    this.name = 'StaleSaveError';
  }
}

/** Refuse a save whose base is not the stored edit. Nothing to compare means nothing to refuse. */
export function assertNotStale(storedUpdatedAt: unknown, baseUpdatedAt?: string): void {
  if (typeof storedUpdatedAt !== 'string' || !storedUpdatedAt || baseUpdatedAt === undefined) return;
  if (storedUpdatedAt !== baseUpdatedAt) throw new StaleSaveError();
}

/** The current time, or 1 ms after `previous` if that is not later, so no two edits share a time. */
export function nextUpdatedAt(previous?: string): string {
  const now = Date.now();
  const last = previous ? Date.parse(previous) : NaN;
  return new Date(last >= now ? last + 1 : now).toISOString();
}

/** The version a save request says it was based on, or null if it does not say. */
export function readBaseUpdatedAt(baseUpdatedAt: unknown, updatedAt: unknown): string | null {
  const base = [baseUpdatedAt, updatedAt].find((value) => typeof value === 'string' && value);
  return typeof base === 'string' ? base : null;
}
