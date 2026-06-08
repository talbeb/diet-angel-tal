import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Miniflare } from 'miniflare';
import type { Bindings } from '../src/index';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(__dirname, '..', 'migrations');
const MIGRATIONS = ['0001_initial.sql', '0002_multi_user.sql'];

// Tests run with ENVIRONMENT=test so the auth seam honors the mock identity, and a
// default MOCK_USER_EMAIL so requests without an explicit X-Mock-User header still
// authenticate as a single user (preserving the original single-user test behavior).
export const TEST_USER_EMAIL = 'test@example.com';

export async function createTestEnv(): Promise<{ env: Bindings; dispose: () => Promise<void> }> {
  const mf = new Miniflare({
    modules: true,
    script: 'export default { fetch() { return new Response("ok") } }',
    d1Databases: ['DB'],
  });

  const db = await mf.getD1Database('DB');
  for (const file of MIGRATIONS) {
    const schema = await readFile(path.join(migrationsDir, file), 'utf8');
    for (const statement of schema.split(';').map((part) => part.trim()).filter(Boolean)) {
      await db.prepare(statement).run();
    }
  }

  return {
    env: { DB: db, ENVIRONMENT: 'test', MOCK_USER_EMAIL: TEST_USER_EMAIL },
    dispose: () => mf.dispose(),
  };
}

function authHeaders(mockUser?: string): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (mockUser) headers['X-Mock-User'] = mockUser;
  return headers;
}

export function jsonRequest(pathname: string, body: unknown, mockUser?: string): Request {
  return new Request(`http://local.test${pathname}`, {
    method: 'POST',
    headers: authHeaders(mockUser),
    body: JSON.stringify(body),
  });
}

export function putJsonRequest(pathname: string, body: unknown, mockUser?: string): Request {
  return new Request(`http://local.test${pathname}`, {
    method: 'PUT',
    headers: authHeaders(mockUser),
    body: JSON.stringify(body),
  });
}

/** GET/DELETE request optionally carrying an explicit mock identity. */
export function authedRequest(pathname: string, method: 'GET' | 'DELETE', mockUser?: string): Request {
  return new Request(`http://local.test${pathname}`, {
    method,
    headers: mockUser ? { 'X-Mock-User': mockUser } : {},
  });
}
