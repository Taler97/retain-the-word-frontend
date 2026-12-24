// Book-switch decisions and recovery for the app shell.
// StudyView.book_uid / round_no are the only source of truth for today's plan;
// the current-book flag from /srs/books is only a preference.

export const SWITCH_ACTIONS = Object.freeze({
  noPlan: 'no_plan',
  sameBook: 'same_book',
  resetCreated: 'reset_created',
  alreadyReset: 'already_reset'
});

function nameOf(book, fallback) {
  return (book && (book.name || book.title || book.id)) || fallback || '这本词书';
}

function hasOwn(object, key) {
  return !!object && Object.prototype.hasOwnProperty.call(object, key);
}

export function findPlanBook(view, books) {
  if (!view || !view.has_plan || !view.book_uid || !Array.isArray(books)) return null;
  for (let i = 0; i < books.length; i += 1) {
    if (books[i] && books[i].id === view.book_uid) return books[i];
  }
  return null;
}

// The visible label always names the plan book from the StudyView. A mismatch
// with the current preference is expected after a second-round book switch.
export function todayPlanLabel(view, books) {
  if (!view || !view.has_plan) {
    return { text: '今日计划尚未生成', bookUid: '', roundNo: null };
  }
  const round = Number(view.round_no);
  const roundNo = round === 1 || round === 2 ? round : null;
  const hasBook = typeof view.book_uid === 'string' && view.book_uid.length > 0;
  if (!hasBook && roundNo === null) {
    return { text: '今日计划已生成', bookUid: '', roundNo: null };
  }
  const book = findPlanBook(view, books);
  const bookName = book && book.name ? book.name : '';
  let text = hasBook ? '今日计划来自《' + (bookName || '所选词书') + '》' : '今日计划已生成';
  if (roundNo !== null) text += ' · 今日第 ' + roundNo + ' 轮';
  return { text: text, bookUid: hasBook ? String(view.book_uid) : '', roundNo: roundNo };
}

// Copy shown beside today's plan and above the book list. The plan belongs to
// StudyView, while the selected book is only a preference.
export function switchGuidance(view, books, stale) {
  if (stale) {
    return {
      plan: '今日计划状态尚未确认，请刷新页面后再试。',
      note: '为避免误重置，暂时不能换书；请刷新页面重新读取今天的学习计划。'
    };
  }
  const mode = switchMode(view);
  if (mode === 'blocked') {
    return {
      plan: '今日计划缺少可确认的轮次信息，暂时不能换书。请刷新页面后再试。',
      note: '为避免误重置，暂时不能换书；请刷新页面重新读取今天的学习计划。'
    };
  }
  if (mode === 'unavailable') {
    return {
      plan: '今日学习计划暂时无法读取，请刷新页面后再试。',
      note: '为避免误重置，暂时不能换书；请刷新页面重新读取今天的学习计划。'
    };
  }
  const plan = todayPlanLabel(view, books).text;
  if (mode === 'legacy') {
    return {
      plan: plan,
      note: '当前服务只支持切换当前词书；今天的计划不会被改动，换书重置入口暂不可用。'
    };
  }
  if (!view.has_plan) {
    return {
      plan: plan,
      note: '今天还没有学习计划，切换当前词书会影响下次开始的学习。'
    };
  }
  if (Number(view.round_no) === 1) {
    return {
      plan: plan,
      note: '换书会把今天的第 1 轮切到目标词书的新一轮（今日第 2 轮）。当前进度将清零，旧学习记录仍保留；每天最多重置一次。'
    };
  }
  return {
    plan: plan,
    note: '今天已经重置过一次。再换书只改当前词书，明天生效；今天的第 2 轮计划不会改动。'
  };
}

// ready: both plan fields are usable. legacy: an old server omitted both new
// fields, so switching must only use the old join endpoint. blocked: fields are
// present but incomplete/unexpected and a reset cannot be confirmed safely.
export function switchMode(view) {
  if (!view || typeof view !== 'object') return 'unavailable';
  if (!view.has_plan) return 'ready';
  const hasBookField = hasOwn(view, 'book_uid');
  const hasRoundField = hasOwn(view, 'round_no');
  if (!hasBookField && !hasRoundField) return 'legacy';
  const round = Number(view.round_no);
  const roundOk = round === 1 || round === 2;
  const bookOk = typeof view.book_uid === 'string' && view.book_uid.length > 0;
  return roundOk && bookOk ? 'ready' : 'blocked';
}

export function bookNeedsTodayReset(view, book) {
  return switchMode(view) === 'ready'
    && Number(view.round_no) === 1
    && !!view.book_uid
    && !!book
    && book.id !== view.book_uid;
}

export function isBookButtonDisabled(book, view) {
  if (!book || !view) return true;
  const mode = switchMode(view);
  if (mode === 'unavailable' || mode === 'blocked') return true;
  if (!book.is_current) return false;
  return !(mode === 'ready' && bookNeedsTodayReset(view, book));
}

