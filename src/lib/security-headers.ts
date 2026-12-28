type HeaderEntry = { key: string; value: string };

/** Origin of an absolute http(s) URL, or null for relative/invalid values. */
function originOf(value: string | undefined): string | null {
  try {
    const parsed = new URL((value ?? '').trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.origin : null;
  } catch {
    return null;
  }
}

/**
 * Content-Security-Policy for pages. Limits where scripts load from and where page code can
 * send data, so injected markup cannot pull in a card skimmer or post customer details elsewhere.
 *
 * `'unsafe-inline'` stays for scripts because Next.js inlines its bootstrap data; removing it
 * needs per-request nonces. Everything else is limited to what the store uses:
 * Firebase sign-in (apis.google.com + the auth domain's popup frame) and Google Fonts.
 */
export function buildContentSecurityPolicy(
  env: Record<string, string | undefined> = process.env
): string {
  const isDev = env.NODE_ENV === 'development';
  const authDomain = (env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? '').trim();
  const authFrame = /^[a-z0-9.-]+$/i.test(authDomain) ? [`https://${authDomain}`] : [];
  const assetOrigins = [env.NEXT_PUBLIC_ASSET_BASE_URL, env.NEXT_PUBLIC_MAISON_ASSET_BASE_URL]
    .map(originOf)
    .filter((origin): origin is string => origin !== null);

  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': [
      "'self'",
      "'unsafe-inline'",
      'https://apis.google.com',
      ...(isDev ? ["'unsafe-eval'"] : []),
    ],
    'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    'font-src': ["'self'", 'data:', 'https://fonts.gstatic.com'],
    // Admins may link product photos from any https host.
    'img-src': ["'self'", 'data:', 'blob:', 'https:'],
    'media-src': ["'self'", 'blob:'],
    'connect-src': [
      "'self'",
      'blob:',
      'data:',
      'https://identitytoolkit.googleapis.com',
      'https://securetoken.googleapis.com',
      'https://firestore.googleapis.com',
      ...assetOrigins,
      ...(isDev ? ['ws:', 'wss:'] : []),
    ],
    'frame-src': authFrame.length > 0 ? authFrame : ["'none'"],
    'worker-src': ["'self'", 'blob:'],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };

  return Object.entries(directives)
    .map(([name, sources]) => `${name} ${sources.join(' ')}`)
    .join('; ');
}

/** Headers for every response. */
export const BASE_SECURITY_HEADERS: HeaderEntry[] = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
  // `allow-popups` keeps Google sign-in's popup working.
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
];
