import { Router, Request, Response } from 'express';
import Recipe from '../models/Recipe';

const router = Router();

router.get('/recipes', async (req: Request, res: Response) => {
  const filter: Record<string, unknown> = {};

  if (typeof req.query.q === 'string' && req.query.q.trim()) {
    filter.recipeTitle = { $regex: req.query.q.trim(), $options: 'i' };
  }

  const items = await Recipe.find(filter).sort({ recipeTitle: 1 }).lean();
  res.json(items);
});

router.get('/recipes/:id', async (req: Request, res: Response) => {
  const item = await Recipe.findById(req.params.id).lean();
  if (!item) {
    res.status(404).json({ error: 'Recipe not found' });
    return;
  }
  res.json(item);
});

export default router;
