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

  // ===== 荣誉等级：跟随「已通关」总次数升级（数独家族 / 数谜家族共用同一套）=====
  var HONOR_TIERS = [
    [501, '闪耀金星', '#FFE066'],
    [201, '金星', '#FFD700'],
    [101, '银星', '#C0C0C0'],
    [51,  '铜星', '#CD9B5A'],
    [21,  '金牌', '#FFD700'],
    [11,  '银牌', '#C0C0C0'],
    [0,   '铜牌', '#CD7F32'],
  ];
  function honorOf(n) {
    for (var i = 0; i < HONOR_TIERS.length; i++) {
      if (n >= HONOR_TIERS[i][0]) {
        return { name: HONOR_TIERS[i][1], color: HONOR_TIERS[i][2], glow: HONOR_TIERS[i][0] === 501 };
      }
    }
    return { name: '铜牌', color: '#CD7F32', glow: false };
  }

  // —— 首页热身入口（?warmup=1）：自动选次低难度开局 ——
  // 各游戏常规难度按钮均按低→高排列（每日/每周/每月在挑战区或排在最后），
  // 故次低档 = 常规难度里的第二个按钮。脚本在页尾执行、引擎已初始化，
  // 赶在自动开局（puzzle-core 200ms 定时器）之前点击，避免重复开局/记日志。
  (function warmupPick() {
    var params;
    try { params = new URLSearchParams(location.search); } catch (e) { return; }
    if (params.get('warmup') !== '1') return;
    var tries = 0;
    (function attempt() {
      var box = document.getElementById('lobby-pills');
      var btns = box ? Array.prototype.filter.call(box.querySelectorAll('button'), function (b) {
        return !/每日|每周|每月/.test(b.textContent || '');
      }) : [];
      if (btns.length >= 2) {
        if (!btns[1].classList.contains('active')) btns[1].click();
        params.delete('warmup');
        try {
          var qs = params.toString();
          history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
        } catch (e) {}
        return;
      }
      if (++tries < 20) setTimeout(attempt, 50);
    })();
  })();

  // 已通关总数（服务端 profile.completedGames），数谜页的「已通关 / 荣誉」用它
  var completedTotal = 0;
  var completedLoaded = false;

  function paintHonor(box) {
    if (!box) box = document.querySelector('.ops-stats');
    if (!box) return;
    var t = box.querySelector('#ph-total');
    if (t && t.textContent !== String(completedTotal)) t.textContent = String(completedTotal);
    var h = box.querySelector('#ph-honor');
    if (h) {
      var tier = honorOf(completedTotal);
      if (h.textContent !== tier.name) h.textContent = tier.name;
      h.style.color = tier.color;
      h.style.textShadow = tier.glow ? '0 0 8px rgba(255,215,0,.85)' : 'none';
    }
  }

  // 精通星级：给难度按钮挂星级小字（★ 已得星 + 距下一星进度，悬停看详情）
  function paintMasteryPills(mastery) {
    if (!mastery || !window.Mastery) return;
    var key = '';
    try {
      key = new URLSearchParams(location.search).get('g') ||
        location.pathname.split('/').pop().replace(/\.html$/, '');
    } catch (e) {}
    if (!mastery[key]) return;
    if (!document.getElementById('style-mastery-stars')) {
      var st = document.createElement('style');
      st.id = 'style-mastery-stars';
      st.textContent = '.mastery-stars{display:block;font-size:10px;line-height:1.3;' +
        'color:#e8a020;font-weight:700;letter-spacing:.02em}';
      document.head.appendChild(st);
    }
    var btns = document.querySelectorAll('#dp-pills button, #dp-challenge button, #lobby-pills button, #lobby-challenge button');
    Array.prototype.forEach.call(btns, function (b) {
      var lv = b.getAttribute('data-mastery-level');
      if (!lv) {
        lv = (b.dataset && b.dataset.level) ||
          (b.querySelector('.lc-name') && b.querySelector('.lc-name').textContent) ||
          (b.textContent || '').replace(/\(\d+\)/g, '');
        lv = String(lv || '').trim();
        if (lv) b.setAttribute('data-mastery-level', lv);
      }
      var cell = Mastery.cellOf(mastery, key, lv);
      var span = b.querySelector('.mastery-stars');
      if (!cell || !cell.count) { if (span) span.remove(); return; }
      if (!span) {
        span = document.createElement('span');
        span.className = 'mastery-stars';
        b.appendChild(span);
      }
      span.textContent = Mastery.label(cell);
      b.title = Mastery.title(cell);
    });
  }

  function refreshCompleted() {
    var cid = (window.Auth && Auth.clientId) ? Auth.clientId() : (localStorage.getItem('shumi_client_id') || '');
    if (!cid) { completedLoaded = true; return Promise.resolve(); }
    return fetch('/api/me?clientId=' + encodeURIComponent(cid))
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        completedLoaded = true;
        if (d && d.ok && d.profile) {
          completedTotal = d.profile.completedGames || 0;
          paintHonor(document.querySelector('.ops-stats'));
          paintMasteryPills(d.profile.mastery);
        }
      })
      .catch(function () { completedLoaded = true; });
  }
  // 供各引擎在通关后调用（数谜通关会走 loadRank，那里会顺带刷新）
  window.__SHUMI_STATS_REFRESH__ = refreshCompleted;
  // 登录/退出后星级归属变化，重刷难度按钮星级
  window.addEventListener('shumi:auth', function () { refreshCompleted(); });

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
        '<div class="rail-brand">' +
          '<a class="brand" href="index.html" title="返回首页"><svg class="logo-svg" width="34" height="34" viewBox="0 0 120 120" aria-hidden="true"><rect x="12" y="32" width="42" height="42" rx="10" fill="#1d4ed8"/><text x="33" y="61" text-anchor="middle" font-size="24" font-weight="900" fill="#fff" font-family="Arial,sans-serif">1</text><rect x="48" y="12" width="42" height="42" rx="10" fill="#1d4ed8"/><text x="69" y="41" text-anchor="middle" font-size="24" font-weight="900" fill="#fff" font-family="Arial,sans-serif">2</text><rect x="30" y="68" width="42" height="42" rx="10" fill="#1d4ed8"/><text x="51" y="97" text-anchor="middle" font-size="24" font-weight="900" fill="#fff" font-family="Arial,sans-serif">3</text><rect x="68" y="50" width="42" height="42" rx="10" fill="#ff6a1a"/><text x="89" y="79" text-anchor="middle" font-size="24" font-weight="900" fill="#fff" font-family="Arial,sans-serif">?</text></svg><span class="rb-name">数谜<small>Logic Puzzles</small></span></a>' +
        '</div>' +
        '<div class="user-card" id="user-card"></div>' +
        '<div class="rules-wrap" id="game-rules">' +
          '<button class="rules-btn" type="button" aria-expanded="false" aria-haspopup="true">' +
            '<span class="rules-btn-icon" aria-hidden="true">📖</span>玩法说明<span class="rules-btn-arrow" aria-hidden="true">›</span>' +
          '</button>' +
          '<div class="rules-pop" role="tooltip">' +
            '<h4 class="gr-title">' + esc(gameName) + ' · 玩法</h4>' +
            '<p class="gr-body">' + esc(rules) + '</p>' +
            '<a class="rules-more" href="tutorial.html">全部游戏玩法 →</a>' +
          '</div>' +
        '</div>' +
        '<div class="panel diff-panel" id="diff-panel">' +
          '<div class="dp-head">选择难度（点击即开局）</div>' +
          '<div class="dp-pills" id="dp-pills"></div>' +
          '<div class="dp-challenge" id="dp-challenge"></div>' +
        '</div>' +
        '<a class="gb-brand ly-entry" href="rank.html?g=' + encodeURIComponent(key) + '" title="查看本游戏群英阁">' +
          '<span class="ly-icon">🏆</span><span class="logo-text">群英阁</span>' +
        '</a>' +
        '<a class="sponsor-entry" href="sponsor.html">赞助本站</a>' +
      '</section>' +
      '<section class="zone-c" id="zone-c"></section>' +
      '<section class="zone-d" id="zone-d">' +
        /* D 区顺序：广告位 → 最快榜单 → 进度/快捷键等辅助卡 */
        '<div class="ad-box" id="ad-d"></div>' +
        '<div class="rank-d" id="rank-d"></div>' +
        '<div class="side-extra" id="side-extra"></div>' +
      '</section>';

    // —— 搬运现有节点进框架（appendChild 会脱离原父节点）——
    const zoneC = ab.querySelector('#zone-c');
    // C区顺序：顶部广告条 → 真实棋盘(点难度即开局) → 大厅(今日游玩日志在底)
    zoneC.appendChild(playState);
    zoneC.appendChild(lobby);

    // 「最快榜单」统一搬进 D 区（右侧广告栏下面），所有数独 / 数谜 / 逻辑谜题一致。
    // 优先对局内按难度过滤的 #rank-panel（数独家族）/ .rank-panel（逻辑谜题），
    // 没有才退到大厅榜单 .lobby-rank。
    const rankD = ab.querySelector('#rank-d');
    let rankPanel =
      ab.querySelector('#rank-panel') || ab.querySelector('.rank-panel') ||
      ab.querySelector('.lobby-rank') || ab.querySelector('.rank-card');
    if (!rankPanel) {
      rankPanel = document.querySelector('#rank-panel') || document.querySelector('.rank-panel') ||
                  document.querySelector('.lobby-rank') || document.querySelector('.rank-card');
    }
    if (rankPanel && rankD) {
      rankD.appendChild(rankPanel);
      // 逻辑谜题页的榜单标题叫「今日榜单」，统一成「最快榜单」
      const rpTitle = rankPanel.querySelector('.sp-title, .c-title');
      if (rpTitle && /今日榜单/.test(rpTitle.textContent)) {
        rpTitle.innerHTML = '<span class="sp-icon">🏆</span> 最快榜单';
      }
    }
    // 大厅里那份重复的榜单卡直接隐藏，避免 D 区出现两份榜单
    Array.prototype.forEach.call(ab.querySelectorAll('#lobby .lobby-rank'), function (el) {
      if (el !== rankPanel) el.style.display = 'none';
    });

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

    // —— 棋盘上方统一操作栏（数独 / 数谜 / 逻辑谜题全部一致）——
    // 第一行：撤销 / 擦除 / 提示 / 检查 / 分享 / 设置
    // 第二行：新谜题 / 重来一遍 / 返回大厅 / 笔记模式（不再放计时器，用时看右上「本局用时」）
    (function buildOpsBar() {
      if (key === 'kakuro') return; // 数和页自建同款操作栏
      var boardCol = ab.querySelector('.board-col');
      var host = boardCol || playState;
      if (!host || host.querySelector('.ops-bar')) return;

      var bar = document.createElement('div');
      bar.className = 'card ops-bar';
      bar.id = 'ops-bar';

      // ===== 第一行：6 个操作按钮（哪个游戏缺就现场补，保证一个不漏） =====
      var ROW1 = [
        ['btn-undo',     '撤销', '<path d="M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3"/>'],
        ['btn-erase',    '擦除', '<path d="M4 15l7-7 8 8-4 4H8l-4-4Z"/><path d="M9 10l5 5"/>'],
        ['btn-hint',     '提示', '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10c1 1 1 2 1 3h6c0-1 0-2 1-3a6 6 0 0 0-4-10Z"/>'],
        ['btn-check',    '检查', '<path d="M5 13l4 4L19 7"/>'],
        ['btn-share',    '分享', '<circle cx="6" cy="12" r="2.6"/><circle cx="17.5" cy="5.5" r="2.6"/><circle cx="17.5" cy="18.5" r="2.6"/><path d="M8.3 10.8l7-4.1M8.3 13.2l7 4.1"/>'],
        ['btn-settings', '设置', '<circle cx="12" cy="12" r="3.2"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6"/>']
      ];
      var row1 = document.createElement('div');
      row1.className = 'ops-row ops-row-1';
      ROW1.forEach(function (item) {
        var id = item[0];
        var b = ab.querySelector('#' + id) || document.getElementById(id);
        if (!b) {
          b = document.createElement('button');
          b.type = 'button';
          b.id = id;
          b.addEventListener('click', fallbackAct(id));
        }
        b.className = 'action-btn ops-act';
        b.removeAttribute('style');
        // 数独家族原本就是「图标 + 文字」（提示/检查还带次数徽标）→ 原样保留，只搬位置
        if (id === 'btn-settings' || !b.querySelector('svg')) {
          b.innerHTML = svg18(item[2]) + '<span>' + item[1] + '</span>';
        }
        row1.appendChild(b);
      });
      bar.appendChild(row1);

      // ===== 第二行：新谜题 / 重来一遍 / 返回大厅 / 笔记模式 =====
      var row2 = document.createElement('div');
      row2.className = 'ops-row ops-row-2';

      // 新谜题：换一道同难度新题（原「新游戏 / 退出本局」）
      var newBtn = ab.querySelector('#btn-new') || ab.querySelector('#quit-btn');
      if (!newBtn) { newBtn = document.createElement('button'); newBtn.type = 'button'; }
      newBtn.id = 'btn-new';
      newBtn.className = 'action-btn ops-btn-new';
      newBtn.title = '换一道新题（同难度）';
      newBtn.innerHTML = '<span>新游戏</span>';
      newBtn.onclick = function () {
        // 断点续玩：新游戏 = 清本难度/本期存档开新局（控制器钩子优先，
        // 不能退回点难度按钮——那会恢复未完成存档）
        if (typeof window.__SHUMI_NEW_GAME__ === 'function') return window.__SHUMI_NEW_GAME__();
        if (window.__PC__ && typeof window.__PC__.startGame === 'function') return window.__PC__.startGame(false, { forceNew: true });
        var p = document.querySelector('#dp-pills .pill.active, #lobby-pills .lobby-pill.active');
        if (p) p.click();
      };
      row2.appendChild(newBtn);

      // 重来一遍：同一道题重开（清空填写、计时归零）
      var restart = document.createElement('button');
      restart.type = 'button';
      restart.id = 'btn-restart-same';
      restart.className = 'action-btn ops-btn-restart';
      restart.textContent = '重来一遍';
      restart.title = '同一道题重新开始：清空填写、计时归零';
      restart.addEventListener('click', function () {
        if (typeof window.__SHUMI_RESTART__ === 'function') window.__SHUMI_RESTART__();
        else if (window.__PC__ && typeof window.__PC__.startGame === 'function') window.__PC__.startGame(true);
      });
      row2.appendChild(restart);

      // 返回大厅：回到本游戏大厅（难度 / 每日每周每月入口）
      var backHome = document.createElement('button');
      backHome.type = 'button';
      backHome.id = 'btn-ops-back';
      backHome.className = 'action-btn ops-btn-back';
      backHome.innerHTML = '<span>其他谜题</span>';
      backHome.addEventListener('click', function () {
        var t = document.getElementById('games-bottom');
        if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      row2.appendChild(backHome);

      // 笔记模式：只有带候选数的谜题才出现。建栏时直接放进操作栏第二行
      // （电脑版复原 2027-01-01；2027-01-03 站长发现仍在栏外——旧版先建栏下
      // dock 再靠 arrangePlayHead 轮询搬移，缓存旧 shell / 搬移未跑时就露在栏外。
      // 现在出生即在栏内，手机端由 arrangePlayHead 搬到栏下吸顶 dock。）
      var notesBtn = ab.querySelector('#tg-notes');
      if (notesBtn) row2.appendChild(notesBtn);
      var modeHint = ab.querySelector('.mode-hint');
      if (modeHint) row2.appendChild(modeHint);

      if (row2.children.length) bar.appendChild(row2);
      host.insertBefore(bar, host.firstChild);

      // ===== 计时器统一隐藏：只保留右上角「本局用时」 =====
      var timerEl = ab.querySelector('#timer');
      if (timerEl) {
        var chip = timerEl.closest ? timerEl.closest('.stat') : null;
        if (chip) chip.style.display = 'none';
        else {
          var gb = timerEl.closest ? timerEl.closest('.gamebar') : null;
          if (gb) gb.style.display = 'none';
          else timerEl.style.display = 'none';
        }
      }

      // ===== 清掉旧控制列：整列（含「快捷键」卡）直接删除，把宽度让给棋盘 =====
      // 「快捷键」卡不再搬去 D 区（用户要求整个删掉，榜单下面保持清爽）
      var controlCol = ab.querySelector('.control-col');
      if (controlCol) controlCol.remove();
    })();

    // —— 把「本局用时 / 已通关 / 荣誉」搬到操作栏右侧，排成同一行（所有游戏统一）——
    // 原来统计栏独占一行在右上角、操作栏另起一行，两行错位显得空；现在合成一条横栏。
    (function arrangePlayHead() {
      var zoneC = ab.querySelector('#zone-c');
      if (!zoneC) return;

      function syncStats(head) {
        // 注意：下面自建的统计盒也带 .stats 类（带 data-ph-box 标记），查询必须排除它，
        // 否则第二次同步会命中自建盒并提前 return，ph-time 再也不镜像 #timer（时钟冻在 00:00）
        var stats = ab.querySelector('.stats:not([data-ph-box])');
        if (stats) {
          if (stats.parentNode !== head) head.appendChild(stats);
          stats.classList.add('ops-stats');
          // 统计栏里已经不用的「计时」项确保隐藏
          Array.prototype.forEach.call(stats.querySelectorAll('.stat'), function (s) {
            var l = s.querySelector('.l');
            if (l && l.textContent.trim() === '计时') s.style.display = 'none';
          });
          // 「本局用时」由文末 shell 自主时钟驱动，不再镜像引擎 #timer
          return;
        }
        // 没有统计栏的游戏（数织/温度计/数和等数谜）：补一整排
        // 「本局用时 / 已通关 / 荣誉」，与数独家族完全一致
        var box = head.querySelector('[data-ph-box]');
        if (!box) {
          box = document.createElement('div');
          box.className = 'stats ops-stats';
          box.setAttribute('data-ph-box', '1');
          box.innerHTML =
            '<div class="stat score"><span class="l">本局用时</span>' +
              '<span class="v mono" id="ph-time">00:00</span></div>' +
            '<div class="stat score"><span class="l">已通关</span>' +
              '<span class="v mono" id="ph-total">0</span></div>' +
            '<div class="stat honor"><span class="l">荣誉</span>' +
              '<span class="v mono" id="ph-honor">&mdash;</span></div>';
          head.appendChild(box);
        }
        // ph-time 由文末 shell 自主时钟驱动
        paintHonor(head);
      }

      // 「选难度」弹窗：克隆左栏难度按钮（点击代理原按钮开局），点选即关并回到棋盘
      // 暴露给通关弹窗中间的「选难度」按钮（手机端，站长 2026-12-31），与页面按钮同一效果
      window.__SHUMI_OPEN_DIFF__ = function () { openDiffPicker(); };
      function openDiffPicker() {
        var old = document.querySelector('.nd-diff-pop');
        if (old) { old.remove(); return; }
        var src = Array.prototype.slice.call(document.querySelectorAll(
          '#dp-pills button, #dp-challenge button'));
        if (!src.length) {
          var dp = document.getElementById('diff-panel');
          if (dp) dp.scrollIntoView({ behavior: 'smooth', block: 'center' });
          return;
        }
        var pop = document.createElement('div');
        pop.className = 'nd-diff-pop';
        pop.innerHTML = '<div class="nd-diff-card" role="dialog" aria-label="选择难度">' +
          '<div class="nd-diff-head"><span>选择难度（点击即开局）</span>' +
          '<button type="button" class="nd-diff-close" aria-label="关闭">✕</button></div>' +
          '<div class="nd-diff-grid"></div></div>';
        var grid = pop.querySelector('.nd-diff-grid');
        src.forEach(function (b) {
          var c = document.createElement('button');
          c.type = 'button';
          c.className = 'nd-diff-opt' + (b.classList.contains('active') ? ' active' : '');
          var name = (b.dataset && b.dataset.level) ||
            (b.querySelector('.lc-name') && b.querySelector('.lc-name').textContent) ||
            (b.childNodes[0] && b.childNodes[0].textContent) || b.textContent;
          var stars = b.querySelector('.mastery-stars');
          c.innerHTML = '<span></span>' + (stars ? '<small></small>' : '');
          c.querySelector('span').textContent = String(name).trim();
          if (stars) c.querySelector('small').textContent = stars.textContent;
          c.addEventListener('click', function () {
            pop.remove();
            b.click();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          });
          grid.appendChild(c);
        });
        pop.addEventListener('click', function (e) {
          if (e.target === pop || e.target.closest('.nd-diff-close')) pop.remove();
        });
        document.body.appendChild(pop);
      }

      function ensure() {
        var head = zoneC.querySelector('.play-head');
        var bars = Array.prototype.slice.call(zoneC.querySelectorAll('.ops-bar'));
        // 只认「还没被收进顶栏」的操作栏（数和 / 逻辑谜题换题会重建一份新的）
        var outside = bars.filter(function (x) { return !x.closest('.play-head'); });
        if (!head) {
          if (!outside.length) return;
          head = document.createElement('div');
          head.className = 'play-head';
          zoneC.insertBefore(head, playState);
        }
        if (outside.length) {
          // 新栏替换旧栏，避免换题后留下两条操作栏
          Array.prototype.forEach.call(head.querySelectorAll('.ops-bar'), function (old) {
            if (old !== outside[0]) old.remove();
          });
          head.insertBefore(outside[0], head.firstChild);
        }
        if (!head.querySelector('.ops-bar')) return;
        if (!head.querySelector('.ops-theme')) {
          var tb = document.createElement('button');
          tb.className = 'theme-toggle ops-theme';
          tb.type = 'button';
          tb.setAttribute('data-theme-toggle', '');
          tb.textContent = '☾ 深色';
          head.appendChild(tb);
          if (window.__SHUMI_THEME_SYNC__) window.__SHUMI_THEME_SYNC__();
        }
        if (!head.querySelector('.ops-user')) {
          var ul = document.createElement('a');
          ul.className = 'ops-user';
          ul.href = 'profile.html';
          ul.title = '个人中心';
          // 未登录时左上是「登录」按钮：进登录/注册弹窗，不进个人中心（档案）
          ul.addEventListener('click', function (e) {
            var logged = window.Auth && window.Auth.isLoggedIn
              ? window.Auth.isLoggedIn()
              : (function () { try { return localStorage.getItem('shumi_logged_in') === '1'; } catch (err) { return false; } })();
            if (!logged && window.Auth && window.Auth.open) {
              e.preventDefault();
              window.Auth.open().catch(function () {});
            }
          });
          head.insertBefore(ul, head.firstChild);
        }
        var userEl = head.querySelector('.ops-user');
        var uname = '';
        var loggedIn = false;
        try {
          uname = localStorage.getItem('shumi_player_name') || '';
          loggedIn = localStorage.getItem('shumi_logged_in') === '1' && !!uname;
        } catch (e) {}
        var utext = loggedIn ? uname : '登录';
        if (userEl.textContent !== utext) userEl.textContent = utext;
        userEl.title = loggedIn ? '个人中心' : '登录 / 注册';
        var trackLine = head.querySelector('.ops-track-line');
        if (trackLine) {
          var diffEl = trackLine.querySelector('.ops-diff');
          if (!diffEl) {
            diffEl = document.createElement('span');
            diffEl.className = 'ops-diff';
            trackLine.appendChild(diffEl);
          }
          var act = document.querySelector('#dp-pills .pill.active, #dp-challenge .pill.active, #lobby-pills .lobby-pill.active, #lobby-challenge .lobby-chal.active');
          var dtext = '';
          if (act) {
            dtext = (act.dataset && act.dataset.level) ||
              (act.querySelector('.lc-name') && act.querySelector('.lc-name').textContent) ||
              act.textContent || '';
            dtext = String(dtext).replace(/★[^\s]*/g, '').replace(/\(\d+\)/g, '').trim();
          }
          if (diffEl.textContent !== dtext) diffEl.textContent = dtext;
        }
        if (!head.querySelector('.ops-gname')) {
          var gn = document.createElement('span');
          gn.className = 'ops-gname';
          gn.textContent = gameName;
          head.insertBefore(gn, head.firstChild);
        }
        syncStats(head);
        // 笔记开关吸顶偏移 = 操作栏实际高度（手机端 .notes-dock 用）
        try { document.documentElement.style.setProperty('--play-head-h', head.offsetHeight + 'px'); } catch (e) {}
        // 笔记开关位置分端（站长 2027-01-01 复原电脑版）：
        // 电脑（>860px）：笔记塞回操作栏第二行（新游戏/重来一遍/其他谜题之后），
        //   不再有栏下笔记行，也没有「选难度」按钮（左栏选难度照旧）；
        // 手机（≤860px）：笔记吸顶在操作栏下，与「选难度」「玩法说明」同排（2026-12-30 模板不变）。
        var isMobile = window.matchMedia && window.matchMedia('(max-width:860px)').matches;
        var notesToggle = ab.querySelector('#tg-notes') || ab.querySelector('.kk-candtoggle');
        var rulesWrap = ab.querySelector('.rules-wrap');
        var docks = ab.querySelectorAll('.notes-dock');
        if (!isMobile) {
          // 玩法说明恢复左栏原位（可能还挂在手机 nd-row 里，先搬走再删行）
          if (rulesWrap && rulesWrap.parentNode !== ab.querySelector('.zone-a')) {
            var zoneA0 = ab.querySelector('.zone-a');
            if (zoneA0) zoneA0.insertBefore(rulesWrap, ab.querySelector('#diff-panel'));
          }
          var oldRow = zoneC.querySelector('.nd-row');
          if (oldRow) oldRow.remove();
          if (notesToggle) {
            var row2 = head.querySelector('.ops-bar .ops-row-2');
            if (row2 && notesToggle.parentNode !== row2) {
              var mh = row2.querySelector('.mode-hint');
              if (mh) row2.insertBefore(notesToggle, mh);
              else row2.appendChild(notesToggle);
            }
          }
          Array.prototype.forEach.call(docks, function (d) { d.remove(); });
        } else {
          // 笔记开关旁「选难度」（不吸顶）：静态行占位 + 笔记 dock 负边距叠回同排，
          // 滚动时只有笔记开关吸顶，选难度随页面滚走（站长 2026-12-30）
          var dock = docks.length ? docks[docks.length - 1] : null;
          Array.prototype.forEach.call(docks, function (d) { if (d !== dock) d.remove(); });
          if (!dock && notesToggle) {
            // 从电脑版缩回手机宽度：笔记还在操作栏里，重新建 dock 搬出来
            dock = document.createElement('div');
            dock.className = 'notes-dock';
            dock.appendChild(notesToggle);
          }
          var ndRow = zoneC.querySelector('.nd-row');
          if (!ndRow) {
            ndRow = document.createElement('div');
            ndRow.className = 'nd-row';
            ndRow.innerHTML = '<span class="nd-spacer" aria-hidden="true"></span>' +
              '<button type="button" class="nd-diff-btn" id="btn-pick-diff">选难度</button>';
            ndRow.querySelector('.nd-diff-btn').addEventListener('click', openDiffPicker);
          }
          ndRow.classList.toggle('nd-has-notes', !!dock);
          if (ndRow.parentNode !== zoneC || ndRow.previousSibling !== head) {
            zoneC.insertBefore(ndRow, head.nextSibling);
          }
          // 手机端：玩法说明移上来与「选难度」并列（下方难度栏手机端隐藏，见 style.css；
          // 难度按钮仍在 DOM 里，选难度弹窗克隆/代理点击不受影响）。
          if (rulesWrap && rulesWrap.parentNode !== ndRow) ndRow.appendChild(rulesWrap);
          // 笔记开关统一搬到操作栏正下方（zone-c 层）：留在棋盘 overflow 容器里 sticky 会被顶偏/失效
          if (dock && (dock.parentNode !== zoneC || dock.previousSibling !== ndRow)) {
            zoneC.insertBefore(dock, ndRow.nextSibling);
          }
        }
        // 统计栏搬空后，原来的 .game-header 壳子直接删掉，省下一整行高度
        var gh = ab.querySelector('.game-header');
        if (gh && !gh.querySelector('.stats')) gh.remove();
      }

      ensure();
      // 数和 / 逻辑谜题的工具栏是渲染后才生成的 → 监听补齐（新谜题、换难度也会重建）
      try {
        new MutationObserver(function () { ensure(); })
          .observe(playState, { childList: true, subtree: true });
      } catch (e) {}
      // 窗口缩放跨 860 断点立即重排笔记开关位置，不等 800ms 轮询
      try {
        var rzT = null;
        window.addEventListener('resize', function () {
          clearTimeout(rzT); rzT = setTimeout(ensure, 60);
        });
      } catch (e) {}
      setInterval(function () {
        var head = ab.querySelector('.play-head');
        if (head) ensure();
      }, 800);
    })();

    // 逻辑谜题：Ctrl+Z 撤销（数独家族各有自己的快捷键，这里只管走 GameActions 的引擎）
    document.addEventListener('keydown', function (e) {
      var _t = e.target; if (_t && (_t.tagName === 'INPUT' || _t.tagName === 'TEXTAREA' || _t.isContentEditable)) return;
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey) return;
      if (e.key !== 'z' && e.key !== 'Z') return;
      if (window.GameActions && typeof window.GameActions.undo === 'function') {
        e.preventDefault();
        window.GameActions.undo();
      }
    });

    // 全站快捷键：C = 检查（走按钮同一条点击链路，输入框内不触发）
    document.addEventListener('keydown', function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key !== 'c' && e.key !== 'C') return;
      var t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      var b = document.getElementById('btn-check');
      if (!b) {
        // 数和等自建工具栏没有 id，按按钮文字兜底
        var all = document.querySelectorAll('.action-btn');
        for (var i = 0; i < all.length; i++) {
          if ((all[i].textContent || '').indexOf('检查') >= 0) { b = all[i]; break; }
        }
      }
      if (!b || b.disabled) return;
      e.preventDefault();
      b.click();
    });

    function svg18(inner) {
      return '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
        'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>';
    }

    function toast(msg) {
      var t = document.getElementById('pa-toast');
      if (!t) {
        t = document.createElement('div');
        t.id = 'pa-toast';
        t.className = 'pa-toast';
        document.body.appendChild(t);
      }
      t.textContent = msg;
      t.classList.add('show');
      clearTimeout(toast._t);
      toast._t = setTimeout(function () { t.classList.remove('show'); }, 1800);
    }

    function doShare() {
      var url = location.origin + location.pathname;
      var title = gameName + ' · 数谜 ShuMi';
      if (navigator.share) { navigator.share({ title: title, url: url }).catch(function () {}); return; }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(
          function () { toast('链接已复制，去粘贴给朋友吧'); },
          function () { toast('复制失败，请手动复制地址栏'); }
        );
      } else toast('复制失败，请手动复制地址栏');
    }

    // 逻辑谜题页缺的按钮走这里：交给各引擎暴露的 GameActions
    function fallbackAct(id) {
      return function () {
        var A = window.GameActions || {};
        if (id === 'btn-undo') { if (A.undo) return A.undo(); return toast('已经无步可撤'); }
        if (id === 'btn-erase') { if (A.erase) return A.erase(); return toast('先点一格再擦除'); }
        if (id === 'btn-hint') { if (A.hint) return A.hint(); return toast('本游戏暂无提示'); }
        if (id === 'btn-check') { if (A.check) return A.check(); return toast('本游戏暂无检查'); }
        if (id === 'btn-share') return doShare();
        if (id === 'btn-settings') return openPuzzleSettings();
      };
    }

    function setBoardZoom(z) {
      var board = document.getElementById('board');
      if (board) board.style.zoom = (z && z !== 1) ? String(z) : '';
      try { localStorage.setItem('shumi_board_zoom', String(z || 1)); } catch (e) {}
    }

    function openPuzzleSettings() {
      var pop = document.getElementById('pa-settings');
      if (!pop) {
        pop = document.createElement('div');
        pop.id = 'pa-settings';
        pop.className = 'pa-settings';
        pop.innerHTML =
          '<div class="pas-backdrop"></div>' +
          '<div class="pas-panel">' +
            '<div class="pas-head"><span>设置</span><button class="pas-close" type="button">&times;</button></div>' +
            '<div class="pas-row"><span>棋盘缩放</span><div class="pas-seg" id="pas-zoom">' +
              '<button type="button" data-z="0.85">小</button>' +
              '<button type="button" data-z="1" class="active">标准</button>' +
              '<button type="button" data-z="1.15">大</button>' +
            '</div></div>' +
            '<div class="pas-row"><span>自动检查<small>每步自动标红填错的地方</small></span>' +
              '<button class="pas-sw" id="pas-auto" type="button" aria-pressed="false"><span class="pas-dot"></span></button>' +
            '</div>' +
            '<div class="pas-tip">设置只影响本机浏览器</div>' +
          '</div>';
        document.body.appendChild(pop);
        pop.querySelector('.pas-close').onclick = function () { pop.classList.remove('show'); };
        pop.querySelector('.pas-backdrop').onclick = function () { pop.classList.remove('show'); };

        var zBtns = pop.querySelectorAll('#pas-zoom button');
        Array.prototype.forEach.call(zBtns, function (b) {
          b.onclick = function () {
            Array.prototype.forEach.call(zBtns, function (x) { x.classList.remove('active'); });
            b.classList.add('active');
            setBoardZoom(parseFloat(b.dataset.z));
          };
        });

        var auto = pop.querySelector('#pas-auto');
        auto.onclick = function () {
          var on = auto.getAttribute('aria-pressed') !== 'true';
          auto.setAttribute('aria-pressed', on ? 'true' : 'false');
          window.PA_AUTOCHECK = on;
          try { localStorage.setItem('shumi_autocheck', on ? '1' : '0'); } catch (e) {}
        };

        var savedZoom = 1, savedAuto = '0';
        try {
          savedZoom = parseFloat(localStorage.getItem('shumi_board_zoom')) || 1;
          savedAuto = localStorage.getItem('shumi_autocheck') || '0';
        } catch (e) {}
        setBoardZoom(savedZoom);
        Array.prototype.forEach.call(zBtns, function (x) {
          x.classList.toggle('active', parseFloat(x.dataset.z) === savedZoom);
        });
        if (savedAuto === '1') { auto.setAttribute('aria-pressed', 'true'); window.PA_AUTOCHECK = true; }
      }
      pop.classList.toggle('show');
    }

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

    // 组装：清空 body，放入顶部广告条 + 三栏框架 + 页脚（备案号全站可见）
    // 游戏页无导航栏：最上面是 #ad-top（固定上端、空时隐藏），操作栏紧挨其下；
    // 品牌与主题切换已移入左栏顶部。
    body.classList.add('game-page');
    body.innerHTML = '';
    var adTop = document.createElement('div');
    adTop.className = 'ad-strip';
    adTop.id = 'ad-top';
    body.appendChild(adTop);
    body.appendChild(ab);
    var foot = document.createElement('footer');
    foot.className = 'site-beian';
    var _fy=new Date().getFullYear(); foot.innerHTML = '© '+(_fy>2026?'2026\u2013'+_fy:'2026')+' 我要聪明 · <a class="beian" href="https://beian.miit.gov.cn/" target="_blank" rel="noopener">沪ICP备2026058405号</a>';
    body.appendChild(foot);
    if (window.__SHUMI_THEME_SYNC__) window.__SHUMI_THEME_SYNC__();

    /* 广告：游戏页统一接入，经去广告门 adgate.js 判定——
       有效赞助用户跳过加载 ads.js（容器不动、赞助卡不进页面）；
       其余玩家在外壳生成 #ad-d 后加载 ads.js + 关广告赞助卡。 */
    if (window.ShumiAdGate) {
      ShumiAdGate.load();
    } else if (!document.querySelector('script[src$="js/adgate.js"]')) {
      const gateScript = document.createElement('script');
      gateScript.src = 'js/adgate.js';
      gateScript.onload = function () { if (window.ShumiAdGate) ShumiAdGate.load(); };
      gateScript.onerror = function () {
        // adgate 加载失败兜底：按旧方式直接加载广告，不丢广告位
        ['js/ads.js', 'js/sponsor-card.js'].forEach(function (src) {
          if (!document.querySelector('script[src$="' + src + '"]')) {
            const s = document.createElement('script');
            s.src = src;
            document.head.appendChild(s);
          }
        });
      };
      document.head.appendChild(gateScript);
    }
    /* 新手/高手 track 标签：操作栏游戏名下方图标行 + 底部卡名图标（见 track.js） */
    if (!document.querySelector('script[src$="js/track.js"]')) {
      const trackScript = document.createElement('script');
      trackScript.src = 'js/track.js';
      document.head.appendChild(trackScript);
    }
    // 底部游戏网格放进同一个 flex 容器：右侧栏（sticky）能一直冻结到页面最底部
    ab.appendChild(bottom);

    // 玩法说明：桌面悬停显示（CSS），触屏点击切换、点外关闭
    (function rulesPop() {
      var wrap = ab.querySelector('.rules-wrap');
      if (!wrap) return;
      var btn = wrap.querySelector('.rules-btn');
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var open = wrap.classList.toggle('open');
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
      document.addEventListener('click', function (e) {
        if (!wrap.contains(e.target)) {
          wrap.classList.remove('open');
          btn.setAttribute('aria-expanded', 'false');
        }
      });
    })();

    // 渲染账号卡（极简版）与底部游戏网格
    if (window.Level) Level.renderInto(ab.querySelector('#user-card'));
    if (window.GameGrid) GameGrid.renderInto(bottom, key);

    // —— 「荣誉」字段：跟随「已通关」次数自动升级（铜牌→闪耀金星）——
    (function honorField() {
      var total = document.getElementById('score-total');
      var honor = document.getElementById('honor');
      if (!total || !honor) return;
      function sync() {
        var n = parseInt(total.textContent, 10) || 0;
        var tier = honorOf(n);
        honor.textContent = tier.name;
        honor.style.color = tier.color;
        honor.style.textShadow = tier.glow ? '0 0 8px rgba(255,215,0,.85)' : 'none';
      }
      sync();
      new MutationObserver(sync).observe(total, { childList: true, characterData: true, subtree: true });
    })();

    // 数谜页（无 .stats 统计栏）：初始拉一次「已通关」总数，并在重回页面/通关后刷新
    refreshCompleted();
    document.addEventListener('visibilitychange', function () { if (!document.hidden) refreshCompleted(); });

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

      // —— 历史周期题分档（全游戏统一，2026-12-27）——
      // 免费只当前期；¥9.9 近期（每日近30/每周15/每月6，含当前期）；¥19.9 全部过去期。
      // 权益以 /api/me 的 benefits.history 为准注入 Period.setAccess，下拉只列可选期；
      // 查到权益前 Period 默认免费档，不先放历史。旧服务端无 benefits 时按 tier 折算。
      var SPONSOR_URL = 'sponsor.html'; /* 赞助入口先落本站赞助页，再由赞助页去爱发电 */
      function historyOf(d) {
        if (d && d.benefits && d.benefits.history) return d.benefits.history;
        var t = (d && d.tier) || 'free';
        if (t === 'sponsor199' || t === 'silver' || t === 'gold' || t === 'founder') return { scope: 'all' };
        if (t === 'sponsor99' || t === 'bronze') return { scope: 'recent', daily: 30, weekly: 15, monthly: 6 };
        return { scope: 'none' };
      }
      function checkSponsor() {
        var cid = (window.Auth && Auth.clientId) ? Auth.clientId()
          : (localStorage.getItem('shumi_client_id') || '');
        if (!cid) { if (Period.setAccess) Period.setAccess({ scope: 'none' }); return; }
        fetch('/api/me?clientId=' + encodeURIComponent(cid))
          .then(function (r) { return r.json(); })
          .then(function (d) { if (Period.setAccess) Period.setAccess(historyOf(d && d.ok ? d : null)); })
          .catch(function () { /* 查不到权益保持免费档（只当前期），不误放历史 */ });
      }
      function showSponsorModal() {
        // 弹窗样式原只在 puzzle.css（数谜页），数独页不加载 → shell 自带一份兜底
        if (!document.getElementById('style-sponsor-pop')) {
          var st = document.createElement('style');
          st.id = 'style-sponsor-pop';
          st.textContent = '.sponsor-pop{position:fixed;inset:0;z-index:9998;display:none;align-items:center;justify-content:center;background:rgba(6,9,14,.66);backdrop-filter:blur(2px)}' +
            '.sponsor-pop.show{display:flex}' +
            '.sponsor-pop .sponsor-card{width:360px;max-width:92vw;text-align:center;background:var(--surface,#11151c);border:1px solid var(--line,#222a36);border-radius:18px;padding:24px;box-shadow:0 24px 60px -12px rgba(0,0,0,.6)}' +
            '.sponsor-pop .sponsor-title{font-size:18px;font-weight:700;color:var(--text,#e8ecf4);margin-bottom:10px}' +
            '.sponsor-pop .sponsor-desc{font-size:13px;line-height:1.7;color:var(--text-2,#9aa6b6);margin:0 0 18px}' +
            '.sponsor-pop .sponsor-actions{display:flex;gap:10px;justify-content:center}' +
            '.sponsor-pop .sponsor-actions .btn{flex:1}';
          document.head.appendChild(st);
        }
        var el = document.getElementById('sponsor-pop');
        if (!el) {
          el = document.createElement('div');
          el.id = 'sponsor-pop';
          el.className = 'sponsor-pop';
          el.innerHTML = '<div class="sponsor-card">' +
            '<div class="sponsor-title">历史谜题为赞助者专享</div>' +
            '<p class="sponsor-desc"></p>' +
            '<div class="sponsor-actions">' +
            '<a class="btn btn-primary" href="' + SPONSOR_URL + '">去赞助本站</a>' +
            '<button class="btn btn-ghost" id="sponsor-close">暂不</button>' +
            '</div></div>';
          document.body.appendChild(el);
          el.addEventListener('click', function (e) {
            if (e.target === el || (e.target && e.target.id === 'sponsor-close')) el.classList.remove('show');
          });
        }
        var scope = Period.access ? Period.access().scope : 'none';
        el.querySelector('.sponsor-desc').textContent = scope === 'recent'
          ? '你已可回看近期历史题（每日近30期 / 每周15期 / 每月6期）；¥19.9 全力赞助可回看并重玩全部历史周期题。'
          : '当前周期题人人可玩；¥9.9 赞助可回看近期历史题（每日近30期 / 每周15期 / 每月6期），¥19.9 全力赞助可回看全部历史周期题。';
        el.classList.add('show');
      }
      checkSponsor();
      window.addEventListener('shumi:auth', checkSponsor);

      Period.attach({
        gameId: key,
        anchor: boardEl,
        onChange: function (nk) {
          // 下拉只列可选期；此处二次守卫（权益刚变化/列表过期）：越档 → 弹窗并回滚当前期
          if (Period.allowed && !Period.allowed(nk)) {
            showSponsorModal();
            Period.restore();
            return;
          }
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


  });

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
})();