export function bookActionLabel(book, view) {
  if (!book) return '设为当前词书';
  const mode = switchMode(view);
  if (mode === 'unavailable' || mode === 'blocked') return book.is_current ? '当前词书' : '暂不可切换';
  if (book.is_current) return bookNeedsTodayReset(view, book) ? '今日计划改用本书' : '当前词书';
  return '设为当前词书';
}

// A legacy confirmation never promises a reset. It is used only when the
// StudyView has no new fields at all (an older server); the request helper
// then falls back to the old join endpoint when /switch is unavailable.
export function switchConfirmation(view, target, books) {
  if (!target || !target.id) return null;
  const targetLabel = nameOf(target, '这本词书');
  const mode = switchMode(view);
  if (mode === 'unavailable' || mode === 'blocked') {
    return {
      kind: 'blocked',
      blocked: true,
      title: mode === 'blocked' ? '暂时不能更换词书' : '还没读到今天的学习计划',
      body: mode === 'blocked'
        ? '今天的学习计划缺少可确认的轮次信息。为避免误重置，请刷新页面后再试。'
        : '今天的学习计划暂时无法读取。请刷新页面，确认今日进度后再换书。',
      confirmLabel: '知道了'
    };
  }
  if (!view.has_plan) {
    return {
      kind: 'no_plan',
      title: '切换当前词书',
      body: '把《' + targetLabel + '》设为当前词书？今天还没有学习计划，下次开始学习时会使用这本书。',
      confirmLabel: '设为当前词书'
    };
  }
  if (mode === 'legacy') {
    return {
      kind: 'legacy',
      legacyJoinOnly: true,
      title: '切换当前词书',
      body: '把《' + targetLabel + '》设为当前词书？当前服务暂不支持换书重置；这次只会更新当前词书，今天的计划不会被改动。',
      confirmLabel: '设为当前词书'
    };
  }

  const planName = nameOf(findPlanBook(view, books), '今日词书');
  if (target.id === view.book_uid) {
    return {
      kind: 'same_book',
      title: '切换当前词书',
      body: '把《' + targetLabel + '》设为当前词书？今日计划本来就来自这本书，不会重置或重开，已学进度和旧学习记录都会保留。',
      confirmLabel: '设为当前词书'
    };
  }

  const round = Number(view.round_no);
  const answered = Number(view.answered_count || 0);
  const total = Number(view.total_items || 0);
  if (round === 1) {
    const planned = Number(view.planned_n || 0) || total;
    return {
      kind: 'reset',
      title: '换书并重置今天的计划？',
      body: '换到《' + targetLabel + '》会把今天的计划重置为新词书的新一轮：当前《' + planName + '》进度 '
        + answered + ' / ' + total + ' 将清零，新计划从 0 / ' + planned
        + ' 开始（今日第 2 轮）。旧学习记录仍保留；今天不能再重置第二次。',
      confirmLabel: '确认换书并重置'
    };
  }

  // Round 2 means today's one reset is already spent. Only the current-book
  // preference changes; the plan in progress must remain untouched.
  return {
    kind: 'already_reset',
    title: '今天已经重置过',
    body: '今天已经重置过一次，换书明天生效。继续操作只会把当前词书改为《' + targetLabel
      + '》；今天仍按《' + planName + '》的第 2 轮计划学习（进度 ' + answered + ' / ' + total
      + ' 不变），不会再开一轮或恢复旧轮。',
    confirmLabel: '仍要换书'
  };
}

export function switchSuccessMessage(action, target, study, books) {
  const name = nameOf(target, '新词书');
  if (action === SWITCH_ACTIONS.resetCreated) {
    const round = Number(study && study.round_no) || 2;
    const answered = Number((study && study.answered_count) || 0);
    const total = Number((study && study.total_items) || 0);
    return '已换到《' + name + '》，今天的计划已切到第 ' + round + ' 轮，新进度 ' + answered + ' / '
      + total + ' 待开始。旧学习记录仍保留。';
  }
  if (action === SWITCH_ACTIONS.alreadyReset) {
    const planName = nameOf(findPlanBook(study, books), '今日词书');
    return '已把《' + name + '》设为当前词书；今天已重置过，换书明天生效，今天仍按《' + planName + '》的第 2 轮计划学习。';
  }
  if (action === SWITCH_ACTIONS.sameBook) {
    return '已把《' + name + '》设为当前词书；今天的计划原本就来自这本书，进度不会重置。';
  }
  if (action === SWITCH_ACTIONS.noPlan) {
    return '已把《' + name + '》设为当前词书；今天还没有学习计划，开始学习时会使用新词书。';
  }
  return '已更新当前词书。';
}

