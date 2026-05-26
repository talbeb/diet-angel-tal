import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import Anthropic from '@anthropic-ai/sdk';
import mongoose from 'mongoose';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

if (!process.env.ANTHROPIC_API_KEY) {
  try {
    process.env.ANTHROPIC_API_KEY = execSync(
      'security find-generic-password -a "$USER" -s ANTHROPIC_API_KEY -w',
      { shell: '/bin/zsh', stdio: ['pipe', 'pipe', 'pipe'] }
    ).toString().trim();
  } catch {
    console.warn('Warning: ANTHROPIC_API_KEY not set and not found in Keychain');
  }
}

const RecipeSchema = new mongoose.Schema({
  recipeTitle: { type: String, required: true, unique: true },
  timeToPrep: { type: String, default: '' },
  numberOfDishes: { type: String, default: '' },
  numberOfYellowStars: { type: Number, required: true, min: 0 },
  numberOfRedStars: { type: Number, required: true, min: 0 },
  tags: { type: [String], default: [] },
  ingredients: { type: String, default: '' },
  howToPrepare: { type: String, default: '' },
  images: { type: [String], default: [] },
});
const Recipe = mongoose.model('Recipe', RecipeSchema);

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
  baseURL: 'https://www.wixapis.com/anthropic',
});

type ImageBlock = {
  type: 'image';
  source: { type: 'base64'; media_type: 'image/png' | 'image/jpeg' | 'image/webp'; data: string };
};

function imageBlock(filePath: string): ImageBlock {
  const ext = path.extname(filePath).toLowerCase();
  const media_type: ImageBlock['source']['media_type'] =
    ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  return {
    type: 'image',
    source: { type: 'base64', media_type, data: fs.readFileSync(filePath).toString('base64') },
  };
}

function extractJson<T>(text: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    const match = text.match(/[\[{][\s\S]*[\]}]/);
    if (!match) throw new Error(`Cannot parse JSON from response: ${text.slice(0, 300)}`);
    return JSON.parse(match[0]) as T;
  }
}

const TITLE_PROMPT = `You are reading a screenshot of a Hebrew recipe page from a diet app.
Return ONLY a JSON object with the recipe title shown in the white card near the top of the screen.
Format: {"recipeTitle":"..."}
The title is the bold Hebrew text in the white card (NOT a tag chip like "צמחוני", "חינמי", "טבעוני").`;

interface ExtractedRecipe {
  recipeTitle: string;
  timeToPrep: string;
  numberOfDishes: string;
  numberOfYellowStars: number;
  numberOfRedStars: number;
  tags: string[];
  ingredients: string;
  howToPrepare: string;
}

const FULL_PROMPT = `You are reading a single screenshot of a Hebrew recipe from a diet app.

Extract the recipe and return ONE JSON object (no markdown, no commentary):
{
  "recipeTitle": "<bold Hebrew title in the white card>",
  "timeToPrep": "<time string, e.g. '20 דקות'>",
  "numberOfDishes": "<dishes string, e.g. '4 מנות'>",
  "numberOfYellowStars": <number, multiples of 0.5; full yellow star = 1, half yellow star = 0.5, none = 0>,
  "numberOfRedStars": <number, same rule for red stars>,
  "tags": ["<chip text below the stars, e.g. 'צמחוני', 'חינמי', 'דל פחמימה'>"],
  "ingredients": "<full visible content under the 'רכיבים:' heading. One bullet per line, joined with \\n. Preserve Hebrew text exactly. If the section is partially visible (cut off), include only what is fully visible.>",
  "howToPrepare": "<full visible content under the 'אופן ההכנה:' heading. One step per line, joined with \\n. Include any lines that start with '*' (notes/tips) at the end.>"
}

Star counting rules: count yellow and red independently. A fully filled star = 1, a half-filled star = 0.5.`;

async function extractTitle(filePath: string): Promise<string> {
  const message = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 256,
    messages: [{
      role: 'user',
      content: [imageBlock(filePath), { type: 'text', text: TITLE_PROMPT }],
    }],
  });
  const text = message.content[0].type === 'text' ? message.content[0].text : '';
  const parsed = extractJson<{ recipeTitle: string }>(text);
  if (typeof parsed.recipeTitle !== 'string' || !parsed.recipeTitle.trim()) {
    throw new Error(`No recipeTitle in response: ${text.slice(0, 200)}`);
  }
  return parsed.recipeTitle.trim();
}

