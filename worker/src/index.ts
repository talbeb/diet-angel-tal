import { Hono } from 'hono';
import { MEAL_DEFINITIONS, type MealType } from './mealDefinitions';
import { authMiddleware, type AuthVariables } from './auth';

export type Bindings = {
  DB: D1Database;
  ANTHROPIC_API_KEY?: string;
  ENVIRONMENT?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  MOCK_USER_EMAIL?: string;
};

const app = new Hono<{ Bindings: Bindings; Variables: AuthVariables }>();

// Personal data routes require an authenticated user; globals (catalog, recipes,
// meal-definitions, image analysis), health, and test helpers stay open.
app.use('/api/meals', authMiddleware);
app.use('/api/meals/*', authMiddleware);
app.use('/api/analyze/add-meal', authMiddleware);
app.use('/api/weight', authMiddleware);
app.use('/api/weight/*', authMiddleware);
app.use('/api/settings', authMiddleware);
app.use('/api/training', authMiddleware);
app.use('/api/training/*', authMiddleware);
app.use('/api/me', authMiddleware);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;
const MAX_IMAGE_BASE64_CHARS = 2_750_000;
const VALID_MACROS = new Set(['carb', 'fat', 'protein', 'free']);
const ANALYSIS_PROMPT = `You are a nutrition expert. Analyze this food image and identify all visible food items and ingredients.

For each food item return a JSON array with this exact structure:
[
  {
    "name": "שם בעברית / English name",
    "amount": "estimated portion visible in image (e.g., 'חצי כוס / ½ cup', 'פרוסה אחת / 1 slice', '100 גרם / 100g')",
    "kcal": <estimated calories for that portion as integer>,
    "dominant_macro": "<one of: carb, fat, protein, free>"
  }
]

Classification rules for dominant_macro:
- "carb": bread, rice, pasta, potatoes, corn, sweet fruits (banana, grapes, mango), pastries, crackers, cereals
- "fat": oils, butter, avocado, nuts, seeds, fatty meats, cheese, cream, coconut
- "protein": chicken breast, turkey, fish, tuna, lean beef, eggs (whole), legumes (lentils, beans, chickpeas)
- "free": non-starchy vegetables (cucumber, tomato, lettuce, zucchini, peppers, broccoli, cauliflower, spinach), egg whites, herbs

Notes:
- Egg whites alone = "free"
- Whole eggs = "protein"
- For mixed dishes: identify the dominant component by calorie contribution
- Be conservative — estimate only what is visible
- Return ONLY a valid JSON array, no explanation, no markdown fences.`;

type MealRow = {
  _id: string;
  date: string;
  meal: string;
  amount: string;
  time: string;
  yellow_stars: number;
  red_stars: number;
  free: string;
  created_at: string;
};

type SettingsRow = {
  user_id: string;
  weight_goal: number | null;
  max_yellow_stars: number | null;
  max_red_stars: number | null;
  trainings_per_week: number | null;
  preferred_days: string;
  preferred_time_from: string | null;
  preferred_time_to: string | null;
  session_duration_min: number | null;
};

type WeightRow = {
  _id: string;
  date: string;
  weight: number;
  created_at: string;
};

type TrainingRow = {
  _id: string;
  date: string;
  start_time: string;
  end_time: string;
  duration_min: number;
  google_event_id: string | null;
  created_at: string;
};

type MealCatalogRow = {
  _id: string;
  meal_name: string;
  amount: string;
  number_of_yellow_stars: number;
  number_of_red_stars: number;
  free: number;
  category: string;
};

type RecipeRow = {
  _id: string;
  recipe_title: string;
  time_to_prep: string;
  number_of_dishes: string;
  number_of_yellow_stars: number;
  number_of_red_stars: number;
  tags: string;
  ingredients: string;
  how_to_prepare: string;
  images: string;
};

type RawIngredient = {
  name: string;
  amount: string;
  kcal: number;
  dominant_macro: string;
};

function newId(): string {
  return crypto.randomUUID();
}

function nowIso(): string {
  return new Date().toISOString();
}

