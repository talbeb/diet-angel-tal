const BASE = '/api';

/**
 * Wrapper around fetch for all `/api` calls.
 *
 * Auth is handled at the Cloudflare edge (Access injects a verified JWT into requests),
 * so there are no tokens to attach here. The one thing we handle is an expired Access
 * session: the Worker replies 401, and we reload so the edge re-runs the login redirect.
 */
export async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(`${BASE}${path}`, init);
  if (res.status === 401) {
    window.location.reload();
    // Never resolve — the page is navigating away to the Access login.
    await new Promise<never>(() => {});
  }
  return res;
}
