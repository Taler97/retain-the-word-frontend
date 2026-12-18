/* Retain / 留住 — v2 revision canvas
   Fits the fixed-size prototype iframes into the page and wires their state controls. */
(function () {
  'use strict';

  var frames = Array.prototype.slice.call(document.querySelectorAll('.screen-frame'));
  var rafId = 0;

  function fitFrames() {
    frames.forEach(function (frame) {
      var iframe = frame.querySelector('iframe');
      if (!iframe) return;
      var width = frame.getBoundingClientRect().width;
      var designW = parseFloat(iframe.getAttribute('width'));
      var designH = parseFloat(iframe.getAttribute('height'));
      if (!width || !designW || !designH) return;
      var scale = Math.min(1, width / designW);
      iframe.style.width = designW + 'px';
      iframe.style.height = designH + 'px';
      iframe.style.transform = 'scale(' + scale + ')';
      frame.style.height = Math.round(designH * scale) + 'px';
    });
  }

  function scheduleFit() {
    if (rafId) return;
    rafId = window.requestAnimationFrame(function () {
      rafId = 0;
      fitFrames();
    });
  }

  fitFrames();
  window.addEventListener('load', scheduleFit);
  window.addEventListener('resize', scheduleFit);
  if ('ResizeObserver' in window) {
    var resizeObserver = new ResizeObserver(scheduleFit);
    document.querySelectorAll('.specimen').forEach(function (node) { resizeObserver.observe(node); });
  }

  var reviewNotes = {
    recall: '回忆中 — 答案被真正收起，眼前只有单词、发音与「显示答案」。',
    reveal: '已揭示 — 答案出现之后才出现四个评分；选一个，还要点「提交评分」。',
    saved: '已提交 — 保存成功后，才显示这次评级与下次见面的日期。',
    adjusted: '评级已调整 — 你选「良好」，系统按「困难」记录，并直说是用了学习提示；下次日期随之变化。',
    degraded: '已记下，日期稍后补 — 不算失败：评分保留，日期写「稍后更新」，不要求重答。'
  };

  var settingsNotes = {
    clean: '初始 — 没有改动，保存按钮不可用；文案只说当前已保存的那一版。',
    dirty: '有未保存的更改 — 生效的仍是 20，草稿是 30。点左上角「回到今天」可看到离页确认。',
    saving: '保存中 — 表单锁定，正在提交这一版快照；此时还不能说「已保存」。',
    saved: '已保存 — 只有保存成功后，才显示「已保存，已生效」；表单与生效版本一致。',
    failed: '保存失败 — 旧值仍是 20，你填的 30 还在；说清楚没保存，并给出「重试保存」。'
  };

  function has(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function createStateSet(config) {
    var buttons = Array.prototype.slice.call(document.querySelectorAll('[data-' + config.key + '-state]'));
    var stateFrames = config.frameIds.map(function (id) { return document.getElementById(id); }).filter(Boolean);
    var readout = document.getElementById(config.readoutId);
    var openLinks = Array.prototype.slice.call(config.openLinks || []);
    var current = config.initial;

    function updateChrome() {
      buttons.forEach(function (button) {
        var value = button.dataset[config.prop];
        button.setAttribute('aria-pressed', String(value === current));
      });
      if (readout) readout.textContent = config.notes[current];
      openLinks.forEach(function (link) {
        link.setAttribute('href', './' + config.file + '?state=' + encodeURIComponent(current));
      });
    }

    function load(frame, state) {
      if (frame) frame.src = './' + config.file + '?state=' + encodeURIComponent(state);
    }

    function select(state, options) {
      if (!has(config.notes, state)) return;
      options = options || {};
      var changed = state !== current;
      current = state;
      updateChrome();
      if (!changed) return;
      stateFrames.forEach(function (frame) {
        if (options.source && frame === options.source) return;
        load(frame, state);
      });
    }

    buttons.forEach(function (button) {
      button.addEventListener('click', function () {
        select(button.dataset[config.prop], {});
      });
    });

    window.addEventListener('message', function (event) {
      var data = event.data;
      if (!data || data.source !== config.source) return;
      if (!has(config.notes, data.state)) return;
      var source = stateFrames.filter(function (frame) {
        return frame.contentWindow === event.source;
      })[0] || null;
      select(data.state, { source: source });
    });

    updateChrome();
  }

  createStateSet({
    key: 'review',
    prop: 'reviewState',
    source: 'revision-review',
    file: 'review.html',
    initial: 'recall',
    notes: reviewNotes,
    frameIds: ['review-desktop', 'review-mobile'],
    readoutId: 'review-readout',
    openLinks: document.querySelectorAll('#review .specimen-open')
  });

  createStateSet({
    key: 'settings',
    prop: 'settingsState',
    source: 'revision-settings',
    file: 'settings-states.html',
    initial: 'clean',
    notes: settingsNotes,
    frameIds: ['settings-desktop', 'settings-mobile'],
    readoutId: 'settings-readout',
    openLinks: document.querySelectorAll('#settings .specimen-open')
  });
})();
