import { afterEach, beforeEach, expect, it, vi } from 'vitest';
beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());
it('reuses downloaded bytes when switching back to a garment', async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
  vi.stubGlobal('fetch', fetcher);
  const { loadGlbBuffer } = await import('../glb-buffer-cache');
  const first = await loadGlbBuffer('/tee.glb');
  await loadGlbBuffer('/pants.glb');
  expect(await loadGlbBuffer('/tee.glb')).toBe(first);
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it('retries failed downloads instead of permanently caching the error', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce({ ok: false, status: 503 }).mockResolvedValueOnce({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
  vi.stubGlobal('fetch', fetcher);
  const { loadGlbBuffer } = await import('../glb-buffer-cache');
  await expect(loadGlbBuffer('/tee.glb')).rejects.toThrow('503');
  await expect(loadGlbBuffer('/tee.glb')).resolves.toBeInstanceOf(ArrayBuffer);
  expect(fetcher).toHaveBeenCalledTimes(2);
});
