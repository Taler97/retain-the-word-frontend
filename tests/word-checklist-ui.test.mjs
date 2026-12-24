import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath) => readFileSync(path.join(root, relativePath), 'utf8');
const main = read('app/main.js');
const html = read('app/index.html');
const css = read('app/app.css');

test('今日页为词汇清单预留独立区域，默认隐藏且不在加载前阻塞页面', () => {
  assert.match(html, /<section id="wordChecklist"[^>]*aria-label="新用户词汇清单"[^>]*hidden><\/section>/);
  assert.ok(main.includes("api('/srs/word-checklist')"));
  for (const state of ['available', 'completed', 'skipped']) {
    assert.ok(main.includes(`state === '${state}'`), `缺少 ${state} 分支`);
  }
  assert.ok(main.includes('else {') && main.includes("wc.mode = 'hidden'"), '未知或不满足条件的状态隐藏');
  assert.ok(main.includes('section.hidden = true'));
  assert.ok(main.includes("section.innerHTML = '';"));
});

test('邀请、勾选与跳过使用真实接口和受控 payload', () => {
  for (const copy of [
    '从《', '里勾出你认识的词，约 1–2 分钟', '只勾你确定认识的词，全部留空也可以继续。',
    '先不测试', '已跳过词汇清单', '之后也不会再自动邀请你填写这份清单。',
    '已跳过 ', '你的选择已记下。被勾出的词可以在秒杀名单里逐个恢复；其余词不受影响。',
  ]) assert.ok(main.includes(copy), `缺少文案：${copy}`);
  assert.ok(main.includes('开始') && main.includes('返回'));
  assert.ok(main.includes("api('/srs/word-checklist/' + (action === 'complete' ? 'complete' : 'skip')"));
  assert.ok(main.includes('checklist_version: data.checklist_version || WORD_CHECKLIST_VERSION'));
  assert.ok(main.includes('book_id: data.book_id'));
  assert.ok(main.includes('checked_word_ids: checked'));
  assert.ok(main.includes("data-checklist-word"));
  assert.ok(main.includes('onWordChecklistChange'));
  assert.ok(main.includes('handleWordChecklistAction'));
});

test('失败保留表单可重试，409 重读服务端终态，依赖失败隐藏而不阻塞 Today', () => {
  assert.ok(main.includes("wc.submitError = getErrorText(err)"));
  assert.ok(main.includes("err && err.status === 409"));
  assert.ok(main.includes('reloadWordChecklistAfterConflict'));
  assert.ok(main.includes("'清单状态已变化，已按服务端最新结果更新。'"));
  assert.ok(main.includes("api('/srs/word-checklist').then(function (data)"));
  assert.ok(main.includes('checklistResult.ok'));
  assert.ok(main.includes("applyWordChecklistFromData(checklist, checklistResult.data, '')"));
  assert.ok(main.includes("applyWordChecklistFromData(checklist, null, '')"));
});

test('秒杀名单每一项都有可见的「恢复」，含 word=null 旧词与 ≥44 的触达尺寸', () => {
  assert.ok(main.includes("data-quick-restore=\"' + esc(wordId) + '\""));
  assert.ok(main.includes("aria-label=\"恢复 ' + esc(lemma) + ' 到学习\""));
  assert.ok(main.includes("(restore.busy ? '恢复中…' : '恢复')"));
  assert.ok(main.includes("const lemma = word && word.lemma ? word.lemma : (item.word_id || '未知词条');"));
  assert.ok(main.includes('暂无词条信息'));
  assert.match(css, /\.quick-known-restore\s*\{[^}]*min-width:\s*64px;[^}]*min-height:\s*44px;/s);
  assert.match(css, /\.quick-known-restore\s*\{[^}]*touch-action:\s*manipulation;/s);
  assert.match(css, /@media \(max-width: 720px\)[\s\S]*?\.quick-known-restore\s*\{[^}]*min-width:\s*70px;/);
});

test('恢复逐项 loading/错误可重试，成功移除、restored:false 刷新，空页回退', () => {
  for (const snippet of [
    "api('/srs/quick-known/' + encodeURIComponent(wordId) + '/restore', { method: 'POST' })",
    "state.quickKnownRestores[wordId] = { busy: false, error: getErrorText(err) };",
    "state.quickKnownRestores[wordId] = { busy: true, error: '' };",
    'restoreQuickKnownWord',
    'paintQuickKnownRestore',
    'refreshQuickKnownAfterRestore',
    "result && result.restored === true",
    '这个词已不在秒杀名单中，已为你刷新名单。',
    '已恢复学习；之后会按正常规则进入学习候选',
    'removeQuickKnownRow',
    "navigate('quick-known', { page: page - 1 }, { replace: true })",
  ]) assert.ok(main.includes(snippet), `缺少恢复逻辑：${snippet}`);
  assert.ok(main.includes('data-quick-page'));
  assert.ok(main.includes('这一页没有词'));
});

test('恢复文案更新旧口径并提供移动端布局', () => {
  assert.ok(!main.includes('永久移出学习和复习'));
  assert.ok(main.includes('已秒了的词会留在这里，可逐个恢复到学习'));
  assert.ok(main.includes('之后可在秒杀名单里逐个恢复。'));
  assert.ok(main.includes('已记住的词会离开当前的学习和复习；之后可在这里逐个恢复到学习。'));
  assert.match(css, /\.word-checklist-row\s*\{[^}]*min-height:\s*58px;/s);
  assert.match(css, /@media \(max-width: 720px\)[\s\S]*?\.word-checklist-row\s*\{[^}]*min-height:\s*62px;/);
  assert.match(css, /\.word-checklist-actions \.btn\s*\{[^}]*min-height:\s*44px;/s);
  assert.match(css, /\.word-checklist-actions--checklist \.word-checklist-submit\s*\{[^}]*flex-basis:\s*100%;/s);
});