function mapMeal(row: MealRow) {
  return {
    _id: row._id,
    date: row.date,
    meal: row.meal,
    amount: row.amount,
    time: row.time,
    yellowStars: row.yellow_stars,
    redStars: row.red_stars,
    free: row.free,
    createdAt: row.created_at,
  };
}

function mapSettings(row: SettingsRow) {
  return {
    // Synthesize a stable _id from the owner so the client contract is unchanged.
    _id: row.user_id,
    weightGoal: row.weight_goal,
    maxYellowStars: row.max_yellow_stars,
    maxRedStars: row.max_red_stars,
    trainingsPerWeek: row.trainings_per_week,
    preferredDays: JSON.parse(row.preferred_days) as number[],
    preferredTimeFrom: row.preferred_time_from,
    preferredTimeTo: row.preferred_time_to,
    sessionDurationMin: row.session_duration_min,
  };
}

function mapWeight(row: WeightRow) {
  return {
    _id: row._id,
    date: row.date,
    weight: row.weight,
    createdAt: row.created_at,
  };
}

function mapTraining(row: TrainingRow) {
  return {
    _id: row._id,
    date: row.date,
    startTime: row.start_time,
    endTime: row.end_time,
    durationMin: row.duration_min,
    googleEventId: row.google_event_id,
    createdAt: row.created_at,
  };
}

function mapMealCatalogItem(row: MealCatalogRow) {
  return {
    _id: row._id,
    mealName: row.meal_name,
    amount: row.amount,
    numberOfYellowStars: row.number_of_yellow_stars,
    numberOfRedStars: row.number_of_red_stars,
    free: row.free === 1,
    category: row.category,
  };
}

function mapRecipe(row: RecipeRow) {
  return {
    _id: row._id,
    recipeTitle: row.recipe_title,
    timeToPrep: row.time_to_prep,
    numberOfDishes: row.number_of_dishes,
    numberOfYellowStars: row.number_of_yellow_stars,
    numberOfRedStars: row.number_of_red_stars,
    tags: JSON.parse(row.tags) as string[],
    ingredients: row.ingredients,
    howToPrepare: row.how_to_prepare,
    images: JSON.parse(row.images) as string[],
  };
}

function validateIngredients(items: unknown[]): items is RawIngredient[] {
  return items.every((item) => (
    item !== null &&
    typeof item === 'object' &&
    typeof (item as Record<string, unknown>).name === 'string' &&
    typeof (item as Record<string, unknown>).amount === 'string' &&
    typeof (item as Record<string, unknown>).kcal === 'number' &&
    VALID_MACROS.has((item as Record<string, unknown>).dominant_macro as string)
  ));
}

function parseIngredients(text: string): RawIngredient[] | null {
  try {
    const parsed = JSON.parse(text) as unknown;
    if (Array.isArray(parsed) && validateIngredients(parsed)) return parsed;
  } catch {
    const match = text.match(/\[[\s\S]*\]/);
    if (!match) return null;
    const parsed = JSON.parse(match[0]) as unknown;
    if (Array.isArray(parsed) && validateIngredients(parsed)) return parsed;
  }
  return null;
}

function isTestMode(env: Bindings): boolean {
  return env.ENVIRONMENT === 'test';
}

function weekBounds(dateStr: string): { start: string; end: string } {
  const [year, month, date] = dateStr.split('-').map(Number);
  const d = new Date(Date.UTC(year, month - 1, date));
  const day = d.getUTCDay();
  const diffToMon = day === 0 ? -6 : 1 - day;
  const mon = new Date(d);
  mon.setUTCDate(d.getUTCDate() + diffToMon);
  const sun = new Date(mon);
  sun.setUTCDate(mon.getUTCDate() + 6);
  return {
    start: mon.toISOString().slice(0, 10),
    end: sun.toISOString().slice(0, 10),
  };
}

app.get('/api/health', (c) => {
  return c.json({ ok: true, runtime: 'cloudflare-worker' });
});

app.get('/api/me', (c) => {
  return c.json({ email: c.get('email') });
});

