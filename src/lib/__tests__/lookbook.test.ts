import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_LOOKBOOK_ENTRIES, type LookbookEntry } from '@/types/lookbook';
import {
  deriveLookTitleFromFilename,
  filterPublicLookbookConfig,
  isWideLook,
  listLookbookCollections,
  normalizeLookbookConfig,
} from '../lookbook-normalize';

const look = (patch: Partial<LookbookEntry> = {}): LookbookEntry => ({
  id: 'a',
  title: 'Look A',
  caption: '',
  collection: 'New Drop',
  imageUrl: '/a.webp',
  fit: 'cover',
  pieces: [],
  published: true,
  ...patch,
});

describe('lookbook', () => {
  it('ships sample looks whose photos exist and are marked as samples', () => {
    for (const entry of DEFAULT_LOOKBOOK_ENTRIES) {
      expect(entry.isPlaceholder).toBe(true);
      for (const src of [entry.imageUrl, entry.secondaryImageUrl]) {
        if (src) expect(existsSync(join(process.cwd(), 'public', src)), src).toBe(true);
      }
    }
  });

  it('uses the samples only when nothing was saved, and keeps an emptied lookbook empty', () => {
    expect(normalizeLookbookConfig({}).entries).toEqual(DEFAULT_LOOKBOOK_ENTRIES);
    expect(normalizeLookbookConfig({ entries: [] }).entries).toEqual([]);
  });

  it('drops looks without a usable photo and pieces without a name', () => {
    const { entries } = normalizeLookbookConfig({
      entries: [
        look({ imageUrl: 'javascript:alert(1)' }),
        look({ pieces: [{ label: 'Tee' }, { label: 'Cap', productRef: '' }, { label: '  ' }] }),
      ],
    });
    expect(entries).toHaveLength(1);
    expect(entries[0].pieces).toEqual([{ label: 'Tee' }, { label: 'Cap', productRef: '' }]);
  });

  it('gives duplicate looks unique ids and writes no undefined fields to Firestore', () => {
    const { entries } = normalizeLookbookConfig({
      entries: [look({ secondaryImageUrl: undefined }), look()],
    });
    expect(entries.map((e) => e.id)).toEqual(['a', 'a-2']);
    expect(Object.values(entries[0])).not.toContain(undefined);
  });

  it('hides unpublished and archived looks from the public page', () => {
    const config = normalizeLookbookConfig({
      entries: [look(), look({ id: 'b', published: false }), look({ id: 'c', archived: true })],
    });
    expect(filterPublicLookbookConfig(config).entries.map((e) => e.id)).toEqual(['a']);
  });

  it('names looks from readable filenames and numbers camera filenames', () => {
    expect(deriveLookTitleFromFilename('pink-star_tee.jpg', 3)).toBe('Pink Star Tee');
    expect(deriveLookTitleFromFilename('IMG_2041.jpg', 3)).toBe('Editorial Look 03');
  });

  it('widens two-angle and landscape looks and lists collections once', () => {
    expect(isWideLook(look({ secondaryImageUrl: '/b.webp' }))).toBe(true);
    expect(isWideLook(look({ width: 1800, height: 1200 }))).toBe(true);
    expect(isWideLook(look({ width: 1200, height: 1800 }))).toBe(false);
    expect(listLookbookCollections([look(), look({ collection: 'Denim' }), look()])).toEqual([
      'New Drop',
      'Denim',
    ]);
  });
});
