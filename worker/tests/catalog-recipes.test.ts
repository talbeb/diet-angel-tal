import { afterEach, describe, expect, it } from 'vitest';
import app from '../src/index';
import { createTestEnv } from './helpers';

let dispose: (() => Promise<void>) | undefined;

afterEach(async () => {
  await dispose?.();
  dispose = undefined;
});

describe('catalog and recipes APIs', () => {
  it('filters meal catalog items by search, category, and free flag', async () => {
    const test = await createTestEnv();
    dispose = test.dispose;

    await test.env.DB.batch([
      test.env.DB.prepare(
        `INSERT INTO meal_catalog_items
         (_id, meal_name, amount, number_of_yellow_stars, number_of_red_stars, free, category)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).bind('catalog-1', 'אורז לבן', '0.5 כוסות', 0, 1, 0, 'לחם ודגנים'),
      test.env.DB.prepare(
        `INSERT INTO meal_catalog_items
         (_id, meal_name, amount, number_of_yellow_stars, number_of_red_stars, free, category)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).bind('catalog-2', 'מלפפון', 'ללא הגבלה', 0, 0, 1, 'ירקות'),
    ]);

    const res = await app.fetch(
      new Request('http://local.test/api/meal-catalog?q=מל&category=ירקות&free=true'),
      test.env,
    );

    expect(res.status).toBe(200);
    const items = await res.json() as Array<Record<string, unknown>>;
    expect(items).toEqual([
      {
        _id: 'catalog-2',
        mealName: 'מלפפון',
        amount: 'ללא הגבלה',
        numberOfYellowStars: 0,
        numberOfRedStars: 0,
        free: true,
        category: 'ירקות',
      },
    ]);
  });

  it('searches recipes and fetches a recipe by id without requiring images', async () => {
    const test = await createTestEnv();
    dispose = test.dispose;

    await test.env.DB.batch([
      test.env.DB.prepare(
        `INSERT INTO recipes
         (_id, recipe_title, time_to_prep, number_of_dishes, number_of_yellow_stars,
          number_of_red_stars, tags, ingredients, how_to_prepare, images)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind('recipe-1', 'סלט ירקות', '10 דקות', '1', 0, 0, JSON.stringify(['קל']), 'מלפפון', 'חותכים ומגישים', '[]'),
      test.env.DB.prepare(
        `INSERT INTO recipes
         (_id, recipe_title, time_to_prep, number_of_dishes, number_of_yellow_stars,
          number_of_red_stars, tags, ingredients, how_to_prepare, images)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind('recipe-2', 'פשטידת ירקות', '40 דקות', '4', 1, 0, '[]', 'ירקות וביצים', 'אופים', '[]'),
    ]);

    const searchRes = await app.fetch(new Request('http://local.test/api/recipes?q=סלט'), test.env);
    expect(searchRes.status).toBe(200);
    const search = await searchRes.json() as Array<Record<string, unknown>>;
    expect(search.map((recipe) => recipe.recipeTitle)).toEqual(['סלט ירקות']);

    const recipeRes = await app.fetch(new Request('http://local.test/api/recipes/recipe-1'), test.env);
    expect(recipeRes.status).toBe(200);
    await expect(recipeRes.json()).resolves.toMatchObject({
      _id: 'recipe-1',
      recipeTitle: 'סלט ירקות',
      tags: ['קל'],
      images: [],
    });
  });
});
