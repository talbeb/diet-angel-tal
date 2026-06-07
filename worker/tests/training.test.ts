import { afterEach, describe, expect, it } from 'vitest';
import app from '../src/index';
import { createTestEnv, jsonRequest } from './helpers';

let dispose: (() => Promise<void>) | undefined;

afterEach(async () => {
  await dispose?.();
  dispose = undefined;
});

describe('training API', () => {
  it('creates trainings and lists only the requested Monday-to-Sunday week', async () => {
    const test = await createTestEnv();
    dispose = test.dispose;

    await app.fetch(jsonRequest('/api/training', {
      date: '2026-05-24',
      startTime: '08:00',
      endTime: '09:00',
      durationMin: 60,
    }), test.env);
    const createdRes = await app.fetch(jsonRequest('/api/training', {
      date: '2026-05-26',
      startTime: '09:00',
      endTime: '10:00',
      durationMin: 60,
    }), test.env);
    await app.fetch(jsonRequest('/api/training', {
      date: '2026-05-27',
      startTime: '07:00',
      endTime: '08:00',
      durationMin: 60,
    }), test.env);

    expect(createdRes.status).toBe(201);
    const created = await createdRes.json() as Record<string, unknown>;
    expect(created).toMatchObject({
      date: '2026-05-26',
      startTime: '09:00',
      endTime: '10:00',
      durationMin: 60,
      googleEventId: null,
    });

    const weekRes = await app.fetch(new Request('http://local.test/api/training/week?date=2026-05-26'), test.env);
    expect(weekRes.status).toBe(200);
    const week = await weekRes.json() as { trainings: Array<Record<string, unknown>>; weekStart: string; weekEnd: string };

    expect(week.weekStart).toBe('2026-05-25');
    expect(week.weekEnd).toBe('2026-05-31');
    expect(week.trainings.map((training) => [training.date, training.startTime])).toEqual([
      ['2026-05-26', '09:00'],
      ['2026-05-27', '07:00'],
    ]);
  });
});
