import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SWITCH_ACTIONS,
  bookActionLabel,
  bookNeedsTodayReset,
  findPlanBook,
  isBookButtonDisabled,
  isSwitchUnavailable,
  requestBookSwitch,
  switchConfirmation,
  switchFailureMessage,
  switchFallbackMessage,
  switchGuidance,
  switchMode,
  switchSuccessMessage,
  todayPlanLabel,
  withSwitchedBook
} from './book-switch.js';

const BOOKS = [
  { id: 'b1', name: '基础词书', is_current: true },
  { id: 'b2', name: '进阶词书', is_current: false }
];

function round1View(extra) {
  return Object.assign({
    has_plan: true,
    book_uid: 'b1',
    round_no: 1,
    answered_count: 3,
    total_items: 8,
    planned_n: 10,
    closed: false
  }, extra || {});
}

function round2View(extra) {
  return Object.assign({
    has_plan: true,
    book_uid: 'b1',
    round_no: 2,
    answered_count: 2,
    total_items: 5,
    planned_n: 5,
    closed: false
  }, extra || {});
}

test('todayPlanLabel follows study.book_uid/round_no, not the current-book preference', function () {
  const label = todayPlanLabel({ has_plan: true, book_uid: 'b2', round_no: 2 }, BOOKS);
  assert.equal(label.text, '今日计划来自《进阶词书》 · 今日第 2 轮');
  assert.equal(label.bookUid, 'b2');
  assert.equal(label.roundNo, 2);
  assert.equal(findPlanBook({ has_plan: true, book_uid: 'b2' }, BOOKS).name, '进阶词书');
  assert.equal(findPlanBook({ has_plan: false, book_uid: 'b2', round_no: 2 }, BOOKS), null);
  assert.equal(todayPlanLabel({ has_plan: false }, BOOKS).text, '今日计划尚未生成');
  assert.equal(todayPlanLabel({ has_plan: true }, BOOKS).text, '今日计划已生成');
});

test('guidance names the plan book and never promises a reset after the round-two switch', function () {
  const round1 = switchGuidance(round1View(), BOOKS, false);
  assert.match(round1.plan, /《基础词书》 · 今日第 1 轮/);
  assert.match(round1.note, /每天最多重置一次/);
  assert.match(round1.note, /旧学习记录仍保留/);

  const round2 = switchGuidance(round2View({ book_uid: 'b1' }), BOOKS, false);
  assert.match(round2.plan, /《基础词书》 · 今日第 2 轮/);
  assert.match(round2.note, /再换书只改当前词书，明天生效/);
  assert.match(round2.note, /第 2 轮计划不会改动/);

  assert.match(switchGuidance({ has_plan: false }, BOOKS, false).note, /还没有学习计划/);
  assert.match(switchGuidance({ has_plan: true }, BOOKS, false).note, /只支持切换当前词书/);
  assert.match(switchGuidance(round1View(), BOOKS, true).plan, /尚未确认/);
  assert.match(switchGuidance(round1View(), BOOKS, true).note, /暂时不能换书/);
  assert.match(switchGuidance({ has_plan: true, book_uid: null, round_no: null }, BOOKS, false).plan, /缺少可确认的轮次信息/);
  assert.match(switchGuidance(null, BOOKS, false).plan, /暂时无法读取/);
});

test('switchMode distinguishes old-server views, complete new views and unsafe partial views', function () {
  assert.equal(switchMode(null), 'unavailable');
  assert.equal(switchMode({ has_plan: false }), 'ready');
  assert.equal(switchMode(round1View()), 'ready');
  assert.equal(switchMode(round2View()), 'ready');
  assert.equal(switchMode({ has_plan: true }), 'legacy');
  assert.equal(switchMode({ has_plan: true, book_uid: null, round_no: null }), 'blocked');
  assert.equal(switchMode({ has_plan: true, book_uid: 'b1', round_no: 3 }), 'blocked');
  assert.equal(switchMode({ has_plan: true, book_uid: 'b1', round_no: null }), 'blocked');
});

test('round-one different-book confirmation shows progress, new round and the one-reset limit', function () {
  const prompt = switchConfirmation(round1View(), BOOKS[1], BOOKS);
  assert.equal(prompt.kind, 'reset');
  assert.equal(prompt.confirmLabel, '确认换书并重置');
  assert.match(prompt.body, /当前《基础词书》进度 3 \/ 8/);
  assert.match(prompt.body, /0 \/ 10/);
  assert.match(prompt.body, /今日第 2 轮/);
  assert.match(prompt.body, /旧学习记录仍保留/);
  assert.match(prompt.body, /今天不能再重置第二次/);
});

