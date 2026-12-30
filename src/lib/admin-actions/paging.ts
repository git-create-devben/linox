/** One page of a list, counted from 1. A page past the end is empty. */
export function takePage<T>(entries: T[], page = 1, limit: number): T[] {
  const size = Math.max(1, limit);
  const start = (Math.max(1, page) - 1) * size;
  return entries.slice(start, start + size);
}
