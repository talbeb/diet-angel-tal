import { useEffect, useMemo, useState } from 'react';
import { Recipe } from '../types';
import { fetchRecipes } from '../api/recipes';
import styles from './RecipesView.module.css';

function HalfStar({ color }: { color: string }) {
  return (
    <span className={styles.halfStar}>
      <span className={styles.halfStarBg}>★</span>
      <span className={styles.halfStarFill} style={{ color }}>★</span>
    </span>
  );
}

function Stars({ yellow, red }: { yellow: number; red: number }) {
  function render(count: number, color: string) {
    if (count <= 0) return null;
    const full = Math.floor(count);
    const half = count - full >= 0.5;
    return (
      <span style={{ color }}>
        {'★'.repeat(full)}
        {half && <HalfStar color={color} />}
      </span>
    );
  }
  return (
    <span className={styles.stars}>
      {render(yellow, '#f5a623')}
      {render(red, '#e53935')}
    </span>
  );
}

export default function RecipesView() {
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Recipe | null>(null);

  useEffect(() => {
    fetchRecipes()
      .then((data) => setRecipes(data))
      .catch(() => setError('לא ניתן לטעון מתכונים'))
      .finally(() => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim();
    if (!q) return recipes;
    return recipes.filter((r) => r.recipeTitle.includes(q));
  }, [recipes, query]);

  if (selected) return <RecipeDetail recipe={selected} onBack={() => setSelected(null)} />;

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <h1 className={styles.title}>מתכונים</h1>
        <input
          className={styles.search}
          type="text"
          placeholder="חיפוש מתכון…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </header>

      {loading && <p className={styles.empty}>טוען…</p>}
      {error && <p className={styles.empty}>{error}</p>}
      {!loading && !error && filtered.length === 0 && (
        <p className={styles.empty}>אין מתכונים</p>
      )}

      <div className={styles.list}>
        {filtered.map((r) => (
          <button
            key={r._id}
            className={styles.card}
            onClick={() => setSelected(r)}
            type="button"
          >
            {r.images[0] ? (
              <img
                className={styles.thumb}
                src={`/recipes-images/${r.images[0]}`}
                alt=""
                loading="lazy"
                onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
              />
            ) : (
              <div className={`${styles.thumb} ${styles.thumbPlaceholder}`}>🍽</div>
            )}
            <div className={styles.cardBody}>
              <div className={styles.cardHeader}>
                <span className={styles.cardTitle}>{r.recipeTitle}</span>
                <Stars yellow={r.numberOfYellowStars} red={r.numberOfRedStars} />
              </div>
              <div className={styles.meta}>
                <span>⏱ {r.timeToPrep}</span>
                <span>🍽 {r.numberOfDishes}</span>
              </div>
              {r.tags.length > 0 && (
                <div className={styles.tags}>
                  {r.tags.map((t) => (
                    <span key={t} className={styles.tag}>{t}</span>
                  ))}
                </div>
              )}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

function RecipeDetail({ recipe, onBack }: { recipe: Recipe; onBack: () => void }) {
  const [imgIdx, setImgIdx] = useState(0);

  return (
    <div className={styles.container}>
      <header className={styles.detailHeader}>
        <button className={styles.backBtn} onClick={onBack} type="button">→</button>
        <h1 className={styles.detailTitle}>{recipe.recipeTitle}</h1>
      </header>

      {recipe.images.length > 0 && (
        <div className={styles.gallery}>
          <img
            className={styles.heroImg}
            src={`/recipes-images/${recipe.images[imgIdx]}`}
            alt=""
            onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
          />
          {recipe.images.length > 1 && (
            <div className={styles.dots}>
              {recipe.images.map((_, i) => (
                <button
                  key={i}
                  className={`${styles.dot} ${i === imgIdx ? styles.dotActive : ''}`}
                  onClick={() => setImgIdx(i)}
                  type="button"
                  aria-label={`תמונה ${i + 1}`}
                />
              ))}
            </div>
          )}
        </div>
      )}

      <div className={styles.detailMeta}>
        <span>⏱ {recipe.timeToPrep}</span>
        <span>🍽 {recipe.numberOfDishes}</span>
        <Stars yellow={recipe.numberOfYellowStars} red={recipe.numberOfRedStars} />
      </div>

      {recipe.tags.length > 0 && (
        <div className={styles.tags}>
          {recipe.tags.map((t) => (
            <span key={t} className={styles.tag}>{t}</span>
          ))}
        </div>
      )}

      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>רכיבים</h2>
        <ul className={styles.lines}>
          {recipe.ingredients.split('\n').filter(Boolean).map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      </section>

      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>אופן ההכנה</h2>
        <ol className={styles.lines}>
          {recipe.howToPrepare.split('\n').filter(Boolean).map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ol>
      </section>
    </div>
  );
}
