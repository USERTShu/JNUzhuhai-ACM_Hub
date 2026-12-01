import { once } from 'node:events';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import {
  db, transaction, hashPassword, checkPassword, createSession, sessionHash, sessionLifetime,
} from './database.mjs';
import { controlHost, createServiceControl, readServiceState } from './scripts/service-control.mjs';

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const mimeTypes = {
  'index.html': 'text/html; charset=utf-8',
  'styles.css': 'text/css; charset=utf-8',
  'app.js': 'text/javascript; charset=utf-8',
  'demo.js': 'text/javascript; charset=utf-8',
  'hero.webp': 'image/webp',
};
const publicFiles = new Map();
for (const name of Object.keys(mimeTypes)) {
  try {
    publicFiles.set(name, readFileSync(new URL(`./public/${name}`, import.meta.url)));
  } catch (error) {
    if (name !== 'hero.webp' || error.code !== 'ENOENT') throw error;
  }
}
const maxUpload = 20 * 1024 * 1024;
const localZone = 'Asia/Shanghai';
const privileged = user => ['developer', 'coach'].includes(user?.role);
const fail = (status, message) => { throw new HttpError(status, message); };
const nowYear = () => Number(new Intl.DateTimeFormat('en', { timeZone: localZone, year: 'numeric' }).format());

function json(res, value, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}

async function body(req, limit) {
  const chunks = [];
  let size = 0;
  let oversized = Number(req.headers['content-length']) > limit;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) oversized = true;
    if (!oversized) chunks.push(chunk);
  }
  if (oversized) fail(413, '提交内容超过大小限制。');
  return Buffer.concat(chunks);
}

async function readJson(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') fail(415, '请求格式错误。');
  const bytes = await body(req, 512 * 1024);
  let value;
  try {
    value = JSON.parse(bytes);
  } catch {
    fail(400, '请求格式错误。');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, '请求格式错误。');
  return value;
}

function textField(value, label, maximum, required = true) {
  const text = typeof value === 'string' ? value.trim() : '';
  if ((required && !text) || text.length > maximum) fail(400, `${label}须在${required ? ' 1 至 ' : ' '}${maximum} 字以内。`);
  return text;
}

function listField(value, label, maximum) {
  if (!Array.isArray(value) || value.length > maximum) fail(400, `${label}最多可添加 ${maximum} 项。`);
  return value;
}

function positiveId(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) fail(400, '无效的编号。');
  return id;
}

function tokenFrom(req) {
  return req.headers.cookie?.match(/(?:^|;\s*)acm_session=([A-Za-z0-9_-]{43})(?:;|$)/)?.[1];
}

function setSession(req, res, token = '') {
  const secure = req.socket.encrypted || process.env.ACM_SECURE_COOKIE === '1' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `acm_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${token ? sessionLifetime : 0}${secure}`);
}

function currentUser(req) {
  const token = tokenFrom(req);
  if (!token) return null;
  return db.prepare(`
    SELECT users.id, account, name, enrollment_year AS enrollmentYear, role
    FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE token_hash = ? AND expires > ?
  `).get(sessionHash(token), Date.now()) || null;
}

function assertSameOrigin(req) {
  const fetchSite = req.headers['sec-fetch-site'];
  if (fetchSite && !['same-origin', 'none'].includes(fetchSite)) fail(403, '请求来源无效。');
  const origin = req.headers.origin;
  if (!origin) return;
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    fail(403, '请求来源无效。');
  }
  const allowedOrigin = process.env.ACM_ORIGIN;
  if (allowedOrigin ? parsed.origin !== allowedOrigin : parsed.host !== req.headers.host) fail(403, '请求来源无效。');
}

const authAttempts = new Map();
function rateLimit(req, account) {
  const ip = req.socket.remoteAddress;
  const now = Date.now();
  for (const [key, info] of authAttempts) if (info.until <= now) authAttempts.delete(key);
  for (const [key, limit] of [[`ip:${ip}`, 60], [`account:${ip}:${account}`, 12]]) {
    const info = authAttempts.get(key) || { count: 0, until: now + 10 * 60 * 1000 };
    if (info.count >= limit) fail(429, '尝试次数过多，请稍后再试。');
    info.count += 1;
    authAttempts.set(key, info);
  }
}

