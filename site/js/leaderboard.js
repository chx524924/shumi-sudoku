/*
 * leaderboard.js — 解谜琅琊榜
 * 左栏：玩家信息卡 + 各数谜入口（小号图标+名字）
 * 中栏：广告栏 → 难度选择（不含每日/每周/每月）→ 总排名（你±3）→
 *       今日/本周/本月 前20 → AO3/AO5/AO10（N次平均成绩）前20
 * 右栏：广告栏
 * 数据源：/api/board（支持 period=all + level 过滤）、/api/ao（平均成绩榜）
 */
(function () {
  'use strict';

  // 非数独家族的数谜（写死） + 数独家族（标准/天才写死，变形从 VariantsData 动态取，
  // 保证每个游戏页直连 rank.html?g=<gameId> 都能命中自己的榜单）
  var GAMES = [
    { id: 'nonogram',     name: '数织',     icon: '▦',  href: 'puzzle.html?g=nonogram',  levels: ['5x5', '10x10', '15x15', '20x20', '25x25'] },
    { id: 'sudoku',       name: '标准数独', icon: '9',  href: 'sudoku.html',             levels: ['简单', '中等', '困难'] },
    { id: 'genius',       name: '九联数独', icon: '✦',  href: 'genius.html',             levels: ['简单', '中等', '困难'] },
    { id: 'thermometers', name: '温度计',   icon: '🌡', href: 'puzzle.html?g=thermometers', levels: ['简单', '中等', '困难'] },
    { id: 'slant',        name: '划斜线',   icon: '╱',  href: 'puzzle.html?g=slant',     levels: ['简单', '中等', '困难'] },
    { id: 'lightup',      name: '点灯',     icon: '💡', href: 'puzzle.html?g=lightup',   levels: ['简单', '中等', '困难'] },
    { id: 'slitherlink',  name: '数回',     icon: '⟲',  href: 'puzzle.html?g=slitherlink', levels: ['简单', '中等', '困难'] },
    { id: 'bridges',      name: '搭桥',     icon: '🌉', href: 'puzzle.html?g=bridges',   levels: ['简单', '中等', '困难'] },
    { id: 'kakuro',       name: '卡库罗',   icon: '➕', href: 'puzzle.html?g=kakuro',    levels: ['简单', '中等', '困难'] },
  ];
  (function () {
    if (!window.VariantsData || !VariantsData.RULES) return;
    VariantsData.RULES.forEach(function (r) {
      if (r.id === 'standard') return; // 标准数独上面已有（入库 id 是 sudoku）
      var ls = (r.levels || []).filter(function (l) {
        return l.indexOf('每日') < 0 && l.indexOf('每周') < 0 && l.indexOf('每月') < 0;
      });
      GAMES.push({ id: r.id, name: r.name, icon: '9', href: r.page, levels: ls.length ? ls : ['简单', '困难'] });
    });
  })();

  var state = { game: GAMES[0], level: GAMES[0].levels[0] };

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
  async function renderOverall() {
    setRows('ly-overall-rows', emptyHtml('加载中…'));
    var data = await apiGet('/api/board?period=all&game=' + encodeURIComponent(state.game.id)
      + '&level=' + encodeURIComponent(state.level)
      + '&limit=1000&clientId=' + encodeURIComponent(clientId()));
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
  async function renderPeriod(period, rowsId) {
    setRows(rowsId, emptyHtml('加载中…'));
    var data = await apiGet('/api/board?period=' + period + '&game=' + encodeURIComponent(state.game.id)
      + '&level=' + encodeURIComponent(state.level)
      + '&limit=20&clientId=' + encodeURIComponent(clientId()));
    var list = (data && data.board) || [];
    if (!list.length) { setRows(rowsId, emptyHtml()); return; }
    var html = '';
    list.slice(0, 20).forEach(function (e) { html += rowHtml(e.rank, e.name, e.time, e.isMe); });
    setRows(rowsId, html);
  }

  // ===== AO3 / AO5 / AO10：N 次平均成绩，前 20 名 =====
  async function renderAo(n, rowsId) {
    setRows(rowsId, emptyHtml('加载中…'));
    var data = await apiGet('/api/ao?n=' + n + '&game=' + encodeURIComponent(state.game.id)
      + '&level=' + encodeURIComponent(state.level)
      + '&clientId=' + encodeURIComponent(clientId()));
    var list = (data && data.board) || [];
    if (!list.length) { setRows(rowsId, emptyHtml('暂无成绩（需完成 ' + n + ' 局该难度）')); return; }
    var html = '';
    list.slice(0, 20).forEach(function (e) { html += rowHtml(e.rank, e.name, e.avg, e.isMe); });
    setRows(rowsId, html);
  }

  function renderAll() {
    renderOverall();
    renderPeriod('day', 'ly-day-rows');
    renderPeriod('week', 'ly-week-rows');
    renderPeriod('month', 'ly-month-rows');
    renderAo(3, 'ly-ao3-rows');
    renderAo(5, 'ly-ao5-rows');
    renderAo(10, 'ly-ao10-rows');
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
      b.onclick = function () {
        state.level = lv;
        renderDiffs();
        renderAll();
      };
      box.appendChild(b);
    });
  }

  // ===== 初始化 =====
  function init() {
    var g = new URLSearchParams(location.search).get('g');
    if (g) {
      var found = GAMES.filter(function (x) { return x.id === g; })[0];
      if (found) {
        state.game = found;
        state.level = found.levels[0]; // 换游戏后难度必须跟着重置
      }
    }
    var t = document.getElementById('ly-title');
    if (t) t.textContent = '琅琊榜 · ' + state.game.name + '榜';
    renderGameList();
    renderDiffs();
    renderAll();
    if (window.Level && document.getElementById('user-card')) {
      Level.renderInto(document.getElementById('user-card'), state.game.id);
    }
  }

  if (document.readyState !== 'loading') init();
  else document.addEventListener('DOMContentLoaded', init);
})();