test('round-two different-book confirmation only changes the preference and says tomorrow', function () {
  const prompt = switchConfirmation(round2View(), BOOKS[1], BOOKS);
  assert.equal(prompt.kind, 'already_reset');
  assert.equal(prompt.confirmLabel, '仍要换书');
  assert.match(prompt.body, /今天已经重置过一次，换书明天生效/);
  assert.match(prompt.body, /进度 2 \/ 5 不变/);
  assert.match(prompt.body, /不会再开一轮或恢复旧轮/);
});

test('same-plan and no-plan switches never promise a reset', function () {
  const same = switchConfirmation(round1View(), BOOKS[0], BOOKS);
  assert.equal(same.kind, 'same_book');
  assert.match(same.body, /本来就来自这本书/);
  assert.match(same.body, /不会重置或重开/);
  assert.equal(switchConfirmation(round2View(), BOOKS[0], BOOKS).kind, 'same_book');

  const noPlan = switchConfirmation({ has_plan: false }, BOOKS[1], BOOKS);
  assert.equal(noPlan.kind, 'no_plan');
  assert.match(noPlan.body, /今天还没有学习计划/);
  assert.doesNotMatch(noPlan.body, /重置|新一轮/);
});

test('legacy server confirmation never claims a reset; blocked views cannot proceed', function () {
  const legacy = switchConfirmation({ has_plan: true }, BOOKS[1], BOOKS);
  assert.equal(legacy.kind, 'legacy');
  assert.equal(legacy.legacyJoinOnly, true);
  assert.match(legacy.body, /不支持换书重置/);
  assert.match(legacy.body, /今天的计划不会被改动/);
  assert.doesNotMatch(legacy.body, /新一轮|清零/);

  const blocked = switchConfirmation({ has_plan: true, book_uid: null, round_no: null }, BOOKS[1], BOOKS);
  assert.equal(blocked.kind, 'blocked');
  assert.equal(blocked.blocked, true);
  assert.match(blocked.body, /缺少可确认的轮次信息/);
  assert.equal(switchConfirmation(null, BOOKS[1], BOOKS).kind, 'blocked');
  assert.equal(switchConfirmation(round1View(), null, BOOKS), null);
});

test('set-book actions follow the preference and only enable the round-one mismatch recovery', function () {
  assert.equal(bookNeedsTodayReset(round1View(), BOOKS[1]), true);
  assert.equal(bookNeedsTodayReset(round1View(), BOOKS[0]), false);
  assert.equal(bookNeedsTodayReset(round2View(), BOOKS[1]), false);
  assert.equal(bookNeedsTodayReset({ has_plan: true }, BOOKS[1]), false);

  assert.equal(isBookButtonDisabled(BOOKS[0], round1View()), true);
  assert.equal(bookActionLabel(BOOKS[0], round1View()), '当前词书');
  assert.equal(isBookButtonDisabled(BOOKS[1], round1View()), false);
  assert.equal(bookActionLabel(BOOKS[1], round1View()), '设为当前词书');

  // Current preference already moved to b2, but today's round-one plan is
  // still b1 (for example after an interrupted switch or an old join).
  const recoveryView = round1View({ book_uid: 'b1' });
  const currentB2 = { id: 'b2', name: '进阶词书', is_current: true };
  assert.equal(isBookButtonDisabled(currentB2, recoveryView), false);
  assert.equal(bookActionLabel(currentB2, recoveryView), '今日计划改用本书');

  // Round two never enables that recovery; only the plan book can be selected
  // again and that is a same-book switch.
  const round2B2 = { id: 'b2', name: '进阶词书', is_current: true };
  assert.equal(isBookButtonDisabled(round2B2, round2View()), true);
  assert.equal(bookActionLabel(round2B2, round2View()), '当前词书');
  assert.equal(isBookButtonDisabled({ id: 'b1', name: '基础词书', is_current: false }, round2View({ book_uid: 'b2' })), false);

  assert.equal(isBookButtonDisabled(BOOKS[0], { has_plan: true }), true);
  assert.equal(isBookButtonDisabled(BOOKS[1], { has_plan: true }), false);
  assert.equal(isBookButtonDisabled(BOOKS[1], { has_plan: true, book_uid: null, round_no: null }), true);
  assert.equal(bookActionLabel(BOOKS[1], { has_plan: true, book_uid: null, round_no: null }), '暂不可切换');
  assert.equal(isBookButtonDisabled(BOOKS[1], null), true);
});

