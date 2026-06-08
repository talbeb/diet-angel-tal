import { afterEach, describe, expect, it } from 'vitest';
import app from '../src/index';
import { createTestEnv, jsonRequest } from './helpers';

let dispose: (() => Promise<void>) | undefined;

afterEach(async () => {
  await dispose?.();
  dispose = undefined;
});

describe('test support API', () => {
  it('is hidden unless the Worker is running in test mode', async () => {
    const test = await createTestEnv();
    dispose = test.dispose;

    const prodEnv = { ...test.env, ENVIRONMENT: 'production' };
    const res = await app.fetch(new Request('http://local.test/api/test/reset', { method: 'POST' }), prodEnv);

    expect(res.status).toBe(404);
  });

  it('resets mutable tables and seeds catalog items in test mode', async () => {
    const test = await createTestEnv();
    dispose = test.dispose;
    const env = { ...test.env, ENVIRONMENT: 'test' };

    await app.fetch(jsonRequest('/api/meals', { date: '2026-05-26', meal: 'pizza', time: '12:00' }), env);
    const seedRes = await app.fetch(jsonRequest('/api/test/seed-catalog', [
      {
        mealName: 'מלפפון',
        amount: 'ללא הגבלה',
        numberOfYellowStars: 0,
        numberOfRedStars: 0,
        free: true,
        category: 'ירקות',
      },
    ]), env);

    expect(seedRes.status).toBe(200);
    const resetRes = await app.fetch(new Request('http://local.test/api/test/reset', { method: 'POST' }), env);
    expect(resetRes.status).toBe(200);

    const mealsRes = await app.fetch(new Request('http://local.test/api/meals/2026-05-26'), env);
    const meals = await mealsRes.json() as unknown[];
    expect(meals).toEqual([]);
  });
});