function passwordField(value) {
  if (typeof value !== 'string' || value.length < 6 || value.length > 128 || !value.trim()) {
    fail(400, '请设置 6 至 128 位密码。');
  }
  return value;
}

async function authenticate(req, res, path) {
  const data = await readJson(req);
  const account = typeof data.account === 'string' ? data.account.trim() : '';
  if (!/^\d{3,30}$/.test(account)) fail(400, '请输入有效的学号。');
  rateLimit(req, account);

  if (path === '/api/register') {
    if (data.role !== 'student') fail(403, '目前仅开放学生注册。');
    const name = textField(data.name, '姓名', 30);
    const enrollmentYear = Number(data.enrollmentYear);
    if (!Number.isInteger(enrollmentYear) || enrollmentYear < 1950 || enrollmentYear > nowYear() + 1) {
      fail(400, '请输入有效的入学年份。');
    }
    if (db.prepare('SELECT 1 FROM users WHERE account = ?').get(account)) fail(409, '该学号已注册。');
    const password = await hashPassword(passwordField(data.password));
    try {
      transaction(() => {
        const result = db.prepare("INSERT INTO users (account, name, enrollment_year, password, role) VALUES (?, ?, ?, ?, 'student')")
          .run(account, name, enrollmentYear, password);
        db.prepare("INSERT INTO membership VALUES (1, ?, 'student')").run(result.lastInsertRowid);
      });
    } catch (error) {
      if (db.prepare('SELECT 1 FROM users WHERE account = ?').get(account)) fail(409, '该学号已注册。');
      throw error;
    }
    return json(res, { registered: true }, 201);
  }

  const password = typeof data.password === 'string' ? data.password : '';
  if (password.length > 128) fail(400, '请输入有效的密码。');
  const record = db.prepare('SELECT * FROM users WHERE account = ?').get(account);
  const matches = await checkPassword(password, record?.password);
  if (!matches || record.role === 'coach') fail(401, '学号或密码错误。');
  authAttempts.delete(`account:${req.socket.remoteAddress}:${account}`);
  setSession(req, res, createSession(record.id));
  return json(res, { signedIn: true });
}

function teamsFor(user) {
  if (privileged(user)) return db.prepare("SELECT id, name, 'global' AS role FROM teams ORDER BY id").all();
  return db.prepare(`
    SELECT teams.id, teams.name, membership.role FROM teams
    JOIN membership ON teams.id = membership.team_id WHERE user_id = ? ORDER BY teams.id
  `).all(user.id);
}

function teamAccess(user, teamId) {
  const team = teamsFor(user).find(item => item.id === teamId);
  if (!team) fail(404, '找不到这个团队。');
  return { ...team, canManage: team.role !== 'student' };
}

function documentAccess(user, id, write = false) {
  const document = db.prepare('SELECT * FROM documents WHERE id = ?').get(id);
  if (!document) fail(404, '找不到这项内容。');
  const team = teamAccess(user, document.team_id);
  if (write && !team.canManage) fail(403, '你的团队角色无法管理这项内容。');
  return { document, team };
}

