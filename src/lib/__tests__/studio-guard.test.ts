import { describe, expect, it } from 'vitest';
import { isSharedCacheSafeImage } from '@/lib/studio-guard';

describe('isSharedCacheSafeImage', () => {
  it('allows bundled and server-generated images', () => {
    expect(isSharedCacheSafeImage('/assets/maison/base.webp')).toBe(true);
    expect(isSharedCacheSafeImage('/api/studio/cache/tryon-abc.png')).toBe(true);
    expect(isSharedCacheSafeImage('/api/studio/assets/x.png')).toBe(true);
  });

  it('rejects customer uploads and external URLs', () => {
    expect(isSharedCacheSafeImage('data:image/png;base64,AAAA')).toBe(false);
    expect(isSharedCacheSafeImage('https://other-site.test/x.png')).toBe(false);
    expect(isSharedCacheSafeImage('//other-site.test/x.png')).toBe(false);
    expect(isSharedCacheSafeImage('/assets/../.env')).toBe(false);
    expect(isSharedCacheSafeImage('/assets/%2e%2e/x.png')).toBe(false);
  });
});
