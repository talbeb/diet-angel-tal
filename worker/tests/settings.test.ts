import { afterEach, describe, expect, it } from 'vitest';
import app from '../src/index';
import { createTestEnv, putJsonRequest } from './helpers';

let dispose: (() => Promise<void>) | undefined;

afterEach(async () => {
  await dispose?.();
  dispose = undefined;
});

describe('settings API', () => {
  it('returns defaults, saves settings, and never exposes calendar tokens', async () => {
    const test = await createTestEnv();
    dispose = test.dispose;

    const initialRes = await app.fetch(new Request('http://local.test/api/settings'), test.env);
    expect(initialRes.status).toBe(200);
    const initial = await initialRes.json() as Record<string, unknown>;
    expect(initial).toMatchObject({
      weightGoal: null,
      maxYellowStars: null,
      maxRedStars: null,
      trainingsPerWeek: null,
      preferredDays: [],
      preferredTimeFrom: null,
      preferredTimeTo: null,
      sessionDurationMin: null,
    });
    expect(initial).not.toHaveProperty('googleCalendarRefreshToken');

    const savedRes = await app.fetch(
      putJsonRequest('/api/settings', {
        weightGoal: 70,
        maxYellowStars: 5,
        maxRedStars: 4,
        trainingsPerWeek: 3,
        preferredDays: [0, 2, 4],
        preferredTimeFrom: '07:00',
        preferredTimeTo: '21:00',
        sessionDurationMin: 60,
      }),
      test.env,
    );

    expect(savedRes.status).toBe(200);
    const saved = await savedRes.json() as Record<string, unknown>;
    expect(saved).toMatchObject({
      weightGoal: 70,
      maxYellowStars: 5,
      maxRedStars: 4,
      trainingsPerWeek: 3,
      preferredDays: [0, 2, 4],
      preferredTimeFrom: '07:00',
      preferredTimeTo: '21:00',
      sessionDurationMin: 60,
    });
    expect(saved).not.toHaveProperty('googleCalendarRefreshToken');
  });
});
