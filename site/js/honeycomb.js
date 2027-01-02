/* ===== 数谜 ShuMi — 蜂巢数独（独立引擎 + 控制器） =====
 * 棋盘：61 格正六边形蜂窝（9 行，每行 5-6-7-8-9-8-7-6-5 格，尖顶朝上）。
 * 规则：横向行、左斜列（↙）、右斜列（↘）三个方向各成一条「线」，
 *       每条线内的数字必须互不重复，且恰好是一组连续数字
 *       （不一定从 1 开始，如 5 格线可以是 3,4,5,6,7 的任意排列）。
 * 引擎：随机回溯生成完整盘 → 按提示数挖空（解数唯一）→ 各难度档位。
 * 本文件可在 Node 中加载（引擎部分），控制器只在浏览器激活。
 */
(function (global) {
  'use strict';

  /* ================= 引擎 ================= */

  // 几何：行 i=0..8，长度 9-|i-4|；行内格 j
  const ROWLEN = [5, 6, 7, 8, 9, 8, 7, 6, 5];
  const ROWSTART = (function () { let s = 0; return ROWLEN.map(l => { const t = s; s += l; return t; }); })();
  const N = 61;
  const ROW_DY = 0.8660254037844386; // 行距（以六边形宽度为单位）
  // 格中心（单位坐标：六边形宽度 = 1）
  const CELLS = [];
  for (let i = 0; i < 9; i++) for (let j = 0; j < ROWLEN[i]; j++) {
    CELLS.push({ i, j, cx: Math.abs(i - 4) * 0.5 + j, cy: i * ROW_DY });
  }

  // 邻接：六边形 6 邻居（中心距恰为 1 个单位）
  const NEI = Array.from({ length: N }, () => []);
  for (let a = 0; a < N; a++) for (let b = a + 1; b < N; b++) {
    const dx = CELLS[a].cx - CELLS[b].cx, dy = CELLS[a].cy - CELLS[b].cy;
    if (Math.abs(dx * dx + dy * dy - 1) < 1e-9) { NEI[a].push(b); NEI[b].push(a); }
  }

  // 三组线：横行 / 右斜列(↘) / 左斜列(↙)。每轴 9 条，长度 5-9-5。
  const AXES = [
    { step: [1, 0] },                          // 横向
    { step: [0.5, ROW_DY] },                   // 右斜（↘）
    { step: [-0.5, ROW_DY] },                  // 左斜（↙）
  ];
  const LINES = [];        // line -> cell indices
  const cellLines = Array.from({ length: N }, () => []); // cell -> 3 条线索引
  const lineLen = [];
  for (const axis of AXES) {
    const hasNb = (idx, dir) => NEI[idx].some(o => {
      const dx = CELLS[o].cx - CELLS[idx].cx, dy = CELLS[o].cy - CELLS[idx].cy;
      return Math.abs(dx - dir[0]) < 1e-9 && Math.abs(dy - dir[1]) < 1e-9;
    });
    const neg = [-axis.step[0], -axis.step[1]];
    for (let s = 0; s < N; s++) {
      if (hasNb(s, neg)) continue;   // 线首：反方向没有邻居
      const line = [];
      let cur = s;
      while (cur !== -1) { line.push(cur); cellLines[cur].push(LINES.length); cur = NEI[cur].find(o => { const dx = CELLS[o].cx - CELLS[cur].cx, dy = CELLS[o].cy - CELLS[cur].cy; return Math.abs(dx - axis.step[0]) < 1e-9 && Math.abs(dy - axis.step[1]) < 1e-9; }) ?? -1; }
      lineLen.push(line.length);
      LINES.push(line);
    }
  }

  // 盘面校验：全部填满且每条线 = 一组连续、互不重复的数字
  function checkSolved(board) {
    for (let i = 0; i < N; i++) if (!board[i]) return false;
    for (const line of LINES) {
      const seen = new Set(); let mn = 10, mx = 0;
      for (const c of line) { const v = board[c]; if (seen.has(v)) return false; seen.add(v); if (v < mn) mn = v; if (v > mx) mx = v; }
      if (mx - mn !== line.length - 1) return false;
    }
    return true;
  }

  // —— 求解器（MRV + 连续性剪枝），生成与计数共用 ——
  // 线状态：used 位掩码 / 已用最小值 / 已用最大值
  function makeLineState() { return { mask: new Int32Array(LINES.length), mn: new Int8Array(LINES.length), mx: new Int8Array(LINES.length) }; }
  const BIT = (v) => 1 << v;

  /* 一条线的可行值掩码（快路径）：
     已用集合 U 必须落在某个窗口 [k, k+len-1] 内且 k∈[1,10-len]，
     可行窗口起点区间为 [lo,hi]，则全线上可填值 = 所有可行窗口的并集 [lo, hi+len-1] 去掉已用值。 */
  function lineMask(state, li) {
    if (!state.mask[li]) return 0x3FE;                 // 空线：1-9 都行
    const len = lineLen[li], mn = state.mn[li], mx = state.mx[li];
    const lo = Math.max(1, mx - len + 1), hi = Math.min(mn, 10 - len);
    if (lo > hi) return 0;                             // U 已无法塞进任何窗口
    let m = 0;
    const top = hi + len - 1;
    for (let v = lo; v <= top; v++) m |= BIT(v);
    return m & ~state.mask[li];
  }

  // 计算某格在当前状态下的候选掩码：三条线可行值的交集
  function candMask(state, idx) {
    let m = 0x3FE; // 位 1..9
    for (const li of cellLines[idx]) {
      m &= lineMask(state, li);
      if (m === 0) return 0;
    }
    return m;
  }

  function assign(state, idx, v, undo) {
    undo.push(idx, v);
    for (const li of cellLines[idx]) {
      state.mask[li] |= BIT(v);
      if (!state.mn[li]) { state.mn[li] = v; state.mx[li] = v; }
      else { if (v < state.mn[li]) state.mn[li] = v; if (v > state.mx[li]) state.mx[li] = v; }
    }
  }
  function unassign(state, idx, v) {
    // 重新计算该格所属线的 mn/mx（简单且安全）
    for (const li of cellLines[idx]) {
      state.mask[li] &= ~BIT(v);
      let mn = 0, mx = 0;
      for (const c of LINES[li]) { const w = state.board[c]; if (w) { if (!mn || w < mn) mn = w; if (w > mx) mx = w; } }
      state.mn[li] = mn; state.mx[li] = mx;
    }
  }

  // 与某格共享线条的所有格子（增量刷新用），模块初始化时预计算
  const TOUCH = Array.from({ length: N }, (_, idx) => {
    const s = new Set();
    for (const li of cellLines[idx]) for (const c of LINES[li]) s.add(c);
    return [...s];
  });

  /* 填充优先级：长线优先。9 长线必须是 1-9 的排列（约束最强），先让它成形；
     短线窗口自由度大、传播弱，留到后面。MRV 平局时按此顺序决胜。 */
  const RANK = (function () {
    const rank = new Array(N).fill(0);
    const order = LINES.map((l, li) => ({ li, len: l.length }))
      .sort((a, b) => b.len - a.len);
    let r = 0;
    for (const { li } of order) for (const c of LINES[li]) if (!rank[c]) rank[c] = ++r;
    // 兜底：理论上每条线覆盖全盘
    for (let i = 0; i < N; i++) if (!rank[i]) rank[i] = ++r;
    return rank;
  })();

  // MRV 搜索（增量候选掩码）。rng=true 生成完整解；否则数解（上限 limit，预算耗尽返回 -1）
  function search(board, state, opts) {
    const rng = opts.rng, limit = opts.limit || 1;
    let nodes = opts.nodeBudget || 200000;
    let solutions = 0;
    const masks = new Int32Array(N);
    for (let i = 0; i < N; i++) masks[i] = board[i] ? 0 : candMask(state, i);
    const undoStack = [];

    /* 隐性唯一传播：对队列中的每条线，
     *  - 计算可行窗口起点区间 [lo,hi]，所有窗口的交集为 [hi, lo+len-1]；
     *  - 交集中的未用值「必须」出现在本线：若只有一个空格可放 → 强制填入并入队其线；
     *    若没有空格可放 → 死路。
     * 强制落子记录在 propStack 供回溯撤销。返回 false = 死路。 */
    function propagate(queue, propStack) {
      let qi = 0;
      while (qi < queue.length) {
        const li = queue[qi++];
        const len = lineLen[li];
        const mn = state.mn[li], mx = state.mx[li];
        if (!mn) continue;                               // 空线：没有必含值
        const lo = Math.max(1, mx - len + 1), hi = Math.min(mn, 10 - len);
        if (lo > hi) return false;                       // 已用值塞不进任何窗口
        const mustLo = hi, mustHi = lo + len - 1;
        for (let v = mustLo; v <= mustHi; v++) {
          const bit = BIT(v);
          if (state.mask[li] & bit) continue;            // 已填
          let only = -1, cnt = 0;
          for (const c of LINES[li]) {
            if (board[c]) continue;
            if (masks[c] & bit) { cnt++; only = c; if (cnt > 1) break; }
          }
          if (cnt === 0) return false;                   // 必含值无处可放
          if (cnt === 1) {
            board[only] = v;
            assign(state, only, v, []);
            propStack.push(only, v);
            for (const c2 of TOUCH[only]) {
              if (!board[c2]) { masks[c2] = candMask(state, c2); if (masks[c2] === 0) return false; }
            }
            for (const lj of cellLines[only]) if (queue.indexOf(lj) < 0) queue.push(lj);
          }
        }
      }
      return true;
    }

    function rec() {
      if (--nodes < 0) throw { budget: true };
      // MRV：挑候选最少的空格（候选为 1 即传播）
      let best = -1, bestM = 0, bestC = 10, bestRank = 1e9;
      for (let i = 0; i < N; i++) {
        if (board[i]) continue;
        const m = masks[i];
        if (m === 0) return false;                 // 死路
        const c = POPCNT(m);
        // 候选最少优先；候选数相同时按「长线优先」的静态优先级决胜
        if (c < bestC || (c === bestC && RANK[i] < bestRank)) { bestC = c; best = i; bestM = m; bestRank = RANK[i]; if (c === 1) break; }
      }
      if (best === -1) {                           // 无空格 → 找到一解
        solutions++;
        if (solutions === 1 && opts.onSolution) opts.onSolution(board.slice());
        return solutions >= limit;
      }
      const vals = [];
      for (let v = 1; v <= 9; v++) if (bestM & BIT(v)) vals.push(v);
      if (rng) for (let k = vals.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); const t = vals[k]; vals[k] = vals[j]; vals[j] = t; }
      for (const v of vals) {
        board[best] = v; state.board = board;
        assign(state, best, v, undoStack);
        // 增量刷新受影响格候选；出现 0 候选直接判死
        let dead = false;
        const touch = TOUCH[best];
        for (let t = 0; t < touch.length; t++) {
          const c = touch[t];
          if (!board[c]) { masks[c] = candMask(state, c); if (masks[c] === 0) { dead = true; break; } }
        }
        // 隐性唯一传播：某值在一条线的「必含窗口交集」里只能落在一格 → 强制
        const propStack = [];
        if (!dead) dead = !propagate(cellLines[best].slice(), propStack);
        let stop = false;
        if (!dead) stop = rec();
        // 恢复（先撤传播，再撤本格）
        for (let p = propStack.length - 2; p >= 0; p -= 2) {
          const c = propStack[p], pv = propStack[p + 1];
          board[c] = 0; unassign(state, c, pv);
          for (const c2 of TOUCH[c]) if (!board[c2]) masks[c2] = candMask(state, c2);
        }
        board[best] = 0; unassign(state, best, v); undoStack.length -= 2;
        for (let t = 0; t < touch.length; t++) {
          const c = touch[t];
          if (!board[c]) masks[c] = candMask(state, c);
        }
        if (stop) return true;
      }
      return false;
    }
    state.board = board;
    try { rec(); } catch (e) { if (e && e.budget) return opts.rng ? null : -1; throw e; }
    return opts.rng ? (solutions > 0 ? board : null) : solutions;
  }

  const POPCNT = (m) => { let c = 0; while (m) { m &= m - 1; c++; } return c; };

  /* ============ 完整解生成：逐格 MRV + 隐性唯一传播 + 快速重启 ============
   * 单次尝试固定 3 万节点（实测单节点成功率 ≈0.4、每节点成功率最高），
   * 失败立即换随机种子重来；3 秒硬时限兜底，仍失败则退回内置种子盘
   * （配合数字取补 v→10-v 保证至少两种形态），保证游戏永不卡死。 */
  const FALLBACK = [7,6,5,4,8,5,8,4,3,6,7,4,3,1,2,7,5,6,6,5,2,9,3,8,7,4,3,7,6,8,4,1,2,9,5,4,3,7,1,2,5,6,8,7,5,9,6,3,8,4,6,2,3,4,5,7,5,4,8,7,6];
  function genSolution(maxAttempts) {
    for (let attempt = 0; attempt < (maxAttempts || 25); attempt++) {
      let captured = null;
      const board = new Array(N).fill(0);
      search(board, makeLineState(), {
        rng: true, nodeBudget: 30000,
        onSolution: (b) => { if (!captured) captured = b; },
      });
      if (captured) return captured;
    }
    // 兜底：内置种子盘或其数字取补
    const fb = FALLBACK.slice();
    if (Math.random() < 0.5) for (let i = 0; i < N; i++) fb[i] = 10 - fb[i];
    return fb;
  }

  // 解数（限 2 判唯一）；预算耗尽返回 -1
  function countSolutions(puzzle, nodeBudget) {
    const board = puzzle.slice();
    const state = makeLineState();
    for (let i = 0; i < N; i++) if (board[i]) { assign(state, i, board[i], []); }
    return search(board, state, { limit: 2, nodeBudget: nodeBudget || 200000 });
  }

  /* 难度 = 保留的提示数（61 格蜂窝盘）。可挖到的下限与线的「连续」约束强度有关，
     这里给出目标值：预算内达不到就返回本次挖到的最少提示结果。 */
  const CLUES = {
    '简单': 42, '中等': 38, '困难': 30,
    '残酷': 24, '地狱': 18,
    '每日数独': 28, '每周数独': 25, '每月数独': 22,
  };

  function generate(level, opt) {
    opt = opt || {};
    const target = opt.clues || CLUES[level] || 42;
    const maxAttempts = opt.maxAttempts || 8; // 确定性尝试数预算，不用墙钟
    let best = null;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const sol = genSolution();
      if (!sol) break;
      const puzzle = sol.slice();
      let clues = N;
      const order = shuffle([...Array(N).keys()]);
      for (const p of order) {
        if (clues <= target) break;
          const bak = puzzle[p]; puzzle[p] = 0;
        const c = countSolutions(puzzle, 150000);
        if (c !== 1) puzzle[p] = bak; else clues--;
      }
      if (!best || clues < best.clues) best = { puzzle, solution: sol, clues, target };
      if (best.clues <= target) break;
    }
    return best;
  }

  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; }

  const HoneyEngine = { N, ROWLEN, ROWSTART, CELLS, NEI, LINES, cellLines, lineLen, genSolution, countSolutions, checkSolved, generate, CLUES,
    __internals: { candMask, lineMask, BIT, makeLineState, assign, unassign, POPCNT, search } };

  /* ================= 浏览器控制器 ================= */
  function initController() {
    if (typeof document === 'undefined' || !document.getElementById('board')) return null;
    const $ = (id) => document.getElementById(id);
    const boardEl = $('board');

    // —— SVG 几何 ——
    const W = 60, R = W / Math.sqrt(3), VSPACE = 1.5 * R; // 尖顶六边形
    const VB_W = 540, VB_H = Math.round(VSPACE * 8 + 2 * R);
    const center = (idx) => {
      const { i, j } = CELLS[idx];
      return { x: 30 + Math.abs(i - 4) * 30 + j * W, y: R + i * VSPACE };
    };
    function hexPoints(x, y) {
      const pts = [];
      for (let k = 0; k < 6; k++) {
        const a = Math.PI / 180 * (60 * k - 90);
        pts.push((x + R * Math.cos(a)).toFixed(2) + ',' + (y + R * Math.sin(a)).toFixed(2));
      }
      return pts.join(' ');
    }

    // —— 状态 ——
    let level = '简单';
    let puzzle = [], solution = [], board = [], given = [], hintFlag = [], notes = [];
    let selected = -1;
    let settings = { same: true, peer: true, auto: false };
    let errorCells = new Set();
    const UNDO_LIMIT = 10;   // 撤销栈上限：最多可连续撤销 10 步
    let history = [], finished = false, hintsLeft = 3, mistakes = 0, elapsed = 0, timerId = null;
    let resumeStartTs = 0, resumePeriodKey = '', resumeRec = null, newGameToken = 0; // 断点续玩
    let notesMode = false, gameStarted = false, currentRankTab = 'day';
    let cellEls = [], numEls = [], noteEls = [];

    const CLIENT = (() => {
      let id = localStorage.getItem('shumi_client_id');
      if (!id) { id = (crypto.randomUUID && crypto.randomUUID()) || ('c' + Date.now() + Math.random().toString(16).slice(2)); localStorage.setItem('shumi_client_id', id); }
      let name = localStorage.getItem('shumi_player_name') || '';
      return { id: () => id, getName: () => name, setName: (n) => { name = (n || '').trim().slice(0, 16); localStorage.setItem('shumi_player_name', name); } };
    })();

    async function apiGet(path) { try { const r = await fetch(path); return r.ok ? await r.json() : null; } catch { return null; } }
    async function apiPost(path, body) { try { const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return r.ok ? await r.json() : null; } catch { return null; } }

    const LS_KEY = 'shumi_honeycomb_stats';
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
    function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

    let serverCompletedGames = 0;
    async function updateCompleted() {
      const me = await apiGet('/api/me?clientId=' + encodeURIComponent(CLIENT.id()));
      serverCompletedGames = (me && me.ok && me.profile) ? (me.profile.completedGames || 0) : 0;
      const se = $('score-total'), ls = $('ls-score');
      if (se) se.textContent = serverCompletedGames; if (ls) ls.textContent = serverCompletedGames;
    }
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
      updateCompleted();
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
      // 补 game 过滤（此前连 game 都没带，会把其他游戏的纪录混进来）+ 按当前难度过滤
      const _pk = resumePeriodKey || ((window.Period && Period.modeOf(level)) ? Period.key(level) : '');
      const data = await apiGet(`/api/board?period=${tab || 'day'}&game=honeycomb&level=${encodeURIComponent(level)}&clientId=${encodeURIComponent(CLIENT.id())}` + (_pk ? `&periodKey=${encodeURIComponent(_pk)}` : ''));
      if (!data || !data.board || rankTokens.get(el) !== tk) return;
      const list = data.board.slice(0, 10);
      if (!list.length) { el.innerHTML = `<div style="font-size:12px;color:var(--text-3);text-align:center;padding:20px 0">「${escapeHtml(level)}」还没有人上榜，来当第一名！</div>`; return; }
      el.innerHTML = list.map((r, i) => {
        const posClass = i === 0 ? 'gold' : i === 1 ? 'silver' : i === 2 ? 'bronze' : 'norm';
        const meTag = r.isMe ? '<span style="font-size:10px;color:var(--accent);margin-left:4px">(你)</span>' : '';
        return `<div class="rank-entry"><span class="rank-pos ${posClass}">${i + 1}</span><div class="rank-info"><span class="rank-name">${escapeHtml(r.name)}${meTag}</span><span class="rank-detail">${escapeHtml(r.level)} · ${fmtSec(r.time)}</span></div><span class="rank-score">${fmtSec(r.time)}</span></div>`;
      }).join('');
    }

    function showLobby() { stopTimer(); const lb = $('lobby'), pl = $('play-state'); if (lb) lb.style.display = ''; if (pl) pl.style.display = 'none'; gameStarted = false; syncLevelActive(); renderLobbyStats(); renderRank(currentRankTab, $('lobby-rank-list')); const pm = $('playlog-mount'); if (pm && window.Playlog) Playlog.render(pm, 'honeycomb'); const lm = window.Level && Level.ensureMount('lobby'); if (lm) Level.renderInto(lm, 'honeycomb'); } window.__SHUMI_LOBBY__ = showLobby;
    function showPlayState() { const lb = $('lobby'), pl = $('play-state'); if (lb) lb.style.display = 'none'; if (pl) pl.style.display = 'block'; gameStarted = true; }

    // —— 建棋盘（SVG 蜂窝） ——
    const SVGNS = 'http://www.w3.org/2000/svg';
    function svgEl(tag, attrs) { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; }

    function buildBoard() {
      boardEl.innerHTML = '';
      boardEl.classList.add('hex-board');
      const svg = svgEl('svg', { viewBox: `0 0 ${VB_W} ${VB_H}`, class: 'hex-svg' });
      const gCells = svgEl('g', {}), gNotes = svgEl('g', {}), gNums = svgEl('g', {});
      svg.appendChild(gCells); svg.appendChild(gNotes); svg.appendChild(gNums);
      cellEls = []; numEls = []; noteEls = [];
      for (let idx = 0; idx < N; idx++) {
        const { x, y } = center(idx);
        const poly = svgEl('polygon', { points: hexPoints(x, y), class: 'hex-cell', 'data-idx': idx });
        poly.addEventListener('click', () => selectCell(idx));
        gCells.appendChild(poly); cellEls.push(poly);
        // 笔记（3×3 小数字）
        const ng = svgEl('g', { class: 'hex-notes' });
        for (let n = 1; n <= 9; n++) {
          const col = (n - 1) % 3, row = Math.floor((n - 1) / 3);
          const t = svgEl('text', { x: x + (col - 1) * 14, y: y + (row - 1) * 12 + 3, 'font-size': 9, 'text-anchor': 'middle' });
          t.textContent = n; ng.appendChild(t);
        }
        gNotes.appendChild(ng); noteEls.push(ng);
        // 大数字
        const num = svgEl('text', { x: x, y: y, class: 'hex-num', 'text-anchor': 'middle', 'dominant-baseline': 'central' });
        gNums.appendChild(num); numEls.push(num);
      }
      boardEl.appendChild(svg);
    }

    function updateCell(i) {
      const poly = cellEls[i], num = numEls[i], nt = noteEls[i];
      if (!poly) return;
      poly.classList.remove('given', 'user', 'hint');
      num.classList.remove('given', 'user', 'hint', 'err');
      if (given[i]) { poly.classList.add('given'); num.classList.add('given'); }
      else if (board[i] !== 0) { poly.classList.add(hintFlag[i] ? 'hint' : 'user'); num.classList.add(hintFlag[i] ? 'hint' : 'user'); }
      if (errorCells.has(i)) num.classList.add('err');
      if (board[i] !== 0) { num.textContent = board[i]; nt.style.display = 'none'; }
      else {
        num.textContent = ''; nt.style.display = '';
        for (let n = 1; n <= 9; n++) nt.children[n - 1].style.visibility = notes[i].has(n) ? 'visible' : 'hidden';
      }
    }
    function renderAll() { for (let i = 0; i < N; i++) updateCell(i); renderPad(); updateHighlights(); updateStats(); }

    function renderPad() {
      const pad = $('pad'); if (!pad) return;
      if (!pad.children.length) for (let n = 1; n <= 9; n++) { const k = document.createElement('button'); k.className = 'num-key'; k.dataset.n = n; k.innerHTML = `<span class="d">${n}</span><span class="r">9</span>`; k.addEventListener('click', () => inputNumber(n)); pad.appendChild(k); }
      const counts = Array(10).fill(0);
      for (let i = 0; i < N; i++) if (board[i]) counts[board[i]]++;
      for (let n = 1; n <= 9; n++) { const k = pad.children[n - 1]; const rem = 9 - counts[n]; k.querySelector('.r').textContent = rem; k.classList.toggle('done', rem === 0); }
    }

    function updateHighlights() {
      for (let i = 0; i < N; i++) cellEls[i]?.classList.remove('sel', 'peer', 'same', 'nm-on');
      if (selected < 0) return;
      const sv = board[selected];
      if (settings.peer) {
        // 三条线上的所有格 = 同伴
        for (const li of cellLines[selected]) for (const c of LINES[li]) { if (c !== selected) cellEls[c]?.classList.add('peer'); }
      }
      if (settings.same && sv !== 0) {
        for (let i = 0; i < N; i++) if (i !== selected && board[i] === sv) cellEls[i]?.classList.add('same');
      }
      const selEl = cellEls[selected];
      if (selEl) {
        selEl.classList.add('sel');
        // 选中格置顶：六边形共用边，后绘制的会盖住前面的边框，导致选中框缺边
        if (selEl.parentNode) selEl.parentNode.appendChild(selEl);
      }
      if (notesMode) selEl?.classList.add('nm-on');
    }

    function updateStats() {
      errorCells.clear();
      for (let i = 0; i < N; i++) { if (!given[i] && board[i] !== 0 && board[i] !== solution[i] && !hintFlag[i]) { errorCells.add(i); if (settings.auto) numEls[i]?.classList.add('err'); } }
      mistakes = errorCells.size;
      const ee = $('errors'); if (ee) ee.textContent = mistakes;
      let filled = 0; for (let i = 0; i < N; i++) if (board[i]) filled++;
      const pct = Math.round(filled / N * 100);
      const pe = $('progress-pct'), pf = $('progress-fill');
      if (pe) pe.textContent = pct + '%'; if (pf) pf.style.width = pct + '%';
      /* 本局用时显示由 game-shell 自主时钟驱动 */
      if (filled === N && mistakes === 0 && !finished) win();
    }

    function selectCell(i) { if (finished) return; selected = i; updateHighlights(); }
    function clearPeerNotes(idx, n) {
      for (const li of cellLines[idx]) for (const c of LINES[li]) {
        if (c !== idx && notes[c].has(n)) { notes[c].delete(n); updateCell(c); }
      }
    }
    function setNotesMode(on) {
      notesMode = on;
      const tg = $('tg-notes'); if (!tg) return;
      tg.classList.toggle('on', notesMode); tg.classList.toggle('off', !notesMode);
      tg.setAttribute('aria-pressed', notesMode ? 'true' : 'false');
      const lab = tg.querySelector('.tg-label'); if (lab) lab.textContent = notesMode ? '笔记模式：开' : '笔记模式：关';
      updateHighlights();
    }
    function snapshot() { history.push({ board: board.slice(), notes: notes.map(s => new Set(s)), given: given.slice(), hintFlag: hintFlag.slice() }); if (history.length > UNDO_LIMIT && !document.documentElement.classList.contains('is-pilot')) history.shift(); }
    function ensureTimerRunning() { if (!timerId) startTimer(); }

    function inputNumber(n) {
      if (selected < 0 || finished || given[selected]) return;
      const i = selected;
      ensureTimerRunning(); snapshot();
      if (notesMode) {
        if (board[i] !== 0) return;
        if (notes[i].has(n)) notes[i].delete(n); else notes[i].add(n);
        updateCell(i); renderPad(); updateHighlights(); updateStats();
        return;
      }
      const cur = board[i];
      if (cur === n) { board[i] = 0; notes[i].clear(); }          // 同数字再按 → 清除
      else { board[i] = n; notes[i].clear(); clearPeerNotes(i, n); } // 笔记关：按下数字一律落为确认数（覆盖已有候选/原确认）
      updateCell(i); renderPad(); updateHighlights(); updateStats();
    }
    function erase() { if (selected < 0 || finished || given[selected]) return; if (board[selected] === 0 && notes[selected].size === 0) return; ensureTimerRunning(); snapshot(); board[selected] = 0; notes[selected].clear(); updateCell(selected); renderPad(); updateHighlights(); updateStats(); }
    function hint() {
      if (finished || hintsLeft <= 0) return;
      const candidates = [];
      for (let i = 0; i < N; i++) if (!given[i] && board[i] !== solution[i]) candidates.push(i);
      if (!candidates.length) return;
      snapshot();
      const i = candidates[Math.floor(Math.random() * candidates.length)];
      board[i] = solution[i]; clearPeerNotes(i, solution[i]); given[i] = true; hintFlag[i] = true;
      if (selected === i) selected = -1;
      hintsLeft--;
      const hb = $('btn-hint'); if (hb) { if (hintsLeft === 0) hb.disabled = true; const hl = hb.querySelector('.hint-left'); if (hl) hl.textContent = `(${hintsLeft})`; }
      updateCell(i); renderPad(); updateHighlights(); updateStats();
    }
    function undo() { if (!history.length || finished) return; const s = history.pop(); board = s.board; notes = s.notes; given = s.given; hintFlag = s.hintFlag; for (let i = 0; i < N; i++) updateCell(i); renderPad(); updateHighlights(); updateStats(); }
    function checkAll() { if (finished) return; if (window.CheckLimit && !window.CheckLimit.use()) return; for (let i = 0; i < N; i++) if (!given[i] && board[i] !== 0 && board[i] !== solution[i] && !hintFlag[i]) numEls[i]?.classList.add('err'); updateStats(); }
    function startTimer() { clearInterval(timerId); const paint = () => { elapsed = Math.max(0, Math.floor((Date.now() - resumeStartTs) / 1000)); const te = $('timer'); if (te) te.textContent = window.ResumePlay ? ResumePlay.fmtElapsed(elapsed) : elapsed; if (!finished) updateStats(); }; timerId = setInterval(paint, 1000); paint(); }
    function stopTimer() { clearInterval(timerId); timerId = null; }

    let sessionId = null;
    async function startPlaylog() {
      sessionId = null;
      if (resumeRec && window.ResumePlay) {
        sessionId = await ResumePlay.resumeSession(resumeRec) || null;
        if (sessionId) { ResumePlay.saveNow(false); return; }
      }
      const st = await apiPost('/api/playlog/start', { clientId: CLIENT.id(), name: CLIENT.getName() || '', level, game: 'honeycomb', periodKey: resumePeriodKey || ((window.Period && Period.modeOf(level)) ? Period.key(level) : ''), puzzleKey: (window.Mastery ? Mastery.puzzleKeyOf(puzzle) : '') });
      if (st && st.ok) sessionId = st.id;
      if (window.ResumePlay) ResumePlay.saveNow(false);
    }
    async function finishRecording() {
      let identity;
      if (CLIENT.getName()) identity = { name: CLIENT.getName(), clientId: CLIENT.id() };
      else {
        try { identity = await Auth.requireSession(); } catch { identity = null; }
        if (identity) { CLIENT.setName(identity.name); localStorage.setItem('shumi_logged_in', '1'); }
      }
      updateProfileUI();
      if (!identity) return null;
      if (!sessionId) {
        const st = await apiPost('/api/playlog/start', { clientId: identity.clientId, name: identity.name, level, game: 'honeycomb', periodKey: resumePeriodKey || ((window.Period && Period.modeOf(level)) ? Period.key(level) : ''), puzzleKey: (window.Mastery ? Mastery.puzzleKeyOf(puzzle) : '') });
        if (st && st.ok) sessionId = st.id;
      }
      if (sessionId) await apiPost('/api/playlog/complete', { id: sessionId, time: elapsed, mistakes, name: identity.name, clientId: identity.clientId, puzzleKey: (window.Mastery ? Mastery.puzzleKeyOf(puzzle) : '') });
      return identity;
    }

    async function win() {
      finished = true; stopTimer();
      elapsed = Math.max(0, Math.floor((Date.now() - resumeStartTs) / 1000));
      if (window.ResumePlay) ResumePlay.clearCurrent();
      recordGame(level, elapsed, mistakes, true);
      const wrap = document.querySelector('.board-wrap');
      if (wrap && window.WinBar) window.WinBar.show(wrap, { time: elapsed, mistakes, onAgain: () => newGame(level, false, { forceNew: true }), onHome: () => { location.href = 'variants.html'; }, homeLabel: '返回大厅' });
      // 通关瞬间先刷一次榜单，保证数据即时更新；提交成功后再刷一次并入新纪录。
      renderRank(currentRankTab, $('rank-list'));
      renderRank(currentRankTab, $('lobby-rank-list'));
      finishRecording().then(() => {
        updateCompleted(); renderRank(currentRankTab, $('rank-list')); renderRank(currentRankTab, $('lobby-rank-list'));
        const pm = $('playlog-mount'); if (pm && window.Playlog) Playlog.render(pm, 'honeycomb');
      });
    }

    // keepPuzzle=true：「重来一遍」沿用同一道题
    async function newGame(lv, keepPuzzle, resumeOpts) {
      resumeOpts = resumeOpts || {};
      if (lv) level = lv;
      if (window.Period) Period.sync(level);
      const tok = ++newGameToken, waitLevel = level;
      let decision = { action: 'fresh', periodKey: (window.Period && Period.modeOf(level)) ? Period.key(level) : '' };
      if (window.ResumePlay) {
        decision = await ResumePlay.decide({
          game: 'honeycomb', level, periodKey: decision.periodKey,
          forceNew: !!resumeOpts.forceNew, explicitPeriod: !!resumeOpts.explicitPeriod,
          freshOnly: !!resumeOpts.freshOnly, restart: !!resumeOpts.restart,
        });
        if (tok !== newGameToken || level !== waitLevel) return;
      }
      resumeRec = decision.action === 'restore' ? decision.record : null;
      resumePeriodKey = decision.periodKey || '';
      if (resumePeriodKey && window.Period && Period.setKey) Period.setKey(resumePeriodKey);
      const cl = $('current-level'); if (cl) cl.textContent = level;
      if (window.WinBar) WinBar.clear(document.querySelector('.board-wrap') || document.body);
      if (resumeRec && resumeRec.puzzle) {
        puzzle = resumeRec.puzzle.puzzle.slice();
        solution = resumeRec.puzzle.solution.slice();
        const ci = $('clue-info'); if (ci) ci.textContent = '提示 ' + puzzle.filter(v => v !== 0).length + ' / ' + N;
      } else if (!keepPuzzle) {
        let res = null;
        const pk = (window.Period && Period.modeOf(level)) ? Period.key(level) : '';
        try {
          const gen = () => HoneyEngine.generate(level);
          res = (pk && window.Seed) ? window.Seed.run('honeycomb|' + level + '|' + pk, gen) : gen();
        } catch (e) { console.error('[蜂巢数独] 引擎报错', e); return; }
        if (!res || !res.puzzle) return;
        puzzle = res.puzzle; solution = res.solution;
        const ci = $('clue-info'); if (ci) ci.textContent = `提示 ${res.clues} / ${N}`;
      }
      board = puzzle.slice(); given = puzzle.map(v => v !== 0); hintFlag = puzzle.map(() => false);
      notes = puzzle.map(() => new Set());
      selected = -1; finished = false; mistakes = 0; hintsLeft = 3; history = []; errorCells.clear();
      resumeStartTs = resumeRec ? resumeRec.startTs : Date.now();
      elapsed = Math.max(0, Math.floor((Date.now() - resumeStartTs) / 1000));
      if (resumeRec && resumeRec.state) {
        const st = resumeRec.state;
        if (Array.isArray(st.board) && st.board.length === N) board = st.board.slice();
        if (Array.isArray(st.given) && st.given.length === N) given = st.given.slice();
        if (Array.isArray(st.hintFlag) && st.hintFlag.length === N) hintFlag = st.hintFlag.slice();
        if (Array.isArray(st.notes) && st.notes.length === N) notes = st.notes.map(a => new Set(a || []));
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
          game: 'honeycomb', level, periodKey: resumePeriodKey, startTs: resumeStartTs,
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
      startPlaylog();
      // 难度切换后立即同步「最快榜单」到当前难度
      renderRank(currentRankTab, $('rank-list'));
      renderRank(currentRankTab, $('lobby-rank-list'));
    }

    // 开局：先把「生成中」渲染出去（挖空最多 1-3 秒），再同步生题
    function startLevel(lv) {
      const cl = $('current-level');
      if (cl) cl.textContent = '生成中…';
      requestAnimationFrame(() => setTimeout(() => { showPlayState(); newGame(lv); }, 20));
    }

    function updateProfileUI() {
      const name = CLIENT.getName();
      const g = $('lp-guest'), u = $('lp-user'), n = $('lp-name');
      if (name) { if (g) g.style.display = 'none'; if (u) u.style.display = 'flex'; if (n) n.textContent = name; }
      else { if (g) g.style.display = 'flex'; if (u) u.style.display = 'none'; if (n) n.textContent = '--'; }
    }

    // 键盘导航：左右 = 同行相邻格；上下 = 相邻行 x 最近的格
    const NAV = (function () {
      const nav = new Array(N).fill(-1);
      const idxOf = (i, j) => ROWSTART[i] + j;
      for (let i = 0; i < 9; i++) for (let j = 0; j < ROWLEN[i]; j++) {
        const id = idxOf(i, j);
        if (j > 0) nav[id * 4 + 2] = idxOf(i, j - 1);           // left
        if (j < ROWLEN[i] - 1) nav[id * 4 + 3] = idxOf(i, j + 1); // right
        for (const [di, slot] of [[-1, 0], [1, 1]]) {
          const ni = i + di;
          if (ni < 0 || ni > 8) continue;
          const myX = CELLS[id].cx;
          let bestJ = -1, bestD = 1e9;
          for (let jj = 0; jj < ROWLEN[ni]; jj++) {
            const nid = idxOf(ni, jj);
            const d = Math.abs(CELLS[nid].cx - myX);
            if (d < bestD) { bestD = d; bestJ = jj; }
          }
          nav[id * 4 + slot] = idxOf(ni, bestJ);
        }
      }
      return nav; // [up, down, left, right] 依次 idx*4+0..3
    })();

    function applyToggleVisual(id, key) { const t = $(id); if (!t) return; t.classList.toggle('off', !settings[key]); t.setAttribute('aria-pressed', settings[key] ? 'true' : 'false'); }
    function bindToggle(id, key) { const t = $(id); if (!t) return; t.addEventListener('click', () => { settings[key] = !settings[key]; applyToggleVisual(id, key); updateHighlights(); if (key === 'auto' && !settings[key]) { for (let i = 0; i < N; i++) numEls[i]?.classList.remove('err'); updateStats(); } }); }

    // 同步难度高亮：常规药丸与挑战卡片按当前 level 二选一高亮（修「点挑战但高亮停在简单」）
    function syncLevelActive() {
      document.querySelectorAll('.lobby-pill, .lobby-chal').forEach(p => p.classList.remove('active'));
      const sel = document.querySelector(`.lobby-pill[data-level="${level}"], .lobby-chal[data-level="${level}"]`);
      if (sel) sel.classList.add('active');
    }

    function setup() {
      const lp = $('lobby-pills');
      if (lp) lp.addEventListener('click', e => {
        const b = e.target.closest('.lobby-pill'); if (!b) return;
        level = b.dataset.level;
        syncLevelActive();
        startLevel(level);
      });
      // 挑战模式（每日/每周/每月数独）：以对应难度直接开局（蜂巢此前未接线，按钮无效）
      document.querySelectorAll('#lobby-challenge .lobby-chal').forEach(c => c.addEventListener('click', () => {
        const lv = c.dataset.level;
        level = lv; syncLevelActive(); startLevel(lv);
      }));
      const bs = $('btn-start-game');
      if (bs) bs.addEventListener('click', () => startLevel(level));
      const bl = $('btn-back-lobby'), bc = $('btn-change-diff'), bt = $('btn-to-lobby');
      if (bl) bl.addEventListener('click', () => { location.href = 'variants.html'; });
      if (bc) bc.addEventListener('click', showLobby);
      if (bt) bt.addEventListener('click', () => { const o = $('overlay'); if (o) o.classList.remove('show'); setTimeout(showLobby, 200); });
      const bh = $('btn-hint'), bu = $('btn-undo'), be = $('btn-erase'), bck = $('btn-check');
      if (bh) bh.addEventListener('click', hint);
      if (bu) bu.addEventListener('click', undo);
      if (be) be.addEventListener('click', erase);
      if (bck) bck.addEventListener('click', checkAll);
      const bn = $('btn-new'); if (bn) bn.addEventListener('click', () => newGame(level, false, { forceNew: true }));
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
        if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); undo(); return; }
        if (!gameStarted || finished) return;
        if (e.key >= '1' && e.key <= '9') { inputNumber(+e.key); e.preventDefault(); return; }
        if (e.code === 'Space' || e.key === ' ') { setNotesMode(!notesMode); e.preventDefault(); return; }
        if (e.key === 'Backspace' || e.key === 'Delete') { erase(); e.preventDefault(); return; }
        if (selected < 0) return;
        const go = { ArrowUp: 0, ArrowDown: 1, ArrowLeft: 2, ArrowRight: 3 }[e.key];
        if (go !== undefined) { const to = NAV[selected * 4 + go]; if (to >= 0) { selectCell(to); e.preventDefault(); } }
      });
      const bsh = $('btn-share'); if (bsh) bsh.addEventListener('click', async () => { try { await navigator.clipboard.writeText(window.location.href); const old = bsh.textContent; bsh.textContent = '已复制链接'; setTimeout(() => (bsh.textContent = old), 1500); } catch {} });
      updateProfileUI();
      setTimeout(() => { if (!gameStarted) { showPlayState(); newGame(level); } }, 300);
      apiGet('/api/me?clientId=' + encodeURIComponent(CLIENT.id())).then(me => { if (me && me.ok && me.profile) updateCompleted(); });
    }

    function restartSame() {
      if (window.WinBar) WinBar.clear(document.querySelector('.board-wrap') || document.body);
      if (!puzzle || !puzzle.length) { newGame(level, false, { forceNew: true }); return; }
      newGame(level, true, { forceNew: true, restart: true });
    }
    global.__SHUMI_RESTART__ = restartSame;
    global.__SHUMI_NEW_LEVEL__ = () => newGame(level, false, { explicitPeriod: true });
    global.__SHUMI_NEW_GAME__ = () => newGame(level, false, { forceNew: true });

    setup();
    return { newGame, restartSame, showLobby, showPlayState, setNotesMode, inputNumber };
  }

  global.HoneyEngine = HoneyEngine;
  global.HoneycombGame = { init: initController };

  // Node 测试支持
  if (typeof module !== 'undefined' && module.exports) module.exports = HoneyEngine;
})(typeof window !== 'undefined' ? window : globalThis);
