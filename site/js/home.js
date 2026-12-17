/* 首页动态：实时动态 + 用户等级卡（大脑） */
(function () {
  const feedEl = document.getElementById('feed-list');

  function esc(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function fmt(t) {
    if (t == null) return '--:--';
    const m = String(Math.floor(t / 60)).padStart(2, '0');
    const s = String(t % 60).padStart(2, '0');
    return m + ':' + s;
  }
  function ago(ts) {
    if (!ts) return '刚刚';
    const d = Math.floor((Date.now() - ts) / 1000);
    if (d < 60) return '刚刚';
    if (d < 3600) return Math.floor(d / 60) + ' 分钟前';
    if (d < 86400) return Math.floor(d / 3600) + ' 小时前';
    return Math.floor(d / 86400) + ' 天前';
  }

  // 只展示 /api/feed 返回的真实对局记录；没有记录时显示空状态，绝不使用演示假数据
  const EMPTY_FEED = '<div class="feed-item"><div class="feed-body">' +
    '<div class="feed-line dim">暂无动态，完成一局后这里会实时更新。</div></div></div>';

  async function load() {
    try {
      const f = await fetch('/api/feed');
      const feed = f.ok ? await f.json() : null;
      renderFeed(feed && Array.isArray(feed.feed) ? feed.feed : []);
    } catch (e) { renderFeed([]); }
  }

  function renderFeed(items) {
    if (!feedEl) return;
    if (!items || !items.length) { feedEl.innerHTML = EMPTY_FEED; return; }
    feedEl.innerHTML = items.map(it => `
      <div class="feed-item">
        <div class="feed-body">
          <div class="feed-line"><span class="feed-mark">•</span>${esc(it.text)}</div>
          <div class="feed-time">${ago(it.ts)}</div>
        </div>
      </div>`).join('');
  }
  // 用户等级卡（首页显示总等级；由 Level 模块渲染大脑 + 等级）
  function refreshUserCard() {
    const el = document.getElementById('user-card');
    if (el && window.Level) Level.renderInto(el, null, { linkName: false }); // 首页入口在顶部用户名，动态卡只展示
  }

  load();
  setInterval(load, 30000);
  refreshUserCard();
  setInterval(refreshUserCard, 20000);   // 登录态/等级变化后自动同步

  // 导航栏身份徽标（游客 / 已登录 + 登录按钮），由 Auth 统一维护
  try { if (window.Auth) Auth.renderBadge(document.getElementById('auth-badge')); } catch (e) {}
})();

/* ===== 改版新增：首屏热身数独（纯前端，不接后端、不计成绩）+ 数独筛选/搜索 + 随机来一局 ===== */
(function () {
  'use strict';
  /* ---------- 热身数独 ---------- */
  var boardEl = document.getElementById('wu-board');
  if (boardEl) {
    var SOL = '534678912672195348198342567859761423426853791713924856961537284287419635345286179';
    var BLANKS = [0, 4, 8, 11, 17, 20, 26, 29, 35, 40, 44, 49, 53, 57, 62, 68, 73, 79]; // 18 格
    var round = 0, sel = -1, errors = 0, seconds = 0, timer = null, state = [], given = [], answer = [];
    var leftEl = document.getElementById('wu-left'), errEl = document.getElementById('wu-err'),
        timeEl = document.getElementById('wu-time'), msgEl = document.getElementById('wu-msg');
    function fmtT(s) { return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); }
    function start() {
      // 每轮按数字映射换一题（保持数独合法性）
      var map = [1,2,3,4,5,6,7,8,9].map(function (n) { return ((n + round * 3 - 1) % 9) + 1; });
      answer = SOL.split('').map(function (c) { return map[+c - 1]; });
      given = answer.map(function (v, i) { return BLANKS.indexOf(i) < 0; });
      state = answer.map(function (v, i) { return given[i] ? v : 0; });
      sel = BLANKS[0]; errors = 0; seconds = 0;
      errEl.textContent = '0'; timeEl.textContent = '00:00'; msgEl.textContent = '';
      clearInterval(timer);
      timer = setInterval(function () { seconds++; timeEl.textContent = fmtT(seconds); }, 1000);
      paint();
    }
    function paint() {
      boardEl.innerHTML = '';
      var left = 0;
      state.forEach(function (v, i) {
        if (!v) left++;
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = v || '';
        if (given[i]) b.className = 'given';
        if (i === sel) b.classList.add('sel');
        if (v && v !== answer[i]) b.classList.add('err');
        if (i % 9 === 2 || i % 9 === 5) b.classList.add('br');
        if (Math.floor(i / 9) === 2 || Math.floor(i / 9) === 5) b.classList.add('bb');
        b.setAttribute('aria-label', '第' + (Math.floor(i / 9) + 1) + '行第' + (i % 9 + 1) + '列');
        b.onclick = function () { if (!given[i]) { sel = i; paint(); } };
        boardEl.appendChild(b);
      });
      leftEl.textContent = String(left);
      if (left === 0 && state.every(function (v, i) { return v === answer[i]; })) {
        clearInterval(timer);
        msgEl.textContent = '🎉 热身完成！用时 ' + fmtT(seconds) + '，错误 ' + errors + ' 次。去挑战一局正式的吧！';
      }
    }
    function input(n) {
      if (sel < 0 || given[sel]) return;
      state[sel] = n;
      if (n && n !== answer[sel]) { errors++; errEl.textContent = String(errors); }
      if (n === answer[sel]) { var nx = BLANKS.filter(function (i) { return !state[i]; })[0]; if (nx != null) sel = nx; }
      paint();
    }
    var pad = document.getElementById('wu-pad');
    for (var n = 1; n <= 9; n++) {
      (function (n) {
        var b = document.createElement('button');
        b.type = 'button'; b.textContent = String(n);
        b.onclick = function () { input(n); };
        pad.appendChild(b);
      })(n);
    }
    document.getElementById('wu-erase').onclick = function () { input(0); };
    document.getElementById('wu-hint').onclick = function () {
      var t = (sel >= 0 && !given[sel] && state[sel] !== answer[sel]) ? sel
        : BLANKS.filter(function (i) { return state[i] !== answer[i]; })[0];
      if (t == null) return;
      sel = t; state[t] = answer[t]; paint();
    };
    document.getElementById('wu-new').onclick = function () { round++; start(); };
    document.addEventListener('keydown', function (e) {
      var t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (/^[1-9]$/.test(e.key)) input(+e.key);
      if (e.key === 'Backspace' || e.key === 'Delete') input(0);
    });
    start();
  }

  /* ---------- 数独难度筛选 / 搜索 ---------- */
  var grid = document.getElementById('sudoku-grid');
  if (grid) {
    var cards = Array.prototype.slice.call(grid.querySelectorAll('.sudoku-card'));
    var level = '全部', kw = '';
    function apply() {
      var shown = 0;
      cards.forEach(function (c) {
        var ok = (level === '全部' || c.dataset.level === level) &&
                 (!kw || c.dataset.name.indexOf(kw) >= 0);
        c.style.display = ok ? '' : 'none';
        if (ok) shown++;
      });
      document.getElementById('sudoku-empty').hidden = shown > 0;
    }
    document.querySelectorAll('#sudoku-filter .fpill').forEach(function (b) {
      b.onclick = function () {
        document.querySelectorAll('#sudoku-filter .fpill').forEach(function (x) { x.classList.remove('active'); });
        b.classList.add('active'); level = b.dataset.filter; apply();
      };
    });
    document.getElementById('sudoku-search').addEventListener('input', function (e) {
      kw = e.target.value.trim(); apply();
    });
  }

  /* ---------- 随机来一局（只在 16 款可玩游戏中随机） ---------- */
  var rnd = document.getElementById('btn-random');
  if (rnd) {
    var PLAYABLE = ['nonogram.html','kakuro.html','sudoku.html','genius.html','killer.html','vx.html',
      'outside.html','consecutive.html','nonconsecutive.html','jigsaw.html','diagonal.html','pyramid.html',
      'pyramid-diag.html','honeycomb.html','windoku.html','window-diag.html'];
    rnd.onclick = function () { location.href = PLAYABLE[Math.floor(Math.random() * PLAYABLE.length)]; };
  }
})();
