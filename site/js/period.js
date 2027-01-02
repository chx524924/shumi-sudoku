/* ===== 数谜 ShuMi — 每日/每周/每月 期号与日期选择 =====
 * 目的：让所有数独/数谜游戏的「每日谜题 / 每周谜题 / 每月谜题」：
 *   1) 对所有玩家固定不变（同一天/周/月 => 同一题，取自静态题库 bank/<game>/daily|weekly|monthly.json）
 *   2) 棋盘下方提供日期下拉框，按赞助档位分档回看历史（2026-12-27 站长定）：
 *        免费（scope='none'）   只列当前期；
 *        ¥9.9（scope='recent'） 筛选器范围：每日近30期 / 每周15期 / 每月6期（含当前期）；
 *        ¥19.9（scope='all'）   全部过去期；将来期任何人不可选、不列出。
 *      历史期只列题库里真实存在的期（Bank.listPast / listAllPast），缺口期不列、
 *      不拿种子兜底题冒充；当前期恒列（题库缺当期时控制器种子兜底，同期同题）。
 *      无 bank 的游戏（九联/蜂巢）目前只列当前期，待建周期题库后再进历史权益。
 *   3) 成绩按「期号」上榜（playlog.periodKey / /api/board?periodKey=），历史题也能有独立榜单
 *
 * 用法（各游戏控制器）：
 *   Period.modeOf(level)        -> 'daily' | 'weekly' | 'monthly' | null
 *   Period.key(level)           -> 当前选中的期号（如 '2026-10-20' / '2026-W42' / '2026-10'）
 *   Period.pick(gameId, level)  -> 从题库取该期题目（取不到返回 null，由控制器实时生成兜底）
 *   Period.attach({ gameId, anchor, onChange })  -> 在棋盘下方注入日期下拉框
 *   Period.sync(level)          -> 难度变化后刷新下拉框（非日/周/月难度自动隐藏）
 *   Period.setAccess(history)   -> 注入权益 history（/api/me benefits.history），刷新列表
 *   Period.allowed(key)         -> 该期号是否在当前档位可选范围内
 */
