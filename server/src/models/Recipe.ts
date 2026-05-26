import mongoose, { Document } from 'mongoose';

export interface IRecipe extends Document {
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

const RecipeSchema = new mongoose.Schema<IRecipe>({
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

export default mongoose.model<IRecipe>('Recipe', RecipeSchema);
