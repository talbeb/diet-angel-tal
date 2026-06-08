import { useEffect, useMemo, useState } from 'react';
import { MealCatalogItem } from '../types';
import { fetchMealCatalog } from '../api/meals';
import styles from './MealCatalogSheet.module.css';

interface Props {
  defaultTime: string;
  onAdd: (meal: BuiltCatalogMeal, time: string) => Promise<void>;
  onClose: () => void;
}

export interface BuiltCatalogMealItem {
  item: MealCatalogItem;
  quantity: number;
}

export interface BuiltCatalogMeal {
  items: BuiltCatalogMealItem[];
  yellowStars: number;
  redStars: number;
}

type SelectionState = Record<string, BuiltCatalogMealItem>;

function groupByCategory(items: MealCatalogItem[]): [string, MealCatalogItem[]][] {
  const map = new Map<string, MealCatalogItem[]>();
  for (const item of items) {
    const cat = item.category || 'כללי';
    if (!map.has(cat)) map.set(cat, []);
    map.get(cat)!.push(item);
  }
  return [...map.entries()].sort(([a], [b]) => {
    if (a === 'כללי') return 1;
    if (b === 'כללי') return -1;
    return a.localeCompare(b, 'he');
  });
}

function HalfStar() {
  return (
    <span className={styles.halfStar}>
      <span className={styles.halfStarBg}>★</span>
      <span className={styles.halfStarFill}>★</span>
    </span>
  );
}

function Stars({ yellow, red }: { yellow: number; red: number }) {
  function render(count: number, cls: string) {
    if (count <= 0) return null;
    const full = Math.floor(count);
    const half = count - full >= 0.5;
    return (
      <span className={cls}>
        {'★'.repeat(full)}
        {half && <HalfStar />}
      </span>
    );
  }
  return (
    <span className={styles.stars}>
      {render(red, styles.redStars)}
      {render(yellow, styles.yellowStars)}
    </span>
  );
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)));
}

function parseAmountNumber(value: string): number | null {
  if (/^\d+(\.\d+)?$/.test(value)) return Number(value);
  const fraction = value.match(/^(\d+)\/(\d+)$/);
  if (fraction) return Number(fraction[1]) / Number(fraction[2]);
  return null;
}

const PLURAL_UNITS: Record<string, string> = {
  פרוסה: 'פרוסות',
  יחידה: 'יחידות',
  מנה: 'מנות',
  כף: 'כפות',
  כפית: 'כפיות',
  כוס: 'כוסות',
  גביע: 'גביעים',
  שקית: 'שקיות',
  בקבוק: 'בקבוקים',
};

export function formatAmount(amount: string, quantity: number): string {
  if (quantity <= 1) return amount;

  const [rawNumber, ...rest] = amount.trim().split(/\s+/);
  const baseAmount = parseAmountNumber(rawNumber);
  if (baseAmount == null || rest.length === 0) {
    return `${quantity} × ${amount}`;
  }

  const unit = rest.join(' ');
  const scaledAmount = baseAmount * quantity;
  const scaledUnit = scaledAmount > 1 && PLURAL_UNITS[unit] ? PLURAL_UNITS[unit] : unit;
  return `${formatNumber(scaledAmount)} ${scaledUnit}`;
}

function formatSelectedItemCount(count: number): string {
  return count === 1 ? 'פריט אחד בארוחה' : `${count} פריטים בארוחה`;
}

