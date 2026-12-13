import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export function openDb(dataDir: string): DatabaseSync {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(join(dataDir, 'omnes-res.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT DEFAULT '',
      created INTEGER NOT NULL, updated INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS languages (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name TEXT NOT NULL, parent_id TEXT, word_count INTEGER NOT NULL DEFAULT 0,
      version INTEGER NOT NULL DEFAULT 1, doc TEXT NOT NULL, updated INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      language_id TEXT NOT NULL REFERENCES languages(id) ON DELETE CASCADE,
      version INTEGER NOT NULL, word_count INTEGER NOT NULL, doc TEXT NOT NULL, created INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS snapshots_lang ON snapshots(language_id, created);
    CREATE TABLE IF NOT EXISTS audio (
      id TEXT PRIMARY KEY,
      language_id TEXT NOT NULL REFERENCES languages(id) ON DELETE CASCADE,
      word_id TEXT NOT NULL, mime TEXT NOT NULL, data BLOB NOT NULL, created INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS audio_word ON audio(language_id, word_id);
    CREATE TABLE IF NOT EXISTS quiz (
      language_id TEXT NOT NULL REFERENCES languages(id) ON DELETE CASCADE,
      item TEXT NOT NULL, box INTEGER NOT NULL, due INTEGER NOT NULL,
      correct INTEGER NOT NULL DEFAULT 0, wrong INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (language_id, item)
    );
  `);
  return db;
}
