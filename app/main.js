// Retain the Word - /app integration client.
// Talks only to the same-origin v2 API (PR #74/#75/#76). No demo data.

const $ = (selector, root) => (root || document).querySelector(selector);
const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));
const AUTH_KEY = 'retain_word.auth.v2';
const READER_TOKEN_KEY = 'retain_reader.access_token';
const READER_USER_KEY = 'retain_reader.user';
const APP_PATH = '/app';
const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

let authRecord = null;
let authRemember = false;
let routeSeq = 0;
let authBusy = false;
let loadingEl = null;
let toastTimer = null;
let currentRoute = null;
const state = {
  returnTo: null,
  notebookFilter: 'all',
  notebookPage: 1,
  bookFilter: 'all',
  settings: null,
  settingsBooks: [],
  settingsUser: null,
  readFilters: { sort: 'recommended', level: '', page: 1 }
};
const wordCache = new Map();
const TIMEZONE = (function () {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai'; }
  catch (_) { return 'Asia/Shanghai'; }
})();

function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) { return ESC_MAP[ch]; });
}
function pad2(value) { return String(value).padStart(2, '0'); }
function icon(name) {
  return '<svg class="icon" aria-hidden="true"><use href="#i-' + name + '"></use></svg>';
}
function ymdToday() {
  const d = new Date();
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}
function dateFromYmd(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd || ''));
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}
function formatDateCN(ymd) {
  const d = dateFromYmd(ymd);
  if (!d) return ymd || '';
  return (d.getMonth() + 1) + '月' + d.getDate() + '日，' + WEEKDAYS[d.getDay()];
}
function formatYmdDots(ymd) {
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(String(ymd || ''));
  if (!m) return '—';
  return Number(m[1]) + '.' + m[2];
}
function dateFromIso(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  return isNaN(d.getTime()) ? null : d;
}
function formatStamp(iso, withYear) {
  const d = dateFromIso(iso);
  if (!d) return '—';
  const base = (withYear ? d.getFullYear() + '.' : '') + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate());
  return base;
}
function formatDateTime(iso) {
  const d = dateFromIso(iso);
  if (!d) return '—';
  return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}
function formatPercent(rate) {
  if (rate === null || rate === undefined || !isFinite(Number(rate))) return '—';
  return (Number(rate) * 100).toFixed(1) + '%';
}
function formatCount(n) {
  if (n === null || n === undefined || n === '') return '0';
  return Number(n).toLocaleString('en-US');
}
function truncate(text, max) {
  const s = String(text || '');
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}
function firstLine(text) { return String(text || '').replace(/\s+/g, ' ').trim(); }
function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }
function setText(selector, text, root) {
  const el = $(selector, root || document);
  if (el) el.textContent = text == null ? '' : String(text);
  return el;
}
function setHidden(selector, hidden, root) {
  const el = $(selector, root || document);
  if (el) el.hidden = !!hidden;
  return el;
}
function levelLabel(level) {
  return ({ easy: '易', moderate: '适中', challenging: '较难', hard: '难' })[level] || (level || '—');
}
function levelModifier(level) {
  return ['easy', 'moderate', 'challenging', 'hard'].indexOf(level) >= 0 ? level : 'easy';
}
function sourceLabel(source) {
  return ({ reading: '来自阅读', srs: '来自学习', manual: '手动收藏' })[source] || source || '收藏';
}
function newOperationId() {
  try {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
  } catch (_) {}
  var bytes = new Uint8Array(16);
  try {
    if (window.crypto && typeof window.crypto.getRandomValues === 'function') window.crypto.getRandomValues(bytes);
    else throw new Error('no secure random');
  } catch (_) {
    for (var i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  var hex = Array.prototype.map.call(bytes, function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
}
function getTimezone() { return TIMEZONE; }

class ApiError extends Error {
  constructor(status, code, message, data) {
    super(message || '请求失败');
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

function readStoredAuth() {
  const stores = [localStorage, sessionStorage];
  for (let i = 0; i < stores.length; i++) {
    try {
      const raw = stores[i].getItem(AUTH_KEY);
      if (!raw) continue;
      const rec = JSON.parse(raw);
      if (rec && rec.access_token) return { record: rec, store: stores[i] };
    } catch (_) {}
  }
  return null;
}
function saveStoredAuth(record, remember) {
  authRecord = record;
  if (typeof remember === 'boolean') authRemember = remember;
  try { localStorage.removeItem(AUTH_KEY); } catch (_) {}
  try { sessionStorage.removeItem(AUTH_KEY); } catch (_) {}
  if (record) {
    const store = authRemember ? localStorage : sessionStorage;
    try { store.setItem(AUTH_KEY, JSON.stringify(record)); } catch (_) {}
  }
}
function clearAuthRecord() {
  authRecord = null;
  try { localStorage.removeItem(AUTH_KEY); } catch (_) {}
  try { sessionStorage.removeItem(AUTH_KEY); } catch (_) {}
}
function clearReaderSession() {
  try { sessionStorage.removeItem(READER_TOKEN_KEY); sessionStorage.removeItem(READER_USER_KEY); } catch (_) {}
}
function decodeJwtExpiry(token) {
  try {
    const parts = String(token).split('.');
    if (parts.length < 2) return 0;
    const raw = atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'));
    const payload = JSON.parse(raw);
    return Number(payload.exp) || 0;
  } catch (_) { return 0; }
}
function adoptReaderSession() {
  try {
    const token = sessionStorage.getItem(READER_TOKEN_KEY);
    if (!token) return false;
    const exp = decodeJwtExpiry(token) * 1000;
    if (exp && exp <= Date.now() + 5000) return false;
    let user = null;
    try { user = JSON.parse(sessionStorage.getItem(READER_USER_KEY) || 'null'); } catch (_) {}
    const rec = { access_token: token, refresh_token: null, user: user, expires_at: exp || (Date.now() + 60000) };
    authRemember = false;
    authRecord = rec;
    try { sessionStorage.setItem(AUTH_KEY, JSON.stringify(rec)); } catch (_) {}
    return true;
  } catch (_) { return false; }
}
function applyTokenPair(data, remember) {
  const old = authRecord || {};
  const rec = {
    access_token: data.access_token || old.access_token,
    refresh_token: data.refresh_token || old.refresh_token || null,
    user: data.user || old.user || null,
    expires_at: Date.now() + Number(data.expires_in || 900) * 1000,
    token_type: data.token_type || 'Bearer'
  };
  saveStoredAuth(rec, typeof remember === 'boolean' ? remember : authRemember);
  return rec;
}

function paintProfile() {
  const user = authRecord && authRecord.user;
  const name = user ? (user.nickname || (user.email || '读者').split('@')[0]) : '未登录';
  $$('.rail-profile .profile-name').forEach(function (el) { el.textContent = name; });
  $$('.rail-profile .profile-mail').forEach(function (el) { el.textContent = user ? (user.email || '') : '登录后同步学习记录'; });
  $$('.rail-profile .avatar').forEach(function (el) { el.textContent = name ? name.slice(0, 1).toUpperCase() : '留'; });
}
function resetChrome() {
  paintProfile();
  $$('.rail-plan-count').forEach(function (el) { el.textContent = '今日计划未开始'; });
  $$('.rail-plan-bar span').forEach(function (el) { el.style.width = '0%'; });
}
function paintRailPlan(view) {
  if (!view) return;
  const countText = view.has_plan ? (view.remembered_count + ' / ' + view.planned_n + ' 已记住') : '今日计划未开始';
  $$('.rail-plan-count').forEach(function (el) { el.textContent = countText; });
  const pct = view.has_plan && view.planned_n > 0 ? Math.min(100, Math.round(view.remembered_count / view.planned_n * 100)) : 0;
  $$('.rail-plan-bar span').forEach(function (el) { el.style.width = pct + '%'; });
}

function ensureLoadingEl() {
  if (loadingEl) return loadingEl;
  loadingEl = document.createElement('div');
  loadingEl.id = 'appLoading';
  loadingEl.className = 'app-loading';
  loadingEl.setAttribute('role', 'status');
  loadingEl.setAttribute('aria-live', 'polite');
  loadingEl.hidden = true;
  document.body.appendChild(loadingEl);
  return loadingEl;
}
function setLoading(show, message) {
  const el = ensureLoadingEl();
  if (!show) { el.hidden = true; el.removeAttribute('data-error'); return; }
  el.removeAttribute('data-error');
  el.innerHTML = '<div class="loading-card"><span class="loading-dot" aria-hidden="true"></span><p>' + esc(message || '正在加载…') + '</p></div>';
  el.hidden = false;
}
function showLoadError(err) {
  const el = ensureLoadingEl();
  el.dataset.error = '1';
  el.innerHTML = [
    '<div class="loading-card loading-card--error">',
    '<p class="loading-title">加载失败</p>',
    '<p class="loading-message">' + esc((err && err.message) || '请求失败，请稍后再试。') + '</p>',
    '<div class="loading-actions"><button class="btn btn--primary" type="button" data-retry-route>重试</button>',
    '<a class="btn btn--outline" href="/app/today" data-go="today">回到今天</a></div>',
    '</div>'
  ].join('');
  el.hidden = false;
}

function toast(message, kind) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = message;
  el.classList.toggle('proto-toast--error', kind === 'error');
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.hidden = true; }, kind === 'error' ? 6000 : 3600);
}

function getErrorText(err) {
  if (!err) return '操作失败，请稍后重试。';
  if (err.network) return err.message || '网络连接失败，请稍后重试。';
  return err.message || '操作失败，请稍后重试。';
}

async function refreshAuth() {
  if (refreshInFlight) return refreshInFlight;
  if (!authRecord || !authRecord.refresh_token) {
    const noRefresh = new Error('登录已过期，请重新登录。');
    noRefresh.authLost = true;
    throw noRefresh;
  }
  const refreshToken = authRecord.refresh_token;
  refreshInFlight = (async function () {
    let res = null;
    try {
      res = await fetch('/auth/refresh', {
        method: 'POST', credentials: 'omit',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken })
      });
    } catch (_) {
      const err = new Error('网络连接失败，请稍后重试。'); err.network = true; throw err;
    }
    let env = null;
    try { env = await res.json(); } catch (_) {}
    if (!res.ok || !env || env.code !== 0) {
      const err = new Error((env && env.message) || '登录已过期，请重新登录。');
      err.status = res.status; err.code = env && env.code;
      if (res.status === 401 || (env && (env.code === 20002 || env.code === 20003 || env.code === 20001))) err.authLost = true;
      throw err;
    }
    applyTokenPair(env.data, authRemember);
    paintProfile();
    return authRecord;
  })();
  try { return await refreshInFlight; } finally { refreshInFlight = null; }
}
let refreshInFlight = null;

async function api(path, options) {
  const opts = options || {};
  let attemptedRefresh = false;
  for (;;) {
    const headers = { 'Accept': 'application/json' };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    headers['X-User-TZ'] = getTimezone();
    if (!opts.public) {
      if (!authRecord) {
        const err = new Error('请先登录。'); err.authLost = true; throw err;
      }
      if (authRecord.expires_at && authRecord.expires_at - Date.now() < 20000 && authRecord.refresh_token) {
        try { await refreshAuth(); } catch (err) {
          if (err.authLost) { handleAuthLost(); }
          throw err;
        }
      }
      if (!authRecord) { const err = new Error('请先登录。'); err.authLost = true; throw err; }
      headers['Authorization'] = 'Bearer ' + authRecord.access_token;
    }
    let res;
    try {
      res = await fetch(path, {
        method: opts.method || 'GET',
        headers: headers,
        credentials: 'omit',
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined
      });
    } catch (err) {
      const e = new Error('网络连接失败，请检查网络后重试。');
      e.network = true; e.cause = err; throw e;
    }
    let env = null;
    let raw = '';
    try { raw = await res.text(); env = raw ? JSON.parse(raw) : null; } catch (_) {}
    const code = env && typeof env.code === 'number' ? env.code : null;
    if (res.status === 401 && !opts.public && !attemptedRefresh && authRecord && authRecord.refresh_token) {
      attemptedRefresh = true;
      try { await refreshAuth(); } catch (err) {
        if (err.authLost) { handleAuthLost(); }
        throw err;
      }
      continue;
    }
    if (!res.ok || !env || code !== 0) {
      const message = env && env.message ? env.message : (res.status >= 500 ? '服务暂时不可用，请稍后重试。' : '请求失败（HTTP ' + res.status + '）');
      const err = new ApiError(res.status, code, message, env && env.data);
      if (res.status === 401 && !opts.public) { err.authLost = true; handleAuthLost(); }
      throw err;
    }
    return env.data;
  }
}

function handleAuthLost() {
  clearAuthRecord();
  state.returnTo = null;
  routeSeq++;
  try { history.replaceState(null, '', '/app/login'); } catch (_) {}
  setLoading(false);
  enterAuthScreen('login');
  setAuthError('登录已过期，请重新登录。');
  toast('登录已过期，请重新登录。', 'error');
}

function routeNameFromLocation() {
  let path = location.pathname.replace(/\/+$/, '');
  if (path === '/app' || path === '') return 'today';
  if (path.indexOf('/app/') === 0) {
    const first = path.slice(5).split('/')[0];
    if (first === 'login') return 'auth';
    if (['today', 'read', 'word', 'notebook', 'books', 'progress', 'settings', 'review', 'new'].indexOf(first) >= 0) return first;
  }
  return 'today';
}
function buildRoutePath(name, params) {
  const parts = ['/app/', name === 'auth' ? 'login' : name];
  const q = new URLSearchParams();
  const p = params || {};
  Object.keys(p).forEach(function (key) {
    const value = p[key];
    if (value === undefined || value === null || value === '') return;
    q.set(key, String(value));
  });
  const query = q.toString();
  return parts.join('') + (query ? '?' + query : '');
}
function navigate(name, params, opts) {
  const path = buildRoutePath(name, params);
  const current = location.pathname + location.search;
  if (current === path) { handleRoute(); return; }
  if (opts && opts.replace) history.replaceState(null, '', path); else history.pushState(null, '', path);
  handleRoute();
}

const ROUTE_TITLES = { today: '今天', read: '阅读', word: '单词', notebook: '生词本', books: '词书', progress: '进度', settings: '设置', review: '今日学习', new: '今日学习', auth: '登录' };
function setDocumentTitle(name) {
  document.title = (ROUTE_TITLES[name] || '留住') + ' · 留住';
}
function setNav(name) {
  const mapped = name === 'new' ? 'review' : name;
  $$('[data-nav]').forEach(function (el) {
    if (el.dataset.nav === mapped) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });
}
function showScreen(name) {
  const names = ['today', 'read', 'word', 'notebook', 'books', 'progress', 'settings', 'review', 'new', 'reader', 'auth'];
  names.forEach(function (item) {
    const el = document.getElementById('screen-' + item);
    if (!el) return;
    const on = item === name;
    el.hidden = !on;
    el.classList.toggle('is-active', on);
  });
  const app = $('#app');
  const standalone = name === 'review' || name === 'new' || name === 'reader' || name === 'auth';
  if (app) app.hidden = standalone;
  currentRoute = name;
}