app.post('/api/test/reset', async (c) => {
  if (!isTestMode(c.env)) return c.notFound();

  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM meals'),
    c.env.DB.prepare('DELETE FROM weight_entries'),
    c.env.DB.prepare('DELETE FROM settings'),
    c.env.DB.prepare('DELETE FROM training'),
    c.env.DB.prepare('DELETE FROM meal_catalog_items'),
    c.env.DB.prepare('DELETE FROM recipes'),
    c.env.DB.prepare('DELETE FROM users'),
  ]);

  return c.json({ ok: true });
});

app.post('/api/test/seed-catalog', async (c) => {
  if (!isTestMode(c.env)) return c.notFound();

  const items = await c.req.json<Array<{
    mealName: string;
    amount: string;
    numberOfYellowStars: number;
    numberOfRedStars: number;
    free: boolean;
    category: string;
  }>>();

  if (items.length === 0) {
    return c.json({ ok: true });
  }

  await c.env.DB.batch(items.map((item) => c.env.DB.prepare(
    `INSERT INTO meal_catalog_items
     (_id, meal_name, amount, number_of_yellow_stars, number_of_red_stars, free, category)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    newId(),
    item.mealName,
    item.amount,
    item.numberOfYellowStars,
    item.numberOfRedStars,
    item.free ? 1 : 0,
    item.category,
  )));

  return c.json({ ok: true });
});

app.post('/api/analyze-image', async (c) => {
  const body = await c.req.json<{ imageBase64: string; mimeType: string }>();

  if (!body.imageBase64 || typeof body.imageBase64 !== 'string') {
    return c.json({ error: 'No image data provided.' }, 400);
  }
  if (body.imageBase64.length > MAX_IMAGE_BASE64_CHARS) {
    return c.json({ error: 'Image too large. Please upload a smaller image.' }, 413);
  }
  if (!['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(body.mimeType)) {
    return c.json({ error: 'Unsupported image type.' }, 400);
  }
  if (!c.env.ANTHROPIC_API_KEY) {
    return c.json({ error: 'ANTHROPIC_API_KEY is not configured.' }, 500);
  }

  const aiRes = await fetch('https://www.wixapis.com/anthropic/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': c.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: 'claude-opus-4-6',
      max_tokens: 1024,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: body.mimeType,
                data: body.imageBase64,
              },
            },
            { type: 'text', text: ANALYSIS_PROMPT },
          ],
        },
      ],
    }),
  });

  if (!aiRes.ok) {
    const detail = await aiRes.text();
    return c.json({ error: 'Image analysis failed.', detail }, 500);
  }

  const message = await aiRes.json<{
    content?: Array<{ type: string; text?: string }>;
  }>();
  const text = message.content?.find((item) => item.type === 'text')?.text ?? '';
  const ingredients = parseIngredients(text);
  if (!ingredients) {
    return c.json({ error: 'Failed to parse AI response.', raw: text }, 500);
  }

  return c.json({ ingredients });
});

app.get('/api/meal-definitions', (c) => {
  return c.json(MEAL_DEFINITIONS);
});

app.get('/api/meals/:date', async (c) => {
  const date = c.req.param('date');
  if (!DATE_RE.test(date)) {
    return c.json({ error: 'Invalid date format. Use YYYY-MM-DD.' }, 400);
  }

  const { results } = await c.env.DB.prepare(
    `SELECT _id, date, meal, amount, time, yellow_stars, red_stars, free, created_at
     FROM meals
     WHERE user_id = ? AND date = ?
     ORDER BY time ASC`,
  )
    .bind(c.get('userId'), date)
    .all<MealRow>();

  return c.json(results.map(mapMeal));
});

app.post('/api/meals', async (c) => {
  const body = await c.req.json<{
    date: string;
    meal: string;
    time: string;
    amount?: string;
    yellowStars?: number;
    redStars?: number;
    free?: string;
  }>();

  if (!DATE_RE.test(body.date)) {
    return c.json({ error: 'Invalid date format. Use YYYY-MM-DD.' }, 400);
  }
  if (!body.meal || typeof body.meal !== 'string') {
    return c.json({ error: 'meal is required.' }, 400);
  }
  if (!TIME_RE.test(body.time)) {
    return c.json({ error: 'Invalid time format. Use HH:mm.' }, 400);
  }

  const def = MEAL_DEFINITIONS[body.meal as MealType];
  const row: MealRow = {
    _id: newId(),
    date: body.date,
    meal: body.meal,
    amount: body.amount ?? '',
    time: body.time,
    yellow_stars: def ? def.yellowStars : typeof body.yellowStars === 'number' ? body.yellowStars : 0,
    red_stars: def ? def.redStars : typeof body.redStars === 'number' ? body.redStars : 0,
    free: def ? def.free : body.free ?? '',
    created_at: nowIso(),
  };

  await c.env.DB.prepare(
    `INSERT INTO meals (_id, user_id, date, meal, amount, time, yellow_stars, red_stars, free, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      row._id,
      c.get('userId'),
      row.date,
      row.meal,
      row.amount,
      row.time,
      row.yellow_stars,
      row.red_stars,
      row.free,
      row.created_at,
    )
    .run();

  return c.json(mapMeal(row), 201);
});

app.post('/api/analyze/add-meal', async (c) => {
  const body = await c.req.json<{
    date: string;
    time: string;
    name: string;
    yellowStars: number;
    redStars: number;
  }>();

  if (!DATE_RE.test(body.date)) {
    return c.json({ error: 'Invalid date format. Use YYYY-MM-DD.' }, 400);
  }
  if (!TIME_RE.test(body.time)) {
    return c.json({ error: 'Invalid time format. Use HH:mm.' }, 400);
  }
  if (!body.name || typeof body.name !== 'string') {
    return c.json({ error: 'Meal name is required.' }, 400);
  }

  const row: MealRow = {
    _id: newId(),
    date: body.date,
    meal: 'analyzed',
    amount: '',
    time: body.time,
    yellow_stars: Math.max(0, Math.round(body.yellowStars)),
    red_stars: Math.max(0, Math.round(body.redStars)),
    free: body.name.trim(),
    created_at: nowIso(),
  };

  await c.env.DB.prepare(
    `INSERT INTO meals (_id, user_id, date, meal, amount, time, yellow_stars, red_stars, free, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      row._id,
      c.get('userId'),
      row.date,
      row.meal,
      row.amount,
      row.time,
      row.yellow_stars,
      row.red_stars,
      row.free,
      row.created_at,
    )
    .run();

  return c.json(mapMeal(row), 201);
});

app.delete('/api/meals/:id', async (c) => {
  const id = c.req.param('id');
  const result = await c.env.DB.prepare('DELETE FROM meals WHERE _id = ? AND user_id = ?')
    .bind(id, c.get('userId'))
    .run();
  if (result.meta.changes === 0) {
    return c.json({ error: 'Meal not found.' }, 404);
  }
  return c.body(null, 204);
});

async function ensureSettings(db: D1Database, userId: string): Promise<SettingsRow> {
  const existing = await db.prepare(
    `SELECT user_id, weight_goal, max_yellow_stars, max_red_stars, trainings_per_week,
            preferred_days, preferred_time_from, preferred_time_to, session_duration_min
     FROM settings
     WHERE user_id = ?`,
  ).bind(userId).first<SettingsRow>();

  if (existing) return existing;

  await db.prepare(
    `INSERT INTO settings (user_id, preferred_days)
     VALUES (?, '[]')`,
  ).bind(userId).run();

  return {
    user_id: userId,
    weight_goal: null,
    max_yellow_stars: null,
    max_red_stars: null,
    trainings_per_week: null,
    preferred_days: '[]',
    preferred_time_from: null,
    preferred_time_to: null,
    session_duration_min: null,
  };
}

app.get('/api/settings', async (c) => {
  return c.json(mapSettings(await ensureSettings(c.env.DB, c.get('userId'))));
});

app.put('/api/settings', async (c) => {
  const body = await c.req.json<{
    weightGoal: number | null;
    maxYellowStars: number | null;
    maxRedStars: number | null;
    trainingsPerWeek: number | null;
    preferredDays: number[];
    preferredTimeFrom: string | null;
    preferredTimeTo: string | null;
    sessionDurationMin: number | null;
  }>();

  const row: SettingsRow = {
    user_id: c.get('userId'),
    weight_goal: body.weightGoal,
    max_yellow_stars: body.maxYellowStars,
    max_red_stars: body.maxRedStars,
    trainings_per_week: body.trainingsPerWeek,
    preferred_days: JSON.stringify(body.preferredDays ?? []),
    preferred_time_from: body.preferredTimeFrom,
    preferred_time_to: body.preferredTimeTo,
    session_duration_min: body.sessionDurationMin,
  };

  await c.env.DB.prepare(
    `INSERT INTO settings (
       user_id, weight_goal, max_yellow_stars, max_red_stars, trainings_per_week,
       preferred_days, preferred_time_from, preferred_time_to, session_duration_min
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       weight_goal = excluded.weight_goal,
       max_yellow_stars = excluded.max_yellow_stars,
       max_red_stars = excluded.max_red_stars,
       trainings_per_week = excluded.trainings_per_week,
       preferred_days = excluded.preferred_days,
       preferred_time_from = excluded.preferred_time_from,
       preferred_time_to = excluded.preferred_time_to,
       session_duration_min = excluded.session_duration_min`,
  )
    .bind(
      row.user_id,
      row.weight_goal,
      row.max_yellow_stars,
      row.max_red_stars,
      row.trainings_per_week,
      row.preferred_days,
      row.preferred_time_from,
      row.preferred_time_to,
      row.session_duration_min,
    )
    .run();

  return c.json(mapSettings(row));
});

app.get('/api/weight', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT _id, date, weight, created_at
     FROM weight_entries
     WHERE user_id = ?
     ORDER BY date ASC`,
  ).bind(c.get('userId')).all<WeightRow>();

  return c.json(results.map(mapWeight));
});

app.post('/api/weight', async (c) => {
  const body = await c.req.json<{ date: string; weight: number }>();

  if (!DATE_RE.test(body.date)) {
    return c.json({ error: 'Invalid date format. Use YYYY-MM-DD.' }, 400);
  }
  if (typeof body.weight !== 'number' || body.weight <= 0) {
    return c.json({ error: 'Weight must be a positive number.' }, 400);
  }

  const userId = c.get('userId');
  const existing = await c.env.DB.prepare(
    `SELECT _id, date, weight, created_at
     FROM weight_entries
     WHERE user_id = ? AND date = ?`,
  )
    .bind(userId, body.date)
    .first<WeightRow>();

  const row: WeightRow = existing
    ? { ...existing, weight: body.weight }
    : { _id: newId(), date: body.date, weight: body.weight, created_at: nowIso() };

  if (existing) {
    await c.env.DB.prepare('UPDATE weight_entries SET weight = ? WHERE _id = ? AND user_id = ?')
      .bind(row.weight, row._id, userId)
      .run();
  } else {
    await c.env.DB.prepare(
      `INSERT INTO weight_entries (_id, user_id, date, weight, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
      .bind(row._id, userId, row.date, row.weight, row.created_at)
      .run();
  }

  return c.json(mapWeight(row), 201);
});

app.delete('/api/weight/:id', async (c) => {
  const result = await c.env.DB.prepare('DELETE FROM weight_entries WHERE _id = ? AND user_id = ?')
    .bind(c.req.param('id'), c.get('userId'))
    .run();

  if (result.meta.changes === 0) {
    return c.json({ error: 'Entry not found.' }, 404);
  }
  return c.body(null, 204);
});

app.get('/api/training/week', async (c) => {
  const date = c.req.query('date') ?? new Date().toISOString().slice(0, 10);
  if (!DATE_RE.test(date)) {
    return c.json({ error: 'Invalid date format. Use YYYY-MM-DD.' }, 400);
  }

  const { start, end } = weekBounds(date);
  const { results } = await c.env.DB.prepare(
    `SELECT _id, date, start_time, end_time, duration_min, google_event_id, created_at
     FROM training
     WHERE user_id = ? AND date >= ? AND date <= ?
     ORDER BY date ASC, start_time ASC`,
  )
    .bind(c.get('userId'), start, end)
    .all<TrainingRow>();

  return c.json({ trainings: results.map(mapTraining), weekStart: start, weekEnd: end });
});

app.post('/api/training', async (c) => {
  const body = await c.req.json<{
    date: string;
    startTime: string;
    endTime: string;
    durationMin: number;
  }>();

  if (!DATE_RE.test(body.date)) {
    return c.json({ error: 'Invalid date format. Use YYYY-MM-DD.' }, 400);
  }
  if (!TIME_RE.test(body.startTime) || !TIME_RE.test(body.endTime)) {
    return c.json({ error: 'Invalid time format. Use HH:mm.' }, 400);
  }

  const row: TrainingRow = {
    _id: newId(),
    date: body.date,
    start_time: body.startTime,
    end_time: body.endTime,
    duration_min: body.durationMin,
    google_event_id: null,
    created_at: nowIso(),
  };

  await c.env.DB.prepare(
    `INSERT INTO training (_id, user_id, date, start_time, end_time, duration_min, google_event_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      row._id,
      c.get('userId'),
      row.date,
      row.start_time,
      row.end_time,
      row.duration_min,
      row.google_event_id,
      row.created_at,
    )
    .run();

  return c.json(mapTraining(row), 201);
});

app.delete('/api/training/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM training WHERE _id = ? AND user_id = ?')
    .bind(c.req.param('id'), c.get('userId'))
    .run();
  return c.body(null, 204);
});

app.get('/api/meal-catalog', async (c) => {
  const filters: string[] = [];
  const params: Array<string | number> = [];

  const q = c.req.query('q')?.trim();
  if (q) {
    filters.push('meal_name LIKE ?');
    params.push(`%${q}%`);
  }

  const category = c.req.query('category')?.trim();
  if (category) {
    filters.push('category = ?');
    params.push(category);
  }

  if (c.req.query('free') === 'true') {
    filters.push('free = 1');
  }

  const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
  const { results } = await c.env.DB.prepare(
    `SELECT _id, meal_name, amount, number_of_yellow_stars, number_of_red_stars, free, category
     FROM meal_catalog_items
     ${where}
     ORDER BY meal_name ASC`,
  )
    .bind(...params)
    .all<MealCatalogRow>();

  return c.json(results.map(mapMealCatalogItem));
});

app.get('/api/recipes', async (c) => {
  const q = c.req.query('q')?.trim();
  const query = q
    ? c.env.DB.prepare(
      `SELECT _id, recipe_title, time_to_prep, number_of_dishes, number_of_yellow_stars,
              number_of_red_stars, tags, ingredients, how_to_prepare, images
       FROM recipes
       WHERE recipe_title LIKE ?
       ORDER BY recipe_title ASC`,
    ).bind(`%${q}%`)
    : c.env.DB.prepare(
      `SELECT _id, recipe_title, time_to_prep, number_of_dishes, number_of_yellow_stars,
              number_of_red_stars, tags, ingredients, how_to_prepare, images
       FROM recipes
       ORDER BY recipe_title ASC`,
    );

  const { results } = await query.all<RecipeRow>();
  return c.json(results.map(mapRecipe));
});

app.get('/api/recipes/:id', async (c) => {
  const row = await c.env.DB.prepare(
    `SELECT _id, recipe_title, time_to_prep, number_of_dishes, number_of_yellow_stars,
            number_of_red_stars, tags, ingredients, how_to_prepare, images
     FROM recipes
     WHERE _id = ?`,
  )
    .bind(c.req.param('id'))
    .first<RecipeRow>();

  if (!row) {
    return c.json({ error: 'Recipe not found' }, 404);
  }

  return c.json(mapRecipe(row));
});

export default app;
