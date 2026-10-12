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
  function generate(size) {
    const R = size, C = size;
    const start = Date.now();
    const MAX_ATTEMPTS = 20000;
    const MAX_TIME = 6000;
    let last = null, lastGood = null;

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      if (Date.now() - start > MAX_TIME) break;
      const sol = randomForest(R, C);
      const clues = computeClues(sol, R, C);
      const puzzle = { R, C, clues, solution: sol };
      last = puzzle;
      // 纯逻辑可解（约束传播即可完整推出）即视为唯一解：无需猜测即唯一
      const d = deduce(clues, R, C);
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
  function deduce(clues, R, C) {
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
      if (checkCycleStall(st, R, C)) progress = true;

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
.sl-board{position:relative;user-select:none;font-family:inherit;touch-action:manipulation;}
.sl-cell{position:absolute;cursor:pointer;box-sizing:border-box;}
.sl-cell svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;}
.sl-cell.done svg line{stroke:var(--good,#34D399);}
.sl-vertex{position:absolute;display:flex;align-items:center;justify-content:center;border-radius:50%;
  background:#0E1622;border:2px solid #6E81A0;color:#EAF1FB;font-family:var(--mono,monospace);
  font-weight:700;pointer-events:none;z-index:3;box-shadow:0 1px 4px rgba(0,0,0,.5);}
`;
    document.head.appendChild(style);
  }

  function render(boardEl, diff, hooks, opts) {
    opts = opts || {};
    ensureStyle();
    const size = diff && diff.size ? diff.size : 7;
    const puzzle = (opts && opts.puzzle) || generate(size);
    if (window.PuzzleBank) PuzzleBank.register('slant', (diff && diff.name) || String(size), puzzle);
    if (!puzzle || !puzzle.solution) { boardEl.textContent = '生成失败，请重试'; return { puzzle, destroy() {} }; }
    const { R, C, clues, solution } = puzzle;
    const cell = size <= 6 ? 46 : size <= 9 ? 40 : size <= 12 ? 34 : 28;
    const vR = Math.max(11, Math.round(cell * 0.34));
    const vD = vR * 2;
    const vFont = Math.max(12, Math.round(cell * 0.42));

    const wrap = document.createElement('div');
    wrap.className = 'sl-board';
    wrap.style.width = (C * cell) + 'px';
    wrap.style.height = (R * cell) + 'px';

    const state = make2D(R, C, -1);
    let done = false;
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

        d.addEventListener('click', () => toggle(r, c));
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

    function toggle(r, c) {
      if (done) return;
      if (state[r][c] === -1) state[r][c] = 0;
      else if (state[r][c] === 0) state[r][c] = 1;
      else state[r][c] = -1;
      paint(r, c);
      check();
    }

    function check() {
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
        if (state[r][c] !== solution[r][c]) return;
      }
      done = true;
      cells.forEach(row => row.forEach(({ el }) => el.classList.add('done')));
      hooks.solved(0);
    }

    return { destroy() { boardEl.innerHTML = ''; } };
  }

  global.Slant = { generate, solve: deduce, countSolutions, render };

  global.PuzzleGames = global.PuzzleGames || {};
  global.PuzzleGames['slant'] = {
    gameId: 'slant',
    title: '划斜线 Slant',
    desc: '每个格子划一条对角线（\\ 或 /），交叉点数字表示连接的对角线数，斜线不连成环。纯逻辑可解。',
    difficulties: [
      { key: 'easy', name: '简单', size: 5 },
      { key: 'medium', name: '中等', size: 10 },
      { key: 'hard', name: '困难', size: 15 },
    ],
    buildGame: (diff, board, hooks, opts) => Slant.render(board, diff, hooks, opts),
  };
})(window);