function documentFields(data, kind) {
  const title = textField(data.title, '标题', 100);
  const summary = textField(data.summary, '简介', 300, false);
  const category = textField(data.category, '分类', 24);
  const dueDate = kind === 'training' && data.dueDate ? data.dueDate : null;
  if (dueDate) {
    if (typeof dueDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) fail(400, '截止日期无效。');
    const date = new Date(dueDate);
    if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== dueDate) fail(400, '截止日期无效。');
  }

  const usedIds = new Set();
  function itemId(value) {
    if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(value) || usedIds.has(value) ||
        ['__proto__', 'constructor', 'prototype'].includes(value)) fail(400, '内容编号无效或重复。');
    usedIds.add(value);
    return value;
  }

  const blocks = listField(data.blocks, '内容区块', 30).map(block => {
    const id = itemId(block?.id);
    if (block.type === 'text') {
      return { id, type: 'text', title: textField(block.title, '小标题', 100, false), text: textField(block.text, '正文', 20000) };
    }
    if (kind === 'training' && block.type === 'problems') {
      const problems = listField(block.problems, '题目', 100).map(problem => {
        const label = textField(problem?.label, '题目名称', 120);
        const url = textField(problem?.url, '题目链接', 1000, false);
        if (url && !URL.canParse(url)) fail(400, '题目链接须为有效的网页链接。');
        if (url && !['https:', 'http:'].includes(new URL(url).protocol)) fail(400, '题目链接须使用 HTTP 或 HTTPS。');
        return { id: itemId(problem.id), label, url };
      });
      if (!problems.length) fail(400, '每个题单至少需要一道题。');
      return { id, type: 'problems', title: textField(block.title, '题单名称', 100), problems };
    }
    if (kind === 'training' && block.type === 'survey') {
      const questions = listField(block.questions, '问题', 30).map(question => {
        const options = listField(question?.options, '选项', 20).map(option => textField(option, '选项', 120));
        if (options.length === 1 || new Set(options).size !== options.length) fail(400, '选择题至少需要两个不同选项。');
        return { id: itemId(question.id), label: textField(question.label, '问题', 240), options };
      });
      if (!questions.length) fail(400, '每份问卷至少需要一个问题。');
      return { id, type: 'survey', title: textField(block.title, '问卷名称', 100), questions };
    }
    fail(400, '不支持此内容类型。');
  });

  if (kind === 'training' && !blocks.length) fail(400, '请至少添加一项训练内容。');
  return [title, summary, category, dueDate, JSON.stringify(blocks)];
}

function trainingItems(blocks) {
  const problems = blocks.flatMap(block => block.problems || []);
  const questions = blocks.flatMap(block => block.questions || []);
  return { problems, questions };
}

function readProgress(blocks, row) {
  const { problems, questions } = trainingItems(blocks);
  const savedCompleted = new Set(JSON.parse(row?.completed || '[]'));
  const completed = problems.filter(item => savedCompleted.has(item.id)).map(item => item.id);
  const savedAnswers = JSON.parse(row?.answers || '{}');
  const answers = Object.fromEntries(questions.filter(question => {
    const answer = savedAnswers[question.id];
    return typeof answer === 'string' && answer && (!question.options.length || question.options.includes(answer));
  }).map(question => [question.id, savedAnswers[question.id]]));
  const canFinish = completed.length === problems.length && Object.keys(answers).length === questions.length;
  const finished = Boolean(row?.finished && canFinish);
  return { completed, answers, finished, canFinish, started: Boolean(completed.length || Object.keys(answers).length) };
}

function serializeDocument(row, detail = false) {
  const blocks = JSON.parse(row.blocks);
  const { problems, questions } = trainingItems(blocks);
  const item = {
    id: row.id, teamId: row.team_id, kind: row.kind, title: row.title, summary: row.summary,
    category: row.category, dueDate: row.due_date, createdAt: row.created_at, updatedAt: row.updated_at,
    problemCount: problems.length, questionCount: questions.length,
    progress: readProgress(blocks, row),
  };
  if (detail) {
    item.blocks = blocks;
    item.attachments = db.prepare('SELECT id, name, length(bytes) AS size FROM attachments WHERE document_id = ? ORDER BY id').all(row.id);
  }
  return item;
}

const documentList = db.prepare(`
  SELECT documents.*, progress.completed, progress.answers, progress.finished
  FROM documents LEFT JOIN progress ON progress.document_id = documents.id AND progress.user_id = ?
  WHERE documents.team_id = ? ORDER BY documents.created_at DESC, documents.id DESC
`);

