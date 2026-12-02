import { demo } from './demo.js';

const iconPaths = {
  terminal: '<path d="m5 7 4.5 5L5 17M12 17h7"/>',
  training: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m7 9 3 3-3 3m6 0h4"/>',
  resources: '<path d="M12 6.5C10 4.5 6.5 4 3 5v14c3.5-1 7-.5 9 1.5 2-2 5.5-2.5 9-1.5V5c-3.5-1-7-.5-9 1.5V20"/>',
  teams: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2m2-15a3 3 0 0 1 0 6m4 9v-2a4 4 0 0 0-3-3.9"/>',
  user: '<circle cx="12" cy="8" r="3.2"/><path d="M5 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  left: '<path d="m15 6-6 6 6 6"/>',
  search: '<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4 4"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>',
  checkCircle: '<circle cx="12" cy="12" r="8.5"/><path d="m8 12 2.5 2.5L16 9"/>',
  check: '<path d="m5 12 4.5 4.5L19 7"/>',
  list: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 9h6m-6 4h6m-6 4h4"/>',
  calendar: '<rect x="4" y="6" width="16" height="14" rx="2"/><path d="M8 4v4m8-4v4M4 10h16"/>',
  file: '<path d="M6 3h8l4 4v14H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Zm8 0v5h4M8.5 12h5m-5 4h5"/>',
  feedback: '<path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-8l-5 3v-3H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm2 5h10M7 13h6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>',
  logout: '<path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5m4-13 5 5-5 5m-5-5h10"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  edit: '<path d="m14 6 4 4M5 19l4-.5L20 7.5 16.5 4 5.5 15 5 19Z"/>',
  upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4"/>',
  download: '<path d="M12 4v12m-5-5 5 5 5-5M4 17v3h16v-3"/>',
  external: '<path d="M14 5h5v5m0-5-8 8m5 0v6H5V8h6"/>',
  eye: '<path d="M2.5 12S6 6.5 12 6.5s9.5 5.5 9.5 5.5S18 17.5 12 17.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2"/>',
};

const $ = (selector, root = document) => root.querySelector(selector);
const app = $('#app');
const notice = $('#notice');
const localZone = 'Asia/Shanghai';
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const icon = (name, classes = '') => `<svg class="icon ${classes}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name]}</svg>`;
const isGlobal = () => state.user?.role === 'backend';
const roleNames = { backend: '后台', admin: '团队管理员', student: '学员' };
const tabs = [
  { id: 'all', label: '全部任务' }, { id: 'active', label: '进行中' },
  { id: 'pending', label: '待开始' }, { id: 'done', label: '已完成' },
];
const taskCategories = ['基础算法', '动态规划', '图论', '数据结构', '数学', '专题训练', '其他'];
const resourceCategories = ['算法模板', '训练复盘', '入门指南', '训练资料', '其他'];
const state = {
  user: null, teams: [], teamId: 0, documents: [], filter: 'all', query: '',
  routeVersion: 0, detail: null, editor: null, selectedTeam: null, unread: 0, pendingApplications: 0,
};

function taskStatus(item) {
  if (item.progress.finished) return { id: 'done', label: '已完成' };
  if (item.progress.started) return { id: 'active', label: '进行中' };
  return { id: 'pending', label: '待开始' };
}

function dateLabel(value) {
  if (!value) return '';
  const date = new Date(value.length === 10 ? value + 'T00:00:00+08:00' : value);
  return new Intl.DateTimeFormat('zh-CN', { timeZone: localZone, month: 'long', day: 'numeric' }).format(date);
}

function currentYear() {
  return Number(new Intl.DateTimeFormat('en', { timeZone: localZone, year: 'numeric' }).format());
}

function fileSize(value) {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function categoryTone(category) {
  const tones = { '动态规划': 'violet', '图论': 'blue', '基础算法': 'green', '训练复盘': 'orange', '入门指南': 'green' };
  return tones[category] || 'blue';
}

const teamNow = () => state.teams.find(team => team.id === state.teamId);
const canManage = () => Boolean(teamNow() && teamNow().role !== 'student');
const pathFor = kind => kind === 'training' ? '/training' : '/resources';
const titleFor = kind => kind === 'training' ? '训练任务' : '资源';
const docPath = item => `${pathFor(item.kind)}/${item.id}`;
const homePath = () => '/training';

async function api(path, options = {}) {
  const request = { method: options.method || 'GET', headers: {} };
  if (options.body !== undefined) {
    request.headers['Content-Type'] = 'application/json';
    request.body = JSON.stringify(options.body);
  }
  if (options.form) request.body = options.form;
  if (options.file) {
    request.headers['Content-Type'] = 'application/octet-stream';
    request.body = options.file;
  }
  let response;
  try {
    response = await fetch(path, request);
  } catch {
    throw new Error('无法连接服务，请稍后重试。');
  }
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error || '操作失败。');
    error.status = response.status;
    throw error;
  }
  return result;
}

function brand() {
  return `<a href="/training" data-link class="brand" aria-label="JNU珠海ACM基地">
    <span class="brand-mark">${icon('terminal')}</span><span class="brand-name">JNU<span class="brand-place">珠海</span>ACM基地</span>
  </a>`;
}

function header(section) {
  const { user } = state;
  const accountRole = isGlobal() ? user.role : teamNow()?.role || 'student';
  return `<header class="site-header"><div class="header-inner">
    ${brand()}
    <nav class="main-nav" aria-label="主导航">
      <a href="/training" data-link ${section === 'training' ? 'aria-current="page"' : ''}>${icon('training')}训练</a>
      <a href="/resources" data-link ${section === 'resource' ? 'aria-current="page"' : ''}>${icon('resources')}资源</a>
      ${user ? `<a href="/teams" data-link ${section === 'teams' ? 'aria-current="page"' : ''}>${icon('teams')}团队</a>` : ''}
      ${user ? `<a href="/messages" data-link ${section === 'messages' ? 'aria-current="page"' : ''}>消息<span id="unread">${messageBadge()}</span></a>` : ''}
    </nav>
    <div class="header-account">
      ${user ? `
        <button class="button button-outline team-picker" data-action="switch-team" title="切换当前团队">${icon('teams')}切换团队</button>
        <details class="profile"><summary><span class="avatar">${esc(Array.from(user.name).slice(-2).join(''))}</span><span class="profile-name"><span>${esc(user.name)}</span><small>${roleNames[accountRole]}</small></span>${icon('chevron', 'profile-chevron')}</summary>
          <div class="profile-menu">
            ${isGlobal() ? `<a href="/accounts" data-link>${icon('user')}注册账号</a>` : ''}
            <a href="/password" data-link>${icon('lock')}修改密码</a><button type="button" data-action="logout">${icon('logout')}退出登录</button></div>
        </details>` : `<a class="button button-outline login-button" href="/login" data-link>${icon('user')}登录</a>`}
    </div>
  </div></header>`;
}

function footer() {
  return `<footer class="site-footer"><div class="footer-inner"><span>${icon('terminal')} JNU<span class="footer-place">珠海</span>ACM基地</span><span>暨南大学珠海校区 · ACM 训练与资源平台</span></div></footer>`;
}

function frame(section, content) {
  const activeSection = { training: '训练', resource: '资源', teams: '团队', messages: '消息', accounts: '注册账号' }[section];
  document.title = activeSection ? activeSection + ' · JNU珠海ACM基地' : 'JNU珠海ACM基地';
  app.innerHTML = `${header(section)}<main id="main" class="page">${content}</main>${footer()}`;
}

function noticeText(message, error = false) {
  notice.textContent = message;
  notice.classList.toggle('notice-error', error);
  notice.hidden = false;
  clearTimeout(noticeText.timer);
  noticeText.timer = setTimeout(() => { notice.hidden = true; }, 3200);
}

function trainingCard(item) {
  const status = taskStatus(item);
  return `<a href="${docPath(item)}" data-link class="task-card">
    <span class="card-icon tone-${categoryTone(item.category)}">${icon('list')}</span>
    <div class="task-info">
      <div class="task-tags"><span class="category tone-${categoryTone(item.category)}">${esc(item.category)}</span><span class="status status-${status.id}"><i></i>${status.label}</span></div>
      <h3>${esc(item.title)}</h3>
      ${item.summary ? `<p>${esc(item.summary)}</p>` : ''}
      <div class="task-meta">
        ${item.problemCount ? `<span>${icon('list')}${item.problemCount} 道题</span>` : ''}
        ${item.questionCount ? `<span>${icon('feedback')}含问卷</span>` : ''}
        ${item.dueDate ? `<span>${icon('calendar')}${dateLabel(item.dueDate)} 截止</span>` : ''}
        ${item.progress.started && item.problemCount ? `<span class="task-progress">${item.progress.completed.length}/${item.problemCount} 题已完成</span>` : ''}
      </div>
    </div>
    ${icon('right', 'card-chevron')}
  </a>`;
}

