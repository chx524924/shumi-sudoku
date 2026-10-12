/* ===== 数谜 ShuMi — 统一通关祝贺条（数独 / 数谜 通用）=====
 * 完成不再弹覆盖式弹窗，改为在棋盘正上方显示一条祝贺条：
 *   🎉 恭喜完成！用时 MM:SS · 错误 N   [新游戏] [返回大厅]
 * 用法：WinBar.show(boardWrapEl, { time, mistakes, level, onAgain, onHome, homeLabel })
 *       WinBar.clear(boardWrapEl)
 */
(function (global) {
  'use strict';

  function fmt(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return m + ':' + s;
  }

  function mountOf(target) {
    if (!target) return null;
    if (target.classList && target.classList.contains('board-wrap')) return target;
    return target.querySelector ? (target.querySelector('.board-wrap') || target) : target;
  }

  function clear(target) {
    const wrap = mountOf(target);
    if (!wrap) return;
    const old = wrap.querySelector('.wb-bar');
    if (old && old.parentNode) old.parentNode.removeChild(old);
  }

  function show(target, opts) {
    opts = opts || {};
    const wrap = mountOf(target);
    if (!wrap) return null;
    clear(wrap);

    const bar = document.createElement('div');
    bar.className = 'wb-bar';
    const parts = ['<span class="wb-msg">🎉 恭喜完成！用时 <b>' + fmt(opts.time) + '</b>'];
    if (opts.mistakes != null) parts.push(' · 错误 <b>' + opts.mistakes + '</b>');
    parts.push('</span>');

    const acts = ['<span class="wb-actions">'];
    if (opts.extraBtn) acts.push('<button class="btn btn-ghost" data-act="extra">' + opts.extraBtn.label + '</button>');
    acts.push('<button class="btn btn-primary" data-act="again">新游戏</button>');
    if (opts.onHome) acts.push('<button class="btn" data-act="home">' + (opts.homeLabel || '返回大厅') + '</button>');
    acts.push('</span>');
    parts.push(acts.join(''));

    bar.innerHTML = parts.join('');
    // 插到棋盘最上方（第一个子元素），显示在棋盘正上方
    wrap.insertBefore(bar, wrap.firstChild);

    const again = bar.querySelector('[data-act="again"]');
    const home = bar.querySelector('[data-act="home"]');
    const extra = bar.querySelector('[data-act="extra"]');
    if (again) again.onclick = () => { clear(wrap); if (opts.onAgain) opts.onAgain(); };
    if (home) home.onclick = () => { clear(wrap); if (opts.onHome) opts.onHome(); };
    if (extra) extra.onclick = () => { if (opts.extraBtn && opts.extraBtn.onClick) opts.extraBtn.onClick(extra); };
    return bar;
  }

  global.WinBar = { show, clear, fmt };
})(typeof window !== 'undefined' ? window : globalThis);