export default function MealCatalogSheet({ defaultTime, onAdd, onClose }: Props) {
  const [items, setItems] = useState<MealCatalogItem[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [query, setQuery] = useState('');
  const [selection, setSelection] = useState<SelectionState>({});
  const [time, setTime] = useState(defaultTime);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    fetchMealCatalog()
      .then(setItems)
      .catch(() => setLoadError(true));
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => item.mealName.toLowerCase().includes(q));
  }, [items, query]);

  const groups = useMemo(() => groupByCategory(filtered), [filtered]);
  const selectedItems = useMemo(() => Object.values(selection), [selection]);
  const summary = useMemo(() => selectedItems.reduce(
    (acc, selectedItem) => ({
      yellowStars: acc.yellowStars + selectedItem.item.numberOfYellowStars * selectedItem.quantity,
      redStars: acc.redStars + selectedItem.item.numberOfRedStars * selectedItem.quantity,
    }),
    { yellowStars: 0, redStars: 0 },
  ), [selectedItems]);

  function setQuantity(item: MealCatalogItem, nextQuantity: number) {
    setSelection((prev) => {
      const next = { ...prev };
      if (nextQuantity <= 0) {
        delete next[item._id];
      } else {
        next[item._id] = { item, quantity: nextQuantity };
      }
      return next;
    });
  }

  function addItem(item: MealCatalogItem) {
    const selectedItem = selection[item._id];
    if (selectedItem) return;
    setQuantity(item, 1);
  }

  async function handleAdd() {
    if (selectedItems.length === 0) return;
    setAdding(true);
    try {
      await onAdd({ items: selectedItems, ...summary }, time);
      onClose();
    } finally {
      setAdding(false);
    }
  }

  return (
    <>
      <div className={styles.overlay} onClick={onClose} />
      <div className={styles.sheet}>
        <div className={styles.handle} />

        <div className={styles.header}>
          <h2 className={styles.title}>🍽️ הוסף ארוחה</h2>
          <div className={styles.searchWrap}>
            <span className={styles.searchIcon}>🔍</span>
            <input
              className={styles.searchInput}
              type="text"
              placeholder="חיפוש..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoComplete="off"
            />
            {query && (
              <button className={styles.clearBtn} onClick={() => setQuery('')} type="button">
                ×
              </button>
            )}
          </div>

          {selectedItems.length > 0 && (
            <div className={styles.builderSummary} data-testid="meal-builder-summary">
              <div className={styles.summaryHeader}>
                <span className={styles.summaryTitle}>סיכום הארוחה</span>
                <span className={styles.summaryCount}>{formatSelectedItemCount(selectedItems.length)}</span>
              </div>
              <div className={styles.summaryScores}>
                <span className={styles.summaryPill}>⭐ {formatNumber(summary.yellowStars)}</span>
                <span className={styles.summaryPill}>
                  <span className={styles.redStars}>★</span> {formatNumber(summary.redStars)}
                </span>
              </div>
              <span className={styles.summaryHint}>סה״כ ניקוד לפי הכמויות שנבחרו</span>
            </div>
          )}
        </div>

        <div className={styles.list}>
          {loadError && <p className={styles.errorMsg}>לא ניתן לטעון קטלוג.</p>}
          {!loadError && items.length === 0 && <p className={styles.loadingMsg}>טוען…</p>}
          {groups.length === 0 && items.length > 0 && (
            <p className={styles.emptyMsg}>אין תוצאות עבור "{query}"</p>
          )}
          {groups.map(([category, catItems]) => (
            <div key={category}>
              <div className={styles.categoryHeader}>{category}</div>
              {catItems.map((item) => {
                const selectedItem = selection[item._id];
                return (
                  <div
                    key={item._id}
                    className={`${styles.row} ${selectedItem ? styles.rowSelected : ''}`}
                    data-testid={`catalog-row-${item.mealName}`}
                    onClick={() => addItem(item)}
                    role={selectedItem ? undefined : 'button'}
                    tabIndex={selectedItem ? undefined : 0}
                    onKeyDown={(e) => {
                      if (!selectedItem && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        addItem(item);
                      }
                    }}
                  >
                    {selectedItem && (
                      <div className={styles.quantityControl} aria-label={`כמות ${item.mealName}`}>
                        <button
                          className={styles.quantityBtn}
                          onClick={(e) => {
                            e.stopPropagation();
                            setQuantity(item, selectedItem.quantity - 1);
                          }}
                          type="button"
                          aria-label={`הפחת ${item.mealName}`}
                        >
                          −
                        </button>
                        <span className={styles.quantityValue} data-testid={`catalog-quantity-${item.mealName}`}>
                          {selectedItem.quantity}
                        </span>
                        <button
                          className={styles.quantityBtn}
                          onClick={(e) => {
                            e.stopPropagation();
                            setQuantity(item, selectedItem.quantity + 1);
                          }}
                          type="button"
                          aria-label={`הוסף עוד ${item.mealName}`}
                        >
                          +
                        </button>
                      </div>
                    )}
                    <Stars yellow={item.numberOfYellowStars} red={item.numberOfRedStars} />
                    <span className={styles.nameCol}>
                      <span className={styles.mealName}>{item.mealName}</span>
                      <span className={styles.amount}>
                        {formatAmount(item.amount, selectedItem?.quantity ?? 1)}
                      </span>
                    </span>
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        <div className={styles.footer}>
          <div className={styles.timePicker}>
            <label className={styles.timeLabel} htmlFor="catalog-meal-time">🕐 שעה</label>
            <input
              id="catalog-meal-time"
              type="time"
              className={styles.timeInput}
              value={time}
              onChange={(e) => setTime(e.target.value)}
            />
          </div>
          <div className={styles.actions}>
            <button className={styles.cancel} onClick={onClose} type="button">ביטול</button>
            <button
              className={styles.add}
              onClick={handleAdd}
              disabled={selectedItems.length === 0 || adding}
              type="button"
            >
              {adding ? 'מוסיף…' : 'הוסף ארוחה ✓'}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
