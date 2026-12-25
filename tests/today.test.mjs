import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';
import { setImmediate as flush } from 'node:timers/promises';

// Reuse the repository's existing DOM test dependency. The app stays build-free.
const { JSDOM } = createRequire(new URL('../reader/package.json', import.meta.url))('jsdom');
const html = await readFile(new URL('../app/index.html', import.meta.url), 'utf8');
const script = await readFile(new URL('../app/main.js', import.meta.url), 'utf8');
const current = { has_plan: true, total_items: 5, answered_count: 2, closed: false,
  current_head: { word_id: 'sample', phase: 'answer' } };
const fresh = { has_plan: false, total_items: 0, answered_count: 0, closed: false, current_head: null };

async function dashboard(t, overrides = {}) {
  const { window } = new JSDOM(html, { url: 'https://app.invalid/app/today', runScripts: 'outside-only' });
  t.after(() => window.close());
  window.scrollTo = () => {};
  window.sessionStorage.setItem('retain_word.auth.v2', JSON.stringify({ access_token: 'fixture' }));
  const responses = {
    '/srs/today': current,
    '/users/me/settings': { daily_remember_limit: 20 },
    '/srs/streak': { current: 3 },
    '/srs/books': [{ id: 'book', name: 'Words', is_current: true, progress: 10 }],
    '/stats/today': { new_learned: 2, reviewed_count: 0, correct_rate: null, mastered_count: 5 },
    '/srs/quick-known': { total: 3 },
    '/read/articles': { items: [{ article_uid: 'article', title: 'A < B' }] },
    ...overrides
  };
  const requests = [];
  window.fetch = async (url, options) => {
    const path = url.split('?')[0];
    requests.push([path, options.method]);
    const data = await responses[path];
    if (data instanceof Error) throw data;
    return Response.json({ code: 0, message: 'ok', data });
  };
  window.eval(script);
  await flush();
  return { find: selector => window.document.querySelector(selector), requests, responses };
}

test('today is read-only and distinguishes zero from unavailable stats', async t => {
  const { find, requests } = await dashboard(t);
  assert.ok(requests.every(([, method]) => method === 'GET'));
  assert.equal(find('#day-track').getAttribute('aria-valuenow'), '2');
  assert.equal(find('#day-reviewed').textContent, '0词');
  assert.equal(find('#day-rate').textContent, '—');
  assert.equal(find('#day-article').dataset.readerUid, 'article');
  assert.equal(find('#day-article h3').textContent, 'A < B');
  assert.equal(find('.quick-total').textContent, '3');
});

test('without a plan, show the configured goal or guide a new user to books', async t => {
  const ready = await dashboard(t, { '/srs/today': fresh });
  assert.equal(ready.find('#day-amount strong').textContent, '20');
  assert.equal(ready.find('#day-start').dataset.go, 'review');
  assert.equal(ready.find('#day-track').hidden, true);
  const empty = await dashboard(t, { '/srs/today': fresh, '/srs/books': [] });
  assert.equal(empty.find('#day-start').dataset.go, 'books');
});

test('last answer resumes detail until next closes the plan', async t => {
  const last = { ...current, answered_count: 5, current_head: { word_id: 'sample', phase: 'detail' } };
  const detail = await dashboard(t, { '/srs/today': last });
  assert.equal(detail.find('#day-start').textContent, '继续查看详情');
  assert.equal(detail.find('#day-start').dataset.go, 'review');
  const done = await dashboard(t, { '/srs/today': { ...last, closed: true, current_head: null } });
  assert.equal(done.find('#day-start').dataset.go, 'read');
});

test('slow or unavailable secondary services leave learning usable', async t => {
  const { find } = await dashboard(t, {
    '/stats/today': new Promise(() => {}),
    '/read/articles': new Error('offline'),
    '/srs/books': new Error('offline')
  });
  assert.equal(find('#appLoading').hidden, true);
  assert.equal(find('#day-start').textContent, '继续学习');
  assert.equal(find('#day-article').dataset.go, 'read');
  assert.equal(find('#day-article').dataset.readerUid, undefined);
});

test('plan request failure offers retry instead of an empty plan', async t => {
  const { find, responses } = await dashboard(t, { '/srs/today': new Error('offline') });
  assert.equal(find('#appLoading').dataset.error, '1');
  responses['/srs/today'] = current;
  find('[data-retry-route]').click();
  await flush();
  assert.equal(find('#appLoading').hidden, true);
  assert.equal(find('#day-start').textContent, '继续学习');
});
