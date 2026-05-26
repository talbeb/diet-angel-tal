import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import Recipe from '../models/Recipe';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

interface BackupRecipe {
  recipeTitle: string;
  timeToPrep: string;
  numberOfDishes: string;
  numberOfYellowStars: number;
  numberOfRedStars: number;
  tags: string[];
  ingredients: string;
  howToPrepare: string;
  images: string[];
}

async function main() {
  const backupPath = path.resolve(__dirname, '../../recipes-backup.json');
  if (!fs.existsSync(backupPath)) {
    throw new Error(`Backup file not found: ${backupPath}`);
  }

  const raw = JSON.parse(fs.readFileSync(backupPath, 'utf8')) as unknown;
  if (!Array.isArray(raw)) throw new Error('Backup file is not a JSON array');
  const recipes = raw as BackupRecipe[];

  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    throw new Error('MONGO_URI is required. Run with: MONGO_URI="..." npm run seed-recipes');
  }

  await mongoose.connect(mongoUri);
  console.log(`Connected to MongoDB`);
  console.log(`Seeding ${recipes.length} recipes from ${backupPath} …\n`);

  let upserted = 0;
  for (const recipe of recipes) {
    await Recipe.updateOne(
      { recipeTitle: recipe.recipeTitle },
      { $set: recipe },
      { upsert: true }
    );
    upserted++;
    if (upserted % 25 === 0) process.stdout.write(`  ${upserted}/${recipes.length}\n`);
  }

  console.log(`\nDone: ${upserted} recipes upserted`);
  await mongoose.disconnect();
}

main().catch(err => { console.error(err); process.exit(1); });
