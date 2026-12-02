import { randomBytes } from 'node:crypto';
import { backendPasswordMax, promptBackendHash } from './scripts/password.mjs';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import {
  db, initializeBackend, transaction, hashPassword, checkPassword, createSession, sessionHash, sessionLifetime,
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
const maxAccounts = 1000;
const maxUpload = 20 * 1024 * 1024;
const localZone = 'Asia/Shanghai';
const privileged = user => user?.role === 'backend';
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
  return parseJson(await body(req, 512 * 1024));
}

function parseJson(bytes) {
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

function passwordField(value, maximum = 128) {
  if (typeof value !== 'string' || value.length < 6 || value.length > maximum || !value.trim()) {
    fail(400, `请设置 6 至 ${maximum} 位密码。`);
  }
  return value;
}

async function authenticate(req, res, path) {
  const data = await readJson(req);
  const account = typeof data.account === 'string' ? data.account.trim() : '';
  if (!(path === '/api/login' && account === 'jnu') && !/^\d{3,30}$/.test(account)) {
    fail(400, path === '/api/register' ? '请输入有效的学号。' : '请输入有效的账号。');
  }
  rateLimit(req, account);

  if (path === '/api/register') {
    if (data.role !== 'student') fail(403, '目前仅开放学生注册。');
    const name = textField(data.name, '姓名', 30);
    const enrollmentYear = Number(data.enrollmentYear);
    if (!Number.isInteger(enrollmentYear) || enrollmentYear < 1950 || enrollmentYear > nowYear() + 1) {
      fail(400, '请输入有效的入学年份。');
    }
    const exists = db.prepare('SELECT 1 FROM users WHERE account = ?');
    if (exists.get(account)) fail(409, '该学号已注册。');
    const password = await hashPassword(passwordField(data.password));
    transaction(() => {
      if (exists.get(account)) fail(409, '该学号已注册。');
      if (db.prepare('SELECT count(*) AS total FROM users').get().total >= maxAccounts) {
        fail(409, '暂时无法注册，请联系管理员。');
      }
      db.prepare("INSERT INTO users (account, name, enrollment_year, password, role) VALUES (?, ?, ?, ?, 'student')")
        .run(account, name, enrollmentYear, password);
    });
    return json(res, { registered: true }, 201);
  }

  const password = typeof data.password === 'string' ? data.password : '';
  if (password.length > 128) fail(400, '请输入有效的密码。');
  const record = db.prepare('SELECT * FROM users WHERE account = ?').get(account);
  const matches = await checkPassword(password, record?.password);
  if (!matches) fail(401, '账号或密码错误。');
  authAttempts.delete(`account:${req.socket.remoteAddress}:${account}`);
  setSession(req, res, createSession(record.id));
  return json(res, { signedIn: true });
}

function teamsFor(user) {
  if (privileged(user)) return db.prepare(`
    SELECT t.id, t.name, 'global' AS role, (m.user_id IS NOT NULL) AS joined FROM teams t
    LEFT JOIN membership m ON m.team_id=t.id AND m.user_id=? ORDER BY t.id
  `).all(user.id);
  return db.prepare(`
    SELECT teams.id, teams.name, membership.role, 1 AS joined FROM teams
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

function readProgress(blocks, row, proofs) {
  const { problems, questions } = trainingItems(blocks);
  const savedCompleted = new Set(JSON.parse(row?.completed || '[]'));
  const completed = problems.filter(item => savedCompleted.has(item.id) && proofs.includes(item.id)).map(item => item.id);
  const savedAnswers = JSON.parse(row?.answers || '{}');
  const answers = Object.fromEntries(questions.filter(question => {
    const answer = savedAnswers[question.id];
    return typeof answer === 'string' && answer.trim() && (!question.options.length || question.options.includes(answer));
  }).map(question => [question.id, savedAnswers[question.id]]));
  const answeredCount = Object.keys(answers).length;
  const finished = completed.length === problems.length && answeredCount === questions.length;
  return { completed, answers, finished, started: Boolean(proofs.length || answeredCount) };
}

function serializeDocument(row, detail = false) {
  const blocks = JSON.parse(row.blocks);
  const { problems, questions } = trainingItems(blocks);
  const item = {
    id: row.id, teamId: row.team_id, kind: row.kind, title: row.title, summary: row.summary,
    category: row.category, dueDate: row.due_date, createdAt: row.created_at, updatedAt: row.updated_at,
    problemCount: problems.length, questionCount: questions.length,
    progress: row.kind === 'training'
      ? readProgress(blocks, row, row.user_id ? proofIds(row.id, row.user_id) : [])
      : { completed: [], answers: {}, finished: false, started: false },
  };
  if (detail) {
    item.blocks = blocks;
    item.attachments = db.prepare('SELECT id, name, length(bytes) AS size FROM attachments WHERE document_id = ? ORDER BY id').all(row.id);
  }
  return item;
}

const documentList = db.prepare(`
  SELECT documents.*, progress.user_id, progress.completed, progress.answers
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
    const proofs = proofIds(document.id,user.id);
    const state = readProgress(blocks, current, proofs);

    if (data.action === 'problem') {
      if (!problems.some(item => item.id === data.id) || typeof data.checked !== 'boolean') fail(400, '题目无效。');
      const completed = new Set(state.completed);
      if (data.checked) {
        if (!proofs.includes(data.id))
          fail(400,'请先上传自己通过这道题的截图。');
        completed.add(data.id);
      }
      else completed.delete(data.id);
      state.completed = Array.from(completed);
    } else if (data.action === 'survey') {
      const section = blocks.find(block => block.id === data.id && block.type === 'survey');
      if (!section || !data.answers || typeof data.answers !== 'object' || Array.isArray(data.answers)) fail(400, '问卷无效。');
      for (const question of section.questions) {
        if (!Object.hasOwn(data.answers, question.id)) continue;
        const answer = textField(data.answers[question.id], '答案', 4000, false);
        if (answer && question.options.length && !question.options.includes(answer)) fail(400, '请选择有效答案。');
        if (answer) state.answers[question.id] = answer;
        else delete state.answers[question.id];
      }
    } else {
      fail(400, '无效的训练操作。');
    }

    const progress = readProgress(blocks, {
      completed: JSON.stringify(state.completed), answers: JSON.stringify(state.answers),
    }, proofs);
    db.prepare(`
      INSERT INTO progress (document_id, user_id, completed, answers, finished) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(document_id, user_id) DO UPDATE SET completed = excluded.completed, answers = excluded.answers, finished = excluded.finished
    `).run(document.id, user.id, JSON.stringify(progress.completed), JSON.stringify(progress.answers), Number(progress.finished));
    return progress;
  });
  return json(res, updated);
}

