import { afterEach, describe, expect, it } from 'vitest';
import app from '../src/index';
import { createTestEnv, jsonRequest } from './helpers';

let dispose: (() => Promise<void>) | undefined;

afterEach(async () => {
  await dispose?.();
  dispose = undefined;
});

describe('meals API', () => {
  it('creates a meal and lists meals for a day ordered by time', async () => {
    const test = await createTestEnv();
    dispose = test.dispose;

    const createdRes = await app.fetch(
      jsonRequest('/api/meals', {
        date: '2026-05-26',
        meal: 'pizza',
        time: '12:30',
      }),
      test.env,
    );

    expect(createdRes.status).toBe(201);
    const created = await createdRes.json() as Record<string, unknown>;
    expect(created).toMatchObject({
      date: '2026-05-26',
      meal: 'pizza',
      amount: '',
      time: '12:30',
      yellowStars: 0,
      redStars: 2,
      free: '',
    });
    expect(created._id).toEqual(expect.any(String));
    expect(created.createdAt).toEqual(expect.any(String));

    await app.fetch(
      jsonRequest('/api/meals', {
        date: '2026-05-26',
        meal: 'salad',
        time: '08:00',
      }),
      test.env,
    );

    const listRes = await app.fetch(new Request('http://local.test/api/meals/2026-05-26'), test.env);
    expect(listRes.status).toBe(200);
    const meals = await listRes.json() as Array<Record<string, unknown>>;

    expect(meals.map((meal) => meal.meal)).toEqual(['salad', 'pizza']);
  });
});
