import type { Context, MiddlewareHandler } from 'hono';
import type { Bindings } from './index';

// The single seam every authenticated request flows through. Today it trusts a
// Cloudflare Access JWT (verified against CF's public keys); migrating later to an
// in-app "Sign in with Google" flow only changes resolveEmail() — nothing downstream.

export type AuthVariables = { userId: string; email: string };
export type AppContext = Context<{ Bindings: Bindings; Variables: AuthVariables }>;

const ACCESS_HEADER = 'Cf-Access-Jwt-Assertion';
const MOCK_HEADER = 'X-Mock-User';
const JWKS_TTL_MS = 60 * 60 * 1000;

// Module scope persists across requests in a warm isolate, so the JWKS is fetched
// at most once per hour instead of once per request.
let jwksCache: { keys: Map<string, CryptoKey>; fetchedAt: number } | null = null;

function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function decodeJson(segment: string): Record<string, unknown> {
  return JSON.parse(new TextDecoder().decode(base64UrlToBytes(segment))) as Record<string, unknown>;
}

async function getKeys(teamDomain: string): Promise<Map<string, CryptoKey>> {
  if (jwksCache && Date.now() - jwksCache.fetchedAt < JWKS_TTL_MS) return jwksCache.keys;

  const res = await fetch(`${teamDomain}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error(`Failed to fetch Access JWKS: ${res.status}`);
  const jwks = await res.json<{ keys: Array<JsonWebKey & { kid: string }> }>();

  const keys = new Map<string, CryptoKey>();
  for (const jwk of jwks.keys) {
    const key = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    keys.set(jwk.kid, key);
  }
  jwksCache = { keys, fetchedAt: Date.now() };
  return keys;
}

/** Verify a Cloudflare Access JWT (signature + aud + exp) and return its email claim. */
async function verifyAccessJwt(token: string, teamDomain: string, aud: string): Promise<string> {
  const [headerPart, payloadPart, signaturePart] = token.split('.');
  if (!headerPart || !payloadPart || !signaturePart) throw new Error('malformed jwt');

  const header = decodeJson(headerPart);
  const payload = decodeJson(payloadPart);

  const keys = await getKeys(teamDomain);
  const key = keys.get(header.kid as string);
  if (!key) throw new Error('unknown signing key');

  const verified = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    base64UrlToBytes(signaturePart),
    new TextEncoder().encode(`${headerPart}.${payloadPart}`),
  );
  if (!verified) throw new Error('bad signature');

  const audClaim = payload.aud;
  const audList = Array.isArray(audClaim) ? audClaim : [audClaim];
  if (!audList.includes(aud)) throw new Error('aud mismatch');

  if (typeof payload.exp === 'number' && payload.exp * 1000 < Date.now()) throw new Error('expired');

  const email = payload.email;
  if (typeof email !== 'string' || !email) throw new Error('no email claim');
  return email;
}

/** Fail-closed: mock identities are only honored in explicit test/development. */
function mockAllowed(env: Bindings): boolean {
  return env.ENVIRONMENT === 'test' || env.ENVIRONMENT === 'development';
}

async function resolveEmail(c: AppContext): Promise<string | null> {
  if (mockAllowed(c.env)) {
    const mock = c.req.header(MOCK_HEADER) ?? c.env.MOCK_USER_EMAIL;
    if (mock) return mock;
  }

  const token = c.req.header(ACCESS_HEADER);
  if (!token || !c.env.CF_ACCESS_TEAM_DOMAIN || !c.env.CF_ACCESS_AUD) return null;

  try {
    return await verifyAccessJwt(token, c.env.CF_ACCESS_TEAM_DOMAIN, c.env.CF_ACCESS_AUD);
  } catch {
    return null;
  }
}

async function upsertUser(db: D1Database, email: string): Promise<string> {
  const existing = await db.prepare('SELECT id FROM users WHERE email = ?').bind(email).first<{ id: string }>();
  if (existing) return existing.id;

  const id = crypto.randomUUID();
  await db
    .prepare('INSERT INTO users (id, email, created_at) VALUES (?, ?, ?) ON CONFLICT(email) DO NOTHING')
    .bind(id, email, new Date().toISOString())
    .run();

  const row = await db.prepare('SELECT id FROM users WHERE email = ?').bind(email).first<{ id: string }>();
  return row!.id;
}

export const authMiddleware: MiddlewareHandler<{ Bindings: Bindings; Variables: AuthVariables }> = async (c, next) => {
  const email = await resolveEmail(c as AppContext);
  if (!email) return c.json({ error: 'Unauthorized' }, 401);

  const userId = await upsertUser(c.env.DB, email);
  c.set('userId', userId);
  c.set('email', email);
  await next();
};
