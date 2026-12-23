/* ===== 数谜 ShuMi — 每日/每周/每月 期号与日期选择 =====
 * 目的：让所有数独/数谜游戏的「每日谜题 / 每周谜题 / 每月谜题」：
 *   1) 对所有玩家固定不变（同一天/周/月 => 同一题，取自静态题库 bank/<game>/daily|weekly|monthly.json）
 *   2) 棋盘下方提供日期下拉框，可回看历史：每日 30 天 / 每周 10 周 / 每月 6 个月
 *   3) 成绩按「期号」上榜（playlog.periodKey / /api/board?periodKey=），历史题也能有独立榜单
 *
 * 用法（各游戏控制器）：
 *   Period.modeOf(level)        -> 'daily' | 'weekly' | 'monthly' | null
 *   Period.key(level)           -> 当前选中的期号（如 '2026-10-20' / '2026-W42' / '2026-10'）
 *   Period.pick(gameId, level)  -> 从题库取该期题目（取不到返回 null，由控制器实时生成兜底）
 *   Period.attach({ gameId, anchor, onChange })  -> 在棋盘下方注入日期下拉框
 *   Period.sync(level)          -> 难度变化后刷新下拉框（非日/周/月难度自动隐藏）
 */
(function (global) {
  'use strict';

  var LIMIT = { daily: 30, weekly: 10, monthly: 6 };
  var LABEL = { daily: '题目日期', weekly: '题目周次', monthly: '题目月份' };

  var state = {
    gameId: '',
    level: '',
    mode: null,
    key: '',      // 当前选中的期号（空 = 用当前期）
    items: [],    // [{ key, label }]
    bar: null,
    select: null,
    onChange: null,
  };

  function pad(n) { return String(n); }

  function modeOf(level) {
    if (!level) return null;
    if (level.indexOf('每日') >= 0) return 'daily';
    if (level.indexOf('每周') >= 0) return 'weekly';
    if (level.indexOf('每月') >= 0) return 'monthly';
    return null;
  }

  // 与 js/bank.js 完全一致的键格式（UTC）
  function bj(d){return new Date(d.getTime()+8*3600000);} function dayKey(d0) { var d=bj(d0); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }
  // ISO 8601 周号：周一为一周第一天（保证「每周谜题」每周一换题）
  function weekKey(d0) { var d=bj(d0);
    var t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    var dn = (t.getUTCDay() + 6) % 7;
    t.setUTCDate(t.getUTCDate() - dn + 3);
    var isoYear = t.getUTCFullYear();
    var jan4 = new Date(Date.UTC(isoYear, 0, 4));
    var jdn = (jan4.getUTCDay() + 6) % 7;
    jan4.setUTCDate(jan4.getUTCDate() - jdn + 3);
    var wk = 1 + Math.round((t - jan4) / 604800000);
    return isoYear + '-W' + wk;
  }
  function monthKey(d0) { var d=bj(d0); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1); }
  function keyOfDate(mode, d) { return mode === 'daily' ? dayKey(d) : mode === 'weekly' ? weekKey(d) : monthKey(d); }

  function currentKey(mode) { return keyOfDate(mode, new Date()); }

  // 当前应使用的期号：用户选过就用选的，否则用当前期
  function key(level) {
    var m = modeOf(level || state.level);
    if (!m) return '';
    if (state.mode === m && state.key) return state.key;
    return currentKey(m);
  }

  // 从静态题库取该期题目
  function pick(gameId, level) {
    var m = modeOf(level);
    if (!m || !global.Bank) return null;
    var k = key(level);
    try {
      var p = global.Bank.getByKey(gameId || state.gameId, level, k);
      if (p) return p;
      // 题库未加载完时退回 pickSync（当期）
      return global.Bank.pickSync(gameId || state.gameId, level, m, new Date());
    } catch (e) { return null; }
  }

  function labelText(mode, keyStr, idx) {
    if (idx === 0) {
      if (mode === 'daily') return '今天 ' + keyStr;
      if (mode === 'weekly') return '本周 ' + keyStr;
      return '本月 ' + keyStr;
    }
    return keyStr;
  }

  var WD = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  function periodLabel(mode, d) {
    if (mode === 'daily') return dayKey(d) + ' ' + WD[bj(d).getUTCDay()];
    if (mode === 'weekly') { var wk = weekKey(d).split('-W'); return wk[0] + ' 第' + wk[1] + '周'; }
    return d.getUTCFullYear() + '年' + (d.getUTCMonth() + 1) + '月';
  }
  function addPeriod(mode, base, k) {
    if (mode === 'daily') return new Date(base.getTime() + k * 86400000);
    if (mode === 'weekly') return new Date(base.getTime() + k * 7 * 86400000);
    return new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + k, base.getUTCDate()));
  }

  function buildItems(gameId, mode) {
    // 无论题库是否已加载/是否有该期，都完整列出最近 N 期（题库缺失时由确定性生成兜底）
    var out = [];
    var now = new Date();
    for (var i = 0; i < LIMIT[mode]; i++) {
      var d = addPeriod(mode, now, -i);
      var k = keyOfDate(mode, d);
      out.push({ key: k, label: labelText(mode, periodLabel(mode, d), i) });
    }
    return out;
  }

  function ensureBar() {
    if (state.bar) return state.bar;
    var bar = document.createElement('div');
    bar.className = 'period-bar';
    bar.style.display = 'none';
    var lb = document.createElement('span');
    lb.className = 'period-label';
    var sel = document.createElement('select');
    sel.className = 'period-select';
    sel.addEventListener('change', function () {
      state.key = sel.value;
      if (typeof state.onChange === 'function') state.onChange(state.key);
    });
    bar.appendChild(lb);
    bar.appendChild(sel);
    state.bar = bar;
    state.select = sel;
    state.labelEl = lb;
    return bar;
  }

  function injectCss() {
    if (document.getElementById('style-period')) return;
    var st = document.createElement('style');
    st.id = 'style-period';
    st.textContent = [
      '.period-bar{display:flex;align-items:center;justify-content:center;gap:8px;margin:10px auto 2px;font-size:13px;color:var(--text-2,#9aa6b6);}',
      '.period-bar .period-label{white-space:nowrap;}',
      '.period-bar .period-select{height:32px;padding:0 10px;border-radius:8px;background:var(--surface-2,#1a212c);color:var(--text,#e8ecf4);border:1px solid var(--line,#222a36);font-size:13px;cursor:pointer;max-width:60vw;}',
      '.period-bar .period-select:focus{outline:none;border-color:var(--accent,#3E8BFF);}',
    ].join('');
    document.head.appendChild(st);
  }

  // 在 anchor（棋盘元素）后插入日期条
  function attach(opts) {
    opts = opts || {};
    state.gameId = opts.gameId || state.gameId;
    state.onChange = opts.onChange || null;
    if (opts.anchor && opts.anchor.parentNode) {
      var bar = ensureBar();
      if (bar.parentNode !== opts.anchor.parentNode || bar.previousSibling !== opts.anchor) {
        opts.anchor.insertAdjacentElement('afterend', bar);
      }
      injectCss();
    }
    return state.bar;
  }

  function sync(level) {
    state.level = level || state.level;
    var m = modeOf(state.level);
    state.mode = m;
    if (!m) {
      state.key = '';
      if (state.bar) state.bar.style.display = 'none';
      return;
    }
    if (!state.key) state.key = currentKey(m);
    if (!state.bar) return;

    var items = buildItems(state.gameId, m);
    // 题库还没加载完：先显示当前期占位，200ms 后重试一次
    if (!items.length) {
      items = [{ key: currentKey(m), label: labelText(m, currentKey(m), 0) }];
      setTimeout(function () {
        var again = buildItems(state.gameId, m);
        if (again.length > 1) { state.items = again; renderItems(); }
      }, 400);
    }
    state.items = items;
    // 选中的期号若不在列表（例如跨天），回落到当前期
    var has = false;
    for (var i = 0; i < items.length; i++) if (items[i].key === state.key) has = true;
    if (!has) state.key = items.length ? items[0].key : currentKey(m);

    state.labelEl.textContent = LABEL[m];
    state.bar.style.display = 'flex';
    renderItems();
  }

  function renderItems() {
    if (!state.select) return;
    var html = '';
    for (var i = 0; i < state.items.length; i++) {
      var it = state.items[i];
      html += '<option value="' + it.key + '"' + (it.key === state.key ? ' selected' : '') + '>' + it.label + '</option>';
    }
    state.select.innerHTML = html;
  }

  // 题库该关是否已经加载完成（用于「等题库加载再开局」，避免同一天有人拿到随机兜底题）
  function isReady(gameId, level) {
    if (!global.Bank) return false;
    var ck = global.Bank.cacheKey ? global.Bank.cacheKey(gameId || state.gameId, level) : (gameId || state.gameId) + '/' + level;
    var c = global.Bank._cache;
    return !!(c && c[ck] !== undefined);
  }

  global.Period = {
    LIMIT: LIMIT,
    modeOf: modeOf,
    key: key,
    pick: pick,
    isReady: isReady,
    attach: attach,
    sync: sync,
    selected: function () { return state.key; },
    // 是否为「当前期」（非历史题）
    isCurrent: function (k) { var m = modeOf(state.level); return !!m && k === currentKey(m); },
    // 把选择回滚到当前期（赞助拦截时用）
    restore: function () {
      var m = modeOf(state.level); if (!m) return;
      state.key = currentKey(m);
      if (state.select) state.select.value = state.key;
    },
    reset: function () { state.key = ''; },
    _state: state,
  };
})(typeof window !== 'undefined' ? window : globalThis);
