/* checklimit.js — 「检查」次数统一限制（每局默认 2 次）
 *
 * 适用：九联数独 / 蜂巢数独 / 数和 / 6 个逻辑谜题（数织、温度计、划斜线、点灯、数回、搭桥）
 * 说明：标准数独与 13 种变形数独在 game.js / common.js 里自带同样的计数器，
 *      不引用本文件，避免两套计数互相打架。
 *
 * 用法（引擎侧）：
 *   if (window.CheckLimit && !CheckLimit.use()) return;   // 用完则中止
 *   if (window.CheckLimit) CheckLimit.reset();            // 开新局时重置
 */
(function (global) {
  'use strict';

  var DEFAULT = 2;
  var left = DEFAULT;

  function checkBtn() { return document.getElementById('btn-check'); }

  // 同步按钮上的 (n) 徽标与禁用态
  function sync() {
    var b = checkBtn();
    if (!b) return;
    var s = b.querySelector('.check-left');
    if (!s) {
      s = document.createElement('small');
      s.className = 'check-left';
      b.appendChild(s);
    }
    s.textContent = '(' + left + ')';
    b.disabled = left <= 0;
    b.setAttribute('aria-disabled', left <= 0 ? 'true' : 'false');
  }

  function toast(msg) {
    var t = document.getElementById('pa-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'pa-toast';
      t.className = 'pa-toast';
      if (!document.body) return;
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove('show'); }, 1600);
  }

  var api = {
    DEFAULT: DEFAULT,
    get left() { return left; },
    /** 新局重置；不传参则回到默认 2 次 */
    reset: function (n) {
      left = (n == null ? DEFAULT : Math.max(0, parseInt(n, 10) || 0));
      sync();
    },
    /** 消耗一次检查；返回 false 表示已用完（不消耗） */
    use: function () {
      if (left <= 0) { toast('检查次数已用完'); return false; }
      left -= 1;
      sync();
      return true;
    },
    sync: sync,
    toast: toast,
  };

  global.CheckLimit = api;

  // 页面就绪后先把 (2) 徽标挂上（按钮可能由 game-shell 稍后创建，补一次延迟同步）
  function autoSync() { sync(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoSync);
  else autoSync();
  setTimeout(autoSync, 600);
})(window);