async function updateProgress(req, res, user, document) {
  if (document.kind !== 'training') fail(404, '找不到这项训练任务。');
  const data = await readJson(req);
  const updated = transaction(() => {
    document = documentAccess(user, document.id).document;
    const blocks = JSON.parse(document.blocks);
    const { problems, questions } = trainingItems(blocks);
    const current = db.prepare('SELECT * FROM progress WHERE document_id = ? AND user_id = ?').get(document.id, user.id);
    const state = readProgress(blocks, current);

    if (data.action === 'problem') {
      if (!problems.some(item => item.id === data.id) || typeof data.checked !== 'boolean') fail(400, '题目无效。');
      const completed = new Set(state.completed);
      if (data.checked) completed.add(data.id);
      else completed.delete(data.id);
      state.completed = Array.from(completed);
    } else if (data.action === 'survey') {
      const section = blocks.find(block => block.id === data.id && block.type === 'survey');
      if (!section || !data.answers || typeof data.answers !== 'object') fail(400, '问卷无效。');
      for (const question of section.questions) {
        const answer = textField(data.answers[question.id], '答案', 4000);
        if (question.options.length && !question.options.includes(answer)) fail(400, '请选择有效答案。');
        state.answers[question.id] = answer;
      }
    } else if (data.action === 'finish') {
      if (!state.canFinish) fail(400, '请先完成题目并提交问卷。');
      state.finished = true;
    } else {
      fail(400, '无效的训练操作。');
    }

    const progress = readProgress(blocks, {
      completed: JSON.stringify(state.completed), answers: JSON.stringify(state.answers), finished: state.finished,
    });
    db.prepare(`
      INSERT INTO progress (document_id, user_id, completed, answers, finished) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(document_id, user_id) DO UPDATE SET completed = excluded.completed, answers = excluded.answers, finished = excluded.finished
    `).run(document.id, user.id, JSON.stringify(progress.completed), JSON.stringify(progress.answers), Number(progress.finished));
    return progress;
  });
  return json(res, updated);
}

async function teamsRoute(req, res, user, path) {
  if (!privileged(user)) fail(403, '仅开发者或教练可以管理团队成员。');
  if (path === '/api/teams' && req.method === 'POST') {
    const name = textField((await readJson(req)).name, '团队名称', 50);
    const result = db.prepare('INSERT OR IGNORE INTO teams (name) VALUES (?)').run(name);
    if (!result.changes) fail(409, '这个团队名称已存在。');
    return json(res, { id: Number(result.lastInsertRowid), name }, 201);
  }

  const route = /^\/api\/teams\/(\d+)(?:\/(members)(?:\/(\d+))?)?$/.exec(path);
  if (!route) fail(404, '找不到这个页面。');
  const id = positiveId(route[1]);
  teamAccess(user, id);
  if (!route[2] && req.method === 'PATCH') {
    const name = textField((await readJson(req)).name, '团队名称', 50);
    const result = db.prepare('UPDATE OR IGNORE teams SET name = ? WHERE id = ?').run(name, id);
    if (!result.changes) fail(409, '这个团队名称已存在。');
    return json(res, { name });
  }
  if (!route[2] && req.method === 'DELETE') {
    if (id === 1) fail(400, '默认训练队须保留，用于接收新注册的学员。');
    db.prepare('DELETE FROM teams WHERE id = ?').run(id);
    return json(res, { deleted: true });
  }
  if (route[2] && !route[3] && req.method === 'GET') {
    return json(res, db.prepare(`
      SELECT users.id, name, account, enrollment_year AS enrollmentYear, membership.role
      FROM membership JOIN users ON user_id = users.id WHERE team_id = ?
      ORDER BY membership.role, name, account
    `).all(id));
  }
  if (route[2] && !route[3] && req.method === 'POST') {
    const data = await readJson(req);
    const account = textField(data.account, '学号', 30);
    if (!['student', 'admin'].includes(data.role)) fail(400, '无效的团队角色。');
    const member = db.prepare("SELECT id FROM users WHERE account = ? AND role = 'student'").get(account);
    if (!member) fail(404, '找不到该学号的学生账号。');
    db.prepare(`
      INSERT INTO membership VALUES (?, ?, ?)
      ON CONFLICT(team_id, user_id) DO UPDATE SET role = excluded.role
    `).run(id, member.id, data.role);
    return json(res, { saved: true });
  }
  if (route[3] && req.method === 'DELETE') {
    db.prepare('DELETE FROM membership WHERE team_id = ? AND user_id = ?').run(id, positiveId(route[3]));
    return json(res, { deleted: true });
  }
  fail(404, '找不到这个页面。');
}