function hasTeamSlot(userId) {
  return db.prepare('SELECT count(*) AS n FROM membership WHERE user_id=?').get(userId).n < 5;
}

function ensureSlot(userId) {
  if (!hasTeamSlot(userId))
    fail(409, '每个账号最多加入 5 个团队。');
}

function announce(message) {
  db.prepare('INSERT INTO notices(user_id,message) SELECT id, ? FROM users').run(message);
}

async function teamsRoute(req, res, user, path) {
  const method = req.method;
  if (path === '/api/teams' && method === 'POST') {
    const name = textField((await readJson(req)).name, '团队名称', 50);
    const id = transaction(() => {
      ensureSlot(user.id);
      const result = db.prepare('INSERT OR IGNORE INTO teams(name) VALUES (?)').run(name);
      if (!result.changes) fail(409, '团队名称已存在。');
      db.prepare("INSERT INTO membership VALUES (?, ?, 'admin')").run(result.lastInsertRowid, user.id);
      announce(`${user.name} 创建了「${name}」并担任管理员。`);
      return Number(result.lastInsertRowid);
    });
    return json(res, { id, name }, 201);
  }
  const route = /^\/api\/teams\/(\d+)(?:\/(members|invite|applications|leave)(?:\/(\d+))?)?$/.exec(path);
  if (!route) fail(404, '找不到团队。');
  const [, , section, memberId] = route;
  if (memberId && section !== 'members') fail(404, '找不到这个页面。');
  const id = positiveId(route[1]);
  const data = ['PATCH','POST'].includes(method) ? await readJson(req) : {};
  const team = teamAccess(user, id);
  const membership = uid => db.prepare('SELECT role FROM membership WHERE team_id=? AND user_id=?').get(id,uid);
  function removeMember(uid) {
    const member = membership(uid);
    if (member?.role === 'admin') {
      if (db.prepare("SELECT count(*) AS n FROM membership WHERE team_id=? AND role='admin'").get(id).n === 1)
        fail(409,'请先指定另一位管理员。');
      const person = db.prepare('SELECT name FROM users WHERE id=?').get(uid);
      announce(`${person.name} 已卸任「${team.name}」管理员。`);
    }
    db.prepare('DELETE FROM membership WHERE team_id=? AND user_id=?').run(id,uid);
  }
  if (section === 'leave' && method === 'POST') {
    transaction(() => removeMember(user.id));
    return json(res,{saved:true});
  }
  if (!team.canManage) fail(403, '需要团队管理员权限。');
  if (section === 'invite' && method === 'POST') {
    const find = db.prepare('SELECT token FROM invitations WHERE team_id=?');
    const insert = db.prepare('INSERT OR IGNORE INTO invitations VALUES (?,?)');
    let invitation = find.get(id);
    while (!invitation) {
      const token = randomBytes(6).toString('hex');
      invitation = insert.run(id, token).changes ? { token } : find.get(id);
    }
    return json(res, invitation);
  }
  if (section === 'applications' && method === 'GET') {
    return json(res,db.prepare('SELECT u.id,u.name,u.account FROM applications a JOIN users u ON u.id=a.user_id WHERE team_id=? ORDER BY a.rowid').all(id));
  }
  if (section === 'applications' && method === 'POST') {
    if (!['approve','reject'].includes(data.decision)) fail(400,'无效的审批操作。');
    const ids = [...new Set(listField(data.ids,'申请',500).map(positiveId))];
    const full = [];
    transaction(() => {
      for (const uid of ids) {
        if (!db.prepare('SELECT 1 FROM applications WHERE team_id=? AND user_id=?').get(id,uid)) continue;
        if (data.decision === 'approve' && !membership(uid)) {
          if (!hasTeamSlot(uid)) {
            full.push(uid);
            continue;
          }
          db.prepare("INSERT INTO membership VALUES (?,?,'student')").run(id,uid);
        }
        db.prepare('DELETE FROM applications WHERE team_id=? AND user_id=?').run(id,uid);
        db.prepare('INSERT INTO notices(user_id,message) VALUES (?,?)').run(uid,`「${team.name}」的入队申请已${data.decision === 'approve' ? '通过' : '被拒绝'}。`);
      }
    });
    return json(res,{full});
  }
  if (!section && method === 'PATCH') {
    const name = textField(data.name,'团队名称',50);
    if (!db.prepare('UPDATE OR IGNORE teams SET name=? WHERE id=?').run(name,id).changes) fail(409,'团队名称已存在。');
    return json(res,{saved:true});
  }
  if (!section && method === 'DELETE') {
    transaction(() => {
      announce(`「${team.name}」已解散，团队管理员职务已解除。`);
      db.prepare('DELETE FROM teams WHERE id=?').run(id);
    });
    return json(res,{deleted:true});
  }
  if (section === 'members' && !memberId && method === 'GET') {
    return json(res,db.prepare('SELECT u.id,u.name,u.account,u.enrollment_year AS enrollmentYear,m.role FROM membership m JOIN users u ON u.id=m.user_id WHERE team_id=? ORDER BY m.role,u.name').all(id));
  }
  if (section === 'members' && !memberId && method === 'POST') {
    if (!['student','admin'].includes(data.role)) fail(400,'无效的团队角色。');
    const member = db.prepare('SELECT id,name FROM users WHERE account=?').get(textField(data.account,'账号',30));
    if (!member) fail(404,'找不到该账号。');
    transaction(() => {
      const old = membership(member.id);
      if (!old) {
        if (!privileged(user)) fail(403,'请通过入队申请添加成员。');
        ensureSlot(member.id);
      }
      if (old?.role === data.role) return;
      if (old?.role === 'admin') removeMember(member.id);
      db.prepare('INSERT INTO membership VALUES (?,?,?) ON CONFLICT(team_id,user_id) DO UPDATE SET role=excluded.role').run(id,member.id,data.role);
      db.prepare('DELETE FROM applications WHERE team_id=? AND user_id=?').run(id,member.id);
      if (data.role === 'admin') announce(`${member.name} 已成为「${team.name}」管理员。`);
    });
    return json(res,{saved:true});
  }
  if (section === 'members' && memberId && method === 'DELETE') {
    transaction(() => removeMember(positiveId(memberId)));
    return json(res,{deleted:true});
  }
  fail(404,'找不到此操作。');
}

