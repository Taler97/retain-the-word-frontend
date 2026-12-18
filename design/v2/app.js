/* Retain / 留住 v2 — visual design prototype.
   Screen routing and light demo state only. No network requests, storage, or real study writes. */
(function () {
  'use strict';

  var root = document.documentElement;
  var screens = Array.prototype.slice.call(document.querySelectorAll('.screen[data-screen]'));
  var names = new Set(screens.map(function (screen) { return screen.dataset.screen; }));
  var initialParams = new URLSearchParams(window.location.search);
  var isBare = initialParams.get('bare') === '1';
  var current = names.has(initialParams.get('screen') || '') ? initialParams.get('screen') : 'today';
  var deck = document.getElementById('deck');
  var deckCurrent = document.getElementById('deckCurrent');
  var deckLinks = Array.prototype.slice.call(document.querySelectorAll('[data-deck-link]'));

  var TITLES = {
    today: '今天', read: '阅读', word: '词条 · unexamined', notebook: '生词本', books: '词书',
    progress: '学习进度', settings: '设置', review: '复习', new: '新词',
    reader: 'Socrates and his House · 精读画布', auth: '登录'
  };

  root.classList.toggle('is-bare', isBare);

  function updateUrl(name, mode) {
    try {
      var url = new URL(window.location.href);
      url.searchParams.set('screen', name);
      if (isBare) url.searchParams.set('bare', '1');
      window.history[mode === 'push' ? 'pushState' : 'replaceState']({ screen: name }, '', url.href);
    } catch (error) { /* file URLs can restrict history in some browsers */ }
  }

  function updateDeck(name) {
    deckLinks.forEach(function (link) {
      if (link.dataset.deckLink === name) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    var activeLink = deckLinks.filter(function (link) { return link.dataset.deckLink === name; })[0];
    if (activeLink && deckCurrent) {
      var numberNode = activeLink.querySelector('.n');
      var number = numberNode ? numberNode.textContent.trim() : '';
      var label = activeLink.textContent.replace(number, '').trim();
      deckCurrent.textContent = number ? number + ' ' + label : label;
    }
  }

  function showScreen(name, options) {
    options = options || {};
    if (!names.has(name)) name = 'today';
    current = name;
    screens.forEach(function (screen) {
      var active = screen.dataset.screen === name;
      screen.classList.toggle('is-active', active);
      screen.hidden = !active;
    });
    root.dataset.screen = name;
    document.title = (TITLES[name] || '留住') + ' · 留住';
    document.querySelectorAll('[data-nav]').forEach(function (link) {
      if (link.dataset.nav === name) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    updateDeck(name);
    var skip = document.getElementById('skip-link');
    if (skip) skip.setAttribute('href', '#screen-' + name);
    if (deck && deck.open) deck.open = false;
    if (options.scroll !== false) window.scrollTo(0, 0);
    if (options.updateUrl !== false) updateUrl(name, options.push ? 'push' : 'replace');
    updateSavedUI();
  }

  function go(name) {
    showScreen(name, { push: true, scroll: true });
  }

  /* ---------------------------------------------------------------
     Toast — one quiet status line for prototype-only actions
  --------------------------------------------------------------- */
  var toast = document.getElementById('toast');
  var toastTimer = 0;
  function showToast(message) {
    if (!toast || !message) return;
    toast.textContent = message;
    toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { toast.hidden = true; }, 3000);
  }

  /* ---------------------------------------------------------------
     Notebook — filter, count, remove and the saved-word buttons
  --------------------------------------------------------------- */
  var notebookFilter = 'all';
  var removedRows = {};

  function notebookRows() {
    return Array.prototype.slice.call(document.querySelectorAll('#notebook-list .notebook-row'));
  }

  function rowLemma(row) {
    var lemma = row.querySelector('.nb-lemma');
    return lemma ? lemma.textContent.trim() : '';
  }

  function refreshNotebook() {
    var rows = notebookRows();
    var counts = { all: rows.length, reading: 0, srs: 0, manual: 0 };
    rows.forEach(function (row) {
      var source = row.dataset.source;
      counts[source] = (counts[source] || 0) + 1;
    });
    document.querySelectorAll('.notebook-tab[data-filter]').forEach(function (tab) {
      var active = tab.dataset.filter === notebookFilter;
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
      tab.tabIndex = active ? 0 : -1;
      var badge = tab.querySelector('[data-count]');
      if (badge) badge.textContent = String(counts[tab.dataset.filter] || 0);
    });
    var visibleCount = 0;
    rows.forEach(function (row) {
      var match = notebookFilter === 'all' || row.dataset.source === notebookFilter;
      row.hidden = !match;
      if (match) {
        visibleCount += 1;
        var index = row.querySelector('.nb-no');
        if (index) index.textContent = String(visibleCount).padStart(2, '0');
      }
    });
    var total = document.getElementById('notebook-total');
    if (total) total.textContent = '共 ' + rows.length + ' 个词';
    var empty = document.getElementById('notebook-empty');
    if (empty) empty.hidden = visibleCount !== 0;
  }

  function applyNotebookFilter(filter) {
    notebookFilter = filter;
    refreshNotebook();
  }

  function savedLemmaSet() {
    var set = new Set();
    notebookRows().forEach(function (row) { set.add(rowLemma(row)); });
    return set;
  }

  function setSavedButton(button, labelNode, saved, lookup) {
    if (!button) return;
    button.setAttribute('aria-pressed', saved ? 'true' : 'false');
    if (labelNode) labelNode.textContent = saved ? '已在生词本' : '加入生词本';
    if (lookup) button.setAttribute('aria-label', saved ? '已在生词本，点击从生词本移除' : '加入生词本');
    var use = button.querySelector('use');
    if (use) use.setAttribute('href', saved ? '#i-check' : '#i-plus');
  }

  function updateSavedUI() {
    var saved = savedLemmaSet();
    var lookupBtn = document.querySelector('[data-lookup-save]');
    var lookupWord = document.getElementById('lookup-word');
    var lookupLemma = lookupWord ? lookupWord.textContent.trim() : '';
    if (lookupBtn) setSavedButton(lookupBtn, lookupBtn.querySelector('[data-lookup-save-label]'), saved.has(lookupLemma), true);
    var wordBtn = document.querySelector('[data-save-word]');
    if (wordBtn) {
      var wordLemmaNode = document.querySelector('#screen-word .word-lemma');
      var wordLemma = wordLemmaNode ? wordLemmaNode.textContent.trim() : '';
      setSavedButton(wordBtn, wordBtn.querySelector('[data-save-word-label]'), saved.has(wordLemma), false);
    }
  }

  function removeNotebookRow(row) {
    var lemma = rowLemma(row);
    removedRows[lemma] = row.outerHTML;
    row.remove();
    refreshNotebook();
    updateSavedUI();
    showToast('已从生词本移除「' + lemma + '」。收藏不参与复习计划。');
  }

  function addNotebookWord(lemma) {
    var html = removedRows[lemma];
    if (!html) return false;
    var list = document.getElementById('notebook-list');
    if (!list) return false;
    list.insertAdjacentHTML('afterbegin', html);
    delete removedRows[lemma];
    refreshNotebook();
    updateSavedUI();
    return true;
  }

  function toggleSaved(lemma, lookup) {
    var saved = savedLemmaSet();
    if (saved.has(lemma)) {
      var row = notebookRows().filter(function (item) { return rowLemma(item) === lemma; })[0];
      if (row) removeNotebookRow(row);
    } else {
      addNotebookWord(lemma);
      showToast('已加入生词本「' + lemma + '」。收藏不改变复习计划。');
    }
    updateSavedUI();
    var lookupBtn = document.querySelector('[data-lookup-save]');
    if (lookup && lookupBtn) lookupBtn.focus();
  }

  /* ---------------------------------------------------------------
     Read shelf — difficulty filter and sort
  --------------------------------------------------------------- */
  var shelfFilter = 'all';
  var shelfSort = 'recommended';

  function shelfRows() {
    return Array.prototype.slice.call(document.querySelectorAll('#screen-read .shelf-row'));
  }

  function applyShelf() {
    document.querySelectorAll('[data-shelf-filter]').forEach(function (button) {
      button.setAttribute('aria-pressed', button.dataset.shelfFilter === shelfFilter ? 'true' : 'false');
    });
    document.querySelectorAll('[data-sort]').forEach(function (button) {
      button.setAttribute('aria-pressed', button.dataset.sort === shelfSort ? 'true' : 'false');
    });
    var rows = shelfRows();
    rows.sort(function (a, b) {
      var left = Number(a.dataset.order);
      var right = Number(b.dataset.order);
      return shelfSort === 'latest' ? right - left : left - right;
    });
    var list = rows[0] && rows[0].parentElement;
    if (list) rows.forEach(function (row) { list.appendChild(row); });
    rows.forEach(function (row) {
      row.hidden = shelfFilter !== 'all' && row.dataset.difficulty !== shelfFilter;
    });
  }

  /* ---------------------------------------------------------------
     Books — source filter and (prototype) current book action
  --------------------------------------------------------------- */
  function applyBookFilter(category) {
    document.querySelectorAll('[data-book-filter]').forEach(function (button) {
      button.setAttribute('aria-pressed', button.dataset.bookFilter === category ? 'true' : 'false');
    });
    var cards = Array.prototype.slice.call(document.querySelectorAll('#books-grid .book-card'));
    var visible = 0;
    cards.forEach(function (card) {
      var match = category === 'all' || card.dataset.category === category;
      card.hidden = !match;
      if (match) visible += 1;
    });
    var count = document.getElementById('books-count');
    if (count) count.textContent = visible + ' 本词书';
  }

  /* ---------------------------------------------------------------
     Settings — range, presets, switches, save state
  --------------------------------------------------------------- */
  var rangeInput = document.getElementById('dailyNewWords');
  var rangeOutput = document.getElementById('newWordCount');
  var presetButtons = Array.prototype.slice.call(document.querySelectorAll('[data-range-value]'));
  var autoSwitch = document.getElementById('autoPopupSwitch');
  var hintSwitch = document.getElementById('studyHintSwitch');
  var saveButton = document.getElementById('saveSettings');
  var saveState = document.getElementById('saveState');
  var saveStateText = document.getElementById('saveStateText');
  var saveHint = document.getElementById('saveHint');
  var saveHintDefault = saveHint ? saveHint.textContent : '';
  var persistedSettings = null;
  var pendingSettings = null;

  function readSettings() {
    return {
      daily: rangeInput ? Number(rangeInput.value) : 20,
      autoPopup: autoSwitch ? autoSwitch.getAttribute('aria-checked') === 'true' : true,
      studyHint: hintSwitch ? hintSwitch.getAttribute('aria-checked') === 'true' : true
    };
  }

  function settingsDirty() {
    return !persistedSettings || JSON.stringify(pendingSettings) !== JSON.stringify(persistedSettings);
  }

  function syncSettingsUI() {
    if (!pendingSettings) return;
    var value = pendingSettings.daily;
    if (rangeInput) {
      rangeInput.value = String(value);
      rangeInput.style.setProperty('--range-fill', (Math.min(100, Math.max(0, (value - 5) / 45 * 100))).toFixed(2) + '%');
    }
    if (rangeOutput) rangeOutput.textContent = String(value);
    presetButtons.forEach(function (button) {
      button.setAttribute('aria-pressed', Number(button.dataset.rangeValue) === value ? 'true' : 'false');
    });
    if (autoSwitch) autoSwitch.setAttribute('aria-checked', pendingSettings.autoPopup ? 'true' : 'false');
    if (hintSwitch) hintSwitch.setAttribute('aria-checked', pendingSettings.studyHint ? 'true' : 'false');
    var dirty = settingsDirty();
    if (saveState) saveState.classList.toggle('is-dirty', dirty);
    if (saveStateText) saveStateText.textContent = dirty ? '有未保存的更改' : '设置已保存';
    if (saveButton) saveButton.disabled = !dirty;
    if (saveHint && !dirty) saveHint.textContent = saveHintDefault;
  }

  function initSettings() {
    persistedSettings = readSettings();
    pendingSettings = Object.assign({}, persistedSettings);
    syncSettingsUI();
  }

  function changeDaily(value) {
    if (!pendingSettings) return;
    pendingSettings.daily = Math.min(50, Math.max(5, Number(value)));
    syncSettingsUI();
  }

  function saveSettings() {
    if (!pendingSettings || !settingsDirty()) return;
    var changed = [];
    if (pendingSettings.daily !== persistedSettings.daily) changed.push('每日新词 ' + pendingSettings.daily + ' 词 / 天');
    if (pendingSettings.autoPopup !== persistedSettings.autoPopup) changed.push('生词本自动弹窗已' + (pendingSettings.autoPopup ? '打开' : '关闭'));
    if (pendingSettings.studyHint !== persistedSettings.studyHint) changed.push('学习提示已' + (pendingSettings.studyHint ? '打开' : '关闭'));
    if (saveStateText) saveStateText.textContent = '正在保存…';
    if (saveButton) saveButton.disabled = true;
    window.setTimeout(function () {
      persistedSettings = Object.assign({}, pendingSettings);
      if (saveState) saveState.classList.remove('is-dirty');
      if (saveStateText) saveStateText.textContent = '设置已保存';
      if (saveHint && changed.length) saveHint.textContent = '已保存：' + changed.join('；') + '。只提交了改动的字段。';
      if (saveButton) saveButton.disabled = true;
    }, 420);
  }

  /* ---------------------------------------------------------------
     Study, reader tools and auth
  --------------------------------------------------------------- */
  function selectRating(button) {
    var grid = button.closest('.rating-grid');
    if (!grid) return;
    grid.querySelectorAll('[data-rating]').forEach(function (item) {
      item.setAttribute('aria-pressed', item === button ? 'true' : 'false');
    });
    var label = button.querySelector('strong');
    showToast('已选「' + (label ? label.textContent.trim() : '这一档') + '」。原型不会提交评分，也不会预估间隔。');
  }

  function selectTool(button) {
    var toolbar = button.closest('.reader-tools');
    if (!toolbar) return;
    toolbar.querySelectorAll('[data-tool]').forEach(function (item) {
      var active = item === button;
      item.setAttribute('aria-pressed', active ? 'true' : 'false');
      item.classList.toggle('tool--active', active);
    });
    var labels = { select: '选择', highlighter: '荧光笔', underline: '下划线', circle: '圈画', note: '笔记', connector: '连接线', pen: '画笔' };
    showToast('页边工具：' + (labels[button.dataset.tool] || '已选择') + ' · 设计原型不写入画布。');
  }

  function handleClick(event) {
    if (event.defaultPrevented) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    var origin = event.target;
    if (!(origin instanceof Element)) return;
    var target = origin.closest('button, a');
    if (!target || target.disabled) return;

    if (target.matches('.notebook-tab[data-filter]')) { applyNotebookFilter(target.dataset.filter); return; }
    if (target.matches('[data-book-filter]')) { applyBookFilter(target.dataset.bookFilter); return; }
    if (target.matches('[data-shelf-filter]')) { shelfFilter = target.dataset.shelfFilter; applyShelf(); return; }
    if (target.matches('[data-sort]')) { shelfSort = target.dataset.sort; applyShelf(); return; }
    if (target.matches('[data-set-book]')) {
      var card = target.closest('.book-card');
      var title = card ? card.querySelector('.book-title') : null;
      showToast('设计原型：切换至《' + (title ? title.textContent.trim() : '这本词书') + '》尚未连接服务端，当前词书保持不变。');
      return;
    }
    if (target.matches('[data-range-value]')) { changeDaily(target.dataset.rangeValue); return; }
    if (target.matches('[data-rating]')) { selectRating(target); return; }
    if (target.matches('[data-tool]')) { selectTool(target); return; }
    if (target.matches('.nb-remove')) {
      var row = target.closest('.notebook-row');
      if (row) removeNotebookRow(row);
      return;
    }
    if (target.matches('[data-lookup-save]')) {
      var lookupWord = document.getElementById('lookup-word');
      var lookupLemma = lookupWord ? lookupWord.textContent.trim() : '';
      toggleSaved(lookupLemma, true);
      return;
    }
    if (target.matches('[data-save-word]')) {
      var wordLemmaNode = document.querySelector('#screen-word .word-lemma');
      var wordLemma = wordLemmaNode ? wordLemmaNode.textContent.trim() : '';
      toggleSaved(wordLemma, false);
      return;
    }
    if (target.matches('.audio-btn')) { showToast('设计原型：发音按钮的音频占位，未连接语音服务。'); return; }
    if (target.matches('[data-scroll-to]')) {
      var notesTitle = document.getElementById(target.dataset.scrollTo);
      if (notesTitle) notesTitle.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (target.matches('.pager button:not([disabled])')) {
      showToast('设计原型：这里只展示第一页文章示例。');
      return;
    }
    if (target.matches('.reader-tools .icon-btn:not([data-tool])')) {
      if (target.querySelector('.tool-swatch')) showToast('设计原型：批注颜色切换尚未展开。');
      return;
    }
    if (target.hasAttribute('data-toast')) {
      event.preventDefault();
      showToast(target.dataset.toast);
      return;
    }
    if (target.dataset.go) {
      if (target.tagName === 'A' && target.target === '_blank') return;
      event.preventDefault();
      go(target.dataset.go);
    }
  }

  document.addEventListener('click', handleClick);

  document.addEventListener('keydown', function (event) {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (current !== 'review' && current !== 'new') return;
    var screen = document.getElementById('screen-' + current);
    if (!screen) return;
    var ratings = Array.prototype.slice.call(screen.querySelectorAll('[data-rating]'));
    var index = Number(event.key) - 1;
    if (index >= 0 && index < ratings.length) {
      event.preventDefault();
      ratings[index].click();
    }
  });

  var notebookTabs = document.querySelector('.notebook-tabs');
  if (notebookTabs) {
    notebookTabs.addEventListener('keydown', function (event) {
      var tabs = Array.prototype.slice.call(notebookTabs.querySelectorAll('.notebook-tab[data-filter]'));
      var activeIndex = tabs.indexOf(document.activeElement);
      if (activeIndex < 0) return;
      var next = activeIndex;
      if (event.key === 'ArrowRight') next = (activeIndex + 1) % tabs.length;
      else if (event.key === 'ArrowLeft') next = (activeIndex - 1 + tabs.length) % tabs.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = tabs.length - 1;
      else return;
      event.preventDefault();
      tabs[next].focus();
      tabs[next].click();
    });
  }

  if (rangeInput) {
    rangeInput.addEventListener('input', function () { changeDaily(rangeInput.value); });
  }
  if (autoSwitch) autoSwitch.addEventListener('click', function () {
    if (!pendingSettings) return;
    pendingSettings.autoPopup = autoSwitch.getAttribute('aria-checked') !== 'true';
    syncSettingsUI();
  });
  if (hintSwitch) hintSwitch.addEventListener('click', function () {
    if (!pendingSettings) return;
    pendingSettings.studyHint = hintSwitch.getAttribute('aria-checked') !== 'true';
    syncSettingsUI();
  });
  if (saveButton) saveButton.addEventListener('click', saveSettings);

  var authForm = document.getElementById('authForm');
  if (authForm) authForm.addEventListener('submit', function (event) {
    event.preventDefault();
    showScreen('today', { push: true, scroll: true });
    showToast('已用示例账号进入今天。');
  });

  window.addEventListener('popstate', function () {
    var params = new URLSearchParams(window.location.search);
    isBare = params.get('bare') === '1';
    root.classList.toggle('is-bare', isBare);
    var next = params.get('screen');
    showScreen(names.has(next || '') ? next : 'today', { updateUrl: false, scroll: true });
  });

  /* ---------------------------------------------------------------
     Boot
  --------------------------------------------------------------- */
  initSettings();
  refreshNotebook();
  applyShelf();
  applyBookFilter('all');
  showScreen(current, { updateUrl: true, scroll: false });
})();
