/* 主题切换：浅色（默认）/ 深色，localStorage 持久化。全站共用，按钮用 [data-theme-toggle]。 */
(function () {
  'use strict';
  var KEY = 'shumi_theme';
  function current() { return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'; }
  function apply(t) {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem(KEY, t); } catch (e) {}
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t === 'dark' ? '#0e1116' : '#F6F3EC');
    document.querySelectorAll('[data-theme-toggle]').forEach(function (b) {
      b.textContent = t === 'dark' ? '☀ 浅色' : '☾ 深色';
      b.setAttribute('aria-label', t === 'dark' ? '切换到浅色模式' : '切换到深色模式');
    });
  }
  try { apply(localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light'); } catch (e) { apply('light'); }
  document.addEventListener('DOMContentLoaded', function () { apply(current()); });
  window.__SHUMI_THEME_SYNC__ = function () { apply(current()); };
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-theme-toggle]');
    if (b) apply(current() === 'dark' ? 'light' : 'dark');
  });
})();
