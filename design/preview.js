/* Retain prototype v0.1 — local screen navigation and illustrative control state only.
   No network requests, analytics, storage, or real study writes. */
(function () {
  'use strict';

  var APP_SCREENS = new Set(['today', 'read', 'word', 'notebook', 'books', 'progress', 'settings']);
  var TITLES = {
    auth: '登录', today: '今天', read: '阅读书架', word: '词条', notebook: '词库', books: '词书',
    progress: '进度', settings: '设置', review: '复习', new: '新词', reader: '阅读器'
  };
  var NAV = {
    today: 'today', review: 'today', new: 'today', settings: 'settings',
    read: 'read', reader: 'read', word: 'library', notebook: 'library', books: 'library',
    progress: 'progress', auth: null
  };

  var body = document.body;
  var appShell = document.getElementById('appShell');
  var screens = Array.from(document.querySelectorAll('.screen[data-screen]'));
  var names = new Set(screens.map(function (el) { return el.dataset.screen; }));
  var params = new URLSearchParams(window.location.search);
  var bare = params.get('bare') === '1';
  var current = params.get('screen');
  if (!names.has(current)) current = 'today';
  if (APP_SCREENS.has(current)) appShell.hidden = false; else appShell.hidden = true;
  body.classList.toggle('bare', bare);

  function activate(name) {
    if (!names.has(name)) name = 'today';
    current = name;
    body.dataset.screen = current;
    screens.forEach(function (screen) {
      screen.classList.toggle('is-active', screen.dataset.screen === current);
    });
    appShell.hidden = !APP_SCREENS.has(current);

    var nav = NAV[current] || null;
    document.querySelectorAll('.rail-link[data-nav], .mobile-bar [data-nav]').forEach(function (el) {
      if (el.dataset.nav === nav) el.setAttribute('aria-current', 'page');
      else el.removeAttribute('aria-current');
    });
    document.querySelectorAll('.preview-bar [data-go]').forEach(function (el) {
      el.setAttribute('aria-pressed', el.dataset.go === current ? 'true' : 'false');
    });

    document.title = TITLES[current] + ' · Retain 设计原型';
    try { window.scrollTo(0, 0); } catch (_) { /* not needed for static preview */ }
    if (!bare) {
      try {
        var url = new URL(window.location.href);
        url.searchParams.set('screen', current);
        url.searchParams.delete('bare');
        window.history.replaceState(null, '', url.href);
      } catch (_) { /* file URLs can restrict history in some browsers */ }
    }
  }

  function pickButton(target) {
    var group = target.closest('.rating-grid, .self-grid');
    if (!group) return false;
    var item = target.closest('.rating, .self-eval');
    if (!item || !group.contains(item)) return false;
    group.querySelectorAll('.rating, .self-eval').forEach(function (btn) {
      btn.classList.toggle('is-picked', btn === item);
    });
    return true;
  }

  function markDirty() {
    var save = document.getElementById('saveSettings');
    if (!save) return;
    save.disabled = false;
    var state = document.getElementById('saveState');
    if (state) {
      state.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#i-check"></use></svg><span>有未保存的改动</span>';
    }
    var hint = document.getElementById('saveHint');
    if (hint) hint.textContent = '这是可交互的静态原型：点击保存只演示状态变化，不会向任何接口写入数据。';
  }

  function syncRange(dirty) {
    var range = document.getElementById('dailyNewWords');
    var output = document.getElementById('newWordsValue');
    if (!range || !output) return;
    output.textContent = range.value;
    document.querySelectorAll('.quick-presets [data-range-value]').forEach(function (btn) {
      btn.setAttribute('aria-pressed', btn.dataset.rangeValue === range.value ? 'true' : 'false');
    });
    if (dirty) markDirty();
  }

  document.addEventListener('click', function (event) {
    var target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    var go = target.closest('[data-go]');
    if (go) {
      event.preventDefault();
      activate(go.dataset.go);
      return;
    }

    var rating = target.closest('.rating, .self-eval');
    if (rating && pickButton(rating)) return;

    var tab = target.closest('.notebook-tab');
    if (tab) {
      var tabs = tab.closest('.notebook-tabs');
      if (tabs) tabs.querySelectorAll('.notebook-tab').forEach(function (btn) {
        btn.setAttribute('aria-selected', btn === tab ? 'true' : 'false');
      });
      var filter = tab.dataset.filter || 'all';
      document.querySelectorAll('#screen-notebook .notebook-row').forEach(function (row) {
        row.hidden = filter !== 'all' && row.dataset.source !== filter;
      });
      return;
    }

    var sw = target.closest('.switch');
    if (sw) {
      sw.setAttribute('aria-checked', sw.getAttribute('aria-checked') === 'true' ? 'false' : 'true');
      markDirty();
      return;
    }

    var toggle = target.closest('.filter-chip, .segmented button, .range-switch button');
    if (toggle) {
      var groupSel = toggle.classList.contains('filter-chip') ? '.filter-chips' : toggle.closest('.segmented') ? '.segmented' : '.range-switch';
      var group = toggle.closest(groupSel);
      if (group) group.querySelectorAll('button[aria-pressed]').forEach(function (btn) {
        btn.setAttribute('aria-pressed', btn === toggle ? 'true' : 'false');
      });
      return;
    }

    var tool = target.closest('.tool-button[aria-pressed]');
    if (tool) {
      var bar = tool.closest('.canvas-toolbar') || document;
      bar.querySelectorAll('.tool-button[aria-pressed]').forEach(function (btn) {
        var active = btn === tool;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      return;
    }

    var preset = target.closest('[data-range-value]');
    if (preset) {
      var range = document.getElementById('dailyNewWords');
      if (!range) return;
      var before = range.value;
      range.value = preset.dataset.rangeValue;
      syncRange(range.value !== before);
      return;
    }

    var save = target.closest('#saveSettings');
    if (save) {
      if (save.disabled) return;
      save.disabled = true;
      var state = document.getElementById('saveState');
      if (state) state.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#i-circle-check"></use></svg><span>设置已保存</span>';
      var hint = document.getElementById('saveHint');
      if (hint) hint.textContent = '已演示保存成功。静态原型没有写入任何数据，也没有发出网络请求。';
      return;
    }
  });

  var daily = document.getElementById('dailyNewWords');
  if (daily) daily.addEventListener('input', function () { syncRange(true); });

  document.addEventListener('keydown', function (event) {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    var target = event.target;
    if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
    if (current === 'review' || current === 'new') {
      var max = current === 'review' ? 4 : 3;
      var index = Number(event.key) - 1;
      if (Number.isInteger(index) && index >= 0 && index < max) {
        var selector = current === 'review' ? '.rating-grid .rating' : '.self-grid .self-eval';
        var buttons = document.querySelectorAll(selector);
        if (buttons[index]) { buttons[index].click(); event.preventDefault(); }
      }
    }
  });

  syncRange(false);
  activate(current);
})();
