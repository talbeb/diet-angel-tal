import { afterEach, describe, expect, it, vi } from 'vitest';
import app from '../src/index';
import { createTestEnv, jsonRequest } from './helpers';

let dispose: (() => Promise<void>) | undefined;

afterEach(async () => {
  await dispose?.();
  dispose = undefined;
  vi.unstubAllGlobals();
});

describe('analysis API', () => {
  it('proxies compact base64 image JSON to the AI endpoint and returns ingredients', async () => {
    const test = await createTestEnv();
    dispose = test.dispose;

    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      content: [
        {
          type: 'text',
          text: JSON.stringify([
            { name: 'אורז', amount: '200g', kcal: 260, dominant_macro: 'carb' },
          ]),
        },
      ],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));
    vi.stubGlobal('fetch', fetchMock);

    const res = await app.fetch(
      jsonRequest('/api/analyze-image', {
        imageBase64: 'abc123',
        mimeType: 'image/jpeg',
      }),
      { ...test.env, ANTHROPIC_API_KEY: 'test-key' },
    );

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      ingredients: [
        { name: 'אורז', amount: '200g', kcal: 260, dominant_macro: 'carb' },
      ],
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://www.wixapis.com/anthropic/v1/messages');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      'Content-Type': 'application/json',
      'x-api-key': 'test-key',
    });
    const payload = JSON.parse(init.body as string);
    expect(payload.messages[0].content[0].source).toEqual({
      type: 'base64',
      media_type: 'image/jpeg',
      data: 'abc123',
    });
  });

  it('saves analyzed meals through the same daily meals store', async () => {
    const test = await createTestEnv();
    dispose = test.dispose;

    const createRes = await app.fetch(
      jsonRequest('/api/analyze/add-meal', {
        date: '2026-05-26',
        time: '13:15',
        name: 'ארוחת צהריים',
        yellowStars: 1.4,
        redStars: 3.6,
      }),
      test.env,
    );

    expect(createRes.status).toBe(201);
    const created = await createRes.json() as Record<string, unknown>;
    expect(created).toMatchObject({
      date: '2026-05-26',
      meal: 'analyzed',
      time: '13:15',
      yellowStars: 1,
      redStars: 4,
      free: 'ארוחת צהריים',
    });
  });
});