async function handleRoute() {
  const seq = ++routeSeq;
  const name = routeNameFromLocation();
  if (name !== 'review' && name !== 'new') { studySession++; studyState = null; }
  setNav(name);
  setDocumentTitle(name);
  window.scrollTo(0, 0);

  if (name === 'auth') {
    if (authRecord) {
      const target = state.returnTo || '/app/today';
      state.returnTo = null;
      history.replaceState(null, '', target);
      return handleRoute();
    }
    setLoading(false);
    enterAuthScreen('login', true);
    return;
  }
  if (!authRecord) {
    if (location.pathname !== '/app/login') {
      state.returnTo = location.pathname + location.search;
      history.replaceState(null, '', '/app/login');
    }
    setLoading(false);
    enterAuthScreen('login', true);
    return;
  }

  showScreen(name === 'new' ? 'review' : name);
  setLoading(true, name === 'review' || name === 'new' ? '正在准备今天的学习…' : '正在加载…');
  try {
    if (name === 'today') await renderToday(seq);
    else if (name === 'read') await renderRead(seq);
    else if (name === 'word') await renderWord(seq);
    else if (name === 'notebook') await renderNotebook(seq);
    else if (name === 'books') await renderBooks(seq);
    else if (name === 'progress') await renderProgress(seq);
    else if (name === 'settings') await renderSettings(seq);
    else if (name === 'review' || name === 'new') await startStudy(seq);
    if (seq === routeSeq && name !== 'today') {
      try {
        const railView = await api('/srs/today');
        if (seq === routeSeq) paintRailPlan(railView);
      } catch (_) {}
    }
  } catch (err) {
    if (seq !== routeSeq) return;
    if (err && err.authLost) return;
    showLoadError(err);
    return;
  }
  if (seq === routeSeq) setLoading(false);
}

function onGlobalClick(event) {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const retry = target.closest('[data-retry-route]');
  if (retry) { event.preventDefault(); handleRoute(); return; }
  const studyAction = target.closest('[data-study-action]');
  if (studyAction) { event.preventDefault(); handleStudyAction(studyAction.dataset.studyAction); return; }
  const quizOption = target.closest('[data-study-quiz-option]');
  if (quizOption) { event.preventDefault(); selectStudyQuizOption(Number(quizOption.dataset.studyQuizOption)); return; }
  const ratingButton = target.closest('.rating[data-rating]');
  if (ratingButton) { event.preventDefault(); selectStudyRating(ratingButton.dataset.rating); return; }
  const create = target.closest('#createAccount');
  if (create) { event.preventDefault(); setAuthMode(authMode === 'login' ? 'register' : 'login'); return; }
  const forgot = target.closest('#forgotPassword');
  if (forgot) { event.preventDefault(); showAuthError('暂时没有自助找回密码入口，请联系管理员协助重置。'); return; }
  const go = target.closest('[data-go]');
  if (go) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(go.dataset.go || 'today');
    return;
  }
  const reader = target.closest('[data-reader-uid]');
  if (reader) { event.preventDefault(); openReader(reader.dataset.readerUid); return; }
  const save = target.closest('[data-save-word]');
  if (save) { event.preventDefault(); toggleSavedWord(save.dataset.saveWord); return; }
  const word = target.closest('[data-word-id]');
  if (word) { event.preventDefault(); navigate('word', { word_id: word.dataset.wordId }); return; }
  const speak = target.closest('[data-speak]');
  if (speak) { event.preventDefault(); speakWord(speak.dataset.speak); return; }
  const shelf = target.closest('[data-shelf-filter]');
  if (shelf) {
    const p = readQueryFromLocation();
    navigate('read', { sort: p.sort, level: shelf.dataset.shelfFilter === 'all' ? '' : shelf.dataset.shelfFilter, page: 1 });
    return;
  }
  const sortBtn = target.closest('[data-sort]');
  if (sortBtn) {
    const p = readQueryFromLocation();
    navigate('read', { sort: sortBtn.dataset.sort, level: p.level, page: 1 });
    return;
  }
  const readPage = target.closest('[data-read-page]');
  if (readPage) {
    const p = readQueryFromLocation();
    navigate('read', { sort: p.sort, level: p.level, page: Math.max(1, Number(readPage.dataset.readPage) || 1) });
    return;
  }
  const bookFilter = target.closest('[data-book-filter]');
  if (bookFilter) { state.bookFilter = bookFilter.dataset.bookFilter || 'all'; if (currentRoute === 'books') renderBooksFromState(); return; }
  const setBook = target.closest('[data-set-book]');
  if (setBook) { event.preventDefault(); joinBook(setBook.dataset.setBook); return; }
  const notebookTab = target.closest('[data-notebook-tab], .notebook-tab[data-filter]');
  if (notebookTab) {
    const next = notebookTab.dataset.notebookTab || notebookTab.dataset.filter || 'all';
    state.notebookFilter = ['all', 'reading', 'srs', 'manual'].indexOf(next) >= 0 ? next : 'all';
    state.notebookPage = 1;
    if (currentRoute === 'notebook') renderNotebookFromState();
    return;
  }
  const notebookPage = target.closest('[data-notebook-page]');
  if (notebookPage) { state.notebookPage = Math.max(1, Number(notebookPage.dataset.notebookPage) || 1); if (currentRoute === 'notebook') renderNotebookFromState(); return; }
  const remove = target.closest('[data-remove-id]');
  if (remove) { event.preventDefault(); removeNotebookWord(remove.dataset.removeId); return; }
  const preset = target.closest('[data-range-value]');
  if (preset) { applySettingsPreset(Number(preset.dataset.rangeValue)); return; }
}

function readQueryFromLocation() {
  const p = new URLSearchParams(location.search);
  const sort = p.get('sort') === 'newest' ? 'newest' : 'recommended';
  const level = ['easy', 'moderate', 'challenging', 'hard'].indexOf(p.get('level')) >= 0 ? p.get('level') : '';
  const page = Math.max(1, parseInt(p.get('page') || '1', 10) || 1);
  return { sort: sort, level: level, page: page };
}

async function renderToday(seq) {
  const jobs = [
    api('/srs/today'),
    api('/users/me/settings'),
    api('/srs/streak'),
    api('/stats/today'),
    api('/srs/books'),
    api('/read/articles?sort=recommended&page=1&page_size=1')
  ];
  const results = await Promise.all(jobs);
  if (seq !== routeSeq) return;
  const view = results[0], settings = results[1], streak = results[2], stats = results[3], books = results[4], articles = results[5];
  const page = $('#screen-today .page');
  if (!page) return;
  const hasPlan = !!view.has_plan;
  const planned = Number(view.planned_n || 0);
  const remembered = Number(view.remembered_count || 0);
  const remaining = Math.max(0, planned - remembered);
  const day = view.local_date || stats.date || ymdToday();
  const reviewTotal = Number(view.initial_review_count || 0);
  const newTotal = Number(view.initial_new_count || 0);

  let summary = formatDateCN(day);
  if (!hasPlan) summary += ' · 今日计划尚未开始';
  else if (view.closed) summary += ' · 今日学习已收尾';
  else summary += ' · 还有 ' + remaining + ' 个记住名额';
  setText('#screen-today .page-summary', summary);
  setText('#screen-today .page-side-note', '连续学习 ' + Number(streak.current || 0) + ' 天');
  setText('#screen-today .folio', 'TODAY · ' + formatYmdDots(day));

  const progressLink = $('#screen-today .due-top a.text-link');
  if (progressLink) {
    progressLink.setAttribute('href', '/app/progress');
    progressLink.innerHTML = (hasPlan ? '已记住 ' + remembered + ' / ' + planned : '今日尚未建立计划') + icon('chevron-right');
  }

  const dueCount = $('#screen-today .due-count');
  const dueNumber = $('#screen-today .due-number');
  const dueHeading = $('#due-heading');
  const dueCaption = $('#screen-today .due-caption span');
  let headline, subline, actionLabel, hint, hrefProgressLabel;
  if (!hasPlan) {
    dueNumber.textContent = String(Number(settings.daily_remember_limit || 0));
    headline = '个记住名额，等你开始';
    subline = '今日计划尚未建立，点击开始后按当天词库安排。';
    actionLabel = '开始今日学习';
    hint = '开始后会先安排到期复习，再安排新词；当天的计划会固定下来。';
  } else if (!view.closed) {
    dueNumber.textContent = String(remaining);
    headline = '个记住名额还等你';
    subline = '今日计划共 ' + planned + ' 个，已记住 ' + remembered + ' 个。';
    actionLabel = '继续今日学习';
    hint = '到期复习优先，再学新词。按你的记忆节奏来。';
  } else {
    dueNumber.textContent = String(remembered);
    headline = '个词，今天已记住';
    subline = '今日学习计划已收尾，已记住 ' + remembered + ' / ' + planned + '。';
    actionLabel = '查看今日学习';
    hint = '今天的学习已经收尾。下次到期时再见面。';
  }
  if (dueNumber) dueNumber.textContent = String(dueNumber.textContent || '0');
  if (dueHeading) dueHeading.textContent = headline;
  if (dueCaption) dueCaption.textContent = subline;
  if (dueCount) dueCount.setAttribute('aria-label', headline ? (dueNumber.textContent + ' ' + headline) : '');
  setText('#screen-today .due-hint', hint);

  const actionButton = $('#screen-today .due-actions .btn');
  if (actionButton) actionButton.innerHTML = esc(actionLabel) + icon('arrow-right');
  const rows = $$('#screen-today .due-row');
  rows.forEach(function (row) {
    const isReview = row.dataset.go === 'review';
    const n = $('.n', row);
    const sub = $('.due-row-sub', row);
    if (n) n.textContent = hasPlan ? (isReview ? String(reviewTotal) : String(newTotal)) : '—';
    if (sub) sub.textContent = hasPlan
      ? (isReview ? '今日计划开始时安排的到期复习' : '今日计划开始时安排的新词')
      : '开始今日学习后生成计划';
  });

  const streakNow = Number(streak.current || 0);
  setText('#screen-today .streak-figure strong', String(streakNow));
  setText('#screen-today .streak-figure span', '天连续');
  const dots = $$('#screen-today .streak-days i');
  dots.forEach(function (dot, index) { dot.classList.toggle('is-on', index >= dots.length - Math.min(streakNow, dots.length)); });
  const streakFoot = $$('#screen-today .streak-foot span');
  if (streakFoot[0]) streakFoot[0].textContent = '最长 ' + Number(streak.longest || 0) + ' 天';
  if (streakFoot[1]) streakFoot[1].textContent = streak.active_today ? '今天已学习' : '今天还没学习';

  const currentBook = (books || []).filter(function (b) { return b.is_current; })[0] || (books || []).filter(function (b) { return settings.current_book_uid && b.id === settings.current_book_uid; })[0];
  const slipCover = $('#screen-today .book-slip .book-cover');
  const slipTitle = $('#today-book-title');
  const slipCount = $('#screen-today .book-slip-count');
  const slipTrack = $('#screen-today .book-slip .progress-track');
  if (currentBook) {
    if (slipCover) slipCover.innerHTML = '<span class="cover-kicker">' + esc(String(currentBook.category || 'BOOK').toUpperCase()) + '</span><span class="cover-rule"></span><span class="cover-title">' + esc(truncate(currentBook.name || '当前词书', 12)) + '</span><span class="cover-foot"><span>RETAIN</span><span>01</span></span>';
    if (slipTitle) slipTitle.textContent = currentBook.name || '当前词书';
    if (slipCount) slipCount.textContent = '已学 ' + formatCount(currentBook.learned_count) + ' / ' + formatCount(currentBook.total_count) + ' 词 · ' + Math.round(Number(currentBook.progress || 0)) + '%';
    if (slipTrack) {
      slipTrack.setAttribute('aria-valuenow', String(Math.round(Number(currentBook.progress || 0))));
      slipTrack.setAttribute('aria-label', (currentBook.name || '词书') + '学习进度');
      const fill = $('span', slipTrack); if (fill) fill.style.width = Number(currentBook.progress || 0) + '%';
    }
  } else {
    if (slipCover) slipCover.innerHTML = '<span class="cover-kicker">BOOK</span><span class="cover-rule"></span><span class="cover-title">还没有<br>当前词书</span><span class="cover-foot"><span>RETAIN</span><span>01</span></span>';
    if (slipTitle) slipTitle.textContent = '还没有选择当前词书';
    if (slipCount) slipCount.textContent = '去词书页挑一本适合你的词书';
    if (slipTrack) {
      slipTrack.setAttribute('aria-valuenow', '0');
      slipTrack.setAttribute('aria-label', '还没有选择当前词书');
      const fill = $('span', slipTrack); if (fill) fill.style.width = '0%';
    }
  }

  const recommend = $('#screen-today .recommend');
  const article = articles && articles.items && articles.items[0];
  if (article) {
    if (recommend) recommend.hidden = false;
    setText('#screen-today .recommend-folio', '阅读推荐 · ' + levelLabel(article.level));
    setText('#screen-today .recommend-title', article.title || '未命名文章');
    setText('#screen-today .recommend-deck', '作者：' + (article.author || '未注明') + (article.license ? ' · 许可：' + article.license : ''));
    const meta = $('#screen-today .recommend-meta');
    if (meta) meta.innerHTML = '<span>' + esc(article.word_count == null ? '—' : article.word_count + ' 词') + '</span><span>' + esc((article.new_word_count == null ? '—' : article.new_word_count) + ' 个新词 · ' + formatPercent(article.new_word_rate)) + '</span><span>' + esc(article.estimated_minutes == null ? '—' : '约 ' + article.estimated_minutes + ' 分钟') + '</span>';
    const recLink = $('#screen-today .recommend-actions a.btn');
    if (recLink) {
      recLink.removeAttribute('data-go');
      recLink.dataset.readerUid = article.article_uid;
      recLink.setAttribute('href', '/reader/articles/' + encodeURIComponent(article.article_uid));
      recLink.innerHTML = '开始阅读' + icon('arrow-right');
      recLink.setAttribute('aria-label', '阅读 ' + (article.title || '推荐文章'));
    }
    setText('#screen-today .recommend-actions .label-quiet', article.has_canvas ? '已有阅读画布' : '在阅读器中查看全文');
    setHidden('#screen-today .recommend-art', true);
  } else if (recommend) {
    recommend.hidden = true;
  }
  paintRailPlan(view);
  paintProfile();
}