test('switch messages describe the actual outcome', function () {
  const resetStudy = round2View({ book_uid: 'b2', round_no: 2, answered_count: 0, total_items: 9 });
  const reset = switchSuccessMessage(SWITCH_ACTIONS.resetCreated, BOOKS[1], resetStudy, BOOKS);
  assert.match(reset, /已换到《进阶词书》/);
  assert.match(reset, /第 2 轮，新进度 0 \/ 9 待开始/);
  assert.match(reset, /旧学习记录仍保留/);

  const already = switchSuccessMessage(SWITCH_ACTIONS.alreadyReset, BOOKS[1], round2View(), BOOKS);
  assert.match(already, /今天已重置过，换书明天生效/);
  assert.match(already, /《基础词书》的第 2 轮/);
  assert.match(switchFallbackMessage(BOOKS[1]), /今天的计划没有改动/);
  assert.doesNotMatch(switchFallbackMessage(BOOKS[1]), /新一轮|已重置/);
  assert.match(switchFailureMessage({ message: '换书并发状态冲突，请重试' }, { refreshed: true }), /已刷新今天的学习计划/);
  assert.match(switchFailureMessage({ network: true }, { refreshed: false }), /未能刷新/);
});

test('only a missing /switch answer is treated as an unavailable route', function () {
  assert.equal(isSwitchUnavailable({ status: 404, code: 40001, message: '接口不存在' }), true);
  assert.equal(isSwitchUnavailable({ status: 404, code: null }), true);
  assert.equal(isSwitchUnavailable({ status: 405 }), true);
  assert.equal(isSwitchUnavailable({ status: 501 }), true);
  assert.equal(isSwitchUnavailable({ status: 404, code: 40002, message: '词书不存在' }), false);
  assert.equal(isSwitchUnavailable({ status: 500, code: 90000 }), false);
  assert.equal(isSwitchUnavailable({ network: true }), false);
  assert.equal(isSwitchUnavailable(null), false);
});

test('withSwitchedBook updates the current flag and join counters without mutating the list', function () {
  const books = [
    { id: 'b1', name: '基础', is_current: true, progress: 10 },
    { id: 'b2', name: '进阶', is_current: false, progress: 1 }
  ];
  const next = withSwitchedBook(books, 'b2', {
    is_current: true, joined: true, progress: 7, total_count: 100, learned_count: 7, completed: false
  });
  assert.notEqual(next, books);
  assert.equal(books[1].is_current, false);
  assert.equal(books[1].progress, 1);
  assert.equal(next[0].is_current, false);
  assert.equal(next[0].joined, false);
  assert.equal(next[1].is_current, true);
  assert.equal(next[1].joined, true);
  assert.equal(next[1].progress, 7);
  assert.equal(next[1].name, '进阶');
});

test('successful /switch adopts its study view and refreshes books without /join or /today', async function () {
  const calls = [];
  const freshStudy = round2View({ book_uid: 'b2', answered_count: 0, total_items: 9 });
  const freshBooks = [
    { id: 'b1', name: '基础词书', is_current: false },
    { id: 'b2', name: '进阶词书', is_current: true }
  ];
  let seenStudy = null;
  let seenBooks = null;
  const outcome = await requestBookSwitch({
    bookId: 'b2',
    switchRequest: async function (id) {
      calls.push(['switch', id]);
      return { book_id: id, is_current: true, today_plan_action: 'reset_created', study: freshStudy };
    },
    joinRequest: async function () { calls.push(['join']); throw new Error('join must not be called'); },
    readToday: async function () { calls.push(['today']); return freshStudy; },
    readBooks: async function () { calls.push(['books']); return freshBooks; },
    onStudy: function (view) { seenStudy = view; },
    onBooks: function (books) { seenBooks = books; }
  });

  assert.equal(outcome.ok, true);
  assert.equal(outcome.usedFallback, false);
  assert.equal(outcome.action, 'reset_created');
  assert.equal(outcome.study, freshStudy);
  assert.equal(outcome.books, freshBooks);
  assert.equal(outcome.booksError, null);
  assert.equal(seenStudy, freshStudy);
  assert.equal(seenBooks, freshBooks);
  assert.deepEqual(calls, [['switch', 'b2'], ['books']]);
});

