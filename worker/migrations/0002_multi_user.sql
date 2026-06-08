-- Multi-user support: add a users table, scope personal data by user_id,
-- and assign all existing single-user data to the owner account.

-- users
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

INSERT OR IGNORE INTO users (id, email, created_at)
VALUES ('usr_owner_talbe', 'talbe@wix.com', '2026-06-02T00:00:00.000Z');

-- meals: add nullable user_id, backfill to owner, index by (user_id, date, time)
ALTER TABLE meals ADD COLUMN user_id TEXT;
UPDATE meals SET user_id = 'usr_owner_talbe' WHERE user_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_meals_user_date_time ON meals (user_id, date, time);

-- training: same pattern
ALTER TABLE training ADD COLUMN user_id TEXT;
UPDATE training SET user_id = 'usr_owner_talbe' WHERE user_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_training_user_date_time ON training (user_id, date, start_time);

-- weight_entries: rebuild so the uniqueness is per-user-per-day (was UNIQUE(date))
CREATE TABLE weight_entries_new (
  _id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  date TEXT NOT NULL,
  weight REAL NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (user_id, date)
);
INSERT INTO weight_entries_new (_id, user_id, date, weight, created_at)
  SELECT _id, 'usr_owner_talbe', date, weight, created_at FROM weight_entries;
DROP TABLE weight_entries;
ALTER TABLE weight_entries_new RENAME TO weight_entries;
CREATE INDEX IF NOT EXISTS idx_weight_entries_user_date ON weight_entries (user_id, date);

-- settings: rebuild from a hardcoded singleton (_id = 'settings') to a per-user row
CREATE TABLE settings_new (
  user_id TEXT PRIMARY KEY,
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
INSERT INTO settings_new (
  user_id, weight_goal, max_yellow_stars, max_red_stars, trainings_per_week,
  preferred_days, preferred_time_from, preferred_time_to, session_duration_min,
  google_calendar_refresh_token
)
SELECT 'usr_owner_talbe', weight_goal, max_yellow_stars, max_red_stars, trainings_per_week,
  preferred_days, preferred_time_from, preferred_time_to, session_duration_min,
  google_calendar_refresh_token
FROM settings WHERE _id = 'settings';
DROP TABLE settings;
ALTER TABLE settings_new RENAME TO settings;
