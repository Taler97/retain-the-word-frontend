/* Revision canvas: the review loop. Pure client-side demo, no persisted state. */
(function () {
  var card = document.getElementById('study-card');
  var views = Array.prototype.slice.call(document.querySelectorAll('[data-view]'));
  var ratingButtons = Array.prototype.slice.call(document.querySelectorAll('.rating'));
  var submitButton = document.querySelector('[data-action="submit"]');
  var revealButton = document.querySelector('[data-action="reveal"]');
  var nextButton = document.querySelector('[data-action="next"]');
  var status = document.getElementById('selection-status');
  var ratingTitle = document.getElementById('rating-title');
  var resultRating = document.querySelector('[data-result-rating]');
  var resultBanner = document.querySelector('[data-result-banner]');
  var allowed = ['recall', 'reveal', 'saved', 'adjusted', 'degraded'];
  var numericKeys = { '1': 'again', '2': 'hard', '3': 'good', '4': 'easy' };
  var ratingWords = { again: '忘记', hard: '困难', good: '良好', easy: '简单' };
  var state = 'recall';
  var selectedRating = null;
  var submitting = false;

  var RESULT_COPY = {
    saved: {
      label: '这次记录', rating: '良好', sub: '像刚见过一样', nextLabel: '下次再见',
      next: '12 月 19 日', nextSub: '3 天后', banner: '', calm: false,
      message: '评分已保存。下次见面时，我们会再问你一次。'
    },
    adjusted: {
      label: '实际采用的评级', rating: '困难', sub: '想起来很费力', nextLabel: '下次再见',
      next: '12 月 18 日', nextSub: '2 天后', calm: false,
      banner: '你选了「良好」。这次使用了学习提示，服务端按「困难」记录本次结果。',
      message: '下次见面的时间按实际采用的评级计算。'
    },
    degraded: {
      label: '这次记录', rating: '良好', sub: '像刚见过一样', nextLabel: '下次再见',
      next: '稍后更新', nextSub: '间隔暂未计算', calm: true,
      banner: '本次评分已经记下。刷新时间的计算暂时不可用，稍后会自动补上；你不需要重新作答。',
      message: '这不是评分失败。你的选择已经保存，只是下一次见面的日期还没算出来。'
    }
  };

  function emit() {
    if (window.parent === window) return;
    window.parent.postMessage({ source: 'revision-review', state: state, selected: selectedRating }, '*');
  }

  function showView(name) {
    var viewName = ['saved', 'adjusted', 'degraded'].indexOf(name) > -1 ? 'result' : name;
    views.forEach(function (view) { view.hidden = view.dataset.view !== viewName; });
    card.dataset.state = name;
  }

  function applyResult(kind) {
    var copy = RESULT_COPY[kind];
    document.querySelector('[data-result-label]').textContent = copy.label;
    resultRating.textContent = copy.rating;
    document.querySelector('[data-result-sub]').textContent = copy.sub;
    document.querySelector('[data-result-next-label]').textContent = copy.nextLabel;
    document.querySelector('[data-result-next]').textContent = copy.next;
    document.querySelector('[data-result-next-sub]').textContent = copy.nextSub;
    document.querySelector('[data-result-message]').textContent = copy.message;
    resultBanner.textContent = copy.banner;
    resultBanner.hidden = !copy.banner;
    resultBanner.classList.toggle('result-banner--calm', !!copy.calm);
  }

  function refreshControls() {
    ratingButtons.forEach(function (button) {
      button.disabled = submitting;
      button.setAttribute('aria-pressed', String(button.dataset.rating === selectedRating));
    });
    submitButton.disabled = submitting || !selectedRating;
    submitButton.textContent = submitting ? '正在记录…' : '提交评分';
  }

  function setState(next, options) {
    options = options || {};
    state = next;
    if (next === 'reveal') { selectedRating = null; submitting = false; status.textContent = ''; refreshControls(); }
    if (next === 'recall') { selectedRating = null; submitting = false; status.textContent = ''; refreshControls(); }
    if (RESULT_COPY[next]) applyResult(next);
    showView(next);
    emit();
    if (options.focus) window.requestAnimationFrame(function () { options.focus.focus(); });
  }

  revealButton.addEventListener('click', function () {
    setState('reveal', { focus: ratingTitle });
  });

  ratingButtons.forEach(function (button) {
    button.addEventListener('click', function () {
      if (state !== 'reveal' || submitting) return;
      selectedRating = button.dataset.rating;
      status.textContent = '已选择「' + ratingWords[selectedRating] + '」。按「提交评分」继续。';
      refreshControls();
      emit();
    });
  });

  submitButton.addEventListener('click', function () {
    if (state !== 'reveal' || !selectedRating || submitting) return;
    submitting = true;
    refreshControls();
    window.setTimeout(function () {
      submitting = false;
      selectedRating = null;
      refreshControls();
      setState('saved', { focus: resultRating });
    }, 420);
  });

  nextButton.addEventListener('click', function () {
    setState('recall', { focus: revealButton });
  });

  document.addEventListener('keydown', function (event) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    var el = event.target;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
    if (state === 'reveal' && numericKeys[event.key]) {
      event.preventDefault();
      var button = document.querySelector('.rating[data-rating="' + numericKeys[event.key] + '"]');
      if (button) button.click();
    }
  });

  var requested = new URLSearchParams(window.location.search).get('state');
  if (allowed.indexOf(requested) === -1) requested = 'recall';
  refreshControls();
  if (requested === 'saved' || requested === 'adjusted' || requested === 'degraded') applyResult(requested);
  state = requested;
  showView(requested);
  emit();
})();
