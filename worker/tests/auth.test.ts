import { afterEach, describe, expect, it } from 'vitest';
import app from '../src/index';
import { authedRequest, createTestEnv, jsonRequest } from './helpers';

let dispose: (() => Promise<void>) | undefined;

afterEach(async () => {
  await dispose?.();
  dispose = undefined;
});

describe('auth + per-user isolation', () => {
  it('rejects unauthenticated requests to personal routes with 401', async () => {
    const test = await createTestEnv();
    dispose = test.dispose;

    // Simulate production: no mock fallback, no Access token.
    const prodEnv = { ...test.env, ENVIRONMENT: 'production', MOCK_USER_EMAIL: undefined };
    const res = await app.fetch(new Request('http://local.test/api/meals/2026-05-26'), prodEnv);

    expect(res.status).toBe(401);
  });

  it('leaves global routes open without auth', async () => {
    const test = await createTestEnv();
    dispose = test.dispose;

    const prodEnv = { ...test.env, ENVIRONMENT: 'production', MOCK_USER_EMAIL: undefined };
    const res = await app.fetch(new Request('http://local.test/api/meal-catalog'), prodEnv);

    expect(res.status).toBe(200);
  });

  it('isolates data between users', async () => {
    const test = await createTestEnv();
    dispose = test.dispose;

    // User A creates a meal.
    const created = await app.fetch(
      jsonRequest('/api/meals', { date: '2026-05-26', meal: 'pizza', time: '12:30' }, 'a@example.com'),
      test.env,
    );
    expect(created.status).toBe(201);

    // User B sees nothing for that day.
    const bView = await app.fetch(authedRequest('/api/meals/2026-05-26', 'GET', 'b@example.com'), test.env);
    expect(bView.status).toBe(200);
    expect(await bView.json()).toEqual([]);

    // User A still sees their meal.
    const aView = await app.fetch(authedRequest('/api/meals/2026-05-26', 'GET', 'a@example.com'), test.env);
    const aMeals = (await aView.json()) as Array<Record<string, unknown>>;
    expect(aMeals).toHaveLength(1);
    expect(aMeals[0].meal).toBe('pizza');
  });

  it('keeps settings per-user', async () => {
    const test = await createTestEnv();
    dispose = test.dispose;

    await app.fetch(
      new Request('http://local.test/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Mock-User': 'a@example.com' },
        body: JSON.stringify({
          weightGoal: 70,
          maxYellowStars: 5,
          maxRedStars: 4,
          trainingsPerWeek: 3,
          preferredDays: [1, 3],
          preferredTimeFrom: '07:00',
          preferredTimeTo: '21:00',
          sessionDurationMin: 60,
        }),
      }),
      test.env,
    );

    // User B gets fresh defaults, not user A's settings.
    const bRes = await app.fetch(authedRequest('/api/settings', 'GET', 'b@example.com'), test.env);
    const bSettings = (await bRes.json()) as Record<string, unknown>;
    expect(bSettings.weightGoal).toBeNull();

    // User A reads back their own value.
    const aRes = await app.fetch(authedRequest('/api/settings', 'GET', 'a@example.com'), test.env);
    const aSettings = (await aRes.json()) as Record<string, unknown>;
    expect(aSettings.weightGoal).toBe(70);
  });
});