async function extractFullRecipe(filePath: string): Promise<ExtractedRecipe> {
  const message = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 4096,
    messages: [{
      role: 'user',
      content: [imageBlock(filePath), { type: 'text', text: FULL_PROMPT }],
    }],
  });
  const text = message.content[0].type === 'text' ? message.content[0].text : '';
  const parsed = extractJson<ExtractedRecipe>(text);

  if (!parsed.recipeTitle?.trim()) throw new Error('Missing recipeTitle');
  if (typeof parsed.numberOfYellowStars !== 'number') throw new Error('Missing numberOfYellowStars');
  if (typeof parsed.numberOfRedStars !== 'number') throw new Error('Missing numberOfRedStars');

  return {
    recipeTitle: parsed.recipeTitle.trim(),
    timeToPrep: parsed.timeToPrep ?? '',
    numberOfDishes: parsed.numberOfDishes ?? '',
    numberOfYellowStars: parsed.numberOfYellowStars,
    numberOfRedStars: parsed.numberOfRedStars,
    tags: Array.isArray(parsed.tags) ? parsed.tags : [],
    ingredients: parsed.ingredients ?? '',
    howToPrepare: parsed.howToPrepare ?? '',
  };
}

function normalize(line: string): string {
  return line.replace(/\s+/g, ' ').trim();
}

function mergeLines(parts: string[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    for (const line of part.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const key = normalize(trimmed);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(trimmed);
    }
  }
  return out.join('\n');
}

function mergeRecipes(group: ExtractedRecipe[], images: string[]): ExtractedRecipe & { images: string[] } {
  const first = group[0];
  const tagSet = new Set<string>();
  for (const r of group) for (const t of r.tags) tagSet.add(t.trim());

  return {
    recipeTitle: first.recipeTitle,
    timeToPrep: group.find(r => r.timeToPrep)?.timeToPrep ?? '',
    numberOfDishes: group.find(r => r.numberOfDishes)?.numberOfDishes ?? '',
    numberOfYellowStars: first.numberOfYellowStars,
    numberOfRedStars: first.numberOfRedStars,
    tags: [...tagSet],
    ingredients: mergeLines(group.map(r => r.ingredients)),
    howToPrepare: mergeLines(group.map(r => r.howToPrepare)),
    images,
  };
}

const DEDUP_PROMPT = `These two Hebrew text blocks were extracted from overlapping screenshots of the same recipe section. They contain near-duplicate lines (same content with minor OCR/spelling variance, e.g. "נסחן" vs "נסגן", "מילוי" vs "מליוי"). Produce one clean, ordered, deduplicated version.

Rules:
- Keep every distinct ingredient/step exactly once.
- When two lines say the same thing with minor spelling variance, keep the one with correct Hebrew spelling (or the longer/more complete version if unsure).
- Preserve the original order from top to bottom; do not reorder steps.
- Output ONE line per ingredient/step, joined with \\n.
- Return ONLY a JSON object: {"text":"..."}. No markdown, no commentary.

Block to clean:
`;

async function llmDedupBlock(text: string): Promise<string> {
  if (!text.trim() || !text.includes('\n')) return text;
  const message = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 2048,
    messages: [{ role: 'user', content: DEDUP_PROMPT + text }],
  });
  const raw = message.content[0].type === 'text' ? message.content[0].text : '';
  const parsed = extractJson<{ text: string }>(raw);
  return typeof parsed.text === 'string' ? parsed.text : text;
}

async function llmDedupRecipe(recipe: ExtractedRecipe & { images: string[] }): Promise<ExtractedRecipe & { images: string[] }> {
  const [ingredients, howToPrepare] = await Promise.all([
    llmDedupBlock(recipe.ingredients),
    llmDedupBlock(recipe.howToPrepare),
  ]);
  return { ...recipe, ingredients, howToPrepare };
}

