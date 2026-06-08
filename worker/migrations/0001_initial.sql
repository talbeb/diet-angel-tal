CREATE TABLE IF NOT EXISTS meals (
  _id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  meal TEXT NOT NULL,
  amount TEXT NOT NULL DEFAULT '',
  time TEXT NOT NULL,
  yellow_stars REAL NOT NULL DEFAULT 0,
  red_stars REAL NOT NULL DEFAULT 0,
  free TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_meals_date_time ON meals (date, time);

CREATE TABLE IF NOT EXISTS weight_entries (
  _id TEXT PRIMARY KEY,
  date TEXT NOT NULL UNIQUE,
  weight REAL NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_weight_entries_date ON weight_entries (date);

CREATE TABLE IF NOT EXISTS settings (
  _id TEXT PRIMARY KEY,
  weight_goal REAL,
  max_yellow_stars REAL,
  max_red_stars REAL,
  trainings_per_week INTEGER,
  preferred_days TEXT NOT NULL DEFAULT '[]',
  preferred_time_from TEXT,
  preferred_time_to TEXT,
  session_duration_min INTEGER,
  google_calendar_refresh_token TEXT
);

CREATE TABLE IF NOT EXISTS training (
  _id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  duration_min INTEGER NOT NULL,
  google_event_id TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_training_date_time ON training (date, start_time);

CREATE TABLE IF NOT EXISTS meal_catalog_items (
  _id TEXT PRIMARY KEY,
  meal_name TEXT NOT NULL,
  amount TEXT NOT NULL,
  number_of_yellow_stars REAL NOT NULL,
  number_of_red_stars REAL NOT NULL,
  free INTEGER NOT NULL,
  category TEXT NOT NULL DEFAULT ''
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_meal_catalog_items_name_amount ON meal_catalog_items (meal_name, amount);
CREATE INDEX IF NOT EXISTS idx_meal_catalog_items_name ON meal_catalog_items (meal_name);

CREATE TABLE IF NOT EXISTS recipes (
  _id TEXT PRIMARY KEY,
  recipe_title TEXT NOT NULL UNIQUE,
  time_to_prep TEXT NOT NULL DEFAULT '',
  number_of_dishes TEXT NOT NULL DEFAULT '',
  number_of_yellow_stars REAL NOT NULL,
  number_of_red_stars REAL NOT NULL,
  tags TEXT NOT NULL DEFAULT '[]',
  ingredients TEXT NOT NULL DEFAULT '',
  how_to_prepare TEXT NOT NULL DEFAULT '',
  images TEXT NOT NULL DEFAULT '[]'
);

CREATE INDEX IF NOT EXISTS idx_recipes_title ON recipes (recipe_title);
