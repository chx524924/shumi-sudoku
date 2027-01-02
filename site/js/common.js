/* ===== 数谜 ShuMi — 变形数独共享交互控制器 =====
 * 从 sudoku.html 的 game.js 泛化而来，供所有变形页复用。
 * 用法：page.js 在 DOMContentLoaded 后：const ctl = Common.initGame(rule);
 * 依赖：variants-data.js, sudoku-variants.js, variants-render.js 已加载。
 * 约定：棋盘容器 <div id="board">，其余 DOM id 与 sudoku.html 一致。
 */
(function (global) {
  'use strict';

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function initGame(rule) {
    if (!rule) return null;
    const $ = (id) => document.getElementById(id);
    const boardEl = $('board');
    if (!boardEl) return null;

    // 状态
    let level = (rule.levels && rule.levels[0]) || '简单';
    let puzzle = [], solution = [], board = [], given = [], hintFlag = [], notes = [];
    let selected = -1;
    let settings = { same: true, peer: true, auto: false };
    let errorCells = new Set();
    const UNDO_LIMIT = 10;   // 撤销栈上限：最多可连续撤销 10 步
    let history = [], finished = false, hintsLeft = 3, checksLeft = 9999 /* 检查额度归服务端 assist-quota.js，本地不设限 */, mistakes = 0, elapsed = 0, timerId = null;
    let resumeStartTs = 0, resumePeriodKey = '', resumeRec = null; // 断点续玩
    let cellEls = [], gameStarted = false, notesMode = false;
    let currentRankTab = 'day';
    let gameExtra = {}; // 该局标记/提示/笼和
    let playRule = rule;  // 本局实际使用的规则（锯齿数独每局随机生成区域）
    let cageOf = null;    // 杀手数独：格 -> 笼索引（点击高亮用）

    // 玩家身份 + API（复用 Auth 统一身份）
    const CLIENT = (() => {
      let id = localStorage.getItem('shumi_client_id');
      if (!id) { id = (crypto.randomUUID && crypto.randomUUID()) || ('c' + Date.now() + Math.random().toString(16).slice(2)); localStorage.setItem('shumi_client_id', id); }
      let name = localStorage.getItem('shumi_player_name') || '';
      // id/name 每次读 localStorage：跨域认领身份（auth.js）后立即生效，不用旧缓存
      return { id: () => localStorage.getItem('shumi_client_id') || id, getName: () => localStorage.getItem('shumi_player_name') || '', setName: (n) => { name = (n || '').trim().slice(0, 16); localStorage.setItem('shumi_player_name', name); } };
    })();

    async function apiGet(path) { try { const r = await fetch(path); return r.ok ? await r.json() : null; } catch { return null; } }
    async function apiPost(path, body) { try { const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return r.ok ? await r.json() : null; } catch { return null; } }

    const LS_KEY = 'shumi_' + rule.id + '_stats';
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

    // 每个榜单容器独立令牌：避免 win() 时两个榜单并发加载互相作废（此前共用一个
    // rankToken，后发的请求会把先发的结果丢弃，导致通关后「最快榜单」不刷新）
    const rankTokens = new WeakMap();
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
      // 按当前游戏过滤：游戏页的「最快榜单」只显示本游戏的成绩（此前不带 game 参数，
      // 会把数织/温度计等其他游戏的纪录混进来，看起来「成绩不对」）
      // 分难度过滤：榜单只显示「本游戏 + 当前难度」的成绩（此前不带 level，各难度混在一榜）
      markRankLevel(el, level);
      // 每日/每周/每月：按所选期号出榜（历史题也有独立榜单）
      const pk = resumePeriodKey || ((window.Period && Period.modeOf(level)) ? Period.key(level) : '');
      const data = await apiGet(`/api/board?period=${tab || 'day'}&game=${encodeURIComponent(rule.id)}&level=${encodeURIComponent(level)}&clientId=${encodeURIComponent(CLIENT.id())}` + (pk ? `&periodKey=${encodeURIComponent(pk)}` : ''));
      if (!data || !data.board || rankTokens.get(el) !== tk) return;
      const list = data.board.slice(0, 10);
      if (!list.length) { el.innerHTML = `<div style="font-size:12px;color:var(--text-3);text-align:center;padding:20px 0">「${escapeHtml(level)}」还没有人上榜，来当第一名！</div>`; return; }
      el.innerHTML = list.map((r, i) => {
        const posClass = i === 0 ? 'gold' : i === 1 ? 'silver' : i === 2 ? 'bronze' : 'norm';
        const meTag = r.isMe ? '<span style="font-size:10px;color:var(--accent);margin-left:4px">(你)</span>' : '';
        return `<div class="rank-entry"><span class="rank-pos ${posClass}">${i + 1}</span><div class="rank-info"><span class="rank-name">${escapeHtml(r.name)}${meTag}</span><span class="rank-detail">${escapeHtml(r.level)} · ${fmtSec(r.time)}</span></div><span class="rank-score">${fmtSec(r.time)}</span></div>`;
      }).join('');
    }

    function showLobby() { stopTimer(); if (window.__variantOv) { window.__variantOv.remove(); window.__variantOv = null; } const lb = $('lobby'), pl = $('play-state'), ov = $('overlay'); if (lb) lb.style.display = ''; if (pl) pl.style.display = 'none'; if (ov) ov.classList.remove('show'); gameStarted = false; renderLobbyStats(); renderRank(currentRankTab, $('lobby-rank-list')); const pm = $('playlog-mount'); if (pm && window.Playlog) Playlog.render(pm, rule.id); const lm = window.Level && Level.ensureMount('lobby'); if (lm) Level.renderInto(lm, rule.id); } window.__SHUMI_LOBBY__ = showLobby;
    function showPlayState() { const lb = $('lobby'), pl = $('play-state'); if (lb) lb.style.display = 'none'; if (pl) pl.style.display = 'block'; gameStarted = true; }

    // 大厅难度 pills 渲染
    function setBodyVariant(type) {
      document.body.classList.forEach(c => { if (c.startsWith('variant-')) document.body.classList.remove(c); });
      document.body.classList.add('variant-' + type);
    }
    function renderLobbyPills() {
      const lp = $('lobby-pills'); if (!lp) return;
      const TAG = { '入门': '新手友好', '进阶': '新手友好', '精英': '进阶玩家', '大师': '进阶玩家' };
      const hasChal = !!$('lobby-challenge');
      const pillLevels = rule.levels.filter(lv => !(hasChal && /^(每日|每周|每月)/.test(lv)));
      lp.innerHTML = pillLevels.map((lv, i) => `<button class="lobby-pill ${i === 0 ? 'active' : ''}" data-level="${lv}">${lv}${TAG[lv] ? `<small class="lv-tag">${TAG[lv]}</small>` : ''}</button>`).join('');
      level = rule.levels[0];
    }
    // 难度归一化：挑战按钮带"数独"后缀（每日数独）→ 引擎用的无后缀（每日）
    function normalizeLevel(lv) { return lv ? lv.replace(/数独$/, '') : lv; }
    // 需要走本地题库的难度（对齐需求：困难/每日/周/月 用题库形式，避免实时生成卡 UI）
    function isBankedLevel(lv) { const n = normalizeLevel(lv); return n === '困难' || n === '入门' || n === '进阶' || n === '精英' || n === '大师' || n === '每日' || n === '每周' || n === '每月'; }

    function setupPills() {
      const lp = $('lobby-pills'); if (!lp) return;
      lp.addEventListener('click', e => {
        const b = e.target.closest('.lobby-pill'); if (!b) return;
        lp.querySelectorAll('.lobby-pill').forEach(p => p.classList.remove('active'));
        b.classList.add('active'); level = b.dataset.level;
        // 点击难度即开局：立即生成新棋盘并开始计时
        showPlayState(); newGame(level);
      });
    }

    // 挑战模式按钮（每日/周/月）：此前 #lobby-challenge 未绑定事件 → 点击无反应。此处绑定并归一化难度。
    function setupChallenge() {
      const ch = $('lobby-challenge'); if (!ch) return;
      ch.addEventListener('click', e => {
        const b = e.target.closest('.lobby-chal'); if (!b) return;
        const raw = b.dataset.level;
        const lv = normalizeLevel(raw);
        const lp = $('lobby-pills');
        // 难度按钮统一显示「每日数独/每周数独/每月数独」，比较时忽略「数独」后缀
        if (lp) lp.querySelectorAll('.lobby-pill').forEach(p => p.classList.toggle('active', normalizeLevel(p.dataset.level) === lv));
        showPlayState(); newGame(raw);
      });
    }

    // 建棋盘（9×9 基础格）
    function buildBoard() {
      boardEl.innerHTML = '';
      cellEls = [];
      for (let i = 0; i < 81; i++) {
        const r = Math.floor(i / 9), c = i % 9;
        const d = document.createElement('div');
        d.className = 'cell';
        // 锯齿数独没有标准数独的「宫」概念，不画代表宫的粗线条（行/列/锯齿区靠颜色区分）
        if (rule.type !== 'jigsaw') {
          if (c === 2 || c === 5) d.classList.add('br');
          if (r === 2 || r === 5) d.classList.add('bb');
        }
        d.dataset.idx = i;
        const num = document.createElement('span'); num.className = 'num';
        const nt = document.createElement('div'); nt.className = 'notes';
        for (let n = 1; n <= 9; n++) { const sp = document.createElement('span'); sp.textContent = n; nt.appendChild(sp); }
        d.appendChild(num); d.appendChild(nt);
        d.addEventListener('click', () => selectCell(i));
        boardEl.appendChild(d); cellEls.push(d);
      }
    }
    function buildLabels() {
      const colEl = $('col-labels'), rowEl = $('row-labels');
      const botEl = $('bottom-labels'), rightEl = $('right-labels');
      if (colEl) colEl.innerHTML = '';
      if (rowEl) rowEl.innerHTML = '';
      if (botEl) botEl.innerHTML = '';
      if (rightEl) rightEl.innerHTML = '';
      // 外提示数独：棋盘四周一圈都有提示数（上/下/左/右），提示数可有可无（空缺不渲染）
      if (rule.type === 'outside' && gameExtra.outside) {
        const o = gameExtra.outside;
        // 上/下侧竖排：每列的提示数在该列上方/下方逐个堆叠（.v-clue 纵向 flex），
        // 与列对齐、一眼看出归属哪一列；左/右侧保持横排「1 2 3」与行对齐。
        const put = (el, arr, vertical) => {
          if (!el) return;
          for (let i = 0; i < 9; i++) {
            const s = document.createElement('span');
            const v = arr[i] || '';
            if (vertical) {
              s.className = 'v-clue';
              v.split(',').filter(Boolean).forEach(d => { const t = document.createElement('span'); t.textContent = d; s.appendChild(t); });
            } else {
              s.textContent = v.replace(/,/g, ' ');
            }
            el.appendChild(s);
          }
        };
        put(colEl, o.top, true); put(rowEl, o.left); put(botEl, o.bottom, true); put(rightEl, o.right);
      }
    }
    function renderAll() { for (let i = 0; i < 81; i++) updateCell(i); renderPad(); updateHighlights(); updateStats(); }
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
      if (!pad.children.length) for (let n = 1; n <= 9; n++) { const k = document.createElement('button'); k.className = 'num-key'; k.dataset.n = n; k.innerHTML = `<span class="d">${n}</span><span class="r">9</span>`; k.addEventListener('click', () => inputNumber(n)); pad.appendChild(k); }
      const counts = Array(10).fill(0);
      for (let i = 0; i < 81; i++) if (board[i]) counts[board[i]]++;
      for (let n = 1; n <= 9; n++) { const k = pad.children[n - 1]; const rem = 9 - counts[n]; k.querySelector('.r').textContent = rem; k.classList.toggle('done', rem === 0); }
    }
    function updateHighlights() {
      for (let i = 0; i < 81; i++) cellEls[i]?.classList.remove('peer', 'same', 'selected', 'nm-on', 'cage-hl');
      if (selected < 0) return;
      const sr = Math.floor(selected / 9), sc = selected % 9, sv = board[selected];
      // 锯齿数独：高亮同锯齿区域（代替行/列/宫），同数高亮保留
      if (rule.type === 'jigsaw') {
        let regionSet = null;
        if (playRule && playRule.regions) for (const reg of playRule.regions) if (reg.includes(selected)) { regionSet = reg; break; }
        if (regionSet) for (const i of regionSet) { if (i !== selected && settings.peer) cellEls[i]?.classList.add('peer'); }
        if (settings.same && sv !== 0) for (let i = 0; i < 81; i++) if (i !== selected && board[i] === sv) cellEls[i]?.classList.add('same');
      } else {
        for (let i = 0; i < 81; i++) {
          const r = Math.floor(i / 9), c = i % 9;
          const isPeer = r === sr || c === sc || (Math.floor(r / 3) === Math.floor(sr / 3) && Math.floor(c / 3) === Math.floor(sc / 3));
          if (settings.peer && isPeer && i !== selected) cellEls[i]?.classList.add('peer');
          if (settings.same && sv !== 0 && board[i] === sv) cellEls[i]?.classList.add('same');
        }
      }
      // 杀手数独：点击格所属的整个笼高亮提醒
      if (cageOf && cageOf.has(selected)) {
        const k = cageOf.get(selected);
        for (const i of gameExtra.cageSums[k].cells) cellEls[i]?.classList.add('cage-hl');
      }
      cellEls[selected]?.classList.add('selected');
      // 笔记模式：选中格显示红色虚线框
      if (notesMode) cellEls[selected]?.classList.add('nm-on');
    }
    function updateStats() {
      errorCells.clear();
      for (let i = 0; i < 81; i++) { if (!given[i] && board[i] !== 0 && board[i] !== solution[i] && !hintFlag[i]) { errorCells.add(i); if (settings.auto) cellEls[i]?.classList.add('error'); } }
      mistakes = errorCells.size;
      const ee = $('errors'); if (ee) ee.textContent = mistakes;
      let filled = 0; for (let i = 0; i < 81; i++) if (board[i]) filled++;
      const pct = Math.round(filled / 81 * 100);
      const pe = $('progress-pct'), pf = $('progress-fill');
      if (pe) pe.textContent = pct + '%'; if (pf) pf.style.width = pct + '%';
      /* 本局用时显示由 game-shell 自主时钟驱动 */
      if (filled === 81 && mistakes === 0 && !finished) win();
    }
    function selectCell(i) { if (finished) return; selected = i; updateHighlights(); }
    function clearPeerNotes(idx, n) {
      const r = Math.floor(idx / 9), c = idx % 9, br = Math.floor(r / 3), bc = Math.floor(c / 3);
      // 锯齿数独：同「宫」= 同锯齿区域
      let regionSet = null;
      if (playRule.type === 'jigsaw' && playRule.regions) {
        for (const reg of playRule.regions) if (reg.includes(idx)) { regionSet = new Set(reg); break; }
      }
      for (let i = 0; i < 81; i++) {
        if (i === idx) continue;
        const rr = Math.floor(i / 9), cc = i % 9;
        const isPeer = regionSet ? regionSet.has(i) : (rr === r || cc === c || (Math.floor(rr / 3) === br && Math.floor(cc / 3) === bc));
        if (isPeer && notes[i].has(n)) { notes[i].delete(n); updateCell(i); }
      }
    }
    function setNotesMode(on) {
      notesMode = on;
      const tg = $('tg-notes'); if (!tg) return;
      tg.classList.toggle('on', notesMode); tg.classList.toggle('off', !notesMode);
      tg.setAttribute('aria-pressed', notesMode ? 'true' : 'false');
      const lab = tg.querySelector('.tg-label'); if (lab) lab.textContent = notesMode ? '笔记模式：开' : '笔记模式：关';
      updateHighlights(); // 刷新红色虚线框
    }
    // 撤销栈上限 10 步（超过则丢弃最早的一步）
    function snapshot() { history.push({ board: board.slice(), notes: notes.map(s => new Set(s)), given: given.slice(), hintFlag: hintFlag.slice() }); if (history.length > UNDO_LIMIT && !document.documentElement.classList.contains('is-pilot')) history.shift(); }
    function ensureTimerRunning() { if (!timerId) startTimer(); }
    /* 输入数字：
       - 笔记模式 ON（空格切换）：在空格内增删「候选数」；已填确认数的格子忽略
       - 笔记模式 OFF（确认模式）：
         · 按下数字           → 直接落为确认数，并清同行/列/宫（区域）相同候选
         · 已有确认数再输同数  → 清除该格 */
    function inputNumber(n) {
      if (selected < 0 || finished || given[selected]) return;
      const i = selected;
      ensureTimerRunning(); snapshot();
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
    function erase() { if (selected < 0 || finished || given[selected]) return; if (board[selected] === 0 && notes[selected].size === 0) return; ensureTimerRunning(); snapshot(); board[selected] = 0; notes[selected].clear(); updateCell(selected); renderPad(); updateHighlights(); updateStats(); }
    function hint() {
      if (finished || hintsLeft <= 0) return;
      const candidates = [];
      for (let i = 0; i < 81; i++) if (!given[i] && board[i] !== solution[i]) candidates.push(i);
      if (!candidates.length) return;
      snapshot();
      const i = candidates[Math.floor(Math.random() * candidates.length)];
      board[i] = solution[i]; clearPeerNotes(i, solution[i]); given[i] = true; hintFlag[i] = true;
      if (selected === i) selected = -1;
      hintsLeft--;
      const hb = $('btn-hint'); if (hb) { if (hintsLeft === 0) hb.disabled = true; const hl = hb.querySelector('.hint-left'); if (hl) hl.textContent = `(${hintsLeft})`; }
      updateCell(i); renderPad(); updateHighlights(); updateStats();
    }
    function undo() { if (!history.length || finished) return; const s = history.pop(); board = s.board; notes = s.notes; given = s.given; hintFlag = s.hintFlag; for (let i = 0; i < 81; i++) updateCell(i); renderPad(); updateHighlights(); updateStats(); }
    function checkAll() {
      if (finished || checksLeft <= 0) return;
      checksLeft--;
      const cb = $('btn-check');
      if (cb) {
        if (checksLeft === 0) cb.disabled = true;
        const cl = cb.querySelector('.check-left');
        if (cl) cl.textContent = `(${checksLeft})`;
      }
      for (let i = 0; i < 81; i++) if (!given[i] && board[i] !== 0 && board[i] !== solution[i] && !hintFlag[i]) cellEls[i]?.classList.add('error');
      updateStats();
    }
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
      const pk = resumePeriodKey || ((window.Period && Period.modeOf(level)) ? Period.key(level) : '');
      const st = await apiPost('/api/playlog/start', {
        clientId: CLIENT.id(), name: CLIENT.getName() || '', level, game: rule.id, periodKey: pk, puzzleKey: (window.Mastery ? Mastery.puzzleKeyOf(puzzle) : ''),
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
        const st = await apiPost('/api/playlog/start', { clientId: identity.clientId, name: identity.name, level, game: rule.id, periodKey: pk, puzzleKey: (window.Mastery ? Mastery.puzzleKeyOf(puzzle) : '') });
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
      if (window.ResumePlay) ResumePlay.clearCurrent(); // 通关清档
      // 记录到本地个人统计（仅用于个人回顾）
      recordGame(level, elapsed, mistakes, true);
      // 展示通关结果（直接在棋盘上叠加，不再弹窗）
      showInlineWin(elapsed, mistakes);
      // 记录成绩：已登录直接记；游客先弹登录/注册，成功后自动记录
      // 通关瞬间先刷一次榜单（不等提交/登录返回），保证数据即时更新；
      // 成绩提交成功后再刷一次，把本局新纪录并入榜（大厅榜按当前 tab 刷新）。
      renderRank(currentRankTab, $('rank-list'));
      renderRank(currentRankTab, $('lobby-rank-list'));
      finishRecording().then(() => {
        updateScoreTotal();
        renderRank(currentRankTab, $('rank-list'));
        renderRank(currentRankTab, $('lobby-rank-list'));
        const pm = $('playlog-mount');
        if (pm && window.Playlog) Playlog.render(pm, rule.id);
      });
    }

    // 通关：在棋盘上方显示统一祝贺条（不再弹覆盖式弹窗），保留 SVG 覆盖层让完成的盘面可见
    function showInlineWin(elapsed, mistakes) {
      const wrap = document.querySelector('.board-wrap');
      if (!wrap) return;
      window.WinBar.show(wrap, {
        time: elapsed,
        mistakes: mistakes,
        onAgain: () => newGame(level, false, { forceNew: true }),
        onHome: () => { location.href = 'variants.html'; },
        homeLabel: '返回大厅',
      });
    }

    // keepPuzzle=true：「重来一遍」——沿用同一道题，只清空玩家填写 / 计时 / 撤销栈 / 提示次数
    let pendingDateStart = false;
    let newGameToken = 0;
    async function newGame(lv, keepPuzzle, resumeOpts) {
      resumeOpts = resumeOpts || {};
      if (lv) level = lv;
      if (global.Period) Period.sync(level);
      const tok = ++newGameToken, waitLevel = level;
      let decision = { action: 'fresh', periodKey: (global.Period && Period.modeOf(level)) ? Period.key(level) : '' };
      if (window.ResumePlay) {
        decision = await ResumePlay.decide({
          game: rule.id, level, periodKey: decision.periodKey,
          forceNew: !!resumeOpts.forceNew, explicitPeriod: !!resumeOpts.explicitPeriod,
          freshOnly: !!resumeOpts.freshOnly, restart: !!resumeOpts.restart,
        });
        if (tok !== newGameToken || level !== waitLevel) return;
      }
      resumeRec = decision.action === 'restore' ? decision.record : null;
      resumePeriodKey = decision.periodKey || '';
      if (resumePeriodKey && global.Period && Period.setKey) Period.setKey(resumePeriodKey);
      // 每日/每周/每月：等题库加载完再开局（恢复局题面在存档里，不用等）
      if (!keepPuzzle && !resumeRec && global.Period && Period.modeOf(level) && global.Bank && !Period.isReady(rule.id, level)) {
        await global.Bank.ensure(rule.id, level);
        if (tok !== newGameToken || level !== waitLevel) return;
      }
      // 任何新局（切难度/新游戏）都先移除上一局的「恭喜完成」祝贺条，否则会一直残留
      if (global.WinBar) WinBar.clear(document.querySelector('.board-wrap') || document.body);
      const cl = $('current-level'); if (cl) cl.textContent = level;
      // 设置 body 的 variant 类，供各变形玩法专属 CSS（如杀手候选数避让笼和）使用
      setBodyVariant(rule.type);
      if (resumeRec && resumeRec.puzzle) {
        puzzle = resumeRec.puzzle.puzzle.slice();
        solution = resumeRec.puzzle.solution.slice();
        gameExtra = resumeRec.puzzle.extras || {};
        playRule = rule;
        if (rule.type === 'jigsaw' && gameExtra.regions && gameExtra.regions.length === 9) {
          playRule = Object.assign({}, rule, { regions: gameExtra.regions });
        }
      } else if (!keepPuzzle) {
        let res = null;
        // 每日/每周/每月：先按「所选期号」从静态题库取固定题（同一天/周/月对所有玩家一致）
        if (global.Period) {
          try { res = Period.pick(rule.id, level); } catch (e) { res = null; }
        }
        // 其他难度：优先从本地题库取题（即时、不卡 UI）；题库未加载/缺失则退回实时生成
        if (!res && global.Bank && isBankedLevel(level) && !(global.Period && Period.modeOf(level))) {
          try { res = global.Bank.pickSync(rule.id, normalizeLevel(level)); } catch (e) { res = null; }
        }
        // 锯齿数独：题库题必须自带「入库时的实际区域」，否则区域与解不匹配（锯齿显示错误）→ 丢弃退回实时生成
        if (res && rule.type === 'jigsaw' && !(res.extras && res.extras.regions && res.extras.regions.length === 9)) res = null;
        if (!res) {
          // 锯齿数独：实时局随机生成 9 个连通锯齿区域（交换法，绝无飞地，形状不重复）
          if (rule.type === 'jigsaw' && global.VariantsData && VariantsData.randomJigsawRegions) {
            playRule = Object.assign({}, rule, { regions: VariantsData.randomJigsawRegions(400) });
          } else {
            playRule = rule;
          }
          const gen = () => SudokuVariants.generate(playRule, normalizeLevel(level));
          const pk = (global.Period && Period.modeOf(level)) ? Period.key(level) : '';
          try {
            res = (pk && global.Seed) ? global.Seed.run(rule.id + '|' + level + '|' + pk, gen) : gen();
          } catch (e) { console.error('[变形数独] 引擎报错', e); return; }
        }
        if (!res || !res.puzzle) return;
        // 锯齿数独：以「本题实际求解所用区域」为准——题库题用 extras.regions，实时局用引擎 usedRule
        // （否则渲染/高亮的区域与生成时的约束不一致，锯齿形状会显示错误）
        if (rule.type === 'jigsaw') {
          const regs = (res.extras && res.extras.regions) || (res.usedRule && res.usedRule.regions);
          if (regs && regs.length === 9) {
            playRule = Object.assign({}, rule, { regions: regs });
            if (res.extras) res.extras.regions = regs;
          }
        }
        puzzle = res.puzzle; solution = res.solution; gameExtra = res.extras || {};
      }
      board = puzzle.slice(); given = puzzle.map(v => v !== 0); hintFlag = puzzle.map(() => false);
      notes = puzzle.map(() => new Set());
      selected = -1; finished = false; mistakes = 0; hintsLeft = 3; checksLeft = 9999; history = []; errorCells.clear();
      resumeStartTs = resumeRec ? resumeRec.startTs : Date.now(); // 墙钟含离线
      elapsed = Math.max(0, Math.floor((Date.now() - resumeStartTs) / 1000));
      if (resumeRec && resumeRec.state) {
        const st = resumeRec.state;
        if (Array.isArray(st.board) && st.board.length === 81) board = st.board.slice();
        if (Array.isArray(st.given) && st.given.length === 81) given = st.given.slice();
        if (Array.isArray(st.hintFlag) && st.hintFlag.length === 81) hintFlag = st.hintFlag.slice();
        if (Array.isArray(st.notes) && st.notes.length === 81) notes = st.notes.map(a => new Set(a || []));
        mistakes = resumeRec.mistakes || 0;
      }
      // 新局重置「提示 / 检查」次数徽标
      const hb0 = $('btn-hint');
      if (hb0) { hb0.disabled = false; const hl0 = hb0.querySelector('.hint-left'); if (hl0) hl0.textContent = '(3)'; }
      const cb0 = $('btn-check');
      if (cb0) { cb0.disabled = false; const cl0 = cb0.querySelector('.check-left'); if (cl0) cl0.textContent = '(2)'; }
      // 杀手数独：建立 格->笼 映射（点击高亮整笼）
      cageOf = null;
      if (playRule.type === 'killer' && gameExtra.cageSums) {
        cageOf = new Map();
        gameExtra.cageSums.forEach((cg, k) => cg.cells.forEach(i => cageOf.set(i, k)));
      }
      const ov = $('overlay'); if (ov) ov.classList.remove('show');
      if (window.__variantOv) { window.__variantOv.remove(); window.__variantOv = null; }
      const hb = $('btn-hint'); if (hb) { hb.disabled = false; const hl = hb.querySelector('.hint-left'); if (hl) hl.textContent = '(3)'; }
      buildBoard(); buildLabels(); renderAll();
      // 锯齿数独：给 9 个锯齿宫上「实色」区分（直接给格子元素上色，数字在格内清晰可见）
      if (playRule.type === 'jigsaw' && playRule.regions && playRule.regions.length) {
        const palette = ['#9EC9F2', '#9BE1DA', '#AEE8B4', '#DCE58A', '#F6E07A', '#F6C48F', '#F5A9BE', '#CDB4F0', '#F2919B'];
        playRule.regions.forEach((reg, k) => {
          const col = palette[k % palette.length];
          reg.forEach(ci => { if (cellEls[ci]) cellEls[ci].style.background = col; });
        });
      }
      stopTimer(); const te = $('timer'); if (te) te.textContent = window.ResumePlay ? ResumePlay.fmtElapsed(elapsed) : '00:00';
      startTimer();
      if (resumeRec && window.ResumePlay) ResumePlay.toast('已恢复未完成对局，已用时 ' + ResumePlay.fmtElapsed(elapsed) + '（含离线）');
      if (window.ResumePlay) {
        ResumePlay.setContext({
          game: rule.id, level, periodKey: resumePeriodKey, startTs: resumeStartTs,
          checksUsed: resumeRec ? resumeRec.checksUsed : 0,
          hintsUsed: resumeRec ? resumeRec.hintsUsed : 0,
          serialize: () => finished ? null : {
            puzzle: { puzzle: puzzle.slice(), solution: solution.slice(), extras: gameExtra },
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
      // 画变形覆盖层
      try { global.VariantsRender.draw(playRule, gameExtra); } catch (e) { console.error('[变形渲染] 覆盖层错误', e); }
      // 标题
      const titleEls = document.querySelectorAll('.lobby-title, .title-row h1');
      titleEls.forEach(t => { if (t) t.textContent = rule.name; });
      const sub = $('lobby-sub'); if (sub) sub.textContent = rule.desc || '';
      startPlaylog(); // 记录本局游玩日志（开始时间 / 难度），通关时补全
    // 题目入库：登记全局唯一题目 ID（供后续按 ID 重玩 / 收费回放）
    if (window.PuzzleBank) PuzzleBank.register(rule.id, level, { puzzle, solution, extras: gameExtra });
    // 19.9 逻辑提示：按变体约束登记当前盘面 provider（实时算，不点格不给数）
    if (window.HintUI) HintUI.newRound(rule.id, level, () => {
      const input = { kind: 'sudoku', board: board.slice(), solution: solution.slice() };
      const t = playRule.type;
      if (t === 'jigsaw') input.boxUnits = (gameExtra.regions || playRule.regions || []);
      else if (playRule.regions) {
        input.extraUnits = playRule.regions;
        input.extraLabel = t === 'diagonal' || t === 'window-diag' || t === 'pyramid-diag'
          ? '对角线/窗口区域' : t === 'windoku' ? '窗口区域' : t === 'pyramid' ? '金字塔区域' : null;
      }
      if (t === 'killer') input.cages = gameExtra.cageSums || [];
      if (t === 'outside') input.outside = gameExtra.outside || null;
      if (t === 'vx') { input.marks = gameExtra.marks || []; input.fullMark = 'vx'; }
      if (t === 'consecutive') { input.marks = gameExtra.marks || []; input.fullMark = 'con'; }
      if (t === 'nonconsecutive') input.nonconsecutive = true;
      return input;
    });
    // 难度切换后立即同步「最快榜单」到当前难度：此前切难度后榜单停在旧难度/默认难度，
    // 只有通关或点 tab 才刷新，导致「点难度时榜单与难度不同步」。此处用当前 level 重新拉取并写回难度标题。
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
    function bindToggle(id, key) { const t = $(id); if (!t) return; t.addEventListener('click', () => { settings[key] = !settings[key]; applyToggleVisual(id, key); updateHighlights(); if (key === 'auto' && !settings[key]) { for (let i = 0; i < 81; i++) cellEls[i]?.classList.remove('error'); updateStats(); } }); }

    // 事件绑定
    function setup() {
      renderLobbyPills(); setupPills(); setupChallenge();
      // 日期选择框切换期号后：同一难度重新开一局
      global.__SHUMI_NEW_LEVEL__ = () => newGame(level, false, { explicitPeriod: true });
      global.__SHUMI_NEW_GAME__ = () => newGame(level, false, { forceNew: true });
      // 预热本地题库（困难/每日/周/月），首次点击即时取题、不卡 UI；题库缺失则自动退回实时生成
      if (global.Bank) {
        const banked = (rule.levels || []).filter(lv => isBankedLevel(lv));
        if (banked.length) global.Bank.preload(rule.id, banked);
      }
      const bs = $('btn-start-game');
      if (bs) bs.addEventListener('click', () => { showPlayState(); newGame(level); });
      const bl = $('btn-back-lobby'), bc = $('btn-change-diff'), bt = $('btn-to-lobby');
      if (bl) bl.addEventListener('click', () => { location.href = 'variants.html'; });
      if (bc) bc.addEventListener('click', showLobby);
      if (bt) bt.addEventListener('click', () => { const o = $('overlay'); if (o) o.classList.remove('show'); setTimeout(showLobby, 200); });
      const bh = $('btn-hint'), bu = $('btn-undo'), be = $('btn-erase'), bck = $('btn-check');
      if (bh) bh.addEventListener('click', hint);
      if (bu) bu.addEventListener('click', undo);
      if (be) be.addEventListener('click', erase);
      // 「检查」限 2 次（提示仍为 3 次）：按钮右侧补 (2) 计数徽标
      if (bck && !bck.querySelector('.check-left')) {
        const cl = document.createElement('small');
        cl.className = 'check-left';
        cl.textContent = '(2)';
        bck.appendChild(cl);
      }
      if (bck) bck.addEventListener('click', checkAll);
      const bn = $('btn-new'); if (bn) bn.addEventListener('click', () => newGame(level, false, { forceNew: true }));
      const ba = $('btn-again'); if (ba) ba.addEventListener('click', function(e) { e.preventDefault(); e.stopPropagation(); const o = $('overlay'); if (o) o.classList.remove('show'); requestAnimationFrame(() => newGame(level, false, { forceNew: true })); });
      const ov = $('overlay'); if (ov) ov.addEventListener('click', function(e) { if (e.target === ov && finished) ov.classList.remove('show'); });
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
        const o = $('overlay'); if (o && o.classList.contains('show')) return;
        if (!gameStarted || finished) return;
        if (e.key >= '1' && e.key <= '9') { inputNumber(+e.key); e.preventDefault(); return; }
        if (e.code === 'Space' || e.key === ' ' || e.key === 'Spacebar') { setNotesMode(!notesMode); e.preventDefault(); return; }
        if (e.key === 'Backspace' || e.key === 'Delete') { erase(); e.preventDefault(); return; }
        if (selected < 0) return;
        const r = Math.floor(selected / 9), c = selected % 9;
        if (e.key === 'ArrowUp') { selectCell((r - 1) * 9 + c); e.preventDefault(); }
        if (e.key === 'ArrowDown') { selectCell((r + 1) * 9 + c); e.preventDefault(); }
        if (e.key === 'ArrowLeft') { selectCell(r * 9 + c - 1); e.preventDefault(); }
        if (e.key === 'ArrowRight') { selectCell(r * 9 + c + 1); e.preventDefault(); }
      });
      const bsh = $('btn-share'); if (bsh) bsh.addEventListener('click', async () => { try { await navigator.clipboard.writeText(window.location.href); const old = bsh.textContent; bsh.textContent = '已复制链接'; setTimeout(() => (bsh.textContent = old), 1500); } catch {} });
      updateProfileUI();
      // 页面加载即渲染两个榜单（此前只有点「日榜/周榜/月榜」才会请求，
      // 刷新页面后「最快榜单」一直是空的/旧的）
      renderRank(currentRankTab, $('rank-list'));
      renderRank('day', $('lobby-rank-list'));
      // 游客也能直接玩，不再强制开局前登录；通关时再弹登录/注册
      // 页面载入自动以默认难度开局（棋盘完整显示即计时；点其他难度会重开新局）
      setTimeout(() => { if (!gameStarted) { showPlayState(); newGame(level); } }, 300);
      apiGet('/api/me?clientId=' + encodeURIComponent(CLIENT.id())).then(me => { if (me && me.ok && me.profile) updateScoreTotal(); });
    }
    setup();

    // 同一题重来：清空填写 / 计时 / 撤销 / 错误，提示次数复位
    function restartSame() {
      if (global.WinBar) WinBar.clear(document.querySelector('.board-wrap') || document.body);
      if (!puzzle || !puzzle.length) { newGame(level, false, { forceNew: true }); return; }
      newGame(level, true, { forceNew: true, restart: true });
    }
    global.__SHUMI_RESTART__ = restartSame;

    return { newGame, restartSame, showLobby, showPlayState, setNotesMode, inputNumber };
  }

  global.Common = { initGame };
})(typeof window !== 'undefined' ? window : globalThis);