async function main() {
  const processAll = process.argv.includes('--all');
  const dryRun = process.argv.includes('--dry-run');

  const limitFlag = process.argv.find(a => a.startsWith('--limit='));
  const limit = limitFlag ? parseInt(limitFlag.slice('--limit='.length), 10) : undefined;

  const filesFlag = process.argv.find(a => a.startsWith('--files='));
  const explicitFiles = filesFlag ? filesFlag.slice('--files='.length).split(',').map(s => s.trim()) : undefined;

  const dirFlag = process.argv.find(a => a.startsWith('--dir='));
  const assetsDir = dirFlag
    ? path.resolve(dirFlag.slice('--dir='.length))
    : path.resolve(__dirname, '../../../.claude/matkonim');

  const allFiles = fs.readdirSync(assetsDir)
    .filter(f => /\.(png|jpg|jpeg|webp)$/i.test(f))
    .sort();

  if (allFiles.length === 0) {
    console.log(`No image files found in ${assetsDir}`);
    return;
  }

  let files: string[];
  if (explicitFiles) {
    files = explicitFiles;
  } else if (processAll) {
    files = allFiles;
  } else if (limit !== undefined) {
    files = allFiles.slice(0, limit);
  } else {
    files = allFiles.slice(0, 4);
  }

  console.log(`Pass 1: extracting titles from ${files.length}/${allFiles.length} images …\n`);

  const titleByFile = new Map<string, string>();
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    process.stdout.write(`  [${i + 1}/${files.length}] ${file} … `);
    try {
      const title = await extractTitle(path.join(assetsDir, file));
      titleByFile.set(file, title);
      console.log(title);
    } catch (err) {
      console.log(`FAILED: ${(err as Error).message}`);
    }
  }

  const groups = new Map<string, string[]>();
  for (const file of files) {
    const title = titleByFile.get(file);
    if (!title) continue;
    const arr = groups.get(title) ?? [];
    arr.push(file);
    groups.set(title, arr);
  }

  console.log(`\nPass 1 result: ${groups.size} unique recipes from ${titleByFile.size} images`);
  for (const [title, group] of groups) {
    if (group.length > 1) console.log(`  MERGE: "${title}" ← ${group.join(', ')}`);
  }

  console.log(`\nPass 2: extracting full recipes (one call per image) …\n`);

  const recipes: (ExtractedRecipe & { images: string[] })[] = [];
  let idx = 0;
  for (const [title, group] of groups) {
    idx++;
    process.stdout.write(`  [${idx}/${groups.size}] ${title} (${group.length} img) … `);
    try {
      const extracted: ExtractedRecipe[] = [];
      for (const file of group) {
        extracted.push(await extractFullRecipe(path.join(assetsDir, file)));
      }
      let merged = mergeRecipes(extracted, group);
      if (group.length > 1) {
        merged = await llmDedupRecipe(merged);
        console.log(`ok (dedup pass)`);
      } else {
        console.log(`ok`);
      }
      recipes.push(merged);
    } catch (err) {
      console.log(`FAILED: ${(err as Error).message}`);
    }
  }

  const jsonOutPath = path.resolve(__dirname, '../../recipes-backup.json');
  type StoredRecipe = ExtractedRecipe & { images: string[] };
  let existing: StoredRecipe[] = [];
  if (fs.existsSync(jsonOutPath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(jsonOutPath, 'utf8')) as unknown;
      if (Array.isArray(raw)) existing = raw as StoredRecipe[];
    } catch (err) {
      console.warn(`Warning: could not parse existing ${jsonOutPath}: ${(err as Error).message}`);
    }
  }
  const byTitle = new Map<string, StoredRecipe>();
  for (const r of existing) byTitle.set(r.recipeTitle, r);
  for (const r of recipes) byTitle.set(r.recipeTitle, r);
  const merged = [...byTitle.values()].sort((a, b) => a.recipeTitle.localeCompare(b.recipeTitle, 'he'));
  fs.writeFileSync(jsonOutPath, JSON.stringify(merged, null, 2), 'utf8');
  console.log(`\nBackup ${jsonOutPath}: ${recipes.length} new/updated, ${merged.length} total`);

  if (dryRun) {
    console.log(`\n─── Dry run — extracted recipes (also saved above) ─────────────`);
    console.log(JSON.stringify(recipes, null, 2));
    return;
  }

  const mongoUri = process.env.MONGO_URI ?? 'mongodb://localhost:27017/diet-angel-tal';
  await mongoose.connect(mongoUri);
  console.log(`Connected to MongoDB: ${mongoUri}`);

  let upserted = 0;
  for (const recipe of recipes) {
    await Recipe.updateOne(
      { recipeTitle: recipe.recipeTitle },
      { $set: recipe },
      { upsert: true }
    );
    upserted++;
  }

  console.log(`\n─── Summary ───────────────────────────────`);
  console.log(`Images processed : ${titleByFile.size}/${files.length}`);
  console.log(`Recipes upserted : ${upserted}`);

  await mongoose.disconnect();
}

main().catch(err => { console.error(err); process.exit(1); });