function resourceCard(item) {
  return `<a class="resource-card" href="${docPath(item)}" data-link>
    <div class="resource-card-top"><span class="card-icon tone-${categoryTone(item.category)}">${icon('file')}</span><span class="category tone-${categoryTone(item.category)}">${esc(item.category)}</span></div>
    <h3>${esc(item.title)}</h3>${item.summary ? `<p>${esc(item.summary)}</p>` : ''}
    <div class="task-meta"><span>${icon('calendar')}${dateLabel(item.updatedAt)} 更新</span>${icon('right', 'card-chevron')}</div>
  </a>`;
}

function overview(tasks) {
  const active = tasks.filter(item => taskStatus(item).id === 'active').length;
  const completed = tasks.filter(item => taskStatus(item).id === 'done').length;
  return `<section class="side-panel"><div class="panel-heading"><h2>训练概览</h2></div>
    <div class="stat-row"><span class="stat-icon tone-blue">${icon('layers')}</span><span>全部任务</span><strong>${tasks.length}</strong></div>
    <div class="stat-row"><span class="stat-icon tone-orange">${icon('clock')}</span><span>进行中</span><strong>${active}</strong></div>
    <div class="stat-row"><span class="stat-icon tone-green">${icon('checkCircle')}</span><span>已完成</span><strong>${completed}</strong></div>
  </section>`;
}

function recentResources(resources) {
  return `<section class="side-panel"><div class="panel-heading"><h2>最新资源</h2><a href="/resources" data-link>查看全部</a></div>
    ${resources.length ? resources.slice(0, 3).map(item => `<a class="recent-item" href="${docPath(item)}" data-link>
      <span class="stat-icon tone-neutral">${icon('file')}</span><span><strong>${esc(item.title)}</strong><small>${esc(item.category)} · ${dateLabel(item.updatedAt)}</small></span>
      ${icon('right', 'card-chevron')}</a>`).join('') : '<p class="side-empty">团队还没有共享资源。</p>'}
  </section>`;
}

function empty(title, message, name = 'layers') {
  return `<div class="empty"><span class="card-icon tone-neutral">${icon(name)}</span><h3>${title}</h3><p>${message}</p></div>`;
}

function catalogResults(kind) {
  const cards = state.documents.filter(item => item.kind === kind);
  const query = state.query.trim().toLowerCase();
  const result = cards.filter(item => {
    if (kind === 'training' && state.filter !== 'all' && taskStatus(item).id !== state.filter) return false;
    if (kind === 'resource' && state.filter !== 'all' && item.category !== state.filter) return false;
    return [item.title, item.summary, item.category].some(value => value.toLowerCase().includes(query));
  });
  const target = $('#results');
  if (!target) return;
  target.innerHTML = result.length ? result.map(kind === 'training' ? trainingCard : resourceCard).join('') : empty(
    query || state.filter !== 'all' ? '没有找到匹配的内容' : kind === 'training' ? '暂无训练任务' : '暂无资源',
    query || state.filter !== 'all' ? '试试其他关键词或筛选条件。'
      : !teamNow() ? '加入团队后即可查看这里的内容。'
        : canManage() ? '使用上方的发布按钮添加内容。' : '团队发布的内容将在这里显示。',
    query ? 'search' : kind === 'training' ? 'training' : 'resources',
  );
}

function dashboard(kind) {
  const trainingView = kind === 'training';
  const tasks = state.documents.filter(item => item.kind === 'training');
  const resources = state.documents.filter(item => item.kind === 'resource')
    .sort((first, second) => second.updatedAt.localeCompare(first.updatedAt));
  const filters = trainingView ? tabs : [{ id: 'all', label: '全部资源' },
    ...Array.from(new Set(resources.map(item => item.category))).map(category => ({ id: category, label: category }))];
  frame(kind, `<div class="dashboard-grid ${trainingView ? '' : 'dashboard-resources'}" id="catalog">
      <section class="catalog" aria-labelledby="catalog-title">
        <div class="section-heading"><div><div class="section-title"><h1 id="catalog-title">${trainingView ? '训练任务' : '资源目录'}</h1>
          ${state.user ? '' : '<span class="demo-label">示例</span>'}</div>
          ${state.user ? `<p>${esc(teamNow()?.name || '暂无团队')}</p>` : ''}</div>
          ${canManage() ? `<a class="button button-primary" href="${pathFor(kind)}/new" data-link>${icon('plus')}${trainingView ? '发布任务' : '新建资源'}</a>` : ''}
        </div>
        <div class="catalog-tools">
          <div class="filters" aria-label="${trainingView ? '任务状态' : '资源类别'}" role="group">
            ${filters.map(tab => `<button type="button" data-action="filter" data-filter="${esc(tab.id)}" aria-pressed="${state.filter === tab.id}">${esc(tab.label)}</button>`).join('')}
          </div>
          <label class="search-box">${icon('search')}<span class="sr-only">搜索${titleFor(kind)}</span><input id="catalog-search" type="search" placeholder="搜索${trainingView ? '任务' : '资源'}..." value="${esc(state.query)}"></label>
        </div>
        <div class="${trainingView ? 'task-list' : 'resource-list'}" id="results" aria-live="polite"></div>
      </section>
      ${trainingView ? `<aside class="sidebar" aria-label="训练概览与最新资源">${overview(tasks)}${recentResources(resources)}</aside>` : ''}
    </div>`);
  catalogResults(kind);
}

function authLayout(title, subtitle, content) {
  return `<section class="auth-layout">
    <aside class="auth-visual"><div class="hero-label"><span></span> 暨南大学 · 珠海校区</div><h2>JNU<span class="auth-place">珠海</span><br>ACM基地</h2><p>训练任务与共享资源</p></aside>
    <div class="auth-card"><h1>${title}</h1><p class="auth-subtitle">${subtitle}</p>${content}</div>
  </section>`;
}

const input = (label, name, options = {}) => `<label class="field"><span>${label}</span><input name="${name}" ${options.attrs || ''} value="${esc(options.value)}"></label>`;
function passwordInput(label, name, autocomplete, hint = '') {
  return `<div class="field"><label for="credential-${name}">${label}</label><span class="password-field"><input id="credential-${name}" type="password" name="${name}" autocomplete="${autocomplete}" maxlength="128" required ${hint ? `minlength="6" placeholder="${hint}"` : ''}><button type="button" class="icon-button" aria-label="显示密码" data-action="toggle-password">${icon('eye')}</button></span></div>`;
}

function authPage(mode) {
  const registering = mode === 'register';
  const year = currentYear();
  const suffix = esc(location.search);
  frame('', authLayout(registering ? '注册账号' : '登录基地',
    registering ? '使用学号注册学生账号。' : '请输入账号和密码。',
    `<form class="form-stack" data-form="${mode}">
      ${registering ? input('入学年份', 'enrollmentYear', { attrs: `type="number" min="1950" max="${year + 1}" inputmode="numeric" required placeholder="例如 ${year}"` }) + input('姓名', 'name', { attrs: 'autocomplete="name" maxlength="30" required placeholder="请输入姓名"' }) : ''}
      ${input(registering ? '学号' : '账号', 'account', { attrs: registering ? 'autocomplete="username" inputmode="numeric" pattern="[0-9]{3,30}" required placeholder="请输入学号"' : 'autocomplete="username" maxlength="30" required placeholder="请输入账号"' })}
      ${passwordInput('密码', 'password', registering ? 'new-password' : 'current-password', registering ? '建议避开常用密码' : '')}
      <div class="form-error" role="alert" hidden></div>
      <button class="button button-primary button-block" type="submit">${registering ? '注册' : '登录'}</button>
    </form>
    <p class="auth-bottom">${registering ? `已有账号？ <a href="/login${suffix}" data-link>去登录</a>` : `还没有账号？ <a href="/register${suffix}" data-link>学生注册</a>`}</p>`));
}

function passwordPage() {
  frame('', authLayout('修改密码', '保存后，其他设备上的登录会话将退出。', `
    <form class="form-stack" data-form="password">
      ${passwordInput('当前密码', 'oldPassword', 'current-password')}
      ${passwordInput('新密码', 'password', 'new-password', '建议避开常用密码')}
      <div class="form-error" role="alert" hidden></div>
      <button class="button button-primary button-block" type="submit">保存新密码</button>
    </form>`));
}

