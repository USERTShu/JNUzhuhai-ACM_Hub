import { randomBytes, scrypt, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';

const dataDirectory = resolve(process.env.ACM_DATA_DIR || '.runtime');
if (process.platform !== 'win32') process.umask(0o077);
mkdirSync(dataDirectory, { recursive: true });
export const db = new DatabaseSync(resolve(dataDirectory, 'acm.sqlite'));
db.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    account TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    enrollment_year INTEGER,
    password TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('student', 'coach', 'developer'))
  );
  CREATE TABLE IF NOT EXISTS teams (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE
  );
  CREATE TABLE IF NOT EXISTS membership (
    team_id INTEGER REFERENCES teams(id) ON DELETE CASCADE,
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('student', 'admin')),
    PRIMARY KEY (team_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS documents (
    id INTEGER PRIMARY KEY,
    team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    author_id INTEGER NOT NULL REFERENCES users(id),
    kind TEXT NOT NULL CHECK (kind IN ('training', 'resource')),
    title TEXT NOT NULL,
    summary TEXT NOT NULL,
    category TEXT NOT NULL,
    due_date TEXT,
    blocks TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ'))
  );
  CREATE INDEX IF NOT EXISTS documents_team_kind ON documents(team_id, kind);
  CREATE TABLE IF NOT EXISTS attachments (
    id INTEGER PRIMARY KEY,
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    bytes BLOB NOT NULL
  );
  CREATE INDEX IF NOT EXISTS attachments_document ON attachments(document_id);
  CREATE TABLE IF NOT EXISTS progress (
    document_id INTEGER REFERENCES documents(id) ON DELETE CASCADE,
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    completed TEXT NOT NULL DEFAULT '[]',
    answers TEXT NOT NULL DEFAULT '{}',
    finished INTEGER NOT NULL DEFAULT 0 CHECK (finished IN (0, 1)),
    PRIMARY KEY (document_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires INTEGER NOT NULL
  );
`);

export function transaction(action) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = action();
    db.exec('COMMIT');
    return value;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

const deriveKey = promisify(scrypt);
const scryptOptions = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await deriveKey(password, salt, 64, scryptOptions);
  return `scrypt:${salt}:${key.toString('hex')}`;
}

export async function checkPassword(password, stored) {
  const [, salt, expected] = (stored || dummyHash).split(':');
  const key = await deriveKey(password, salt, 64, scryptOptions);
  return Boolean(stored) && timingSafeEqual(key, Buffer.from(expected, 'hex'));
}

const dummyHash = `scrypt:${randomBytes(16).toString('hex')}:${randomBytes(64).toString('hex')}`;
transaction(() => {
  db.prepare('INSERT OR IGNORE INTO teams (id, name) VALUES (1, ?)').run('ACM 训练队');
  if (!db.prepare('SELECT 1 FROM users WHERE account = ?').get('123')) {
    const salt = randomBytes(16).toString('hex');
    const key = scryptSync(process.env.ACM_INITIAL_PASSWORD || '114514', salt, 64, scryptOptions);
    db.prepare("INSERT INTO users (account, name, password, role) VALUES ('123', '开发者', ?, 'developer')")
      .run(`scrypt:${salt}:${key.toString('hex')}`);
  }
});

export const sessionLifetime = 7 * 24 * 60 * 60;
export const sessionHash = token => createHash('sha256').update(token).digest('hex');

export function createSession(userId) {
  const token = randomBytes(32).toString('base64url');
  db.prepare('DELETE FROM sessions WHERE expires <= ?').run(Date.now());
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(sessionHash(token), userId, Date.now() + sessionLifetime * 1000);
  return token;
}
