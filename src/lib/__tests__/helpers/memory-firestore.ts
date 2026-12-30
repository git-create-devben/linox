/** In-memory Firestore whose transactions conflict and retry, so races behave like the real one. */
export const db = {
  docs: new Map<string, unknown>(),
  versions: new Map<string, number>(),
  /** Calls that read outside a transaction. One call may bring back many documents. */
  reads: 0,
  failNextCommit: false,
  failNextQuery: false,
  /** The next commit is saved, but its reply is lost, so the callback runs again. */
  loseNextCommitReply: false,
  /** Runs once after a reply is lost, to land another change before the callback runs again. */
  afterLostReply: undefined as (() => void) | undefined,
  /** Runs once, just before the next commit is checked, to land a change mid-transaction. */
  beforeCommit: undefined as (() => void) | undefined,
  /** Every call from now on waits for ever. */
  hangs: false,
};

/** Never settles while `db.hangs` is set. */
const answered = async () => {
  if (db.hangs) await new Promise<never>(() => undefined);
};

export function resetMemoryFirestore(): void {
  db.docs.clear();
  db.versions.clear();
  db.reads = 0;
  db.failNextCommit = false;
  db.failNextQuery = false;
  db.loseNextCommitReply = false;
  db.afterLostReply = undefined;
  db.beforeCommit = undefined;
  db.hangs = false;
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
  get: async () => {
    await answered();
    db.reads += 1;
    return read(path);
  },
  create: async (value: unknown) => {
    if (db.docs.has(path)) throw new Error('already exists');
    write(path, value);
  },
  delete: async () => remove(path),
});
type Ref = Pick<ReturnType<typeof doc>, 'path'>;

type Data = Record<string, string | number>;
interface QueryShape {
  filters: [string, unknown][];
  atMost?: [string, string | number];
  order?: [string, 'asc' | 'desc'];
  max?: number;
}

/**
 * Equality filters, one sort field and a limit, or a single `<=` filter: the queries the stores
 * use. As in Firestore, sorting leaves out documents without the field and breaks ties by path,
 * and a range on one field together with a filter on another needs an index the project lacks.
 */
/** A dot leads into a map, as in Firestore. */
const valueAt = (from: unknown, field: string): unknown =>
  field.split('.').reduce<unknown>((value, key) => (value as Data | undefined)?.[key], from);

const query = (name: string, shape: QueryShape) => ({
  where: (field: string, op: '==' | '<=', value: unknown) =>
    op === '<='
      ? query(name, { ...shape, atMost: [field, value as string | number], order: [field, 'asc'] })
      : query(name, { ...shape, filters: [...shape.filters, [field, value]] }),
  orderBy: (field: string, direction: 'asc' | 'desc' = 'asc') =>
    query(name, { ...shape, order: [field, direction] }),
  limit: (max: number) => query(name, { ...shape, max }),
  get: async () => {
    await answered();
    db.reads += 1;
    if (db.failNextQuery) {
      db.failNextQuery = false;
      throw new Error('query failed');
    }
    let paths = [...db.docs.keys()].filter((path) => path.startsWith(`${name}/`));
    const data = (path: string) => db.docs.get(path) as Data;
    paths = paths.filter((path) => shape.filters.every(([f, v]) => valueAt(data(path), f) === v));
    if (shape.atMost) {
      const [field, max] = shape.atMost;
      if (shape.filters.length > 0 || shape.order?.[0] !== field) {
        throw new Error('The query requires an index');
      }
      // As in Firestore, a range matches values of its own type only.
      paths = paths.filter((path) => {
        const held = data(path)[field];
        return typeof held === typeof max && held <= max;
      });
    }
    if (shape.order) {
      const [field, direction] = shape.order;
      const sign = direction === 'asc' ? 1 : -1;
      const compare = (a: string | number, b: string | number) => (a < b ? -1 : a > b ? 1 : 0);
      paths = paths.filter((path) => data(path)[field] !== undefined);
      paths.sort((a, b) => sign * (compare(data(a)[field], data(b)[field]) || compare(a, b)));
    }
    const docs = paths.slice(0, shape.max).map((path) => read(path));
    return { docs, empty: docs.length === 0, size: docs.length };
  },
});

const collection = (name: string) => ({
  ...query(name, { filters: [] }),
  doc: (id: string) => doc(`${name}/${id}`),
});

const batch = () => {
  const writes: (() => void)[] = [];
  return {
    set: (ref: Ref, value: unknown) => void writes.push(() => write(ref.path, value)),
    delete: (ref: Ref) => void writes.push(() => remove(ref.path)),
    commit: async () => {
      for (const apply of writes) apply();
    },
  };
};

async function runTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
  await answered();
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
    if (db.loseNextCommitReply) {
      db.loseNextCommitReply = false;
      const land = db.afterLostReply;
      db.afterLostReply = undefined;
      land?.();
      continue;
    }
    return result;
  }
}

const getAll = async (...refs: Ref[]) => {
  await answered();
  db.reads += 1;
  return refs.map((ref) => read(ref.path));
};

/** Stand-in for `@/lib/firebase-admin`; use from a `vi.mock` factory. */
export function memoryFirebaseAdmin() {
  return { getFirebaseAdminDb: () => ({ doc, collection, batch, getAll, runTransaction }) };
}
