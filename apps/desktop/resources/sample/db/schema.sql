-- The project's database (SQLite). Polymuse applies this file whenever it changes;
-- the workflows' Data blocks and apps/studio both use it.

CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  tag TEXT NOT NULL DEFAULT 'general',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS ml_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dataset TEXT NOT NULL,
  hidden INTEGER NOT NULL,
  epochs INTEGER NOT NULL,
  learning_rate REAL NOT NULL,
  accuracy REAL NOT NULL,
  auc REAL,
  final_loss REAL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS weather_readings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  city TEXT NOT NULL,
  temperature REAL,
  wind REAL,
  observed_at TEXT NOT NULL,
  UNIQUE (city, observed_at)
);
