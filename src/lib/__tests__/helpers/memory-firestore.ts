/** In-memory Firestore whose transactions conflict and retry, so races behave like the real one. */
export const db = {
  docs: new Map<string, unknown>(),
  versions: new Map<string, number>(),
  failNextCommit: false,
  /** Runs once, just before the next commit is checked, to land a change mid-transaction. */
  beforeCommit: undefined as (() => void) | undefined,
};

export function resetMemoryFirestore(): void {
  db.docs.clear();
  db.versions.clear();
  db.failNextCommit = false;
  db.beforeCommit = undefined;
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const read = (path: string) => {
  const value = structuredClone(db.docs.get(path));
  return { exists: value !== undefined, data: () => value };
};
const bump = (path: string) => db.versions.set(path, (db.versions.get(path) ?? 0) + 1);
const write = (path: string, value: unknown) => {
  db.docs.set(path, JSON.parse(JSON.stringify(value)));
  bump(path);
};
const remove = (path: string) => {
  db.docs.delete(path);
  bump(path);
};
const doc = (path: string) => ({ path, get: async () => read(path) });
type Ref = ReturnType<typeof doc>;

const collection = (name: string) => ({
  doc: (id: string) => doc(`${name}/${id}`),
  get: async () => ({
    docs: [...db.docs.keys()]
      .filter((path) => path.startsWith(`${name}/`))
      .map((path) => read(path)),
  }),
});

const batch = () => {
  const writes: [string, unknown][] = [];
  return {
    set: (ref: Ref, value: unknown) => void writes.push([ref.path, value]),
    commit: async () => {
      for (const [path, value] of writes) write(path, value);
    },
  };
};

async function runTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
  for (;;) {
    const seen = new Map<string, number>();
    const writes: (() => void)[] = [];
    const written: string[] = [];
    const result = await fn({
      get: async (ref: Ref) => {
        if (written.length > 0) throw new Error('Firestore requires all reads before writes');
        seen.set(ref.path, db.versions.get(ref.path) ?? 0);
        const snap = read(ref.path);
        await tick();
        return snap;
      },
      set: (ref: Ref, value: unknown) => {
        written.push(ref.path);
        writes.push(() => write(ref.path, value));
      },
      delete: (ref: Ref) => {
        written.push(ref.path);
        writes.push(() => remove(ref.path));
      },
    });
    await tick();
    const hook = db.beforeCommit;
    db.beforeCommit = undefined;
    hook?.();
    if ([...seen].some(([path, version]) => (db.versions.get(path) ?? 0) !== version)) continue;
    if (db.failNextCommit) {
      db.failNextCommit = false;
      throw new Error('commit failed');
    }
    for (const apply of writes) apply();
    return result;
  }
}

/** Stand-in for `@/lib/firebase-admin`; use from a `vi.mock` factory. */
export function memoryFirebaseAdmin() {
  return { getFirebaseAdminDb: () => ({ doc, collection, batch, runTransaction }) };
}
