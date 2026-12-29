/** In-memory Firestore whose transactions conflict and retry, so races behave like the real one. */
export const db = {
  docs: new Map<string, unknown>(),
  versions: new Map<string, number>(),
  failNextCommit: false,
  failNextQuery: false,
  /** Runs once, just before the next commit is checked, to land a change mid-transaction. */
  beforeCommit: undefined as (() => void) | undefined,
};

export function resetMemoryFirestore(): void {
  db.docs.clear();
  db.versions.clear();
  db.failNextCommit = false;
  db.failNextQuery = false;
  db.beforeCommit = undefined;
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const read = (path: string) => {
  const value = structuredClone(db.docs.get(path));
  return { exists: value !== undefined, ref: { path }, data: () => value };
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
const doc = (path: string) => ({
  path,
  get: async () => read(path),
  create: async (value: unknown) => {
    if (db.docs.has(path)) throw new Error('already exists');
    write(path, value);
  },
});
type Ref = Pick<ReturnType<typeof doc>, 'path'>;

type Data = Record<string, string | number>;
interface QueryShape {
  filters: [string, unknown][];
  order?: [string, 'asc' | 'desc'];
  max?: number;
}

/**
 * Equality filters, one sort field and a limit: the queries the stores use. As in Firestore,
 * sorting leaves out documents without the field and breaks ties by path.
 */
const query = (name: string, shape: QueryShape) => ({
  where: (field: string, op: '==', value: unknown) =>
    query(name, { ...shape, filters: [...shape.filters, [field, value]] }),
  orderBy: (field: string, direction: 'asc' | 'desc' = 'asc') =>
    query(name, { ...shape, order: [field, direction] }),
  limit: (max: number) => query(name, { ...shape, max }),
  /** Matching documents, read without waiting so a commit can check them and write at once. */
  paths: () => {
    let paths = [...db.docs.keys()].filter((path) => path.startsWith(`${name}/`));
    const data = (path: string) => db.docs.get(path) as Data;
    paths = paths.filter((path) => shape.filters.every(([f, v]) => data(path)[f] === v));
    if (shape.order) {
      const [field, direction] = shape.order;
      const sign = direction === 'asc' ? 1 : -1;
      const compare = (a: string | number, b: string | number) => (a < b ? -1 : a > b ? 1 : 0);
      paths = paths.filter((path) => data(path)[field] !== undefined);
      paths.sort((a, b) => sign * (compare(data(a)[field], data(b)[field]) || compare(a, b)));
    }
    return paths.slice(0, shape.max);
  },
  async get() {
    if (db.failNextQuery) {
      db.failNextQuery = false;
      throw new Error('query failed');
    }
    const docs = this.paths().map((path) => read(path));
    return { docs, empty: docs.length === 0, size: docs.length };
  },
});

const collection = (name: string) => ({
  ...query(name, { filters: [] }),
  doc: (id: string) => doc(`${name}/${id}`),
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
    const queries: { paths: () => string[]; found: string }[] = [];
    const writes: (() => void)[] = [];
    const written: string[] = [];
    const result = await fn({
      get: async (ref: Ref | ReturnType<typeof query>) => {
        if (written.length > 0) throw new Error('Firestore requires all reads before writes');
        if (!('path' in ref)) {
          const paths = ref.paths();
          queries.push({ paths: ref.paths, found: paths.join() });
          for (const path of paths) seen.set(path, db.versions.get(path) ?? 0);
          const result = await ref.get();
          await tick();
          return result;
        }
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
    if (queries.some(({ paths, found }) => paths().join() !== found)) continue;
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
