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
  let level = '简单';           // 当前选中的难度
  let puzzle = [], solution = [];
  let board = [], given = [], hintFlag = [];
  let notes = [];
  let selected = -1;
  let settings = { same: true, peer: true, auto: false };
  let errorCells = new Set();
  let history = [];
  let finished = false;
  let hintsLeft = 3;
  let mistakes = 0;
  let elapsed = 0, timerId = null;
  let cellEls = [];
  let gameStarted = false;       // 是否已进入游戏状态
  let notesMode = false;         // 笔记模式：false=确认模式(填确定数字)，true=笔记模式(填候选铅笔数)

  const BASE = {
    '入门': 500, '简单': 800, '中等': 1200, '困难': 1600,
    '每日数独': 2000, '每周数独': 2800, '每月数独': 4000,
  };

  const LEVEL_BASE_POINTS = {
    '入门': 5, '简单': 10, '中等': 15, '困难': 20,
    '每日数独': 25, '每周数独': 30, '每月数独': 40,
  };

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

  let serverTotalScore = null; // 来自后端的算力值，优先展示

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

  /* ========== 登录 / 账号流程 ========== */
  function openLoginModal() {
    if (!loginPop) return;
    if (loginInput) loginInput.value = CLIENT.getName() || '';
    if (loginPass) loginPass.value = '';
    showLoginErr('');
    loginPop.classList.add('show');
    // 已填昵称则聚焦密码框，否则聚焦昵称框
    setTimeout(() => (CLIENT.getName() ? loginPass : loginInput)?.focus(), 50);
  }
  function closeLoginModal() { loginPop?.classList.remove('show'); }
  function showLoginErr(msg) { if (loginErr) loginErr.textContent = msg || ''; }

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

  function refreshAfterLogin() {
    // 刷新排行榜，确保 isMe 与昵称展示最新
    renderRank(currentRankTab || 'day', rankListEl);
    renderRank('day', lobbyRankListEl);
    // 重新拉后端 profile，刷新算力值
    apiGet('/api/me?clientId=' + encodeURIComponent(CLIENT.id())).then(me => {
      if (me && me.ok && me.profile) {
        serverTotalScore = me.profile.totalScore;
        updateScoreTotal();
      }
    });
  }

  // 登录 / 注册合一：昵称 + 密码；guest=true 时免密码游客试玩
  async function doLogin(rawName, rawPass, opts) {
    opts = opts || {};
    if (opts.guest) {
      const gname = (rawName || '').trim() || ('游客' + Math.floor(Math.random() * 9000 + 1000));
      CLIENT.setName(gname);
      localStorage.setItem('shumi_logged_in', '1');
      updateProfileUI();
      closeLoginModal();
      refreshAfterLogin();
      return true;
    }
    const name = (rawName || '').trim();
    const pass = rawPass || '';
    if (!name) { showLoginErr('请填写昵称'); return false; }
    if (!pass) { showLoginErr('请填写密码'); return false; }
    const res = await apiPost('/api/login', { name, password: pass });
    if (!res) { showLoginErr('网络错误，请稍后再试'); return false; }
    if (!res.ok) { showLoginErr(res.error || '登录失败'); return false; }
    CLIENT.setName(name);
    localStorage.setItem('shumi_logged_in', '1');
    updateProfileUI();
    closeLoginModal();
    refreshAfterLogin();
    return true;
  }

  function doSwitchAccount() {
    CLIENT.setName('');
    localStorage.removeItem('shumi_logged_in');
    updateProfileUI();
    openLoginModal();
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
      totalScore: 0,                       // 累计「算力值」
      daily: { date: todayStr(), games: [], score: 0 }, // 当日对局
      settlementLog: [],                   // 结算记录
    };
  }

  /* ========== 计分系统：算力值 + 每日 0 点名次结算 ========== */

  function todayStr(d = new Date()) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  // 说明：排行榜对手与每日结算已移至后端（server.js）统一计算，前端只负责展示。

  /** 记录一局结果（本地个人统计：最佳/平均/历史，仅用于个人回顾，不影响全局排行）*/
  function recordGame(lv, timeSec, errCount, sc, won) {
    const s = loadStats();
    const entry = {
      level: lv,
      time: timeSec,
      errors: errCount,
      score: sc,
      won: won,
      date: new Date().toISOString(),
    };
    s.history.unshift(entry);
    if (s.history.length > 100) s.history = s.history.slice(0, 100);
    s.total++;
    if (won) {
      s.wins++;
      if (!s.best || timeSec < s.best.time) {
        s.best = { time: timeSec, level: lv, score: sc, date: entry.date };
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

  /** 更新「算力值」展示（游戏内 + 大厅共用），优先使用后端返回值 */
  function updateScoreTotal() {
    const v = (serverTotalScore != null) ? serverTotalScore : (loadStats().totalScore || 0);
    if (scoreTotalEl) scoreTotalEl.textContent = v;
    if (lsScoreEl) lsScoreEl.textContent = v;
  }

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
          <span class="he-score">${h.won ? h.score : '失败'}</span>
        </div>
      `).join('');
    }
  }

  /* ========== 排行榜（算力天梯）— 数据来自后端，所有玩家共享 ========== */

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  let rankRenderToken = 0;
  async function renderRank(tab, target) {
    const el = target || rankListEl;
    if (!el) return;
    const token = ++rankRenderToken; // 防止并发渲染错乱
    const data = await apiGet(`/api/board?period=${tab || 'day'}&clientId=${encodeURIComponent(CLIENT.id())}`);
    if (!data || !data.board || token !== rankRenderToken) return;
    const list = data.board.slice(0, 10);
    if (list.length === 0) {
      el.innerHTML = '<div style="font-size:12px;color:var(--text-3);text-align:center;padding:20px 0">还没有人上榜，来当第一名！</div>';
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
          <span class="rank-score">${r.score}</span>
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
  }

  function showPlayState() {
    lobbyEl.style.display = 'none';
    playStateEl.style.display = 'block';
    gameStarted = true;
  }

  /* ========== 初始化 / 新游戏 ========== */

  function newGame(lv) {
    if (lv) level = lv;
    currentLevelEl.textContent = level;

    try {
      const result = Sudoku.newGame(level);
      if (!result || !result.puzzle || !result.solution) {
        console.error('[数独] 引擎返回异常', result);
        return;
      }
      puzzle = result.puzzle.flat();
      solution = result.solution.flat();
    } catch (e) {
      console.error('[数独] 引擎报错', e);
      return;
    }

    board = puzzle.slice();
    given = puzzle.map(v => v !== 0);
    hintFlag = puzzle.map(() => false);
    notes = puzzle.map(() => new Set());
    selected = -1;
    finished = false;
    mistakes = 0;
    hintsLeft = 3;
    elapsed = 0;
    history = [];
    errorCells.clear();

    // 关闭弹窗
    overlay.classList.remove('show');

    // 重置 UI 状态
    const hintBtn = document.getElementById('btn-hint');
    if (hintBtn) hintBtn.disabled = false;
    const hintLabel = hintBtn?.querySelector('.hint-left');
    if (hintLabel) hintLabel.textContent = '(3)';

    buildBoard();
    buildLabels();
    renderAll();
    // 不自动启动计时！等用户填第一个数字再开始
    stopTimer();
    timerEl.textContent = '00:00';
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
    for (let i = 0; i < 81; i++) cellEls[i]?.classList.remove('peer', 'same', 'selected');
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
    errorsEl.textContent = mistakes; // 仅展示错误数，无失败上限

    let filled = 0;
    for (let i = 0; i < 81; i++) if (board[i] !== 0) filled++;
    const pct = Math.round(filled / 81 * 100);
    pctEl.textContent = pct + '%';
    fillEl.style.width = pct + '%';

    const baseScore = BASE[level] || 1600;
    const sc = Math.max(0, baseScore - mistakes * 100 - Math.floor(elapsed / 3));
    scoreEl.textContent = sc;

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
  }

  function snapshot() {
    history.push({
      board: board.slice(),
      notes: notes.map(s => new Set(s)),
      given: given.slice(),
      hintFlag: hintFlag.slice(),
    });
    if (history.length > 100) history.shift();
  }

  function ensureTimerRunning() {
    if (!timerId) startTimer();
  }

  /* 输入数字：
     - 笔记模式 OFF（确认模式）：直接填入/替换/清除确定的大数字；不写候选数
     - 笔记模式 ON：在空格内增删候选铅笔数（已填确定数字的格子不处理） */
  function inputNumber(n) {
    if (selected < 0 || finished || given[selected]) return;
    const i = selected;
    if (notesMode) {
      if (board[i] !== 0) return;                  // 已填确定数字，笔记模式不处理
      ensureTimerRunning();
      snapshot();
      if (notes[i].has(n)) notes[i].delete(n);     // 取消候选
      else notes[i].add(n);                        // 添加候选
      updateCell(i); renderPad(); updateHighlights(); updateStats();
      return;
    }
    ensureTimerRunning();
    snapshot();
    if (board[i] !== 0) {
      if (board[i] === n) { board[i] = 0; notes[i].clear(); } // 再输同数 → 清除
      else { board[i] = n; }                                    // 输不同数 → 直接替换
    } else {
      board[i] = n;                                           // 空格首次输入 → 确定数字
    }
    if (board[i] !== 0) clearPeerNotes(i, board[i]);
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
    if (finished) return;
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
    timerId = setInterval(() => {
      elapsed++;
      const m = String(Math.floor(elapsed / 60)).padStart(2, '0');
      const s = String(elapsed % 60).padStart(2, '0');
      timerEl.textContent = `${m}:${s}`;
      if (!finished) updateStats();
    }, 1000);
  }

  function stopTimer() { clearInterval(timerId); timerId = null; }

  function fmt(t) {
    const m = String(Math.floor(t / 60)).padStart(2, '0');
    const s = String(t % 60).padStart(2, '0');
    return `${m}:${s}`;
  }

  function win() {
    finished = true;
    stopTimer();
    const baseScore = BASE[level] || 1600;
    const sc = Math.max(0, baseScore - mistakes * 100 - Math.floor(elapsed / 3));

    // 记录到个人数据（本地，仅用于个人回顾）
    recordGame(level, elapsed, mistakes, sc, true);

    // 提交到后端，计入全局算力天梯（跨玩家可见）
    const name = CLIENT.getName() || '无名氏';
    apiPost('/api/submit', {
      clientId: CLIENT.id(), name, level, time: elapsed, mistakes,
    }).then(res => {
      if (res && res.ok) {
        serverTotalScore = (res.profile && res.profile.totalScore != null) ? res.profile.totalScore : serverTotalScore;
      }
      updateScoreTotal();
      // 刷新排行榜（可能包含新成绩）
      renderRank(currentRankTab || 'day', rankListEl);
      renderRank('day', lobbyRankListEl);
    });

    const gained = LEVEL_BASE_POINTS[level] || 10;
    document.getElementById('modal-title').textContent = '完成！';
    document.getElementById('modal-sub').textContent = `干得漂亮，这道题被你拿下了。本局 +${gained} 算力值，成绩已计入算力天梯。`;
    document.getElementById('m-time').textContent = fmt(elapsed);
    document.getElementById('m-err').textContent = mistakes;
    document.getElementById('m-score').textContent = sc;
    overlay.classList.add('show');
    scoreEl.textContent = sc;
  }

  /* 已移除失败机制：没有失败，只有成功。填满且全部正确即通关。 */

  /* ---------- 事件绑定 ---------- */

  /* 大厅：难度选择 */
  function setupLobbyPills(container, selector) {
    if (!container) return;
    container.addEventListener('click', e => {
      const b = e.target.closest(selector);
      if (!b || b.disabled) return;
      // 清除同组所有 active
      container.querySelectorAll(selector).forEach(p => p.classList.remove('active'));
      b.classList.add('active');
      level = b.dataset.level;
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

  /* 开始游戏按钮（未登录先弹出登录） */
  btnStartGame?.addEventListener('click', () => {
    if (localStorage.getItem('shumi_logged_in') !== '1') {
      openLoginModal();
      return;
    }
    showPlayState();
    newGame(level); // 用当前选中的难度生成棋盘
  });

  /* 返回大厅按钮（游戏中） */
  btnBackLobby?.addEventListener('click', showLobby);
  btnChangeDiff?.addEventListener('click', showLobby);
  btnToLobby?.addEventListener('click', () => {
    overlay.classList.remove('show');
    setTimeout(showLobby, 200);
  });

  /* 操作按钮 */
  document.getElementById('btn-hint')?.addEventListener('click', hint);
  document.getElementById('btn-undo')?.addEventListener('click', undo);
  document.getElementById('btn-erase')?.addEventListener('click', erase);
  document.getElementById('btn-check')?.addEventListener('click', checkAll);

  /* 新游戏按钮（侧栏——游戏中直接换一局） */
  document.getElementById('btn-new')?.addEventListener('click', () => newGame());

  /* 再来一局（弹窗内） */
  const btnAgain = document.getElementById('btn-again');
  if (btnAgain) {
    btnAgain.addEventListener('click', function(e) {
      e.preventDefault();
      e.stopPropagation();
      overlay.classList.remove('show');
      requestAnimationFrame(() => { newGame(); });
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
  // 登录 / 账号流程
  btnLogin?.addEventListener('click', openLoginModal);
  btnSwitch?.addEventListener('click', doSwitchAccount);
  loginBackdrop?.addEventListener('click', closeLoginModal);
  loginForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    showLoginErr('');
    await doLogin(loginInput?.value, loginPass?.value, { guest: false });
  });
  loginSkip?.addEventListener('click', () => {
    showLoginErr('');
    doLogin('', '', { guest: true }); // 游客试玩，免密码
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && loginPop?.classList.contains('show')) closeLoginModal();
  });
  updateProfileUI();
  // 已登录（本机记住过昵称+密码）则直接进入大厅，不再弹窗
  const alreadyLoggedIn = localStorage.getItem('shumi_logged_in') === '1' && CLIENT.getName();
  if (!alreadyLoggedIn) openLoginModal();

  // 默认显示大厅（renderRank 内部会异步从后端拉取共享榜单）
  showLobby();
  updateScoreTotal();

  // 拉取后端算力值（跨玩家共享），并刷新展示
  (async () => {
    const me = await apiGet('/api/me?clientId=' + encodeURIComponent(CLIENT.id()));
    if (me && me.ok && me.profile) {
      serverTotalScore = me.profile.totalScore;
      updateScoreTotal();
    }
  })();

  // 分享按钮：复制当前页面地址（部署到公网后可分享给朋友）
  const btnShare = document.getElementById('btn-share');
  btnShare?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      const old = btnShare.textContent;
      btnShare.textContent = '已复制链接';
      setTimeout(() => (btnShare.textContent = old), 1500);
    } catch { /* 忽略 */ }
  });

})();