function textBlock(block, attachments = []) {
  const files = new Set(attachments.map(file => String(file.id)));
  const parts = block.text.split(/\[([^\]\r\n]+)\]\(\/api\/files\/([1-9]\d*)\)/g);
  const content = [esc(parts[0])];
  for (let index = 1; index < parts.length; index += 3) {
    const label = esc(parts[index]);
    const id = parts[index+1];
    content.push(files.has(id) ? `<a class="text-link" href="/api/files/${id}" download>${label}</a>` : label, esc(parts[index+2]));
  }
  return `<section class="document-section text-section">${block.title ? `<h2>${esc(block.title)}</h2>` : ''}<div class="rich-text">${content.join('')}</div></section>`;
}

function blockProgress(block, progress) {
  const total = (block.problems || block.questions).length;
  const done = block.type === 'problems'
    ? block.problems.filter(problem => progress.completed.includes(problem.id)).length
    : block.questions.filter(question => Object.hasOwn(progress.answers, question.id)).length;
  const status = done === total ? 'done' : done ? 'active' : 'pending';
  const label = { done: '已完成', active: '进行中', pending: '未完成' }[status];
  return `<span class="status status-${status}">${label}</span> <span>${done} / ${total}</span>`;
}

function problemBlock(block, item, sample) {
  return `<section class="document-section" aria-labelledby="section-${block.id}">
    <div class="block-heading"><span class="stat-icon tone-violet">${icon('list')}</span><h2 id="section-${block.id}">${esc(block.title)}</h2><span class="block-count" data-block-progress="${block.id}" aria-live="polite">${blockProgress(block, item.progress)}</span></div>
    ${sample ? '' : '<p class="muted">粘贴本人通过该题的评测截图后，勾选完成。</p>'}
    <div class="problem-list">${block.problems.map(problem => `<div class="problem-row">
      <label><input type="checkbox" data-problem="${problem.id}" ${item.progress.completed.includes(problem.id) ? 'checked' : ''} ${sample || !item.proofs?.includes(problem.id) ? 'disabled' : ''}><span>${esc(problem.label)}</span></label>
      ${!sample ? `<textarea class="proof-paste" rows="1" data-proof="${problem.id}" aria-label="${esc(problem.label)}的通过截图"
        placeholder="${item.proofs.includes(problem.id) ? '粘贴新截图以替换' : '在此粘贴截图'}"></textarea>
        <a class="text-link" href="/api/proofs/${item.id}/${problem.id}" target="_blank" rel="noopener" ${item.proofs.includes(problem.id) ? '' : 'hidden'}>查看截图</a>` : ''}
      ${problem.url ? `<a class="text-link" href="${esc(problem.url)}" target="_blank" rel="noopener noreferrer">打开题目 ${icon('external')}</a>` : ''}
    </div>`).join('')}</div>
  </section>`;
}

function surveyBlock(block, item, sample) {
  const questions = block.questions.map(question => {
    const value = Object.hasOwn(item.progress.answers, question.id) ? item.progress.answers[question.id] : '';
    return `<label class="field"><span>${esc(question.label)}</span>
      ${question.options.length ? `<span class="select-field"><select name="${question.id}" ${sample ? 'disabled' : ''}>
        <option value="">请选择</option>${question.options.map(option => `<option value="${esc(option)}" ${option === value ? 'selected' : ''}>${esc(option)}</option>`).join('')}
      </select>${icon('chevron')}</span>` : `<textarea name="${question.id}" aria-label="${esc(question.label)}" maxlength="4000" rows="3" placeholder="填写你的回答" ${sample ? 'disabled' : ''}>${esc(value)}</textarea>`}
    </label>`;
  }).join('');
  return `<section class="document-section" aria-labelledby="section-${block.id}">
    <div class="block-heading"><span class="stat-icon tone-orange">${icon('feedback')}</span><h2 id="section-${block.id}">${esc(block.title)}</h2><span class="block-count" data-block-progress="${block.id}" aria-live="polite">${blockProgress(block, item.progress)}</span></div>
    <form class="form-stack survey-form" data-survey="${block.id}">${questions}
      ${sample ? '' : '<p class="muted survey-save" role="status">作答后自动保存</p><button type="submit" class="button button-outline" hidden>重试保存</button>'}
    </form>
  </section>`;
}

function attachmentBlock(item) {
  return `<section class="document-section">
    <div class="block-heading"><span class="stat-icon tone-blue">${icon('file')}</span><h2>附件</h2></div>
    ${item.attachments.length ? `<div class="attachment-list">${item.attachments.map(file => `<div class="attachment-row">
        <span class="stat-icon tone-neutral">${icon('file')}</span><span class="attachment-name"><strong>${esc(file.name)}</strong><small>${fileSize(file.size)}</small></span>
        <a class="icon-button" href="/api/files/${file.id}" download aria-label="下载 ${esc(file.name)}">${icon('download')}</a>
        ${item.team.canManage ? `<button type="button" class="icon-button" data-action="remove-file" data-id="${file.id}" aria-label="移除 ${esc(file.name)}">${icon('close')}</button>` : ''}
      </div>`).join('')}</div>` : '<p class="muted">暂无附件。</p>'}
    ${item.team.canManage ? `<form class="form-stack upload-form" data-form="upload">
      <label class="field"><span>选择附件 <small>单个文件不超过 20 MB</small></span><input type="file" name="files" required></label>
      <div class="form-error" role="alert" hidden></div>
      <div class="form-actions"><button type="submit" class="button button-outline">${icon('upload')}上传附件</button></div>
    </form>` : ''}
  </section>`;
}

function backLink(path, title) {
  return `<a class="back-link" href="${path}" data-link>${icon('left')}${title}</a>`;
}

function detailPage(item) {
  const sample = item.team.id === 0;
  const training = item.kind === 'training';
  const status = training ? taskStatus(item) : null;
  frame(item.kind, `<div class="document-page">
    ${backLink(pathFor(item.kind), training ? '返回训练任务' : '返回资源目录')}
    <header class="document-header">
      <div><div class="task-tags"><span class="category tone-${categoryTone(item.category)}">${esc(item.category)}</span>
        ${status ? `<span id="document-status" aria-live="polite" class="status status-${status.id}"><i></i>${status.label}</span>` : ''}
        ${sample ? '<span class="demo-label">示例</span>' : ''}</div>
        <h1>${esc(item.title)}</h1>
        ${item.summary ? `<p>${esc(item.summary)}</p>` : ''}
        <div class="task-meta"><span>${icon('teams')}${esc(item.team.name)}</span>
        ${training && item.dueDate ? `<span>${icon('calendar')}${dateLabel(item.dueDate)} 截止</span>` : ''}
        ${!training ? `<span>${icon('calendar')}${dateLabel(item.updatedAt)} 更新</span>` : ''}</div>
      </div>
      ${item.team.canManage ? `<div class="detail-actions"><a class="button button-outline" href="${docPath(item)}/edit" data-link>${icon('edit')}编辑</a>
        ${training ? '<button class="button button-outline" type="button" data-action="responses">查看完成情况</button>' : ''}</div>` : ''}
    </header>
    ${item.blocks.map(block => {
      if (block.type === 'problems') return problemBlock(block, item, sample);
      if (block.type === 'survey') return surveyBlock(block, item, sample);
      return textBlock(block, item.kind === 'resource' ? item.attachments : []);
    }).join('')}
    ${!training && !sample ? attachmentBlock(item) : ''}
    ${training && sample ? '<div class="document-end"><a href="/login" data-link class="button button-primary">登录查看团队任务</a></div>' : ''}
  </div>`);
}

function updateProgressView(progress) {
  const item = state.detail;
  item.progress = { ...progress, started: progress.started || Boolean(item.proofs?.length) };
  const status = taskStatus(item);
  const badge = $('#document-status');
  badge.className = `status status-${status.id}`;
  badge.innerHTML = `<i></i>${status.label}`;
  for (const block of item.blocks) {
    if (block.type === 'text') continue;
    $(`[data-block-progress="${block.id}"]`).innerHTML = blockProgress(block, progress);
    for (const problem of block.problems || []) {
      $(`[data-problem="${problem.id}"]`).checked = progress.completed.includes(problem.id);
    }
  }
}

const progressRequests = new WeakMap();
function saveTrainingProgress(item, change) {
  const previous = progressRequests.get(item) || Promise.resolve();
  const save = previous.catch(() => {}).then(async () => {
    const progress = await api(`/api/documents/${item.id}/progress`, { method: 'POST', body: change });
    if (state.detail === item) updateProgressView(progress);
  });
  progressRequests.set(item, save);
  return save;
}