// Used when /switch is missing (old server or flag off) and the old join
// endpoint handled the request. Never imply that today's plan was reset.
export function switchFallbackMessage(target) {
  return '换书重置入口暂不可用，已按旧版方式把《' + nameOf(target, '新词书')
    + '》设为当前词书；今天的计划没有改动。';
}

export function isSwitchUnavailable(error) {
  if (!error || error.network) return false;
  if (error.status === 405 || error.status === 501) return true;
  if (error.status !== 404) return false;
  // 40002 = book not found and 40003 = state not found are real endpoint
  // answers, not proof that the route is missing.
  if (error.code === 40002 || error.code === 40003) return false;
  return error.code === null || error.code === undefined || error.code === 40001;
}

export function switchFailureMessage(error, options) {
  const refreshed = !!(options && options.refreshed);
  if (error && error.network) {
    return '没有收到换书结果，当前状态尚未确认。'
      + (refreshed ? '已重新读取今天的学习计划，请确认当前词书后再试。' : '今天的学习计划也未能刷新，请检查网络并刷新页面后再试。');
  }
  const reason = (error && error.message) || '操作失败，请稍后重试。';
  return '换书未完成：' + reason + (refreshed ? ' 已刷新今天的学习计划，请确认当前状态后再试。' : '');
}

// Reuses the fresh join response when the books list refresh failed. It keeps
// names/categories from the known list and updates only the fields the server
// has just confirmed.
export function withSwitchedBook(books, targetId, result) {
  if (!Array.isArray(books)) return books;
  const nextCurrent = !result || result.is_current !== false;
  return books.map(function (book) {
    if (!book) return book;
    const isTarget = book.id === targetId;
    const next = Object.assign({}, book, { is_current: isTarget && nextCurrent, joined: isTarget && nextCurrent });
    if (isTarget && result) {
      ['progress', 'total_count', 'learned_count', 'completed'].forEach(function (key) {
        if (hasOwn(result, key) && result[key] !== undefined && result[key] !== null) next[key] = result[key];
      });
    }
    return next;
  });
}

function emit(options, name, value) {
  const fn = options[name];
  if (typeof fn === 'function' && value) fn(value);
}

// Primary /switch path, 404/flag-off fallback to /join, and state recovery
// after an ambiguous failure. Only authLost is rethrown; every other outcome
// is returned so the page can show the result and keep the user safe.
export async function requestBookSwitch(options) {
  const o = options || {};

  async function readBooks() {
    let books = null;
    let error = null;
    try {
      const list = await o.readBooks();
      if (Array.isArray(list)) {
        books = list;
        emit(o, 'onBooks', list);
      }
    } catch (err) {
      if (err && err.authLost) throw err;
      error = err;
    }
    return { books: books, error: error };
  }

  async function readToday() {
    let study = null;
    let error = null;
    try {
      study = await o.readToday();
      emit(o, 'onStudy', study);
    } catch (err) {
      if (err && err.authLost) throw err;
      error = err;
    }
    return { study: study, error: error };
  }

  async function refreshAfterFailure() {
    const today = await readToday();
    const books = await readBooks();
    return { study: today.study, books: books.books, error: today.error || books.error };
  }

  let result;
  try {
    result = await o.switchRequest(o.bookId);
  } catch (error) {
    if (error && error.authLost) throw error;

    if (isSwitchUnavailable(error)) {
      try {
        const joinResult = await o.joinRequest(o.bookId);
        const today = await readToday();
        const books = await readBooks();
        return {
          ok: true,
          usedFallback: true,
          unavailableError: error,
          error: null,
          result: joinResult,
          action: null,
          study: today.study,
          books: books.books,
          booksError: books.error,
          refreshError: today.error || books.error || null
        };
      } catch (joinError) {
        if (joinError && joinError.authLost) throw joinError;
        const refresh = await refreshAfterFailure();
        return {
          ok: false,
          usedFallback: true,
          unavailableError: error,
          error: joinError,
          result: null,
          action: null,
          study: refresh.study,
          books: refresh.books,
          booksError: null,
          refreshError: refresh.error
        };
      }
    }

    const refresh = await refreshAfterFailure();
    return {
      ok: false,
      usedFallback: false,
      unavailableError: null,
      error: error,
      result: null,
      action: null,
      study: refresh.study,
      books: refresh.books,
      booksError: null,
      refreshError: refresh.error
    };
  }

  let study = result && result.study ? result.study : null;
  let refreshError = null;
  if (study) emit(o, 'onStudy', study);
  else {
    const today = await readToday();
    study = today.study;
    refreshError = today.error || null;
  }
  const books = await readBooks();
  return {
    ok: true,
    usedFallback: false,
    unavailableError: null,
    error: null,
    result: result,
    action: result && result.today_plan_action,
    study: study,
    books: books.books,
    booksError: books.error,
    refreshError: refreshError
  };
}