async function renderRead(seq) {
  const q = readQueryFromLocation();
  state.readFilters = q;
  const params = new URLSearchParams();
  params.set('sort', q.sort);
  if (q.level) params.set('level', q.level);
  params.set('page', String(q.page));
  params.set('page_size', '10');
  const data = await api('/read/articles?' + params.toString());
  if (seq !== routeSeq) return;
  const pageEl = $('#screen-read .page');
  if (!pageEl) return;
  const items = data.items || [];
  const total = Number(data.total || 0);
  const page = Number(data.page || q.page);
  const pageSize = Number(data.page_size || 10);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  setText('#screen-read .page-summary', '共 ' + formatCount(total) + ' 篇文章 · ' + (q.sort === 'recommended' ? '按推荐排序' : '按最新排序') + (q.level ? ' · 难度' + levelLabel(q.level) : ''));
  setText('#screen-read .page-side-note', '先选一篇刚好够得着的');

  const featureSection = $('#screen-read section[aria-label="为你推荐"]');
  const feature = items[0];
  if (featureSection) {
    featureSection.hidden = !feature;
  }
  if (feature) {
    setText('#screen-read .read-label', '阅读推荐 · ' + levelLabel(feature.level) + (feature.author ? ' · ' + feature.author : ''));
    setText('#screen-read .read-feature-title', feature.title || '未命名文章');
    setText('#screen-read .read-feature-deck', '作者：' + (feature.author || '未注明') + ' · 许可：' + (feature.license || '未注明'));
    const featureMeta = $('#screen-read .read-feature-meta');
    if (featureMeta) featureMeta.innerHTML = '<span>' + esc((feature.word_count == null ? '—' : feature.word_count) + ' 词') + '</span><span aria-hidden="true">·</span><span>' + esc((feature.new_word_count == null ? '—' : feature.new_word_count) + ' 个新词 · ' + formatPercent(feature.new_word_rate)) + '</span><span aria-hidden="true">·</span><span>' + esc(feature.estimated_minutes == null ? '—' : '约 ' + feature.estimated_minutes + ' 分钟') + '</span>';
    const featureLink = $('#screen-read .read-feature-actions a.btn');
    if (featureLink) {
      featureLink.removeAttribute('data-go');
      featureLink.dataset.readerUid = feature.article_uid;
      featureLink.setAttribute('href', '/reader/articles/' + encodeURIComponent(feature.article_uid));
      featureLink.innerHTML = '开始阅读' + icon('arrow-right');
    }
    setText('#screen-read .read-feature-note', feature.has_canvas ? '已有阅读画布' : '还没有页边批注');
    setText('#screen-read .slip-folio:nth-of-type(1)', 'READING · ' + levelLabel(feature.level));
    const folios = $$('#screen-read .reading-slip .slip-folio');
    if (folios[0]) folios[0].textContent = 'READING · ' + levelLabel(feature.level);
    if (folios[1]) folios[1].textContent = feature.has_canvas ? 'HAS CANVAS' : 'NEW TO YOU';
    const slipText = $('#screen-read .reading-slip .slip-text');
    if (slipText) slipText.textContent = '这篇文章共 ' + (feature.word_count == null ? '—' : feature.word_count) + ' 词，其中 ' + (feature.new_word_count == null ? '—' : feature.new_word_count) + ' 个新词，预计 ' + (feature.estimated_minutes == null ? '—' : feature.estimated_minutes) + ' 分钟读完。';
    const slipNotes = $$('#screen-read .reading-slip .slip-note span');
    if (slipNotes[0]) slipNotes[0].textContent = '作者 / ' + (feature.author || '未注明');
    if (slipNotes[1]) slipNotes[1].textContent = '新词率 ' + formatPercent(feature.new_word_rate);
  }

  const controls = $('#screen-read .shelf-controls');
  if (controls) {
    const sorts = [['recommended', '推荐'], ['newest', '最新']].map(function (pair) {
      return '<button class="filter-link" type="button" data-sort="' + pair[0] + '" aria-pressed="' + (q.sort === pair[0] ? 'true' : 'false') + '">' + pair[1] + '</button>';
    }).join('');
    const levels = [['', '全部'], ['easy', '轻松'], ['moderate', '适中'], ['challenging', '有挑战'], ['hard', '难']].map(function (pair) {
      return '<button class="filter-link" type="button" data-shelf-filter="' + (pair[0] || 'all') + '" aria-pressed="' + (q.level === pair[0] ? 'true' : 'false') + '">' + pair[1] + '</button>';
    }).join('');
    controls.innerHTML = '<div class="control-group" role="group" aria-label="排序方式"><span class="control-label">排序</span>' + sorts + '</div><span class="filter-sep" aria-hidden="true"></span><div class="control-group" role="group" aria-label="难度筛选"><span class="control-label">难度</span>' + levels + '</div>';
  }

  setText('#screen-read .shelf-head-note', total ? ('共 ' + formatCount(total) + ' 篇匹配文章' + (data.cache && data.cache.degraded ? ' · 新词率缓存正在降级重建' : '') + ' · 新词率越高，读起来越费力') : '当前筛选下没有文章');

  const list = $('#screen-read .shelf-list');
  if (list) {
    if (!items.length) {
      list.innerHTML = '<div class="shelf-empty"><p>这个筛选下暂时没有文章。</p>' + (q.level || q.page > 1 ? '<p><button class="filter-link" type="button" data-shelf-filter="all">清除筛选，看看全部文章</button></p>' : '') + '</div>';
    } else {
      list.innerHTML = items.map(function (item, index) {
        const level = ['easy', 'moderate', 'challenging', 'hard'].indexOf(item.level) >= 0 ? item.level : 'easy';
        const seqNo = String((page - 1) * pageSize + index + 1).padStart(2, '0');
        const href = '/reader/articles/' + encodeURIComponent(item.article_uid);
        return [
          '<a class="shelf-row" href="' + href + '" data-reader-uid="' + esc(item.article_uid) + '" data-difficulty="' + esc(item.level || '') + '">',
          '<span class="folio">' + seqNo + '</span>',
          '<span class="shelf-row-title">' + esc(item.title || '未命名文章') + '</span>',
          '<span class="shelf-row-details"><span>' + esc(item.word_count == null ? '—' : item.word_count + ' 词') + '</span><span>' + esc(item.estimated_minutes == null ? '—' : item.estimated_minutes + ' 分钟') + '</span><span class="difficulty difficulty--' + esc(level) + '">' + esc(levelLabel(item.level)) + '</span>' + (item.has_canvas ? '<span>有画布</span>' : '') + '</span>',
          '<span class="shelf-row-rate"><strong>' + esc(formatPercent(item.new_word_rate)) + '</strong><span>新词率</span></span>',
          '<span class="shelf-row-go" aria-hidden="true">' + icon('arrow-up-right') + '</span>',
          '</a>'
        ].join('');
      }).join('');
    }
  }

  const foot = $('#screen-read .shelf-foot span');
  if (foot) foot.textContent = total ? ('第 ' + page + ' / ' + totalPages + ' 页 · 共 ' + formatCount(total) + ' 篇') : '没有可显示的记录';
  let pager = document.getElementById('shelfPagination');
  if (!pager) {
    pager = document.createElement('div');
    pager.id = 'shelfPagination';
    pager.className = 'shelf-pagination';
    const footEl = $('#screen-read .shelf-foot');
    if (footEl && footEl.parentNode) footEl.parentNode.insertBefore(pager, footEl.nextSibling);
  }
  pager.innerHTML = totalPages > 1
    ? '<button class="btn btn--outline btn--small" type="button" data-read-page="' + Math.max(1, page - 1) + '"' + (page <= 1 ? ' disabled' : '') + '>上一页</button><span class="pager-status">' + page + ' / ' + totalPages + '</span><button class="btn btn--outline btn--small" type="button" data-read-page="' + Math.min(totalPages, page + 1) + '"' + (page >= totalPages ? ' disabled' : '') + '>下一页</button>'
    : '';
}

function escapeRegExp(value) { return String(value).replace(/[.*+?^$()|[\]\\{}]/g, '\\$&'); }
function markOccurrences(text, term) {
  const raw = String(text || '');
  if (!term) return esc(raw);
  const pattern = new RegExp('(' + escapeRegExp(term) + ')', 'ig');
  return raw.split(pattern).map(function (piece, index) { return index % 2 ? '<mark>' + esc(piece) + '</mark>' : esc(piece); }).join('');
}
function getWordDetail(wordId) {
  if (wordCache.has(wordId)) return wordCache.get(wordId);
  const promise = api('/words/' + encodeURIComponent(wordId)).catch(function (err) { wordCache.delete(wordId); throw err; });
  wordCache.set(wordId, promise);
  return promise;
}
let currentWordDetail = null;

const MASTERY_LABELS = { new: '新词', learning: '学习中', familiar: '熟悉', mastered: '已掌握' };
const RATING_LABELS = { again: '重来', hard: '困难', good: '良好', easy: '简单' };

