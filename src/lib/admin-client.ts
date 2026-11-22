'use client';

/**
 * Perform an authenticated same-origin request to `/api/admin/*`.
 * Authentication is carried automatically by the server-set HttpOnly `linox_session` cookie
 * (no auth tokens are read from localStorage, sessionStorage, or IndexedDB).
 */
export async function adminFetch(
  _getIdToken: ((forceRefresh?: boolean) => Promise<string | null>) | null | undefined,
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  return fetch(input, {
    ...init,
    credentials: 'same-origin',
  });
}
