/** Photos for pictures. The server fetches them itself, so only from the LINØX site. */
import sharp from 'sharp';
import { cropArea } from '@/lib/photo-crop';
import type { PhotoCrop } from '@/lib/photo-crop';
import { photoAddress } from '@/mcp-card/card-calls';

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
/** Enough for a photo from a 12-megapixel phone. Decoding one takes about 50 MB of memory. */
const MAX_PIXELS = 12_500_000;
const DECODED_AT_ONCE = 2;
/** For all photos of a picture together. */
const PHOTOS_LIMIT_MS = 3000;
/** Never SVG: it is a document, which can name other files. */
const PHOTO_FORMATS = new Set<string | undefined>(['jpeg', 'png', 'webp', 'gif', 'avif', 'heif']);

/** The place for one photo, in the proportions of a sheet's pictures. */
export const TILE = { width: 210, height: 270, color: '#edf1f3' };

export interface PhotoRef {
  imageUrl?: string;
  /** Used when there is no image. */
  crop?: PhotoCrop;
}

export const photoKey = ({ imageUrl, crop }: PhotoRef): string =>
  imageUrl || (crop ? `${crop.index} ${crop.sheet}` : '');

async function download(address: string, signal: AbortSignal): Promise<Buffer | null> {
  // An address that leads elsewhere is refused, since elsewhere may be anywhere.
  const res = await fetch(address, { redirect: 'error', cache: 'no-store', signal });
  const reader = res.ok ? res.body?.getReader() : undefined;
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks);
    size += value.byteLength;
    if (size > MAX_PHOTO_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
}

/** Run at most `most` pieces of work at the same time. The others wait for a turn. */
export function takeTurns(most: number) {
  const waiting: (() => void)[] = [];
  let free = most;
  return async <T>(work: () => Promise<T>): Promise<T> => {
    if (free > 0) free -= 1;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else free += 1;
    }
  };
}
/** Shared by all requests, since they share the memory too. */
const decode = takeTurns(DECODED_AT_ONCE);

async function toTile(bytes: Buffer, crop: PhotoCrop | undefined): Promise<string | null> {
  const photo = sharp(bytes, { limitInputPixels: MAX_PIXELS });
  const { format, width, height } = await photo.metadata();
  if (!PHOTO_FORMATS.has(format) || !width || !height) return null;
  const part = crop ? photo.extract(cropArea(crop.index, width, height)) : photo.rotate();
  const tile = await part
    .resize(TILE.width, TILE.height, { fit: crop ? 'fill' : 'contain', background: TILE.color })
    .flatten({ background: TILE.color })
    .jpeg({ quality: 82 })
    .toBuffer();
  return `data:image/jpeg;base64,${tile.toString('base64')}`;
}

/**
 * The photos as data, by `photoKey`. One that is missing, broken, too large, too slow or on another
 * site is left out.
 */
export async function loadPhotos(
  wanted: PhotoRef[],
  site: string | undefined
): Promise<Map<string, string>> {
  const loaded = new Map<string, string>();
  if (!site) return loaded;
  const signal = AbortSignal.timeout(PHOTOS_LIMIT_MS);
  const timeIsUp = new Promise<void>((resolve) => {
    signal.addEventListener('abort', () => resolve(), { once: true });
  });
  // Many rail pieces share one sheet.
  const downloads = new Map<string, Promise<Buffer | null>>();
  const load = async (ref: PhotoRef) => {
    const crop = ref.imageUrl ? undefined : ref.crop;
    const stored = ref.imageUrl || crop?.sheet;
    const address = stored && photoAddress(stored, site);
    if (!address) return;
    const bytes = downloads.get(address) ?? download(address, signal);
    downloads.set(address, bytes);
    const file = await bytes;
    const tile = file && (await decode(async () => (signal.aborted ? null : toTile(file, crop))));
    if (tile) loaded.set(photoKey(ref), tile);
  };
  const refs = new Map(wanted.map((ref) => [photoKey(ref), ref]));
  await Promise.race([Promise.allSettled([...refs.values()].map(load)), timeIsUp]);
  // A copy, so that a photo which arrives later changes nothing.
  return new Map(loaded);
}