function formatMonthDayCN(iso) {
  const d = dateFromIso(iso);
  if (!d) return '尚未安排';
  return (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日';
}

async function renderWord(seq) {
  const wordId = new URLSearchParams(location.search).get('word_id') || '';
  const page = $('#screen-word .page');
  if (!page) return;
  if (!wordId) {
    page.innerHTML = '<div class="word-empty-note"><h1>还没有指定要查看的单词</h1><p>从生词本或阅读器里选择一个词，再来看看它的词义和学习状态。</p><a class="btn btn--primary" href="/app/notebook" data-go="notebook">去生词本</a></div>';
    return;
  }
  let detail;
  try { detail = await getWordDetail(wordId); }
  catch (err) {
    if (err && err.status === 404) {
      page.innerHTML = '<div class="word-empty-note"><h1>没有找到这个词</h1><p>它可能还没有被词库收录，或者链接已经失效。</p><a class="btn btn--primary" href="/app/notebook" data-go="notebook">回生词本</a></div>';
      return;
    }
    throw err;
  }
  const stateRes = await api('/srs/state/' + encodeURIComponent(wordId));
  const notebookItems = await fetchNotebookItems();
  if (seq !== routeSeq) return;
  currentWordDetail = detail;
  const savedItem = notebookItems.filter(function (it) { return it.word_id === wordId; })[0] || null;
  const saved = !!savedItem;

  const lemma = detail.lemma || wordId;
  const phonetics = [];
  if (detail.phonetic_uk) phonetics.push('<span><b>UK</b>' + esc(detail.phonetic_uk) + '</span>');
  if (detail.phonetic_us) phonetics.push('<span><b>US</b>' + esc(detail.phonetic_us) + '</span>');
  const facts = [];
  if (detail.freq_band) facts.push('<span>' + esc('词频 ' + detail.freq_band) + '</span>');
  if (detail.freq_rank !== null && detail.freq_rank !== undefined) facts.push('<span>' + esc('词频排名 ' + detail.freq_rank) + '</span>');
  (detail.tags || []).forEach(function (tag) { facts.push('<span>' + esc(tag) + '</span>'); });

  const sections = [];
  let sectionNo = 1;
  const nextNo = function () { return String(sectionNo++).padStart(2, '0'); };

  const senses = detail.senses || [];
  if (senses.length) {
    const senseHtml = senses.map(function (sense, index) {
      const pos = sense.pos ? '<span class="pos">' + esc(sense.pos) + '</span>' : '';
      const primary = sense.zh || sense.en || '暂无释义';
      const secondary = sense.zh && sense.en ? '<p class="sense-en">' + esc(sense.en) + '</p>' : '';
      return '<div class="sense"><span class="sense-no">' + String(sense.no || index + 1).padStart(2, '0') + '</span><div><div class="sense-zh">' + pos + esc(primary) + '</div>' + secondary + '</div></div>';
    }).join('');
    sections.push('<section class="entry-section" aria-labelledby="meaning-heading"><div class="entry-aside"><p class="entry-no">' + nextNo() + '</p><h2 id="meaning-heading">释义</h2></div><div class="sense-list">' + senseHtml + '</div></section>');
  }

  const exampleSeen = {};
  const exampleList = [];
  const examplesObj = detail.examples || {};
  Object.keys(examplesObj.by_sense || {}).forEach(function (key) {
    (examplesObj.by_sense[key] || []).forEach(function (item) {
      if (item && item.sentence_en && !exampleSeen[item.example_id || item.sentence_en]) { exampleSeen[item.example_id || item.sentence_en] = true; exampleList.push(item); }
    });
  });
  (examplesObj.word_level || []).forEach(function (item) {
    if (item && item.sentence_en && !exampleSeen[item.example_id || item.sentence_en]) { exampleSeen[item.example_id || item.sentence_en] = true; exampleList.push(item); }
  });
  if (exampleList.length) {
    const exampleHtml = exampleList.map(function (item) {
      const zh = item.sentence_zh ? '<p class="example-zh">' + esc(item.sentence_zh) + '</p>' : '';
      return '<article class="example-item"><p class="example-en">' + markOccurrences(item.sentence_en, lemma) + '</p>' + zh + '</article>';
    }).join('');
    sections.push('<section class="entry-section" aria-labelledby="context-heading"><div class="entry-aside"><p class="entry-no">' + nextNo() + '</p><h2 id="context-heading">例句</h2></div><div class="example-list">' + exampleHtml + '</div></section>');
  }

  const forms = detail.forms || [];
  const root = detail.root;
  if (forms.length || root) {
    const family = forms.map(function (form) {
      return '<div><span class="family-word">' + esc(form.form || '—') + '</span><div class="family-type">' + esc(form.type || '词形') + '</div></div>';
    }).join('');
    const rootHtml = root ? '<div class="root-line"><span class="root-chip">' + esc(root.text || root.morpheme_uid || '词根') + '</span><span class="root-meaning">' + esc(root.meaning_zh || '') + '</span><span class="root-origin">' + esc(root.origin || '') + '</span></div>' : '';
    sections.push('<section class="entry-section" aria-labelledby="family-heading"><div class="entry-aside"><p class="entry-no">' + nextNo() + '</p><h2 id="family-heading">词形与词根</h2></div><div>' + (family ? '<div class="family-grid">' + family + '</div>' : '') + rootHtml + '</div></section>');
  }

  const relations = detail.relations || {};
  const relationGroups = [];
  if ((relations.synonyms || []).length) relationGroups.push({ label: '近义', items: relations.synonyms });
  if ((relations.antonyms || []).length) relationGroups.push({ label: '反义', items: relations.antonyms });
  if ((relations.lookalikes || []).length) relationGroups.push({ label: '形近', items: relations.lookalikes });
  if (relationGroups.length) {
    const relationHtml = relationGroups.map(function (group) {
      const items = group.items.map(function (item) {
        const tail = item.gloss_zh || item.pos || '';
        const href = '/app/word?word_id=' + encodeURIComponent(item.word_id);
        return '<a class="relation-item" href="' + esc(href) + '" data-word-id="' + esc(item.word_id) + '"><strong>' + esc(item.lemma || item.word_id) + '</strong><span>' + esc(tail) + '</span></a>';
      }).join('');
      return '<div class="relation-group"><p class="relation-label">' + esc(group.label) + '</p><div class="relation-items">' + items + '</div></div>';
    }).join('');
    sections.push('<section class="entry-section" aria-labelledby="relations-heading"><div class="entry-aside"><p class="entry-no">' + nextNo() + '</p><h2 id="relations-heading">近反义词</h2></div><div>' + relationHtml + '</div></section>');
  }

  const hasLearnState = stateRes.mastery && stateRes.mastery !== 'new';
  const mastery = MASTERY_LABELS[stateRes.mastery] || stateRes.mastery || '新词';
  const reviewCount = Number(stateRes.review_count || 0);
  const heading = hasLearnState ? ('已复习 ' + reviewCount + ' 次') : '还未开始学习';
  const nextAt = stateRes.next_review_at || null;
  const stamp = '<span class="stamp" aria-label="' + esc(nextAt ? ('下次复习 ' + formatMonthDayCN(nextAt)) : '尚未安排下次复习') + '"><span class="stamp-top">NEXT REVIEW</span><span class="stamp-date">' + esc(nextAt ? formatStamp(nextAt, false) : '—') + '</span><span class="stamp-sub">' + (nextAt ? '下次再见' : '还未安排') + '</span></span>';
  const rows = [
    ['复习次数', reviewCount + '<span class="unit">次</span>'],
    ['上次结果', esc(stateRes.last_result ? (RATING_LABELS[stateRes.last_result] || stateRes.last_result) : '—')],
    ['下次再见', esc(formatMonthDayCN(nextAt))],
    ['稳定度', stateRes.stability === null || stateRes.stability === undefined ? '—' : esc(Number(stateRes.stability).toFixed(1)) + '<span class="unit">天</span>'],
    ['熟悉程度', esc(mastery)]
  ];
  if (stateRes.difficulty !== null && stateRes.difficulty !== undefined) rows.push(['难度', esc(Number(stateRes.difficulty).toFixed(1))]);
  if (stateRes.total_hints) rows.push(['使用提示', esc(String(stateRes.total_hints) + ' 次')]);
  const stateRows = rows.map(function (pair) { return '<div class="state-row"><span>' + pair[0] + '</span><strong>' + pair[1] + '</strong></div>'; }).join('');
  const saveNote = savedItem ? ('<p class="word-save-note">生词本：' + esc(sourceLabel(savedItem.source)) + ' · ' + esc(formatStamp(savedItem.added_at, true)) + '</p>') : '';
  const sourceNote = '<p class="source-note"><strong>学习状态来自 SRS 服务</strong>下次复习时间以服务端记录为准。' + saveNote + '<br><a class="text-link" href="/app/notebook" data-go="notebook">回到生词本' + icon('arrow-right') + '</a></p>';

  const html = [
    '<nav class="crumbs" aria-label="词条路径"><a href="/app/notebook" data-go="notebook">生词本</a>' + icon('chevron-right') + '<span>' + esc(lemma) + '</span></nav>',
    '<header class="word-header"><div>',
    '<div class="word-title-row"><h1 class="word-lemma">' + esc(lemma) + '</h1><button class="word-speak" type="button" data-speak="' + esc(lemma) + '" aria-label="播放 ' + esc(lemma) + ' 发音">' + icon('volume') + '</button></div>',
    (phonetics.length ? '<div class="word-phon-row">' + phonetics.join('') + '</div>' : ''),
    (facts.length ? '<div class="word-facts">' + facts.join('') + '</div>' : ''),
    '</div><div class="word-actions"><button class="btn btn--primary" type="button" data-save-word="' + esc(wordId) + '" aria-pressed="' + (saved ? 'true' : 'false') + '">' + icon(saved ? 'check' : 'plus') + '<span data-save-word-label>' + (saved ? '已在生词本' : '加入生词本') + '</span></button></div></header>',
    '<div class="word-layout"><div class="word-body">' + (sections.length ? sections.join('') : '<div class="word-empty-note"><p>词库里还没有这个词的释义与例句。</p></div>') + '</div>',
    '<aside class="word-side" aria-label="你的学习印记"><section class="footprint" aria-labelledby="footprint-heading"><div class="footprint-top"><div><p class="footprint-eyebrow">你的学习印记</p><h2 id="footprint-heading">' + esc(heading) + '</h2></div>' + stamp + '</div>',
    '<div class="state-rows">' + stateRows + '</div>',
    '<p class="footprint-note">生词本只是收藏夹。收藏、查看或移除，都不会改变这个词的复习计划。</p></section>' + sourceNote + '</aside></div>'
  ].join('');
  page.innerHTML = html;
  paintProfile();
}

function setSaveButton(wordId, saved) {
  $$('[data-save-word]').filter(function (btn) { return btn.dataset.saveWord === wordId; }).forEach(function (btn) {
    btn.setAttribute('aria-pressed', saved ? 'true' : 'false');
    btn.innerHTML = icon(saved ? 'check' : 'plus') + '<span data-save-word-label>' + (saved ? '已在生词本' : '加入生词本') + '</span>';
  });
}

const saveBusy = new Set();
async function toggleSavedWord(wordId) {
  if (!wordId || saveBusy.has(wordId)) return;
  const buttons = $$('[data-save-word]').filter(function (btn) { return btn.dataset.saveWord === wordId; });
  const saved = buttons.some(function (btn) { return btn.getAttribute('aria-pressed') === 'true'; });
  if (saved) {
    const ok = await askConfirm('移出生词本', '移除后如果想再次收藏，需要重新加入。这个操作不会改变该词的复习计划。', '移出');
    if (!ok) return;
  }
  saveBusy.add(wordId);
  buttons.forEach(function (btn) { btn.disabled = true; });
  try {
    if (saved) await api('/srs/notebook/' + encodeURIComponent(wordId), { method: 'DELETE' });
    else await api('/srs/notebook/add', { method: 'POST', body: { word_id: wordId, source: 'manual' } });
    setSaveButton(wordId, !saved);
    toast(saved ? '已从生词本移除。' : '已加入生词本。它只是收藏，不会自动进入今天的学习计划。');
  } catch (err) {
    if (!(err && err.authLost)) toast(getErrorText(err), 'error');
  } finally {
    saveBusy.delete(wordId);
    buttons.forEach(function (btn) { btn.disabled = false; });
  }
}

function playSpeech(word) {
  try {
    if (!('speechSynthesis' in window)) { toast('当前浏览器没有可用的语音朗读。', 'error'); return; }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(word);
    utterance.lang = 'en-US'; utterance.rate = 0.9;
    window.speechSynthesis.speak(utterance);
  } catch (_) { toast('语音朗读暂时不可用。', 'error'); }
}
function speakWord(word) {
  const detail = currentWordDetail;
  if (detail && detail.word_id === word && detail.audio_url) {
    try {
      const audio = new Audio(detail.audio_url);
      audio.play().catch(function () { playSpeech(word); });
      return;
    } catch (_) {}
  }
  playSpeech(word);
}

/* ============================== auth screen ============================== */

let authMode = 'login';
let logoutBusy = false;
let settingsBusy = false;

function setAuthError(message) {
  const el = $('#auth-error');
  if (!el) return;
  const text = message == null ? '' : String(message);
  el.textContent = text;
  el.hidden = !text;
}
function showAuthError(message) { setAuthError(message); }

function setAuthMode(mode, keepError) {
  authMode = mode === 'register' ? 'register' : 'login';
  const isRegister = authMode === 'register';
  const title = $('#auth-form-title');
  if (title) title.innerHTML = isRegister ? '第一次来到页边，<br>从一词开始。' : '再见到你，<br>刚好。';
  const kicker = $('#screen-auth .auth-kicker');
  if (kicker) kicker.textContent = isRegister ? 'CREATE ACCOUNT' : 'WELCOME BACK';
  const sub = $('#screen-auth .auth-form-sub');
  if (sub) sub.innerHTML = isRegister ? '注册后即可保存生词本、学习计划与统计。<br>你的词、你的页边，从今天开始。' : '登录后继续今天的阅读与复习。<br>你的词、你的页边，都还在。';
  const submit = $('#authForm .auth-submit');
  if (submit) submit.innerHTML = (isRegister ? '创建账号' : '进入今天') + icon('arrow-right');
  const divider = $('#screen-auth .auth-divider span');
  if (divider) divider.textContent = isRegister ? '已经有账号？' : '新来的？';
  const register = $('#screen-auth .auth-register');
  if (register) register.innerHTML = isRegister
    ? '已经有账号？ <button class="auth-register-button" type="button" id="createAccount">回到登录</button>'
    : '第一次来到页边？ <button class="auth-register-button" type="button" id="createAccount">创建一个账号</button>';
  const legal = $('#screen-auth .auth-legal');
  if (legal) legal.innerHTML = isRegister
    ? '账号用于保存你的学习记录，并同步到登录同一账号的设备。<br>密码为 8–128 位，请不要重复使用其他网站的密码。'
    : '登录后会获取你的学习记录与生词本。<br>还没有账号？先创建一个，再回来开始学习。';
  const nickField = $('#auth-nickname-field');
  if (nickField) nickField.hidden = !isRegister;
  const nickInput = $('#auth-nickname');
  if (nickInput) nickInput.maxLength = 64;
  const password = $('#auth-password');
  if (password) {
    password.minLength = 8;
    password.placeholder = isRegister ? '至少 8 位' : '输入密码';
    password.autocomplete = isRegister ? 'new-password' : 'current-password';
  }
  const email = $('#auth-email');
  if (email) email.autocomplete = 'email';
  if (!keepError) setAuthError('');
}

function enterAuthScreen(mode, keepError) {
  setAuthMode(mode || 'login', keepError);
  showScreen('auth');
  setDocumentTitle('auth');
  setLoading(false);
}

async function onAuthSubmit(event) {
  if (event) event.preventDefault();
  if (authBusy) return;
  const emailEl = $('#auth-email');
  const passwordEl = $('#auth-password');
  const nicknameEl = $('#auth-nickname');
  const email = String((emailEl && emailEl.value) || '').trim().toLowerCase();
  const password = String((passwordEl && passwordEl.value) || '');
  const nickname = String((nicknameEl && nicknameEl.value) || '').trim();
  const isRegister = authMode === 'register';
  if (!email || !/.+@.+\..+/.test(email)) { setAuthError('请输入有效的邮箱地址。'); if (emailEl) emailEl.focus(); return; }
  if (password.length < 8) { setAuthError('密码至少需要 8 位。'); if (passwordEl) passwordEl.focus(); return; }
  if (password.length > 128) { setAuthError('密码不能超过 128 位。'); if (passwordEl) passwordEl.focus(); return; }
  if (nickname.length > 64) { setAuthError('昵称不能超过 64 个字符。'); if (nicknameEl) nicknameEl.focus(); return; }
  authBusy = true;
  const submit = $('#authForm .auth-submit');
  if (submit) submit.disabled = true;
  let ok = false;
  try {
    const body = { email: email, password: password };
    if (isRegister && nickname) body.nickname = nickname;
    const data = await api(isRegister ? '/auth/register' : '/auth/login', { method: 'POST', body: body, public: true });
    applyTokenPair(data, !!($('#auth-remember') && $('#auth-remember').checked));
    paintProfile();
    setAuthError('');
    const raw = state.returnTo;
    const target = typeof raw === 'string' && raw.indexOf('/app') === 0 && raw !== '/app/login' ? raw : '/app/today';
    state.returnTo = null;
    history.replaceState(null, '', target);
    ok = true;
  } catch (err) {
    if (!(err && err.authLost)) setAuthError(getErrorText(err));
  } finally {
    authBusy = false;
    if (submit) submit.disabled = false;
  }
  if (ok) handleRoute();
}

function syncReaderSession() {
  if (!authRecord || !authRecord.access_token) return;
  try {
    sessionStorage.setItem(READER_TOKEN_KEY, authRecord.access_token);
    const u = authRecord.user || {};
    sessionStorage.setItem(READER_USER_KEY, JSON.stringify({
      user_id: u.user_id || '',
      email: u.email || '',
      nickname: u.nickname == null ? null : u.nickname
    }));
  } catch (_) {}
}

async function openReader(uid) {
  if (!uid) return;
  try {
    if (authRecord && Number(authRecord.expires_at || 0) - Date.now() < 20000) {
      if (authRecord.refresh_token) await refreshAuth();
    }
    if (!authRecord) return;
    syncReaderSession();
    setLoading(true, '正在打开阅读器…');
    location.href = '/reader/articles/' + encodeURIComponent(uid);
  } catch (err) {
    setLoading(false);
    if (!(err && err.authLost)) toast(getErrorText(err), 'error');
  }
}

async function logout() {
  if (logoutBusy) return;
  logoutBusy = true;
  try {
    if (authRecord && authRecord.refresh_token) {
      try { await api('/auth/logout', { method: 'POST', body: { refresh_token: authRecord.refresh_token } }); } catch (_) {}
    }
  } finally {
    clearAuthRecord();
    clearReaderSession();
    state.returnTo = null;
    state.settings = null;
    state.settingsBooks = [];
    state.settingsUser = null;
    logoutBusy = false;
  }
  history.replaceState(null, '', '/app/login');
  handleRoute();
  toast('已退出登录。');
}

/* ============================== shared dialog / list helpers ============================== */

function askConfirm(title, body, confirmLabel) {
  const dlg = $('#appDialog');
  if (!dlg || typeof dlg.showModal !== 'function') return Promise.resolve(window.confirm(String(title || '请确认') + '\n' + String(body || '')));
  if (dlg.open) { try { dlg.close('cancel'); } catch (_) {} }
  setText('#appDialogTitle', title || '请确认');
  setText('#appDialogBody', body || '');
  const confirm = $('#appDialogConfirm');
  const cancel = $('#appDialogCancel');
  if (confirm) confirm.textContent = confirmLabel || '确认';
  if (cancel) cancel.textContent = '取消';
  return new Promise(function (resolve) {
    let settled = false;
    function onClose() {
      if (settled) return;
      settled = true;
      dlg.removeEventListener('close', onClose);
      resolve(dlg.returnValue === 'confirm');
    }
    dlg.addEventListener('close', onClose);
    try {
      dlg.returnValue = '';
      dlg.showModal();
    } catch (_) {
      if (!settled) {
        settled = true;
        dlg.removeEventListener('close', onClose);
        resolve(window.confirm(String(title || '请确认') + '\n' + String(body || '')));
      }
    }
  });
}

async function mapWithConcurrency(items, limit, worker) {
  const out = new Array(items.length);
  let cursor = 0;
  let failure = null;
  async function run() {
    while (!failure) {
      const index = cursor++;
      if (index >= items.length) return;
      try { out[index] = await worker(items[index], index); }
      catch (err) { failure = err; return; }
    }
  }
  const workers = [];
  const count = Math.min(Math.max(1, limit), items.length);
  for (let i = 0; i < count; i++) workers.push(run());
  await Promise.all(workers);
  if (failure) throw failure;
  return out;
}

/* ============================== notebook ============================== */

let notebookItemsCache = [];
let notebookDetailsCache = new Map();
let notebookRequestToken = 0;

async function fetchNotebookItems() {
  const all = [];
  let page = 1;
  let total = Infinity;
  while (all.length < total && page <= 200) {
    const data = await api('/srs/notebook?page=' + page + '&page_size=100');
    const items = Array.isArray(data && data.items) ? data.items : [];
    all.push.apply(all, items);
    total = data && data.total !== undefined ? Number(data.total) : all.length;
    if (!items.length) break;
    page += 1;
  }
  return all;
}

async function renderNotebook(seq) {
  const token = ++notebookRequestToken;
  const items = await fetchNotebookItems();
  if (seq !== routeSeq || token !== notebookRequestToken) return;
  const details = new Map();
  await mapWithConcurrency(items, 6, async function (item) {
    try {
      const detail = await getWordDetail(item.word_id);
      if (token === notebookRequestToken) details.set(item.word_id, detail || null);
    } catch (err) {
      if (err && err.authLost) throw err;
      if (token === notebookRequestToken) details.set(item.word_id, null);
    }
  });
  if (seq !== routeSeq || token !== notebookRequestToken) return;
  notebookItemsCache = items;
  notebookDetailsCache = details;
  renderNotebookFromState();
}

async function loadNotebookData() {
  try { await renderNotebook(routeSeq); }
  catch (err) { if (!(err && err.authLost)) toast(getErrorText(err), 'error'); }
}

function renderNotebookFromState() {
  const all = notebookItemsCache.slice().sort(function (a, b) {
    const av = String((a && a.added_at) || ''), bv = String((b && b.added_at) || '');
    return bv.localeCompare(av);
  });
  const counts = { all: all.length, reading: 0, srs: 0, manual: 0 };
  all.forEach(function (it) { if (counts[it.source] !== undefined) counts[it.source] += 1; });
  const allowed = ['all', 'reading', 'srs', 'manual'];
  if (allowed.indexOf(state.notebookFilter) < 0) state.notebookFilter = 'all';
  $$('.notebook-tab[data-filter]').forEach(function (tab) {
    const active = tab.dataset.filter === state.notebookFilter;
    tab.setAttribute('aria-selected', active ? 'true' : 'false');
    tab.tabIndex = active ? 0 : -1;
    const small = $('small[data-count]', tab);
    if (small) small.textContent = String(counts[tab.dataset.filter] || 0);
  });
  const total = $('#notebook-total');
  if (total) total.textContent = '共 ' + counts.all + ' 个词';
  const filtered = state.notebookFilter === 'all' ? all : all.filter(function (it) { return it.source === state.notebookFilter; });
  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  state.notebookPage = Math.max(1, Math.min(totalPages, Number(state.notebookPage) || 1));
  const start = (state.notebookPage - 1) * pageSize;
  const pageItems = filtered.slice(start, start + pageSize);
  const list = $('#notebook-list');
  if (list) {
    list.innerHTML = pageItems.map(function (item, i) {
      const detail = notebookDetailsCache.get(item.word_id) || null;
      const lemma = (detail && detail.lemma) || item.word_id;
      const pk = (detail && (detail.phonetic_uk || detail.phonetic_us)) || '';
      const phon = pk ? '<span class="nb-phon">/' + esc(String(pk).replace(/^\/+|\/+$/g, '')) + '/</span>' : '';
      const firstSense = detail && Array.isArray(detail.senses) ? detail.senses[0] : null;
      const gloss = firstSense ? (firstSense.zh || firstSense.en || '查看词条释义') : '查看词条释义';
      return '<article class="notebook-row" data-source="' + esc(item.source) + '" data-id="' + esc(item.word_id) + '">'
        + '<span class="nb-no">' + pad2(start + i + 1) + '</span>'
        + '<div class="nb-word"><a class="nb-lemma" href="/app/word?word_id=' + encodeURIComponent(item.word_id) + '" data-word-id="' + esc(item.word_id) + '">' + esc(lemma) + '</a>' + phon + '</div>'
        + '<p class="nb-gloss">' + esc(gloss) + '</p>'
        + '<span class="nb-source" data-source="' + esc(item.source) + '">' + esc(sourceLabel(item.source)) + '</span>'
        + '<span class="nb-added">' + esc(formatStamp(item.added_at, true)) + '</span>'
        + '<button class="icon-btn nb-remove" type="button" data-remove-id="' + esc(item.word_id) + '" aria-label="移除 ' + esc(lemma) + '">' + icon('trash') + '</button>'
        + '</article>';
    }).join('');
  }
  const empty = $('#notebook-empty');
  if (empty) {
    empty.hidden = filtered.length > 0;
    if (!filtered.length) empty.innerHTML = all.length
      ? '这个来源下还没有词。换一个来源看看。'
      : '这里还没有词。<a class="text-link" href="/app/read" data-go="read">去读一小篇</a>';
  }
  let pager = document.getElementById('notebookPagination');
  if (!pager && list && list.parentNode) {
    pager = document.createElement('div');
    pager.id = 'notebookPagination';
    pager.className = 'pager notebook-pagination';
    list.parentNode.insertBefore(pager, list.nextSibling);
  }
  if (pager) {
    pager.hidden = totalPages <= 1;
    pager.innerHTML = totalPages > 1
      ? '<button class="btn btn--outline btn--small" type="button" data-notebook-page="' + Math.max(1, state.notebookPage - 1) + '"' + (state.notebookPage <= 1 ? ' disabled' : '') + '>上一页</button>'
        + '<span class="pager-status">第 ' + state.notebookPage + ' / ' + totalPages + ' 页</span>'
        + '<button class="btn btn--outline btn--small" type="button" data-notebook-page="' + Math.min(totalPages, state.notebookPage + 1) + '"' + (state.notebookPage >= totalPages ? ' disabled' : '') + '>下一页</button>'
      : '';
  }
  const foot = $('#notebookFootCount');
  if (foot) foot.textContent = String(filtered.length);
  const footSpans = $$('.notebook-foot > span');
  if (footSpans.length > 1) footSpans[footSpans.length - 1].textContent = '移除会立即生效；生词本只是收藏，不会改变复习计划。';
}

async function removeNotebookWord(wordId) {
  if (!wordId) return;
  const detail = notebookDetailsCache.get(wordId) || null;
  const name = (detail && detail.lemma) || wordId;
  const ok = await askConfirm('移出生词本', '把「' + name + '」从生词本移除？这只会取消收藏，不会改变该词的复习计划。', '移出');
  if (!ok) return;
  try {
    await api('/srs/notebook/' + encodeURIComponent(wordId), { method: 'DELETE' });
    notebookItemsCache = notebookItemsCache.filter(function (it) { return it.word_id !== wordId; });
    notebookDetailsCache.delete(wordId);
    renderNotebookFromState();
    toast('已移出生词本。');
  } catch (err) {
    if (!(err && err.authLost)) toast(getErrorText(err), 'error');
  }
}


function bookCoverMarkup(book, index, large) {
  const variants = ['', ' book-cover--ochre', ' book-cover--slate'];
  const variant = variants[Math.abs(Number(index) || 0) % variants.length];
  const name = String(book.name || '词书');
  const title = name.length > 9 ? name.slice(0, 8) + '…' : name;
  const kicker = String(book.category || 'VOCABULARY').toUpperCase();
  return '<div class="book-cover' + (large ? ' book-cover--lg' : '') + variant + '" aria-hidden="true">'
    + '<span class="cover-kicker">' + esc(kicker) + '</span><span class="cover-rule"></span>'
    + '<span class="cover-title">' + esc(title) + '</span>'
    + '<span class="cover-foot"><span>RETAIN</span><span>' + pad2((Number(index) || 0) + 1) + '</span></span></div>';
}

function bookProgressLabel(book) {
  const learned = Number(book.learned_count || 0);
  const total = Number(book.total_count || 0);
  const pct = Math.max(0, Math.min(100, Number(book.progress) || 0));
  return {
    learned: learned,
    total: total,
    pct: pct,
    label: '<span>已学 <b>' + esc(formatCount(learned)) + '</b> / ' + esc(formatCount(total)) + ' 词</span><span class="pct">' + esc(pct) + '%</span>',
    bar: '<div class="book-progress" role="progressbar" aria-label="' + esc(book.name || '词书') + '学习进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + esc(pct) + '"><span style="width:' + esc(pct) + '%"></span></div>'
  };
}

async function renderBooks(seq) {
  const books = await api('/srs/books');
  if (seq !== routeSeq) return;
  state.settingsBooks = Array.isArray(books) ? books : [];
  const categories = [];
  state.settingsBooks.forEach(function (book) {
    const cat = book && book.category ? String(book.category) : '';
    if (cat && categories.indexOf(cat) < 0) categories.push(cat);
  });
  if (state.bookFilter !== 'all' && categories.indexOf(state.bookFilter) < 0) state.bookFilter = 'all';
  renderBooksFromState();
}

function renderBooksFromState() {
  const books = Array.isArray(state.settingsBooks) ? state.settingsBooks : [];
  const categories = [];
  books.forEach(function (book) {
    const cat = book && book.category ? String(book.category) : '';
    if (cat && categories.indexOf(cat) < 0) categories.push(cat);
  });
  const filterRow = $('#screen-books .filter-row');
  if (filterRow) {
    filterRow.innerHTML = '<button class="filter-link" type="button" data-book-filter="all" aria-pressed="' + (state.bookFilter === 'all' ? 'true' : 'false') + '">全部</button>'
      + categories.map(function (cat) {
        return '<button class="filter-link" type="button" data-book-filter="' + esc(cat) + '" aria-pressed="' + (state.bookFilter === cat ? 'true' : 'false') + '">' + esc(cat) + '</button>';
      }).join('');
  }
  const filtered = books.filter(function (book) { return state.bookFilter === 'all' || book.category === state.bookFilter; });
  setText('#books-count', filtered.length + ' 本词书');
  setText('#screen-books .page-side-note', '共 ' + books.length + ' 本词书 · ' + (state.bookFilter === 'all' ? '全部' : state.bookFilter));
  const grid = $('#books-grid');
  const note = $('#screen-books .books-note');
  if (note) note.textContent = '切换当前词书后，会从之后的学习计划开始使用新词书；已经学过的词与今天的计划都会保留。';
  if (!grid) return;
  if (!filtered.length) {
    grid.classList.add('books-grid--single');
    grid.innerHTML = '<div class="books-empty"><p>' + (books.length ? '这个分类下暂时没有词书。' : '还没有可用的词书。') + '</p>' + (state.bookFilter !== 'all' ? '<button class="filter-link" type="button" data-book-filter="all">查看全部词书</button>' : '') + '</div>';
    return;
  }
  const mainBook = filtered.filter(function (book) { return book.is_current; })[0] || filtered[0];
  const mainIndex = books.indexOf(mainBook);
  const main = bookProgressLabel(mainBook);
  const mainAction = mainBook.is_current
    ? '<button class="btn btn--outline btn--sm" type="button" disabled>当前词书</button><span class="book-badge">正在学</span>'
    : '<button class="btn btn--outline btn--sm" type="button" data-set-book="' + esc(mainBook.id) + '">设为当前词书</button>';
  const mainHtml = '<article class="book-card book-card--current" data-book="' + esc(mainBook.id) + '">'
    + bookCoverMarkup(mainBook, mainIndex, true)
    + '<div class="book-current-copy">'
    + '<p class="book-cat">' + esc(mainBook.category || '词汇词书') + (mainBook.difficulty ? ' · 难度 ' + esc(mainBook.difficulty) : '') + '</p>'
    + '<h2 class="book-title">' + esc(mainBook.name || '未命名词书') + '</h2>'
    + '<p class="book-desc">' + esc(mainBook.description || '这本词书还没有补充介绍。') + '</p>'
    + '<div class="book-progress-label">' + main.label + '</div>' + main.bar
    + '<div class="book-actions">' + mainAction + '</div></div></article>';
  const side = filtered.filter(function (book) { return book !== mainBook; });
  grid.classList.toggle('books-grid--single', side.length === 0);
  grid.innerHTML = side.length
    ? mainHtml + '<div class="books-side">' + side.map(function (book) {
      const bar = bookProgressLabel(book);
      const index = books.indexOf(book);
      return '<article class="book-card book-card--compact" data-book="' + esc(book.id) + '">'
        + bookCoverMarkup(book, index, false)
        + '<div><p class="book-cat">' + esc(book.category || '词汇词书') + (book.difficulty ? ' · 难度 ' + esc(book.difficulty) : '') + '</p>'
        + '<h3 class="book-title">' + esc(book.name || '未命名词书') + '</h3>'
        + '<p class="book-desc">' + esc(book.description || '这本词书还没有补充介绍。') + '</p>'
        + '<div class="book-progress-label">' + bar.label + '</div>' + bar.bar
        + '<div class="book-actions"><button class="btn btn--outline" type="button" data-set-book="' + esc(book.id) + '">设为当前词书</button></div></div></article>';
    }).join('') + '</div>'
    : mainHtml;
}

async function joinBook(bookId) {
  if (!bookId) return;
  const books = Array.isArray(state.settingsBooks) ? state.settingsBooks : [];
  const target = books.filter(function (book) { return book.id === bookId; })[0];
  const current = books.filter(function (book) { return book.is_current; })[0];
  if (target && target.is_current) return;
  const ok = await askConfirm('切换当前词书', '把' + (target ? '「' + (target.name || bookId) + '」' : '这本词书') + '设为当前词书？' + (current ? '当前正在学的是「' + (current.name || current.id) + '」。' : '') + '已经学过的词和今天已生成的学习计划都会保留。', '设为当前词书');
  if (!ok) return;
  try {
    await api('/srs/books/' + encodeURIComponent(bookId) + '/join', { method: 'POST' });
    const fresh = await api('/srs/books');
    state.settingsBooks = Array.isArray(fresh) ? fresh : [];
    if (state.settings) state.settings.current_book_uid = bookId;
    if (currentRoute === 'books') renderBooksFromState();
    toast('已切换当前词书。');
  } catch (err) {
    if (!(err && err.authLost)) toast(getErrorText(err), 'error');
  }
}

function progressPct(value, total) {
  const n = Number(value || 0);
  const t = Number(total || 0);
  return t > 0 ? (n / t * 100) : 0;
}

async function renderProgress(seq) {
  const results = await Promise.all([
    api('/stats/today'),
    api('/stats/learning/curve?days=30'),
    api('/srs/streak'),
    api('/users/me/settings'),
    api('/srs/today')
  ]);
  if (seq !== routeSeq) return;
  const stats = results[0] || {}, curve = results[1] || {}, streak = results[2] || {}, settings = results[3] || {}, view = results[4] || {};
  state.settings = settings;
  const timezone = stats.timezone || curve.timezone || TIMEZONE;
  const todayDate = stats.date || view.local_date || ymdToday();
  const limit = Number(settings.daily_remember_limit || view.planned_n || 20);
  setText('#screen-progress .page-side-note', '统计截至 ' + formatDateCN(todayDate) + ' · ' + timezone);
  setText('#screen-progress .folio', '07 / PROGRESS · ' + formatYmdDots(todayDate));

  const cells = $$('#screen-progress .stat-strip .stat-cell');
  const hasPlan = !!view.has_plan;
  const planned = Number(view.planned_n || 0);
  const remembered = Number(view.remembered_count || 0);
  const reviewedCount = Number(stats.reviewed_count || 0);
  const rate = stats.correct_rate;
  const hasRate = rate !== null && rate !== undefined && isFinite(Number(rate));
  const streakDays = Number(stats.streak_days !== undefined ? stats.streak_days : (streak.current || 0));
  const longest = Number(streak.longest || 0);
  const activeToday = !!streak.active_today;
  if (cells[0]) cells[0].innerHTML = '<div class="stat-label">今日新学</div><div class="stat-value">' + esc(formatCount(stats.new_learned)) + '<small>词</small></div><p class="stat-note">每日记住上限 <b>' + esc(limit) + ' 词</b></p>';
  if (cells[1]) cells[1].innerHTML = '<div class="stat-label">今日复习</div><div class="stat-value">' + esc(formatCount(reviewedCount)) + '<small>词</small></div><p class="stat-note">' + (hasPlan ? '今日已记住 <b>' + esc(remembered) + ' / ' + esc(planned) + ' 词</b>' : '今日计划尚未生成') + '</p>';
  if (cells[2]) cells[2].innerHTML = '<div class="stat-label">正确率</div><div class="stat-value">' + (hasRate ? esc((Number(rate) * 100).toFixed(1)) + '<small>%</small>' : '—') + '</div><p class="stat-note">' + (hasRate ? '今日已提交复习中，非「重来」的占比' : '今天还没有有效复习') + '</p>';
  if (cells[3]) cells[3].innerHTML = '<div class="stat-label">连续学习</div><div class="stat-value">' + esc(formatCount(streakDays)) + '<small>天</small></div><p class="stat-note">最长 <b>' + esc(longest) + ' 天</b> · ' + (activeToday ? '今天已学习' : '今天还未学习') + '</p>';

  const points = Array.isArray(curve.points) ? curve.points : [];
  let maxTotal = 0;
  points.forEach(function (p) { maxTotal = Math.max(maxTotal, Number(p.new_learned || 0) + Number(p.reviewed_count || 0)); });
  const top = Math.max(4, Math.ceil(maxTotal / 4) * 4);
  const yEl = $('#screen-progress .chart-y');
  if (yEl) yEl.innerHTML = [4, 3, 2, 1, 0].map(function (i) { return '<span>' + esc(Math.round(top * i / 4)) + '</span>'; }).join('');
  const bars = $('#screen-progress .chart-bars');
  if (bars) {
    bars.innerHTML = points.map(function (p) {
      const n = Number(p.new_learned || 0), r = Number(p.reviewed_count || 0);
      const nPct = Math.max(0, Math.min(100, n / top * 100));
      const rPct = Math.max(0, Math.min(100, r / top * 100));
      const label = formatDateCN(p.date) + '：新学 ' + n + ' 词，复习 ' + r + ' 词';
      return '<div class="chart-day" role="img" aria-label="' + esc(label) + '"><span class="chart-bar chart-bar--new" style="height:' + nPct.toFixed(2) + '%"></span><span class="chart-bar chart-bar--review" style="height:' + rPct.toFixed(2) + '%"></span></div>';
    }).join('');
  }
  const xEl = $('#screen-progress .chart-x');
  if (xEl) {
    const indexes = points.length ? [0, Math.round((points.length - 1) / 3), Math.round(2 * (points.length - 1) / 3), points.length - 1] : [];
    xEl.innerHTML = indexes.map(function (i) { return '<span>' + esc(formatYmdDots(points[i] && points[i].date)) + '</span>'; }).join('');
  }
  setText('#screen-progress .activity-panel .panel-sub', '过去 30 天的新学与复习记录，来自学习数据。');
  setText('#screen-progress .panel-range', curve.from && curve.to ? formatYmdDots(curve.from) + ' – ' + formatYmdDots(curve.to) : '近 30 天');
  setText('#screen-progress .chart-footnote', curve.to ? '柱高相加为当天学习词次 · 截至 ' + formatYmdDots(curve.to) : '柱高相加为当天学习词次');

  const dist = curve.mastery_distribution || {};
  const keys = ['learning', 'familiar', 'mastered', 'unknown'];
  const names = { learning: '学习中', familiar: '熟悉', mastered: '已掌握', unknown: '未知' };
  const total = Number(dist.total || 0);
  const segHtml = keys.map(function (key) { return '<i class="mastery-seg--' + key + '" style="width:' + progressPct(dist[key], total).toFixed(1) + '%"></i>'; }).join('');
  const barEl = $('#screen-progress .mastery-bar');
  if (barEl) {
    barEl.innerHTML = segHtml;
    barEl.setAttribute('aria-label', '掌握度分布：' + keys.map(function (key) { return names[key] + ' ' + Number(dist[key] || 0) + ' 词 ' + progressPct(dist[key], total).toFixed(1) + '%'; }).join('，'));
  }
  const listEl = $('#screen-progress .mastery-list');
  if (listEl) {
    listEl.innerHTML = keys.map(function (key) {
      return '<div class="mastery-row"><span class="mastery-mark mastery-seg--' + key + '" aria-hidden="true"></span><span class="mname">' + names[key] + '</span><span class="mcount">' + esc(Number(dist[key] || 0)) + '</span><span class="mpct">' + progressPct(dist[key], total).toFixed(1) + '%</span></div>';
    }).join('');
  }
  const masteryTotal = $('#screen-progress .mastery-total strong');
  if (masteryTotal) masteryTotal.textContent = formatCount(total);
  setText('#screen-progress .mastery-panel .panel-sub', total ? '共 ' + formatCount(total) + ' 个词的掌握度分布' : '还没有掌握度记录');
  setText('#screen-progress .progress-footnote span', '新学按当天首次学习的词数计（包含评「重来」）；复习按已提交的复习次数计。正确率只统计已经提交的复习，还没有记录时显示为 —。');
}


let settingsBaseline = null;
let settingsDraft = null;
let settingsError = '';

function settingsEditableSnapshot(source) {
  const s = source || {};
  return {
    daily_remember_limit: Math.max(5, Math.min(50, Number(s.daily_remember_limit || 20))),
    auto_popup_discern: !!s.auto_popup_discern,
    hint_enabled: !!s.hint_enabled
  };
}

function changedSettingsFields() {
  if (!settingsDraft || !settingsBaseline) return {};
  const patch = {};
  ['daily_remember_limit', 'auto_popup_discern', 'hint_enabled'].forEach(function (key) {
    if (settingsDraft[key] !== settingsBaseline[key]) patch[key] = settingsDraft[key];
  });
  return patch;
}

function paintSettingsBook() {
  const holder = $('#screen-settings .aside-book');
  if (!holder) return;
  const books = Array.isArray(state.settingsBooks) ? state.settingsBooks : [];
  const current = books.filter(function (book) { return book.is_current; })[0] || null;
  if (!current) {
    holder.innerHTML = '<div><div class="aside-book-title">尚未选择词书</div><p class="aside-book-meta">选择一本词书，开始安排每天要记住的词。</p><a class="text-link" href="/app/books" data-go="books">选择词书 ' + icon('arrow-right') + '</a></div>';
    return;
  }
  const pct = Math.max(0, Math.min(100, Number(current.progress) || 0));
  const index = books.indexOf(current);
  holder.innerHTML = bookCoverMarkup(current, index, false)
    + '<div><div class="aside-book-title">' + esc(current.name || '当前词书') + '</div>'
    + '<div class="aside-book-meta">' + esc(formatCount(current.learned_count || 0)) + ' / ' + esc(formatCount(current.total_count || 0)) + ' 词 · ' + esc(pct) + '%</div>'
    + '<div class="progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + esc(pct) + '" aria-label="' + esc(current.name || '当前词书') + '学习进度"><span style="width:' + esc(pct) + '%"></span></div>'
    + '<a class="text-link" href="/app/books" data-go="books">管理我的词书 ' + icon('arrow-right') + '</a></div>';
}

function paintSettingsStatus() {
  const stateEl = $('#saveState');
  const textEl = $('#saveStateText');
  const saveBtn = $('#saveSettings');
  if (!stateEl || !textEl || !saveBtn) return;
  const dirty = Object.keys(changedSettingsFields()).length > 0;
  let stateName = 'clean';
  let copy = '设置已保存';
  if (settingsBusy) { stateName = 'saving'; copy = '正在保存…'; }
  else if (settingsError) { stateName = 'error'; copy = settingsError; }
  else if (dirty) { stateName = 'dirty'; copy = '有未保存的更改'; }
  stateEl.dataset.state = stateName;
  stateEl.classList.toggle('is-dirty', dirty);
  textEl.textContent = copy;
  const box = $('#screen-settings .save-box');
  if (box) box.setAttribute('aria-busy', settingsBusy ? 'true' : 'false');
  saveBtn.disabled = !dirty || !!settingsBusy;
  saveBtn.textContent = settingsBusy ? '正在保存…' : '保存设置';
}

function paintSettingsDraft() {
  if (!settingsDraft) return;
  const slider = $('#dailyNewWords');
  const count = $('#newWordCount');
  const value = Number(settingsDraft.daily_remember_limit);
  if (slider) {
    slider.min = '5'; slider.max = '50'; slider.step = '1'; slider.value = String(value);
    slider.style.setProperty('--range-fill', ((value - 5) / 45 * 100).toFixed(2) + '%');
  }
  if (count) count.textContent = String(value);
  $$('#screen-settings .quick-presets button[data-range-value]').forEach(function (btn) {
    btn.setAttribute('aria-pressed', Number(btn.dataset.rangeValue) === value ? 'true' : 'false');
  });
  const auto = $('#autoPopupSwitch'), hint = $('#studyHintSwitch');
  if (auto) auto.setAttribute('aria-checked', settingsDraft.auto_popup_discern ? 'true' : 'false');
  if (hint) hint.setAttribute('aria-checked', settingsDraft.hint_enabled ? 'true' : 'false');
  paintSettingsStatus();
}

async function renderSettings(seq) {
  const mePromise = api('/auth/me').catch(function (err) {
    if (err && err.authLost) throw err;
    return null;
  });
  const results = await Promise.all([
    api('/users/me/settings'),
    api('/users/me/fsrs-model-status'),
    api('/srs/books'),
    mePromise
  ]);
  if (seq !== routeSeq) return;
  const settings = results[0] || {};
  const modelStatus = results[1] || {};
  const books = results[2] || [];
  const me = results[3] || (authRecord && authRecord.user) || {};
  state.settings = settings;
  state.settingsBooks = Array.isArray(books) ? books : [];
  state.settingsUser = me;
  settingsBaseline = settingsEditableSnapshot(settings);
  settingsDraft = settingsEditableSnapshot(settings);
  settingsError = '';

  setText('#screen-settings .page-side-note', '新的设置从下一次生成今日计划时生效');
  setText('#newWordsLabel', '今日记住上限');
  setText('#newWordsDesc', '每天最多记住多少个词（5–50）。改动从下一次生成今日计划时生效，今天已生成的计划不会被改写。');
  setText('#autoPopupLabel', '辨析自动弹出');
  const autoCopy = $('#autoPopupLabel') && $('#autoPopupLabel').closest('.toggle-copy');
  if (autoCopy) { const d = autoCopy.querySelector('.setting-desc'); if (d) d.textContent = '是否在阅读时自动弹出词义辨析。这个开关会跟随你的账号保存。'; }
  setText('#studyHintLabel', '学习提示');
  const hintCopy = $('#studyHintLabel') && $('#studyHintLabel').closest('.toggle-copy');
  if (hintCopy) { const d = hintCopy.querySelector('.setting-desc'); if (d) d.textContent = '是否允许在学习时使用提示。提示内容尚未开放，这里会保存你的偏好。'; }
  setText('#saveHint', '改动后按钮会亮起。保存时只写入改过的设置。');
  setText('#screen-settings .settings-aside-note', '设置会保存到你的账号并同步到登录设备。今日记住上限只影响之后生成的计划，不会改写今天已经生成的计划。');

  const email = me.email || (authRecord && authRecord.user && authRecord.user.email) || '';
  setText('#accountEmail', email || '—');
  const emailSmall = $('#screen-settings .account-email small');
  if (emailSmall) emailSmall.textContent = '登录邮箱';
  const fineprints = $$('#screen-settings .settings-fineprint');
  if (fineprints[0]) fineprints[0].textContent = '当前为通用记忆模型。个人模型仍在准备中，训练状态只作展示，不会自动切换。';
  if (fineprints[1]) fineprints[1].textContent = '其他设备登录同一账号后会看到这些设置。每日记住上限从下一次生成计划时生效。';

  const modelKind = modelStatus.model_kind || settings.fsrs_model_kind || 'universal';
  const training = modelStatus.training || {};
  const trainStatus = String(training.status || 'not_started');
  const trainLabel = ({ not_started: '还没有开始训练', training: '正在训练', completed: '训练完成', ready: '训练完成', failed: '训练失败' })[trainStatus] || trainStatus;
  const rows = $$('#screen-settings .model-row');
  if (rows[0]) {
    setText('.model-name', modelKind === 'personalized' ? '个人模型' : '通用模型', rows[0]);
    setText('.model-meta', modelKind + ' · 当前模型档位', rows[0]);
    const st = $('.model-status', rows[0]);
    if (st) { st.className = 'model-status model-status--on'; st.textContent = '使用中'; }
  }
  if (rows[1]) {
    setText('.model-name', '个人训练', rows[1]);
    setText('.model-meta', 'training · ' + trainLabel, rows[1]);
    const st = $('.model-status', rows[1]);
    if (st) { st.className = 'model-status'; st.textContent = trainStatus === 'training' ? '训练中' : '暂未开放'; }
  }
  paintSettingsBook();
  paintSettingsDraft();
}

function applySettingsPreset(value) {
  if (!settingsDraft) return;
  const n = Math.max(5, Math.min(50, Math.round(Number(value) || 20)));
  settingsDraft.daily_remember_limit = n;
  settingsError = '';
  paintSettingsDraft();
}

async function saveSettings() {
  if (settingsBusy || !settingsDraft) return;
  const patch = changedSettingsFields();
  if (!Object.keys(patch).length) return;
  settingsBusy = true;
  settingsError = '';
  paintSettingsStatus();
  let saved = null;
  try {
    saved = await api('/users/me/settings', { method: 'PUT', body: patch });
    let fresh = null;
    try { fresh = await api('/users/me/settings'); }
    catch (err) { if (err && err.authLost) throw err; }
    state.settings = fresh || saved || state.settings;
    settingsBaseline = settingsEditableSnapshot(state.settings || saved);
    settingsDraft = settingsEditableSnapshot(state.settings || saved);
    if (currentRoute === 'settings') { paintSettingsBook(); }
    toast('设置已保存。');
  } catch (err) {
    if (err && err.authLost) return;
    settingsError = getErrorText(err);
    toast(settingsError, 'error');
  } finally {
    settingsBusy = false;
    if (currentRoute === 'settings') paintSettingsDraft();
  }
}

function toggleSettingsSwitch(key) {
  if (!settingsDraft) return;
  settingsDraft[key] = !settingsDraft[key];
  settingsError = '';
  paintSettingsDraft();
}

async function confirmAndLogout() {
  if (logoutBusy) return;
  const ok = await askConfirm('退出登录', '确定要退出当前账号吗？退出后需要重新登录，学习记录仍会保存在账号里。', '退出登录');
  if (ok) await logout();
}

let studyState = null;
let studySession = 0;

const STUDY_RATING_LABELS = { again: '重来', hard: '困难', good: '良好', easy: '简单' };
const STUDY_STAGE_COPY = {
  learn: {
    kind: 'LEARN · 先认识',
    note: '新词学习 · 先认识，再回忆',
    aria: '新词学习卡',
    prompt: '先读一遍词义和例句。<br>接下来，去第一次回忆。',
    answerHint: '读完后，点击下方按钮进入第一次回忆。',
    footnote: '学习阶段只做认识，不计入复习评分。完成后会马上进入第一次回忆。',
    quizPrompt: '这个词是什么意思？<br>读一遍单词，从四个中文释义里选一个。',
    quizAnsweredPrompt: '再看一遍释义和例句，把答案和这个词连起来。',
    quizAnswerHint: '读完释义和例句，再点击下方按钮进入第一次回忆。',
    quizFootnote: '四选一只帮助认识新词，不计分。核对答案后，会马上进入第一次回忆。'
  },
  review: {
    kind: 'REVIEW · 到期复习',
    note: '到期复习 · 凭记忆作答',
    aria: '复习词卡',
    prompt: '先在心里想一想，它是什么意思。<br>想不起来也没关系，诚实比记忆重要。',
    answerHint: '看完释义后，按第一反应给这次回忆评分。',
    footnote: '提交评分后会记入今天的学习记录；「重来」会把词放回本轮队尾。'
  },
  first_recall: {
    kind: 'FIRST RECALL · 第一次回忆',
    note: '新词回忆 · 第一次凭记忆作答',
    aria: '新词回忆卡',
    prompt: '刚才见过这个词，还记得它的意思吗？<br>先在心里回想，再看释义。',
    answerHint: '看完释义后，按第一反应给这次回忆评分。',
    footnote: '第一次回忆只有三档：重来、困难、良好。提交后会由服务端安排下一次复习。'
  }
};

function studyStageCopy(stage) {
  return STUDY_STAGE_COPY[stage] || STUDY_STAGE_COPY.review;
}
function studyRatingsFor(stage) {
  return stage === 'first_recall' ? ['again', 'hard', 'good'] : ['again', 'hard', 'good', 'easy'];
}
function studyRatingNote(stage, rating) {
  if (rating === 'again') return stage === 'first_recall' ? '这次没想起来' : '几乎想不起来';
  if (rating === 'hard') return '想起来很费力';
  if (rating === 'good') return stage === 'first_recall' ? '想起来了' : '像刚见过一样';
  return '脱口而出';
}
function studyFirstExample(detail) {
  var ex = (detail && detail.examples) || {};
  var items = [];
  if (ex.by_sense && typeof ex.by_sense === 'object') {
    Object.keys(ex.by_sense).forEach(function (key) {
      var list = ex.by_sense[key];
      if (Array.isArray(list)) list.forEach(function (it) { items.push(it); });
    });
  }
  if (Array.isArray(ex.word_level)) ex.word_level.forEach(function (it) { items.push(it); });
  for (var i = 0; i < items.length; i++) {
    if (items[i] && items[i].sentence_en) return items[i];
  }
  return null;
}
function studyGlossText(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
}
function studyGlossKey(value) {
  return studyGlossText(value).toLowerCase().replace(/[\s，,。.；;、/|（）()\[\]【】—–-]/g, '');
}
function studyQuizSeed(value) {
  var hash = 2166136261;
  var text = String(value || '');
  for (var i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
function studyQuizShuffle(items, seed) {
  var out = items.slice();
  var state = (seed >>> 0) || 1;
  for (var i = out.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    var j = state % (i + 1);
    var item = out[i]; out[i] = out[j]; out[j] = item;
  }
  return out;
}
async function studyGlossQuiz(detail) {
  var senses = detail && Array.isArray(detail.senses) ? detail.senses : [];
  var sense = senses[0] || null;
  var correct = sense ? studyGlossText(sense.zh) : '';
  if (!correct || correct.length > 80) return null;
  var lemma = String(detail.lemma || '').trim().toLowerCase();
  var letters = lemma.match(/^[a-z]+/);
  if (!letters) return null;
  var ownWordId = String(detail.word_id || '');
  var ownKeys = {};
  ownKeys[studyGlossKey(correct)] = true;
  senses.forEach(function (item) { var key = studyGlossKey(item && item.zh); if (key) ownKeys[key] = true; });
  var ownKeyList = Object.keys(ownKeys).filter(function (key) { return key.length >= 2; });
  var prefixes = [];
  function addPrefix(value) { if (value && prefixes.indexOf(value) < 0) prefixes.push(value); }
  addPrefix(letters[0].slice(0, 2));
  addPrefix(letters[0].slice(0, 1));
  'abcdefghijklmnopqrstuvwxyz'.split('').forEach(addPrefix);
  var candidates = [];
  var seenIds = {}; if (ownWordId) seenIds[ownWordId] = true;
  var seenGloss = {};
  for (var p = 0; p < prefixes.length && candidates.length < 24; p++) {
    var data;
    try {
      data = await api('/words/search?q=' + encodeURIComponent(prefixes[p]) + '&page=1&page_size=100');
    } catch (err) {
      if (err && err.authLost) throw err;
      break;
    }
    var items = data && Array.isArray(data.items) ? data.items : [];
    for (var i = 0; i < items.length; i++) {
      var item = items[i] || {};
      var id = String(item.word_id || '');
      var otherLemma = String(item.lemma || '').trim().toLowerCase();
      var gloss = studyGlossText(item.gloss_zh);
      var key = studyGlossKey(gloss);
      if (!gloss || gloss.length > 60 || !key || ownKeys[key] || seenGloss[key]) continue;
      if ((id && seenIds[id]) || otherLemma === lemma) continue;
      var ambiguous = ownKeyList.some(function (own) { return key.indexOf(own) >= 0 || own.indexOf(key) >= 0; });
      if (ambiguous) continue;
      if (id) seenIds[id] = true;
      seenGloss[key] = true;
      candidates.push(gloss);
      if (candidates.length >= 24) break;
    }
  }
  if (candidates.length < 3) return null;
  var seed = studyQuizSeed(lemma + '|' + correct);
  var picked = studyQuizShuffle(candidates, seed).slice(0, 3);
  var options = studyQuizShuffle([correct].concat(picked), seed ^ 2654435761);
  return { options: options, correctIndex: options.indexOf(correct) };
}
function resetStudyQuiz(st) {
  st.quiz = null;
  st.quizChoice = null;
  st.quizLoading = false;
  st.quizFailed = false;
}
function prepareStudyQuiz(st) {
  resetStudyQuiz(st);
  var head = st.view.current_head || {};
  if (head.stage !== 'learn' || !st.word) return;
  st.quizLoading = true;
  var epoch = st.epoch, wordId = head.word_id;
  studyGlossQuiz(st.word).then(function (quiz) {
    if (studyState !== st || st.epoch !== epoch || st.phase !== 'card') return;
    var nowHead = st.view.current_head || {};
    if (nowHead.stage !== 'learn' || nowHead.word_id !== wordId) return;
    st.quizLoading = false;
    if (quiz) st.quiz = quiz; else st.quizFailed = true;
    renderStudy();
  }).catch(function (err) {
    if (studyState !== st || st.epoch !== epoch || st.phase !== 'card') return;
    if (err && err.authLost) return;
    st.quizLoading = false;
    st.quizFailed = true;
    renderStudy();
  });
}
function studyTopMarkup(view, allowSkip) {
  var planned = Math.max(0, Number(view.planned_n) || 0);
  var remembered = Math.max(0, Number(view.remembered_count) || 0);
  var pct = planned > 0 ? Math.min(100, Math.round(remembered / planned * 100)) : (view.closed ? 100 : 0);
  return [
    '<div class="study-top">',
    '<a class="back-link" href="/app/today" data-go="today">' + icon('arrow-left') + '回到今天</a>',
    '<span class="study-progress-text"><b>' + remembered + '</b> / ' + planned + ' 已记住</span>',
    allowSkip ? '<button class="study-skip" type="button" data-go="today">稍后再学</button>' : '<span class="study-skip" aria-hidden="true"></span>',
    '</div>',
    '<div class="study-progress" role="progressbar" aria-label="今日学习进度，已记住 ' + remembered + ' / ' + planned + '" aria-valuemin="0" aria-valuemax="' + Math.max(1, planned) + '" aria-valuenow="' + remembered + '"><span style="width:' + pct + '%"></span></div>'
  ].join('');
}
function studyCardMarkup(st) {
  var view = st.view;
  var head = view.current_head || {};
  var stage = head.stage || '';
  var meta = studyStageCopy(stage);
  var isLearn = stage === 'learn';
  var quizMode = isLearn && !st.quizFailed && (st.quizLoading || !!st.quiz);
  var quiz = quizMode && st.quiz ? st.quiz : null;
  var quizChoice = quiz && typeof st.quizChoice === 'number' && st.quizChoice >= 0 && st.quizChoice < quiz.options.length ? st.quizChoice : null;
  var quizAnswered = quizChoice !== null;
  var revealed = isLearn ? (!quizMode || quizAnswered) : !!st.revealed;
  var detail = st.word || {};
  var lemma = detail.lemma || head.word_id || '';
  var senses = Array.isArray(detail.senses) ? detail.senses : [];
  var sense = senses[0] || null;
  var gloss = sense
    ? ((sense.pos ? '<span class="pos">' + esc(sense.pos) + '</span> ' : '') + esc(sense.zh || sense.en || '暂无释义'))
    : esc('释义暂未收录');
  var phon = detail.phonetic_uk || detail.phonetic_us || '';
  var example = studyFirstExample(detail);
  var prompt = quizMode ? (quizAnswered ? meta.quizAnsweredPrompt : meta.quizPrompt) : meta.prompt;
  var html = [];
  html.push(studyTopMarkup(view, true));
  html.push('<article class="study-card" aria-label="' + meta.aria + '" aria-busy="' + (st.busy ? 'true' : 'false') + '">');
  html.push('<header class="study-meta"><p class="study-kind">' + meta.kind + '</p><span class="study-meta-note">' + meta.note + '</span></header>');
  html.push('<div class="study-body' + (quizMode ? ' study-body--quiz' : '') + '">');
  html.push('<div class="study-word' + (String(lemma).length > 14 ? ' study-word--long' : '') + '">');
  html.push('<h1>' + esc(lemma) + '</h1>');
  html.push('<div class="study-phon">');
  if (sense && sense.pos && (!quizMode || quizAnswered)) html.push('<span class="pos">' + esc(sense.pos) + '</span>');
  if (phon) html.push('<span>' + esc(phon) + '</span>');
  html.push('<button class="audio-btn" type="button" data-speak="' + esc(lemma) + '" aria-label="播放 ' + esc(lemma) + ' 发音">' + icon('volume') + '</button>');
  html.push('</div>');
  html.push('<p class="study-prompt">' + prompt + '</p>');
  html.push('</div>');
  if (quizMode && !quizAnswered) {
    html.push('<div class="study-answer study-answer--quiz">');
    html.push('<p class="answer-label">QUIZ · 四选一</p>');
    if (!quiz) {
      html.push('<div class="study-quiz-loading" role="status"><span class="loading-dot" aria-hidden="true"></span><span>正在准备四个释义选项…</span></div>');
    } else {
      html.push('<div class="study-quiz-options" role="group" aria-label="选择这个词的中文释义">');
      quiz.options.forEach(function (option, index) {
        html.push('<button class="study-quiz-option" type="button" data-study-quiz-option="' + index + '"'+ (st.busy ? ' disabled' : '') + '><span class="study-quiz-letter" aria-hidden="true">' + String.fromCharCode(65 + index) + '</span><span class="study-quiz-gloss">' + esc(option) + '</span></button>');
      });
      html.push('</div>');
      html.push('<p class="study-quiz-note">四选一只帮助认识新词，不计分。选完会显示释义和例句。</p>');
    }
    html.push('</div>');
  } else {
    html.push('<div class="study-answer' + (quizMode ? ' study-answer--quiz' : '') + '"' + (revealed ? '' : ' hidden') + '>');
    if (quizMode) {
      html.push('<p class="answer-label">QUIZ · 四选一</p>');
      html.push('<div class="study-quiz-options study-quiz-options--review" role="group" aria-label="你的选择与正确答案">');
      quiz.options.forEach(function (option, index) {
        var stateClass = '';
        var mark = '';
        if (index === quiz.correctIndex) { stateClass += ' is-correct'; mark = '正确答案'; }
        if (index === quizChoice) { stateClass += ' is-chosen'; mark = index === quiz.correctIndex ? '你的选择 · 正确' : '你的选择'; }
        html.push('<button class="study-quiz-option' + stateClass + '" type="button" disabled aria-pressed="' + (index === quizChoice ? 'true' : 'false') + '" data-study-quiz-option="' + index + '"><span class="study-quiz-letter" aria-hidden="true">' + String.fromCharCode(65 + index) + '</span><span class="study-quiz-gloss">' + esc(option) + '</span><span class="study-quiz-mark">' + mark + '</span></button>');
      });
      html.push('</div>');
      var quizCorrect = quizChoice === quiz.correctIndex;
      var quizCorrectText = quiz.options[quiz.correctIndex] || '';
      html.push('<p class="study-quiz-feedback' + (quizCorrect ? ' is-correct' : ' is-wrong') + '" tabindex="-1" role="status">' + (quizCorrect ? '答对了。' : '没选对，正确答案是「' + esc(quizCorrectText) + '」。') + '再看一遍释义和例句，然后去第一次回忆。</p>');
    }
    html.push('<div class="study-answer-reveal">');
    html.push('<p class="answer-label">MEANING · 释义</p>');
    html.push('<p class="study-gloss">' + gloss + '</p>');
    if (example) {
      html.push('<div class="study-example"><p>' + markOccurrences(example.sentence_en, lemma) + '</p>');
      if (example.sentence_zh) html.push('<small>' + esc(example.sentence_zh) + '</small>');
      html.push('</div>');
    }
    html.push('<p class="reveal-hint">' + (quizMode ? meta.quizAnswerHint : meta.answerHint) + '</p>');
    html.push('</div>');
    html.push('</div>');
  }
  html.push('</div>');
  if (st.error) html.push('<p class="study-form-hint study-error" role="alert">' + esc(st.error) + '</p>');
  if (quizMode && !quizAnswered) {
    var quizStatus = quiz ? '从四个释义里选一个。选完后可以核对释义和例句，再去第一次回忆。' : '正在准备四个释义选项…';
    html.push('<div class="study-submit-row"><p class="selection-status" aria-live="polite">' + quizStatus + '</p></div>');
  } else if (!revealed) {
    html.push('<div class="study-reveal-row"><button class="btn btn--primary study-reveal" type="button" data-study-action="reveal">显示释义</button><span class="study-reveal-hint">先在心里回想片刻，再看答案。</span></div>');
  } else if (isLearn) {
    var learnStatus = quizMode
      ? (quizChoice === quiz.correctIndex ? '答对了，读一遍释义和例句，再去第一次回忆。' : '没关系，读一遍正确答案和例句，再去第一次回忆。')
      : '先读一遍释义和例句，再去回忆。';
    html.push('<div class="study-submit-row"><p class="selection-status">' + learnStatus + '</p><button class="btn btn--primary study-submit" type="button" data-study-action="learn-complete"' + (st.busy ? ' disabled' : '') + '>' + (st.busy ? '正在记录…' : '学完了，开始回忆') + '</button></div>');
  } else {
    var locked = st.busy || !!st.pending;
    var choices = studyRatingsFor(stage);
    html.push('<div class="rating-zone">');
    html.push('<div class="rating-head"><h2>' + (stage === 'first_recall' ? '第一次回忆，还记得多少？' : '这一次，还记得多少？') + '</h2><span>按第一反应选择 · 提交后不可撤销</span></div>');
    html.push('<div class="rating-grid' + (stage === 'first_recall' ? ' rating-grid--three' : '') + '" role="group" aria-label="选择这次学习的评分">');
    choices.forEach(function (rating) {
      var pressed = st.selected === rating;
      html.push('<button class="rating" type="button" data-rating="' + rating + '" aria-pressed="' + (pressed ? 'true' : 'false') + '"' + (locked ? ' disabled' : '') + '><strong>' + STUDY_RATING_LABELS[rating] + '</strong><small>' + studyRatingNote(stage, rating) + '</small></button>');
    });
    html.push('</div>');
    html.push('<p class="rating-fineprint">' + (stage === 'first_recall' ? '<strong>这是第一次回忆。</strong>按真实感受选择；「重来」也会被记录，但今天不再记为记住。' : '<strong>提交后才会生效。</strong>「重来」会把词放回本轮队尾；其他评分会记录下来。') + '</p>');
    var statusText = st.busy ? '正在提交，请稍候…' : (st.selected ? ('已选择「' + STUDY_RATING_LABELS[st.selected] + '」，点击提交后生效。') : '先按第一反应选择，再提交。');
    var submitLabel = st.busy ? '正在提交…' : (st.pending ? '重试提交' : '提交评分');
    html.push('<div class="study-submit-row"><p class="selection-status" id="studySelectionStatus" aria-live="polite">' + esc(statusText) + '</p><button class="btn btn--primary study-submit" type="button" data-study-action="submit"' + (st.busy || !st.selected ? ' disabled' : '') + '>' + submitLabel + '</button></div>');
    html.push('</div>');
  }
  html.push('</article>');
  html.push('<p class="study-footnote">' + (quizMode ? meta.quizFootnote : meta.footnote) + '</p>');
  return html.join('');
}
function studyResultMarkup(st) {
  var view = st.view;
  var r = st.lastResult || {};
  var hasNext = !view.closed && !!view.current_head;
  var html = [];
  html.push(studyTopMarkup(view, true));
  html.push('<section class="study-result" tabindex="-1" role="status" aria-label="本次学习结果">');
  html.push('<p class="result-eyebrow">RECORDED · 已记录</p>');
  html.push('<h1 class="result-word">' + esc(r.lemma || '') + '</h1>');
  html.push('<div class="result-rating"><span>本次评分</span><strong>' + esc(r.ratingLabel || '') + '</strong>');
  if (r.nextAt) html.push('<span class="result-next">下次复习 · ' + esc(formatMonthDayCN(r.nextAt)) + '</span>');
  html.push('</div>');
  html.push('<p class="result-message">' + esc(r.message || '已记录。') + '</p>');
  html.push('<div class="result-actions"><button class="btn btn--primary" type="button" data-study-action="continue"' + (st.busy ? ' disabled' : '') + '>' + (st.busy ? '正在加载…' : (hasNext ? '继续学习' : '查看今日小结')) + '</button><a class="btn btn--outline" href="/app/today" data-go="today">回到今天</a></div>');
  html.push('<p class="result-note">' + esc(r.note || '评分已保存。') + '</p>');
  html.push('</section>');
  return html.join('');
}
function studyCompleteMarkup(view) {
  var planned = Math.max(0, Number(view.planned_n) || 0);
  var remembered = Math.max(0, Number(view.remembered_count) || 0);
  var isZero = planned === 0 && !Number(view.initial_review_count) && !Number(view.initial_new_count);
  var achieved = planned > 0 && remembered >= planned;
  var title = isZero ? '今天没有待学习的词。' : (achieved ? '今日目标达成。' : '今天的学习队列走完了。');
  var copy;
  if (isZero) copy = '今天的计划里没有新词，也没有到期复习。可以去词书或设置里看看接下来的安排。';
  else if (achieved) copy = '今天计划里的 ' + planned + ' 个词都过了一遍，已记住 ' + remembered + ' 个。';
  else copy = '今天的学习队列已经走完，已记住 ' + remembered + ' / ' + planned + ' 个词。';
  return [
    studyTopMarkup(view, false),
    '<section class="study-complete" tabindex="-1" aria-labelledby="studyCompleteTitle">',
    '<p class="result-eyebrow">TODAY COMPLETE · 今日学习</p>',
    '<h1 class="study-complete-title" id="studyCompleteTitle">' + title + '</h1>',
    '<p class="study-complete-copy">' + copy + ' <br>新学 ' + Number(view.initial_new_count || 0) + ' 个 · 到期复习 ' + Number(view.initial_review_count || 0) + ' 个。</p>',
    '<div class="result-actions"><a class="btn btn--primary" href="/app/today" data-go="today">回到今天</a><a class="btn btn--outline" href="/app/progress" data-go="progress">查看学习进度</a></div>',
    '<p class="result-note">统计日期：' + esc(view.local_date || '') + ' · 时区：' + esc(view.timezone || '') + '。每次提交都已保存到账号。</p>',
    '</section>'
  ].join('');
}
function studyErrorMarkup(st) {
  return [
    studyTopMarkup(st.view, true),
    '<section class="study-complete" role="alert" tabindex="-1" aria-labelledby="studyErrorTitle">',
    '<p class="result-eyebrow">STUDY · 暂时中断</p>',
    '<h1 class="study-complete-title" id="studyErrorTitle">下一个词还没有加载出来</h1>',
    '<p class="study-complete-copy">' + esc(st.error || '请稍后再试。') + '</p>',
    '<div class="result-actions"><button class="btn btn--primary" type="button" data-study-action="continue"' + (st.busy ? ' disabled' : '') + '>' + (st.busy ? '正在加载…' : '重试加载') + '</button><a class="btn btn--outline" href="/app/today" data-go="today">回到今天</a></div>',
    '<p class="result-note">你刚才的提交已经保存，不会因加载失败而丢失。</p>',
    '</section>'
  ].join('');
}
function renderStudy() {
  var page = $('#screen-review .study-page');
  if (!page) return;
  var st = studyState;
  if (!st) { page.innerHTML = ''; return; }
  if (st.phase === 'result') page.innerHTML = studyResultMarkup(st);
  else if (st.phase === 'complete') page.innerHTML = studyCompleteMarkup(st.view);
  else if (st.phase === 'error') page.innerHTML = studyErrorMarkup(st);
  else page.innerHTML = studyCardMarkup(st);
}
function focusStudyResult() {
  requestAnimationFrame(function () {
    if (currentRoute !== 'review') return;
    var target = $('#screen-review .study-result, #screen-review .study-complete');
    if (!target) return;
    try { target.focus({ preventScroll: true }); } catch (_) { target.focus(); }
  });
}
async function startStudy(seq) {
  var page = $('#screen-review .study-page');
  if (page) page.innerHTML = '';
  var epoch = ++studySession;
  studyState = null;
  var view = await api('/srs/study/enter', { method: 'POST' });
  if (seq !== routeSeq || epoch !== studySession) return;
  var st = { epoch: epoch, view: view, word: null, phase: 'card', revealed: false, selected: null, busy: false, error: '', pending: null, lastResult: null, quiz: null, quizChoice: null, quizLoading: false, quizFailed: false };
  studyState = st;
  if (view.closed || !view.current_head) {
    st.phase = 'complete';
    renderStudy();
    focusStudyResult();
    return;
  }
  var detail = await getWordDetail(view.current_head.word_id);
  if (seq !== routeSeq || studyState !== st) return;
  st.word = detail;
  prepareStudyQuiz(st);
  renderStudy();
}
function studyHandleSubmitError(err, st) {
  if (err && err.authLost) return;
  if (st !== studyState) return;
  st.busy = false;
  if (err && (err.status === 409 || err.code === 10002)) {
    st.pending = null;
    toast('学习队列已经更新，正在重新加载。');
    handleRoute();
    return;
  }
  if (err && err.network) {
    st.error = '网络连接中断，尚未确认这次提交是否成功。请点击“重试提交”；会复用同一个操作编号，不会重复记入。';
  } else if (err && (err.status === 503 || err.code === 90002)) {
    st.error = '记忆计算暂时不可用，本次没有记入。请稍后点击“重试提交”，操作编号会保持一致。';
  } else {
    st.error = getErrorText(err);
    if (err && err.status === 400) st.pending = null;
  }
  renderStudy();
}
async function submitStudyLearn() {
  var st = studyState;
  if (!st || st.phase !== 'card' || st.busy) return;
  var head = st.view.current_head || {};
  if (head.stage !== 'learn') return;
  if (st.quizLoading || (st.quiz && st.quizChoice === null)) return;
  var pending = st.pending;
  if (!pending || pending.kind !== 'learn' || pending.wordId !== head.word_id) {
    pending = { kind: 'learn', wordId: head.word_id, operationId: newOperationId() };
  }
  st.pending = pending;
  st.busy = true;
  st.error = '';
  renderStudy();
  var next;
  try {
    next = await api('/srs/study/learn-complete', { method: 'POST', body: { word_uid: head.word_id, operation_id: pending.operationId } });
  } catch (err) { studyHandleSubmitError(err, st); return; }
  if (st !== studyState) return;
  st.pending = null;
  st.busy = false;
  st.view = next;
  if (next.closed || !next.current_head) {
    st.phase = 'complete';
    st.word = null;
    st.revealed = false;
    st.selected = null;
    st.lastResult = null;
    resetStudyQuiz(st);
    renderStudy();
    window.scrollTo(0, 0);
    focusStudyResult();
    return;
  }
  var detail;
  try { detail = await getWordDetail(next.current_head.word_id); }
  catch (err) {
    if (err && err.authLost) return;
    if (st !== studyState) return;
    st.busy = false;
    st.phase = 'error';
    st.error = getErrorText(err);
    renderStudy();
    return;
  }
  if (st !== studyState) return;
  st.word = detail;
  st.phase = 'card';
  st.revealed = false;
  st.selected = null;
  st.error = '';
  st.lastResult = null;
  prepareStudyQuiz(st);
  renderStudy();
  window.scrollTo(0, 0);
}
async function submitStudyGrade() {
  var st = studyState;
  if (!st || st.phase !== 'card' || st.busy) return;
  var head = st.view.current_head || {};
  var stage = head.stage || '';
  var rating = st.selected;
  if (stage === 'learn' || studyRatingsFor(stage).indexOf(rating) < 0 || !st.revealed) return;
  var pending = st.pending;
  if (!pending || pending.kind !== 'grade' || pending.wordId !== head.word_id || pending.rating !== rating) {
    pending = { kind: 'grade', wordId: head.word_id, rating: rating, operationId: newOperationId() };
  }
  st.pending = pending;
  st.busy = true;
  st.error = '';
  renderStudy();
  var next;
  try {
    next = await api('/srs/study/grade', { method: 'POST', body: { word_uid: head.word_id, rating: rating, operation_id: pending.operationId } });
  } catch (err) { studyHandleSubmitError(err, st); return; }
  if (st !== studyState) return;
  var beforeRemembered = Number(st.view.remembered_count) || 0;
  var afterRemembered = Number(next.remembered_count) || 0;
  var gained = afterRemembered > beforeRemembered;
  var detail = st.word || {};
  var lemma = detail.lemma || head.word_id || '';
  var nextAt = null;
  var scheduled = stage === 'first_recall' || (stage === 'review' && rating !== 'again');
  if (scheduled) {
    try {
      var stateRes = await api('/srs/state/' + encodeURIComponent(head.word_id));
      if (st !== studyState) return;
      nextAt = stateRes && stateRes.next_review_at ? stateRes.next_review_at : null;
    } catch (err) {
      if (err && err.authLost) return;
      if (st !== studyState) return;
    }
  }
  if (st !== studyState) return;
  var ratingLabel = STUDY_RATING_LABELS[rating] || rating;
  var message;
  if (stage === 'review' && rating === 'again') message = '「重来」已记录，这个词被放回本轮队尾。';
  else if (stage === 'first_recall' && rating === 'again') message = '这次没想起来的「重来」已如实记录。今天不再把它算作记住。';
  else if (stage === 'first_recall') message = '第一次回忆记下了「' + ratingLabel + '」。' + (gained ? '今天记住的词 +1。' : '');
  else message = '已按「' + ratingLabel + '」记录。' + (gained ? '今天记住的词 +1。' : '');
  var note = (rating === 'again' && stage === 'review')
    ? '重来不会改变已有的记忆力度，只会把词排到本轮队尾。'
    : '本次评分已保存到账号。';
  st.view = next;
  st.busy = false;
  st.pending = null;
  st.phase = 'result';
  st.word = null;
  st.revealed = false;
  st.selected = null;
  st.error = '';
  resetStudyQuiz(st);
  st.lastResult = { lemma: lemma, ratingLabel: ratingLabel, nextAt: nextAt, message: message, note: note };
  renderStudy();
  window.scrollTo(0, 0);
  focusStudyResult();
}
async function continueStudy() {
  var st = studyState;
  if (!st || st.busy) return;
  if (st.phase !== 'result' && st.phase !== 'error') return;
  if (st.view.closed || !st.view.current_head) {
    st.phase = 'complete';
    st.word = null;
    st.error = '';
    st.lastResult = null;
    resetStudyQuiz(st);
    renderStudy();
    window.scrollTo(0, 0);
    focusStudyResult();
    return;
  }
  st.busy = true;
  st.error = '';
  renderStudy();
  var detail;
  try { detail = await getWordDetail(st.view.current_head.word_id); }
  catch (err) {
    if (err && err.authLost) return;
    if (st !== studyState) return;
    st.busy = false;
    st.phase = 'error';
    st.error = getErrorText(err);
    renderStudy();
    return;
  }
  if (st !== studyState) return;
  st.word = detail;
  st.phase = 'card';
  st.revealed = false;
  st.selected = null;
  st.busy = false;
  st.error = '';
  st.lastResult = null;
  prepareStudyQuiz(st);
  renderStudy();
  window.scrollTo(0, 0);
}
function selectStudyRating(rating) {
  var st = studyState;
  if (!st || st.phase !== 'card' || st.busy || st.revealed !== true) return;
  if (st.pending) return;
  var head = st.view.current_head || {};
  if (head.stage === 'learn' || studyRatingsFor(head.stage).indexOf(rating) < 0) return;
  st.selected = rating;
  st.error = '';
  renderStudy();
}
function focusStudyQuizFeedback() {
  requestAnimationFrame(function () {
    if (currentRoute !== 'review') return;
    var target = $('#screen-review .study-quiz-feedback');
    if (!target) return;
    try { target.focus({ preventScroll: true }); } catch (_) { target.focus(); }
  });
}
function selectStudyQuizOption(index) {
  var st = studyState;
  if (!st || st.phase !== 'card' || st.busy) return;
  var head = st.view.current_head || {};
  if (head.stage !== 'learn' || !st.quiz || st.quizChoice !== null) return;
  if (typeof index !== 'number' || index !== Math.floor(index) || index < 0 || index >= st.quiz.options.length) return;
  st.quizChoice = index;
  st.error = '';
  renderStudy();
  focusStudyQuizFeedback();
}
function handleStudyAction(action) {
  if (!studyState) return;
  if (action === 'reveal') {
    if (studyState.phase !== 'card' || studyState.busy) return;
    studyState.revealed = true;
    renderStudy();
    return;
  }
  if (action === 'submit') { submitStudyGrade(); return; }
  if (action === 'learn-complete') { submitStudyLearn(); return; }
  if (action === 'continue') { continueStudy(); return; }
}

/* @@INIT@@ */
function bootAuth() {
  var saved = readStoredAuth();
  if (saved) {
    authRecord = saved.record;
    try { authRemember = saved.store === window.localStorage; } catch (_) { authRemember = false; }
    return;
  }
  adoptReaderSession();
}

function bindAppEvents() {
  var authForm = $('#authForm');
  if (authForm) authForm.addEventListener('submit', onAuthSubmit);
  var logoutBtn = $('#logoutButton');
  if (logoutBtn) logoutBtn.addEventListener('click', function (event) { event.preventDefault(); confirmAndLogout(); });
  var saveBtn = $('#saveSettings');
  if (saveBtn) saveBtn.addEventListener('click', function (event) { event.preventDefault(); saveSettings(); });
  var slider = $('#dailyNewWords');
  if (slider) slider.addEventListener('input', function () {
    if (!settingsDraft) return;
    settingsDraft.daily_remember_limit = Math.max(5, Math.min(50, Math.round(Number(slider.value) || 20)));
    settingsError = '';
    paintSettingsDraft();
  });
  var autoSwitch = $('#autoPopupSwitch');
  if (autoSwitch) autoSwitch.addEventListener('click', function () { toggleSettingsSwitch('auto_popup_discern'); });
  var hintSwitch = $('#studyHintSwitch');
  if (hintSwitch) hintSwitch.addEventListener('click', function () { toggleSettingsSwitch('hint_enabled'); });
}

function initApp() {
  bootAuth();
  bindAppEvents();
  setAuthMode('login', true);
  paintProfile();
  resetChrome();
  handleRoute();
}
initApp();

document.addEventListener('click', function (event) {
  try { onGlobalClick(event); }
  catch (err) { if (!(err && err.authLost)) toast(getErrorText(err), 'error'); }
});
window.addEventListener('popstate', function () { handleRoute(); });
document.addEventListener('visibilitychange', function () {
  if (document.visibilityState === 'visible' && authRecord) {
    // A quiet background refresh is not required here; API calls refresh on demand.
  }
});
