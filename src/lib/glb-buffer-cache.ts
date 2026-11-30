/** Keep a small recent set of downloaded garment meshes for instant return swaps. */
const buffers = new Map<string, Promise<ArrayBuffer>>();
const MAX_RECENT_GARMENTS = 6;

export function loadGlbBuffer(url: string): Promise<ArrayBuffer> {
  const cached = buffers.get(url);
  if (cached) {
    buffers.delete(url);
    buffers.set(url, cached);
    return cached;
  }
  const pending = fetch(url).then(async (response) => {
    if (!response.ok) throw new Error(`Unable to load 3D garment (${response.status})`);
    return response.arrayBuffer();
  }).catch((error) => {
    if (buffers.get(url) === pending) buffers.delete(url);
    throw error;
  });
  buffers.set(url, pending);
  if (buffers.size > MAX_RECENT_GARMENTS) buffers.delete(buffers.keys().next().value!);
  return pending;
}