const surveyEdits = new WeakMap();
async function saveSurvey(form, draft) {
  clearTimeout(draft.timer);
  draft.timer = undefined;
  if (draft.saving || !Object.keys(draft.answers).length) return;
  const answers = draft.answers;
  draft.answers = {};
  draft.saving = true;

  const status = $('.survey-save', form);
  const retry = $('button', form);
  retry.hidden = true;
  status.textContent = '保存中…';
  try {
    await saveTrainingProgress(draft.item, { action: 'survey', id: form.dataset.survey, answers });
    status.textContent = '已保存';
    if (Object.keys(draft.answers).length) {
      draft.saving = false;
      void saveSurvey(form, draft);
      return;
    }
  } catch (error) {
    draft.answers = { ...answers, ...draft.answers };
    status.textContent = error.message;
    retry.hidden = false;
  }
  draft.saving = false;
}

async function uploadProof(field, item, file) {
  const previousPlaceholder = field.placeholder;
  field.placeholder = '保存截图中…';
  field.setAttribute('aria-busy', 'true');
  try {
    if (file.size > 8 * 1024 * 1024) throw new Error('截图不能超过 8 MB。');
    const image = new Image();
    const url = URL.createObjectURL(file);
    try {
      image.src = url;
      await image.decode();
    } catch {
      throw new Error('无法读取图片，请重新粘贴截图。');
    } finally {
      URL.revokeObjectURL(url);
    }

    const problem = field.dataset.proof;
    await api(`/api/proofs/${item.id}/${problem}`, { method: 'POST', file });
    if (state.detail !== item) return;
    if (!item.proofs.includes(problem)) item.proofs.push(problem);
    const row = field.closest('.problem-row');
    row.querySelector('[data-problem]').disabled = false;
    row.querySelector('a[href^="/api/proofs/"]').hidden = false;
    field.placeholder = '粘贴新截图以替换';
    updateProgressView(item.progress);
    noticeText('截图已保存');
  } catch (error) {
    field.placeholder = previousPlaceholder;
    if (state.detail === item) noticeText(error.message, true);
  } finally {
    field.removeAttribute('aria-busy');
  }
}

function newId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
}

function newBlock(type) {
  const id = newId();
  if (type === 'problems') return { type, id, title: '题单', problems: [{ id: newId(), label: '', url: '' }] };
  if (type === 'survey') return { type, id, title: '训练反馈', questions: [{ id: newId(), label: '', options: [] }] };
  return { type: 'text', id, title: '', text: '' };
}

function editorInput(label, path, value, attributes = '') {
  return `<label class="field"><span>${label}</span><input data-bind="${path}" value="${esc(value)}" ${attributes}></label>`;
}

function editorText(label, path, value, attributes = '') {
  return `<label class="field"><span>${label}</span><textarea aria-label="${esc(label)}" data-bind="${path}" ${attributes}>${esc(value)}</textarea></label>`;
}

function editorFiles(draft) {
  return [...(draft.attachments || []).map(file => ({ ...file, reference: '/api/files/' + file.id })),
    ...draft.pendingFiles.map(entry => ({ name: entry.file.name, size: entry.file.size, reference: 'attachment:' + entry.key, key: entry.key }))];
}

function renderEditorFiles() {
  const draft = state.editor;
  const files = editorFiles(draft);
  $('#editor-files').innerHTML = files.map(file => `<div class="attachment-row">
    <span class="attachment-name"><strong>${esc(file.name)}</strong><small>${fileSize(file.size)}${file.key ? ' · 保存时上传' : ''}</small></span>
    ${file.key ? `<button type="button" class="button button-quiet" data-action="remove-pending-file" data-id="${file.key}">移除</button>` : ''}
  </div>`).join('');
  for (const button of document.querySelectorAll('[data-action="reference-file"]')) button.disabled = !files.length;
}

function insertFileReference(field, file) {
  const start = field.selectionStart;
  const end = field.selectionEnd;
  const label = (field.value.slice(start, end) || file.name).replace(/[\[\]\r\n]/g, character => ({ '[':'［', ']':'］' })[character] || ' ');
  const link = `[${label}](${file.reference})`;
  if (field.value.length - end + start + link.length > field.maxLength) throw new Error('正文长度已达上限。');
  field.setRangeText(link, start, end, 'end');
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.focus();
}

function editorBlock(block, index) {
  const prefix = `blocks.${index}`;
  const remove = (action, label, row = '') => `<button type="button" class="icon-button" data-action="${action}" data-block="${index}" data-row="${row}" aria-label="${label}">${icon('close')}</button>`;
  let content;
  let type;
  if (block.type === 'problems') {
    type = '题单';
    content = `${editorInput('题单标题', `${prefix}.title`, block.title, 'maxlength="100" required')}
      <div class="stacked-rows">${block.problems.map((problem, row) => `<div class="editor-row problem-editor">
        ${editorInput('题目名称', `${prefix}.problems.${row}.label`, problem.label, 'maxlength="120" required')}
        ${editorInput('题目链接（选填）', `${prefix}.problems.${row}.url`, problem.url, 'maxlength="1000" type="url" placeholder="https://"')}
        ${remove('remove-row', '移除题目', row)}
      </div>`).join('')}</div>
      <button type="button" class="button button-outline" data-action="add-row" data-block="${index}">${icon('plus')}添加题目</button>`;
  } else if (block.type === 'survey') {
    type = '问卷';
    content = `${editorInput('问卷标题', `${prefix}.title`, block.title, 'maxlength="100" required')}
      <div class="stacked-rows">${block.questions.map((question, row) => `<div class="editor-row survey-editor">
        <div class="form-stack">
          ${editorInput('问题', `${prefix}.questions.${row}.label`, question.label, 'maxlength="240" required')}
          ${editorText('单选选项（每行一个，留空为简答）', `${prefix}.questions.${row}.options`, question.options.join('\n'), 'rows="3" maxlength="2500" data-lines')}
        </div>${remove('remove-row', '移除问题', row)}
      </div>`).join('')}</div>
      <button type="button" class="button button-outline" data-action="add-row" data-block="${index}">${icon('plus')}添加问题</button>`;
  } else {
    type = '文本';
    content = `${editorInput('小标题（选填）', `${prefix}.title`, block.title, 'maxlength="100"')}
      ${editorText('正文', `${prefix}.text`, block.text, 'rows="6" maxlength="20000" required')}
      ${state.editor.kind === 'resource' ? `<button type="button" class="button button-outline" data-action="reference-file" data-block="${index}">插入附件链接</button>` : ''}`;
  }
  return `<section class="document-section editor-section">
    <div class="panel-heading"><h2>${type}</h2><div class="editor-controls">
      <button type="button" class="button button-quiet" data-action="move-block" data-block="${index}" data-direction="-1" ${index === 0 ? 'disabled' : ''}>上移</button>
      <button type="button" class="button button-quiet" data-action="move-block" data-block="${index}" data-direction="1" ${index === state.editor.blocks.length - 1 ? 'disabled' : ''}>下移</button>
      ${remove('remove-block', '移除内容区块')}
    </div></div>
    <div class="form-stack">${content}</div>
  </section>`;
}

function renderEditorBlocks() {
  $('#editor-blocks').innerHTML = state.editor.blocks.map(editorBlock).join('');
  if (state.editor.kind === 'resource') renderEditorFiles();
}

function editorPage(draft) {
  const training = draft.kind === 'training';
  if (!training) draft.pendingFiles = [];
  const title = draft.id ? `编辑${training ? '任务' : '资源'}` : training ? '发布训练任务' : '新建资源';
  const categories = training ? taskCategories : resourceCategories;
  const options = Array.from(new Set([draft.category, ...categories]));
  const returnPath = draft.id ? docPath(draft) : pathFor(draft.kind);
  frame(draft.kind, `<div class="document-page">
    ${backLink(returnPath, draft.id ? '返回详情' : `返回${titleFor(draft.kind)}`)}
    <header class="simple-heading"><h1>${title}</h1><p>${esc(draft.team.name)}</p></header>
    <form class="editor-form" data-form="editor">
      <section class="document-section editor-section"><div class="form-stack">
        ${editorInput('标题', 'title', draft.title, 'maxlength="100" required')}
        ${editorText('简介（选填）', 'summary', draft.summary, 'maxlength="300" rows="3"')}
        <div class="form-pair"><label class="field"><span>分类</span><span class="select-field"><select data-bind="category" required>${options.map(category => `<option ${category === draft.category ? 'selected' : ''}>${esc(category)}</option>`).join('')}</select>${icon('chevron')}</span></label>
          ${training ? editorInput('截止日期（选填）', 'dueDate', draft.dueDate, 'type="date"') : ''}
        </div>
      </div></section>
      ${training ? '' : `<section class="document-section editor-section"><h2>附件</h2>
        <label class="field"><span>上传附件</span><input type="file" data-editor-files multiple></label>
        <div id="editor-files" class="attachment-list" aria-live="polite"></div>
      </section>`}
      <div id="editor-blocks"></div>
      <div class="editor-add">
        <button type="button" class="button button-outline" data-action="add-block" data-type="text">${icon('plus')}添加文本</button>
        ${training ? `<button type="button" class="button button-outline" data-action="add-block" data-type="problems">${icon('plus')}添加题单</button>
          <button type="button" class="button button-outline" data-action="add-block" data-type="survey">${icon('plus')}添加问卷</button>` : ''}
      </div>
      <div class="form-error" role="alert" hidden></div>
      <div class="document-end"><button class="button button-primary" type="submit">${draft.id ? '保存修改' : training ? '发布任务' : '保存资源'}</button>
        <a class="button button-quiet" href="${returnPath}" data-link>取消</a>
        ${draft.id ? '<button type="button" class="button button-danger" data-action="delete-document">删除</button>' : ''}
      </div>
    </form>
  </div>`);
  renderEditorBlocks();
}

