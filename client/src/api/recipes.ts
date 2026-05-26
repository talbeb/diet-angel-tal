import { Recipe } from '../types';

const BASE = '/api';

export async function fetchRecipes(q?: string): Promise<Recipe[]> {
  const url = q ? `${BASE}/recipes?q=${encodeURIComponent(q)}` : `${BASE}/recipes`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Failed to fetch recipes');
  return res.json();
}
