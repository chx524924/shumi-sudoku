/*
 * leaderboard.js — 群英阁
 * 左栏：玩家信息卡 + 各数谜入口（小号图标+名字）
 * 中栏：广告栏 → 难度选择（全量档位：含尺寸 + 每日/每周/每月）→ 总排名（你±3）→
 *       今日/本周/本月 前20 → AO3/AO5/AO10（N次平均成绩）前20
 * 右栏：广告栏
 * 数据源：/api/board（period=all + level 过滤 + periodKey 期号过滤）、/api/ao、
 *         /api/levels（各游戏真实难度档位，来自 data/levels.json）
 */
(function () {
  'use strict';

  // 非数独家族的数谜（写死） + 数独家族（标准/天才写死，变形从 VariantsData 动态取，
  // 保证每个游戏页直连 rank.html?g=<gameId> 都能命中自己的榜单）
  var GAMES = [
    { id: 'nonogram',     name: '数织',     icon: '▦',  href: 'nonogram.html',  levels: ['5x5', '10x10', '15x15', '20x20', '25x25', '每日谜题', '每周谜题', '每月谜题'] },
    { id: 'sudoku',       name: '标准数独', icon: '9',  href: 'sudoku.html',             levels: ['简单', '中等', '困难', '每日数独', '每周数独', '每月数独'] },
    { id: 'genius',       name: '九联数独', icon: '✦',  href: 'genius.html',             levels: ['简单', '中等', '困难', '每日数独', '每周数独', '每月数独'] },
    { id: 'thermometers', name: '温度计',   icon: '🌡', href: 'thermometers.html', levels: ['4x4', '4x4 弯曲', '6x6', '6x6 弯曲', '10x10', '10x10 弯曲', '15x15', '15x15 弯曲', '每日谜题', '每日谜题 弯曲', '每周谜题', '每周谜题 弯曲', '每月谜题', '每月谜题 弯曲'] },
    { id: 'slant',        name: '划斜线',   icon: '╱',  href: 'slant.html',     levels: ['5x5 简单', '5x5 普通', '7x7 简单', '7x7 普通', '10x10 简单', '10x10 普通', '15x15 简单', '15x15 普通', '20x20 简单', '20x20 普通', '每日谜题', '每周谜题', '每月谜题'] },
    { id: 'lightup',      name: '点灯',     icon: '💡', href: 'lightup.html',   levels: ['7x7 简单', '7x7 普通', '7x7 困难', '10x10 简单', '10x10 普通', '10x10 困难', '14x14 简单', '14x14 普通', '14x14 困难', '25x25 简单', '25x25 普通', '25x25 困难', '每日谜题', '每周谜题', '每月谜题'] },
    { id: 'slitherlink',  name: '数回',     icon: '⟲',  href: 'slitherlink.html', levels: ['5x5 普通', '5x5 困难', '7x7 普通', '7x7 困难', '10x10 普通', '10x10 困难', '15x15 普通', '15x15 困难', '20x20 普通', '20x20 困难', '25x30 普通', '25x30 困难', '每日谜题', '每周谜题', '每月谜题'] },
    { id: 'bridges',      name: '搭桥',     icon: '🌉', href: 'bridges.html',   levels: ['7x7 简单', '7x7 普通', '7x7 困难', '7x7 Dense', '10x10 简单', '10x10 普通', '10x10 困难', '10x10 Dense', '15x15 简单', '15x15 普通', '15x15 困难', '15x15 Dense', '25x25 简单', '25x25 普通', '25x25 困难', '25x25 Dense', '每日谜题', '每周谜题', '每月谜题'] },
    { id: 'kakuro',       name: '数和',   icon: '➕', href: 'kakuro.html',    levels: ['6x6 简单', '6x6 中等', '6x6 困难', '10x10 简单', '10x10 中等', '10x10 困难', '16x16 简单', '16x16 中等', '16x16 困难', '20x20 简单', '20x20 中等', '20x20 困难', '30x30 简单', '30x30 中等', '30x30 困难', '每日谜题', '每周谜题', '每月谜题'] },
  ];
  (function () {
    if (!window.VariantsData || !VariantsData.RULES) return;
    VariantsData.RULES.forEach(function (r) {
      if (r.id === 'standard') return; // 标准数独上面已有（入库 id 是 sudoku）
      // 难度全量（含每日/每周/每月数独），不再过滤掉周期性档位
      var ls = (r.levels || []).slice();
      GAMES.push({ id: r.id, name: r.name, icon: '9', href: r.page, levels: ls.length ? ls : ['简单', '困难'] });
    });
  })();

  // 该档位是否是「每日/每周/每月」周期性难度（这类榜单要按期号过滤，
  // 否则不同日期的题会被混在同一张榜里比时间）
  function isPeriodLevel(lv) {
    return /每日|每周|每月/.test(lv || '');
  }
  // 当期期号：借助 period.js 的 Period.key（与游戏内取题口径一致）
  function currentPeriodKey(lv) {
    try { return (window.Period && Period.key) ? (Period.key(lv) || '') : ''; } catch (e) { return ''; }
  }
  function boardQs(base, lv) {
    var qs = base;
    if (isPeriodLevel(lv)) {
      var pk = currentPeriodKey(lv);
      if (pk) qs += '&periodKey=' + encodeURIComponent(pk);
    }
    qs += '&board=' + state.board; // pure 纯净 / assisted 辅助（服务端分类）
    return qs;
  }

  var state = { game: GAMES[0], level: GAMES[0].levels[0], board: 'pure' }; // 纯净版默认，辅助版切换

  function clientId() {
    return (window.Auth && Auth.clientId) ? Auth.clientId() : (localStorage.getItem('shumi_client_id') || '');
  }

  function apiGet(path) {
    return fetch(path).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fmt(s) {
    if (s == null) return '--:--';
    var m = Math.floor(s / 60), x = Math.floor(s % 60);
    return String(m).padStart(2, '0') + ':' + String(x).padStart(2, '0');
  }

  function rowHtml(rank, name, score, isMe) {
    var rc = rank === 1 ? ' r1' : rank === 2 ? ' r2' : rank === 3 ? ' r3' : '';
    return '<div class="ly-row' + (isMe ? ' me' : '') + '">'
      + '<span class="ly-rank' + rc + '">' + rank + '</span>'
      + '<span class="ly-name">' + esc(name || '无名氏') + (isMe ? '<span class="me-tag">(你)</span>' : '') + '</span>'
      + '<span class="ly-score">' + fmt(score) + '</span></div>';
  }

  function emptyHtml(text) {
    return '<div class="ly-empty">' + (text || '暂无成绩，虚位以待！') + '</div>';
  }

  function setRows(id, html) {
    var el = document.getElementById(id);
    if (el) el.innerHTML = html;
  }

  // ===== 总排名：你 + 前3名 + 后3名 =====
  async function renderOverall(gen) {
    setRows('ly-overall-rows', emptyHtml('加载中…'));
    var data = await apiGet(boardQs('/api/board?period=all&game=' + encodeURIComponent(state.game.id)
      + '&level=' + encodeURIComponent(state.level)
      + '&limit=1000&clientId=' + encodeURIComponent(clientId()), state.level));
    if (gen !== undefined && gen !== renderGen) return; // 已切换游戏/难度，丢弃过期结果
    var list = (data && data.board) || [];
    if (!list.length) { setRows('ly-overall-rows', emptyHtml()); return; }
    var meIdx = -1;
    for (var i = 0; i < list.length; i++) { if (list[i].isMe) { meIdx = i; break; } }
    var start, end, note = '';
    if (meIdx >= 0) {
      start = Math.max(0, meIdx - 3);
      end = Math.min(list.length, meIdx + 4); // 含自己 + 后3名
    } else {
      start = 0; end = Math.min(7, list.length);
      note = '你暂无该难度成绩，当前显示前 ' + end + ' 名';
    }
    var html = note ? '<div class="ly-note">' + note + '</div>' : '';
    for (var j = start; j < end; j++) {
      var e = list[j];
      html += rowHtml(e.rank, e.name, e.time, e.isMe);
    }
    setRows('ly-overall-rows', html);
  }

  // ===== 今日 / 本周 / 本月：前 20 名 =====
  async function renderPeriod(period, rowsId, gen) {
    setRows(rowsId, emptyHtml('加载中…'));
    var data = await apiGet(boardQs('/api/board?period=' + period + '&game=' + encodeURIComponent(state.game.id)
      + '&level=' + encodeURIComponent(state.level)
      + '&limit=20&clientId=' + encodeURIComponent(clientId()), state.level));
    if (gen !== undefined && gen !== renderGen) return; // 已切换游戏/难度，丢弃过期结果
    var list = (data && data.board) || [];
    if (!list.length) { setRows(rowsId, emptyHtml()); return; }
    var html = '';
    list.slice(0, 20).forEach(function (e) { html += rowHtml(e.rank, e.name, e.time, e.isMe); });
    setRows(rowsId, html);
  }

  // ===== AO3 / AO5 / AO10：N 次平均成绩，前 20 名 =====
  async function renderAo(n, rowsId, gen) {
    setRows(rowsId, emptyHtml('加载中…'));
    var data = await apiGet('/api/ao?n=' + n + '&game=' + encodeURIComponent(state.game.id)
      + '&level=' + encodeURIComponent(state.level) + '&board=' + state.board
      + '&clientId=' + encodeURIComponent(clientId()));
    if (gen !== undefined && gen !== renderGen) return; // 已切换游戏/难度，丢弃过期结果
    var list = (data && data.board) || [];
    if (!list.length) { setRows(rowsId, emptyHtml('暂无成绩（需完成 ' + n + ' 局该难度）')); return; }
    var html = '';
    list.slice(0, 20).forEach(function (e) { html += rowHtml(e.rank, e.name, e.avg, e.isMe); });
    setRows(rowsId, html);
  }

  var renderGen = 0;
  function renderAll() {
    var gen = ++renderGen;
    renderOverall(gen);
    renderPeriod('day', 'ly-day-rows', gen);
    renderPeriod('week', 'ly-week-rows', gen);
    renderPeriod('month', 'ly-month-rows', gen);
    renderAo(3, 'ly-ao3-rows', gen);
    renderAo(5, 'ly-ao5-rows', gen);
    renderAo(10, 'ly-ao10-rows', gen);
  }

  // ===== 左栏：数谜列表 =====
  function renderGameList() {
    var box = document.getElementById('ly-games');
    if (!box) return;
    box.innerHTML = '';
    GAMES.forEach(function (g) {
      var b = document.createElement('a');
      b.className = 'ly-game' + (g.id === state.game.id ? ' active' : '');
      b.href = 'rank.html?g=' + g.id;
      b.innerHTML = '<span class="ly-gicon">' + g.icon + '</span><span>' + esc(g.name) + '</span>';
      b.onclick = function (ev) {
        ev.preventDefault();
        if (g.id === state.game.id) return;
        location.href = 'rank.html?g=' + g.id; // 换游戏：整页跳转，URL 可分享
      };
      box.appendChild(b);
    });
  }

  // ===== 中栏：难度选择 =====
  function renderDiffs() {
    var box = document.getElementById('ly-diffs');
    if (!box) return;
    box.innerHTML = '';
    state.game.levels.forEach(function (lv) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'ly-diff' + (lv === state.level ? ' active' : '');
      b.textContent = lv;
      if (isPeriodLevel(lv)) {
        var pk = currentPeriodKey(lv);
        b.title = '仅统计本期成绩' + (pk ? '（' + pk + '）' : '');
      }
      b.onclick = function () {
        state.level = lv;
        renderDiffs();
        renderAll();
      };
      box.appendChild(b);
    });
  }

  // ===== 难度清单：以各游戏真实定义的档位为准（/api/levels ← data/levels.json）=====
  // 此前手写 ['简单','中等','困难'] 与实际入库名（如「30x30 简单」）对不上，导致查不到成绩
  async function loadLevels() {
    var data = await apiGet('/api/levels?game=' + encodeURIComponent(state.game.id));
    var ls = data && data.levels;
    if (!ls || !ls.length) return;              // 接口不可用则沿用内置兜底列表
    state.game.levels = ls;
    if (ls.indexOf(state.level) < 0) state.level = ls[0];
  }

  // ===== 初始化 =====
  async function init() {
    var g = new URLSearchParams(location.search).get('g');
    if (g) {
      var found = GAMES.filter(function (x) { return x.id === g; })[0];
      if (found) {
        state.game = found;
        state.level = found.levels[0]; // 换游戏后难度必须跟着重置
      }
    }
    await loadLevels();
    var t = document.getElementById('ly-title');
    if (t) t.textContent = '群英阁 · ' + state.game.name + '榜';
    renderGameList();
    renderDiffs();
    // 纯净版 / 辅助版切换
    var bt = document.getElementById('ly-board-type');
    if (bt) bt.querySelectorAll('[data-board]').forEach(function (b) {
      b.onclick = function () {
        state.board = b.getAttribute('data-board');
        bt.querySelectorAll('[data-board]').forEach(function (x) {
          x.classList.toggle('active', x === b);
        });
        renderAll();
      };
    });
    renderAll();
    if (window.Level && document.getElementById('user-card')) {
      Level.renderInto(document.getElementById('user-card'), state.game.id);
    }
  }

  if (document.readyState !== 'loading') init();
  else document.addEventListener('DOMContentLoaded', init);
})();
