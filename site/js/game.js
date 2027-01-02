/* ===== 数独游戏交互 — 大厅 / 游戏双状态 + 排行榜 + 个人数据 ===== */
(() => {
  /* ---- DOM 引用 ---- */
  const lobbyEl     = document.getElementById('lobby');
  const playStateEl = document.getElementById('play-state');
  const boardEl      = document.getElementById('board');
  const padEl        = document.getElementById('pad');
  const timerEl      = document.getElementById('timer');
  const errorsEl     = document.getElementById('errors');
  const scoreEl      = document.getElementById('score');
  const scoreTotalEl = document.getElementById('score-total');
  const lsScoreEl    = document.getElementById('ls-score');
  const settleBannerEl = document.getElementById('settle-banner');
  const pctEl        = document.getElementById('progress-pct');
  const fillEl       = document.getElementById('progress-fill');
  const overlay      = document.getElementById('overlay');
  const currentLevelEl = document.getElementById('current-level');

  /* 大厅 DOM */
  const lobbyPills    = document.getElementById('lobby-pills');
  const lobbyChallenge= document.getElementById('lobby-challenge');
  const btnStartGame  = document.getElementById('btn-start-game');
  const btnBackLobby = document.getElementById('btn-back-lobby');
  const btnChangeDiff= document.getElementById('btn-change-diff');
  const btnToLobby   = document.getElementById('btn-to-lobby');

  /* 排行榜样板 DOM */
  const rankListEl       = document.getElementById('rank-list');
  const lobbyRankListEl  = document.getElementById('lobby-rank-list');

  /* 个人数据 DOM（大厅） */
  const lsBestEl     = document.getElementById('ls-best');
  const lsTotalEl    = document.getElementById('ls-total');
  const lsAvg3El     = document.getElementById('ls-avg3');
  const lsWinrateEl  = document.getElementById('ls-winrate');
  const lsHistoryEl  = document.getElementById('lobby-history');

  /* 登录/账号 DOM */
  const loginPop     = document.getElementById('login-pop');
  const loginBackdrop= document.getElementById('login-backdrop');
  const loginForm    = document.getElementById('login-form');
  const loginInput   = document.getElementById('login-name');
  const loginSkip    = document.getElementById('login-skip');
  const lpGuest      = document.getElementById('lp-guest');
  const lpUser       = document.getElementById('lp-user');
  const lpName       = document.getElementById('lp-name');
  const btnLogin     = document.getElementById('btn-login');
  const btnSwitch    = document.getElementById('btn-switch');
  const loginPass    = document.getElementById('login-pass');
  const loginErr     = document.getElementById('login-err');
  const notesToggleEl= document.getElementById('tg-notes');

  /* ---- 状态 ---- */
  let level = '入门';           // 当前选中的难度（7 档：入门/进阶/精英/大师 + 每日/每周/每月数独）
  let puzzle = [], solution = [];
  let board = [], given = [], hintFlag = [];
  let notes = [];
  let selected = -1;
  let settings = { same: true, peer: true, auto: false };
  let errorCells = new Set();
  const UNDO_LIMIT = 10;   // 撤销栈上限：最多可连续撤销 10 步
  let history = [];
  let finished = false;
  let hintsLeft = 3;
  let checksLeft = 9999; // 检查额度归服务端（assist-quota.js），本地不设限
  let mistakes = 0;
  let elapsed = 0, timerId = null;
  let resumeStartTs = 0, resumePeriodKey = '', resumeRec = null; // 断点续玩：墙钟开局戳/所属期/恢复记录
  let cellEls = [];
  let gameStarted = false;       // 是否已进入游戏状态
  let notesMode = false;         // 笔记模式：false=确认模式(填确定数字)，true=笔记模式(填候选铅笔数)

  /* ========== 玩家身份 + 后端 API ========== */
  // 每个浏览器一个稳定 clientId（不登录也能跨会话记住你）；昵称由玩家自定
  const CLIENT = (() => {
    let id = localStorage.getItem('shumi_client_id');
    if (!id) {
      id = (crypto.randomUUID && crypto.randomUUID()) || ('c' + Date.now() + Math.random().toString(16).slice(2));
      localStorage.setItem('shumi_client_id', id);
    }
    let name = localStorage.getItem('shumi_player_name') || '';
    return {
      id: () => id,
      getName: () => name,
      setName: (n) => { name = (n || '').trim().slice(0, 16); localStorage.setItem('shumi_player_name', name); },
    };
  })();

  let serverCompletedGames = 0; // 来自后端的已完成局数

  async function apiGet(path) {
    try { const r = await fetch(path); if (!r.ok) return null; return await r.json(); }
    catch { return null; }
  }
  async function apiPost(path, body) {
    try {
      const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!r.ok) return null; return await r.json();
    } catch { return null; }
  }

  /* ========== 身份 / 账号状态（统一走 Auth） ========== */
  function updateProfileUI() {
    const name = CLIENT.getName();
    if (name) {
      if (lpGuest) lpGuest.style.display = 'none';
      if (lpUser) lpUser.style.display = 'flex';
      if (lpName) lpName.textContent = name;
    } else {
      if (lpGuest) lpGuest.style.display = 'flex';
      if (lpUser) lpUser.style.display = 'none';
      if (lpName) lpName.textContent = '--';
    }
  }

  // 刷新「已通关」计数（后端按昵称聚合）
  async function updateCompleted() {
    const me = await apiGet('/api/me?clientId=' + encodeURIComponent(CLIENT.id()));
    serverCompletedGames = (me && me.ok && me.profile) ? (me.profile.completedGames || 0) : 0;
    if (scoreTotalEl) scoreTotalEl.textContent = serverCompletedGames;
    if (lsScoreEl) lsScoreEl.textContent = serverCompletedGames;
  }

  // 通关后记录成绩：已登录直接记；未登录（游客）弹登录/注册，成功后再记
  let sessionId = null;
  async function startPlaylog() {
    sessionId = null;
    // 断点续玩：恢复局续接原会话（保额度/辅助判定），失败才新开
    if (resumeRec && window.ResumePlay) {
      sessionId = await ResumePlay.resumeSession(resumeRec) || null;
      if (sessionId) { ResumePlay.saveNow(false); return; }
    }
    const pk = resumePeriodKey || ((window.Period && Period.modeOf(level)) ? Period.key(level) : '');
    const st = await apiPost('/api/playlog/start', {
      clientId: CLIENT.id(), name: CLIENT.getName() || '', level, game: 'sudoku', periodKey: pk, puzzleKey: (window.Mastery ? Mastery.puzzleKeyOf(puzzle) : ''),
    });
    if (st && st.ok) sessionId = st.id;
    if (window.ResumePlay) ResumePlay.saveNow(false);
  }
  async function finishRecording() {
    let identity;
    if (CLIENT.getName()) {
      identity = { name: CLIENT.getName(), clientId: CLIENT.id() };
    } else {
      try { identity = await Auth.requireSession(); } catch { identity = null; }
      if (identity) { CLIENT.setName(identity.name); localStorage.setItem('shumi_logged_in', '1'); }
    }
    updateProfileUI();
    if (!identity) return null;
    if (!sessionId) {
      const pk = resumePeriodKey || ((window.Period && Period.modeOf(level)) ? Period.key(level) : '');
      const st = await apiPost('/api/playlog/start', { clientId: identity.clientId, name: identity.name, level, game: 'sudoku', periodKey: pk, puzzleKey: (window.Mastery ? Mastery.puzzleKeyOf(puzzle) : '') });
      if (st && st.ok) sessionId = st.id;
    }
    if (sessionId) {
      await apiPost('/api/playlog/complete', { id: sessionId, time: elapsed, mistakes, name: identity.name, clientId: identity.clientId, puzzleKey: (window.Mastery ? Mastery.puzzleKeyOf(puzzle) : '') });
    }
    return identity;
  }

  /* ========== localStorage 数据管理 ========== */

  const LS_KEY = 'shumi_sudoku_stats';

  function loadStats() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      return raw ? JSON.parse(raw) : createEmptyStats();
    } catch { return createEmptyStats(); }
  }

  function saveStats(s) {
    try { localStorage.setItem(LS_KEY, JSON.stringify(s)); } catch {}
  }

  function createEmptyStats() {
    return {
      history: [], best: null, total: 0, wins: 0,
    };
  }

  /** 记录一局结果（本地个人统计：最佳/平均/历史，仅用于个人回顾）*/
  function recordGame(lv, timeSec, errCount, won) {
    const s = loadStats();
    const entry = {
      level: lv,
      time: timeSec,
      errors: errCount,
      won: won,
      date: new Date().toISOString(),
    };
    s.history.unshift(entry);
    if (s.history.length > 100) s.history = s.history.slice(0, 100);
    s.total++;
    if (won) {
      s.wins++;
      if (!s.best || timeSec < s.best.time) {
        s.best = { time: timeSec, level: lv, date: entry.date };
      }
    }
    saveStats(s);
    return s;
  }

  /** 计算最近 N 局平均时间（只算赢的） */
  function calcAvgTime(n) {
    const s = loadStats();
    const wins = s.history.filter(h => h.won).slice(0, n);
    if (wins.length === 0) return null;
    const sum = wins.reduce((a, h) => a + h.time, 0);
    return Math.round(sum / wins.length);
  }

  /** 格式化秒数为 mm:ss */
  function fmtSec(t) {
    if (t === null || t === undefined) return '--:--';
    const m = String(Math.floor(t / 60)).padStart(2, '0');
    const s = String(Math.floor(t % 60)).padStart(2, '0');
    return `${m}:${s}`;
  }

  /** 更新「已通关」计数展示（大厅 + 游戏内共用），优先使用后端返回值 */
  function updateScoreTotal() { updateCompleted(); }

  /** 更新大厅个人数据显示 */
  function renderLobbyStats() {
    const s = loadStats();
    lsBestEl.textContent = fmtSec(s.best ? s.best.time : null);
    lsTotalEl.textContent = s.total;
    const avg3 = calcAvgTime(3);
    lsAvg3El.textContent = fmtSec(avg3);
    lsWinrateEl.textContent = s.total > 0 ? Math.round(s.wins / s.total * 100) + '%' : '--%';

    updateScoreTotal();

    // 最近战绩列表
    if (s.history.length === 0) {
      lsHistoryEl.innerHTML = '<div style="font-size:12px;color:var(--text-3);text-align:center;padding:20px 0">暂无记录，来完成第一局吧</div>';
    } else {
      const recent = s.history.slice(0, 8);
      lsHistoryEl.innerHTML = recent.map(h => `
        <div class="history-entry">
          <span class="he-left"><span class="he-level">${h.level}</span><span class="he-time">${fmtSec(h.time)}</span></span>
          <span class="he-score">${h.won ? '完成' : '失败'}</span>
        </div>
      `).join('');
    }
  }

  /* ========== 排行榜（算力天梯）— 数据来自后端，所有玩家共享 ========== */

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  const rankTokens = new WeakMap(); // 每榜单容器独立令牌，避免双榜并发刷新互相作废
  // 分难度过滤后，把当前难度写到榜单标题上，否则用户看不出这是哪一档的榜
  function markRankLevel(el, lv) {
    const card = el && el.closest ? el.closest('.rank-card') : null;
    const t = card && card.querySelector ? card.querySelector('.c-title') : null;
    if (!t) return;
    const base = t.dataset.baseText || (t.dataset.baseText = t.textContent.trim());
    t.textContent = `${base} · ${lv}`;
  }
  async function renderRank(tab, target) {
    const el = target || rankListEl;
    if (!el) return;
    const token = (rankTokens.get(el) || 0) + 1; rankTokens.set(el, token); // 同容器防并发错乱，不同容器互不作废
    markRankLevel(el, level);
    // 补 game 过滤（此前连 game 都没带）+ 按当前难度过滤；每日/周/月再按期号过滤
    const pk = resumePeriodKey || ((window.Period && Period.modeOf(level)) ? Period.key(level) : '');
    const data = await apiGet(`/api/board?period=${tab || 'day'}&game=sudoku&level=${encodeURIComponent(level)}&clientId=${encodeURIComponent(CLIENT.id())}` + (pk ? `&periodKey=${encodeURIComponent(pk)}` : ''));
    if (!data || !data.board || rankTokens.get(el) !== token) return;
    const list = data.board.slice(0, 10);
    if (list.length === 0) {
      el.innerHTML = `<div style="font-size:12px;color:var(--text-3);text-align:center;padding:20px 0">「${escapeHtml(level)}」还没有人上榜，来当第一名！</div>`;
      return;
    }
    el.innerHTML = list.map((r, i) => {
      let posClass = 'norm';
      if (i === 0) posClass = 'gold';
      else if (i === 1) posClass = 'silver';
      else if (i === 2) posClass = 'bronze';
      const meTag = r.isMe ? '<span style="font-size:10px;color:var(--accent);margin-left:4px">(你)</span>' : '';
      return `
        <div class="rank-entry">
          <span class="rank-pos ${posClass}">${i + 1}</span>
          <div class="rank-info">
            <span class="rank-name">${escapeHtml(r.name)}${meTag}</span>
            <span class="rank-detail">${escapeHtml(r.level)} · ${fmtSec(r.time)}</span>
          </div>
          <span class="rank-score">${fmtSec(r.time)}</span>
        </div>
      `;
    }).join('');
  }

  /* ========== 状态切换：大厅 <-> 游戏 ========== */

  function showLobby() {
    stopTimer();
    lobbyEl.style.display = '';
    playStateEl.style.display = 'none';
    overlay.classList.remove('show');
    gameStarted = false;
    renderLobbyStats();
    renderRank(currentRankTab, lobbyRankListEl);
    const pm = document.getElementById('playlog-mount');
    if (pm && window.Playlog) Playlog.render(pm, 'sudoku');
    const lm = window.Level && Level.ensureMount('lobby'); if (lm) Level.renderInto(lm, 'sudoku');
  }
  window.__SHUMI_LOBBY__ = showLobby;

  function showPlayState() {
    lobbyEl.style.display = 'none';
    playStateEl.style.display = 'block';
    gameStarted = true;
  }

  /* ========== 初始化 / 新游戏 ========== */

  let newGameToken = 0;
  // keepPuzzle=true：「重来一遍」——沿用同一道题，只清空填写 / 计时 / 撤销 / 提示次数
  // resumeOpts: {forceNew 新游戏/重来清档 | explicitPeriod 日期下拉选期直接续}
  async function newGame(lv, keepPuzzle, resumeOpts) {
    resumeOpts = resumeOpts || {};
    if (lv) level = lv;
    if (currentLevelEl) currentLevelEl.textContent = level;
    if (window.Period) Period.sync(level);
    const tok = ++newGameToken, waitLevel = level;
    // 断点续玩决策（普通直接恢复 / 周期弹窗选旧期或本期）
    let decision = { action: 'fresh', periodKey: (window.Period && Period.modeOf(level)) ? Period.key(level) : '' };
    if (window.ResumePlay) {
      decision = await ResumePlay.decide({
        game: 'sudoku', level, periodKey: decision.periodKey,
        forceNew: !!resumeOpts.forceNew, explicitPeriod: !!resumeOpts.explicitPeriod,
        freshOnly: !!resumeOpts.freshOnly, restart: !!resumeOpts.restart,
      });
      if (tok !== newGameToken || level !== waitLevel) return; // 等待期间切了档，作废
    }
    resumeRec = decision.action === 'restore' ? decision.record : null;
    resumePeriodKey = decision.periodKey || '';
    if (resumePeriodKey && window.Period && Period.setKey) Period.setKey(resumePeriodKey);
    // 题库未加载完先等它，避免首局/切档退回随机生成（恢复局题面在存档里，不用等）
    if (!keepPuzzle && !resumeRec && window.Bank && Bank._cache[Bank.cacheKey('sudoku', level)] === undefined) {
      await Bank.ensure('sudoku', waitLevel);
      if (tok !== newGameToken || level !== waitLevel) return;
    }

    if (resumeRec && resumeRec.puzzle) {
      puzzle = resumeRec.puzzle.puzzle.slice();
      solution = resumeRec.puzzle.solution.slice();
    } else if (!keepPuzzle) {
      try {
        // 周期档按所选期号精确取题（不用 Period.pick：它在所选历史期缺题时会
        // 退回当期题，历史期号下会挂错题）；题库只含未来期，当前/历史期缺题
        // 时走下方种子兜底，与上线前完全一致，不覆盖历史
        let fixed = null;
        if (window.Period && Period.modeOf(level) && window.Bank) {
          try { fixed = Bank.getByKey('sudoku', level, Period.key(level)); } catch (e) { fixed = null; }
        } else if (window.Bank) {
          try { fixed = Bank.pickSync('sudoku', level); } catch (e) { fixed = null; }
        }
        if (fixed && fixed.puzzle && fixed.solution) {
          puzzle = fixed.puzzle.flat ? fixed.puzzle.flat() : [].concat.apply([], fixed.puzzle);
          solution = fixed.solution.flat ? fixed.solution.flat() : [].concat.apply([], fixed.solution);
        } else {
          // 兜底：按「游戏+难度+期号」做确定性生成，保证同期所有玩家拿到同一题
          const pk = (window.Period && Period.modeOf(level)) ? Period.key(level) : '';
          // 兜底生成器只认旧档名，新 7 档映射到最接近的旧档（仅题库缺失时用）
          const fbLevel = { '入门': '简单', '进阶': '中等', '精英': '困难', '大师': '困难' }[level] || level;
          const gen = () => Sudoku.newGame(fbLevel);
          const result = (pk && window.Seed) ? Seed.run('sudoku|' + level + '|' + pk, gen) : gen();
          if (!result || !result.puzzle || !result.solution) {
            console.error('[数独] 引擎返回异常', result);
            return;
          }
          puzzle = result.puzzle.flat();
          solution = result.solution.flat();
        }
      } catch (e) {
        console.error('[数独] 引擎报错', e);
        return;
      }
    }

    board = puzzle.slice();
    given = puzzle.map(v => v !== 0);
    hintFlag = puzzle.map(() => false);
    notes = puzzle.map(() => new Set());
    selected = -1;
    finished = false;
    mistakes = 0;
    hintsLeft = 3;
    checksLeft = 9999;
    history = [];
    errorCells.clear();
    // 墙钟：恢复局开局戳不变（含离线），新局从现在计
    resumeStartTs = resumeRec ? resumeRec.startTs : Date.now();
    elapsed = Math.max(0, Math.floor((Date.now() - resumeStartTs) / 1000));
    if (resumeRec && resumeRec.state) {
      const st = resumeRec.state;
      if (Array.isArray(st.board) && st.board.length === 81) board = st.board.slice();
      if (Array.isArray(st.given) && st.given.length === 81) given = st.given.slice();
      if (Array.isArray(st.hintFlag) && st.hintFlag.length === 81) hintFlag = st.hintFlag.slice();
      if (Array.isArray(st.notes) && st.notes.length === 81) notes = st.notes.map(a => new Set(a || []));
      mistakes = resumeRec.mistakes || 0;
    }

    // 关闭弹窗
    overlay.classList.remove('show');

    // 重置 UI 状态
    const hintBtn = document.getElementById('btn-hint');
    if (hintBtn) hintBtn.disabled = false;
    const hintLabel = hintBtn?.querySelector('.hint-left');
    if (hintLabel) hintLabel.textContent = '(3)';
    const checkBtn = document.getElementById('btn-check');
    if (checkBtn) {
      checkBtn.disabled = false;
      const checkLabel = checkBtn.querySelector('.check-left');
      if (checkLabel) checkLabel.textContent = '(2)';
    }

    buildBoard();
    buildLabels();
    renderAll();
    stopTimer();
    timerEl.textContent = window.ResumePlay ? ResumePlay.fmtElapsed(elapsed) : '00:00';
    startTimer();
    if (resumeRec && window.ResumePlay) {
      ResumePlay.toast('已恢复未完成对局，已用时 ' + ResumePlay.fmtElapsed(elapsed) + '（含离线）');
    }
    if (window.ResumePlay) {
      ResumePlay.setContext({
        game: 'sudoku', level, periodKey: resumePeriodKey, startTs: resumeStartTs,
        checksUsed: resumeRec ? resumeRec.checksUsed : 0,
        hintsUsed: resumeRec ? resumeRec.hintsUsed : 0,
        serialize: () => finished ? null : {
          puzzle: { puzzle: puzzle.slice(), solution: solution.slice() },
          state: { board: board.slice(), given: given.slice(), hintFlag: hintFlag.slice(),
                   notes: notes.map(s => Array.from(s)) },
          puzzleKey: (window.Mastery ? Mastery.puzzleKeyOf(puzzle) : ''),
        },
        getSessionId: () => sessionId || '',
        getMistakes: () => mistakes,
        isFinished: () => finished,
        onAbandon: () => {
          if (window.Period && Period.modeOf(level) && Period.restore) Period.restore();
          newGame(level, false, { freshOnly: true });
        },
      });
    }
    startPlaylog(); // 记录/续接本局游玩日志，通关时补全
    // 题目入库：登记全局唯一题目 ID（供后续按 ID 重玩 / 收费回放）
    if (window.PuzzleBank) PuzzleBank.register('sudoku', level, { puzzle, solution });
    // 19.9 逻辑提示：登记当前盘面 provider（实时算，不点格不给数）
    if (window.HintUI) HintUI.newRound('sudoku', level, () => ({
      kind: 'sudoku', board: board.slice(), solution: solution.slice(),
    }));
    // 难度切换后立即同步「最快榜单」到当前难度（此前切难度后榜单停在默认/旧难度）
    renderRank(currentRankTab, rankListEl);
    renderRank(currentRankTab, lobbyRankListEl);
  }

  function buildLabels() {
    const colEl = document.getElementById('col-labels');
    const rowEl = document.getElementById('row-labels');
    if (colEl && !colEl.children.length) {
      for (let c = 0; c < 9; c++) {
        const s = document.createElement('span');
        s.textContent = String.fromCharCode(65 + c); // A-I
        if (c === 2 || c === 5) s.classList.add('box-end');
        colEl.appendChild(s);
      }
    }
    if (rowEl && !rowEl.children.length) {
      for (let r = 1; r <= 9; r++) {
        const s = document.createElement('span');
        s.textContent = r;
        if (r === 3 || r === 6) s.classList.add('box-end');
        rowEl.appendChild(s);
      }
    }
  }

  function buildBoard() {
    boardEl.innerHTML = '';
    cellEls = [];
    for (let i = 0; i < 81; i++) {
      const r = Math.floor(i / 9), c = i % 9;
      const d = document.createElement('div');
      d.className = 'cell';
      if (c === 2 || c === 5) d.classList.add('br');
      if (r === 2 || r === 5) d.classList.add('bb');
      d.dataset.idx = i;
      const num = document.createElement('span'); num.className = 'num';
      const nt = document.createElement('div'); nt.className = 'notes';
      for (let n = 1; n <= 9; n++) {
        const sp = document.createElement('span'); sp.textContent = n; nt.appendChild(sp);
      }
      d.appendChild(num); d.appendChild(nt);
      d.addEventListener('click', () => selectCell(i));
      boardEl.appendChild(d);
      cellEls.push(d);
    }
  }

  /* ---------- 渲染 ---------- */
  function renderAll() {
    for (let i = 0; i < 81; i++) updateCell(i);
    renderPad();
    updateHighlights();
    updateStats();
  }

  function updateCell(i) {
    const el = cellEls[i];
    if (!el) return;
    const numEl = el.querySelector('.num');
    const nt = el.querySelector('.notes');
    el.classList.remove('given', 'user', 'hint', 'error');
    if (given[i]) el.classList.add('given');
    else if (board[i] !== 0) el.classList.add(hintFlag[i] ? 'hint' : 'user');

    if (board[i] !== 0) {
      numEl.textContent = board[i];
      nt.style.display = 'none';
    } else {
      numEl.textContent = '';
      nt.style.display = 'grid';
      for (let n = 1; n <= 9; n++) {
        nt.children[n - 1].style.visibility = notes[i].has(n) ? 'visible' : 'hidden';
      }
    }
  }

  function renderPad() {
    if (!padEl.children.length) {
      for (let n = 1; n <= 9; n++) {
        const k = document.createElement('button');
        k.className = 'num-key'; k.dataset.n = n;
        k.innerHTML = `<span class="d">${n}</span><span class="r">9</span>`;
        k.addEventListener('click', () => inputNumber(n));
        padEl.appendChild(k);
      }
    }
    const counts = Array(10).fill(0);
    for (let i = 0; i < 81; i++) if (board[i] !== 0) counts[board[i]]++;
    for (let n = 1; n <= 9; n++) {
      const k = padEl.children[n - 1];
      const rem = 9 - counts[n];
      k.querySelector('.r').textContent = rem;
      k.classList.toggle('done', rem === 0);
    }
  }

  function updateHighlights() {
    for (let i = 0; i < 81; i++) cellEls[i]?.classList.remove('peer', 'same', 'selected', 'nm-on');
    if (selected < 0) return;
    const sr = Math.floor(selected / 9), sc = selected % 9;
    const sv = board[selected];
    for (let i = 0; i < 81; i++) {
      const r = Math.floor(i / 9), c = i % 9;
      const isPeer = r === sr || c === sc ||
        (Math.floor(r / 3) === Math.floor(sr / 3) && Math.floor(c / 3) === Math.floor(sc / 3));
      if (settings.peer && isPeer && i !== selected) cellEls[i]?.classList.add('peer');
      if (settings.same && sv !== 0 && board[i] === sv) cellEls[i]?.classList.add('same');
    }
    cellEls[selected]?.classList.add('selected');
    if (notesMode) cellEls[selected]?.classList.add('nm-on'); // 笔记模式红色虚线框
  }

  function updateStats() {
    errorCells.clear();
    for (let i = 0; i < 81; i++) {
      if (!given[i] && board[i] !== 0 && board[i] !== solution[i] && !hintFlag[i]) {
        errorCells.add(i);
        if (settings.auto) cellEls[i]?.classList.add('error');
      }
    }
    mistakes = errorCells.size;
    if (errorsEl) errorsEl.textContent = mistakes; // 仅展示错误数，无失败上限

    let filled = 0;
    for (let i = 0; i < 81; i++) if (board[i] !== 0) filled++;
    const pct = Math.round(filled / 81 * 100);
    pctEl.textContent = pct + '%';
    fillEl.style.width = pct + '%';

    const sc = fmtSec(elapsed);
    /* 本局用时显示由 game-shell 自主时钟驱动 */

    // 取消失败机制：填满且全部正确即成功，无失败、无上限
    if (filled === 81 && mistakes === 0 && !finished) win();
  }

  /* ---------- 交互 ---------- */
  function selectCell(i) {
    if (finished) return;
    selected = i;
    updateHighlights();
  }

  /* 填入一个确定数字后，自动消除其同行/列/宫中的相同候选数（仅清候选，不自动升级） */
  function clearPeerNotes(idx, n) {
    const r = Math.floor(idx / 9), c = idx % 9;
    const br = Math.floor(r / 3), bc = Math.floor(c / 3);
    for (let i = 0; i < 81; i++) {
      if (i === idx) continue;
      const rr = Math.floor(i / 9), cc = i % 9;
      const isPeer = rr === r || cc === c ||
        (Math.floor(rr / 3) === br && Math.floor(cc / 3) === bc);
      if (isPeer && notes[i].has(n)) {
        notes[i].delete(n);
        updateCell(i);
      }
    }
  }

  /* 笔记模式开关（UI 同步 + 空格快捷键） */
  function setNotesMode(on) {
    notesMode = on;
    if (notesToggleEl) {
      notesToggleEl.classList.toggle('on', notesMode);
      notesToggleEl.classList.toggle('off', !notesMode);
      notesToggleEl.setAttribute('aria-pressed', notesMode ? 'true' : 'false');
      const lab = notesToggleEl.querySelector('.tg-label');
      if (lab) lab.textContent = notesMode ? '笔记模式：开' : '笔记模式：关';
    }
    updateHighlights(); // 刷新红色虚线框
  }

  function snapshot() {
    history.push({
      board: board.slice(),
      notes: notes.map(s => new Set(s)),
      given: given.slice(),
      hintFlag: hintFlag.slice(),
    });
    if (history.length > UNDO_LIMIT && !document.documentElement.classList.contains('is-pilot')) history.shift();
  }

  function ensureTimerRunning() {
    if (!timerId) startTimer();
  }

  /* 输入数字：
     - 笔记模式 ON（空格切换）：在空格内增删「候选数」；已填确认数的格子忽略
     - 笔记模式 OFF（确认模式）：
       · 按下数字           → 直接落为确认数，并清同行/列/宫相同候选
       · 已有确认数再输同数  → 清除该格 */
  function inputNumber(n) {
    if (selected < 0 || finished || given[selected]) return;
    const i = selected;
    ensureTimerRunning();
    snapshot();
    if (notesMode) {                        // 手动笔记模式：增删候选
      if (board[i] !== 0) return;
      if (notes[i].has(n)) notes[i].delete(n); else notes[i].add(n);
      updateCell(i); renderPad(); updateHighlights(); updateStats();
      return;
    }
    const cur = board[i];
    if (cur === n) {                    // 再输同一个确认数 → 清除
      board[i] = 0; notes[i].clear();
    } else {                            // 其余情况一律落确认数（覆盖候选），并清同行/列/宫相同候选
      board[i] = n; notes[i].clear();
      clearPeerNotes(i, n);
    }
    updateCell(i); renderPad(); updateHighlights(); updateStats();
  }

  function erase() {
    if (selected < 0 || finished || given[selected]) return;
    if (board[selected] === 0 && notes[selected].size === 0) return;
    ensureTimerRunning();
    snapshot();
    board[selected] = 0;
    notes[selected].clear();
    updateCell(selected);
    renderPad();
    updateHighlights();
    updateStats();
  }

  function hint() {
    if (finished || hintsLeft <= 0) return;
    const candidates = [];
    for (let i = 0; i < 81; i++) {
      if (!given[i] && board[i] !== solution[i]) candidates.push(i);
    }
    if (!candidates.length) return;
    snapshot();
    const i = candidates[Math.floor(Math.random() * candidates.length)];
    board[i] = solution[i];
    clearPeerNotes(i, solution[i]);
    given[i] = true;
    hintFlag[i] = true;
    if (selected === i) selected = -1;
    hintsLeft--;
    if (hintsLeft === 0) document.getElementById('btn-hint').disabled = true;
    const hl = document.getElementById('btn-hint')?.querySelector('.hint-left');
    if (hl) hl.textContent = `(${hintsLeft})`;
    updateCell(i);
    renderPad();
    updateHighlights();
    updateStats();
  }

  function undo() {
    if (!history.length || finished) return;
    const s = history.pop();
    board = s.board; notes = s.notes; given = s.given; hintFlag = s.hintFlag;
    for (let i = 0; i < 81; i++) updateCell(i);
    renderPad();
    updateHighlights();
    updateStats();
  }

  function checkAll() {
    if (finished || checksLeft <= 0) return;
    checksLeft--;
    const cb = document.getElementById('btn-check');
    if (cb) {
      if (checksLeft === 0) cb.disabled = true;
      const cl = cb.querySelector('.check-left');
      if (cl) cl.textContent = `(${checksLeft})`;
    }
    for (let i = 0; i < 81; i++) {
      if (!given[i] && board[i] !== 0 && board[i] !== solution[i] && !hintFlag[i]) {
        cellEls[i]?.classList.add('error');
      }
    }
    updateStats();
  }

  /* ---------- 计时 / 结算 ---------- */
  function startTimer() {
    clearInterval(timerId);
    const paint = () => {
      elapsed = Math.max(0, Math.floor((Date.now() - resumeStartTs) / 1000)); // 墙钟含离线
      timerEl.textContent = window.ResumePlay ? ResumePlay.fmtElapsed(elapsed)
        : String(Math.floor(elapsed / 60)).padStart(2, '0') + ':' + String(elapsed % 60).padStart(2, '0');
      if (!finished) updateStats();
    };
    timerId = setInterval(paint, 1000);
    paint();
  }

  function stopTimer() { clearInterval(timerId); timerId = null; }

  function fmt(t) {
    const m = String(Math.floor(t / 60)).padStart(2, '0');
    const s = String(t % 60).padStart(2, '0');
    return `${m}:${s}`;
  }

  async function win() {
    finished = true;
    stopTimer();
    elapsed = Math.max(0, Math.floor((Date.now() - resumeStartTs) / 1000));
    if (window.ResumePlay) ResumePlay.clearCurrent(); // 通关清档

    // 记录到个人数据（本地，仅用于个人回顾）
    recordGame(level, elapsed, mistakes, true);
    /* 同上 */

    // 通关：棋盘上方显示统一祝贺条（不再弹覆盖式弹窗）
    const wrap = document.querySelector('.board-wrap');
    if (wrap && window.WinBar) {
      window.WinBar.show(wrap, {
        time: elapsed,
        mistakes: mistakes,
        onAgain: () => newGame(level, false, { forceNew: true }),
        onHome: () => { location.href = 'variants.html'; },
        homeLabel: '返回大厅',
      });
    }

    // 记录成绩（游客先弹登录/注册，成功后自动记录并返回继续）
    // 通关瞬间先刷一次榜单，保证数据即时更新；提交成功后再刷一次并入新纪录。
    renderRank(currentRankTab || 'day', rankListEl);
    renderRank(currentRankTab || 'day', lobbyRankListEl);
    finishRecording().then(() => {
      updateScoreTotal();
      renderRank(currentRankTab || 'day', rankListEl);
      renderRank(currentRankTab || 'day', lobbyRankListEl);
      const pm = document.getElementById('playlog-mount');
      if (pm && window.Playlog) Playlog.render(pm, 'sudoku');
    });
  }

  /* 已移除失败机制：没有失败，只有成功。填满且全部正确即通关。 */

  /* ---------- 事件绑定 ---------- */

  /* 大厅：难度选择（点击难度即开局） */
  function setupLobbyPills(container, selector) {
    if (!container) return;
    container.addEventListener('click', e => {
      const b = e.target.closest(selector);
      if (!b || b.disabled) return;
      // 清除同组所有 active
      container.querySelectorAll(selector).forEach(p => p.classList.remove('active'));
      b.classList.add('active');
      level = b.dataset.level;
      // 点击难度即开局：立即生成新棋盘并开始计时
      showPlayState();
      newGame(level);
    });
  }
  setupLobbyPills(lobbyPills, '.lobby-pill');
  setupLobbyPills(lobbyChallenge, '.lobby-chal');

  /* 跨组互斥：点了常规难度要取消挑战模式，反之亦然 */
  if (lobbyPills) {
    lobbyPills.addEventListener('click', () => {
      lobbyChallenge.querySelectorAll('.lobby-chal').forEach(p => p.classList.remove('active'));
    });
  }
  if (lobbyChallenge) {
    lobbyChallenge.addEventListener('click', () => {
      lobbyPills.querySelectorAll('.lobby-pill').forEach(p => p.classList.remove('active'));
    });
  }

  /* 开始游戏按钮（游客也可直接进入，通关时再登录/注册） */
  btnStartGame?.addEventListener('click', () => {
    showPlayState();
    newGame(level); // 用当前选中的难度生成棋盘
  });

  /* 返回大厅按钮（游戏中） */
  btnBackLobby?.addEventListener('click', () => { location.href = 'variants.html'; });
  btnChangeDiff?.addEventListener('click', showLobby);
  btnToLobby?.addEventListener('click', () => {
    overlay.classList.remove('show');
    setTimeout(showLobby, 200);
  });

  /* 操作按钮 */
  document.getElementById('btn-hint')?.addEventListener('click', hint);
  document.getElementById('btn-undo')?.addEventListener('click', undo);
  document.getElementById('btn-erase')?.addEventListener('click', erase);
  // 「检查」限 2 次：按钮右侧补 (2) 计数徽标
  (function initCheckCounter() {
    const cb = document.getElementById('btn-check');
    if (cb && !cb.querySelector('.check-left')) {
      const cl = document.createElement('small');
      cl.className = 'check-left';
      cl.textContent = '(2)';
      cb.appendChild(cl);
    }
  })();
  document.getElementById('btn-check')?.addEventListener('click', checkAll);

  /* 新游戏按钮（侧栏——游戏中直接换一局） */
  document.getElementById('btn-new')?.addEventListener('click', () => newGame(level, false, { forceNew: true }));
  window.__SHUMI_NEW_GAME__ = () => newGame(level, false, { forceNew: true });

  /* 重来一遍：同一道题重新开始（清空填写 / 计时 / 撤销 / 提示次数） */
  function restartSame() {
    if (window.WinBar) WinBar.clear(document.querySelector('.board-wrap') || document.body);
    if (!puzzle || !puzzle.length) { newGame(level, false, { forceNew: true }); return; }
    newGame(level, true, { forceNew: true, restart: true });
  }
  window.__SHUMI_RESTART__ = restartSame;
  // 日期选择框切换期号后：同一难度重新开一局（按所选期号取固定题）
  window.__SHUMI_NEW_LEVEL__ = () => newGame(level, false, { explicitPeriod: true });

  /* 再来一局（弹窗内） */
  const btnAgain = document.getElementById('btn-again');
  if (btnAgain) {
    btnAgain.addEventListener('click', function(e) {
      e.preventDefault();
      e.stopPropagation();
      overlay.classList.remove('show');
      requestAnimationFrame(() => { newGame(level, false, { forceNew: true }); });
    });
  }

  /* 点击遮罩关闭弹窗（仅完成后） */
  overlay?.addEventListener('click', function(e) {
    if (e.target === overlay && finished) {
      overlay.classList.remove('show');
    }
  });

  /* 开关 — 统一由设置项驱动，视觉与 state 保持一致 */
  function applyToggleVisual(id, key) {
    const t = document.getElementById(id);
    if (!t) return;
    t.classList.toggle('off', !settings[key]);
    t.setAttribute('aria-pressed', settings[key] ? 'true' : 'false');
  }
  function bindToggle(id, key) {
    const t = document.getElementById(id);
    if (!t) return;
    t.addEventListener('click', () => {
      settings[key] = !settings[key];
      applyToggleVisual(id, key);
      updateHighlights();
      if (key === 'auto' && !settings[key]) {
        for (let i = 0; i < 81; i++) cellEls[i]?.classList.remove('error');
        updateStats();
      }
    });
  }
  bindToggle('tg-same', 'same');
  bindToggle('tg-peer', 'peer');
  bindToggle('tg-auto', 'auto');
  // 初始化视觉状态（确保和 settings 默认值一致）
  applyToggleVisual('tg-same', 'same');
  applyToggleVisual('tg-peer', 'peer');
  applyToggleVisual('tg-auto', 'auto');

  // 笔记模式切换按钮 + 初始状态（默认关闭=确认模式）
  notesToggleEl?.addEventListener('click', () => setNotesMode(!notesMode));
  setNotesMode(false);

  /* 设置面板（齿轮图标） */
  const settingsPop = document.getElementById('settings-pop');
  const btnSettings = document.getElementById('btn-settings');
  const spClose     = document.getElementById('sp-close');
  const spBackdrop  = document.getElementById('settings-backdrop');
  function openSettings() { settingsPop?.classList.add('show'); }
  function closeSettings() { settingsPop?.classList.remove('show'); }
  btnSettings?.addEventListener('click', openSettings);
  spClose?.addEventListener('click', closeSettings);
  spBackdrop?.addEventListener('click', closeSettings);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && settingsPop?.classList.contains('show')) closeSettings();
  });

  /* 排行榜 Tab 切换 */
  let currentRankTab = 'day';
  document.querySelectorAll('.rank-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.rank-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      currentRankTab = tab.dataset.tab;
      const target = tab.closest('#lobby-rank-tabs') ? lobbyRankListEl : rankListEl;
      renderRank(currentRankTab, target);
    });
  });

  /* 键盘操作 */
  document.addEventListener('keydown', e => {
    const _t = e.target; if (_t && (_t.tagName === 'INPUT' || _t.tagName === 'TEXTAREA' || _t.tagName === 'SELECT' || _t.isContentEditable)) return; // 输入框聚焦时不拦截数字/空格/退格（注册弹窗）
    // Ctrl/Cmd + Z：撤销（与「撤销」按钮等价，最多 10 步）
    if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); undo(); return; }
    if (overlay.classList.contains('show')) return;
    if (!gameStarted) return; // 大厅状态下不响应键盘
    if (finished) return;
    if (e.key >= '1' && e.key <= '9') { inputNumber(+e.key); e.preventDefault(); return; }
    if (e.code === 'Space' || e.key === ' ' || e.key === 'Spacebar') { setNotesMode(!notesMode); e.preventDefault(); return; }
    if (e.key === 'Backspace' || e.key === 'Delete') { erase(); e.preventDefault(); return; }
    if (selected < 0) return;
    const r = Math.floor(selected / 9), c = selected % 9;
    if (e.key === 'ArrowUp')    { selectCell((r - 1) * 9 + c); e.preventDefault(); }
    if (e.key === 'ArrowDown')  { selectCell((r + 1) * 9 + c); e.preventDefault(); }
    if (e.key === 'ArrowLeft')  { selectCell(r * 9 + c - 1); e.preventDefault(); }
    if (e.key === 'ArrowRight') { selectCell(r * 9 + c + 1); e.preventDefault(); }
  });

  /* ========== 启动 ========== */
  // 登录 / 账号：统一走 Auth（登录 / 注册 / 游客），不再强制开局前登录
  btnLogin?.addEventListener('click', () => {
    Auth.open().then(updateProfileUI).catch(() => {});
  });
  btnSwitch?.addEventListener('click', () => {
    Auth.logout();
    Auth.open().then(updateProfileUI).catch(() => {});
  });
  updateProfileUI();
  // 游客也能直接玩，不再强制弹出登录

  // 预热 7 档题库，自动开局/点档即时取题（开局另有 ensure 等待兜底）
  if (window.Bank) Bank.preload('sudoku', ['入门', '进阶', '精英', '大师', '每日数独', '每周数独', '每月数独']);

  // 默认显示大厅（renderRank 内部会异步从后端拉取共享榜单）
  showLobby();
  updateScoreTotal();

  // 页面载入自动以默认难度开局（棋盘完整显示即计时；点其他难度会重开新局）
  setTimeout(() => {
    if (!gameStarted) { showPlayState(); newGame(level); }
  }, 300);

  // 拉取后端已通关次数（跨玩家共享），并刷新展示
  (async () => {
    const me = await apiGet('/api/me?clientId=' + encodeURIComponent(CLIENT.id()));
    if (me && me.ok && me.profile) {
      serverCompletedGames = me.profile.completedGames || 0;
      updateScoreTotal();
    }
  })();

  // 分享按钮：复制当前页面地址（部署到公网后可分享给朋友）
  // 注意：按钮被外壳改造为 图标+<span.share-label>结构，反馈只改文字、不动图标
  const btnShare = document.getElementById('btn-share');
  btnShare?.addEventListener('click', async () => {
    const label = btnShare.querySelector('.share-label') || btnShare;
    const old = label.textContent;
    try {
      await navigator.clipboard.writeText(window.location.href);
      label.textContent = '已复制链接';
      setTimeout(() => (label.textContent = old), 1500);
    } catch { /* 忽略 */ }
  });

})();
