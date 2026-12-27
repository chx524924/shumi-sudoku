/*
 * profile.js — 个人档案 / 等级排名页
 * 数据源：/api/profile（每游戏一张表：最佳 / AO3 / AO5 / AO12 / 合计）、/api/totals（总得分榜）
 * 地址参数：?g=<gameId> 定位某个游戏；?u=<uid> 查看他人主页
 */
(function () {
  'use strict';

  var qs = new URLSearchParams(location.search);
  var wantU = qs.get('u') || '';
  var state = { data: null, game: qs.get('g') || '' };

  // 爱发电地址全站唯一出处在 js/sponsor-card.js（window.SHUMI_AFDIAN_URL）
  var AFDIAN_URL = window.SHUMI_AFDIAN_URL || 'https://ifdian.net/a/51congming';

  function clientId() {
    return (window.Auth && Auth.clientId) ? Auth.clientId() : (localStorage.getItem('shumi_client_id') || '');
  }
  function apiGet(p) {
    return fetch(p).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function f2(n) { return (Math.round(Number(n || 0) * 100) / 100).toFixed(2); }

  var MODES = [
    { key: 'best', label: '最佳' },
    { key: 'ao3', label: 'AO3' },
    { key: 'ao5', label: 'AO5' },
    { key: 'ao12', label: 'AO12' },
  ];

  /* ---------- 顶部汇总 ---------- */
  function renderSummary() {
    var d = state.data;
    var box = document.getElementById('pf-summary');
    if (!box) return;
    var played = d.games.filter(function (g) { return g.sum > 0; }).length;
    var rankTxt = d.totals.rank ? d.totals.rank : '—';
    box.innerHTML =
      '<div class="pf-metric"><div class="k">总得分</div>' +
      '<div class="v">' + f2(d.totals.score) + '</div>' +
      '<div class="s">全部游戏合计累加</div></div>' +
      '<div class="pf-metric"><div class="k">总排名</div>' +
      '<div class="v">' + rankTxt + '<small>/ ' + d.totals.players + '</small></div>' +
      '<div class="s">总得分 / 本站所有玩家</div></div>' +
      '<div class="pf-metric"><div class="k">已玩项目</div>' +
      '<div class="v">' + played + '<small>/ ' + d.games.length + '</small></div>' +
      '<div class="s">有得分记录的游戏数</div></div>';
  }

  /* ---------- 左侧游戏导航 ---------- */
  function renderGames() {
    var box = document.getElementById('pf-games');
    if (!box) return;
    var d = state.data;
    box.innerHTML = '';
    d.games.forEach(function (g) {
      var a = document.createElement('a');
      a.className = 'ly-game' + (g.game === state.game ? ' active' : '') + (g.sum > 0 ? '' : ' pf-dim');
      var href = 'profile.html?g=' + encodeURIComponent(g.game) + (wantU ? '&u=' + encodeURIComponent(wantU) : '');
      a.href = href;
      a.innerHTML = '<span class="ly-gicon">' + (g.sum > 0 ? '●' : '○') + '</span><span>' + esc(g.name) + '</span>' +
        (g.sum > 0 ? '<span class="pf-gsum-tag">' + f2(g.sum) + '</span>' : '');
      a.onclick = function (ev) {
        ev.preventDefault();
        if (g.game === state.game) return;
        state.game = g.game;
        history.replaceState(null, '', href);
        renderGames(); renderTable();
      };
      box.appendChild(a);
    });
  }

  /* ---------- 单游戏明细表 ---------- */
  function cellHtml(c) {
    if (!c) return '<td><div class="pf-sc empty">—</div><div class="pf-rk">—</div></td>';
    var cls = c.score >= 7 ? 'hi' : (c.score >= 4 ? 'mid' : 'lo');
    return '<td><div class="pf-sc ' + cls + '">' + f2(c.score) + '</div>' +
      '<div class="pf-rk">' + c.rank + '/' + c.total + '</div></td>';
  }

  function renderTable() {
    var d = state.data;
    var g = d.games.filter(function (x) { return x.game === state.game; })[0] || d.games[0];
    if (!g) return;
    state.game = g.game;

    var head = document.getElementById('pf-table-head');
    if (head) {
      head.innerHTML = esc(g.name) +
        ' <span class="ly-head-sub">合计 <b style="color:#F0B23A">' + f2(g.sum) + '</b>' +
        (g.rank ? ' · 排名 ' + g.rank + '/' + g.players : '') + '</span>';
    }

    var html = '<table class="pf-table"><thead><tr><th class="pf-rowhead">项目</th>';
    g.levels.forEach(function (lv) { html += '<th class="pf-col">' + esc(lv) + '</th>'; });
    html += '</tr></thead><tbody>';

    MODES.forEach(function (m) {
      html += '<tr><th class="pf-rowhead">' + m.label + '</th>';
      g.levels.forEach(function (lv) {
        var cell = g.cells[lv] || {};
        html += cellHtml(cell[m.key]);
      });
      html += '</tr>';
    });

    // 合计行：每列 = 最佳 + AO3 + AO5 + AO12
    html += '<tr class="pf-total"><th class="pf-rowhead">合计</th>';
    g.levels.forEach(function (lv) {
      var cell = g.cells[lv] || { sum: 0 };
      html += '<td class="pf-gsum">' + (cell.sum > 0 ? f2(cell.sum) : '—') + '</td>';
    });
    html += '</tr>';

    // 精通星级行：每难度通关不同题目 10/25/50/100/200 道升 1~5 星（永久）
    html += '<tr><th class="pf-rowhead">精通</th>';
    g.levels.forEach(function (lv) {
      var cell = window.Mastery ? Mastery.cellIn(g.mastery, lv) : null;
      if (!cell || !cell.count) { html += '<td><div class="pf-sc empty">—</div></td>'; return; }
      html += '<td title="' + esc(Mastery.title(cell)) + '">' +
        '<div class="pf-sc" style="color:#e8a020">' + esc(Mastery.label(cell)) + '</div>' +
        '<div class="pf-rk">' + cell.count + ' 道</div></td>';
    });
    html += '</tr></tbody></table>';

    var wrap = document.getElementById('pf-table-wrap');
    if (wrap) wrap.innerHTML = html;
  }

  /* ---------- 总得分榜 ---------- */
  async function renderTotals() {
    var box = document.getElementById('pf-totals');
    if (!box) return;
    box.innerHTML = '<div class="ly-empty">加载中…</div>';
    var d = await apiGet('/api/totals?limit=20&clientId=' + encodeURIComponent(clientId()) +
      (wantU ? '&u=' + encodeURIComponent(wantU) : ''));
    var list = (d && d.board) || [];
    if (!list.length) { box.innerHTML = '<div class="ly-empty">暂无成绩，虚位以待！</div>'; return; }
    var html = '';
    list.forEach(function (e) {
      var rc = e.rank === 1 ? ' r1' : e.rank === 2 ? ' r2' : e.rank === 3 ? ' r3' : '';
      html += '<div class="ly-row' + (e.isMe ? ' me' : '') + '">' +
        '<span class="ly-rank' + rc + '">' + e.rank + '</span>' +
        '<span class="ly-name">' + esc(e.name || '无名氏') + (e.isMe ? '<span class="me-tag">(你)</span>' : '') + '</span>' +
        '<span class="ly-score">' + f2(e.score) + '</span></div>';
    });
    box.innerHTML = html;
  }

  /* ---------- 账号设置：修改邮箱 ---------- */
  function isGuest() {
    var u = state.data && state.data.user;
    return !u || String(u.uid || '').indexOf('g_') === 0;
  }

  function renderAccount() {
    var box = document.getElementById('pf-account');
    var now = document.getElementById('pf-email-now');
    if (!box) return;
    var u = (state.data && state.data.user) || {};
    box.hidden = isGuest();          // 游客不显示（没有账号可绑）
    if (now) now.textContent = u.email ? u.email : '未绑定';
    // 退出登录只在「看自己的档案 + 本机确实登录」时出现；查看他人主页不能出现
    var row = document.getElementById('pf-logout-row');
    if (row) row.hidden = !(!wantU && window.Auth && Auth.isLoggedIn());
  }

  /* ---------- 退出登录 ---------- */
  function bindLogout() {
    var btn = document.getElementById('pf-logout-btn');
    if (!btn) return;
    btn.addEventListener('click', function () {
      btn.disabled = true;
      btn.textContent = '正在退出…';
      var done = function () { location.replace('index.html'); };
      // 等服务端解绑完成再跳，避免首页 /api/me 又把这台设备认成已登录
      var p = (window.Auth && Auth.logout) ? Auth.logout() : Promise.resolve();
      var guard = setTimeout(done, 1500);   // 网络异常也不卡在档案页
      Promise.resolve(p).then(function () { clearTimeout(guard); done(); },
        function () { clearTimeout(guard); done(); });
    });
  }

  function bindEmail() {
    var btn = document.getElementById('pf-email-btn');
    var inp = document.getElementById('pf-email');
    var pw = document.getElementById('pf-email-pw');
    var msg = document.getElementById('pf-email-msg');
    if (!btn || !inp) return;
    btn.addEventListener('click', async function () {
      var email = (inp.value || '').trim();
      var password = (pw.value || '');
      if (!email) { msg.className = 'pf-redeem-msg err'; msg.textContent = '请输入邮箱'; return; }
      if (!password) { msg.className = 'pf-redeem-msg err'; msg.textContent = '请输入当前密码以验证身份'; return; }
      btn.disabled = true;
      msg.className = 'pf-redeem-msg';
      msg.textContent = '保存中…';
      var r = null;
      try {
        var resp = await fetch('/api/set-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clientId: clientId(), email: email, password: password }),
        });
        r = await resp.json();
      } catch (e) { r = null; }
      btn.disabled = false;
      if (!r) { msg.className = 'pf-redeem-msg err'; msg.textContent = '网络错误，稍后再试'; return; }
      if (!r.ok) { msg.className = 'pf-redeem-msg err'; msg.textContent = r.error || '保存失败'; return; }
      msg.className = 'pf-redeem-msg ok';
      msg.textContent = '邮箱已更新：' + r.email;
      if (state.data && state.data.user) state.data.user.email = r.email;
      var now = document.getElementById('pf-email-now');
      if (now) now.textContent = r.email;
      inp.value = ''; if (pw) pw.value = '';
    });
  }

  /* ---------- 赞助档位 + 兑换码 ---------- */
  async function renderTiers() {
    var panel = document.getElementById('pf-member');
    if (panel) panel.hidden = !!wantU;   // 查看他人主页时不显示自己的赞助/兑换面板
    var box = document.getElementById('pf-tiers');
    if (!box || wantU) return;
    var d = await apiGet('/api/tiers');
    var list = (d && d.tiers) || [];
    var mine = (state.data && state.data.user && state.data.user.tier) || 'free';
    if (!list.length) { box.innerHTML = ''; return; }
    box.innerHTML = list.map(function (t) {
      var months = Math.max(1, Math.round((t.days || 30) / 30));
      return '<div class="pf-tier' + (t.id === mine ? ' active' : '') + '">' +
        '<div class="n">' + esc(t.name) + (t.id === mine ? ' · 当前' : '') + '</div>' +
        '<div class="p">¥' + t.price + '<small>/' + months + '个月</small></div>' +
        '<div class="t">' + esc(t.tips) + '</div></div>';
    }).join('');
    Array.prototype.forEach.call(box.querySelectorAll('.pf-tier'), function (el) {
      el.onclick = function () { window.open(AFDIAN_URL, '_blank', 'noopener'); };
    });
  }

  function bindRedeem() {
    var btn = document.getElementById('pf-redeem-btn');
    var inp = document.getElementById('pf-code');
    var msg = document.getElementById('pf-redeem-msg');
    if (!btn || !inp) return;
    btn.addEventListener('click', async function () {
      var code = (inp.value || '').trim();
      if (!code) { msg.className = 'pf-redeem-msg err'; msg.textContent = '请输入兑换码'; return; }
      btn.disabled = true;
      msg.className = 'pf-redeem-msg';
      msg.textContent = '兑换中…';
      var r = null;
      try {
        var resp = await fetch('/api/redeem', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: code, clientId: clientId() }),
        });
        r = await resp.json();
      } catch (e) { r = null; }
      btn.disabled = false;
      if (!r) { msg.className = 'pf-redeem-msg err'; msg.textContent = '网络错误，稍后再试'; return; }
      if (!r.ok) { msg.className = 'pf-redeem-msg err'; msg.textContent = r.error || '兑换失败'; return; }
      msg.className = 'pf-redeem-msg ok';
      msg.textContent = '兑换成功：' + r.tierName + '，有效期至 ' +
        new Date(r.expiresAt).toLocaleDateString('zh-CN');
      inp.value = '';
      if (state.data && state.data.user) state.data.user.tier = r.tier;
      renderTiers();   // 刷新档位卡的「当前」标记
    });
  }

  async function init() {
    var url = '/api/profile?clientId=' + encodeURIComponent(clientId()) +
      (wantU ? '&u=' + encodeURIComponent(wantU) : '');
    var d = await apiGet(url);
    if (!d || !d.ok) {
      var w = document.getElementById('pf-table-wrap');
      if (w) w.innerHTML = '<div class="ly-empty">数据加载失败，请刷新重试</div>';
      return;
    }
    state.data = d;
    if (!state.game) {
      var first = d.games.filter(function (g) { return g.sum > 0; })[0];
      state.game = first ? first.game : (d.games[0] && d.games[0].game) || '';
    }
    var t = document.getElementById('pf-title');
    if (t) t.textContent = (d.user.name || '我') + ' 的档案';
    renderSummary();
    renderGames();
    renderTable();
    renderTotals();
    renderAccount();
    bindLogout();
    bindEmail();
    renderTiers();     // 赞助权益面板（两档 + 兑换框），查看他人主页时自动隐藏
    bindRedeem();
    if (window.Level && document.getElementById('user-card')) {
      Level.renderInto(document.getElementById('user-card'), state.game);
    }
  }

  if (document.readyState !== 'loading') init();
  else document.addEventListener('DOMContentLoaded', init);
})();