test('/switch 404 falls back to /join, then reads today and books', async function () {
  const calls = [];
  const missing = { status: 404, code: 40001, message: '接口不存在' };
  const outcome = await requestBookSwitch({
    bookId: 'b2',
    switchRequest: async function () { calls.push(['switch']); throw missing; },
    joinRequest: async function (id) { calls.push(['join', id]); return { book_id: id, is_current: true }; },
    readToday: async function () { calls.push(['today']); return round1View(); },
    readBooks: async function () { calls.push(['books']); return BOOKS; }
  });
  assert.equal(outcome.ok, true);
  assert.equal(outcome.usedFallback, true);
  assert.equal(outcome.unavailableError, missing);
  assert.equal(outcome.action, null);
  assert.equal(outcome.study.round_no, 1);
  assert.deepEqual(calls, [['switch'], ['join', 'b2'], ['today'], ['books']]);
});

test('a network failure reads today and books first, without silently falling back to /join', async function () {
  const calls = [];
  const network = new Error('网络连接失败，请检查网络后重试。');
  network.network = true;
  const outcome = await requestBookSwitch({
    bookId: 'b2',
    switchRequest: async function () { calls.push(['switch']); throw network; },
    joinRequest: async function () { calls.push(['join']); throw new Error('must not join'); },
    readToday: async function () { calls.push(['today']); return round2View({ book_uid: 'b2' }); },
    readBooks: async function () { calls.push(['books']); return BOOKS; }
  });
  assert.equal(outcome.ok, false);
  assert.equal(outcome.usedFallback, false);
  assert.equal(outcome.error, network);
  assert.equal(outcome.study.book_uid, 'b2');
  assert.equal(outcome.books, BOOKS);
  assert.equal(outcome.refreshError, null);
  assert.deepEqual(calls, [['switch'], ['today'], ['books']]);
});

test('a real 404 book-not-found answer is an error, not a route-missing fallback', async function () {
  const calls = [];
  const missingBook = { status: 404, code: 40002, message: '词书不存在' };
  const outcome = await requestBookSwitch({
    bookId: 'b9',
    switchRequest: async function () { calls.push(['switch']); throw missingBook; },
    joinRequest: async function () { calls.push(['join']); throw new Error('must not join'); },
    readToday: async function () { calls.push(['today']); return round1View(); },
    readBooks: async function () { calls.push(['books']); return BOOKS; }
  });
  assert.equal(outcome.ok, false);
  assert.equal(outcome.usedFallback, false);
  assert.equal(outcome.error, missingBook);
  assert.deepEqual(calls, [['switch'], ['today'], ['books']]);
});

test('a successful switch still succeeds when the books refresh fails', async function () {
  const freshStudy = round2View({ book_uid: 'b2' });
  const outcome = await requestBookSwitch({
    bookId: 'b2',
    switchRequest: async function () {
      return { today_plan_action: 'reset_created', study: freshStudy };
    },
    joinRequest: async function () { throw new Error('must not join'); },
    readToday: async function () { throw new Error('must not re-read today'); },
    readBooks: async function () { throw new Error('词书列表刷新失败'); }
  });
  assert.equal(outcome.ok, true);
  assert.equal(outcome.study, freshStudy);
  assert.equal(outcome.books, null);
  assert.equal(outcome.booksError.message, '词书列表刷新失败');
  assert.equal(outcome.refreshError, null);
});

test('a failed legacy join also refreshes state and reports the join error', async function () {
  const calls = [];
  const joinError = new Error('加入失败');
  const outcome = await requestBookSwitch({
    bookId: 'b2',
    switchRequest: async function () { calls.push(['switch']); throw { status: 404, code: 40001 }; },
    joinRequest: async function () { calls.push(['join']); throw joinError; },
    readToday: async function () { calls.push(['today']); return round1View(); },
    readBooks: async function () { calls.push(['books']); return BOOKS; }
  });
  assert.equal(outcome.ok, false);
  assert.equal(outcome.usedFallback, true);
  assert.equal(outcome.error, joinError);
  assert.equal(outcome.study.round_no, 1);
  assert.deepEqual(calls, [['switch'], ['join'], ['today'], ['books']]);
});

test('auth-lost is rethrown and does not trigger recovery reads', async function () {
  const calls = [];
  const authLost = new Error('登录已过期');
  authLost.authLost = true;
  await assert.rejects(function () {
    return requestBookSwitch({
      bookId: 'b2',
      switchRequest: async function () { calls.push(['switch']); throw authLost; },
      joinRequest: async function () { calls.push(['join']); },
      readToday: async function () { calls.push(['today']); },
      readBooks: async function () { calls.push(['books']); }
    });
  }, function (err) { return err === authLost; });
  assert.deepEqual(calls, [['switch']]);
});