function applyWithCode(res, user, code, lookupOnly) {
  const token = typeof code === 'string' ? code.trim().toLowerCase() : '';
  if (!/^(?:[a-f0-9]{12}|[a-f0-9]{48})$/.test(token)) fail(400, '请输入有效的邀请码。');
  const result = transaction(() => {
    const team = db.prepare('SELECT t.id,t.name FROM invitations i JOIN teams t ON t.id=i.team_id WHERE token=?').get(token);
    if (!team) fail(404, '邀请码无效或团队已解散。');
    const joined = !!db.prepare('SELECT 1 FROM membership WHERE team_id=? AND user_id=?').get(team.id,user.id);
    const pending = !!db.prepare('SELECT 1 FROM applications WHERE team_id=? AND user_id=?').get(team.id,user.id);
    if (!lookupOnly && !joined && !pending) {
      ensureSlot(user.id);
      db.prepare('INSERT INTO applications VALUES (?,?)').run(team.id,user.id);
    }
    return { ...team, joined, pending: pending || (!lookupOnly && !joined) };
  });
  return json(res, result);
}

function attachmentName(value) {
  const name = textField(value, '文件名', 255);
  if (/[\/\\\x00-\x1f\x7f]/.test(name) || ['.', '..'].includes(name)) fail(400, '文件名无效。');
  return name;
}