/* ===== 操作栏时钟（shell 自主计时，不再镜像引擎 #timer）=====
 * 背景：旧方案镜像引擎隐藏计时器，镜像链一断（统计盒自建命中、旧缓存 JS）
 * 时钟就冻在 00:00。改为 shell 自己计时：
 *  - 页面打开、对局棋盘可见即开始走字；
 *  - 点难度 / 新游戏 / 再来一局 / 挑战入口 → 归零重计；
 *  - 通关条/通关弹窗出现 → 停表；大厅可见（未开局）→ 不走字。
 * 成绩用时仍以各引擎 elapsed 为准，本时钟仅负责显示。 */
(function () {
  'use strict';
  var startTs = null, frozen = null;
  function fmt(s) {
    // 断点续玩墙钟：>=1h H:MM:SS，>=24h 如 2天03:15:20（不溢出 ops bar）
    if (window.ResumePlay && ResumePlay.fmtElapsed) return ResumePlay.fmtElapsed(s);
    s = Math.max(0, Math.floor(s));
    var ss = String(s % 60).padStart(2, '0');
    if (s >= 3600) {
      var h = Math.floor(s / 3600);
      var mm = String(Math.floor(s % 3600 / 60)).padStart(2, '0');
      return h + ':' + mm + ':' + ss;
    }
    return String(Math.floor(s / 60)).padStart(2, '0') + ':' + ss;
  }
  function displayEl() {
    return document.getElementById('ph-time') || document.getElementById('score');
  }
  function boardVisible() {
    var bw = document.getElementById('board-wrap') || document.getElementById('play-state');
    if (!bw) return false;
    if (bw.style && bw.style.display === 'none') return false;
    return bw.offsetParent !== null || bw.getClientRects().length > 0;
  }
  function wonVisible() {
    return !!document.querySelector('.wb-bar, .wb-overlay');
  }
  function reset() { startTs = Date.now(); frozen = null; paint(); }
  function paint() {
    var el = displayEl();
    if (!el || startTs == null) return;
    var s = frozen != null ? frozen : (Date.now() - startTs) / 1000;
    var v = fmt(s);
    if (el.textContent !== v) el.textContent = v;
  }
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('#lobby-pills .lobby-pill, #dp-pills .pill, .lobby-chal, #btn-start-game, #start-btn')) {
      setTimeout(reset, 0);
      return;
    }
    var b = t.closest('button');
    if (b && /新游戏|新谜题|再来一局|重新开始|换一题|重来一遍/.test(b.textContent || '')) setTimeout(reset, 0);
  }, true);
  setInterval(function () {
    if (!boardVisible()) return;
    // 断点续玩：开局戳以控制器上下文为准（恢复旧局含离线时间，不归零）
    var rpStart = (window.ResumePlay && ResumePlay.currentStartTs) ? ResumePlay.currentStartTs() : null;
    if (rpStart && rpStart !== startTs && !wonVisible()) { startTs = rpStart; frozen = null; }
    if (startTs == null) { reset(); return; }
    if (wonVisible()) {
      if (frozen == null) frozen = (Date.now() - startTs) / 1000;
    }
    // 通关后停留在结束时间，不归零、不续走；点新游戏/重来/换难度才 reset
    paint();
  }, 500);
})();
/* 一屏适配:实测操作栏高度写入 --play-head-h,棋盘高度预算据此扣减(style.css --avail-h) */
(function () {
  function measure() {
    var head = document.querySelector('.play-head');
    if (!head) return;
    var h = Math.round(head.getBoundingClientRect().height);
    if (h > 0) document.documentElement.style.setProperty('--play-head-h', h + 'px');
  }
  measure();
  window.addEventListener('resize', measure);
  setInterval(measure, 1000);
  try { new ResizeObserver(measure).observe(document.body); } catch (e) {}
  // 操作栏是外壳后组装的:DOM 变化后重测,避免量到组装前的矮高度
  try {
    var queued = false;
    new MutationObserver(function () {
      if (queued) return; queued = true;
      requestAnimationFrame(function () { queued = false; measure(); });
    }).observe(document.body, { childList: true, subtree: true });
  } catch (e) {}
})();
