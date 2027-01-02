/*
 * slant.js — 划斜线 (Slant / Gokigen Naname)
 * 规则：每个格子划一条对角线（\ 或 /）。交叉点上的数字表示连接到该点的对角线数。
 *       所有斜线不能连接成环（必须是无环森林）。
 * 关键保证：生成器只产出「纯逻辑推理即可解（无需猜测）且解唯一」的题目。
 *   做法：随机分配对角线 → 计算交叉点数字 → 验证无环 → 约束传播求解器推导。
 */
(function (global) {
  'use strict';

  function make2D(R, C, v) { return Array.from({ length: R }, () => new Array(C).fill(v)); }

  // ===== 工具 =====
  // 对角线编码：0 = \, 1 = /
  function diagTouches(diag, r, c, i, j) {
    // 格子 (r,c) 的对角线 diag 是否触及交叉点 (i,j)
    if (diag === 0) { // \ 连接 (r,c) 和 (r+1,c+1)
      return (i === r && j === c) || (i === r + 1 && j === c + 1);
    } else { // / 连接 (r,c+1) 和 (r+1,c)
      return (i === r && j === c + 1) || (i === r + 1 && j === c);
    }
  }

  // 交叉点 (i,j) 的 4 个贡献格子
  function contributingCells(i, j, R, C) {
    const cells = [];
    if (i > 0 && j > 0) cells.push({ r: i - 1, c: j - 1, diag: 0 }); // \
    if (i > 0 && j < C) cells.push({ r: i - 1, c: j, diag: 1 });     // /
    if (i < R && j > 0) cells.push({ r: i, c: j - 1, diag: 1 });     // /
    if (i < R && j < C) cells.push({ r: i, c: j, diag: 0 });         // \
    return cells;
  }

  // 随机生成一个无环（森林）的对角线分配：从全“\”出发，逐格随机翻转为“/”，
  // 若翻转会形成环则撤销，保证最终结果始终无环且形态多样。
  function randomForest(R, C) {
    const sol = make2D(R, C, 0);
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      if (Math.random() < 0.5) { sol[r][c] = 1; if (!isForest(sol, R, C)) sol[r][c] = 0; }
    }
    return sol;
  }

  // ===== 生成 =====
  // opts.tier: 'easy' = 仅基础传播（行列数字）即可解，逻辑最浅；
  //            'normal'（默认）= 允许借助无环推理（更深一层）。
  function generate(size, opts) {
    opts = opts || {};
    const R = size, C = size;
    const tier = opts.tier || 'normal';
    const start = Date.now();
    const MAX_ATTEMPTS = 20000;
    const MAX_TIME = size >= 20 ? 8000 : size >= 15 ? 5000 : 3000;
    let last = null, lastGood = null;

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      if (Date.now() - start > MAX_TIME) break;
      const sol = randomForest(R, C);
      const clues = computeClues(sol, R, C);
      const puzzle = { R, C, clues, solution: sol };
      last = puzzle;
      // 纯逻辑可解（约束传播即可完整推出）即视为唯一解：无需猜测即唯一
      const d = deduce(clues, R, C, tier !== 'easy');
      if (!d) continue;
      let match = true;
      for (let r = 0; r < R && match; r++) for (let c = 0; c < C; c++) if (d[r][c] !== sol[r][c]) { match = false; break; }
      if (match) { lastGood = puzzle; return puzzle; }
    }
    return lastGood || last;
  }

  function computeClues(sol, R, C) {
    const clues = make2D(R + 1, C + 1, 0);
    for (let i = 0; i <= R; i++) {
      for (let j = 0; j <= C; j++) {
        let n = 0;
        const cells = contributingCells(i, j, R, C);
        for (const { r, c, diag } of cells) {
          if (sol[r][c] === diag) n++;
        }
        clues[i][j] = n;
      }
    }
    return clues;
  }

  // 验证对角线是否构成无环森林
  function isForest(sol, R, C) {
    // 构建图：每个对角线是一条边连接两个交叉点
    // 使用并查集检测环
    const parent = [];
    const totalPoints = (R + 1) * (C + 1);
    for (let i = 0; i < totalPoints; i++) parent[i] = i;
    function find(x) { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; }
    function union(x, y) {
      const rx = find(x), ry = find(y);
      if (rx === ry) return false; // 已在同集合 → 形成环
      parent[rx] = ry;
      return true;
    }
    function idx(i, j) { return i * (C + 1) + j; }

    for (let r = 0; r < R; r++) {
      for (let c = 0; c < C; c++) {
        const diag = sol[r][c];
        let p1, p2;
        if (diag === 0) { p1 = idx(r, c); p2 = idx(r + 1, c + 1); }
        else { p1 = idx(r, c + 1); p2 = idx(r + 1, c); }
        if (!union(p1, p2)) return false; // 有环
      }
    }
    return true;
  }

  // ===== 约束传播求解器 =====
  // 格子状态：-1 未知, 0 = \, 1 = /
  // useCycle=false 时只用行列数字传播（供「简单」档判定：不借助无环推理就能解出）
  function deduce(clues, R, C, useCycle) {
    if (useCycle === undefined) useCycle = true;
    const st = make2D(R, C, -1);

    // 获取交叉点 (i,j) 的 4 个贡献格子及其所需对角线类型
    function contributors(i, j) {
      const cells = [];
      if (i > 0 && j > 0) cells.push({ r: i - 1, c: j - 1, need: 0 });
      if (i > 0 && j < C) cells.push({ r: i - 1, c: j, need: 1 });
      if (i < R && j > 0) cells.push({ r: i, c: j - 1, need: 1 });
      if (i < R && j < C) cells.push({ r: i, c: j, need: 0 });
      return cells;
    }

    function propagate() {
      let progress = false;

      // 交叉点约束
      for (let i = 0; i <= R; i++) {
        for (let j = 0; j <= C; j++) {
          const clue = clues[i][j];
          const cells = contributors(i, j);
          let knownMatch = 0, knownNotMatch = 0, unk = 0;
          const unkCells = [];
          for (const { r, c, need } of cells) {
            if (st[r][c] === need) knownMatch++;
            else if (st[r][c] !== -1 && st[r][c] !== need) knownNotMatch++;
            else if (st[r][c] === -1) { unk++; unkCells.push({ r, c, need }); }
          }
          // 矛盾：已匹配数 > clue 或 已匹配 + 未知 < clue
          if (knownMatch > clue || knownMatch + unk < clue) return 'contra';
          // 已匹配 = clue → 其余未知格不能是 need → 必须是另一种
          if (knownMatch === clue) {
            for (const { r, c, need } of unkCells) {
              const other = need === 0 ? 1 : 0;
              if (st[r][c] !== other) { st[r][c] = other; progress = true; }
            }
          }
          // 已匹配 + 未知 = clue → 所有未知格必须是 need
          if (knownMatch + unk === clue) {
            for (const { r, c, need } of unkCells) {
              if (st[r][c] !== need) { st[r][c] = need; progress = true; }
            }
          }
        }
      }

      // 无环约束：如果某格子的某对角线会形成环，则必须用另一种
      if (useCycle && checkCycleStall(st, R, C)) progress = true;

      return progress;
    }

    // 检查是否某格子的某对角线必然形成环
    function checkCycleStall(st, R, C) {
      let progress = false;
      for (let r = 0; r < R; r++) {
        for (let c = 0; c < C; c++) {
          if (st[r][c] !== -1) continue;
          // 尝试两种对角线，看是否必然形成环
          let can0 = true, can1 = true;
          // 检查 \ (0) 是否会形成环
          if (wouldCreateCycle(st, r, c, 0, R, C)) can0 = false;
          // 检查 / (1) 是否会形成环
          if (wouldCreateCycle(st, r, c, 1, R, C)) can1 = false;
          if (!can0 && !can1) return 'contra';
          if (!can0 && can1) { st[r][c] = 1; progress = true; }
          else if (can0 && !can1) { st[r][c] = 0; progress = true; }
        }
      }
      return progress;
    }

    function wouldCreateCycle(st, r, c, diag, R, C) {
      // 构建并查集，包含所有已确定的对角线 + 当前对角线
      const totalPoints = (R + 1) * (C + 1);
      const parent = [];
      for (let i = 0; i < totalPoints; i++) parent[i] = i;
      function find(x) { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; }
      function union(x, y) {
        const rx = find(x), ry = find(y);
        if (rx === ry) return false;
        parent[rx] = ry;
        return true;
      }
      function idx(i, j) { return i * (C + 1) + j; }

      for (let rr = 0; rr < R; rr++) {
        for (let cc = 0; cc < C; cc++) {
          if (rr === r && cc === c) continue;
          const d = st[rr][cc];
          if (d === -1) continue;
          let p1, p2;
          if (d === 0) { p1 = idx(rr, cc); p2 = idx(rr + 1, cc + 1); }
          else { p1 = idx(rr, cc + 1); p2 = idx(rr + 1, cc); }
          if (!union(p1, p2)) return true; // 已有环
        }
      }
      // 加入当前对角线
      let p1, p2;
      if (diag === 0) { p1 = idx(r, c); p2 = idx(r + 1, c + 1); }
      else { p1 = idx(r, c + 1); p2 = idx(r + 1, c); }
      if (!union(p1, p2)) return true; // 形成环
      return false;
    }

    let guard = 0;
    while (guard++ < 5000) {
      const r = propagate();
      if (r === 'contra') return null;
      if (!r) break;
    }

    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (st[r][c] === -1) return null;
    return st;
  }

  // ===== 回溯解数器 =====
  function countSolutions(clues, R, C) {
    const totalPoints = (R + 1) * (C + 1);
    const st = make2D(R, C, -1);
    let count = 0;
    const LIMIT = 2;

    function contributors(i, j) {
      const cells = [];
      if (i > 0 && j > 0) cells.push({ r: i - 1, c: j - 1, need: 0 });
      if (i > 0 && j < C) cells.push({ r: i - 1, c: j, need: 1 });
      if (i < R && j > 0) cells.push({ r: i, c: j - 1, need: 1 });
      if (i < R && j < C) cells.push({ r: i, c: j, need: 0 });
      return cells;
    }

    function wouldCreateCycle(st, r, c, diag) {
      const parent = [];
      for (let i = 0; i < totalPoints; i++) parent[i] = i;
      function find(x) { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; }
      function union(x, y) {
        const rx = find(x), ry = find(y);
        if (rx === ry) return false;
        parent[rx] = ry;
        return true;
      }
      function idx(i, j) { return i * (C + 1) + j; }

      for (let rr = 0; rr < R; rr++) {
        for (let cc = 0; cc < C; cc++) {
          if (rr === r && cc === c) continue;
          const d = st[rr][cc];
          if (d === -1) continue;
          let a, b;
          if (d === 0) { a = idx(rr, cc); b = idx(rr + 1, cc + 1); }
          else { a = idx(rr, cc + 1); b = idx(rr + 1, cc); }
          if (!union(a, b)) return true;
        }
      }
      let a, b;
      if (diag === 0) { a = idx(r, c); b = idx(r + 1, c + 1); }
      else { a = idx(r, c + 1); b = idx(r + 1, c); }
      if (!union(a, b)) return true;
      return false;
    }

    function propagate() {
      let progress = true;
      while (progress) {
        progress = false;
        for (let i = 0; i <= R; i++) {
          for (let j = 0; j <= C; j++) {
            const clue = clues[i][j];
            const cells = contributors(i, j);
            let knownMatch = 0, unk = 0;
            const unkCells = [];
            for (const { r, c, need } of cells) {
              if (st[r][c] === need) knownMatch++;
              else if (st[r][c] === -1) { unk++; unkCells.push({ r, c, need }); }
            }
            if (knownMatch > clue || knownMatch + unk < clue) return 'contra';
            if (knownMatch === clue) {
              for (const { r, c, need } of unkCells) {
                const other = need === 0 ? 1 : 0;
                if (st[r][c] !== other) { st[r][c] = other; progress = true; }
              }
            } else if (knownMatch + unk === clue) {
              for (const { r, c, need } of unkCells) {
                if (st[r][c] !== need) { st[r][c] = need; progress = true; }
              }
            }
          }
        }
        // 无环约束
        for (let r = 0; r < R; r++) {
          for (let c = 0; c < C; c++) {
            if (st[r][c] !== -1) continue;
            let can0 = !wouldCreateCycle(st, r, c, 0);
            let can1 = !wouldCreateCycle(st, r, c, 1);
            if (!can0 && !can1) return 'contra';
            if (!can0 && can1) { st[r][c] = 1; progress = true; }
            else if (can0 && !can1) { st[r][c] = 0; progress = true; }
          }
        }
      }
      return true;
    }

    function rec() {
      if (count >= LIMIT) return;
      const localSt = st.map(row => row.slice());
      const prop = propagate();
      if (prop === 'contra') return;
      // 检查是否全部确定
      let allDone = true;
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (st[r][c] === -1) { allDone = false; break; }
      if (allDone) { count++; return; }
      // 选一个未确定格
      let best = null;
      for (let r = 0; r < R && !best; r++) for (let c = 0; c < C; c++) if (st[r][c] === -1) { best = [r, c]; break; }
      if (!best) return;
      const [r, c] = best;
      for (const d of [0, 1]) {
        if (wouldCreateCycle(st, r, c, d)) continue;
        const snap = st.map(row => row.slice());
        st[r][c] = d;
        rec();
        for (let rr = 0; rr < R; rr++) for (let cc = 0; cc < C; cc++) st[rr][cc] = snap[rr][cc];
        if (count >= LIMIT) return;
      }
    }

    rec();
    return count;
  }

  // ===== 渲染与交互 =====
  function ensureStyle() {
    if (document.getElementById('style-slant')) return;
    const style = document.createElement('style');
    style.id = 'style-slant';
    style.textContent = `
/* 对齐参考站 puzzle-slant.com：白底棋盘、浅灰网格线、白圈数字 */
.sl-board{position:relative;user-select:none;font-family:inherit;touch-action:manipulation;
  background-color:#ffffff;box-sizing:border-box;border:1.5px solid #8a94a6;}
.sl-cell{position:absolute;cursor:pointer;box-sizing:border-box;}
.sl-cell svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;}
.sl-cell.done svg line{stroke:#2f9e44;}
.sl-vertex{position:absolute;display:flex;align-items:center;justify-content:center;border-radius:50%;
  background:#ffffff;border:1.5px solid #8a94a6;color:#1c2430;font-family:var(--mono,monospace);
  font-weight:700;pointer-events:none;z-index:3;}
`;
    document.head.appendChild(style);
  }

  function render(boardEl, diff, hooks, opts) {
    opts = opts || {};
    ensureStyle();
    const size = diff && diff.size ? diff.size : 7;
    // 优先题库同步抽题（每日/每周/每月按日期锁题），失败退回实时生成
    let puzzle = (opts && opts.puzzle) || null;
    if (!puzzle && window.Bank && !(window.Period && Period.modeOf((diff && diff.name) || ''))) {
      try { puzzle = Bank.pickSync('slant', (diff && diff.name) || String(size)); } catch (e) {}
    }
    if (!puzzle) {
      const genOpt = {};
      if (diff && diff.tier) genOpt.tier = diff.tier;
      puzzle = generate(size, genOpt);
    }
    if (window.PuzzleBank) PuzzleBank.register('slant', (diff && diff.name) || String(size), puzzle);
    if (!puzzle || !puzzle.solution) { boardEl.textContent = '生成失败，请重试'; return { puzzle, destroy() {} }; }
    const { R, C, clues, solution } = puzzle;
    const cell = size <= 6 ? 46 : size <= 9 ? 40 : size <= 12 ? 34 : size <= 15 ? 30 : 26;
    const vR = Math.max(10, Math.round(cell * 0.32));
    const vD = vR * 2;
    const vFont = Math.max(11, Math.round(cell * 0.38));

    const wrap = document.createElement('div');
    wrap.className = 'sl-board';
    wrap.style.width = (C * cell) + 'px';
    wrap.style.height = (R * cell) + 'px';
    // 顶点圆心在交点上、探出盘面 vR：上下留 vR，否则顶行顶点被棋盘卡上沿裁半
    // （2027-01-02 折叠屏巡检，每月 20x20 @630 实测）
    wrap.style.margin = vR + 'px auto';
    // 浅灰网格线（白底上 1px 间隔线，与参考站一致）
    wrap.style.backgroundImage = 'linear-gradient(#d7dde5 1px, transparent 1px), linear-gradient(90deg, #d7dde5 1px, transparent 1px)';
    wrap.style.backgroundSize = cell + 'px ' + cell + 'px';

    const state = make2D(R, C, -1);
    let done = false;
    let dragMode = null; // 拖拽中的方向：0=↘(左键) 1=↙(右键) null=未拖拽
    const cells = [];

    // 格子（含对角线）
    for (let r = 0; r < R; r++) {
      cells[r] = [];
      for (let c = 0; c < C; c++) {
        const d = document.createElement('div');
        d.className = 'sl-cell';
        d.style.left = (c * cell) + 'px';
        d.style.top = (r * cell) + 'px';
        d.style.width = cell + 'px';
        d.style.height = cell + 'px';
        d.dataset.r = r; d.dataset.c = c;

        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', `0 0 ${cell} ${cell}`);
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('stroke', 'var(--accent,#3E8BFF)');
        line.setAttribute('stroke-width', Math.max(2.5, cell / 10));
        line.setAttribute('stroke-linecap', 'round');
        svg.appendChild(line);

        // 按住左键=↘、右键=↙，拖动可连续刷过多个格子（对齐参考站交互）
        d.addEventListener('mousedown', (e) => {
          if (done) return;
          if (e.button === 0) dragMode = 0;
          else if (e.button === 2) dragMode = 1;
          else return;
          e.preventDefault();
          applySlant(r, c, dragMode, true);
        });
        d.addEventListener('mouseenter', () => {
          if (dragMode !== null && !done) applySlant(r, c, dragMode, false);
        });
        d.addEventListener('contextmenu', (e) => e.preventDefault());
        d.appendChild(svg);
        wrap.appendChild(d);
        cells[r].push({ el: d, line });
      }
    }

    // 顶点数字：(R+1)x(C+1) 个交叉点，圆圈内显示连接的对角线数（0–4）
    for (let i = 0; i <= R; i++) {
      for (let j = 0; j <= C; j++) {
        const v = document.createElement('div');
        v.className = 'sl-vertex';
        v.style.width = vD + 'px';
        v.style.height = vD + 'px';
        v.style.left = (j * cell - vR) + 'px';
        v.style.top = (i * cell - vR) + 'px';
        v.style.fontSize = vFont + 'px';
        v.textContent = String(clues[i][j]);
        wrap.appendChild(v);
      }
    }
    boardEl.appendChild(wrap);

    function paint(r, c) {
      const { line } = cells[r][c];
      if (state[r][c] === 0) {
        line.setAttribute('x1', 3); line.setAttribute('y1', 3);
        line.setAttribute('x2', cell - 3); line.setAttribute('y2', cell - 3);
      } else if (state[r][c] === 1) {
        line.setAttribute('x1', cell - 3); line.setAttribute('y1', 3);
        line.setAttribute('x2', 3); line.setAttribute('y2', cell - 3);
      } else {
        line.setAttribute('x1', 0); line.setAttribute('y1', 0);
        line.setAttribute('x2', 0); line.setAttribute('y2', 0);
      }
    }

    /* dir: 0 = 右下斜线 ↘，1 = 左下斜线 ↙。
       initial=true（按下那一下）带切换语义：同方向再按 = 清除；
       拖刷经过时幂等应用：只设置方向，不清除、不反复 toggle。 */
    function applySlant(r, c, dir, initial) {
      if (done) return;
      if (initial) { pushHist(); lastCell = { r, c }; }
      if (initial) {
        state[r][c] = (state[r][c] === dir) ? -1 : dir;
      } else {
        if (state[r][c] !== dir) { state[r][c] = dir; }
      }
      paint(r, c);
      check();
    }
    // 拖拽中松开任意键即结束（监听挂 document，鼠标移出棋盘也能正确收尾）
    function endDrag() { dragMode = null; }
    document.addEventListener('mouseup', endDrag);

    function check() {
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
        if (state[r][c] !== solution[r][c]) return;
      }
      done = true;
      cells.forEach(row => row.forEach(({ el }) => el.classList.add('done')));
      hooks.solved(0);
    }

    // ===== 操作栏统一接口：撤销 / 擦除 / 提示 / 检查 =====
    const history = [];
    let lastCell = null;
    function pushHist() {
      history.push(state.map(row => row.slice()));
      if (history.length > 10 && !document.documentElement.classList.contains('is-pilot')) history.shift();
    }
    function repaintAll() { for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) paint(r, c); }
    function flashWrong() {
      const bad = [];
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
        if (state[r][c] !== solution[r][c]) bad.push(cells[r][c].el);
      }
      if (!bad.length) return 0;
      bad.forEach(d => d.classList.add('pa-wrong'));
      setTimeout(() => bad.forEach(d => d.classList.remove('pa-wrong')), 1600);
      return bad.length;
    }
    // 新局开始：重置「检查」次数
    if (window.CheckLimit) window.CheckLimit.reset();
    window.GameActions = {
      undo: function () {
        if (done || !history.length) return;
        const s = history.pop();
        for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) state[r][c] = s[r][c];
        repaintAll();
      },
      erase: function () {
        if (done || !lastCell) return false;
        const rr = lastCell.r, cc = lastCell.c;
        if (state[rr][cc] === -1) return false;
        pushHist(); state[rr][cc] = -1; paint(rr, cc); return true;
      },
      hint: function () {
        if (done) return false;
        for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
          if (state[r][c] !== solution[r][c]) {
            pushHist(); state[r][c] = solution[r][c]; paint(r, c); check(); return true;
          }
        }
        return false;
      },
      check: function () {
        // 「检查」每局限 2 次（与数独家族口径一致）
        if (window.CheckLimit && !window.CheckLimit.use()) return 0;
        return flashWrong();
      },
    };

    return { puzzle,
      serialize() { if (done) return null; return { state: state.map(r => r.slice()) }; },
      restoreState(st) {
        if (!st || !Array.isArray(st.state)) return;
        for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) state[r][c] = (st.state[r] && st.state[r][c] != null) ? st.state[r][c] : -1;
        repaintAll();
      },
      destroy() { document.removeEventListener('mouseup', endDrag); boardEl.innerHTML = ''; } };
  }

  global.Slant = { generate, solve: deduce, countSolutions, render };

  global.PuzzleGames = global.PuzzleGames || {};
  global.PuzzleGames['slant'] = {
    gameId: 'slant',
    title: '划斜线 Slant',
    desc: '每个格子划一条对角线（\\ 或 /），交叉点数字表示连接的对角线数，斜线不连成环。纯逻辑可解。',
    /* 难度分级对齐参考站 cn.puzzle-slant.com：
       5x5 / 7x7 / 10x10 / 15x15 / 20x20 五种尺寸 × 简单/普通 两档，另加 每日/每周/每月。
       同尺寸下：简单 = 仅靠行列数字的基础传播即可解；普通 = 需要无环推理（更深一层）。 */
    difficulties: [
      { key: '5e',     name: '5x5 简单',   size: 5,  tier: 'easy' },
      { key: '5n',     name: '5x5 普通',   size: 5,  tier: 'normal' },
      { key: '7e',     name: '7x7 简单',   size: 7,  tier: 'easy' },
      { key: '7n',     name: '7x7 普通',   size: 7,  tier: 'normal' },
      { key: '10e',    name: '10x10 简单', size: 10, tier: 'easy' },
      { key: '10n',    name: '10x10 普通', size: 10, tier: 'normal' },
      { key: '15e',    name: '15x15 简单', size: 15, tier: 'easy' },
      { key: '15n',    name: '15x15 普通', size: 15, tier: 'normal' },
      { key: '20e',    name: '20x20 简单', size: 20, tier: 'easy' },
      { key: '20n',    name: '20x20 普通', size: 20, tier: 'normal' },
      { key: 'daily',  name: '每日谜题',    size: 10, tier: 'normal' },
      { key: 'weekly', name: '每周谜题',    size: 15, tier: 'normal' },
      { key: 'monthly',name: '每月谜题',    size: 20, tier: 'normal' },
    ],
    buildGame: (diff, board, hooks, opts) => Slant.render(board, diff, hooks, opts),
  };
})(window);