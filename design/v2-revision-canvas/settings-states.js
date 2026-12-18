/* Revision canvas: settings save states. Client-side demo only. */
(function () {
  'use strict';
  var STATES = ['clean', 'dirty', 'saving', 'saved', 'failed'];
  var form = document.getElementById('settings-form');
  var dailyInput = document.getElementById('daily-new');
  var highlightInput = document.getElementById('highlight');
  var highlightValue = document.getElementById('highlight-value');
  var stepButtons = Array.prototype.slice.call(document.querySelectorAll('.stepper-btn'));
  var saveArea = document.getElementById('save-area');
  var headline = document.getElementById('save-headline');
  var headlineText = document.getElementById('save-headline-text');
  var detail = document.getElementById('save-detail');
  var rule = document.getElementById('save-rule');
  var errorEl = document.getElementById('save-error');
  var saveButton = document.getElementById('save');
  var discardButton = document.getElementById('discard');
  var backLink = document.getElementById('back-link');
  var dialog = document.getElementById('leave-dialog');
  var leaveTitle = document.getElementById('leave-title');
  var leaveDesc = document.getElementById('leave-desc');
  var leaveButton = document.getElementById('leave');
  var stayButton = document.getElementById('stay');
  var state = 'clean';
  var saved = { dailyNew: 20, highlight: true };
  var draft = { dailyNew: 20, highlight: true };
  var saveTimer = null;
  var allowLeave = false;

  function copyOf(value) { return { dailyNew: value.dailyNew, highlight: value.highlight }; }
  function same(a, b) { return a.dailyNew === b.dailyNew && a.highlight === b.highlight; }
  function isValid(value) {
    return typeof value.dailyNew === 'number' && isFinite(value.dailyNew) &&
      Math.floor(value.dailyNew) === value.dailyNew && value.dailyNew >= 5 && value.dailyNew <= 100;
  }
  function summary(value) {
    return '每日新词 ' + value.dailyNew + ' 个 · 高亮生词 ' + (value.highlight ? '开' : '关');
  }
  function readForm() {
    var raw = dailyInput.value.trim();
    return { dailyNew: raw === '' ? NaN : Number(raw), highlight: highlightInput.checked };
  }
  function syncForm() {
    dailyInput.value = String(draft.dailyNew);
    highlightInput.checked = draft.highlight;
    highlightValue.textContent = draft.highlight ? '开' : '关';
  }
  function emit() {
    if (window.parent === window) return;
    window.parent.postMessage({ source: 'revision-settings', state: state }, '*');
  }

  function render() {
    document.body.dataset.saveState = state;
    var invalid = !isValid(draft);
    var locked = state === 'saving';
    var editable = state === 'dirty' || state === 'failed';
    dailyInput.disabled = locked;
    highlightInput.disabled = locked;
    stepButtons.forEach(function (button) { button.disabled = locked; });
    if (invalid) dailyInput.setAttribute('aria-invalid', 'true');
    else dailyInput.removeAttribute('aria-invalid');
    saveArea.setAttribute('aria-busy', String(locked));

    if (state === 'clean') {
      headlineText.textContent = '已保存';
      detail.textContent = '当前生效：' + summary(saved);
      rule.textContent = '改完先确认，点「保存更改」才会生效。';
    } else if (state === 'dirty') {
      headlineText.textContent = '有未保存的更改';
      detail.textContent = '当前生效的仍是：' + summary(saved) + '。';
      rule.textContent = '这些改动还没有保存；离开后将会丢失。';
    } else if (state === 'saving') {
      headlineText.textContent = '正在保存…';
      detail.textContent = '正在提交：' + summary(draft) + '。';
      rule.textContent = '表单已锁定，等服务器确认后再继续。';
    } else if (state === 'saved') {
      headlineText.textContent = '已保存，已生效';
      detail.textContent = '这次保存：' + summary(saved) + '。';
      rule.textContent = '表单和当前生效的设置是同一个版本。';
    } else if (state === 'failed') {
      headlineText.textContent = '保存失败，更改仍在';
      detail.textContent = '当前生效的仍是：' + summary(saved) + '。';
      rule.textContent = '网络恢复后，点「重试保存」即可；不必重新填写。';
    }

    var errorText = '';
    if (!invalid && state === 'failed') {
      errorText = '没有连上服务器，你刚才的更改还没有保存。请检查网络后重试。';
    }
    if (invalid) errorText = '每日新词需要是 5 到 100 之间的整数。';
    errorEl.hidden = !errorText;
    errorEl.textContent = errorText;

    discardButton.hidden = !(editable);
    saveButton.disabled = !editable || invalid;
    saveButton.textContent = state === 'saving' ? '正在保存…' : state === 'failed' ? '重试保存' : '保存更改';
    emit();
  }

  function handleControlChange() {
    if (state === 'saving') return;
    draft = readForm();
    highlightValue.textContent = highlightInput.checked ? '开' : '关';
    state = (isValid(draft) && same(draft, saved)) ? 'clean' : 'dirty';
    render();
  }

  function startSaving() {
    var snapshot = copyOf(draft);
    state = 'saving';
    render();
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(function () {
      saved = copyOf(snapshot);
      draft = copyOf(snapshot);
      state = 'saved';
      syncForm();
      render();
      headline.focus({ preventScroll: true });
    }, 900);
  }

  function openLeaveDialog() {
    if (state === 'saving') {
      leaveTitle.textContent = '还在保存中';
      leaveDesc.textContent = '服务器还没有确认这次保存。现在离开，更改可能不会被保存。';
      leaveButton.textContent = '仍然离开';
    } else {
      leaveTitle.textContent = '有尚未保存的更改';
      leaveDesc.textContent = '离开后，这次的修改不会生效。你仍然可以留在这里保存。';
      leaveButton.textContent = '放弃更改并离开';
    }
    dialog.showModal();
  }

  dailyInput.addEventListener('input', handleControlChange);
  highlightInput.addEventListener('change', handleControlChange);
  stepButtons.forEach(function (button) {
    button.addEventListener('click', function () {
      if (state === 'saving') return;
      var current = Number(dailyInput.value);
      if (!isFinite(current) || dailyInput.value.trim() === '') current = saved.dailyNew;
      current = Math.round(current) + Number(button.dataset.step);
      dailyInput.value = String(Math.max(5, Math.min(100, current)));
      handleControlChange();
    });
  });

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (state === 'saving' || state === 'clean' || state === 'saved') return;
    draft = readForm();
    if (!isValid(draft)) {
      state = 'dirty';
      render();
      dailyInput.focus();
      return;
    }
    startSaving();
  });

  discardButton.addEventListener('click', function () {
    if (state === 'saving') return;
    draft = copyOf(saved);
    state = 'clean';
    syncForm();
    render();
    dailyInput.focus();
  });

  backLink.addEventListener('click', function (event) {
    if (state === 'dirty' || state === 'failed' || state === 'saving') {
      event.preventDefault();
      openLeaveDialog();
    }
  });
  stayButton.addEventListener('click', function () { dialog.close(); });
  leaveButton.addEventListener('click', function () {
    allowLeave = true;
    dialog.close();
    window.location.href = backLink.getAttribute('href');
  });
  dialog.addEventListener('click', function (event) {
    if (event.target === dialog) dialog.close();
  });
  window.addEventListener('beforeunload', function (event) {
    if (allowLeave) return;
    if (state === 'dirty' || state === 'failed' || state === 'saving') {
      event.preventDefault();
      event.returnValue = '';
    }
  });

  // Deep links for the state specimen: ?state=clean|dirty|saving|saved|failed
  var requested = (new URLSearchParams(window.location.search).get('state') || 'clean').toLowerCase();
  if (STATES.indexOf(requested) === -1) requested = 'clean';
  if (requested === 'dirty' || requested === 'saving' || requested === 'failed') draft.dailyNew = 30;
  if (requested === 'saved') { saved.dailyNew = 30; draft.dailyNew = 30; }
  state = requested;
  syncForm();
  render();
})();