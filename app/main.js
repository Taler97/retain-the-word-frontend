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
  readFilters: { sort: 'recommended', level: '', page: 1 },
  wordChecklist: { status: 'idle', mode: '', data: null, checked: new Set(), submitting: '', submitError: '', notice: '' },
  wordChecklistBookName: '',
  quickKnownRestores: {},
  quickKnownTotal: 0,
  quickKnownPage: 1,
  quickKnownPageSize: 20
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
  const countText = view.has_plan ? (Number(view.answered_count || 0) + ' / ' + Number(view.total_items || 0) + ' 已完成') : '今日计划未开始';
  $$('.rail-plan-count').forEach(function (el) { el.textContent = countText; });
  const pct = view.has_plan && Number(view.total_items || 0) > 0 ? Math.min(100, Math.round(Number(view.answered_count || 0) / Number(view.total_items) * 100)) : 0;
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
  if (studyState) stopStudyTimer(studyState);
  studySession++;
  studyState = null;
  currentWordDetail = null;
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
    if (['today', 'read', 'word', 'notebook', 'books', 'progress', 'settings', 'review', 'new', 'quick-known'].indexOf(first) >= 0) return first;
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

const ROUTE_TITLES = { today: '今天', read: '阅读', word: '单词', notebook: '生词本', books: '词书', progress: '进度', settings: '设置', review: '今日学习', new: '今日学习', 'quick-known': '秒杀名单', auth: '登录' };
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
  const names = ['today', 'read', 'word', 'notebook', 'books', 'progress', 'settings', 'review', 'new', 'quick-known', 'reader', 'auth'];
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
  if (name !== 'review' && name !== 'new') { if (studyState) stopStudyTimer(studyState); studySession++; studyState = null; currentWordDetail = null; }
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
  setLoading(true, name === 'review' || name === 'new' ? '正在准备今天的学习…' : name === 'quick-known' ? '正在读取秒杀名单…' : '正在加载…');
  try {
    if (name === 'today') await renderToday(seq);
    else if (name === 'read') await renderRead(seq);
    else if (name === 'word') await renderWord(seq);
    else if (name === 'notebook') await renderNotebook(seq);
    else if (name === 'books') await renderBooks(seq);
    else if (name === 'progress') await renderProgress(seq);
    else if (name === 'settings') await renderSettings(seq);
    else if (name === 'review' || name === 'new') await startStudy(seq);
    else if (name === 'quick-known') await renderQuickKnown(seq);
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
  const studyChoice = target.closest('[data-study-choice]');
  if (studyChoice) { event.preventDefault(); chooseStudyChoice(studyChoice.dataset.studyChoice); return; }
  const sendEmailCode = target.closest('#sendEmailCode');
  if (sendEmailCode) { event.preventDefault(); requestAuthEmailCode(); return; }
  const create = target.closest('#createAccount');
  if (create) { event.preventDefault(); setAuthMode(authMode === 'login' ? 'register' : 'login'); return; }
  const forgot = target.closest('#forgotPassword');
  if (forgot) { event.preventDefault(); showAuthError('暂时没有自助找回密码入口，请联系管理员协助重置。'); return; }
  const quickPage = target.closest('[data-quick-page]');
  if (quickPage) {
    event.preventDefault();
    navigate('quick-known', { page: Math.max(1, Number(quickPage.dataset.quickPage) || 1) });
    return;
  }
  const quickRestore = target.closest('[data-quick-restore]');
  if (quickRestore) {
    event.preventDefault();
    restoreQuickKnownWord(quickRestore.dataset.quickRestore);
    return;
  }
  const checklistAction = target.closest('[data-checklist-action]');
  if (checklistAction) {
    event.preventDefault();
    handleWordChecklistAction(checklistAction.dataset.checklistAction);
    return;
  }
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

const WORD_CHECKLIST_VERSION = 'word-checklist-v1';

function wordChecklistBookName() {
  return state.wordChecklistBookName || '当前词书';
}

function applyWordChecklistFromData(wc, data, notice) {
  wc.status = 'ready';
  wc.checked = new Set();
  wc.submitting = '';
  wc.submitError = '';
  wc.notice = notice || '';
  wc.data = data || null;
  if (data && data.state === 'available') wc.mode = 'invite';
  else if (data && data.state === 'completed') wc.mode = 'completed';
  else if (data && data.state === 'skipped') wc.mode = 'skipped';
  else {
    wc.mode = 'hidden';
    wc.data = null;
  }
}

function wordChecklistNoticeHtml(wc) {
  return wc.notice ? '<p class="word-checklist-notice" role="status">' + esc(wc.notice) + '</p>' : '';
}

function wordChecklistErrorHtml(wc) {
  return wc.submitError
    ? '<div class="study-inline-error word-checklist-error" role="alert"><p class="study-inline-title">还没有提交成功</p><p>' + esc(wc.submitError) + '</p></div>'
    : '';
}

function wordChecklistCheckedCount(wc) {
  return wc.checked instanceof Set ? wc.checked.size : 0;
}

function paintWordChecklistCount() {
  const wc = state.wordChecklist;
  if (!wc || !(wc.checked instanceof Set)) return;
  const count = wc.checked.size;
  setText('#wordChecklistCheckedCount', String(count));
  const submit = $('#wordChecklistSubmit');
  if (submit) submit.textContent = wc.submitting === 'complete' ? '正在提交…' : '跳过勾选的 ' + count + ' 个词';
}

function paintWordChecklist() {
  const section = $('#wordChecklist');
  if (!section) return;
  const wc = state.wordChecklist || {};
  if (wc.status === 'loading') {
    section.hidden = false;
    section.innerHTML = '<div class="word-checklist-card word-checklist-card--loading" role="status"><span class="loading-dot" aria-hidden="true"></span><p>正在读取词汇清单…</p></div>';
    return;
  }
  if (wc.status !== 'ready' || !wc.data || wc.mode === 'hidden') {
    section.hidden = true;
    section.innerHTML = '';
    return;
  }
  const data = wc.data;
  const book = esc(wordChecklistBookName());
  const busy = !!wc.submitting;
  const busyAttr = busy ? ' disabled' : '';
  section.hidden = false;

  if (wc.mode === 'invite') {
    const skipLabel = wc.submitting === 'skip' ? '正在跳过…' : '先不测试';
    section.innerHTML = '<div class="word-checklist-card">' +
      '<div class="word-checklist-head"><p class="folio">WORD CHECKLIST</p>' +
      '<h2 class="word-checklist-title" id="wordChecklistTitle">从《' + book + '》里勾出你认识的词，约 1–2 分钟</h2>' +
      '<p class="word-checklist-lead">开始前先认一认。只勾你确定认识的词，全部留空也可以继续。</p></div>' +
      wordChecklistNoticeHtml(wc) +
      '<div class="word-checklist-actions word-checklist-actions--invite">' +
      '<button class="btn btn--primary" type="button" data-checklist-action="start"' + busyAttr + '>开始' + icon('arrow-right') + '</button>' +
      '<button class="btn btn--outline" type="button" data-checklist-action="skip"' + busyAttr + '>' + esc(skipLabel) + '</button>' +
      '</div>' +
      wordChecklistErrorHtml(wc) +
      '</div>';
    return;
  }

  if (wc.mode === 'checklist') {
    const items = Array.isArray(data.items) ? data.items : [];
    const checked = wc.checked instanceof Set ? wc.checked : new Set();
    const checkedCount = checked.size;
    const list = items.map(function (item) {
      const wordId = String(item.word_id || '');
      const lemma = String(item.lemma || wordId);
      const isChecked = checked.has(wordId) ? ' checked' : '';
      return '<label class="word-checklist-row">' +
        '<span class="word-checklist-lemma">' + esc(lemma) + '</span>' +
        '<span class="word-checklist-choice"><input class="word-checklist-input" type="checkbox" value="' + esc(wordId) + '" data-checklist-word aria-label="认识 ' + esc(lemma) + '"' + isChecked + busyAttr + '><span class="word-checklist-recognize" aria-hidden="true">认识</span></span>' +
        '</label>';
    }).join('');
    section.innerHTML = '<div class="word-checklist-card">' +
      '<div class="word-checklist-head"><p class="folio">WORD CHECKLIST · 《' + book + '》</p>' +
      '<h2 class="word-checklist-title" id="wordChecklistTitle" tabindex="-1">勾出你认识的词</h2>' +
      '<p class="word-checklist-guide">勾出你确定认识的词。只是见过、猜得到意思或不确定的都留空；全部留空也可以继续。</p></div>' +
      wordChecklistNoticeHtml(wc) +
      '<p class="word-checklist-progress" role="status" aria-live="polite">已勾选 <strong id="wordChecklistCheckedCount">' + checkedCount + '</strong> 个词</p>' +
      '<div class="word-checklist-list" role="group" aria-label="词汇清单">' + list + '</div>' +
      '<div class="word-checklist-actions word-checklist-actions--checklist">' +
      '<button class="btn btn--primary word-checklist-submit" id="wordChecklistSubmit" type="button" data-checklist-action="complete"' + busyAttr + (wc.submitting === 'complete' ? ' aria-busy="true"' : '') + '>' + esc(wc.submitting === 'complete' ? '正在提交…' : '跳过勾选的 ' + checkedCount + ' 个词') + '</button>' +
      '<button class="btn btn--outline" type="button" data-checklist-action="skip"' + busyAttr + '>' + esc(wc.submitting === 'skip' ? '正在跳过…' : '先不测试') + '</button>' +
      '<button class="btn btn--ghost word-checklist-back" type="button" data-checklist-action="back"' + busyAttr + '>返回</button>' +
      '</div>' +
      '<p class="word-checklist-helper">跳过后这些词会进入秒杀名单，不再安排学习和复习。之后可在秒杀名单里逐个恢复。</p>' +
      wordChecklistErrorHtml(wc) +
      '</div>';
    return;
  }

  if (wc.mode === 'completed') {
    const result = data.result || {};
    const count = Number.isFinite(Number(result.checked_count)) ? Number(result.checked_count) : wordChecklistCheckedCount(wc);
    section.innerHTML = '<div class="word-checklist-card word-checklist-card--result" role="status">' +
      '<p class="folio">WORD CHECKLIST</p>' +
      '<h2 class="word-checklist-title" id="wordChecklistTitle">已跳过 ' + count + ' 个词</h2>' +
      '<p class="word-checklist-lead">你的选择已记下。被勾出的词可以在秒杀名单里逐个恢复；其余词不受影响。</p>' +
      '<div class="word-checklist-actions">' +
      '<a class="btn btn--primary" href="/app/review" data-go="review">开始今日学习' + icon('arrow-right') + '</a>' +
      '<a class="btn btn--outline" href="/app/quick-known" data-go="quick-known">去秒杀名单</a>' +
      '</div></div>';
    return;
  }

  if (wc.mode === 'skipped') {
    section.innerHTML = '<div class="word-checklist-card word-checklist-card--result" role="status">' +
      '<p class="folio">WORD CHECKLIST</p>' +
      '<h2 class="word-checklist-title" id="wordChecklistTitle">已跳过词汇清单</h2>' +
      '<p class="word-checklist-lead">这次先不测试。不会有词被移出学习，之后也不会再自动邀请你填写这份清单。</p>' +
      '<div class="word-checklist-actions">' +
      '<a class="btn btn--primary" href="/app/review" data-go="review">开始今日学习' + icon('arrow-right') + '</a>' +
      '</div></div>';
    return;
  }

  section.hidden = true;
  section.innerHTML = '';
}

async function reloadWordChecklistAfterConflict(notice) {
  const wc = state.wordChecklist;
  if (!wc) return;
  try {
    const data = await api('/srs/word-checklist');
    if (state.wordChecklist !== wc) return;
    applyWordChecklistFromData(wc, data, notice);
    paintWordChecklist();
  } catch (err) {
    if (err && err.authLost) return;
    if (state.wordChecklist !== wc) return;
    wc.submitting = '';
    wc.submitError = '词汇清单状态已变化，且暂时无法重新读取，请稍后重试。';
    paintWordChecklist();
  }
}

async function handleWordChecklistAction(action) {
  const wc = state.wordChecklist;
  if (!wc || wc.status !== 'ready' || !wc.data || wc.mode === 'hidden') return;
  if (wc.submitting) return;

  if (action === 'start') {
    if (wc.mode !== 'invite') return;
    wc.mode = 'checklist';
    wc.checked = new Set();
    wc.notice = '';
    wc.submitError = '';
    paintWordChecklist();
    const title = $('#wordChecklistTitle');
    if (title) title.focus({ preventScroll: true });
    return;
  }
  if (action === 'back') {
    if (wc.mode !== 'checklist') return;
    wc.mode = 'invite';
    wc.checked = new Set();
    wc.notice = '';
    wc.submitError = '';
    paintWordChecklist();
    return;
  }
  if (action !== 'complete' && action !== 'skip') return;
  if (wc.mode !== 'checklist' && wc.mode !== 'invite') return;

  const data = wc.data;
  const checked = action === 'complete' && wc.checked instanceof Set ? Array.from(wc.checked) : [];
  wc.submitting = action;
  wc.submitError = '';
  wc.notice = '';
  paintWordChecklist();
  try {
    const body = action === 'complete'
      ? { checklist_version: data.checklist_version || WORD_CHECKLIST_VERSION, book_id: data.book_id, checked_word_ids: checked }
      : { checklist_version: data.checklist_version || WORD_CHECKLIST_VERSION, book_id: data.book_id };
    const result = await api('/srs/word-checklist/' + (action === 'complete' ? 'complete' : 'skip'), { method: 'POST', body: body });
    if (state.wordChecklist !== wc) return;
    wc.submitting = '';
    wc.checked = new Set();
    wc.submitError = '';
    wc.notice = '';
    if (result && (result.state === 'completed' || result.state === 'skipped')) {
      wc.status = 'ready';
      wc.mode = result.state;
      wc.data = result;
    } else {
      wc.status = 'ready';
      wc.mode = 'hidden';
      wc.data = null;
    }
    paintWordChecklist();
  } catch (err) {
    if (err && err.authLost) return;
    if (state.wordChecklist !== wc) return;
    wc.submitting = '';
    wc.submitError = getErrorText(err);
    paintWordChecklist();
    if (err && err.status === 409) await reloadWordChecklistAfterConflict('清单状态已变化，已按服务端最新结果更新。');
  }
}

function onWordChecklistChange(event) {
  const input = event.target instanceof Element ? event.target.closest('[data-checklist-word]') : null;
  if (!input) return;
  const wc = state.wordChecklist;
  if (!wc || wc.status !== 'ready' || wc.mode !== 'checklist' || wc.submitting) return;
  if (!(wc.checked instanceof Set)) wc.checked = new Set();
  const wordId = input.value;
  if (input.checked) wc.checked.add(wordId); else wc.checked.delete(wordId);
  paintWordChecklistCount();
}

async function renderToday(seq) {
  state.wordChecklist = { status: 'loading', mode: '', data: null, checked: new Set(), submitting: '', submitError: '', notice: '' };
  state.wordChecklistBookName = '';
  paintWordChecklist();
  const jobs = [
    api('/srs/today'),
    api('/users/me/settings'),
    api('/srs/streak'),
    api('/stats/today'),
    api('/srs/books'),
    api('/read/articles?sort=recommended&page=1&page_size=1'),
    api('/srs/quick-known?page=1&page_size=1').catch(function (err) {
      if (err && err.authLost) throw err;
      return null;
    }),
    api('/srs/word-checklist').then(function (data) {
      return { ok: true, data: data };
    }).catch(function (err) {
      if (err && err.authLost) throw err;
      return { ok: false, error: err };
    })
  ];
  const results = await Promise.all(jobs);
  if (seq !== routeSeq) return;
  const view = results[0], settings = results[1], streak = results[2], stats = results[3], books = results[4], articles = results[5], quick = results[6], checklistResult = results[7];
  const page = $('#screen-today .page');
  if (!page) return;
  const checklist = state.wordChecklist;
  if (checklistResult.ok) applyWordChecklistFromData(checklist, checklistResult.data, '');
  else applyWordChecklistFromData(checklist, null, '');
  const hasPlan = !!view.has_plan;
  const total = Number(view.total_items || 0);
  const answered = Number(view.answered_count || 0);
  const remaining = Math.max(0, total - answered);
  const day = view.local_date || stats.date || ymdToday();
  const quickTotal = quick && quick.total !== null && quick.total !== undefined ? Number(quick.total) : null;

  let summary = formatDateCN(day);
  if (!hasPlan) summary += ' · 今日计划尚未开始';
  else if (view.closed) summary += ' · 今日学习已完成';
  else summary += ' · 已完成 ' + answered + ' / ' + total;
  setText('#screen-today .page-summary', summary);
  setText('#screen-today .page-side-note', '连续学习 ' + Number(streak.current || 0) + ' 天');
  setText('#screen-today .folio', 'TODAY · ' + formatYmdDots(day));

  const progressLink = $('#screen-today .due-top a.text-link');
  if (progressLink) {
    progressLink.setAttribute('href', '/app/progress');
    progressLink.innerHTML = (hasPlan ? '已完成 ' + answered + ' / ' + total : '今日尚未建立计划') + icon('chevron-right');
  }

  const dueCount = $('#screen-today .due-count');
  const dueNumber = $('#screen-today .due-number');
  const dueHeading = $('#due-heading');
  const dueCaption = $('#screen-today .due-caption span');
  let headline, subline, actionLabel, hint, hrefProgressLabel;
  if (!hasPlan) {
    dueNumber.textContent = String(Number(settings.daily_remember_limit || 0));
    headline = '个词，等你开始';
    subline = '今日计划尚未建立，点击开始后按当天词库安排。';
    actionLabel = '开始今日学习';
    hint = '开始后会安排今天要学的词，计划当天固定。';
  } else if (!view.closed) {
    dueNumber.textContent = String(remaining);
    headline = '个词还等你完成';
    subline = '今日计划共 ' + total + ' 个，已完成 ' + answered + ' 个。';
    actionLabel = '继续今日学习';
    hint = '点选「秒了」「不认识」「认识」后先看词条详情，再进入下一个。';
  } else {
    dueNumber.textContent = String(answered);
    headline = '个词，今日已完成';
    subline = '今日学习已收尾，完成 ' + answered + ' / ' + total + '。';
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
    const isQuickKnown = row.dataset.go === 'quick-known';
    const n = $('.n', row);
    const sub = $('.due-row-sub', row);
    if (n) n.textContent = isReview ? (hasPlan ? answered + ' / ' + total : '—') : (isQuickKnown ? (quickTotal === null ? '—' : formatCount(quickTotal)) : '—');
    if (sub) sub.textContent = isReview
      ? (hasPlan ? (view.closed ? '今日学习已完成' : '已完成 ' + answered + '，还有 ' + remaining + ' 个待完成') : '开始今日学习后生成计划')
      : (isQuickKnown ? (quickTotal === null ? '暂时无法读取秒杀名单' : quickTotal > 0 ? '已秒了的词会留在这里，可逐个恢复到学习' : '点「秒了」的词会出现在这里') : '');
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
  state.wordChecklistBookName = currentBook ? (currentBook.name || '当前词书') : '';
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
  paintWordChecklist();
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
  if (detail && (detail.word_id === word || detail.lemma === word) && detail.audio_url) {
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
let authCodeBusy = false;
let authCodeTimer = null;
let authCodeCooldownUntil = 0;
let authCodeCooldownEmail = '';
let authCodeRequested = false;

function setAuthError(message) {
  const el = $('#auth-error');
  if (!el) return;
  const text = message == null ? '' : String(message);
  el.textContent = text;
  el.hidden = !text;
}
function showAuthError(message) { setAuthError(message); }

function authEmailValue() {
  const el = $('#auth-email');
  return String((el && el.value) || '').trim().toLowerCase();
}
function isValidAuthEmail(email) {
  return email.length >= 3 && email.length <= 128 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);
}
function paintAuthEmailCodeState() {
  const field = $('#auth-email-code-field');
  if (field) field.hidden = authMode !== 'register';
  const button = $('#sendEmailCode');
  const status = $('#auth-code-status');
  const onCooldown = Boolean(authCodeCooldownEmail) && authEmailValue() === authCodeCooldownEmail && authCodeCooldownUntil > Date.now();
  const remaining = onCooldown ? Math.ceil((authCodeCooldownUntil - Date.now()) / 1000) : 0;
  if (button) {
    button.disabled = authCodeBusy || remaining > 0;
    const label = authCodeBusy ? '发送中…' : remaining > 0 ? remaining + ' 秒后重发' : (authCodeRequested ? '重新发送' : '获取验证码');
    if (button.textContent !== label) button.textContent = label;
    if (authCodeBusy) button.setAttribute('aria-busy', 'true'); else button.removeAttribute('aria-busy');
  }
  if (status) {
    const message = remaining > 0 ? '请查收邮箱，输入邮件中的 6 位数字验证码。' : '输入邮件中的 6 位数字，验证码只能使用一次。';
    if (status.textContent !== message) status.textContent = message;
  }
}
function clearAuthCodeTimer() {
  if (authCodeTimer !== null) { clearInterval(authCodeTimer); authCodeTimer = null; }
}
function startAuthCodeCooldown(seconds, email) {
  clearAuthCodeTimer();
  authCodeRequested = true;
  authCodeCooldownEmail = email;
  authCodeCooldownUntil = Date.now() + Math.max(0, seconds) * 1000;
  if (seconds > 0) {
    authCodeTimer = setInterval(function () {
      if (Date.now() >= authCodeCooldownUntil) {
        clearAuthCodeTimer();
        authCodeCooldownEmail = '';
        authCodeCooldownUntil = 0;
      }
      paintAuthEmailCodeState();
    }, 250);
  }
  paintAuthEmailCodeState();
}
async function requestAuthEmailCode() {
  if (authCodeBusy) return;
  const emailEl = $('#auth-email');
  const email = authEmailValue();
  if (!isValidAuthEmail(email)) { setAuthError('请输入有效的邮箱地址。'); if (emailEl) emailEl.focus(); return; }
  if (email === authCodeCooldownEmail && authCodeCooldownUntil > Date.now()) return;
  authCodeBusy = true;
  setAuthError('');
  paintAuthEmailCodeState();
  try {
    const data = await api('/auth/email/code', { method: 'POST', body: { email: email }, public: true });
    const secondsValue = Number(data && data.cooldown_seconds);
    const seconds = Number.isFinite(secondsValue) && secondsValue >= 0 ? Math.floor(secondsValue) : 60;
    startAuthCodeCooldown(seconds, email);
    const codeEl = $('#auth-email-code');
    if (authMode === 'register' && authEmailValue() === email && codeEl) { codeEl.value = ''; codeEl.focus(); }
  } catch (err) {
    if (!(err && err.authLost)) setAuthError(getErrorText(err));
  } finally {
    authCodeBusy = false;
    paintAuthEmailCodeState();
  }
}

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
  paintAuthEmailCodeState();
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
  const codeEl = $('#auth-email-code');
  const email = String((emailEl && emailEl.value) || '').trim().toLowerCase();
  const password = String((passwordEl && passwordEl.value) || '');
  const nickname = String((nicknameEl && nicknameEl.value) || '').trim();
  const emailCode = String((codeEl && codeEl.value) || '').trim();
  const isRegister = authMode === 'register';
  if (!isValidAuthEmail(email)) { setAuthError('请输入有效的邮箱地址。'); if (emailEl) emailEl.focus(); return; }
  if (isRegister && !/^[0-9]{6}$/.test(emailCode)) { setAuthError('请输入邮件中的 6 位数字验证码。'); if (codeEl) codeEl.focus(); return; }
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
    if (isRegister) body.email_code = emailCode;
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
  const limit = Number(settings.daily_remember_limit || view.total_items || 20);
  setText('#screen-progress .page-side-note', '统计截至 ' + formatDateCN(todayDate) + ' · ' + timezone);
  setText('#screen-progress .folio', '07 / PROGRESS · ' + formatYmdDots(todayDate));

  const cells = $$('#screen-progress .stat-strip .stat-cell');
  const hasPlan = !!view.has_plan;
  const studyTotal = Number(view.total_items || 0);
  const studyAnswered = Number(view.answered_count || 0);
  const reviewedCount = Number(stats.reviewed_count || 0);
  const rate = stats.correct_rate;
  const hasRate = rate !== null && rate !== undefined && isFinite(Number(rate));
  const streakDays = Number(stats.streak_days !== undefined ? stats.streak_days : (streak.current || 0));
  const longest = Number(streak.longest || 0);
  const activeToday = !!streak.active_today;
  if (cells[0]) cells[0].innerHTML = '<div class="stat-label">今日新学</div><div class="stat-value">' + esc(formatCount(stats.new_learned)) + '<small>词</small></div><p class="stat-note">每日任务上限 <b>' + esc(limit) + ' 词</b></p>';
  if (cells[1]) cells[1].innerHTML = '<div class="stat-label">今日复习</div><div class="stat-value">' + esc(formatCount(reviewedCount)) + '<small>词</small></div><p class="stat-note">' + (hasPlan ? '今日已完成 <b>' + esc(studyAnswered) + ' / ' + esc(studyTotal) + ' 词</b>' : '今日计划尚未生成') + '</p>';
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
  setText('#newWordsLabel', '每日任务词数');
  setText('#newWordsDesc', '每天最多安排多少个词（5–50）。改动从下一次生成今日计划时生效，今天已生成的计划不会被改写。');
  setText('#autoPopupLabel', '辨析自动弹出');
  const autoCopy = $('#autoPopupLabel') && $('#autoPopupLabel').closest('.toggle-copy');
  if (autoCopy) { const d = autoCopy.querySelector('.setting-desc'); if (d) d.textContent = '是否在阅读时自动弹出词义辨析。这个开关会跟随你的账号保存。'; }
  setText('#studyHintLabel', '学习提示');
  const hintCopy = $('#studyHintLabel') && $('#studyHintLabel').closest('.toggle-copy');
  if (hintCopy) { const d = hintCopy.querySelector('.setting-desc'); if (d) d.textContent = '是否允许在学习时使用提示。提示内容尚未开放，这里会保存你的偏好。'; }
  setText('#saveHint', '改动后按钮会亮起。保存时只写入改过的设置。');
  setText('#screen-settings .settings-aside-note', '设置会保存到你的账号并同步到登录设备。每日任务词数只影响之后生成的计划，不会改写今天已经生成的计划。');

  const email = me.email || (authRecord && authRecord.user && authRecord.user.email) || '';
  setText('#accountEmail', email || '—');
  const emailSmall = $('#screen-settings .account-email small');
  if (emailSmall) emailSmall.textContent = '登录邮箱';
  const fineprints = $$('#screen-settings .settings-fineprint');
  if (fineprints[0]) fineprints[0].textContent = '当前为通用记忆模型。个人模型仍在准备中，训练状态只作展示，不会自动切换。';
  if (fineprints[1]) fineprints[1].textContent = '其他设备登录同一账号后会看到这些设置。每日任务词数从下一次生成计划时生效。';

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

const STUDY_CHOICES = {
  instant: { label: '秒了', note: '已经记住，会移至秒杀名单' },
  unknown: { label: '不认识', note: '还没想起来' },
  known: { label: '认识', note: '知道它的意思' }
};

function makeStudyState(view) {
  return {
    view: view, word: null, wordFor: null, wordStatus: 'idle', wordError: '',
    pending: null, busy: false, error: '', startedAt: null, elapsed: 0,
    timerDone: false, lastChoice: '', nextBusy: false, nextError: '',
    settling: false, frame: 0, focusComplete: false
  };
}
function studyLimit(st) {
  const n = st && st.view && st.view.timing ? Number(st.view.timing.answer_limit_ms) : NaN;
  return isFinite(n) && n > 0 ? n : 10000;
}
function studyElapsed(st) {
  if (st.pending) return Math.min(studyLimit(st), Math.max(0, Number(st.pending.elapsed_ms) || 0));
  if (st.startedAt !== null && st.startedAt !== undefined) {
    return Math.min(studyLimit(st), Math.max(0, Math.floor(performance.now() - st.startedAt)));
  }
  return Math.min(studyLimit(st), Math.max(0, Math.floor(Number(st.elapsed) || 0)));
}
function stopStudyTimer(st) {
  const target = st || studyState;
  if (target && target.frame) { cancelAnimationFrame(target.frame); target.frame = 0; }
}
function studyUpdateTimerDom(st) {
  if (!st || st !== studyState) return;
  const limit = studyLimit(st);
  const elapsed = studyElapsed(st);
  const remain = Math.max(0, limit - elapsed);
  const fill = $('#studyTimerFill');
  if (fill) fill.style.width = (limit > 0 ? remain / limit * 100 : 0) + '%';
  const text = $('#studyTimerText');
  let copy;
  if (st.pending) copy = '已选「' + (STUDY_CHOICES[st.pending.choice] ? STUDY_CHOICES[st.pending.choice].label : '') + '」 · 计时停住';
  else if (remain <= 0) copy = '时间到 · 仍可选择';
  else copy = '还剩 ' + Math.ceil(remain / 1000) + ' 秒';
  if (text) text.textContent = copy;
  const bar = $('#studyTimer');
  if (bar) {
    bar.setAttribute('aria-valuenow', String(Math.round(elapsed)));
    bar.setAttribute('aria-valuemax', String(limit));
    bar.setAttribute('aria-valuetext', copy);
  }
}
function studyTimerTick(st) {
  st.frame = 0;
  if (st !== studyState) return;
  if (!st.view || !st.view.current_head || st.view.current_head.phase !== 'answer') return;
  if (st.pending || st.busy || st.startedAt === null) return;
  const elapsed = studyElapsed(st);
  st.elapsed = elapsed;
  if (elapsed >= studyLimit(st)) {
    st.startedAt = null;
    st.timerDone = true;
    studyUpdateTimerDom(st);
    return;
  }
  studyUpdateTimerDom(st);
  st.frame = requestAnimationFrame(function () { studyTimerTick(st); });
}
function studyArmTimer(st) {
  if (!st || st !== studyState || !st.view || !st.view.current_head) return;
  if (st.view.current_head.phase !== 'answer') return;
  if ((st.wordStatus !== 'ready' && st.wordStatus !== 'missing') || st.pending || st.busy) return;
  studyUpdateTimerDom(st);
  if (st.timerDone) return;
  if (st.startedAt === null) { st.startedAt = performance.now(); st.elapsed = 0; }
  if (!st.frame) st.frame = requestAnimationFrame(function () { studyTimerTick(st); });
}

function studyTopHtml(view) {
  const total = Number(view.total_items || 0);
  const answered = Number(view.answered_count || 0);
  const pct = total > 0 ? Math.max(0, Math.min(100, Math.round(answered / total * 100))) : 0;
  return '<div class="study-top"><a class="back-link" href="/app/today" data-go="today">' + icon('arrow-left') + '<span>今天</span></a>' +
    '<p class="study-progress-text">今日学习 · <b>' + answered + '</b> / ' + total + '</p></div>' +
    '<div class="study-progress" role="progressbar" aria-label="今日学习完成进度" aria-valuemin="0" aria-valuemax="' + total + '" aria-valuenow="' + answered + '"><span style="width:' + pct + '%"></span></div>';
}
function studyCompleteHtml(view) {
  const total = Number(view.total_items || 0);
  const answered = Number(view.answered_count || 0);
  const hasDone = total > 0;
  return '<section class="study-complete" tabindex="-1" data-study-complete>' +
    '<p class="result-eyebrow">TODAY, COMPLETE</p>' +
    '<h1 class="study-complete-title" tabindex="-1">' + (hasDone ? '今天的词，都见过了。' : '今天没有安排词。') + '</h1>' +
    '<p class="study-complete-copy">' + (hasDone ? '今天完成了 ' + answered + ' / ' + total + ' 个词。<br>需要回看的词，会在合适的时候再来。' : '可以到词书里挑一本想读的词书，或者明天再来看看。') + '</p>' +
    '<div class="result-actions"><a class="btn btn--primary" href="/app/today" data-go="today">回到今天' + icon('arrow-right') + '</a>' +
    '<a class="btn btn--outline" href="/app/quick-known" data-go="quick-known">秒杀名单</a></div></section>';
}

function studyChoiceButton(st, choice) {
  const info = STUDY_CHOICES[choice];
  const selected = !!(st.pending && st.pending.choice === choice);
  const locked = !!(st.pending || st.busy);
  return '<button class="study-choice study-choice--' + choice + (selected ? ' is-selected' : '') + '" type="button" data-study-choice="' + choice + '" aria-pressed="' + (selected ? 'true' : 'false') + '"' + (locked ? ' disabled' : '') + '>' +
    '<span class="study-choice-label">' + info.label + '</span><span class="study-choice-note">' + info.note + '</span></button>';
}
function studyTimerHtml(st) {
  const hint = st.pending ? '已锁定这次选择，等确认后进入详情。' : '到点也不会自动提交，仍可点选。';
  return '<div class="study-timer" id="studyTimer" role="progressbar" aria-label="作答倒计时" aria-valuemin="0" aria-valuemax="' + studyLimit(st) + '" aria-valuenow="0">' +
    '<div class="study-timer-track"><span id="studyTimerFill"></span></div>' +
    '<div class="study-timer-copy"><span id="studyTimerText">还剩 10 秒</span><span>' + hint + '</span></div></div>';
}
function studyAnswerStatusHtml(st) {
  if (st.busy) {
    return '<div class="study-answer-saving" role="status" aria-live="polite"><span class="loading-dot" aria-hidden="true"></span><span>' + (st.settling ? '正在结算这一批…' : '正在保存…') + '</span></div>';
  }
  if (st.pending) {
    return '<div class="study-inline-error study-answer-error" role="alert">' +
      '<p class="study-inline-title">这次还没有记入</p>' +
      '<p>' + esc(st.error || '这次选择还没有确认，请重试。') + '</p>' +
      '<div class="study-inline-actions"><button class="btn btn--primary" type="button" data-study-action="retry-answer">重试提交</button></div>' +
      '<p class="study-inline-note">会沿用同一个操作编号，不会重复记入。</p></div>';
  }
  return '';
}
function studyAnswerHtml(st) {
  if (st.wordStatus === 'loading' || st.wordStatus === 'idle') {
    return '<section class="study-v3-card study-answer-card" aria-busy="true"><div class="study-loading" role="status"><span class="loading-dot" aria-hidden="true"></span><p>正在读取这个词…</p></div></section>';
  }
  if (st.wordStatus === 'error') {
    return '<section class="study-v3-card study-answer-card"><div class="study-inline-error study-answer-error" role="alert">' +
      '<p class="study-inline-title">这个词暂时没能加载</p><p>' + esc(st.wordError || '请稍后再试。') + '</p>' +
      '<div class="study-inline-actions"><button class="btn btn--primary" type="button" data-study-action="retry-word">重新加载</button></div>' +
      '<p class="study-inline-note">重新加载成功后，才会开始计时和作答。</p></div></section>';
  }
  const head = st.view.current_head;
  const lemma = (st.word && st.word.lemma) || head.word_id;
  const missing = st.wordStatus === 'missing';
  const missingNote = missing ? '<p class="study-word-missing">词库里暂时没有词条信息，仍可作答。</p>' : '';
  return '<section class="study-v3-card study-answer-card">' +
    '<div class="study-answer-inner">' +
    '<p class="study-answer-kicker">FIRST IMPRESSION</p>' +
    '<h1 id="studyAnswerWord" class="study-answer-word">' + esc(lemma) + '</h1>' + missingNote +
    '<p class="study-answer-prompt">看到这个词，你的第一感觉是？</p>' +
    '<div class="study-choice-zone"' + (st.busy ? ' aria-busy="true"' : '') + '>' +
    '<div class="study-choice-grid" role="group" aria-label="选择对这个词的熟悉程度">' +
    studyChoiceButton(st, 'instant') + studyChoiceButton(st, 'unknown') + studyChoiceButton(st, 'known') + '</div>' +
    studyAnswerStatusHtml(st) + '</div>' + studyTimerHtml(st) + '</div></section>';
}

function studyDetailSectionsHtml(word, lemma) {
  const senses = Array.isArray(word.senses) ? word.senses : [];
  const senseHtml = senses.length ? '<div class="sense-list">' + senses.map(function (sense, index) {
    const pos = sense.pos ? '<span class="pos">' + esc(sense.pos) + '</span>' : '';
    const primary = sense.zh || sense.en || '暂无释义';
    const secondary = sense.zh && sense.en ? '<p class="sense-en">' + esc(sense.en) + '</p>' : '';
    return '<div class="sense"><span class="sense-no">' + String(sense.no || index + 1).padStart(2, '0') + '</span><div><div class="sense-zh">' + pos + esc(primary) + '</div>' + secondary + '</div></div>';
  }).join('') + '</div>' : '<p class="study-detail-empty">暂无释义</p>';

  const examplesObj = word.examples || {};
  const exampleSeen = Object.create(null);
  const exampleList = [];
  const bySense = examplesObj.by_sense || {};
  Object.keys(bySense).forEach(function (key) {
    (Array.isArray(bySense[key]) ? bySense[key] : []).forEach(function (item) {
      if (!item || !item.sentence_en) return;
      const marker = item.example_id || item.sentence_en;
      if (exampleSeen[marker]) return;
      exampleSeen[marker] = true;
      exampleList.push(item);
    });
  });
  (Array.isArray(examplesObj.word_level) ? examplesObj.word_level : []).forEach(function (item) {
    if (!item || !item.sentence_en) return;
    const marker = item.example_id || item.sentence_en;
    if (exampleSeen[marker]) return;
    exampleSeen[marker] = true;
    exampleList.push(item);
  });
  const exampleHtml = exampleList.length ? '<div class="example-list">' + exampleList.map(function (item) {
    const zh = item.sentence_zh ? '<p class="example-zh">' + esc(item.sentence_zh) + '</p>' : '';
    return '<article class="example-item"><p class="example-en">' + markOccurrences(item.sentence_en, lemma) + '</p>' + zh + '</article>';
  }).join('') + '</div>' : '<p class="study-detail-empty">暂无例句</p>';

  const forms = Array.isArray(word.forms) ? word.forms : [];
  const formsHtml = forms.length ? '<div class="family-grid">' + forms.map(function (form) {
    return '<div><span class="family-word">' + esc(form.form || '—') + '</span><div class="family-type">' + esc(form.type || '词形') + '</div></div>';
  }).join('') + '</div>' : '<p class="study-detail-empty">暂无词形变化</p>';
  const root = word.root && (word.root.text || word.root.morpheme_uid || word.root.meaning_zh) ? word.root : null;
  const rootHtml = root ? '<div class="root-line"><span class="root-chip">' + esc(root.text || root.morpheme_uid || '词根') + '</span>' +
    (root.meaning_zh ? '<span class="root-meaning">' + esc(root.meaning_zh) + '</span>' : '') +
    (root.origin ? '<span class="root-origin">' + esc(root.origin) + '</span>' : '') + '</div>' : '<p class="study-detail-empty">暂无词根</p>';

  const relations = word.relations || {};
  const relationGroups = [];
  if (Array.isArray(relations.synonyms) && relations.synonyms.length) relationGroups.push({ label: '近义', items: relations.synonyms });
  if (Array.isArray(relations.antonyms) && relations.antonyms.length) relationGroups.push({ label: '反义', items: relations.antonyms });
  if (Array.isArray(relations.lookalikes) && relations.lookalikes.length) relationGroups.push({ label: '形近', items: relations.lookalikes });
  const relationHtml = relationGroups.length ? relationGroups.map(function (group) {
    const items = group.items.map(function (item) {
      const tail = item.gloss_zh || item.pos || '';
      return '<div class="relation-item"><strong>' + esc(item.lemma || item.word_id) + '</strong><span>' + esc(tail) + '</span></div>';
    }).join('');
    return '<div class="relation-group"><p class="relation-label">' + esc(group.label) + '</p><div class="relation-items">' + items + '</div></div>';
  }).join('') : '<p class="study-detail-empty">暂无近反义词</p>';

  return '<section class="entry-section study-entry-section" aria-labelledby="study-meaning-heading"><div class="entry-aside"><p class="entry-no">01</p><h2 id="study-meaning-heading">释义</h2></div>' + senseHtml + '</section>' +
    '<section class="entry-section study-entry-section" aria-labelledby="study-context-heading"><div class="entry-aside"><p class="entry-no">02</p><h2 id="study-context-heading">例句</h2></div>' + exampleHtml + '</section>' +
    '<section class="entry-section study-entry-section" aria-labelledby="study-family-heading"><div class="entry-aside"><p class="entry-no">03</p><h2 id="study-family-heading">词形与词根</h2></div><div class="study-family-groups">' +
    '<div class="study-detail-group"><h3 class="study-minor-title">词形变化</h3>' + formsHtml + '</div>' +
    '<div class="study-detail-group"><h3 class="study-minor-title">词根</h3>' + rootHtml + '</div></div></section>' +
    '<section class="entry-section study-entry-section" aria-labelledby="study-relations-heading"><div class="entry-aside"><p class="entry-no">04</p><h2 id="study-relations-heading">近反义词</h2></div>' + relationHtml + '</section>';
}
function studyWordHeaderHtml(st) {
  const word = st.word || {};
  const lemma = word.lemma || st.wordFor || '';
  const phonetics = [];
  if (word.phonetic_uk) phonetics.push('<span><b>UK</b>' + esc(word.phonetic_uk) + '</span>');
  if (word.phonetic_us) phonetics.push('<span><b>US</b>' + esc(word.phonetic_us) + '</span>');
  const facts = [];
  if (word.freq_band) facts.push('<span>' + esc('词频 ' + word.freq_band) + '</span>');
  if (word.freq_rank !== null && word.freq_rank !== undefined) facts.push('<span>' + esc('词频排名 ' + word.freq_rank) + '</span>');
  (Array.isArray(word.tags) ? word.tags : []).forEach(function (tag) { facts.push('<span>' + esc(tag) + '</span>'); });
  return '<header class="word-header study-word-head"><div>' +
    '<div class="word-title-row"><h1 class="word-lemma">' + esc(lemma) + '</h1><button class="word-speak" type="button" data-speak="' + esc(lemma) + '" aria-label="播放 ' + esc(lemma) + ' 发音">' + icon('volume') + '</button></div>' +
    (phonetics.length ? '<div class="word-phon-row">' + phonetics.join('') + '</div>' : '') +
    (facts.length ? '<div class="word-facts">' + facts.join('') + '</div>' : '') +
    '</div></header>';
}
function studySkippedNoteHtml() {
  return '<div class="study-skipped-note" role="status">' + icon('check') + '<p>已移出当前的学习和复习，之后可在秒杀名单里逐个恢复。<a class="text-link" href="/app/quick-known" data-go="quick-known">去秒杀名单</a>找它。</p></div>';
}
function studyNextFooter(st) {
  const errorHtml = st.nextError ? '<div class="study-inline-error study-next-error" role="alert"><p class="study-inline-title">还没有进入下一个</p><p>' + esc(st.nextError) + '</p></div>' : '';
  const busy = !!st.nextBusy;
  const label = busy ? '正在进入下一个…' : (st.nextError ? '重试下一个' : '下一个');
  return '<footer class="study-detail-footer">' + errorHtml +
    '<button class="btn btn--primary study-next" type="button" data-study-action="next"' + (busy ? ' disabled aria-busy="true"' : '') + '>' + label + (busy ? '' : icon('arrow-right')) + '</button>' +
    '<p class="study-next-hint">' + (busy ? '请求已发出，请稍候。' : '看完详情后，再进入下一个。') + '</p></footer>';
}
function studyDetailHtml(st) {
  const footer = studyNextFooter(st);
  const skipped = st.lastChoice === 'instant' ? studySkippedNoteHtml() : '';
  if (st.wordStatus === 'loading' || st.wordStatus === 'idle') {
    return '<section class="study-v3-card study-detail-card" aria-busy="true"><div class="study-loading study-detail-loading" role="status"><span class="loading-dot" aria-hidden="true"></span><p>正在读取词条详情…</p></div>' + footer + '</section>';
  }
  if (st.wordStatus === 'error') {
    return '<section class="study-v3-card study-detail-card"><div class="study-inline-error study-detail-error" role="alert">' +
      '<p class="study-inline-title">详情加载失败</p><p>' + esc(st.wordError || '网络连接失败，请稍后重试。') + '</p>' +
      '<div class="study-inline-actions"><button class="btn btn--primary" type="button" data-study-action="retry-word">重试加载</button></div>' +
      '<p class="study-inline-note">重试只会再读取一次词条；你的选择已经记下，也可以直接进入下一个。</p></div>' + skipped + footer + '</section>';
  }
  if (st.wordStatus === 'missing') {
    return '<section class="study-v3-card study-detail-card"><div class="study-detail-missing">' +
      '<p class="study-detail-kicker">词条详情</p><h1 class="study-answer-word">暂无词条信息</h1>' +
      '<p class="study-detail-missing-copy">词库里暂时没有这个词的详细资料，可以继续下一个。</p>' +
      '<p class="study-missing-id">' + esc(st.wordFor || '') + '</p></div>' + skipped + footer + '</section>';
  }
  const word = st.word || {};
  return '<article class="study-v3-card study-detail-card">' +
    '<p class="study-detail-kicker">词条详情</p>' + studyWordHeaderHtml(st) + skipped +
    '<div class="study-detail-body">' + studyDetailSectionsHtml(word, word.lemma || st.wordFor || '') + '</div>' + footer + '</article>';
}
function renderStudy(st) {
  if (!st || st !== studyState) return;
  const page = $('#screen-review .study-page');
  if (!page) return;
  const view = st.view || {};
  const head = view.current_head || null;
  if (view.closed || !head) {
    page.innerHTML = studyCompleteHtml(view);
    if (st.focusComplete) {
      st.focusComplete = false;
      const complete = $('[data-study-complete]', page);
      if (complete) complete.focus();
    }
    return;
  }
  page.innerHTML = studyTopHtml(view) + (head.phase === 'detail' ? studyDetailHtml(st) : studyAnswerHtml(st));
  paintProfile();
  if (head.phase === 'answer') { studyUpdateTimerDom(st); studyArmTimer(st); }
}

async function startStudy(seq) {
  stopStudyTimer(studyState);
  studySession++;
  const epoch = studySession;
  studyState = null;
  currentWordDetail = null;
  let view = await api('/srs/today');
  if (seq !== routeSeq || epoch !== studySession) return;
  if (!view || !view.has_plan) {
    view = await api('/srs/study/enter', { method: 'POST' });
    if (seq !== routeSeq || epoch !== studySession) return;
  }
  const st = makeStudyState(view);
  studyState = st;
  paintRailPlan(view);
  setLoading(false);
  const head = view.current_head || null;
  if (view.closed || !head) { st.focusComplete = true; renderStudy(st); return; }
  await studyLoadWord(st, head.word_id);
}

async function studyLoadWord(st, wordId) {
  if (st !== studyState) return;
  stopStudyTimer(st);
  st.wordFor = wordId;
  st.word = null;
  st.wordStatus = 'loading';
  st.wordError = '';
  st.startedAt = null;
  st.elapsed = 0;
  st.timerDone = false;
  st.frame = 0;
  currentWordDetail = null;
  renderStudy(st);
  let detail;
  try { detail = await getWordDetail(wordId); }
  catch (err) {
    if (st !== studyState || st.wordFor !== wordId) return;
    if (err && err.authLost) return;
    if (err && err.status === 404) st.wordStatus = 'missing';
    else { st.wordStatus = 'error'; st.wordError = getErrorText(err); }
    renderStudy(st);
    return;
  }
  if (st !== studyState || st.wordFor !== wordId) return;
  st.word = detail;
  st.wordStatus = 'ready';
  currentWordDetail = detail;
  renderStudy(st);
}

function studySubmitErrorText(err) {
  if (err && err.network) return '网络连接中断，这次提交还没有确认。请重试。';
  if (err && (err.status === 503 || err.code === 90002)) return '记忆计算暂时不可用，这次没有记入。请重试。';
  return getErrorText(err);
}
function studyNextErrorText(err) {
  if (err && err.network) return '网络连接中断，下一个还没有确认。请重试。';
  return getErrorText(err);
}
function chooseStudyChoice(choice) {
  const st = studyState;
  if (!st || !st.view || !st.view.current_head || st.view.current_head.phase !== 'answer') return;
  if (st.pending || st.busy) return;
  if (st.wordStatus !== 'ready' && st.wordStatus !== 'missing') return;
  if (!Object.prototype.hasOwnProperty.call(STUDY_CHOICES, choice)) return;
  const head = st.view.current_head;
  const elapsed = Math.min(studyLimit(st), Math.max(0, Math.floor(studyElapsed(st))));
  st.elapsed = elapsed;
  st.startedAt = null;
  st.timerDone = true;
  stopStudyTimer(st);
  st.pending = { word_uid: head.word_id, choice: choice, elapsed_ms: elapsed, operation_id: newOperationId() };
  st.error = '';
  submitStudyAnswer(st);
}
async function submitStudyAnswer(st) {
  if (st !== studyState || !st.pending || st.busy) return;
  const payload = st.pending;
  st.busy = true;
  st.error = '';
  st.nextError = '';
  st.settling = Number(st.view.answered_count || 0) + 1 >= Number(st.view.total_items || 0);
  renderStudy(st);
  try {
    const view = await api('/srs/study/answer', { method: 'POST', body: payload });
    if (st !== studyState) return;
    st.lastChoice = payload.choice;
    st.focusComplete = !!(view.closed || !view.current_head);
    paintRailPlan(view);
    adoptStudyView(st, view);
  } catch (err) {
    if (st !== studyState) return;
    st.busy = false;
    if (err && err.authLost) return;
    if (err && (err.status === 409 || err.code === 10002 || err.status === 400)) {
      st.pending = null;
      toast('学习队列已经更新，正在重新加载。');
      handleRoute();
      return;
    }
    st.settling = false;
    st.error = studySubmitErrorText(err);
    renderStudy(st);
  }
}
function adoptStudyView(st, view) {
  if (st !== studyState) return;
  stopStudyTimer(st);
  st.view = view;
  st.pending = null;
  st.busy = false;
  st.error = '';
  st.nextBusy = false;
  st.nextError = '';
  st.settling = false;
  st.startedAt = null;
  st.elapsed = 0;
  st.timerDone = false;
  st.frame = 0;
  const head = view.current_head || null;
  window.scrollTo(0, 0);
  if (!head || view.closed) {
    st.word = null;
    st.wordFor = null;
    st.wordStatus = 'idle';
    st.wordError = '';
    currentWordDetail = null;
    st.focusComplete = true;
    renderStudy(st);
    return;
  }
  if (head.phase === 'detail' && st.wordFor === head.word_id && (st.wordStatus === 'ready' || st.wordStatus === 'missing')) {
    renderStudy(st);
    return;
  }
  studyLoadWord(st, head.word_id);
}
async function submitStudyNext(st) {
  if (st !== studyState || st.nextBusy) return;
  const head = st.view.current_head;
  if (!head || head.phase !== 'detail' || st.busy) return;
  st.nextBusy = true;
  st.nextError = '';
  renderStudy(st);
  try {
    const view = await api('/srs/study/next', { method: 'POST', body: { word_uid: head.word_id } });
    if (st !== studyState) return;
    st.nextBusy = false;
    st.lastChoice = '';
    st.focusComplete = !!(view.closed || !view.current_head);
    paintRailPlan(view);
    adoptStudyView(st, view);
  } catch (err) {
    if (st !== studyState) return;
    st.nextBusy = false;
    if (err && err.authLost) return;
    if (err && (err.status === 409 || err.code === 10002)) {
      toast('学习队列已经更新，正在重新加载。');
      handleRoute();
      return;
    }
    st.nextError = studyNextErrorText(err);
    renderStudy(st);
  }
}
function handleStudyAction(action) {
  const st = studyState;
  if (!st || !st.view || !st.view.current_head) return;
  const head = st.view.current_head;
  if (action === 'retry-answer') {
    if (st.pending && !st.busy) submitStudyAnswer(st);
    return;
  }
  if (action === 'retry-word') {
    if (st.busy) return;
    if (head.phase === 'answer' || head.phase === 'detail') studyLoadWord(st, head.word_id);
    return;
  }
  if (action === 'next') submitStudyNext(st);
}

function quickKnownPhoneticsHtml(word) {
  if (!word) return '';
  const bits = [];
  if (word.phonetic_uk) bits.push('<span><b>UK</b>' + esc(word.phonetic_uk) + '</span>');
  if (word.phonetic_us) bits.push('<span><b>US</b>' + esc(word.phonetic_us) + '</span>');
  return bits.length ? '<p class="quick-known-phon">' + bits.join('') + '</p>' : '';
}

function quickKnownCurrentPage() {
  const raw = new URLSearchParams(location.search).get('page') || '1';
  return /^[1-9][0-9]*$/.test(raw) ? Number(raw) : 1;
}

function paintQuickKnownRestore(wordId) {
  const body = $('#quickKnownBody');
  if (!body || !wordId) return;
  const restore = state.quickKnownRestores[wordId] || {};
  $$('.quick-known-item', body).forEach(function (row) {
    if (row.dataset.quickWord !== wordId) return;
    const button = $('[data-quick-restore]', row);
    if (!button) return;
    button.disabled = !!restore.busy;
    button.textContent = restore.busy ? '恢复中…' : '恢复';
    button.setAttribute('aria-busy', restore.busy ? 'true' : 'false');
    let error = $('.quick-known-restore-error', row);
    if (restore.error) {
      button.setAttribute('aria-describedby', 'quickRestoreError-' + wordId);
      if (!error) {
        error = document.createElement('p');
        error.className = 'quick-known-restore-error';
        error.id = 'quickRestoreError-' + wordId;
        error.setAttribute('role', 'alert');
        const meta = $('.quick-known-meta', row);
        if (meta) meta.appendChild(error);
      }
      error.textContent = restore.error;
    } else {
      button.removeAttribute('aria-describedby');
      if (error) error.remove();
    }
  });
}

function removeQuickKnownRow(wordId) {
  const body = $('#quickKnownBody');
  if (!body) return;
  const row = $$('.quick-known-item', body).filter(function (item) { return item.dataset.quickWord === wordId; })[0];
  if (!row) return;
  row.remove();
  state.quickKnownTotal = Math.max(0, Number(state.quickKnownTotal || 0) - 1);
  setText('#quickKnownCount', '共 ' + formatCount(state.quickKnownTotal) + ' 个词');
  const offset = (Math.max(1, Number(state.quickKnownPage || 1)) - 1) * Math.max(1, Number(state.quickKnownPageSize || 20));
  $$('.quick-known-item', body).forEach(function (item, index) {
    const number = $('.quick-known-index', item);
    if (number) number.textContent = String(offset + index + 1).padStart(2, '0');
  });
}

async function refreshQuickKnownAfterRestore(restored) {
  const seq = routeSeq;
  const page = quickKnownCurrentPage();
  try {
    const data = await api('/srs/quick-known?page=' + page + '&page_size=20');
    if (seq !== routeSeq || routeNameFromLocation() !== 'quick-known') return;
    const total = Number(data && data.total || 0);
    const items = Array.isArray(data && data.items) ? data.items : [];
    if (page > 1 && total > 0 && !items.length) {
      navigate('quick-known', { page: page - 1 }, { replace: true });
      return;
    }
    paintQuickKnown(data);
  } catch (err) {
    if (err && err.authLost) return;
    if (seq !== routeSeq || routeNameFromLocation() !== 'quick-known') return;
    toast((restored ? '恢复已提交，但名单刷新失败：' : '名单刷新失败：') + getErrorText(err), 'error');
    const body = $('#quickKnownBody');
    const rows = body ? $$('.quick-known-item', body) : [];
    if (page > 1 && !rows.length && Number(state.quickKnownTotal || 0) > 0) {
      navigate('quick-known', { page: page - 1 }, { replace: true });
    } else if (!Number(state.quickKnownTotal || 0)) {
      paintQuickKnown({ total: 0, page: 1, page_size: Number(state.quickKnownPageSize || 20), items: [] });
    }
  }
}

async function restoreQuickKnownWord(wordId) {
  if (!wordId) return;
  const existing = state.quickKnownRestores[wordId];
  if (existing && existing.busy) return;
  state.quickKnownRestores[wordId] = { busy: true, error: '' };
  paintQuickKnownRestore(wordId);
  let result;
  try {
    result = await api('/srs/quick-known/' + encodeURIComponent(wordId) + '/restore', { method: 'POST' });
  } catch (err) {
    if (err && err.authLost) { delete state.quickKnownRestores[wordId]; return; }
    state.quickKnownRestores[wordId] = { busy: false, error: getErrorText(err) };
    paintQuickKnownRestore(wordId);
    return;
  }
  delete state.quickKnownRestores[wordId];
  if (routeNameFromLocation() !== 'quick-known') return;
  const restored = !!(result && result.restored === true);
  if (restored) {
    toast('已恢复学习；之后会按正常规则进入学习候选');
    removeQuickKnownRow(wordId);
  } else {
    toast('这个词已不在秒杀名单中，已为你刷新名单。');
  }
  await refreshQuickKnownAfterRestore(restored);
}

function paintQuickKnown(data) {
  const total = Number(data && data.total || 0);
  const current = Math.max(1, Number(data && data.page || 1));
  const size = Math.max(1, Number(data && data.page_size || 20));
  const pages = Math.max(1, Math.ceil(total / size));
  const items = Array.isArray(data && data.items) ? data.items : [];
  state.quickKnownTotal = total;
  state.quickKnownPage = current;
  state.quickKnownPageSize = size;
  setText('#quickKnownSummary', '已记住的词会离开当前的学习和复习；之后可在这里逐个恢复到学习。');
  setText('#quickKnownCount', '共 ' + formatCount(total) + ' 个词');
  const body = $('#quickKnownBody');
  if (!body) return;
  if (!total) {
    body.innerHTML = '<div class="quick-known-empty"><p class="folio">QUICK KNOWN</p><h2 class="quick-known-empty-title">还没有「秒了」的词</h2>' +
      '<p>在今日学习里点「秒了」，这个词会进入秒杀名单。之后可在名单里逐个恢复到学习。</p>' +
      '<div class="quick-known-empty-actions"><a class="btn btn--primary" href="/app/review" data-go="review">去今日学习' + icon('arrow-right') + '</a>' +
      '<a class="btn btn--outline" href="/app/today" data-go="today">回到今天</a></div></div>';
    paintProfile();
    return;
  }
  if (!items.length) {
    body.innerHTML = '<div class="quick-known-empty"><p class="folio">OUT OF RANGE</p><h2 class="quick-known-empty-title">这一页没有词</h2>' +
      '<p>秒杀名单共有 ' + formatCount(total) + ' 个词，这个页码已经超出范围。</p>' +
      '<button class="btn btn--primary" type="button" data-quick-page="1">回到第一页</button></div>';
    paintProfile();
    return;
  }
  const present = {};
  items.forEach(function (item) { present[String(item.word_id || '')] = true; });
  Object.keys(state.quickKnownRestores).forEach(function (id) {
    if (!present[id]) delete state.quickKnownRestores[id];
  });
  const offset = (current - 1) * size;
  const listHtml = items.map(function (item, index) {
    const word = item.word || null;
    const wordId = String(item.word_id || '');
    const lemma = word && word.lemma ? word.lemma : (item.word_id || '未知词条');
    const pos = word && word.pos ? '<span class="pos">' + esc(word.pos) + '</span>' : '';
    const gloss = word && word.gloss_zh ? esc(word.gloss_zh) : '<span class="quick-known-missing-copy">暂无词条信息</span>';
    const restore = state.quickKnownRestores[wordId] || {};
    const errorHtml = restore.error ? '<p class="quick-known-restore-error" id="quickRestoreError-' + esc(wordId) + '" role="alert">' + esc(restore.error) + '</p>' : '';
    const describedBy = restore.error ? ' aria-describedby="quickRestoreError-' + esc(wordId) + '"' : '';
    return '<article class="quick-known-item" data-quick-word="' + esc(wordId) + '">' +
      '<span class="quick-known-index">' + String(offset + index + 1).padStart(2, '0') + '</span>' +
      '<div class="quick-known-main">' +
      '<div class="quick-known-lemma-row"><h2 class="quick-known-lemma">' + esc(lemma) + '</h2>' + pos + '</div>' +
      quickKnownPhoneticsHtml(word) +
      '<p class="quick-known-gloss">' + gloss + '</p>' +
      (word ? '' : '<p class="quick-known-id">' + esc(item.word_id || '') + '</p>') +
      '</div>' +
      '<div class="quick-known-meta"><span>不再复习</span><time datetime="' + esc(item.skipped_at || '') + '">' + esc(formatDateTime(item.skipped_at)) + '</time>' +
      '<button class="btn btn--outline btn--sm quick-known-restore" type="button" data-quick-restore="' + esc(wordId) + '" aria-label="恢复 ' + esc(lemma) + ' 到学习" aria-busy="' + (restore.busy ? 'true' : 'false') + '"' + (restore.busy ? ' disabled' : '') + describedBy + '>' + (restore.busy ? '恢复中…' : '恢复') + '</button>' +
      errorHtml + '</div>' +
      '</article>';
  }).join('');
  const prev = '<button class="btn btn--outline btn--sm" type="button" data-quick-page="' + (current - 1) + '"' + (current > 1 ? '' : ' disabled') + '>' + icon('arrow-left') + '上一页</button>';
  const next = '<button class="btn btn--outline btn--sm" type="button" data-quick-page="' + (current + 1) + '"' + (current < pages ? '' : ' disabled') + '>下一页' + icon('arrow-right') + '</button>';
  body.innerHTML = '<div class="quick-known-list">' + listHtml + '</div>' +
    '<nav class="quick-known-pagination" aria-label="秒杀名单分页">' + prev + '<span class="pager-status">第 ' + current + ' / ' + pages + ' 页</span>' + next + '</nav>';
  paintProfile();
}

async function renderQuickKnown(seq) {
  const page = quickKnownCurrentPage();
  const data = await api('/srs/quick-known?page=' + page + '&page_size=20');
  if (seq !== routeSeq) return;
  paintQuickKnown(data);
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
  var authEmail = $('#auth-email');
  if (authEmail) authEmail.addEventListener('input', function () {
    if (authEmailValue() !== authCodeCooldownEmail) authCodeRequested = false;
    paintAuthEmailCodeState();
  });
  var authEmailCode = $('#auth-email-code');
  if (authEmailCode) authEmailCode.addEventListener('input', function () {
    var digits = this.value.replace(/\D/g, '').slice(0, 6);
    if (this.value !== digits) this.value = digits;
  });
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
document.addEventListener('change', function (event) {
  try { onWordChecklistChange(event); }
  catch (err) { if (!(err && err.authLost)) toast(getErrorText(err), 'error'); }
});
window.addEventListener('popstate', function () { handleRoute(); });
document.addEventListener('visibilitychange', function () {
  if (document.visibilityState === 'visible' && authRecord) {
    // A quiet background refresh is not required here; API calls refresh on demand.
  }
});