(function (global) {
  'use strict';

  var LIMIT = { daily: 30, weekly: 15, monthly: 6 };
  var LABEL = { daily: '题目日期', weekly: '题目周次', monthly: '题目月份' };

  var state = {
    gameId: '',
    level: '',
    mode: null,
    key: '',      // 当前选中的期号（空 = 用当前期）
    items: [],    // [{ key, label }]
    bar: null,
    select: null,
    linkEl: null,
    onChange: null,
    // 历史权益（默认免费档：只当前期；game-shell 查 /api/me 后 setAccess 注入，
    // 查到之前不先放历史，避免未赞助玩家闪现可选历史期）
    access: { scope: 'none', daily: 0, weekly: 0, monthly: 0 },
    pendingBank: '', // 正在等加载的题库缓存键，防重复 ensure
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

  // 从静态题库取该期题目：只按所选期号精确取。历史期缺题时绝不退回当期题
  // （会在历史期号下挂错题、污染该期榜单）；返回 null 由控制器按期号种子兜底。
  function pick(gameId, level) {
    var m = modeOf(level);
    if (!m || !global.Bank) return null;
    var k = key(level);
    try {
      return global.Bank.getByKey(gameId || state.gameId, level, k) || null;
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
    var b = bj(d); return b.getUTCFullYear() + '年' + (b.getUTCMonth() + 1) + '月';
  }

  // 温度计弯曲档是另一套题库（daily-bent 等），列表也要查对应那套
  function bankMode(mode) {
    return mode + (state.level && state.level.indexOf('弯曲') >= 0 ? '-bent' : '');
  }

  function buildItems(gameId, mode) {
    var cur = currentKey(mode);
    var out = [{ key: cur, label: labelText(mode, periodLabel(mode, new Date()), 0) }];
    var scope = state.access.scope;
    if (scope !== 'recent' && scope !== 'all') return out; // 免费：只当前期
    if (!global.Bank) return out; // 九联/蜂巢无 bank：只当前期（见文件头）
    var bm = bankMode(mode);
    var ck = global.Bank.cacheKey ? global.Bank.cacheKey(gameId, bm) : gameId + '/' + bm;
    if (!global.Bank._cache || global.Bank._cache[ck] === undefined) {
      // 题库还没加载完：先只列当前期，加载完自动刷新列表（不卡开局）
      if (state.pendingBank !== ck && global.Bank.ensure) {
        state.pendingBank = ck;
        var lv = state.level;
        global.Bank.ensure(gameId, lv).then(function () {
          if (state.pendingBank === ck) state.pendingBank = '';
          if (state.mode === mode && state.level === lv) sync(lv);
        });
      }
      return out;
    }
    var cap = state.access[mode];
    if (!(cap > 0)) cap = LIMIT[mode];
    var past = scope === 'all'
      ? (global.Bank.listAllPast ? global.Bank.listAllPast(gameId, bm) : [])
      : (global.Bank.listPast ? global.Bank.listPast(gameId, bm, cap) : []);
    for (var i = 0; i < past.length; i++) {
      if (past[i].key === cur) continue; // 当前期已在首位
      out.push({ key: past[i].key, label: past[i].label });
    }
    return out;
  }

  // 该期号是否在当前档位可选范围内（下拉只列可选期，此为 onChange 二次守卫）
  function allowed(k) {
    for (var i = 0; i < state.items.length; i++) if (state.items[i].key === k) return true;
    return false;
  }

  // 注入历史权益：history = /api/me benefits.history
  //   { scope:'none'|'recent'|'all', daily, weekly, monthly }（recent 的期数含当前期）
  function setAccess(history) {
    var h = history || {};
    var scope = (h.scope === 'recent' || h.scope === 'all') ? h.scope : 'none';
    var next = {
      scope: scope,
      daily: scope === 'recent' ? (h.daily > 0 ? h.daily : LIMIT.daily) : 0,
      weekly: scope === 'recent' ? (h.weekly > 0 ? h.weekly : LIMIT.weekly) : 0,
      monthly: scope === 'recent' ? (h.monthly > 0 ? h.monthly : LIMIT.monthly) : 0,
    };
    var changed = next.scope !== state.access.scope ||
      next.daily !== state.access.daily || next.weekly !== state.access.weekly ||
      next.monthly !== state.access.monthly;
    state.access = next;
    if (changed && state.mode && state.bar) sync(state.level);
    return state.access;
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
      state.forcedKey = ''; // 用户手动选期后不再强制续玩期
      if (typeof state.onChange === 'function') state.onChange(state.key);
    });
    // 历史题赞助入口（小字，不抢棋盘）：免费档提示近期历史，9.9 档提示全部历史，
    // 19.9 档已全开则不显示。先落本站赞助页。
    var link = document.createElement('a');
    link.className = 'period-sponsor';
    link.href = 'sponsor.html';
    bar.appendChild(lb);
    bar.appendChild(sel);
    bar.appendChild(link);
    state.bar = bar;
    state.select = sel;
    state.labelEl = lb;
    state.linkEl = link;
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
      '.period-bar .period-sponsor{font-size:12px;color:var(--text-3,#7c8798);text-decoration:none;white-space:nowrap;}',
      '.period-bar .period-sponsor:hover{color:var(--accent,#3E8BFF);text-decoration:underline;}',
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
      state.forcedKey = '';
      if (state.bar) state.bar.style.display = 'none';
      return;
    }
    if (!state.key) state.key = currentKey(m);
    if (!state.bar) return;

    var items = buildItems(state.gameId, m);
    if (state.forcedKey && state.key === state.forcedKey &&
        !items.some(function (it) { return it.key === state.forcedKey; })) {
      items.push({ key: state.forcedKey, label: state.forcedKey + '（续玩）' });
    }
    state.items = items;
    // 选中的期号若不在可选列表（跨天 / 换档 / 权益变化），回落到当前期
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
    if (state.linkEl) {
      var scope = state.access.scope;
      state.linkEl.textContent = scope === 'none' ? '历史题 · 赞助可玩'
        : scope === 'recent' ? '全部历史 · 全力赞助' : '';
      state.linkEl.style.display = state.linkEl.textContent ? '' : 'none';
    }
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
    setAccess: setAccess,
    allowed: allowed,
    access: function () { return state.access; },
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
    // 断点续玩：强制选中某期（自己的未完成旧期永不过期，不受历史权益列表限制；
    // sync 时把该期补进下拉，避免回落当前期。仅供续玩恢复调用。)
    setKey: function (k) {
      if (!k) return;
      state.key = k;
      state.forcedKey = k;
      if (state.mode && state.bar) sync(state.level);
    },
    _state: state,
  };
})(typeof window !== 'undefined' ? window : globalThis);
