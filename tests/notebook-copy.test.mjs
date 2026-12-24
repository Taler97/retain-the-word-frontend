import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath) => readFileSync(path.join(root, relativePath), 'utf8');

const copyFiles = [
  'app/index.html',
  'app/main.js',
  'reader/src/features/reader/WordLookup.tsx',
  'README.md',
  'reader/README.md',
];

test('生词本文案不再出现只是收藏、不影响复习的旧口径', () => {
  const legacyPhrases = [
    '只是收藏',
    '收藏夹',
    '不会改变复习计划',
    '不会改变该词的复习计划',
    '不会自动进入今天的学习计划',
    '不会加入次日队列',
    '生词本只用于收藏',
  ];
  for (const file of copyFiles) {
    const text = read(file);
    for (const phrase of legacyPhrases) {
      assert.ok(!text.includes(phrase), `${file} 仍包含旧承诺：${phrase}`);
    }
  }
});

test('生词本页写清优先范围、单次最多一半、今日已生成计划与次日不确定性', () => {
  const html = read('app/index.html');
  for (const phrase of [
    '收藏会成为优先新词',
    '收藏的词会优先安排进后续新建的学习计划',
    '单次最多占每日任务的一半',
    '今天已经生成的计划不会改变',
    '也不等于明天一定学到',
  ]) {
    assert.ok(html.includes(phrase), `app/index.html 缺少：${phrase}`);
  }
});

test('词条页、加入成功提示与阅读查词窗使用同一口径', () => {
  const main = read('app/main.js');
  for (const phrase of [
    '收藏的词会优先安排进后续新建的学习计划',
    '之后新建的学习计划会优先安排它',
    '单次最多占每日任务的一半',
    '今天已生成的计划不变',
    '也不等于明天一定学到',
  ]) {
    assert.ok(main.includes(phrase), `app/main.js 缺少：${phrase}`);
  }

  const lookup = read('reader/src/features/reader/WordLookup.tsx');
  assert.ok(
    lookup.includes('收藏的词会优先安排进后续新建的学习计划，单次最多占每日任务的一半；今天已经生成的计划不会改变，也不等于明天一定学到。'),
    '阅读查词窗缺少完整的新口径说明',
  );
  assert.ok(
    lookup.includes("showToast('已加入生词本：后续新建的学习计划会优先安排它。')"),
    '阅读查词加入成功提示不是新口径',
  );
});

test('前端没有新增加入学习或排队入口', () => {
  for (const file of ['app/index.html', 'app/main.js', 'reader/src/features/reader/WordLookup.tsx']) {
    const text = read(file);
    for (const phrase of ['加入学习', '取消排队', '只收藏不学']) {
      assert.ok(!text.includes(phrase), `${file} 不应出现新入口文案：${phrase}`);
    }
  }
});
