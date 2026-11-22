/**
 * Public origin customers browse on, used for Paystack's callback_url.
 *
 * Order matters: on Netlify the request URL can be the per-deploy address
 * (`<deploy-id>--site.netlify.app`), where the customer's session cookie does not exist,
 * so the callback page would think they are signed out. Prefer explicit config.
 *   1. APP_URL          — set this to the custom domain once connected.
 *   2. URL              — Netlify's main site address (set automatically by Netlify).
 *   3. request origin   — local development fallback.
 */
export function resolveAppOrigin(
  requestUrl: string,
  env: Record<string, string | undefined> = process.env
): string {
  for (const candidate of [env.APP_URL, env.URL]) {
    const origin = toOrigin(candidate);
    if (origin) return origin;
  }
  return new URL(requestUrl).origin;
}

function toOrigin(value: string | undefined): string | null {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.origin : null;
  } catch {
    return null;
  }
}