async function readDocumentSubmission(req) {
  const contentType = req.headers['content-type'] || '';
  if (!contentType.startsWith('multipart/form-data;')) return { data: await readJson(req), files: [] };
  const bytes = await body(req, 61 * 1024 * 1024);
  let form;
  try {
    form = await new Response(bytes, { headers: { 'Content-Type': contentType } }).formData();
  } catch {
    fail(400, '附件上传格式无效。');
  }
  const metadata = form.get('document');
  if (form.getAll('document').length !== 1 || typeof metadata !== 'string' || Buffer.byteLength(metadata) > 512 * 1024) fail(400, '资源内容无效。');
  const data = parseJson(metadata);
  const files = [];
  const keys = new Set();
  let total = 0;
  for (const [field, value] of form) {
    if (field === 'document') continue;
    const key = /^file-([a-f0-9]{32})$/.exec(field)?.[1];
    if (!key || !(value instanceof File) || keys.has(key)) fail(400, '附件格式无效。');
    keys.add(key);
    total += value.size;
    if (value.size > maxUpload || total > 3 * maxUpload) fail(413, '单个附件最多 20 MB，每次保存最多上传 60 MB。');
    files.push({ key, name: attachmentName(value.name), bytes: Buffer.from(await value.arrayBuffer()) });
  }
  return { data, files };
}

function storeResourceFiles(documentId, fields, files) {
  const insert = db.prepare('INSERT INTO attachments (document_id, name, bytes) VALUES (?, ?, ?)');
  const uploaded = new Map(files.map(file => [file.key, insert.run(documentId, file.name, file.bytes).lastInsertRowid]));
  const blocks = JSON.parse(fields[4]);
  for (const block of blocks) {
    if (block.type !== 'text') continue;
    block.text = block.text.replace(/(\[[^\]\r\n]+\]\()attachment:([a-f0-9]{32})\)/g, (_, prefix, key) => {
      const id = uploaded.get(key);
      if (!id) fail(400, '正文引用了尚未添加的附件。');
      return `${prefix}/api/files/${id})`;
    });
  }
  return JSON.stringify(blocks);
}