function teamsPage(members, requests) {
  const team = teamNow();
  const manager = canManage();
  frame('teams', `<div class="document-page">
    <header class="simple-heading"><h1>我的团队</h1><p>已加入 ${state.teams.filter(team => team.joined).length} / 5 个团队</p></header>
    <section class="document-section"><h2>加入团队</h2>
      <form class="form-stack compact-form" data-form="join-team">
        ${input('邀请码', 'code', { attrs: 'maxlength="48" autocapitalize="characters" autocomplete="off" spellcheck="false" required', value: new URLSearchParams(location.search).get('code') })}
        <div class="form-error" role="alert" hidden></div>
        <button class="button button-primary" type="submit">申请加入</button>
        <p class="muted" data-join-result role="status" hidden></p>
      </form></section>
    <section class="document-section"><h2>创建团队</h2>
      <form class="form-stack compact-form" data-form="new-team">
        ${input('团队名称', 'name', { attrs: 'maxlength="50" required' })}
        <div class="form-error" role="alert" hidden></div>
        <button class="button button-primary" type="submit">创建团队</button>
      </form></section>
    ${team ? `<section class="document-section"><div class="panel-heading"><h2>${esc(team.name)}</h2>
      <button class="button button-outline" data-action="switch-team">切换团队</button></div>
      <div class="team-list">
      ${manager ? '<button class="button button-primary" data-action="share-team">查看邀请码</button>' : ''}
      ${team.joined ? '<button class="button button-outline" data-action="leave-team">退出团队</button>' : ''}</div>
    </section>` : ''}
    ${manager ? `<section class="document-section"><h2>入队申请</h2>
      ${requests.length ? `<div class="member-list">${requests.map(person => `<div class="member-row">
        <label class="attachment-name"><input type="checkbox" name="applicant" value="${person.id}"> ${esc(person.name)} · ${esc(person.account)}</label>
        <button class="button button-outline" data-action="review" data-id="${person.id}" data-decision="approve">通过</button>
        <button class="button button-quiet" data-action="review" data-id="${person.id}" data-decision="reject">拒绝</button></div>`).join('')}</div>
        <button class="button button-primary" data-action="review" data-decision="approve">批量通过所选申请</button>` : '<p class="muted">暂无待审批申请。</p>'}
    </section><section class="document-section"><h2>团队成员</h2>
      ${members.map(member => `<div class="member-row"><span class="attachment-name"><strong>${esc(member.name)}</strong><small>${esc(member.account)}</small></span>
        <label class="select-field compact-select"><span class="sr-only">${esc(member.name)}的角色</span>
        <select data-member-role="${esc(member.account)}"><option value="student" ${member.role==='student'?'selected':''}>学员</option><option value="admin" ${member.role==='admin'?'selected':''}>管理员</option></select>${icon('chevron')}</label>
        <button class="button button-quiet" data-action="remove-member" data-id="${member.id}">移除</button></div>`).join('')}
      ${isGlobal() ? `<form class="form-stack compact-form" data-form="add-member">
        ${input('添加已注册成员','account',{attrs:'required'})}
        <select name="role" aria-label="团队角色"><option value="student">学员</option><option value="admin">管理员</option></select>
        <div class="form-error" role="alert" hidden></div><button class="button button-outline" type="submit">添加成员</button></form>` : ''}
    </section><section class="document-section"><h2>团队设置</h2>
      <form class="form-stack compact-form" data-form="rename-team">${input('团队名称','name',{attrs:'maxlength="50" required',value:team.name})}
        <div class="form-error" role="alert" hidden></div><button class="button button-outline" type="submit">保存名称</button></form>
      <button class="button button-danger" data-action="delete-team">解散团队</button>
    </section>` : ''}
  </div>`);
}

function showDialog(title, content, confirmAction = '') {
  const dialog = document.createElement('dialog');
  dialog.setAttribute('aria-labelledby', 'dialog-title');
  dialog.innerHTML = `<div class="panel-heading"><h2 id="dialog-title">${title}</h2><button type="button" class="icon-button" data-action="close-dialog" aria-label="关闭">${icon('close')}</button></div>${content}
    ${confirmAction ? `<div class="dialog-actions"><button type="button" class="button button-outline" data-action="close-dialog">取消</button>
      <button type="button" class="button button-danger" data-action="${confirmAction}">确认删除</button></div>` : ''}`;
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.showModal();
  return dialog;
}

function memberResponseDetails(item, row) {
  const blocks = item.blocks.filter(block => block.type !== 'text');
  if (!blocks.length) return '<p class="muted">此任务只有说明文字。</p>';
  return blocks.map(block => {
    const content = block.type === 'problems'
      ? `<ul class="response-items">${block.problems.map(problem => {
        const completed = row.completed.includes(problem.id);
        const screenshot = row.proofs.includes(problem.id);
        return `<li><span>${esc(problem.label)}</span>
          <span class="status status-${completed ? 'done' : 'pending'}">${completed ? '已完成' : '未完成'}</span>
          ${screenshot ? `<a class="text-link" href="/api/proofs/${item.id}/${problem.id}/${row.userId}" target="_blank" rel="noopener" aria-label="${esc(problem.label)}的通过截图">查看截图</a>` : '<span class="muted">未上传截图</span>'}
        </li>`;
      }).join('')}</ul>`
      : `<dl class="response-items">${block.questions.map(question => {
        const answered = Object.hasOwn(row.answers, question.id);
        return `<div><dt>${esc(question.label)}</dt><dd ${answered ? '' : 'class="muted"'}>${answered ? esc(row.answers[question.id]) : '未作答'}</dd></div>`;
      }).join('')}</dl>`;
    return `<section class="response-block"><div class="panel-heading"><h3>${esc(block.title)}</h3>
      <span class="block-count">${blockProgress(block, row)}</span></div>${content}</section>`;
  }).join('');
}

async function showResponses(item) {
  const rows = await api(`/api/documents/${item.id}/responses`);
  if (state.detail !== item) return;

  if (!rows.length) {
    showDialog('任务完成情况', '<p class="muted">团队暂无学员。</p>');
    return;
  }

  const members = rows.map(row => ({ row, status: taskStatus({ progress: row }) }));
  const counts = { done: 0, active: 0, pending: 0 };
  for (const { status } of members) counts[status.id]++;

  const filterOptions = tabs.filter(tab => tab.id !== 'all');
  const dialog = showDialog('任务完成情况', `
    <div class="response-toolbar"><strong>${esc(item.title)}</strong><span class="muted">共 ${rows.length} 位学员</span></div>
    <dl class="response-stats">${filterOptions.map(tab => `<div><dt>${tab.label}</dt><dd>${counts[tab.id]}</dd></div>`).join('')}</dl>
    <label class="field response-filter"><span>完成状态</span><span class="select-field">
      <select><option value="all">全部学员</option>${filterOptions.map(tab => `<option value="${tab.id}">${tab.label}</option>`).join('')}</select>${icon('chevron')}</span>
    </label>
    <div class="response-list">${members.map(({ row, status }, index) => `<details class="response-member" data-response-index="${index}" data-status="${status.id}">
      <summary><span class="response-person"><strong>${esc(row.name)}</strong><small>${esc(row.account)}${row.role === 'admin' ? ' · 团队管理员' : ''}</small></span>
        <span class="response-counts">
          ${item.problemCount ? `<span>题目 ${row.completed.length} / ${item.problemCount}</span>` : ''}
          ${item.questionCount ? `<span>问卷作答 ${Object.keys(row.answers).length} / ${item.questionCount}</span>` : ''}
        </span>
        <span class="status status-${status.id}"><i></i>${status.label}</span>${icon('chevron', 'response-chevron')}</summary>
      <div class="response-details"></div>
    </details>`).join('')}</div>
    <p class="response-empty muted" role="status" hidden>该状态下暂无学员。</p>`);
  dialog.classList.add('response-dialog');

  $('select', dialog).addEventListener('change', event => {
    const filter = event.target.value;
    for (const detail of dialog.querySelectorAll('.response-member')) {
      detail.hidden = filter !== 'all' && detail.dataset.status !== filter;
    }
    $('.response-empty', dialog).hidden = filter === 'all' || counts[filter] > 0;
  });
  dialog.addEventListener('toggle', event => {
    const detail = event.target;
    if (!detail.matches('.response-member[open]')) return;
    const panel = $('.response-details', detail);
    if (!panel.hasChildNodes()) panel.innerHTML = memberResponseDetails(item, members[Number(detail.dataset.responseIndex)].row);
  }, true);
}

