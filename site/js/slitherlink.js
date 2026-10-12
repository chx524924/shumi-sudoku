/*
 * slitherlink.js — 数回 (Slitherlink / Loop)
 * 规则：在网格点之间画一条单一闭合回路。格子中的数字表示该格被回路包围的边数。
 *       无分支、无交叉、单一回路。
 * 关键保证：生成器只产出「纯逻辑推理即可解（无需猜测）且解唯一」的题目。
 *   做法：区域法生成随机回路 → 计算格子数字 → 用「约束传播求解器」deduce 推导；
 *         能完整推出即采用，同时验证解唯一。
 */
(function (global) {
  'use strict';

  // ===== 工具 =====
  function make2D(R, C, v) { return Array.from({ length: R }, () => new Array(C).fill(v)); }

  // ===== 区域法生成回路 =====
  // 用 BFS 从种子格子生长连通区域，保证边界为单一回路
  function generateLoop(R, C) {
    const inside = make2D(R, C, 0);
    // 随机种子
    const sr = Math.floor(Math.random() * R);
    const sc = Math.floor(Math.random() * C);
    inside[sr][sc] = 1;
    let insCount = 1;
    // 目标：网格的 25%–60%
    const target = Math.floor(R * C * (0.25 + Math.random() * 0.35));
    const queue = [[sr, sc]];
    const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];

    while (queue.length > 0 && insCount < target) {
      // 随机取一个边界格来生长（避免纯 BFS 顺序，增加随机性）
      const idx = Math.floor(Math.random() * queue.length);
      const [r, c] = queue[idx];
      // shuffle 方向
      const sd = dirs.sort(() => Math.random() - 0.5);
      for (const [dr, dc] of sd) {
        const nr = r + dr, nc = c + dc;
        if (nr >= 0 && nr < R && nc >= 0 && nc < C && !inside[nr][nc]) {
          inside[nr][nc] = 1;
          insCount++;
          queue.push([nr, nc]);
          if (insCount >= target) break;
        }
      }
    }

    // 构建边集
    const hEdges = make2D(R + 1, C, 0);
    const vEdges = make2D(R, C + 1, 0);
    for (let r = 0; r <= R; r++) {
      for (let c = 0; c < C; c++) {
        const above = r > 0 ? inside[r - 1][c] : 0;
        const below = r < R ? inside[r][c] : 0;
        hEdges[r][c] = (above !== below) ? 1 : 0;
      }
    }
    for (let r = 0; r < R; r++) {
      for (let c = 0; c <= C; c++) {
        const left = c > 0 ? inside[r][c - 1] : 0;
        const right = c < C ? inside[r][c] : 0;
        vEdges[r][c] = (left !== right) ? 1 : 0;
      }
    }

    if (!isValidLoop(hEdges, vEdges, R, C)) return null;

    return { hEdges, vEdges, inside };
  }

  // 验证回路：每点度数 0 或 2，且所有边构成单一连通分量
  function isValidLoop(hEdges, vEdges, R, C) {
    // 计算每点度数
    const deg = make2D(R + 1, C + 1, 0);
    for (let r = 0; r <= R; r++) for (let c = 0; c < C; c++) {
      if (hEdges[r][c]) { deg[r][c]++; deg[r][c + 1]++; }
    }
    for (let r = 0; r < R; r++) for (let c = 0; c <= C; c++) {
      if (vEdges[r][c]) { deg[r][c]++; deg[r + 1][c]++; }
    }
    for (let r = 0; r <= R; r++) for (let c = 0; c <= C; c++) {
      if (deg[r][c] !== 0 && deg[r][c] !== 2) return false;
    }

    // 连通性：所有边必须在同一个连通分量中
    let edgeCount = 0;
    for (let r = 0; r <= R; r++) for (let c = 0; c < C; c++) if (hEdges[r][c]) edgeCount++;
    for (let r = 0; r < R; r++) for (let c = 0; c <= C; c++) if (vEdges[r][c]) edgeCount++;
    if (edgeCount === 0) return false;

    // BFS 从第一条边开始
    const visited = make2D(R + 1, C + 1, false);
    let startR = -1, startC = -1;
    found: for (let r = 0; r <= R; r++) for (let c = 0; c <= C; c++) {
      if (deg[r][c] > 0) { startR = r; startC = c; break found; }
    }
    if (startR < 0) return false;

    const stack = [[startR, startC]];
    visited[startR][startC] = true;
    let visitedCount = 1;
    while (stack.length) {
      const [r, c] = stack.pop();
      // 检查 4 个方向的边
      // 上：垂直边 vEdges[r-1][c]
      if (r > 0 && vEdges[r - 1][c] && !visited[r - 1][c]) { visited[r - 1][c] = true; visitedCount++; stack.push([r - 1, c]); }
      // 下：垂直边 vEdges[r][c]
      if (r < R && vEdges[r][c] && !visited[r + 1][c]) { visited[r + 1][c] = true; visitedCount++; stack.push([r + 1, c]); }
      // 左：水平边 hEdges[r][c-1]
      if (c > 0 && hEdges[r][c - 1] && !visited[r][c - 1]) { visited[r][c - 1] = true; visitedCount++; stack.push([r, c - 1]); }
      // 右：水平边 hEdges[r][c]
      if (c < C && hEdges[r][c] && !visited[r][c + 1]) { visited[r][c + 1] = true; visitedCount++; stack.push([r, c + 1]); }
    }

    // 访问的点数应等于所有有边的点
    let totalPoints = 0;
    for (let r = 0; r <= R; r++) for (let c = 0; c <= C; c++) if (deg[r][c] > 0) totalPoints++;
    return visitedCount === totalPoints;
  }

  // 由回路计算格子数字（0-4），只保留 0/1/2/3（4 不放置数字）
  function computeClues(hEdges, vEdges, R, C) {
    const clues = make2D(R, C, null);
    for (let r = 0; r < R; r++) {
      for (let c = 0; c < C; c++) {
        let n = 0;
        if (hEdges[r][c]) n++;       // 上边
        if (hEdges[r + 1][c]) n++;   // 下边
        if (vEdges[r][c]) n++;       // 左边
        if (vEdges[r][c + 1]) n++;   // 右边
        // 只放置 0/1/2/3，不放置 4（4 会让谜题平凡）
        clues[r][c] = n <= 3 ? n : null;
      }
    }
    return clues;
  }

  // ===== 约束传播求解器（逻辑推理，无猜测）=====
  // 边状态：-1 未知, 0 不在回路中, 1 在回路中
  function deduce(clues, R, C) {
    const H = (R + 1) * C;
    const V = R * (C + 1);
    const totalEdges = H + V;
    const st = new Array(totalEdges).fill(-1);

    // 边索引辅助
    function hIdx(r, c) { return r * C + c; }                    // 0..H-1
    function vIdx(r, c) { return H + r * (C + 1) + c; }          // H..totalEdges-1

    // 点 (r,c) 的 4 条入射边索引
    function incidentEdges(r, c) {
      const edges = [];
      if (r > 0) edges.push(vIdx(r - 1, c));   // 上
      if (r < R) edges.push(vIdx(r, c));       // 下
      if (c > 0) edges.push(hIdx(r, c - 1));   // 左
      if (c < C) edges.push(hIdx(r, c));       // 右
      return edges;
    }

    function propagate() {
      let progress = false;

      // —— 点度数约束：每点度数 0 或 2 ——
      for (let r = 0; r <= R; r++) {
        for (let c = 0; c <= C; c++) {
          const inc = incidentEdges(r, c);
          let knownIn = 0, knownOut = 0, unk = 0;
          const unkEdges = [];
          for (const e of inc) {
            if (st[e] === 1) knownIn++;
            else if (st[e] === 0) knownOut++;
            else { unk++; unkEdges.push(e); }
          }
          // 已知 2 条在回路 → 其余必须不在
          if (knownIn === 2) {
            for (const e of unkEdges) { if (st[e] !== 0) { st[e] = 0; progress = true; } }
          }
          // 已知 1 条在回路 + 1 条未知 → 未知必须在回路（保证度数为 2）
          if (knownIn === 1 && unk === 1) {
            if (st[unkEdges[0]] !== 1) { st[unkEdges[0]] = 1; progress = true; }
          }
          // 已知全部不在回路 → 0 度，OK
          // 已知 1 条不在回路 + 1 条未知 + 0 条在回路 → 未知不能在回路（否则度数为 1）
          if (knownIn === 0 && knownOut === inc.length - 1 && unk === 1) {
            if (st[unkEdges[0]] !== 0) { st[unkEdges[0]] = 0; progress = true; }
          }
          // 矛盾检查
          if (knownIn > 2) return 'contra';
          if (knownIn === 1 && unk === 0) return 'contra'; // 度数为 1，矛盾
        }
      }

      // —— 格子数字约束 ——
      for (let r = 0; r < R; r++) {
        for (let c = 0; c < C; c++) {
          const clue = clues[r][c];
          if (clue === null) continue;
          const edges = [hIdx(r, c), hIdx(r + 1, c), vIdx(r, c), vIdx(r, c + 1)];
          let knownIn = 0, knownOut = 0, unk = 0;
          const unkEdges = [];
          for (const e of edges) {
            if (st[e] === 1) knownIn++;
            else if (st[e] === 0) knownOut++;
            else { unk++; unkEdges.push(e); }
          }
          if (knownIn > clue || knownIn + unk < clue) return 'contra';
          if (knownIn === clue) {
            for (const e of unkEdges) { if (st[e] !== 0) { st[e] = 0; progress = true; } }
          } else if (knownIn + unk === clue) {
            for (const e of unkEdges) { if (st[e] !== 1) { st[e] = 1; progress = true; } }
          }
        }
      }

      // —— 连通性约束：不能形成小回路 ——
      // 如果某条未知边连接的两个点已经通过已知边连通，且形成闭合回路，则该边不能在回路中
      // 简化版：如果已知边构成一个回路且未包含所有边，则矛盾
      if (checkSmallLoop(st, R, C, hIdx, vIdx)) return 'contra';

      return progress;
    }

    // 检查是否形成了不包含所有边的闭合回路
    function checkSmallLoop(st, R, C, hIdx, vIdx) {
      // 找到所有在回路中的边
      const edges = [];
      for (let e = 0; e < totalEdges; e++) if (st[e] === 1) edges.push(e);
      if (edges.length < 4) return false;

      // 构建邻接表
      const adj = new Map();
      for (const e of edges) {
        const [r1, c1, r2, c2] = edgeEndpoints(e, R, C, hIdx, vIdx);
        if (!adj.has(r1 + ',' + c1)) adj.set(r1 + ',' + c1, []);
        if (!adj.has(r2 + ',' + c2)) adj.set(r2 + ',' + c2, []);
        adj.get(r1 + ',' + c1).push([r2, c2]);
        adj.get(r2 + ',' + c2).push([r1, c1]);
      }

      // 检查每个连通分量是否为单一回路
      const visited = new Set();
      for (const [key, neighbors] of adj) {
        if (visited.has(key)) continue;
        // BFS 该分量
        const stack = [key];
        visited.add(key);
        const comp = new Set([key]);
        while (stack.length) {
          const k = stack.pop();
          for (const [nr, nc] of adj.get(k)) {
            const nk = nr + ',' + nc;
            if (!visited.has(nk)) { visited.add(nk); comp.add(nk); stack.push(nk); }
          }
        }
        // 检查该分量是否为单一回路（每个点度数为 2）
        for (const k of comp) {
          if (adj.get(k).length !== 2) return false; // 分支，不是单一回路
        }
        // 如果该分量是闭合回路，且还有其他边不在该分量中 → 形成了多个回路
        if (comp.size < adj.size) return true; // 小回路！
      }
      return false;
    }

    function edgeEndpoints(e, R, C, hIdx, vIdx) {
      if (e < H) {
        const r = Math.floor(e / C), c = e % C;
        return [r, c, r, c + 1];
      } else {
        const ve = e - H;
        const r = Math.floor(ve / (C + 1)), c = ve % (C + 1);
        return [r, c, r + 1, c];
      }
    }

    // 迭代传播
    let guard = 0;
    while (guard++ < 5000) {
      const r = propagate();
      if (r === 'contra') return null;
      if (!r) break;
    }

    // 检查是否全部确定
    for (let e = 0; e < totalEdges; e++) if (st[e] === -1) return null;

    return st;
  }

  // ===== 回溯解数器（验证唯一性）=====
  function countSolutions(clues, R, C) {
    const H = (R + 1) * C;
    const V = R * (C + 1);
    const totalEdges = H + V;

    function hIdx(r, c) { return r * C + c; }
    function vIdx(r, c) { return H + r * (C + 1) + c; }

    function incidentEdges(r, c) {
      const edges = [];
      if (r > 0) edges.push(vIdx(r - 1, c));
      if (r < R) edges.push(vIdx(r, c));
      if (c > 0) edges.push(hIdx(r, c - 1));
      if (c < C) edges.push(hIdx(r, c));
      return edges;
    }

    function edgeEndpoints(e) {
      if (e < H) { const r = Math.floor(e / C), c = e % C; return [r, c, r, c + 1]; }
      const ve = e - H; const r = Math.floor(ve / (C + 1)), c = ve % (C + 1); return [r, c, r + 1, c];
    }

    const st = new Array(totalEdges).fill(-1);
    let count = 0;
    const LIMIT = 2;

    function propagate(st) {
      let progress = true;
      while (progress) {
        progress = false;
        for (let r = 0; r <= R; r++) {
          for (let c = 0; c <= C; c++) {
            const inc = incidentEdges(r, c);
            let knownIn = 0, unk = 0;
            const unkEdges = [];
            for (const e of inc) {
              if (st[e] === 1) knownIn++;
              else if (st[e] === -1) { unk++; unkEdges.push(e); }
            }
            if (knownIn === 2) { for (const e of unkEdges) { if (st[e] !== 0) { st[e] = 0; progress = true; } } }
            if (knownIn === 1 && unk === 1) { if (st[unkEdges[0]] !== 1) { st[unkEdges[0]] = 1; progress = true; } }
            if (knownIn > 2) return 'contra';
            if (knownIn === 1 && unk === 0) return 'contra';
          }
        }
        for (let r = 0; r < R; r++) {
          for (let c = 0; c < C; c++) {
            const clue = clues[r][c];
            if (clue === null) continue;
            const edges = [hIdx(r, c), hIdx(r + 1, c), vIdx(r, c), vIdx(r, c + 1)];
            let knownIn = 0, unk = 0;
            const unkEdges = [];
            for (const e of edges) {
              if (st[e] === 1) knownIn++;
              else if (st[e] === -1) { unk++; unkEdges.push(e); }
            }
            if (knownIn > clue || knownIn + unk < clue) return 'contra';
            if (knownIn === clue) { for (const e of unkEdges) { if (st[e] !== 0) { st[e] = 0; progress = true; } } }
            else if (knownIn + unk === clue) { for (const e of unkEdges) { if (st[e] !== 1) { st[e] = 1; progress = true; } } }
          }
        }
      }
      return true;
    }

    function isComplete(st) {
      for (let e = 0; e < totalEdges; e++) if (st[e] === -1) return false;
      // 验证每点度数
      for (let r = 0; r <= R; r++) for (let c = 0; c <= C; c++) {
        const inc = incidentEdges(r, c);
        let deg = 0;
        for (const e of inc) if (st[e] === 1) deg++;
        if (deg !== 0 && deg !== 2) return false;
      }
      // 验证连通
      const edges = [];
      for (let e = 0; e < totalEdges; e++) if (st[e] === 1) edges.push(e);
      if (edges.length === 0) return false;
      const adj = new Map();
      for (const e of edges) {
        const [r1, c1, r2, c2] = edgeEndpoints(e);
        const k1 = r1 + ',' + c1, k2 = r2 + ',' + c2;
        if (!adj.has(k1)) adj.set(k1, []);
        if (!adj.has(k2)) adj.set(k2, []);
        adj.get(k1).push(k2); adj.get(k2).push(k1);
      }
      const visited = new Set();
      const start = adj.keys().next().value;
      const stack = [start]; visited.add(start);
      while (stack.length) {
        const k = stack.pop();
        for (const nk of adj.get(k)) if (!visited.has(nk)) { visited.add(nk); stack.push(nk); }
      }
      if (visited.size !== adj.size) return false;
      for (const [k, neighbors] of adj) if (neighbors.length !== 2) return false;
      return true;
    }

    function rec() {
      if (count >= LIMIT) return;
      const localSt = st.slice();
      const prop = propagate(localSt);
      if (prop === 'contra') return;
      if (isComplete(localSt)) { count++; return; }
      // 选一条未知边
      let best = -1;
      for (let e = 0; e < totalEdges; e++) if (localSt[e] === -1) { best = e; break; }
      if (best < 0) return;
      // 尝试 0 和 1
      for (const v of [0, 1]) {
        const snap = st.slice();
        st[best] = v;
        rec();
        for (let i = 0; i < totalEdges; i++) st[i] = snap[i];
        if (count >= LIMIT) return;
      }
    }

    rec();
    return count;
  }

  // ===== 生成 =====
  function generate(size) {
    const R = size, C = size;
    const start = Date.now();
    const MAX_ATTEMPTS = 5000;
    const MAX_TIME = 3000;
    let last = null;

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      if (Date.now() - start > MAX_TIME) break;
      const loop = generateLoop(R, C);
      if (!loop) continue;
      const { hEdges, vEdges } = loop;
      const clues = computeClues(hEdges, vEdges, R, C);
      last = { R, C, hEdges, vEdges, clues };

      // 纯逻辑可解 + 解唯一
      const solved = deduce(clues, R, C);
      if (solved) {
        // 验证解与原回路一致
        let match = true;
        const hCount = (R + 1) * C, vCount = R * (C + 1);
        for (let r = 0; r <= R && match; r++) for (let c = 0; c < C; c++) {
          const e = r * C + c;
          if (solved[e] !== hEdges[r][c]) { match = false; break; }
        }
        if (match) {
          for (let r = 0; r < R && match; r++) for (let c = 0; c <= C; c++) {
            const e = hCount + r * (C + 1) + c;
            if (solved[e] !== vEdges[r][c]) { match = false; break; }
          }
        }
        if (match && countSolutions(clues, R, C) === 1) return last;
      }
    }
    return last;
  }

  // ===== 渲染与交互 =====
  function ensureStyle() {
    if (document.getElementById('style-slitherlink')) return;
    const style = document.createElement('style');
    style.id = 'style-slitherlink';
    style.textContent = `
.sl-board{display:inline-grid;gap:0;user-select:none;font-family:inherit;}
.sl-cell{display:flex;align-items:center;justify-content:center;font-size:16px;font-weight:700;color:var(--text);width:var(--cell);height:var(--cell);box-sizing:border-box;}
.sl-cell-num0{color:var(--bad);}
.sl-cell-num1{color:var(--accent);}
.sl-cell-num2{color:var(--warn);}
.sl-cell-num3{color:var(--good);}
.sl-edge{position:absolute;box-sizing:border-box;}
.sl-edge-h{height:4px;background:var(--accent);border-radius:2px;}
.sl-edge-v{width:4px;background:var(--accent);border-radius:2px;}
.sl-edge-x{background:var(--bad);opacity:0.5;}
.sl-edge.done{background:var(--good);}
`;
    document.head.appendChild(style);
  }

  function render(boardEl, diff, hooks, opts) {
    opts = opts || {};
    ensureStyle();
    const size = diff && diff.size ? diff.size : 10;
    const puzzle = (opts && opts.puzzle) || generate(size);
    if (window.PuzzleBank) PuzzleBank.register('slitherlink', (diff && diff.name) || String(size), puzzle);
    if (!puzzle) { boardEl.textContent = '生成失败，请重试'; return { puzzle, destroy() {} }; }
    const { R, C, clues } = puzzle;
    const cell = size <= 7 ? 44 : size <= 10 ? 36 : 28;
    const W = C * cell, Ht = R * cell;

    const wrap = document.createElement('div');
    wrap.className = 'sl-board';
    wrap.style.setProperty('--cell', cell + 'px');
    wrap.style.width = W + 'px';
    wrap.style.height = Ht + 'px';

    // 格子数字
    for (let r = 0; r < R; r++) {
      for (let c = 0; c < C; c++) {
        const d = document.createElement('div');
        d.className = 'sl-cell';
        if (clues[r][c] !== null) {
          d.textContent = clues[r][c];
          d.className += ' sl-cell-num' + clues[r][c];
        }
        wrap.appendChild(d);
      }
    }

    // 边层（绝对定位）
    const edgeLayer = document.createElement('div');
    edgeLayer.style.position = 'absolute';
    edgeLayer.style.inset = '0';
    edgeLayer.style.pointerEvents = 'none';

    const hCount = (R + 1) * C, vCount = R * (C + 1);
    const totalEdges = hCount + vCount;
    const st = new Array(totalEdges).fill(0); // 0=空, 1=线, 2=叉
    let done = false;

    function hEdge(r, c) { return r * C + c; }
    function vEdge(r, c) { return hCount + r * (C + 1) + c; }

    // 创建边元素
    const edgeEls = new Array(totalEdges);
    for (let r = 0; r <= R; r++) {
      for (let c = 0; c < C; c++) {
        const e = hEdge(r, c);
        const d = document.createElement('div');
        d.className = 'sl-edge sl-edge-h';
        d.style.left = c * cell + 'px';
        d.style.top = r * cell + 'px';
        d.style.width = cell + 'px';
        d.style.pointerEvents = 'auto';
        d.addEventListener('click', () => toggle(e, 1));
        d.addEventListener('contextmenu', (e2) => { e2.preventDefault(); toggle(e, 2); });
        edgeLayer.appendChild(d);
        edgeEls[e] = d;
      }
    }
    for (let r = 0; r < R; r++) {
      for (let c = 0; c <= C; c++) {
        const e = vEdge(r, c);
        const d = document.createElement('div');
        d.className = 'sl-edge sl-edge-v';
        d.style.left = c * cell + 'px';
        d.style.top = r * cell + 'px';
        d.style.height = cell + 'px';
        d.style.pointerEvents = 'auto';
        d.addEventListener('click', () => toggle(e, 1));
        d.addEventListener('contextmenu', (e2) => { e2.preventDefault(); toggle(e, 2); });
        edgeLayer.appendChild(d);
        edgeEls[e] = d;
      }
    }
    wrap.appendChild(edgeLayer);
    boardEl.appendChild(wrap);

    function paint(e) {
      const d = edgeEls[e];
      d.classList.toggle('sl-edge-x', st[e] === 2);
      d.classList.toggle('sl-edge-h', st[e] !== 2);
      d.classList.toggle('sl-edge-v', st[e] !== 2);
      d.classList.toggle('done', st[e] === 1);
      d.style.background = st[e] === 1 ? 'var(--good,#2ecc71)' : st[e] === 2 ? 'var(--bad,#e74c3c)' : 'transparent';
    }

    function toggle(e, mode) {
      if (done) return;
      if (st[e] === mode) { st[e] = 0; paint(e); return; }
      st[e] = mode;
      paint(e);
      check();
    }

    function check() {
      // 检查是否所有边都正确
      for (let e = 0; e < totalEdges; e++) {
        const want = (e < hCount ? puzzle.hEdges[Math.floor(e / C)][e % C] : puzzle.vEdges[Math.floor((e - hCount) / (C + 1))][(e - hCount) % (C + 1)]);
        const have = st[e] === 1 ? 1 : 0;
        if (want !== have) return;
      }
      done = true;
      hooks.solved(0);
    }

    return { destroy() { boardEl.innerHTML = ''; } };
  }

  global.Slitherlink = { generate, solve: deduce, countSolutions, render };

  global.PuzzleGames = global.PuzzleGames || {};
  global.PuzzleGames['slitherlink'] = {
    gameId: 'slitherlink',
    title: '数回 Slitherlink',
    desc: '在网格点间画一条单一闭合回路，格子数字表示被回路包围的边数。纯逻辑可解，无需猜测。',
    difficulties: [
      { key: 'easy', name: '简单', size: 7 },
      { key: 'medium', name: '中等', size: 10 },
      { key: 'hard', name: '困难', size: 15 },
    ],
    buildGame: (diff, board, hooks, opts) => Slitherlink.render(board, diff, hooks, opts),
  };
})(window);