async function documentsRoute(req, res, user, path) {
  if (path === '/api/documents' && req.method === 'POST') {
    const data = await readJson(req);
    const team = teamAccess(user, positiveId(data.teamId));
    if (!team.canManage) fail(403, '你的团队角色无法发布内容。');
    if (!['training', 'resource'].includes(data.kind)) fail(400, '无效的内容类型。');
    const fields = documentFields(data, data.kind);
    const result = db.prepare(`
      INSERT INTO documents (team_id, author_id, kind, title, summary, category, due_date, blocks) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(team.id, user.id, data.kind, ...fields);
    return json(res, { id: Number(result.lastInsertRowid) }, 201);
  }

  const route = /^\/api\/documents\/(\d+)(?:\/(progress|responses))?$/.exec(path);
  if (!route) fail(404, '找不到这项内容。');
  const { document, team } = documentAccess(user, positiveId(route[1]), req.method === 'PATCH' || req.method === 'DELETE' || route[2] === 'responses');
  if (route[2] === 'progress' && req.method === 'POST') return updateProgress(req, res, user, document);
  if (route[2] === 'responses' && req.method === 'GET') {
    if (document.kind !== 'training') fail(404, '找不到这项训练任务。');
    const rows = db.prepare(`
      SELECT users.name, users.account, progress.* FROM progress
      JOIN users ON users.id = progress.user_id WHERE document_id = ?
      ORDER BY users.name, users.account
    `).all(document.id);
    return json(res, rows.map(row => ({
      name: row.name, account: row.account, ...readProgress(JSON.parse(document.blocks), row),
    })));
  }
  if (!route[2] && req.method === 'GET') {
    const progress = db.prepare('SELECT * FROM progress WHERE document_id = ? AND user_id = ?').get(document.id, user.id);
    return json(res, { ...serializeDocument({ ...document, ...progress }, true), team });
  }
  if (!route[2] && req.method === 'PATCH') {
    const fields = documentFields(await readJson(req), document.kind);
    documentAccess(user, document.id, true);
    db.prepare(`
      UPDATE documents SET title = ?, summary = ?, category = ?, due_date = ?, blocks = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ') WHERE id = ?
    `).run(...fields, document.id);
    return json(res, { saved: true });
  }
  if (!route[2] && req.method === 'DELETE') {
    db.prepare('DELETE FROM documents WHERE id = ?').run(document.id);
    return json(res, { deleted: true });
  }
  fail(404, '找不到这项内容。');
}

async function filesRoute(req, res, user, url) {
  const route = /^\/api\/files\/(\d+)$/.exec(url.pathname);
  if (!route) fail(404, '找不到这个文件。');
  const id = positiveId(route[1]);
  if (req.method === 'POST') {
    documentAccess(user, id, true);
    const name = textField(url.searchParams.get('name'), '文件名', 255);
    if (/[\/\\\x00-\x1f\x7f]/.test(name) || ['.', '..'].includes(name)) fail(400, '文件名无效。');
    const bytes = await body(req, maxUpload);
    documentAccess(user, id, true);
    const result = db.prepare('INSERT INTO attachments (document_id, name, bytes) VALUES (?, ?, ?)').run(id, name, bytes);
    return json(res, { id: Number(result.lastInsertRowid), name, size: bytes.length }, 201);
  }
  const file = db.prepare('SELECT name, document_id FROM attachments WHERE id = ?').get(id);
  if (!file) fail(404, '找不到这个文件。');
  documentAccess(user, file.document_id, req.method === 'DELETE');
  if (req.method === 'DELETE') {
    db.prepare('DELETE FROM attachments WHERE id = ?').run(id);
    return json(res, { deleted: true });
  }
  if (req.method === 'GET') {
    const filename = encodeURIComponent(file.name).replace(/['()*]/g, char => `%${char.charCodeAt(0).toString(16)}`);
    const { bytes } = db.prepare('SELECT bytes FROM attachments WHERE id = ?').get(id);
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream', 'Content-Length': bytes.length, 'Cache-Control': 'no-store',
      'Content-Disposition': `attachment; filename*=UTF-8''${filename}`,
    });
    return res.end(bytes);
  }
  fail(405, '不支持此请求方法。');
}

async function api(req, res, url) {
  const path = url.pathname;
  if (!['GET', 'HEAD'].includes(req.method)) assertSameOrigin(req);
  if (['/api/login', '/api/register'].includes(path) && req.method === 'POST') return authenticate(req, res, path);
  const user = currentUser(req);
  if (path === '/api/session' && req.method === 'GET') return json(res, { user, teams: user ? teamsFor(user) : [] });
  if (path === '/api/logout' && req.method === 'POST') {
    const token = tokenFrom(req);
    if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sessionHash(token));
    setSession(req, res);
    return json(res, { signedOut: true });
  }
  if (!user) fail(401, '请先登录。');

  if (path === '/api/password' && req.method === 'POST') {
    const data = await readJson(req);
    const oldPassword = typeof data.oldPassword === 'string' ? data.oldPassword : '';
    rateLimit(req, user.account);
    const record = db.prepare('SELECT password FROM users WHERE id = ?').get(user.id);
    if (oldPassword.length > 128 || !await checkPassword(oldPassword, record.password)) fail(400, '当前密码错误。');
    const password = await hashPassword(passwordField(data.password));
    const token = transaction(() => {
      const result = db.prepare('UPDATE users SET password = ? WHERE id = ? AND password = ?').run(password, user.id, record.password);
      if (!result.changes) fail(409, '密码已更改，请重新登录。');
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
      return createSession(user.id);
    });
    setSession(req, res, token);
    return json(res, { saved: true });
  }

  if (path === '/api/documents' && req.method === 'GET') {
    const team = teamAccess(user, positiveId(url.searchParams.get('team')));
    return json(res, { team, documents: documentList.all(user.id, team.id).map(row => serializeDocument(row)) });
  }
  if (path.startsWith('/api/teams')) return teamsRoute(req, res, user, path);
  if (path.startsWith('/api/documents')) return documentsRoute(req, res, user, path);
  if (path.startsWith('/api/files/')) return filesRoute(req, res, user, url);
  fail(404, '找不到这个页面。');
}

const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'; form-action 'self'");
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (!['GET', 'HEAD'].includes(req.method)) fail(405, '不支持此请求方法。');
    if (url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(process.env.ACM_READY_TOKEN || 'ok');
    }
    const appRoute = /^(?:\/$|\/(?:training|resources|login|register|teams|password)(?:\/(?:new|[a-z0-9-]+)(?:\/edit)?)?\/?$)/.test(url.pathname);
    const file = appRoute ? 'index.html' : url.pathname.slice(1);
    if (!publicFiles.has(file)) fail(404, '找不到这个页面。');
    res.writeHead(200, {
      'Content-Type': mimeTypes[file],
      'Cache-Control': file === 'index.html' ? 'no-cache' : 'public, max-age=300',
    });
    return res.end(req.method === 'HEAD' ? undefined : publicFiles.get(file));
  } catch (error) {
    if (!error.status) console.error(error);
    if (!res.headersSent) return json(res, { error: error.status ? error.message : '服务暂时不可用，请稍后重试。' }, error.status || 500);
    res.destroy();
  }
});

const port = Number(process.env.ACM_PORT || 3000);
const managedToken = process.connected ? process.env.ACM_SERVICE_TOKEN : null;
let control;
let shutdown;

function closeApplication() {
  shutdown ??= new Promise((resolve, reject) => {
    server.close(() => {
      try {
        db.close();
        resolve();
      } catch (error) {
        reject(error);
      }
    });
  });
  return shutdown;
}

async function quit() {
  await closeApplication();
  control?.close();
}

function reportError(error) {
  console.error(error);
  process.exitCode = 1;
}

if (managedToken) {
  process.once('disconnect', () => {
    try {
      if (readServiceState()?.token === managedToken) return;
    } catch (error) {
      reportError(error);
    }
    quit().catch(reportError);
  });
}

async function launch() {
  server.listen(port, process.env.ACM_HOST || '127.0.0.1');
  await once(server, 'listening');
  if (shutdown) return;
  if (managedToken) {
    control = createServiceControl(managedToken, closeApplication);
    control.listen(0, controlHost);
    await once(control, 'listening');
    if (process.connected) process.send({ controlPort: control.address().port });
  }
  console.log(`JNU珠海ACM基地 · http://localhost:${port}`);
}

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => quit().catch(reportError));
}

launch().catch(async error => {
  reportError(error);
  if (managedToken && process.connected) process.send({ error: error.code || 'STARTUP_FAILED' });
  await quit().catch(reportError);
});
