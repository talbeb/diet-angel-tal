import { afterEach, describe, expect, it } from 'vitest';
import app from '../src/index';
import { createTestEnv, jsonRequest } from './helpers';

let dispose: (() => Promise<void>) | undefined;

afterEach(async () => {
  await dispose?.();
  dispose = undefined;
});

describe('weight API', () => {
  it('upserts by date, lists entries by date, and deletes entries', async () => {
    const test = await createTestEnv();
    dispose = test.dispose;

    await app.fetch(jsonRequest('/api/weight', { date: '2026-05-02', weight: 81 }), test.env);
    const firstRes = await app.fetch(jsonRequest('/api/weight', { date: '2026-05-01', weight: 82 }), test.env);
    const updateRes = await app.fetch(jsonRequest('/api/weight', { date: '2026-05-01', weight: 80.5 }), test.env);

    expect(firstRes.status).toBe(201);
    expect(updateRes.status).toBe(201);

    const listRes = await app.fetch(new Request('http://local.test/api/weight'), test.env);
    expect(listRes.status).toBe(200);
    const entries = await listRes.json() as Array<Record<string, unknown>>;

    expect(entries.map((entry) => [entry.date, entry.weight])).toEqual([
      ['2026-05-01', 80.5],
      ['2026-05-02', 81],
    ]);
    expect(entries[0]._id).toEqual(expect.any(String));
    expect(entries[0].createdAt).toEqual(expect.any(String));

    const deleteRes = await app.fetch(
      new Request(`http://local.test/api/weight/${entries[0]._id}`, { method: 'DELETE' }),
      test.env,
    );

    expect(deleteRes.status).toBe(204);
    const afterDelete = await app.fetch(new Request('http://local.test/api/weight'), test.env);
    const remaining = await afterDelete.json() as Array<Record<string, unknown>>;
    expect(remaining.map((entry) => entry.date)).toEqual(['2026-05-02']);
  });
});
