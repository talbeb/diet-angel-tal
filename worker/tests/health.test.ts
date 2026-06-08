import { describe, expect, it } from 'vitest';
import app from '../src/index';

describe('Cloudflare worker', () => {
  it('reports health through the public API', async () => {
    const res = await app.fetch(new Request('http://local.test/api/health'));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      ok: true,
      runtime: 'cloudflare-worker',
    });
  });
});
