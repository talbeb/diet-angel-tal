import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(import.meta.dirname, '..');
const workerDir = path.resolve(rootDir, 'worker');

export function sql(value) {
  if (value === null || value === undefined) return 'NULL';
  return `'${String(value).replaceAll("'", "''")}'`;
}

function idOf(value, fallback) {
  if (!value) return fallback;
  if (typeof value === 'string') return value;
  if (typeof value.$oid === 'string') return value.$oid;
  if (typeof value.toHexString === 'function') return value.toHexString();
  return value.toString();
}

function dateOf(value) {
  if (!value) return new Date().toISOString();
  if (typeof value === 'object' && typeof value.$date === 'string') return value.$date;
  return value instanceof Date ? value.toISOString() : String(value);
}

function numberOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function chunk(items, size) {
  const chunks = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

function insertChunks(table, columns, rows, size = 50) {
  if (rows.length === 0) return [];
  return chunk(rows, size).map((group) => {
    const values = group
      .map((row) => `(${columns.map((column) => sql(row[column])).join(', ')})`)
      .join(',\n');
    return `INSERT INTO ${table} (${columns.join(', ')}) VALUES\n${values};`;
  });
}

export function buildUserDataSql({ meals = [], weights = [], settingsDocs = [], trainings = [] }) {
  const mealRows = meals.map((meal) => ({
    _id: idOf(meal._id),
    date: meal.date,
    meal: meal.meal,
    amount: meal.amount ?? '',
    time: meal.time,
    yellow_stars: numberOrNull(meal.yellowStars) ?? 0,
    red_stars: numberOrNull(meal.redStars) ?? 0,
    free: meal.free ?? '',
    created_at: dateOf(meal.createdAt),
  }));

  const weightRows = weights.map((entry) => ({
    _id: idOf(entry._id),
    date: entry.date,
    weight: numberOrNull(entry.weight) ?? 0,
    created_at: dateOf(entry.createdAt),
  }));

  const trainingRows = trainings.map((training) => ({
    _id: idOf(training._id),
    date: training.date,
    start_time: training.startTime,
    end_time: training.endTime,
    duration_min: numberOrNull(training.durationMin) ?? 0,
    google_event_id: training.googleEventId ?? null,
    created_at: dateOf(training.createdAt),
  }));

  const settings = settingsDocs[0];
  const settingsRows = settings
    ? [{
      _id: 'settings',
      weight_goal: numberOrNull(settings.weightGoal),
      max_yellow_stars: numberOrNull(settings.maxYellowStars),
      max_red_stars: numberOrNull(settings.maxRedStars),
      trainings_per_week: numberOrNull(settings.trainingsPerWeek),
      preferred_days: JSON.stringify(settings.preferredDays ?? []),
      preferred_time_from: settings.preferredTimeFrom ?? null,
      preferred_time_to: settings.preferredTimeTo ?? null,
      session_duration_min: numberOrNull(settings.sessionDurationMin),
      google_calendar_refresh_token: settings.googleCalendarRefreshToken ?? null,
    }]
    : [];

  const statements = [
    'DELETE FROM meals;',
    'DELETE FROM weight_entries;',
    'DELETE FROM settings;',
    'DELETE FROM training;',
    ...insertChunks(
      'meals',
      ['_id', 'date', 'meal', 'amount', 'time', 'yellow_stars', 'red_stars', 'free', 'created_at'],
      mealRows,
    ),
    ...insertChunks(
      'weight_entries',
      ['_id', 'date', 'weight', 'created_at'],
      weightRows,
    ),
    ...insertChunks(
      'settings',
      [
        '_id',
        'weight_goal',
        'max_yellow_stars',
        'max_red_stars',
        'trainings_per_week',
        'preferred_days',
        'preferred_time_from',
        'preferred_time_to',
        'session_duration_min',
        'google_calendar_refresh_token',
      ],
      settingsRows,
      1,
    ),
    ...insertChunks(
      'training',
      ['_id', 'date', 'start_time', 'end_time', 'duration_min', 'google_event_id', 'created_at'],
      trainingRows,
    ),
  ];

  return statements.join('\n\n');
}

async function collection(db, candidates) {
  const collections = new Set((await db.listCollections().toArray()).map((item) => item.name));
  const name = candidates.find((candidate) => collections.has(candidate));
  return name ? db.collection(name).find({}).toArray() : [];
}

async function loadMongoUserData(mongoUri) {
  const { MongoClient } = await import('mongodb');
  const client = new MongoClient(mongoUri);
  await client.connect();

  try {
    const db = client.db();
    const [meals, weights, settingsDocs, trainings] = await Promise.all([
      collection(db, ['meals']),
      collection(db, ['weightentries', 'weight_entries']),
      collection(db, ['settings']),
      collection(db, ['trainings', 'training']),
    ]);

    return { meals, weights, settingsDocs, trainings };
  } finally {
    await client.close();
  }
}

function runD1Import(sqlText, { local, remote }) {
  const tmp = mkdtempSync(path.join(tmpdir(), 'diet-angel-tal-mongo-d1-'));
  const sqlPath = path.join(tmp, 'mongo-user-data.sql');
  writeFileSync(sqlPath, sqlText);

  const wrangler = path.resolve(workerDir, 'node_modules', '.bin', 'wrangler');
  try {
    const result = spawnSync(wrangler, [
      'd1',
      'execute',
      'DB',
      local ? '--local' : '--remote',
      '--yes',
      '--config',
      '../wrangler.jsonc',
      '--file',
      sqlPath,
    ], {
      cwd: workerDir,
      stdio: 'inherit',
    });

    if (result.status !== 0) {
      process.exit(result.status ?? 1);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

async function main() {
  const remote = process.argv.includes('--remote');
  const local = process.argv.includes('--local') || !remote;
  const mongoUri = process.env.MONGO_URI;

  if (!mongoUri) {
    console.error('MONGO_URI is required.');
    console.error('Example: MONGO_URI="mongodb+srv://..." npm run d1:import-mongo:remote');
    process.exit(1);
  }

  const userData = await loadMongoUserData(mongoUri);
  runD1Import(buildUserDataSql(userData), { local, remote });
  console.log(`Imported ${userData.meals.length} meals, ${userData.weights.length} weight entries, ${userData.settingsDocs.length ? 1 : 0} settings rows, and ${userData.trainings.length} trainings to ${remote ? 'remote' : 'local'} D1.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  await main();
}