function accountsPage(accounts) {
  frame('accounts', `<section class="document-section">
    <div class="section-heading account-heading"><h1>已注册账号</h1>
      <label class="search-box">${icon('search')}<span class="sr-only">搜索账号</span><input id="account-search" type="search" placeholder="搜索姓名或账号"></label>
    </div>
    <div class="accounts-table-wrap"><table class="accounts-table">
      <thead><tr><th scope="col">姓名</th><th scope="col">账号</th><th scope="col">入学年份</th><th scope="col">身份</th></tr></thead>
      <tbody></tbody>
    </table></div>
    <p class="muted" id="accounts-empty" hidden>没有匹配的账号。</p>
  </section>`);
  const table = $('.accounts-table tbody');
  const search = $('#account-search');
  function updateRows() {
    const query = search.value.trim().toLowerCase();
    const matches = accounts.filter(row => row.name.toLowerCase().includes(query) || row.account.toLowerCase().includes(query));
    table.innerHTML = matches.map(row => `<tr><td>${esc(row.name)}</td><td>${esc(row.account)}</td>
      <td>${row.enrollmentYear ?? '—'}</td><td>${row.role === 'backend' ? '后台' : '学生'}</td></tr>`).join('');
    $('#accounts-empty').hidden = matches.length > 0;
  }
  search.addEventListener('input', updateRows);
  updateRows();
}

function messageBadge() {
  return (state.unread + state.pendingApplications) || '';
}

function updateMessageBadge() {
  const badge = $('#unread');
  if (badge) badge.textContent = messageBadge();
}

function messageComposer() {
  const teams = state.teams.filter(team => team.role !== 'student');
  if (!isGlobal() && !teams.length) return '';
  return `<section class="document-section"><h2>发送消息</h2>
    <form class="form-stack compact-form" data-form="send-message">
      <label class="field"><span>发送对象</span><span class="select-field">
        <select name="recipient" required>
          <option value="">请选择</option>
          ${isGlobal() ? '<option value="all">全员</option>' : ''}
          ${teams.map(team => `<option value="${team.id}" ${!isGlobal() && team.id === state.teamId ? 'selected' : ''}>${esc(team.name)}</option>`).join('')}
        </select>${icon('chevron')}
      </span></label>
      <label class="field"><span>消息内容</span><textarea name="text" rows="4" maxlength="4000" required></textarea></label>
      <div class="form-error" role="alert" hidden></div>
      <button class="button button-primary" type="submit">发送</button>
    </form>
  </section>`;
}

function messageInbox(rows, applications) {
  const pending = applications.length ? `<section class="document-section"><h2>入队申请</h2>
    ${applications.map(person => `<article class="member-row message-application">
      <div class="attachment-name"><strong>${esc(person.name)}</strong><small>${esc(person.account)} · 申请加入「${esc(person.teamName)}」</small></div>
      <button class="button button-outline" data-action="review" data-team-id="${person.teamId}" data-id="${person.id}" data-decision="approve">通过</button>
      <button class="button button-quiet" data-action="review" data-team-id="${person.teamId}" data-id="${person.id}" data-decision="reject">拒绝</button>
    </article>`).join('')}</section>` : '';
  const messages = rows.length ? `<section class="document-section"><h2>通知</h2>
    ${rows.map(row => {
      const time = new Date(row.created_at.replace(' ', 'T') + 'Z').toLocaleString('zh-CN', { timeZone: localZone });
      return `<article class="member-row"><div class="message-body"><p>${esc(row.message)}</p><time class="muted" datetime="${esc(row.created_at.replace(' ', 'T') + 'Z')}">${time}</time></div></article>`;
    }).join('')}</section>` : '';
  return pending + messages || '<section class="document-section"><p class="muted">暂无消息。</p></section>';
}

let inboxVersion = 0;
async function refreshInbox() {
  const container = $('#message-inbox');
  if (!container) return;
  const version = ++inboxVersion;
  const [rows, applications] = await Promise.all([api('/api/notices'), api('/api/applications')]);
  if (!container.isConnected || version !== inboxVersion) return;
  if (rows.some(row => !row.seen)) {
    await api('/api/notices/read', { method: 'POST', body: { through: rows[0].id } });
  }
  if (!container.isConnected || version !== inboxVersion) return;
  state.unread = 0;
  state.pendingApplications = applications.length;
  updateMessageBadge();
  container.innerHTML = messageInbox(rows, applications);
}

async function refreshSession(teamId) {
  const session = await api('/api/session');
  state.user = session.user;
  state.teams = session.teams;
  state.unread = session.unread || 0;
  state.pendingApplications = session.pendingApplications || 0;
  teamId ??= session.user ? Number(localStorage.getItem('acm.team.' + session.user.id)) : 0;
  state.teamId = session.teams.find(team => team.id === teamId)?.id || session.teams[0]?.id || 0;
  if (session.user) localStorage.setItem('acm.team.' + session.user.id,state.teamId);
}

function go(path, { replace = false, keepScroll = false } = {}) {
  if (location.pathname + location.search !== path) history[replace ? 'replaceState' : 'pushState']({}, '', path);
  if (!keepScroll) window.scrollTo(0, 0);
  return render();
}

function errorPage(message) {
  frame('', `<div class="simple-heading error-page"><h1>无法打开页面</h1><p>${esc(message)}</p><a class="button button-outline" href="/training" data-link>返回训练</a></div>`);
}

async function render() {
  const version = ++state.routeVersion;
  const [, area, id, mode] = location.pathname.split('/');
  const kind = area === 'resources' ? 'resource' : 'training';
  const isCurrent = () => version === state.routeVersion;
  state.detail = null;
  state.editor = null;

  try {
    if (area === 'login' || area === 'register') {
      if (state.user) return go(homePath(), { replace: true });
      return authPage(area);
    }
    if (area === 'password') {
      if (!state.user) return go('/login', { replace: true });
      return passwordPage();
    }
    if (area === 'accounts') {
      if (!state.user) return go('/login?next=/accounts', { replace: true });
      const accounts = await api('/api/accounts');
      if (isCurrent()) accountsPage(accounts);
      return;
    }
    if (['teams','join','messages'].includes(area)) {
      if (!state.user) return go('/login?next=' + encodeURIComponent(location.pathname), {replace:true});
      if (area === 'join' && /^[a-f0-9]{48}$/.test(id)) return go('/teams?code=' + id, {replace:true});
      if (area === 'messages') {
        await refreshSession();
        if (!isCurrent()) return;
        if (!state.user) return go('/login?next=/messages', { replace: true });
        frame('messages', `<div class="document-page"><header class="simple-heading"><h1>消息</h1></header>
          ${messageComposer()}<div id="message-inbox" class="document-page"><p class="muted">加载中…</p></div></div>`);
        await refreshInbox();
        return;
      }
      await refreshSession(id ? Number(id) : undefined);
      if (!isCurrent()) return;
      state.selectedTeam = state.teamId;
      const [members,requests] = canManage() ? await Promise.all(['members','applications'].map(part => api(`/api/teams/${state.teamId}/${part}`))) : [[],[]];
      if (isCurrent()) teamsPage(members,requests);
      return;
    }
    if (!['', 'training', 'resources'].includes(area)) throw new Error('找不到这个页面。');
    if (!id) {
      const documents = !state.user ? demo : state.teamId ? (await api(`/api/documents?team=${state.teamId}`)).documents : [];
      if (!isCurrent()) return;
      state.documents = documents;
      return dashboard(kind);
    }

    if (id === 'new') {
      if (!state.user) return go('/login', { replace: true });
      if (!canManage()) throw new Error('你没有当前团队的发布权限。');
      state.editor = { kind, teamId: state.teamId, team: teamNow(), title: '', summary: '', dueDate: '', blocks: [],
        category: kind === 'training' ? taskCategories[0] : resourceCategories[0] };
      return editorPage(state.editor);
    }

    let item;
    if (id.startsWith('demo-')) {
      item = demo.find(entry => entry.id === id && entry.kind === kind);
    } else {
      if (!state.user) return go(`/login?next=${encodeURIComponent(location.pathname)}`, { replace: true });
      item = await api(`/api/documents/${id}`);
    }
    if (!isCurrent()) return;
    if (!item || item.kind !== kind) throw new Error('找不到这项内容。');
    if (mode === 'edit') {
      if (!item.team.canManage) throw new Error('你没有管理此内容的权限。');
      state.editor = item;
      return editorPage(item);
    }
    state.detail = item;
    return detailPage(item);
  } catch (error) {
    if (!isCurrent()) return;
    if (error.status === 401 && state.user) {
      await refreshSession();
      return go('/login', { replace: true });
    }
    errorPage(error.message);
  }
}

