/* ===== 数谜 ShuMi — 天才数独棋（九联数独）交互控制器 =====
 * 自包含控制器，适配 21x21=441 格棋盘，复用 GeniusEngine 引擎。
 * 交互逻辑与 common.js 一致（笔记 / 提示 / 撤销 / 检查 / 排行榜 / 键盘），
 * 但约束组、同组高亮、合法性判定均走 GeniusEngine（每个数独独立行/列/宫）。
 * 视觉：9 张子数独以淡色底色区分、重复宫标红、外缘描边成 9 个棋盘、①-⑨ 编号。
 * 依赖：genius-engine.js 已加载（提供 global.GeniusEngine）。
 * 约定 DOM id 与 sudoku.html 一致：#board #pad #timer #errors #score ...
 */
(function (global) {
  'use strict';

  const GE = global.GeniusEngine;
  const N = GE.N;        // 21
  const TOTAL = GE.TOTAL; // 441
  const GAME_ID = 'genius';
  const LS_KEY = 'shumi_genius_stats';
  // 9 张子数独的淡色底色（与编号 ①-⑨ 对应）
  const SUDOKU_TINT = ['#3B82F6', '#10B981', '#F59E0B', '#8B5CF6', '#14B8A6', '#EC4899', '#6366F1', '#F97316', '#0EA5E9'];
  const CIRCLED = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨'];

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function $(id) { return document.getElementById(id); }

  function initGame() {
    const boardEl = $('board');
    if (!boardEl) return null;

    // 状态
    let level = '简单';
    let puzzle = [], solution = [], board = [], given = [], hintFlag = [], notes = [];
    let ctx = null;
    let sharedSet = new Set();
    let sharedBoxesData = [];
    let selected = -1;
    let settings = { same: true, peer: true, auto: false };
    let errorCells = new Set();
    const UNDO_LIMIT = 10;   // 撤销栈上限：最多可连续撤销 10 步
    let history = [], finished = false, hintsLeft = 3, mistakes = 0, elapsed = 0, timerId = null;
    let resumeStartTs = 0, resumePeriodKey = '', resumeRec = null, newGameToken = 0; // 断点续玩
    let cellEls = [], gameStarted = false, notesMode = false;
    let currentRankTab = 'day';

    // 玩家身份 + API
    const CLIENT = (() => {
      let id = localStorage.getItem('shumi_client_id');
      if (!id) { id = (crypto.randomUUID && crypto.randomUUID()) || ('c' + Date.now() + Math.random().toString(16).slice(2)); localStorage.setItem('shumi_client_id', id); }
      let name = localStorage.getItem('shumi_player_name') || '';
      return { id: () => id, getName: () => name, setName: (n) => { name = (n || '').trim().slice(0, 16); localStorage.setItem('shumi_player_name', name); } };
    })();

    async function apiGet(path) { try { const r = await fetch(path); return r.ok ? await r.json() : null; } catch { return null; } }
    async function apiPost(path, body) { try { const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return r.ok ? await r.json() : null; } catch { return null; } }

    function todayStr(d) { d = d || new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
    function emptyStats() { return { history: [], best: null, total: 0, wins: 0 }; }
    function loadStats() { try { const raw = localStorage.getItem(LS_KEY); return raw ? JSON.parse(raw) : emptyStats(); } catch { return emptyStats(); } }
    function saveStats(s) { try { localStorage.setItem(LS_KEY, JSON.stringify(s)); } catch {} }
    function fmtSec(t) { if (t === null || t === undefined) return '--:--'; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`; }

    function recordGame(lv, timeSec, errCount, won) {
      const s = loadStats();
      s.history.unshift({ level: lv, time: timeSec, errors: errCount, won: won, date: new Date().toISOString() });
      if (s.history.length > 100) s.history = s.history.slice(0, 100);
      s.total++; if (won) { s.wins++; if (!s.best || timeSec < s.best.time) s.best = { time: timeSec, level: lv, date: new Date().toISOString() }; }
      saveStats(s); return s;
    }
    function calcAvgTime(n) { const s = loadStats(); const wins = s.history.filter(h => h.won).slice(0, n); return wins.length ? Math.round(wins.reduce((a, h) => a + h.time, 0) / wins.length) : null; }

    let serverCompletedGames = 0;
    async function updateCompleted() {
      const me = await apiGet('/api/me?clientId=' + encodeURIComponent(CLIENT.id()));
      serverCompletedGames = (me && me.ok && me.profile) ? (me.profile.completedGames || 0) : 0;
      const se = $('score-total'), ls = $('ls-score');
      if (se) se.textContent = serverCompletedGames; if (ls) ls.textContent = serverCompletedGames;
    }
    function updateScoreTotal() { updateCompleted(); }
    function renderLobbyStats() {
      const s = loadStats();
      const be = $('ls-best'), te = $('ls-total'), ae = $('ls-avg3'), we = $('ls-winrate'), he = $('lobby-history');
      if (be) be.textContent = fmtSec(s.best ? s.best.time : null);
      if (te) te.textContent = s.total;
      if (ae) ae.textContent = fmtSec(calcAvgTime(3));
      if (we) we.textContent = s.total > 0 ? Math.round(s.wins / s.total * 100) + '%' : '--%';
      if (he) {
        if (!s.history.length) he.innerHTML = '<div style="font-size:12px;color:var(--text-3);text-align:center;padding:20px 0">暂无记录，来完成第一局吧</div>';
        else he.innerHTML = s.history.slice(0, 8).map(h => `<div class="history-entry"><span class="he-left"><span class="he-level">${h.level}</span><span class="he-time">${fmtSec(h.time)}</span></span><span class="he-score">${h.won ? '完成' : '失败'}</span></div>`).join('');
      }
      updateScoreTotal();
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
      const el = target || $('rank-list'); if (!el) return;
      const tk = (rankTokens.get(el) || 0) + 1; rankTokens.set(el, tk);
      markRankLevel(el, level);
      const _pk = resumePeriodKey || ((window.Period && Period.modeOf(level)) ? Period.key(level) : '');
      const data = await apiGet(`/api/board?period=${tab || 'day'}&game=${GAME_ID}&level=${encodeURIComponent(level)}&clientId=${encodeURIComponent(CLIENT.id())}` + (_pk ? `&periodKey=${encodeURIComponent(_pk)}` : ''));
      if (!data || !data.board || rankTokens.get(el) !== tk) return;
      const list = data.board.slice(0, 10);
      if (!list.length) { el.innerHTML = `<div style="font-size:12px;color:var(--text-3);text-align:center;padding:20px 0">「${escapeHtml(level)}」还没有人上榜，来当第一名！</div>`; return; }
      el.innerHTML = list.map((r, i) => {
        const posClass = i === 0 ? 'gold' : i === 1 ? 'silver' : i === 2 ? 'bronze' : 'norm';
        const meTag = r.isMe ? '<span style="font-size:10px;color:var(--accent);margin-left:4px">(你)</span>' : '';
        return `<div class="rank-entry"><span class="rank-pos ${posClass}">${i + 1}</span><div class="rank-info"><span class="rank-name">${escapeHtml(r.name)}${meTag}</span><span class="rank-detail">${escapeHtml(r.level)} · ${fmtSec(r.time)}</span></div><span class="rank-score">${fmtSec(r.time)}</span></div>`;
      }).join('');
    }

    function showLobby() { stopTimer(); const lb = $('lobby'), pl = $('play-state'), ov = $('overlay'); if (lb) lb.style.display = ''; if (pl) pl.style.display = 'none'; if (ov) ov.classList.remove('show'); gameStarted = false; syncLevelActive(); renderLobbyStats(); renderRank(currentRankTab, $('lobby-rank-list')); const pm = $('playlog-mount'); if (pm && window.Playlog) Playlog.render(pm, GAME_ID); const lm = window.Level && Level.ensureMount('lobby'); if (lm) Level.renderInto(lm, GAME_ID); } window.__SHUMI_LOBBY__ = showLobby;
    function showPlayState() { const lb = $('lobby'), pl = $('play-state'); if (lb) lb.style.display = 'none'; if (pl) pl.style.display = 'block'; gameStarted = true; }

    // 同一题重来：清空填写 / 计时 / 撤销 / 错误，提示次数复位（不重新生题，秒开）
    function restartSame() {
      if (!puzzle || !puzzle.length) { newGame(level, false, { forceNew: true }); return; }
      newGame(level, true, { forceNew: true, restart: true });
    }
    global.__SHUMI_RESTART__ = restartSame;
    global.__SHUMI_NEW_LEVEL__ = () => newGame(level, false, { explicitPeriod: true });
    global.__SHUMI_NEW_GAME__ = () => newGame(level, false, { forceNew: true });

    // 高难度档挖空要 0.2-2 秒，先把「生成中」画出去再同步生题，避免点了没反应
    function startLevel(lv) {
      const cl = $('current-level');
      if (cl) cl.textContent = '生成中…';
      requestAnimationFrame(() => setTimeout(() => { showPlayState(); newGame(lv); }, 20));
    }

    // 同步难度高亮：常规药丸与挑战卡片按当前 level 二选一高亮（修「点挑战但高亮停在简单」）
    function syncLevelActive() {
      document.querySelectorAll('.lobby-pill, .lobby-chal').forEach(p => p.classList.remove('active'));
      const sel = document.querySelector(`.lobby-pill[data-level="${level}"], .lobby-chal[data-level="${level}"]`);
      if (sel) sel.classList.add('active');
    }

    // 难度选项直接来自 HTML（与标准数独一致），无需重建
    function setupPills() {
      const lp = $('lobby-pills'); if (!lp) return;
      lp.addEventListener('click', e => {
        const b = e.target.closest('.lobby-pill'); if (!b) return;
        level = b.dataset.level;
        syncLevelActive();
        // 点击难度即开局：立即生成新棋盘并开始计时
        startLevel(level);
      });
    }

    // 建 21x21 棋盘
    function buildBoard() {
      boardEl.innerHTML = '';
      cellEls = [];
      for (let i = 0; i < TOTAL; i++) {
        const r = Math.floor(i / N), c = i % N;
        const d = document.createElement('div');
        d.className = 'cell';
        if (c % 3 === 2) d.classList.add('br');   // 3x3 宫右边界
        if (r % 3 === 2) d.classList.add('bb');   // 3x3 宫下边界
        d.dataset.idx = i;
        const num = document.createElement('span'); num.className = 'num';
        const nt = document.createElement('div'); nt.className = 'notes';
        for (let n = 1; n <= 9; n++) { const sp = document.createElement('span'); sp.textContent = n; nt.appendChild(sp); }
        d.appendChild(num); d.appendChild(nt);
        d.addEventListener('click', () => selectCell(i));
        boardEl.appendChild(d); cellEls.push(d);
      }
      applySharedBoxBorders();
      drawOverlay();
    }

    /* 重复宫红框：直接用格子自身的 border 画（棋盘格线本来就是靠
       border-right/border-bottom 画的），所以红线与格线天然对齐，
       不会再出现 SVG 覆盖层与格边错位的问题。 */
    function applySharedBoxBorders() {
      const RED = '2.5px solid #DC2626';
      for (const b of sharedBoxesData) {
        const r0 = b.r, c0 = b.c;
        for (let dc = 0; dc < 3; dc++) {
          // 上边缘：画在上一行格子的 border-bottom（与格线同一位置）
          if (r0 > 0) { const el = cellEls[GE.IDX(r0 - 1, c0 + dc)]; if (el) el.style.borderBottom = RED; }
          // 下边缘
          { const el = cellEls[GE.IDX(r0 + 2, c0 + dc)]; if (el) el.style.borderBottom = RED; }
        }
        for (let dr = 0; dr < 3; dr++) {
          // 左边缘：画在左侧格子的 border-right
          if (c0 > 0) { const el = cellEls[GE.IDX(r0 + dr, c0 - 1)]; if (el) el.style.borderRight = RED; }
          // 右边缘
          { const el = cellEls[GE.IDX(r0 + dr, c0 + 2)]; if (el) el.style.borderRight = RED; }
        }
      }
    }

    // 覆盖层：外缘描边凸显 9 个棋盘（子盘底色改由点击高亮呈现，避免盖住格线）
    function drawOverlay() {
      const old = boardEl.querySelector('.genius-overlay'); if (old) old.remove();
      const NS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('class', 'genius-overlay');
      svg.setAttribute('viewBox', '0 0 21 21');
      svg.setAttribute('preserveAspectRatio', 'none');

      // 每张子数独仅在其「不与邻盘共享」的外缘描边，凸显 9 个棋盘
      const maxO = 12; // 最右/最下原点的行或列
      GE.ORIGINS.forEach((o) => {
        const x0 = o[1], y0 = o[0], x1 = o[1] + 9, y1 = o[0] + 9;
        const seg = (x1a, y1a, x2b, y2b) => {
          const ln = document.createElementNS(NS, 'line');
          ln.setAttribute('x1', x1a); ln.setAttribute('y1', y1a);
          ln.setAttribute('x2', x2b); ln.setAttribute('y2', y2b);
          ln.setAttribute('stroke', 'rgba(31,41,55,.55)');
          ln.setAttribute('stroke-width', '0.14'); ln.setAttribute('stroke-linecap', 'square');
          svg.appendChild(ln);
        };
        if (y0 === 0) seg(x0, y0, x1, y0);          // 上缘（无上邻）
        if (x0 === 0) seg(x0, y0, x0, y1);          // 左缘（无左邻）
        if (x1 === maxO + 9) seg(x1, y0, x1, y1);   // 右缘（无右邻）
        if (y1 === maxO + 9) seg(x0, y1, x1, y1);   // 下缘（无下邻）
      });

      boardEl.appendChild(svg);
    }

    function renderAll() { for (let i = 0; i < TOTAL; i++) updateCell(i); renderPad(); updateHighlights(); updateStats(); }
    function updateCell(i) {
      const el = cellEls[i]; if (!el) return;
      const numEl = el.querySelector('.num'), nt = el.querySelector('.notes');
      el.classList.remove('given', 'user', 'hint', 'error');
      if (given[i]) el.classList.add('given');
      else if (board[i] !== 0) el.classList.add(hintFlag[i] ? 'hint' : 'user');
      if (board[i] !== 0) { numEl.textContent = board[i]; nt.style.display = 'none'; }
      else { numEl.textContent = ''; nt.style.display = 'grid'; for (let n = 1; n <= 9; n++) nt.children[n - 1].style.visibility = notes[i].has(n) ? 'visible' : 'hidden'; }
    }
    function renderPad() {
      const pad = $('pad'); if (!pad) return;
      if (!pad.children.length) for (let n = 1; n <= 9; n++) { const k = document.createElement('button'); k.className = 'num-key'; k.dataset.n = n; k.innerHTML = `<span class="d">${n}</span><span class="r">9</span>`; k.addEventListener('click', () => {}); pad.appendChild(k); }
      const counts = Array(10).fill(0);
      for (let i = 0; i < TOTAL; i++) if (board[i]) counts[board[i]]++;
      for (let n = 1; n <= 9; n++) { const k = pad.children[n - 1]; const rem = 9 - counts[n]; k.querySelector('.r').textContent = rem; k.classList.toggle('done', rem === 0); k.onclick = () => inputNumber(n); }
    }
    function updateHighlights() {
      for (let i = 0; i < TOTAL; i++) cellEls[i]?.classList.remove('peer', 'same', 'selected', 'sub-hl');
      if (selected < 0) return;
      const r = Math.floor(selected / N), c = selected % N;
      // 选中格所属的「主」子数独（第一个包含它的 9×9）
      let origin = GE.ORIGINS[0];
      for (const o of GE.ORIGINS) {
        if (r >= o[0] && r < o[0] + 9 && c >= o[1] && c < o[1] + 9) { origin = o; break; }
      }
      const or0 = origin[0], oc0 = origin[1];
      // 1) 整张子数独 81 格亮浅黄色
      for (let dr = 0; dr < 9; dr++) for (let dc = 0; dc < 9; dc++) {
        cellEls[GE.IDX(or0 + dr, oc0 + dc)]?.classList.add('sub-hl');
      }
      // 2) 行/列/宫用更明显的琥珀色，且只在该子数独内部，绝不越到别的九宫
      if (settings.peer) {
        for (let dc = 0; dc < 9; dc++) { const j = GE.IDX(r, oc0 + dc); if (j !== selected) cellEls[j]?.classList.add('peer'); }
        for (let dr = 0; dr < 9; dr++) { const j = GE.IDX(or0 + dr, c); if (j !== selected) cellEls[j]?.classList.add('peer'); }
        const r0 = or0 + Math.floor((r - or0) / 3) * 3, c0 = oc0 + Math.floor((c - oc0) / 3) * 3;
        for (let dr = 0; dr < 3; dr++) for (let dc = 0; dc < 3; dc++) {
          const j = GE.IDX(r0 + dr, c0 + dc); if (j !== selected) cellEls[j]?.classList.add('peer');
        }
      }
      if (settings.same) {
        const sv = board[selected];
        if (sv !== 0) for (let i = 0; i < TOTAL; i++) if (board[i] === sv) cellEls[i]?.classList.add('same');
      }
      cellEls[selected]?.classList.add('selected');
    }
    function updateStats() {
      errorCells.clear();
      for (let i = 0; i < TOTAL; i++) { if (!given[i] && board[i] !== 0 && board[i] !== solution[i] && !hintFlag[i]) { errorCells.add(i); if (settings.auto) cellEls[i]?.classList.add('error'); } }
      mistakes = errorCells.size;
      const ee = $('errors'); if (ee) ee.textContent = mistakes;
      let filled = 0; for (let i = 0; i < TOTAL; i++) if (board[i]) filled++;
      const pct = Math.round(filled / TOTAL * 100);
      const pe = $('progress-pct'), pf = $('progress-fill');
      if (pe) pe.textContent = pct + '%'; if (pf) pf.style.width = pct + '%';
      /* 本局用时显示由 game-shell 自主时钟驱动 */
      if (filled === TOTAL && mistakes === 0 && !finished) win();
    }
    function selectCell(i) { if (finished) return; selected = i; updateHighlights(); }
    function clearPeerNotes(idx, n) {
      if (!ctx) return;
      const peers = GE.peerSet(ctx, idx);
      for (const i of peers) if (i !== idx && notes[i].has(n)) { notes[i].delete(n); updateCell(i); }
    }
    function setNotesMode(on) {
      notesMode = on;
      const tg = $('tg-notes'); if (!tg) return;
      tg.classList.toggle('on', notesMode); tg.classList.toggle('off', !notesMode);
      tg.setAttribute('aria-pressed', notesMode ? 'true' : 'false');
      const lab = tg.querySelector('.tg-label'); if (lab) lab.textContent = notesMode ? '笔记模式：开' : '笔记模式：关';
    }
    function snapshot() { history.push({ board: board.slice(), notes: notes.map(s => new Set(s)), given: given.slice(), hintFlag: hintFlag.slice() }); if (history.length > UNDO_LIMIT && !document.documentElement.classList.contains('is-pilot')) history.shift(); }
    function ensureTimerRunning() { if (!timerId) startTimer(); }
    function inputNumber(n) {
      if (selected < 0 || finished || given[selected]) return;
      const i = selected;
      if (notesMode) {
        if (board[i] !== 0) return;
        ensureTimerRunning(); snapshot();
        if (notes[i].has(n)) notes[i].delete(n); else notes[i].add(n);
        updateCell(i); renderPad(); updateHighlights(); updateStats(); return;
      }
      ensureTimerRunning(); snapshot();
      if (board[i] !== 0) { if (board[i] === n) { board[i] = 0; notes[i].clear(); } else board[i] = n; }
      else board[i] = n;
      if (board[i] !== 0) clearPeerNotes(i, board[i]);
      updateCell(i); renderPad(); updateHighlights(); updateStats();
    }
    function erase() { if (selected < 0 || finished || given[selected]) return; if (board[selected] === 0 && notes[selected].size === 0) return; ensureTimerRunning(); snapshot(); board[selected] = 0; notes[selected].clear(); updateCell(selected); renderPad(); updateHighlights(); updateStats(); }
    function hint() {
      if (finished || hintsLeft <= 0) return;
      const candidates = [];
      for (let i = 0; i < TOTAL; i++) if (!given[i] && board[i] !== solution[i]) candidates.push(i);
      if (!candidates.length) return;
      snapshot();
      const i = candidates[Math.floor(Math.random() * candidates.length)];
      board[i] = solution[i]; clearPeerNotes(i, solution[i]); given[i] = true; hintFlag[i] = true;
      if (selected === i) selected = -1;
      hintsLeft--;
      const hb = $('btn-hint'); if (hb) { if (hintsLeft === 0) hb.disabled = true; const hl = hb.querySelector('.hint-left'); if (hl) hl.textContent = `(${hintsLeft})`; }
      updateCell(i); renderPad(); updateHighlights(); updateStats();
    }
    function undo() { if (!history.length || finished) return; const s = history.pop(); board = s.board; notes = s.notes; given = s.given; hintFlag = s.hintFlag; for (let i = 0; i < TOTAL; i++) updateCell(i); renderPad(); updateHighlights(); updateStats(); }
    function checkAll() { if (finished) return; if (window.CheckLimit && !window.CheckLimit.use()) return; for (let i = 0; i < TOTAL; i++) if (!given[i] && board[i] !== 0 && board[i] !== solution[i] && !hintFlag[i]) cellEls[i]?.classList.add('error'); updateStats(); }
    function startTimer() { clearInterval(timerId); const paint = () => { elapsed = Math.max(0, Math.floor((Date.now() - resumeStartTs) / 1000)); const te = $('timer'); if (te) te.textContent = window.ResumePlay ? ResumePlay.fmtElapsed(elapsed) : elapsed; if (!finished) updateStats(); }; timerId = setInterval(paint, 1000); paint(); }
    function stopTimer() { clearInterval(timerId); timerId = null; }
    // 通关记录：游客先弹登录/注册，成功后自动记录并返回
    let sessionId = null;
    async function startPlaylog() {
      sessionId = null;
      if (resumeRec && window.ResumePlay) {
        sessionId = await ResumePlay.resumeSession(resumeRec) || null;
        if (sessionId) { ResumePlay.saveNow(false); return; }
      }
      const st = await apiPost('/api/playlog/start', {
        clientId: CLIENT.id(), name: CLIENT.getName() || '', level, game: GAME_ID,
        periodKey: resumePeriodKey || ((window.Period && Period.modeOf(level)) ? Period.key(level) : ''), puzzleKey: (window.Mastery ? Mastery.puzzleKeyOf(puzzle) : ''),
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
        const st = await apiPost('/api/playlog/start', { clientId: identity.clientId, name: identity.name, level, game: GAME_ID, periodKey: resumePeriodKey || ((window.Period && Period.modeOf(level)) ? Period.key(level) : ''), puzzleKey: (window.Mastery ? Mastery.puzzleKeyOf(puzzle) : '') });
        if (st && st.ok) sessionId = st.id;
      }
      if (sessionId) {
        await apiPost('/api/playlog/complete', { id: sessionId, time: elapsed, mistakes, name: identity.name, clientId: identity.clientId, puzzleKey: (window.Mastery ? Mastery.puzzleKeyOf(puzzle) : '') });
      }
      return identity;
    }

    async function win() {
      finished = true; stopTimer();
      elapsed = Math.max(0, Math.floor((Date.now() - resumeStartTs) / 1000));
      if (window.ResumePlay) ResumePlay.clearCurrent();
      recordGame(level, elapsed, mistakes, true);
      // 统一祝贺条（不再弹覆盖式弹窗）
      if (global.WinBar) {
        WinBar.show(boardEl.parentNode, {
          time: elapsed, mistakes, level,
          onAgain: () => newGame(level, false, { forceNew: true }),
          onHome: () => { WinBar.clear(boardEl.parentNode); showLobby(); },
        });
      }
      /* 同上 */
      // 通关瞬间先刷一次榜单，保证数据即时更新；提交成功后再刷一次并入新纪录。
      renderRank(currentRankTab, $('rank-list'));
      renderRank(currentRankTab, $('lobby-rank-list'));
      finishRecording().then(() => {
        updateScoreTotal();
        renderRank(currentRankTab, $('rank-list'));
        renderRank(currentRankTab, $('lobby-rank-list'));
        const pm = $('playlog-mount'); if (pm && window.Playlog) Playlog.render(pm, GAME_ID);
      });
    }

    // keepPuzzle=true：「重来一遍」——沿用同一道题，只清空填写 / 计时 / 撤销 / 提示次数
    async function newGame(lv, keepPuzzle, resumeOpts) {
      resumeOpts = resumeOpts || {};
      if (lv) level = lv;
      if (global.Period) Period.sync(level);
      const tok = ++newGameToken, waitLevel = level;
      let decision = { action: 'fresh', periodKey: (global.Period && Period.modeOf(level)) ? Period.key(level) : '' };
      if (window.ResumePlay) {
        decision = await ResumePlay.decide({
          game: GAME_ID, level, periodKey: decision.periodKey,
          forceNew: !!resumeOpts.forceNew, explicitPeriod: !!resumeOpts.explicitPeriod,
          freshOnly: !!resumeOpts.freshOnly, restart: !!resumeOpts.restart,
        });
        if (tok !== newGameToken || level !== waitLevel) return;
      }
      resumeRec = decision.action === 'restore' ? decision.record : null;
      resumePeriodKey = decision.periodKey || '';
      if (resumePeriodKey && global.Period && Period.setKey) Period.setKey(resumePeriodKey);
      if (global.WinBar && boardEl.parentNode) WinBar.clear(boardEl.parentNode);
      const cl = $('current-level'); if (cl) cl.textContent = level;
      let res = null;
      if (resumeRec && resumeRec.puzzle) {
        res = { puzzle: resumeRec.puzzle.puzzle, solution: resumeRec.puzzle.solution,
                ctx: GE.buildCtx(), sharedBoxes: resumeRec.puzzle.sharedBoxes || [],
                clues: resumeRec.puzzle.puzzle.filter(v => v !== 0).length };
      } else if (!keepPuzzle) {
        const pk = (global.Period && Period.modeOf(level)) ? Period.key(level) : '';
        try {
          const gen = () => GE.generate(level);
          res = (pk && global.Seed) ? global.Seed.run(GAME_ID + '|' + level + '|' + pk, gen) : gen();
        } catch (e) { console.error('[九联数独] 引擎报错', e); return; }
        if (!res || !res.puzzle) return;
      }
      if (!keepPuzzle) {
        puzzle = res.puzzle; solution = res.solution; ctx = res.ctx;
        sharedBoxesData = res.sharedBoxes || [];
      }
      sharedSet = new Set(); sharedBoxesData.forEach(b => b.cells.forEach(ci => sharedSet.add(ci)));
      const ci = $('clue-info'); if (ci) ci.textContent = '提示 ' + ((res && res.clues) || puzzle.filter(v => v !== 0).length) + ' / 441';
      board = puzzle.slice(); given = puzzle.map(v => v !== 0); hintFlag = puzzle.map(() => false);
      notes = puzzle.map(() => new Set());
      selected = -1; finished = false; mistakes = 0; hintsLeft = 3; history = []; errorCells.clear();
      resumeStartTs = resumeRec ? resumeRec.startTs : Date.now();
      elapsed = Math.max(0, Math.floor((Date.now() - resumeStartTs) / 1000));
      if (resumeRec && resumeRec.state) {
        const st = resumeRec.state;
        if (Array.isArray(st.board) && st.board.length === TOTAL) board = st.board.slice();
        if (Array.isArray(st.given) && st.given.length === TOTAL) given = st.given.slice();
        if (Array.isArray(st.hintFlag) && st.hintFlag.length === TOTAL) hintFlag = st.hintFlag.slice();
        if (Array.isArray(st.notes) && st.notes.length === TOTAL) notes = st.notes.map(a => new Set(a || []));
        mistakes = resumeRec.mistakes || 0;
      }
      if (window.CheckLimit) window.CheckLimit.reset();   // 新局：检查次数回到 2
      const ov = $('overlay'); if (ov) ov.classList.remove('show');
      const hb = $('btn-hint'); if (hb) { hb.disabled = false; const hl = hb.querySelector('.hint-left'); if (hl) hl.textContent = '(3)'; }
      buildBoard(); renderAll();
      stopTimer(); const te = $('timer'); if (te) te.textContent = window.ResumePlay ? ResumePlay.fmtElapsed(elapsed) : '00:00';
      startTimer();
      if (resumeRec && window.ResumePlay) ResumePlay.toast('已恢复未完成对局，已用时 ' + ResumePlay.fmtElapsed(elapsed) + '（含离线）');
      if (window.ResumePlay) {
        ResumePlay.setContext({
          game: GAME_ID, level, periodKey: resumePeriodKey, startTs: resumeStartTs,
          checksUsed: resumeRec ? resumeRec.checksUsed : 0,
          hintsUsed: resumeRec ? resumeRec.hintsUsed : 0,
          serialize: () => finished ? null : {
            puzzle: { puzzle: puzzle.slice(), solution: solution.slice(), sharedBoxes: sharedBoxesData },
            state: { board: board.slice(), given: given.slice(), hintFlag: hintFlag.slice(),
                     notes: notes.map(s => Array.from(s)) },
            puzzleKey: (window.Mastery ? Mastery.puzzleKeyOf(puzzle) : ''),
          },
          getSessionId: () => sessionId || '',
          getMistakes: () => mistakes,
          isFinished: () => finished,
          onAbandon: () => {
            if (global.Period && Period.modeOf(level) && Period.restore) Period.restore();
            newGame(level, false, { freshOnly: true });
          },
        });
      }
      const titleEls = document.querySelectorAll('.lobby-title, .title-row h1');
      titleEls.forEach(t => { if (t) t.textContent = '九联数独'; });
      const sub = $('lobby-sub'); if (sub) sub.textContent = '9 张标准 9×9 数独以 3×3 拼接、相邻共享边界宫，整盘 21×21=441 格。每张子盘各自满足行/列/宫 1-9 不重复，标红宫为重复宫被两盘共用。';
      startPlaylog(); // 记录本局游玩日志（开始时间 / 难度），通关时补全
      // 题目入库：登记全局唯一题目 ID（供后续按 ID 重玩 / 收费回放）
      if (window.PuzzleBank) PuzzleBank.register(GAME_ID, level, { puzzle, solution, sharedBoxes: sharedBoxesData });
      // 难度切换后立即同步「最快榜单」到当前难度
      renderRank(currentRankTab, $('rank-list'));
      renderRank(currentRankTab, $('lobby-rank-list'));
    }

    // 身份展示（昵称来自本地 CLIENT；登录/注册统一走 Auth 全局模块）
    function updateProfileUI() {
      const name = CLIENT.getName();
      const g = $('lp-guest'), u = $('lp-user'), n = $('lp-name');
      if (name) { if (g) g.style.display = 'none'; if (u) u.style.display = 'flex'; if (n) n.textContent = name; }
      else { if (g) g.style.display = 'flex'; if (u) u.style.display = 'none'; if (n) n.textContent = '--'; }
    }

    // 设置弹窗
    function applyToggleVisual(id, key) { const t = $(id); if (!t) return; t.classList.toggle('off', !settings[key]); t.setAttribute('aria-pressed', settings[key] ? 'true' : 'false'); }
    function bindToggle(id, key) { const t = $(id); if (!t) return; t.addEventListener('click', () => { settings[key] = !settings[key]; applyToggleVisual(id, key); updateHighlights(); if (key === 'auto' && !settings[key]) { for (let i = 0; i < TOTAL; i++) cellEls[i]?.classList.remove('error'); updateStats(); } }); }

    function setup() {
      setupPills();
      // 挑战模式（每日/每周/每月数独）：以对应难度直接开局
      document.querySelectorAll('#lobby-challenge .lobby-chal').forEach(c => c.addEventListener('click', () => {
        const lv = c.dataset.level;
        level = lv; syncLevelActive(); startLevel(lv);
      }));
      const bs = $('btn-start-game');
      if (bs) bs.addEventListener('click', () => { startLevel(level); });
      const bl = $('btn-back-lobby'), bc = $('btn-change-diff'), bt = $('btn-to-lobby');
      if (bl) bl.addEventListener('click', showLobby);
      if (bc) bc.addEventListener('click', showLobby);
      if (bt) bt.addEventListener('click', () => { const o = $('overlay'); if (o) o.classList.remove('show'); setTimeout(showLobby, 200); });
      const bh = $('btn-hint'), bu = $('btn-undo'), be = $('btn-erase'), bck = $('btn-check');
      if (bh) bh.addEventListener('click', hint);
      if (bu) bu.addEventListener('click', undo);
      if (be) be.addEventListener('click', erase);
      if (bck) bck.addEventListener('click', checkAll);
      const bn = $('btn-new'); if (bn) bn.addEventListener('click', () => newGame(level, false, { forceNew: true }));
      const ba = $('btn-again'); if (ba) ba.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); const o = $('overlay'); if (o) o.classList.remove('show'); requestAnimationFrame(() => newGame(level, false, { forceNew: true })); });
      const ov = $('overlay'); if (ov) ov.addEventListener('click', function (e) { if (e.target === ov && finished) ov.classList.remove('show'); });
      bindToggle('tg-same', 'same'); bindToggle('tg-peer', 'peer'); bindToggle('tg-auto', 'auto');
      applyToggleVisual('tg-same', 'same'); applyToggleVisual('tg-peer', 'peer'); applyToggleVisual('tg-auto', 'auto');
      const nt = $('tg-notes'); if (nt) nt.addEventListener('click', () => setNotesMode(!notesMode));
      setNotesMode(false);
      const sp = $('settings-pop'), bset = $('btn-settings'), spc = $('sp-close'), spb = $('settings-backdrop');
      function openSettings() { sp?.classList.add('show'); } function closeSettings() { sp?.classList.remove('show'); }
      bset?.addEventListener('click', openSettings); spc?.addEventListener('click', closeSettings); spb?.addEventListener('click', closeSettings);
      document.querySelectorAll('.rank-tab').forEach(tab => tab.addEventListener('click', () => {
        document.querySelectorAll('.rank-tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active'); currentRankTab = tab.dataset.tab;
        const target = tab.closest('#lobby-rank-tabs') ? $('lobby-rank-list') : $('rank-list');
        renderRank(currentRankTab, target);
      }));
      const blg = $('btn-login'), bsw = $('btn-switch');
      blg?.addEventListener('click', () => { Auth.open().then(updateProfileUI).catch(() => {}); });
      bsw?.addEventListener('click', () => { Auth.logout(); Auth.open().then(updateProfileUI).catch(() => {}); });
      document.addEventListener('keydown', function kd(e) {
        const _t = e.target; if (_t && (_t.tagName === 'INPUT' || _t.tagName === 'TEXTAREA' || _t.tagName === 'SELECT' || _t.isContentEditable)) return; // 输入框聚焦时不拦截数字/空格/退格（注册弹窗）
        if (e.key === 'Escape') { const sp2 = $('settings-pop'); if (sp2?.classList.contains('show')) closeSettings(); }
        // Ctrl/Cmd + Z：撤销（与「撤销」按钮等价，最多 10 步）
        if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); undo(); return; }
        const o = $('overlay'); if (o && o.classList.contains('show')) return;
        if (!gameStarted || finished) return;
        if (e.key >= '1' && e.key <= '9') { inputNumber(+e.key); e.preventDefault(); return; }
        if (e.code === 'Space' || e.key === ' ' || e.key === 'Spacebar') { setNotesMode(!notesMode); e.preventDefault(); return; }
        if (e.key === 'Backspace' || e.key === 'Delete') { erase(); e.preventDefault(); return; }
        if (selected < 0) return;
        const r = Math.floor(selected / N), c = selected % N;
        if (e.key === 'ArrowUp') { selectCell((r - 1) * N + c); e.preventDefault(); }
        if (e.key === 'ArrowDown') { selectCell((r + 1) * N + c); e.preventDefault(); }
        if (e.key === 'ArrowLeft') { selectCell(r * N + c - 1); e.preventDefault(); }
        if (e.key === 'ArrowRight') { selectCell(r * N + c + 1); e.preventDefault(); }
      });
      const bsh = $('btn-share'); if (bsh) bsh.addEventListener('click', async () => { try { await navigator.clipboard.writeText(window.location.href); const old = bsh.textContent; bsh.textContent = '已复制链接'; setTimeout(() => (bsh.textContent = old), 1500); } catch {} });
      updateProfileUI();
      // 游客也能直接玩，不再强制开局前登录；通关时再弹登录/注册
      // 页面载入自动以默认难度开局（棋盘完整显示即计时；点其他难度会重开新局）
      setTimeout(() => { if (!gameStarted) { showPlayState(); newGame(level); } }, 300);
      updateScoreTotal();
      apiGet('/api/me?clientId=' + encodeURIComponent(CLIENT.id())).then(me => { if (me && me.ok && me.profile) updateScoreTotal(); });
    }
    setup();

    return { newGame, showLobby, showPlayState, setNotesMode, inputNumber };
  }

  global.GeniusController = { initGame };
  // 自包含启动（genius.html 无额外 page.js 调用方）
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => initGame());
    else initGame();
  }
})(typeof window !== 'undefined' ? window : globalThis);
