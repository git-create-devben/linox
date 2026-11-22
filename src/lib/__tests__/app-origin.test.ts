import { describe, expect, it } from 'vitest';
import { resolveAppOrigin } from '@/lib/app-origin';

const DEPLOY_PERMALINK = 'https://6b030053313dd8d4e4db4cf0--linoxapp.netlify.app/api/checkout/initialize';

describe('resolveAppOrigin', () => {
  it('prefers APP_URL (custom domain) and strips any path or trailing slash', () => {
    expect(
      resolveAppOrigin(DEPLOY_PERMALINK, { APP_URL: 'https://linox.ng/', URL: 'https://linoxapp.netlify.app' })
    ).toBe('https://linox.ng');
  });

  it("falls back to Netlify's main site URL, not the per-deploy address", () => {
    expect(resolveAppOrigin(DEPLOY_PERMALINK, { URL: 'https://linoxapp.netlify.app' })).toBe(
      'https://linoxapp.netlify.app'
    );
  });

  it('uses the request origin only when nothing is configured (local dev)', () => {
    expect(resolveAppOrigin('http://localhost:8199/api/checkout/initialize', {})).toBe(
      'http://localhost:8199'
    );
  });

  it('ignores blank or malformed config values', () => {
    expect(
      resolveAppOrigin('http://localhost:8199/x', { APP_URL: '  ', URL: 'not a url' })
    ).toBe('http://localhost:8199');
    expect(resolveAppOrigin('http://localhost:8199/x', { APP_URL: 'javascript:alert(1)' })).toBe(
      'http://localhost:8199'
    );
  });
});