function setFormError(form, message = '') {
  const box = $('.form-error', form);
  box.textContent = message;
  box.hidden = !message;
}

async function submitForm(form) {
  const { form: action, id } = form.dataset;
  const data = Object.fromEntries(new FormData(form));
  const submit = $('button[type="submit"]', form);
  submit.disabled = true;
  setFormError(form);

  try {
    if (action === 'login') {
      await api('/api/login', { method: 'POST', body: data });
      await refreshSession();
      const next = new URLSearchParams(location.search).get('next');
      await go(/^(?:\/(training|resources)\/\d+(?:\/edit)?|\/join\/[a-f0-9]{48}|\/teams|\/messages|\/accounts)$/.test(next) ? next : homePath(), { replace: true });
      noticeText('已登录');
    } else if (action === 'register') {
      await api('/api/register', { method: 'POST', body: { ...data, role: 'student' } });
      await go('/login' + location.search, { replace: true });
      $('input[name="account"]').value = data.account.trim();
      $('input[name="password"]').focus();
      noticeText('注册成功，请登录');
    } else if (action === 'password') {
      await api('/api/password', { method: 'POST', body: data });
      await go(homePath());
      noticeText('密码已更新');
    } else if (action === 'editor') {
      const draft = state.editor;
      if (draft.kind === 'training' && !draft.blocks.length) throw new Error('请至少添加一项训练内容。');
      const payload = { kind: draft.kind, teamId: draft.teamId, title: draft.title, summary: draft.summary,
        category: draft.category, dueDate: draft.dueDate, blocks: draft.blocks.map(block => block.type === 'survey'
          ? { ...block, questions: block.questions.map(question => ({ ...question, options: question.options.map(option => option.trim()).filter(Boolean) })) }
          : block) };
      const options = { method: draft.id ? 'PATCH' : 'POST' };
      if (draft.pendingFiles?.length) {
        const uploads = new FormData();
        uploads.set('document', JSON.stringify(payload));
        for (const { key, file } of draft.pendingFiles) uploads.append('file-' + key, file);
        options.form = uploads;
      } else {
        options.body = payload;
      }
      const saved = await api(draft.id ? `/api/documents/${draft.id}` : '/api/documents', options);
      await go(docPath({ ...draft, id: draft.id || saved.id }));
      noticeText(draft.id ? '修改已保存' : draft.kind === 'training' ? '训练任务已发布' : '资源已保存');
    } else if (action === 'upload') {
      const item = state.detail;
      const file = data.files;
      if (file.size > 20 * 1024 * 1024) throw new Error('单个文件不超过 20 MB。');
      await api(`/api/files/${item.id}?name=${encodeURIComponent(file.name)}`, { method: 'POST', file });
      if (state.detail === item) await render();
      noticeText('附件已上传');
    } else if (action === 'send-message') {
      const scope = data.recipient === 'all' ? 'all' : 'team';
      await api('/api/notices', { method: 'POST', body: { scope, teamId: data.recipient, text: data.text } });
      form.elements.text.value = '';
      noticeText('消息已发送');
      await refreshInbox().catch(() => {});
    } else if (action === 'join-team') {
      const feedback = $('[data-join-result]', form);
      feedback.hidden = true;
      const team = await api('/api/invite', { method: 'POST', body: { code: data.code } });
      feedback.textContent = team.joined ? `你已加入「${team.name}」。` : `已申请加入「${team.name}」，等待审批。`;
      feedback.hidden = false;
    } else if (action === 'new-team') {
      const team = await api('/api/teams', { method: 'POST', body: data });
      await refreshSession(team.id);
      await go(`/teams/${team.id}`);
      noticeText('团队已创建');
    } else if (action === 'rename-team') {
      await api(`/api/teams/${state.selectedTeam}`, { method: 'PATCH', body: data });
      await refreshSession();
      await render();
      noticeText('团队名称已更新');
    } else if (action === 'add-member') {
      await api(`/api/teams/${state.selectedTeam}/members`, { method: 'POST', body: data });
      await render();
      noticeText('成员已保存');
    }
  } catch (error) {
    setFormError(form, error.message);
  } finally {
    submit.disabled = false;
  }
}

function handleEditorAction(action, { block, direction, row, type }) {
  const blocks = state.editor.blocks;
  const index = Number(block);
  if (action === 'add-block') {
    if (blocks.length >= 30) throw new Error('最多可添加 30 个内容区块。');
    blocks.push(newBlock(type));
  } else if (action === 'remove-block') {
    blocks.splice(index, 1);
  } else if (action === 'move-block') {
    const target = index + Number(direction);
    [blocks[index], blocks[target]] = [blocks[target], blocks[index]];
  } else {
    const section = blocks[index];
    const rows = section.problems || section.questions;
    if (action === 'add-row') {
      if (rows.length >= (section.problems ? 100 : 30)) throw new Error('已达到当前区块的项目上限。');
      rows.push({ id: newId(), label: '', ...(section.problems ? { url: '' } : { options: [] }) });
    } else {
      rows.splice(Number(row), 1);
    }
  }
  renderEditorBlocks();
}