async function documentsRoute(req, res, user, path) {
  if (path === '/api/documents' && req.method === 'POST') {
    const { data, files } = await readDocumentSubmission(req);
    const team = teamAccess(user, positiveId(data.teamId));
    if (!team.canManage) fail(403, '你的团队角色无法发布内容。');
    if (!['training', 'resource'].includes(data.kind)) fail(400, '无效的内容类型。');
    const fields = documentFields(data, data.kind);
    if (files.length && data.kind !== 'resource') fail(400, '仅资源支持编辑时上传附件。');
    const id = transaction(() => {
      const result = db.prepare(`
        INSERT INTO documents (team_id, author_id, kind, title, summary, category, due_date, blocks) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(team.id, user.id, data.kind, ...fields);
      if (data.kind === 'resource') {
        const blocks = storeResourceFiles(result.lastInsertRowid, fields, files);
        db.prepare('UPDATE documents SET blocks=? WHERE id=?').run(blocks, result.lastInsertRowid);
      }
      return Number(result.lastInsertRowid);
    });
    return json(res, { id }, 201);
  }

  const route = /^\/api\/documents\/(\d+)(?:\/(progress|responses))?$/.exec(path);
  if (!route) fail(404, '找不到这项内容。');
  const { document, team } = documentAccess(user, positiveId(route[1]), req.method === 'PATCH' || req.method === 'DELETE' || route[2] === 'responses');
  if (route[2] === 'progress' && req.method === 'POST') return updateProgress(req, res, user, document);
  if (route[2] === 'responses' && req.method === 'GET') {
    if (document.kind !== 'training') fail(404, '找不到这项训练任务。');
    const rows = db.prepare(`
      SELECT u.id AS user_id, u.name, u.account, m.role, p.completed, p.answers, evidence.problems
      FROM membership m
      JOIN users u ON u.id = m.user_id
      LEFT JOIN progress p ON p.user_id = u.id AND p.document_id = ?
      LEFT JOIN (
        SELECT user_id, json_group_array(problem) AS problems
        FROM proofs WHERE document_id = ? GROUP BY user_id
      ) evidence ON evidence.user_id = u.id
      WHERE m.team_id = ? AND u.role = 'student'
      ORDER BY u.name, u.account
    `).all(document.id, document.id, document.team_id);
    const blocks = JSON.parse(document.blocks);
    return json(res, rows.map(row => {
      const proofs = JSON.parse(row.problems || '[]');
      return {
        userId: row.user_id, name: row.name, account: row.account, role: row.role,
        proofs, ...readProgress(blocks, row, proofs),
      };
    }));
  }
  if (!route[2] && req.method === 'GET') {
    const progress = db.prepare('SELECT * FROM progress WHERE document_id = ? AND user_id = ?').get(document.id, user.id);
    return json(res, { ...serializeDocument({ ...document, ...progress }, true), proofs: proofIds(document.id,user.id), team });
  }
  if (!route[2] && req.method === 'PATCH') {
    const { data, files } = await readDocumentSubmission(req);
    const fields = documentFields(data, document.kind);
    if (files.length && document.kind !== 'resource') fail(400, '仅资源支持编辑时上传附件。');
    transaction(() => {
      const previous = documentAccess(user, document.id, true).document;
      if (document.kind === 'resource') fields[4] = storeResourceFiles(document.id, fields, files);
      const oldProblems = trainingItems(JSON.parse(previous.blocks)).problems;
      const newProblems = new Map(trainingItems(JSON.parse(fields[4])).problems.map(problem => [problem.id, problem]));
      for (const old of oldProblems) {
        const next = newProblems.get(old.id);
        if (next && old.url === next.url && (old.url || old.label === next.label)) continue;
        db.prepare('DELETE FROM proofs WHERE document_id=? AND problem=?').run(document.id, old.id);
        db.prepare(`UPDATE progress SET completed=(SELECT json_group_array(value) FROM json_each(completed) WHERE value<>?), finished=0
          WHERE document_id=? AND EXISTS(SELECT 1 FROM json_each(completed) WHERE value=?)`).run(old.id, document.id, old.id);
      }
      db.prepare(`
        UPDATE documents SET title = ?, summary = ?, category = ?, due_date = ?, blocks = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ') WHERE id = ?
      `).run(...fields, document.id);
    });
    return json(res, { saved: true });
  }
  if (!route[2] && req.method === 'DELETE') {
    db.prepare('DELETE FROM documents WHERE id = ?').run(document.id);
    return json(res, { deleted: true });
  }
  fail(404, '找不到这项内容。');
}

function proofIds(documentId,userId) {
  return db.prepare('SELECT problem FROM proofs WHERE document_id=? AND user_id=?').all(documentId,userId).map(row => row.problem);
}

async function proofRoute(req,res,user,path) {
  const route = /^\/api\/proofs\/(\d+)\/([A-Za-z0-9_-]+)(?:\/(\d+))?$/.exec(path);
  if (!route) fail(404,'找不到截图。');
  const id = positiveId(route[1]);
  const problem = route[2];
  const uid = route[3] ? positiveId(route[3]) : user.id;
  const validate = () => {
    const {document} = documentAccess(user,id,uid !== user.id);
    if (!trainingItems(JSON.parse(document.blocks)).problems.some(p => p.id === problem)) fail(404,'找不到题目。');
  };
  validate();
  if (req.method === 'POST' && uid === user.id) {
    const bytes = await body(req,8*1024*1024);
    let mime;
    if (bytes.length > 48 && bytes.subarray(0,8).toString('hex') === '89504e470d0a1a0a' &&
        bytes.toString('ascii',12,16) === 'IHDR' && bytes.readUInt32BE(16) && bytes.readUInt32BE(20) &&
        bytes.includes(Buffer.from('IDAT')) && bytes.toString('ascii',bytes.length-8,bytes.length-4) === 'IEND') mime='image/png';
    if (bytes.length > 32 && bytes.includes(Buffer.from([0xff,0xda])) && bytes.subarray(0,3).toString('hex')==='ffd8ff' && bytes.subarray(-2).toString('hex')==='ffd9') mime='image/jpeg';
    if (bytes.length > 24 && bytes.readUInt32LE(4) === bytes.length-8 && ['VP8 ','VP8L','VP8X'].includes(bytes.toString('ascii',12,16)) && bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP') mime='image/webp';
    if (!mime) fail(400,'请上传 PNG、JPEG 或 WebP 截图。');
    validate();
    transaction(() => {
      db.prepare('INSERT OR IGNORE INTO progress(document_id,user_id) VALUES (?,?)').run(id,uid);
      db.prepare('INSERT INTO proofs VALUES (?,?,?,?,?) ON CONFLICT(document_id,user_id,problem) DO UPDATE SET mime=excluded.mime,bytes=excluded.bytes').run(id,uid,problem,mime,bytes);
    });
    return json(res,{saved:true});
  }
  if (req.method !== 'GET') fail(405,'无效操作。');
  const proof = db.prepare('SELECT mime,bytes FROM proofs WHERE document_id=? AND user_id=? AND problem=?').get(id,uid,problem);
  if (!proof) fail(404,'暂无截图。');
  res.writeHead(200,{'Content-Type':proof.mime,'Cache-Control':'no-store'});
  res.end(proof.bytes);
}

async function filesRoute(req, res, user, url) {
  const route = /^\/api\/files\/(\d+)$/.exec(url.pathname);
  if (!route) fail(404, '找不到这个文件。');
  const id = positiveId(route[1]);
  if (req.method === 'POST') {
    documentAccess(user, id, true);
    const name = attachmentName(url.searchParams.get('name'));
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

const applicationScope = `
  WHERE ? OR a.team_id IN (SELECT team_id FROM membership WHERE user_id = ? AND role = 'admin')
`;
const visibleApplications = db.prepare(`
  SELECT a.team_id AS teamId, t.name AS teamName, u.id, u.name, u.account
  FROM applications a
  JOIN teams t ON t.id = a.team_id
  JOIN users u ON u.id = a.user_id
  ${applicationScope}
  ORDER BY a.rowid DESC
`);
const applicationCount = db.prepare(`SELECT count(*) AS total FROM applications a ${applicationScope}`);

async function sendNotice(req, res, user) {
  const data = await readJson(req);
  const text = textField(data.text, '消息', 4000);
  transaction(() => {
    if (data.scope === 'all') {
      if (!privileged(user)) fail(403, '需要后台账号权限。');
      announce(`全员消息 · ${user.name}\n${text}`);
    } else if (data.scope === 'team') {
      const team = teamAccess(user, positiveId(data.teamId));
      if (!team.canManage) fail(403, '需要团队管理员权限。');
      db.prepare('INSERT INTO notices(user_id, message) SELECT user_id, ? FROM membership WHERE team_id = ?')
        .run(`「${team.name}」团队消息 · ${user.name}\n${text}`, team.id);
    } else {
      fail(400, '请选择发送对象。');
    }
  });
  return json(res, { sent: true }, 201);
}

async function api(req, res, url) {
  const path = url.pathname;
  if (!['GET', 'HEAD'].includes(req.method)) assertSameOrigin(req);
  if (['/api/login', '/api/register'].includes(path) && req.method === 'POST') return authenticate(req, res, path);
  const user = currentUser(req);
  if (path === '/api/session' && req.method === 'GET') {
    return json(res, {
      user,
      teams: user ? teamsFor(user) : [],
      unread: user ? db.prepare('SELECT count(*) AS n FROM notices WHERE user_id=? AND seen=0').get(user.id).n : 0,
      pendingApplications: user ? applicationCount.get(Number(privileged(user)), user.id).total : 0,
    });
  }
  if (path === '/api/logout' && req.method === 'POST') {
    const token = tokenFrom(req);
    if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sessionHash(token));
    setSession(req, res);
    return json(res, { signedOut: true });
  }
  if (!user) fail(401, '请先登录。');

  if (path === '/api/invite' && req.method === 'POST') {
    return applyWithCode(res, user, (await readJson(req)).code, false);
  }
  const legacyCode = /^\/api\/invite\/([a-f0-9]{48})$/.exec(path)?.[1];
  if (legacyCode && ['GET', 'POST'].includes(req.method)) {
    return applyWithCode(res, user, legacyCode, req.method === 'GET');
  }
  if (path === '/api/accounts' && req.method === 'GET') {
    if (!privileged(user)) fail(403, '需要后台账号权限。');
    return json(res, db.prepare('SELECT account, name, enrollment_year AS enrollmentYear, role FROM users ORDER BY id DESC').all());
  }
  if (path === '/api/applications' && req.method === 'GET') {
    return json(res, visibleApplications.all(Number(privileged(user)), user.id));
  }
  if (path === '/api/notices' && req.method === 'POST') return sendNotice(req, res, user);
  if (path === '/api/notices' && req.method === 'GET') {
    return json(res,db.prepare('SELECT id,message,seen,created_at FROM notices WHERE user_id=? ORDER BY id DESC').all(user.id));
  }
  if (path === '/api/notices/read' && req.method === 'POST') {
    const { through } = await readJson(req);
    db.prepare('UPDATE notices SET seen=1 WHERE user_id=? AND id<=?').run(user.id,positiveId(through));
    return json(res,{saved:true});
  }
  if (path.startsWith('/api/proofs/')) return proofRoute(req,res,user,path);
  if (path === '/api/password' && req.method === 'POST') {
    const data = await readJson(req);
    const oldPassword = typeof data.oldPassword === 'string' ? data.oldPassword : '';
    rateLimit(req, user.account);
    const record = db.prepare('SELECT password FROM users WHERE id = ?').get(user.id);
    if (oldPassword.length > 128 || !await checkPassword(oldPassword, record.password)) fail(400, '当前密码错误。');
    const password = await hashPassword(passwordField(data.password, privileged(user) ? backendPasswordMax : 128));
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
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'self'; form-action 'self'");
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (!['GET', 'HEAD'].includes(req.method)) fail(405, '不支持此请求方法。');
    if (url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(process.env.ACM_READY_TOKEN || 'ok');
    }
    const appRoute = /^(?:\/$|\/(?:training|resources|login|register|teams|password|join|messages|accounts)(?:\/(?:new|[a-z0-9-]+)(?:\/edit)?)?\/?$)/.test(url.pathname);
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
  const passwordHash = managedToken ? (await once(process, 'message'))[0].passwordHash : await promptBackendHash();
  server.listen(port, process.env.ACM_HOST || '127.0.0.1');
  await once(server, 'listening');
  if (shutdown) return;
  initializeBackend(passwordHash);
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
