import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const rootDir = path.resolve(import.meta.dirname, '..', '..');
const workerDir = path.resolve(rootDir, 'worker');
const remote = process.argv.includes('--remote');
const local = process.argv.includes('--local') || !remote;

const catalogPath = path.resolve(rootDir, 'server', 'mealcatalogitems-backup.json');
const recipesPath = path.resolve(rootDir, 'server', 'recipes-backup.json');

function sql(value) {
  if (value === null || value === undefined) return 'NULL';
  return `'${String(value).replaceAll("'", "''")}'`;
}

function idOf(value, fallback) {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && typeof value.$oid === 'string') return value.$oid;
  return fallback;
}

function recipeId(recipe) {
  return idOf(
    recipe._id,
    createHash('sha1').update(String(recipe.recipeTitle)).digest('hex').slice(0, 24),
  );
}

function chunk(items, size) {
  const chunks = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function insertChunks(table, columns, rows, size) {
  return chunk(rows, size).map((group) => {
    const values = group
      .map((row) => `(${columns.map((column) => sql(row[column])).join(', ')})`)
      .join(',\n');
    return `INSERT INTO ${table} (${columns.join(', ')}) VALUES\n${values};`;
  });
}

const catalogItems = readFileSync(catalogPath, 'utf8')
  .split('\n')
  .map((line) => line.trim())
  .filter(Boolean)
  .map((line) => JSON.parse(line))
  .map((item) => ({
    _id: idOf(item._id, createHash('sha1').update(`${item.mealName}:${item.amount}`).digest('hex').slice(0, 24)),
    meal_name: item.mealName ?? '',
    amount: item.amount ?? '',
    number_of_yellow_stars: Number(item.numberOfYellowStars ?? 0),
    number_of_red_stars: Number(item.numberOfRedStars ?? 0),
    free: item.free ? 1 : 0,
    category: item.category ?? '',
  }));

const recipes = JSON.parse(readFileSync(recipesPath, 'utf8')).map((recipe) => ({
  _id: recipeId(recipe),
  recipe_title: recipe.recipeTitle ?? '',
  time_to_prep: recipe.timeToPrep ?? '',
  number_of_dishes: recipe.numberOfDishes ?? '',
  number_of_yellow_stars: Number(recipe.numberOfYellowStars ?? 0),
  number_of_red_stars: Number(recipe.numberOfRedStars ?? 0),
  tags: JSON.stringify(recipe.tags ?? []),
  ingredients: recipe.ingredients ?? '',
  how_to_prepare: recipe.howToPrepare ?? '',
  images: '[]',
}));

const statements = [
  'DELETE FROM meal_catalog_items;',
  'DELETE FROM recipes;',
  ...insertChunks(
    'meal_catalog_items',
    ['_id', 'meal_name', 'amount', 'number_of_yellow_stars', 'number_of_red_stars', 'free', 'category'],
    catalogItems,
    25,
  ),
  ...insertChunks(
    'recipes',
    [
      '_id',
      'recipe_title',
      'time_to_prep',
      'number_of_dishes',
      'number_of_yellow_stars',
      'number_of_red_stars',
      'tags',
      'ingredients',
      'how_to_prepare',
      'images',
    ],
    recipes,
    1,
  ),
];

const tmp = mkdtempSync(path.join(tmpdir(), 'diet-angel-tal-d1-seed-'));
const sqlPath = path.join(tmp, 'seed-backups.sql');
writeFileSync(sqlPath, statements.join('\n\n'));

const wrangler = path.resolve(workerDir, 'node_modules', '.bin', 'wrangler');
const args = [
  'd1',
  'execute',
  'DB',
  local ? '--local' : '--remote',
  '--yes',
  '--config',
  '../wrangler.jsonc',
  '--file',
  sqlPath,
];

const result = spawnSync(wrangler, args, {
  cwd: workerDir,
  stdio: 'inherit',
});

rmSync(tmp, { recursive: true, force: true });

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

console.log(`Seeded ${catalogItems.length} meal catalog items and ${recipes.length} recipes to ${remote ? 'remote' : 'local'} D1.`);