async function buttonAction(button) {
  const { action, id } = button.dataset;
  if (action === 'filter') {
    state.filter = button.dataset.filter;
    for (const option of document.querySelectorAll('[data-action="filter"]')) {
      option.setAttribute('aria-pressed', String(option === button));
    }
    catalogResults(location.pathname.startsWith('/resources') ? 'resource' : 'training');
  } else if (action === 'switch-team') {
    await refreshSession();
    showDialog('切换当前团队',state.teams.map(team => `<button class="button button-outline" data-action="choose-team" data-id="${team.id}">${esc(team.name)}${isGlobal() && !team.joined ? ' · 后台管理' : ''}${team.id === state.teamId ? ' · 当前' : ''}</button>`).join(' ') || '<p>暂无团队。可以在团队页创建团队或使用邀请码申请加入。</p>');
  } else if (action === 'choose-team') {
    state.teamId = Number(id);
    localStorage.setItem('acm.team.' + state.user.id, state.teamId);
    button.closest('dialog').close();
    state.filter='all';
    state.query='';
    await go(location.pathname.startsWith('/teams') ? '/teams' : location.pathname.startsWith('/resources') ? '/resources' : '/training');
  } else if (action === 'share-team') {
    const {token} = await api(`/api/teams/${state.selectedTeam}/invite`,{method:'POST',body:{}});
    showDialog('团队邀请码', `<label class="field">邀请码<input readonly value="${esc(token.toUpperCase())}"></label>
      <button class="button button-primary" data-action="copy-invite">复制邀请码</button>`);
  } else if (action === 'copy-invite') {
    const field = button.closest('dialog').querySelector('input');
    field.select();
    if (navigator.clipboard) await navigator.clipboard.writeText(field.value);
    else if (!document.execCommand('copy')) throw new Error('请复制已选中的邀请码。');
    noticeText('邀请码已复制');
  } else if (action === 'reference-file') {
    showDialog('插入附件链接', editorFiles(state.editor).map((file, index) =>
      `<button class="button button-outline" data-action="insert-file" data-block="${button.dataset.block}" data-id="${index}">${esc(file.name)}</button>`).join(' '));
  } else if (action === 'insert-file') {
    const file = editorFiles(state.editor)[Number(id)];
    const field = $(`textarea[data-bind="blocks.${button.dataset.block}.text"]`);
    button.closest('dialog').close();
    insertFileReference(field, file);
  } else if (action === 'remove-pending-file') {
    const draft = state.editor;
    draft.pendingFiles = draft.pendingFiles.filter(entry => entry.key !== id);
    const reference = new RegExp('\\[([^\\]\\r\\n]+)\\]\\(attachment:' + id + '\\)', 'g');
    for (const block of draft.blocks) if (block.type === 'text') block.text = block.text.replace(reference, '$1');
    renderEditorBlocks();
  } else if (action === 'review') {
    const ids = id ? [Number(id)] : [...document.querySelectorAll('[name="applicant"]:checked')].map(field => Number(field.value));
    if (!ids.length) throw new Error('请选择要审批的申请。');
    const teamId = button.dataset.teamId || state.selectedTeam;
    const { full } = await api(`/api/teams/${teamId}/applications`, { method: 'POST', body: { ids, decision: button.dataset.decision } });
    if (button.dataset.teamId) await refreshInbox();
    else await render();
    noticeText(full.length ? `${full.length} 人已达团队上限，其申请仍待审批。` : '审批已保存');
  } else if (action === 'leave-team') {
    await api(`/api/teams/${state.selectedTeam}/leave`,{method:'POST',body:{}});
    await go('/teams');
  } else if (action === 'toggle-password') {
    const field = $('input', button.parentElement);
    field.type = field.type === 'password' ? 'text' : 'password';
    button.setAttribute('aria-label', field.type === 'text' ? '隐藏密码' : '显示密码');
  } else if (action === 'logout') {
    await api('/api/logout', { method: 'POST' });
    await refreshSession();
    await go(homePath());
    noticeText('已退出登录');
  } else if (['add-block', 'remove-block', 'move-block', 'add-row', 'remove-row'].includes(action)) {
    handleEditorAction(action, button.dataset);
  } else if (action === 'responses') {
    await showResponses(state.detail);
  } else if (action === 'close-dialog') {
    button.closest('dialog').close();
  } else if (action === 'delete-document') {
    showDialog('删除这项内容？', '<p>相关附件和训练记录也将一并删除。</p>', 'confirm-delete-document');
  } else if (action === 'confirm-delete-document') {
    const item = state.editor;
    await api(`/api/documents/${item.id}`, { method: 'DELETE' });
    button.closest('dialog').close();
    await go(pathFor(item.kind));
    noticeText('内容已删除');
  } else if (action === 'remove-file') {
    const item = state.detail;
    await api(`/api/files/${id}`, { method: 'DELETE' });
    if (state.detail === item) await render();
    noticeText('附件已移除');
  } else if (action === 'remove-member') {
    await api(`/api/teams/${state.selectedTeam}/members/${id}`, { method: 'DELETE' });
    await render();
    noticeText('成员已移除');
  } else if (action === 'delete-team') {
    showDialog('删除这个团队？', '<p>团队成员关系、训练任务和资源都会一并删除。</p>', 'confirm-delete-team');
  } else if (action === 'confirm-delete-team') {
    await api(`/api/teams/${state.selectedTeam}`, { method: 'DELETE' });
    button.closest('dialog').close();
    await refreshSession();
    await go('/teams');
    noticeText('团队已删除');
  }
}

document.addEventListener('click', event => {
  const link = event.target.closest('[data-link]');
  if (link && event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
    event.preventDefault();
    const path = link.getAttribute('href');
    if (/^\/(training|resources)\/?$/.test(path)) {
      state.filter = 'all';
      state.query = '';
    }
    go(path);
    return;
  }
  const button = event.target.closest('[data-action]');
  if (!button) {
    const profile = $('.profile[open]');
    if (profile && !profile.contains(event.target)) profile.open = false;
    return;
  }
  event.preventDefault();
  if (button.dataset.pending) return;
  button.dataset.pending = '1';
  buttonAction(button).catch(error => noticeText(error.message, true)).finally(() => { delete button.dataset.pending; });
});

document.addEventListener('submit', event => {
  const survey = event.target.closest('[data-survey]');
  if (survey) {
    event.preventDefault();
    const draft = surveyEdits.get(survey);
    if (draft) void saveSurvey(survey, draft);
    return;
  }
  const form = event.target.closest('[data-form]');
  if (!form) return;
  event.preventDefault();
  if (form.dataset.pending) return;
  form.dataset.pending = '1';
  submitForm(form).finally(() => { delete form.dataset.pending; });
});

function queueSurveyAnswer(field) {
  const form = field.closest('[data-survey]');
  if (!form || !state.detail) return;
  const draft = surveyEdits.get(form) || { item: state.detail, answers: {} };
  draft.answers[field.name] = field.value;
  surveyEdits.set(form, draft);
  clearTimeout(draft.timer);
  draft.timer = setTimeout(() => saveSurvey(form, draft), 400);
}

document.addEventListener('compositionend', event => queueSurveyAnswer(event.target));

document.addEventListener('input', event => {
  const field = event.target;
  if (!event.isComposing) queueSurveyAnswer(field);
  if (field.id === 'catalog-search') {
    state.query = field.value;
    catalogResults(location.pathname.startsWith('/resources') ? 'resource' : 'training');
  }
  if (field.dataset.bind && state.editor) {
    const keys = field.dataset.bind.split('.');
    const property = keys.pop();
    const target = keys.reduce((object, key) => object[key], state.editor);
    target[property] = 'lines' in field.dataset ? field.value.split('\n') : field.value;
  }
});

document.addEventListener('beforeinput', event => {
  if (event.target.matches('[data-proof]')) event.preventDefault();
});

document.addEventListener('paste', event => {
  const field = event.target;
  if (!field.matches('[data-proof]') || !state.detail) return;
  event.preventDefault();
  if (field.hasAttribute('aria-busy')) return;
  const clipboard = event.clipboardData;
  const file = Array.from(clipboard?.files || []).find(entry => !entry.type || entry.type.startsWith('image/'))
    || Array.from(clipboard?.items || [])
    .find(entry => entry.kind === 'file' && entry.type.startsWith('image/'))?.getAsFile();
  if (!file) {
    noticeText('请粘贴截图图片。', true);
    return;
  }
  void uploadProof(field, state.detail, file);
});

document.addEventListener('focusout', event => {
  const survey = event.target.closest('[data-survey]');
  const draft = surveyEdits.get(survey);
  if (draft?.timer) void saveSurvey(survey, draft);
});

document.addEventListener('change', async event => {
  const field = event.target;
  if ('editorFiles' in field.dataset && state.editor) {
    const files = [...field.files];
    field.value = '';
    if (field.form.dataset.pending) return;
    const draft = state.editor;
    const size = files.reduce((total, file) => total + file.size, 0)
      + draft.pendingFiles.reduce((total, entry) => total + entry.file.size, 0);
    if (files.some(file => file.size > 20 * 1024 * 1024) || size > 60 * 1024 * 1024) {
      noticeText('单个附件最多 20 MB，每次保存最多上传 60 MB。', true);
      return;
    }
    for (const file of files) draft.pendingFiles.push({ key: newId(), file });
    renderEditorFiles();
  }
  if (field.dataset.problem && state.detail) {
    const item = state.detail;
    const controls = [...document.querySelectorAll('[data-problem]')];
    controls.forEach(input => { input.disabled = true; });
    try {
      await saveTrainingProgress(item, { action: 'problem', id: field.dataset.problem, checked: field.checked });
    } catch (error) {
      field.checked = !field.checked;
      noticeText(error.message, true);
    } finally {
      controls.forEach(input => { input.disabled = !item.proofs.includes(input.dataset.problem); });
    }
  }
  if (field.dataset.memberRole) {
    const selected = field.value;
    field.disabled = true;
    try {
      await api(`/api/teams/${state.selectedTeam}/members`, {
        method: 'POST', body: { account: field.dataset.memberRole, role: selected },
      });
      noticeText('团队角色已更新');
    } catch (error) {
      field.value = selected === 'student' ? 'admin' : 'student';
      noticeText(error.message, true);
    } finally {
      field.disabled = false;
    }
  }
});

window.addEventListener('popstate', () => {
  state.filter = 'all';
  state.query = '';
  render();
});
async function updateUnread() {
  if (!state.user || document.hidden) return;
  const version = inboxVersion;
  try {
    const session = await api('/api/session');
    if (state.user?.id !== session.user?.id || version !== inboxVersion) return;
    const inboxChanged = session.unread > 0 || session.pendingApplications !== state.pendingApplications;
    state.unread = session.unread || 0;
    state.pendingApplications = session.pendingApplications || 0;
    updateMessageBadge();
    if (inboxChanged) await refreshInbox();
  } catch { /* The next refresh retries when the service is available. */ }
}
window.addEventListener('focus', updateUnread);
setInterval(updateUnread, 15000);
refreshSession().then(render).catch(error => errorPage(error.message));
