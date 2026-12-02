import { randomBytes, createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
export { hashPassword, checkPassword } from './scripts/password.mjs';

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
    role TEXT NOT NULL CHECK (role IN ('student', 'backend'))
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
    id INTEGER PRIMARY KEY AUTOINCREMENT,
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
  CREATE TABLE IF NOT EXISTS invitations (
    team_id INTEGER PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE, token TEXT NOT NULL UNIQUE
  );
  CREATE TABLE IF NOT EXISTS applications (
    team_id INTEGER REFERENCES teams(id) ON DELETE CASCADE, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (team_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS notices (
    id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    message TEXT NOT NULL, seen INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS notices_recipient ON notices(user_id, id);
  CREATE TABLE IF NOT EXISTS proofs (
    document_id INTEGER REFERENCES documents(id) ON DELETE CASCADE, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    problem TEXT NOT NULL, mime TEXT NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY(document_id,user_id,problem)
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

export function initializeBackend(passwordHash) {
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    transaction(() => {
      const legacy = db.prepare("SELECT sql FROM sqlite_master WHERE name='users'").get().sql.includes("'developer'");
      if (legacy) {
        const staff = db.prepare("SELECT id FROM users WHERE role != 'student' ORDER BY role DESC, id").all();
        const primary = staff[0]?.id;
        for (const { id } of staff.slice(1)) {
          db.prepare('UPDATE documents SET author_id=? WHERE author_id=?').run(primary, id);
          db.prepare(`
            INSERT INTO membership(team_id,user_id,role) SELECT team_id,?,role FROM membership WHERE user_id=?
            ON CONFLICT(team_id,user_id) DO UPDATE SET role='admin' WHERE excluded.role='admin'
          `).run(primary,id);
          for (const record of db.prepare('SELECT * FROM progress WHERE user_id=?').all(id)) {
            const previous = db.prepare('SELECT * FROM progress WHERE user_id=? AND document_id=?').get(primary,record.document_id);
            const completed = [...new Set([...JSON.parse(previous?.completed || '[]'), ...JSON.parse(record.completed)])];
            const answers = { ...JSON.parse(record.answers), ...JSON.parse(previous?.answers || '{}') };
            db.prepare('INSERT OR REPLACE INTO progress VALUES (?,?,?,?,?)')
              .run(record.document_id,primary,JSON.stringify(completed),JSON.stringify(answers),Number(Boolean(previous?.finished || record.finished)));
          }
          db.prepare('DELETE FROM membership WHERE user_id=?').run(id);
          db.prepare('DELETE FROM progress WHERE user_id=?').run(id);
        }
        db.exec(`DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE role!='student');
          CREATE TABLE users_new (id INTEGER PRIMARY KEY, account TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
          enrollment_year INTEGER, password TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('student','backend')));
          INSERT INTO users_new SELECT * FROM users WHERE role='student';`);
        if (primary) db.prepare("INSERT INTO users_new VALUES (?,'jnu','后台',NULL,?,'backend')").run(primary,passwordHash);
        db.exec('DROP TABLE users; ALTER TABLE users_new RENAME TO users');
      }
      db.prepare("INSERT INTO users(account,name,password,role) VALUES ('jnu','后台',?,'backend') ON CONFLICT(account) DO UPDATE SET password=excluded.password").run(passwordHash);
      if (db.prepare('PRAGMA user_version').get().user_version < 1) {
        if (!db.prepare("SELECT sql FROM sqlite_master WHERE name='attachments'").get().sql.includes('AUTOINCREMENT')) {
          db.exec(`
            CREATE TABLE attachments_new (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
              name TEXT NOT NULL, bytes BLOB NOT NULL
            );
            INSERT INTO attachments_new SELECT * FROM attachments;
            DROP TABLE attachments;
            ALTER TABLE attachments_new RENAME TO attachments;
            CREATE INDEX attachments_document ON attachments(document_id);
          `);
        }
        db.exec("INSERT OR IGNORE INTO teams(name) VALUES ('ACM 训练队')");
        db.exec(`
          INSERT INTO membership(team_id, user_id, role)
          SELECT t.id, u.id, 'admin' FROM teams t CROSS JOIN users u
          WHERE t.name = 'ACM 训练队' AND u.account = 'jnu'
            AND (SELECT count(*) FROM membership WHERE user_id = u.id) < 5
          ON CONFLICT(team_id, user_id) DO NOTHING;
          PRAGMA user_version = 1;
        `);
      }
      db.exec("DELETE FROM sessions WHERE user_id=(SELECT id FROM users WHERE account='jnu')");
      if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('数据库关联检查失败。');
    });
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
}

export const sessionLifetime = 7 * 24 * 60 * 60;
export const sessionHash = token => createHash('sha256').update(token).digest('hex');

export function createSession(userId) {
  const token = randomBytes(32).toString('base64url');
  db.prepare('DELETE FROM sessions WHERE expires <= ?').run(Date.now());
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(sessionHash(token), userId, Date.now() + sessionLifetime * 1000);
  return token;
}
