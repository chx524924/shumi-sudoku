/* ===== 数谜 ShuMi — 游戏页统一外壳 =====
 * 作用：把任意"数独家族"游戏页（sudoku / 变形 / 天才 / 逻辑谜题）现有的
 *       #lobby（大厅）、#play-state / #board-wrap（对局）、难度等节点，
 *       重新挂载成三栏布局（左·中·右，贴边）：
 *         A区（左、贴左）：品牌返回 + 账号(极简) + 玩法规则 + 难度选择
 *         C区（中、主棋盘）：顶部广告条 + 对局棋盘 + 大厅(今日游玩日志)
 *         D区（右、贴右）：今日榜单 + 广告栏
 *       B区已取消，原 B 区顶部广告条移到 C 区顶部。
 *       点击难度即开局（控制器负责），无开始按钮、无棋盘预览。
 * 约定（与控制器复用）：
 *       #lobby 大厅容器；#play-state 或 #board-wrap 对局容器；
 *       #lobby-pills 难度; #lobby-challenge 挑战模式; #btn-start-game / #start-btn 开始。
 */
(function () {
  'use strict';

  function ready(fn) {
    if (document.readyState !== 'loading') fn();
    else document.addEventListener('DOMContentLoaded', fn);
  }

  ready(function () {
    const body = document.body;
    const lobby = document.getElementById('lobby');
    const playState = document.getElementById('play-state') || document.getElementById('board-wrap');
    if (!lobby || !playState) return; // 非游戏页（如首页/玩法页）不处理

    const pills = document.getElementById('lobby-pills');
    const challenge = document.getElementById('lobby-challenge');
    const startBtn = document.getElementById('btn-start-game') || document.getElementById('start-btn');
    const shareBtn = document.getElementById('btn-share');
    const backBtn = document.getElementById('back-btn'); // 仅 puzzle 页有，A区已有"返回游戏库"，忽略

    // —— 游戏名 / 规则（优先用页面显式变量，否则自动从现有 DOM 抽取）——
    const gameName =
      window.__GAME_NAME__ ||
      (document.querySelector('.lobby-title') && document.querySelector('.lobby-title').textContent) ||
      (document.getElementById('game-title') && document.getElementById('game-title').textContent) ||
      '数谜';
    let rules = window.__GAME_RULES__;
    if (!rules) {
      const gd = document.getElementById('game-desc');
      const ls = document.querySelector('.lobby-sub');
      rules =
        (gd && gd.textContent.trim()) ||
        (ls && ls.textContent.trim()) ||
        '按规则推理求解，填满且全部正确即通关。';
    }
    // 当前游戏 key（用于底部网格高亮）：URL ?g=xxx 优先，否则文件名
    let key = '';
    try {
      const g = new URLSearchParams(location.search).get('g');
      if (g) key = g;
      else key = location.pathname.split('/').pop().replace(/\.html$/, '');
    } catch (e) {}

    // —— 构建三栏框架（A | C | D，贴边）——
    const ab = document.createElement('div');
    ab.className = 'game-ab game-mode';
    ab.innerHTML =
      '<section class="zone-a">' +
        '<a class="gb-brand" href="index.html#games">' +
          '<span class="logo-mark">数</span><span class="logo-text">数谜</span>' +
          '<span class="gb-back">返回游戏库</span>' +
        '</a>' +
        '<div class="user-card" id="user-card"></div>' +
        '<div class="panel game-rules" id="game-rules">' +
          '<h4 class="gr-title">' + esc(gameName) + ' · 玩法</h4>' +
          '<p class="gr-body">' + esc(rules) + '</p>' +
        '</div>' +
        '<div class="panel diff-panel" id="diff-panel">' +
          '<div class="dp-head">选择难度（点击即开局）</div>' +
          '<div class="dp-pills" id="dp-pills"></div>' +
          '<div class="dp-challenge" id="dp-challenge"></div>' +
        '</div>' +
        '<a class="gb-brand ly-entry" href="rank.html?g=' + encodeURIComponent(key) + '" title="查看本游戏琅琊榜">' +
          '<span class="ly-icon">🏆</span><span class="logo-text">解谜琅琊榜</span>' +
        '</a>' +
      '</section>' +
      '<section class="zone-c" id="zone-c">' +
        '<div class="ad-strip" id="ad-top">栏位建设中</div>' +
      '</section>' +
      '<section class="zone-d" id="zone-d">' +
        '<div class="rank-d" id="rank-d"></div>' +
        '<div class="ad-box" id="ad-d">栏位建设中</div>' +
      '</section>';

    // —— 搬运现有节点进框架（appendChild 会脱离原父节点）——
    const zoneC = ab.querySelector('#zone-c');
    // C区顺序：顶部广告条 → 真实棋盘(点难度即开局) → 大厅(今日游玩日志在底)
    zoneC.appendChild(playState);
    zoneC.appendChild(lobby);

    // 今日榜单：移到 D区（广告栏上方）。
    // 数独家族的"今日榜单"是 .lobby-rank（在 #lobby 内），它才是要挪走的那个；
    // #play-state 内的 #rank-panel 是"最快榜单"（对局天梯），留在 C区与棋盘同区。
    // 逻辑谜题页没有 .lobby-rank，则回退到 .rank-panel / .rank-card（即其"今日榜单"）。
    // 注意：搬节点前 #play-state/#lobby 已被重新挂到 ab（脱离 document），故先在 ab 内查，
    // 再回退到 document（逻辑谜题页的 .rank-panel 是 body 直接子节点，尚未搬入 ab）。
    const rankD = ab.querySelector('#rank-d');
    let rankPanel = ab.querySelector('.lobby-rank') || ab.querySelector('.rank-panel') || ab.querySelector('.rank-card');
    if (!rankPanel) rankPanel = document.querySelector('.lobby-rank') || document.querySelector('.rank-panel') || document.querySelector('.rank-card');
    if (rankPanel && rankD) rankD.appendChild(rankPanel);

    const dpPills = ab.querySelector('#dp-pills');
    const dpChallenge = ab.querySelector('#dp-challenge');
    if (pills) dpPills.appendChild(pills);
    if (challenge) dpChallenge.appendChild(challenge);
    // 统一「选择难度」为数织 .pills > .pill 结构：给容器补 pills、给按钮补 pill
    // （只新增类，不移除各页原有 class，避免破坏数据/事件绑定）
    [pills, challenge].forEach(function (box) {
      if (!box) return;
      box.classList.add('pills');
      box.querySelectorAll('button').forEach(function (b) { b.classList.add('pill'); });
    });
    // 开始按钮取消：点击难度即开局，按钮直接移除
    if (startBtn && startBtn.parentNode) startBtn.remove();

    // 分享按钮：优先放进右侧「操作」卡（作为第 5 个操作按钮），没有操作卡再挂品牌右侧
    const brand = ab.querySelector('.gb-brand');
    if (shareBtn) {
      const actionsGrid = (playState && playState.querySelector('.actions-grid')) || ab.querySelector('.actions-grid') || document.querySelector('.actions-grid');
      if (actionsGrid) {
        shareBtn.className = 'action-btn';
        shareBtn.removeAttribute('style');
        shareBtn.innerHTML =
          '<svg width="18" height="18" viewBox="0 0 24 24" fill="none">' +
          '<circle cx="6" cy="12" r="2.6" stroke="currentColor" stroke-width="2"/>' +
          '<circle cx="17.5" cy="5.5" r="2.6" stroke="currentColor" stroke-width="2"/>' +
          '<circle cx="17.5" cy="18.5" r="2.6" stroke="currentColor" stroke-width="2"/>' +
          '<path d="M8.3 10.8l7-4.1M8.3 13.2l7 4.1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' +
          '</svg><span class="share-label">分享</span>';
        actionsGrid.appendChild(shareBtn);
      } else {
        brand.insertAdjacentElement('afterend', shareBtn);
      }
    }
    if (backBtn && backBtn.parentNode) backBtn.remove();

    // —— 棋盘上方统一操作栏（所有数独/数谜游戏一致）——
    // 第一行：撤销 / 擦除 / 提示 / 检查 / 分享 / 设置（不再有「操作」标签）
    // 第二行：计时器 + 新谜题 + 重来一遍 + 笔记模式 + 空格提示
    (function buildOpsBar() {
      var boardCol = ab.querySelector('.board-col');
      if (!boardCol) return;
      var actionsGrid = ab.querySelector('.actions-grid');
      var notesBtn = ab.querySelector('#tg-notes');
      if (!actionsGrid && !notesBtn) return;

      var bar = document.createElement('div');
      bar.className = 'card ops-bar';
      bar.id = 'ops-bar';

      // 第一行
      var row1 = document.createElement('div');
      row1.className = 'ops-row ops-row-1';
      ['btn-undo', 'btn-erase', 'btn-hint', 'btn-check'].forEach(function (id) {
        var b = ab.querySelector('#' + id);
        if (b) row1.appendChild(b);
      });
      if (actionsGrid) {
        Array.prototype.slice.call(actionsGrid.children).forEach(function (b) {
          if (!b.id || ['btn-undo', 'btn-erase', 'btn-hint', 'btn-check'].indexOf(b.id) === -1) row1.appendChild(b);
        });
      }
      // 设置：把统计栏的齿轮搬进操作栏，改成带文字的按钮
      var gear = ab.querySelector('#btn-settings');
      if (gear) {
        gear.className = 'action-btn';
        gear.innerHTML =
          '<svg width="18" height="18" viewBox="0 0 24 24" fill="none">' +
          '<circle cx="12" cy="12" r="3.2" stroke="currentColor" stroke-width="2"/>' +
          '<path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' +
          '</svg><span>设置</span>';
        row1.appendChild(gear);
      }
      bar.appendChild(row1);

      // 第二行：计时器（从统计栏搬来，去掉「计时」小标签）
      var row2 = document.createElement('div');
      row2.className = 'ops-row ops-row-2';

      var timerEl = ab.querySelector('#timer');
      if (timerEl) {
        var statChip = timerEl.closest ? timerEl.closest('.stat') : null;
        var holder = document.createElement('span');
        holder.className = 'ops-timer';
        holder.innerHTML = '⏱ ';
        holder.appendChild(timerEl);
        row2.appendChild(holder);
        if (statChip && statChip.parentNode) statChip.parentNode.removeChild(statChip);
      }

      // 新谜题（原「新游戏 / 退出本局」）：换一道同难度新题
      var newBtn = ab.querySelector('#btn-new') || ab.querySelector('#quit-btn');
      if (newBtn) {
        newBtn.className = 'action-btn ops-btn-new';
        newBtn.id = 'btn-new';
        newBtn.title = '换一道新题（同难度）';
        newBtn.innerHTML = '<span>新谜题</span>';
        row2.appendChild(newBtn);
      }

      if (notesBtn) row2.appendChild(notesBtn);
      var modeHint = ab.querySelector('.mode-hint');
      if (modeHint) row2.appendChild(modeHint);
      if (row2.children.length) bar.appendChild(row2);

      boardCol.insertBefore(bar, boardCol.firstChild);

      // 搬空的旧卡片（操作 / 输入模式）直接移除
      Array.prototype.forEach.call(ab.querySelectorAll('.control-col .card'), function (c) {
        if (!c.querySelector('.action-btn, .mode-toggle, .rank-list, .rank-tabs, .new-game')) {
          if (c.parentNode) c.parentNode.removeChild(c);
        }
      });
    })();

    // —— 逻辑谜题页（数织/数回/搭桥/点灯等，无 .board-col）：也补一条同样的操作栏 ——
    (function buildPuzzleBar() {
      if (key === 'kakuro') return; // 数和页自建操作栏
      var wrap = playState;
      if (!wrap || wrap.querySelector('.ops-bar')) return;
      var bar = document.createElement('div');
      bar.className = 'card ops-bar';
      bar.id = 'ops-bar';

      var row1 = document.createElement('div');
      row1.className = 'ops-row ops-row-1';
      ['btn-undo', 'btn-erase', 'btn-hint', 'btn-check'].forEach(function (id) {
        var b = document.getElementById(id);
        if (b) row1.appendChild(b);
      });

      var row2 = document.createElement('div');
      row2.className = 'ops-row ops-row-2';
      var t = wrap.querySelector('#timer');
      if (t) {
        var holder = document.createElement('span');
        holder.className = 'ops-timer';
        holder.innerHTML = '⏱ ';
        holder.appendChild(t);
        row2.appendChild(holder);
      }
      var q = wrap.querySelector('#quit-btn');
      if (q) {
        q.className = 'action-btn ops-btn-new';
        q.textContent = '新谜题';
        q.title = '换一道新题（同难度）';
        q.onclick = function () { if (window.__PC__) window.__PC__.startGame(); };
        row2.appendChild(q);
      }
      var notes = wrap.querySelector('#tg-notes');
      if (notes) row2.appendChild(notes);   // 没有候选数的谜题不显示笔记模式
      var mh = wrap.querySelector('.mode-hint');
      if (mh) row2.appendChild(mh);

      if (row1.children.length) bar.appendChild(row1);
      bar.appendChild(row2);
      wrap.insertBefore(bar, wrap.firstChild);

      var gb = wrap.querySelector('.gamebar');
      if (gb) gb.style.display = 'none';
    })();

    // 移除原顶部导航栏（首页无导航，保持一致）
    const topNav = document.querySelector('.game-top') || document.querySelector('nav.nav');
    if (topNav) topNav.remove();

    // 隐藏 lobby 内与 A区 重复的标题/简介/登录提示/游戏描述（避免重复）
    const lt = lobby.querySelector('.lobby-title'); if (lt) lt.style.display = 'none';
    const lsub = lobby.querySelector('.lobby-sub'); if (lsub) lsub.style.display = 'none';
    const ldesc = lobby.querySelector('#game-desc') || lobby.querySelector('.pdesc'); if (ldesc) ldesc.style.display = 'none';
    const lp = lobby.querySelector('#lobby-profile'); if (lp) lp.style.display = 'none';

    // 保留浮层（完成弹窗 / 设置面板），否则 body 清空后会丢失
    ['overlay', 'settings-pop', 'login-pop'].forEach(function (id) {
      const el = document.getElementById(id);
      if (el) ab.appendChild(el);
    });

    // 底部：数谜大集合（切换游戏）
    const bottom = document.createElement('section');
    bottom.className = 'games-bottom';
    bottom.id = 'games-bottom';

    // 组装：清空 body，放入框架 + 底部
    body.classList.add('game-page');
    body.innerHTML = '';
    body.appendChild(ab);
    // 底部游戏网格放进同一个 flex 容器：右侧栏（sticky）能一直冻结到页面最底部
    ab.appendChild(bottom);

    // 渲染账号卡（极简版）与底部游戏网格
    if (window.Level) Level.renderInto(ab.querySelector('#user-card'));
    if (window.GameGrid) GameGrid.renderInto(bottom, key);

    // —— 「荣誉」字段：跟随「已通关」次数自动升级（铜牌→闪耀金星）——
    (function honorField() {
      var total = document.getElementById('score-total');
      var honor = document.getElementById('honor');
      if (!total || !honor) return;
      var TIERS = [
        [501, '闪耀金星', '#FFE066'],
        [201, '金星', '#FFD700'],
        [101, '银星', '#C0C0C0'],
        [51,  '铜星', '#CD9B5A'],
        [21,  '金牌', '#FFD700'],
        [11,  '银牌', '#C0C0C0'],
        [0,   '铜牌', '#CD7F32'],
      ];
      function sync() {
        var n = parseInt(total.textContent, 10) || 0;
        for (var i = 0; i < TIERS.length; i++) {
          if (n >= TIERS[i][0]) {
            honor.textContent = TIERS[i][1];
            honor.style.color = TIERS[i][2];
            honor.style.textShadow = TIERS[i][0] === 501 ? '0 0 8px rgba(255,215,0,.85)' : 'none';
            break;
          }
        }
      }
      sync();
      new MutationObserver(sync).observe(total, { childList: true, characterData: true, subtree: true });
    })();

    // —— 每日/每周/每月：棋盘下方日期选择（所有游戏页统一）——
    (function setupPeriodPicker() {
      if (!window.Period) return;
      const boardEl = document.getElementById('board') || document.querySelector('.board-mount') || document.querySelector('.sudoku-board');
      if (!boardEl) return;
      function levelNameFromBtn(b) {
        if (!b) return '';
        if (b.dataset && b.dataset.level) return b.dataset.level.trim();
        const n = b.querySelector('.lc-name');
        if (n) return n.textContent.trim();
        return (b.textContent || '').replace(/\(\d+\)/g, '').trim();
      }
      Period.attach({
        gameId: key,
        anchor: boardEl,
        onChange: function () {
          // 期号变了：用同一难度重新开局（新题从题库按所选期号取）
          if (typeof window.__SHUMI_NEW_LEVEL__ === 'function') window.__SHUMI_NEW_LEVEL__();
          else {
            const b = document.querySelector('#dp-pills .pill.active, #lobby-pills .lobby-pill.active');
            if (b) b.click();
          }
        },
      });
      // 初始同步（页面默认难度可能是每日/每周/每月）
      const act = document.querySelector('#dp-pills .pill.active, #lobby-pills .lobby-pill.active');
      if (act) Period.sync(levelNameFromBtn(act));
      // 难度切换后同步（点击捕获阶段，先于控制器开局）
      document.addEventListener('click', function (e) {
        const b = e.target.closest && e.target.closest('#dp-pills .pill, #lobby-pills .lobby-pill, .lobby-chal');
        if (!b) return;
        const lv = levelNameFromBtn(b);
        if (lv) setTimeout(function () { Period.sync(lv); }, 0);
      }, true);
    })();

    // 「重来一遍」：同一道题重新开始（各控制器暴露 window.__SHUMI_RESTART__）
    // 有「新游戏」按钮就贴它下面同款样式；没有（数织等逻辑谜题）就放到对局区顶部
    (function injectRestart() {
      const btn = document.createElement('button');
      btn.id = 'btn-restart-same';
      btn.type = 'button';
      btn.textContent = '重来一遍';
      btn.title = '同一道题重新开始：清空填写、计时归零';
      btn.addEventListener('click', function () {
        if (typeof window.__SHUMI_RESTART__ === 'function') window.__SHUMI_RESTART__();
        else if (window.__PC__ && typeof window.__PC__.startGame === 'function') window.__PC__.startGame(true);
      });
      const bn = document.getElementById('btn-new');
      const inBar = !!(bn && bn.closest && bn.closest('#ops-bar'));
      if (bn && bn.parentNode) {
        btn.className = inBar ? 'action-btn ops-btn-restart' : bn.className;
        btn.style.marginTop = inBar ? '0' : '8px';
        bn.parentNode.insertBefore(btn, bn.nextSibling);
      } else {
        btn.className = 'btn btn-ghost';
        btn.style.cssText = 'display:inline-block;margin:0 0 10px;padding:8px 14px;font-size:13px';
        playState.insertBefore(btn, playState.firstChild);
      }
      // 统一搬进操作栏第二行（紧跟「新谜题」），用橙色和其他按钮区分
      const bar = document.getElementById('ops-bar');
      const row2 = bar ? bar.querySelector('.ops-row-2') : null;
      if (row2) {
        btn.className = 'action-btn ops-btn-restart';
        btn.style.margin = '0';
        btn.style.marginTop = '0';
        const newPuzzle = row2.querySelector('#btn-new');
        if (newPuzzle && newPuzzle.parentNode === row2) row2.insertBefore(btn, newPuzzle.nextSibling);
        else row2.appendChild(btn);
      }
    })();
  });

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
})();
