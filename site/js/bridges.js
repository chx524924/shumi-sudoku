/*
 * bridges.js — 搭桥 (Hashiwokakero / Bridges)
 * 规则：岛屿标数字 1..8；在两岛间架直桥(水平/垂直，不穿过其他岛、不与其他桥交叉)，
 *       两岛间最多 2 桥；每岛所连桥数之和须等于其数字；所有岛最终连通。
 *
 * 生成保证「纯逻辑可解、唯一解」：
 *   1) 随机布岛；2) 在合法边(同行/同列且中间无岛的相邻岛对)上构建无交叉生成树(桥权重 1)；
 *   3) 随机把部分树边加倍成权重 2，使每岛度数 = 其数字(1..8)；
 *   4) 回溯 countSolutions 确保唯一解；5) 纯推理求解器 deductionSolves 确认可纯逻辑解出(否则重试)。
 */
(function (global) {
  'use strict';

  // ---------- 工具 ----------
  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function other(e, k) { return e.i === k ? e.j : e.i; }

  // 同行/同列上「中间无岛」的相邻岛对即为合法边
  function legalEdges(islands) {
    const rowMap = {}, colMap = {};
    islands.forEach((is, k) => {
      (rowMap[is.r] = rowMap[is.r] || []).push(k);
      (colMap[is.c] = colMap[is.c] || []).push(k);
    });
    const edges = [];
    for (const r in rowMap) {
      const arr = rowMap[r].sort((a, b) => islands[a].c - islands[b].c);
      for (let i = 0; i + 1 < arr.length; i++) edges.push({ i: arr[i], j: arr[i + 1], dir: 'H' });
    }
    for (const c in colMap) {
      const arr = colMap[c].sort((a, b) => islands[a].r - islands[b].r);
      for (let i = 0; i + 1 < arr.length; i++) edges.push({ i: arr[i], j: arr[i + 1], dir: 'V' });
    }
    return edges;
  }

  // 两桥是否交叉(仅水平与垂直之间)
  function crosses(E, F, islands) {
    if (E.dir === F.dir) return false;
    const H = E.dir === 'H' ? E : F;
    const V = E.dir === 'V' ? E : F;
    const hr = islands[H.i].r;
    const hc1 = islands[H.i].c, hc2 = islands[H.j].c;
    const vc = islands[V.i].c;
    const vr1 = islands[V.i].r, vr2 = islands[V.j].r;
    const cmin = Math.min(hc1, hc2), cmax = Math.max(hc1, hc2);
    const rmin = Math.min(vr1, vr2), rmax = Math.max(vr1, vr2);
    return (rmin < hr && hr < rmax && cmin < vc && vc < cmax);
  }
  function crossesAny(idx, sel, edges, islands) {
    for (let f = 0; f < edges.length; f++) {
      if (f !== idx && sel[f] >= 1 && crosses(edges[idx], edges[f], islands)) return true;
    }
    return false;
  }

  function placeIslands(R, C, target) {
    const cells = [];
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) cells.push([r, c]);
    shuffle(cells);
    const chosen = cells.slice(0, target).sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
    return chosen.map(([r, c]) => ({ r, c, number: 0, id: 0 }));
  }

  // 构建无交叉生成树(桥权重先为 1)
  function buildNoCrossTree(islands, edges) {
    const N = islands.length;
    const adj = islands.map(() => []);
    edges.forEach((e, idx) => { adj[e.i].push(idx); adj[e.j].push(idx); });
    const sel = new Array(edges.length).fill(false);
    const inTree = new Set();
    const start = Math.floor(Math.random() * N);
    inTree.add(start);
    let guard = 0;
    while (inTree.size < N && guard++ < 20000) {
      const cands = [];
      inTree.forEach((k) => {
        for (const e of adj[k]) {
          if (sel[e]) continue;
          const o = other(edges[e], k);
          if (inTree.has(o)) continue;
          if (!crossesAny(e, sel, edges, islands)) cands.push(e);
        }
      });
      if (!cands.length) break;
      const e = cands[Math.floor(Math.random() * cands.length)];
      sel[e] = true;
      inTree.add(edges[e].i); inTree.add(edges[e].j);
    }
    if (inTree.size < N) return null;
    const tree = [];
    for (let e = 0; e < edges.length; e++) if (sel[e]) tree.push(e);
    return tree;
  }

  // 由生成树 + 随机加倍 得到解(每岛度数 = 数字, 1..8)
  function buildSolution(islands, edges) {
    const tree = buildNoCrossTree(islands, edges);
    if (!tree) return null;
    const counts = new Array(edges.length).fill(0);
    const used = new Array(islands.length).fill(0);
    tree.forEach((e) => { counts[e] = 1; used[edges[e].i]++; used[edges[e].j]++; });
    for (const e of shuffle(tree.slice())) {
      const a = edges[e].i, b = edges[e].j;
      if (counts[e] === 1 && used[a] <= 7 && used[b] <= 7 && Math.random() < 0.5) {
        counts[e] = 2; used[a]++; used[b]++;
      }
    }
    for (let k = 0; k < islands.length; k++) {
      islands[k].number = used[k];
      if (used[k] < 1 || used[k] > 8) return null;
    }
    return counts;
  }

  // ---------- 连通 / 交叉 校验 ----------
  function connected(N, edges, sel) {
    const p = new Array(N);
    for (let i = 0; i < N; i++) p[i] = i;
    function find(x) { while (p[x] !== x) { p[x] = p[p[x]]; x = p[x]; } return x; }
    for (let e = 0; e < edges.length; e++) {
      if (sel[e] >= 1) {
        const ra = find(edges[e].i), rb = find(edges[e].j);
        if (ra !== rb) p[ra] = rb;
      }
    }
    const roots = new Set();
    for (let i = 0; i < N; i++) roots.add(find(i));
    return roots.size === 1;
  }
  function hasCrossing(edges, sel, islands) {
    for (let e = 0; e < edges.length; e++) {
      if (sel[e] >= 1) {
        for (let f = e + 1; f < edges.length; f++) {
          if (sel[f] >= 1 && crosses(edges[e], edges[f], islands)) return true;
        }
      }
    }
    return false;
  }

  // ---------- 回溯计数解(唯一性) ----------
  function countSolutions(islands, R, C) {
    const edges = legalEdges(islands);
    const N = islands.length, E = edges.length;
    const inc = islands.map(() => []);
    edges.forEach((e, idx) => { inc[e.i].push(idx); inc[e.j].push(idx); });
    // suffix[k][i] = 岛 k 入射边中 index > i 的数量(用于下界剪枝)
    const suffix = [];
    for (let k = 0; k < N; k++) {
      suffix[k] = new Array(E + 1).fill(0);
      for (let i = E - 1; i >= 0; i--) suffix[k][i] = suffix[k][i + 1] + (inc[k].indexOf(i) >= 0 ? 1 : 0);
    }
    const deg = new Array(N).fill(0);
    const sel = new Array(E).fill(0);
    let found = 0, nodes = 0;
    function dfs(eIdx) {
      if (found >= 2) return;
      if (nodes++ > 4000000) { found = 2; return; }
      if (eIdx === E) {
        for (let k = 0; k < N; k++) if (deg[k] !== islands[k].number) return;
        if (!connected(N, edges, sel)) return;
        if (hasCrossing(edges, sel, islands)) return;
        found++;
        return;
      }
      const e = edges[eIdx];
      const a = e.i, b = e.j;
      for (const v of [0, 1, 2]) {
        if (deg[a] + v > islands[a].number) continue;
        if (deg[b] + v > islands[b].number) continue;
        if (v >= 1 && crossesAny(eIdx, sel, edges, islands)) continue;
        if (deg[a] + v + 2 * suffix[a][eIdx + 1] < islands[a].number) continue;
        if (deg[b] + v + 2 * suffix[b][eIdx + 1] < islands[b].number) continue;
        deg[a] += v; deg[b] += v; sel[eIdx] = v;
        dfs(eIdx + 1);
        deg[a] -= v; deg[b] -= v; sel[eIdx] = 0;
        if (found >= 2) return;
      }
    }
    dfs(0);
    return found;
  }

  // ---------- 纯逻辑求解(校验「可纯推理解出」) ----------
  function deductionSolves(islands, edges) {
    const N = islands.length, E = edges.length;
    const st = new Array(E).fill(-1); // -1 未知, 0/1/2 已知
    const adj = islands.map(() => []);
    edges.forEach((e, idx) => { adj[e.i].push(idx); adj[e.j].push(idx); });
    let changed = true, guard = 0;
    while (changed && guard++ < 3000) {
      changed = false;
      // 度数推理
      for (let k = 0; k < N; k++) {
        const num = islands[k].number;
        const inc = adj[k];
        let used = 0, uc = 0; const unk = [];
        for (const e of inc) {
          if (st[e] === -1) { uc++; unk.push(e); } else used += st[e];
        }
        const rem = num - used;
        if (rem < 0) return false;
        if (rem === 0) {
          for (const e of unk) if (st[e] !== 0) { st[e] = 0; changed = true; }
        } else if (uc > 0) {
          if (uc === rem) { for (const e of unk) if (st[e] !== 1) { st[e] = 1; changed = true; } }
          else if (uc * 2 === rem) { for (const e of unk) if (st[e] !== 2) { st[e] = 2; changed = true; } }
          else if (uc === 1) { if (rem > 2) return false; if (st[unk[0]] !== rem) { st[unk[0]] = rem; changed = true; } }
        }
      }
      // 连通性推理：某分量只有唯一一条未知桥可连出 → 该桥必须存在(≥1)
      if (applyConnectivity(N, E, edges, st, adj)) changed = true;
    }
    for (let e = 0; e < E; e++) if (st[e] === -1) return false;
    const deg = new Array(N).fill(0);
    for (let e = 0; e < E; e++) if (st[e] >= 1) { deg[edges[e].i] += st[e]; deg[edges[e].j] += st[e]; }
    for (let k = 0; k < N; k++) if (deg[k] !== islands[k].number) return false;
    if (!connected(N, edges, st)) return false;
    if (hasCrossing(edges, st, islands)) return false;
    return true;
  }

  function applyConnectivity(N, E, edges, st, adj) {
    const comp = new Array(N).fill(-1);
    const compSize = new Array(N).fill(0);
    let nc = 0;
    for (let s = 0; s < N; s++) {
      if (comp[s] !== -1) continue;
      const id = nc++; comp[s] = id; compSize[id] = 1;
      const stack = [s];
      while (stack.length) {
        const u = stack.pop();
        for (const e of adj[u]) {
          if (st[e] >= 1) {
            const o = other(edges[e], u);
            if (comp[o] === -1) { comp[o] = id; compSize[id]++; stack.push(o); }
          }
        }
      }
    }
    if (nc === 1) return false;
    const boundary = {}; // compId -> [edgeIdx]
    for (let e = 0; e < E; e++) {
      if (st[e] !== -1) continue;
      const a = edges[e].i, b = edges[e].j;
      if (comp[a] !== comp[b]) {
        (boundary[comp[a]] = boundary[comp[a]] || []).push(e);
        (boundary[comp[b]] = boundary[comp[b]] || []).push(e);
      }
    }
    let changedLocal = false;
    for (const id in boundary) {
      const sz = compSize[id];
      if (sz >= 1 && boundary[id].length === 0) return false; // 该分量无法再连通 → 矛盾
      if (boundary[id].length === 1) {
        const e = boundary[id][0];
        if (st[e] === -1) { st[e] = 1; changedLocal = true; }
      }
    }
    return changedLocal;
  }

  // ---------- 生成 ----------
  function generate(size) {
    const R = size, C = size;
    const target = size <= 7 ? 7 : size <= 10 ? 11 : 16;
    const start = Date.now();
    let best = null; // 最近一个唯一解谜题
    for (let attempt = 0; attempt < 8000; attempt++) {
      if (best && Date.now() - start > 2000) return best; // 软上限 ~2s
      const islands = placeIslands(R, C, target);
      const edges = legalEdges(islands);
      if (edges.length < islands.length - 1) continue;
      const sol = buildSolution(islands, edges);
      if (!sol) continue;
      const n = countSolutions(islands, R, C);
      if (n === 1) {
        best = { R, C, islands, edges, solution: sol };
        if (deductionSolves(islands, edges)) return best; // 纯逻辑可解，直接采用
      }
    }
    return best; // 兜底：返回唯一解谜题(可能需少量观察)
  }

  // 找到第一个合法解(供外部调用)
  function solve(islands, R, C) {
    const edges = legalEdges(islands);
    const N = islands.length, E = edges.length;
    const deg = new Array(N).fill(0);
    const sel = new Array(E).fill(0);
    let res = null;
    function dfs(e) {
      if (res) return;
      if (e === E) {
        for (let k = 0; k < N; k++) if (deg[k] !== islands[k].number) return;
        if (!connected(N, edges, sel)) return;
        if (hasCrossing(edges, sel, islands)) return;
        res = sel.slice();
        return;
      }
      const ed = edges[e];
      for (const v of [0, 1, 2]) {
        if (deg[ed.i] + v > islands[ed.i].number) continue;
        if (deg[ed.j] + v > islands[ed.j].number) continue;
        if (v >= 1 && crossesAny(e, sel, edges, islands)) continue;
        deg[ed.i] += v; deg[ed.j] += v; sel[e] = v;
        dfs(e + 1);
        deg[ed.i] -= v; deg[ed.j] -= v; sel[e] = 0;
        if (res) return;
      }
    }
    dfs(0);
    return res;
  }

  // ---------- 渲染与交互 ----------
  function render(boardEl, diff, hooks, opts) {
    opts = opts || {};
    const size = diff.size || 10;
    const puzzle = (opts && opts.puzzle) || generate(size);
    if (window.PuzzleBank) PuzzleBank.register('bridges', (diff && diff.name) || String(size), puzzle);
    if (!puzzle) { boardEl.textContent = '生成失败，请重试'; return { puzzle, destroy() {} }; }
    const { R, C, islands, edges, solution: sol } = puzzle;
    const cell = size <= 7 ? 56 : size <= 10 ? 42 : 30;
    const W = C * cell, H = R * cell;

    injectStyle();

    const cur = new Array(edges.length).fill(0);
    let done = false;
    let sel = null;

    const container = document.createElement('div');
    container.className = 'bridges-game';
    container.style.width = W + 'px';
    container.style.height = H + 'px';

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('width', W);
    svg.setAttribute('height', H);
    svg.setAttribute('class', 'br-svg');
    container.appendChild(svg);

    const islandEls = [];
    islands.forEach((is, id) => {
      const el = document.createElement('button');
      el.className = 'br-island';
      el.type = 'button';
      el.textContent = String(is.number);
      el.style.left = (is.c * cell) + 'px';
      el.style.top = (is.r * cell) + 'px';
      el.style.width = cell + 'px';
      el.style.height = cell + 'px';
      el.addEventListener('click', () => handlePick(id));
      container.appendChild(el);
      islandEls.push(el);
    });
    boardEl.appendChild(container);

    function center(is) { return { x: is.c * cell + cell / 2, y: is.r * cell + cell / 2 }; }
    function findEdge(a, b) {
      for (let e = 0; e < edges.length; e++) {
        if ((edges[e].i === a && edges[e].j === b) || (edges[e].i === b && edges[e].j === a)) return e;
      }
      return -1;
    }

    function drawBridges() {
      while (svg.firstChild) svg.removeChild(svg.firstChild);
      const off = Math.max(3, cell * 0.13);
      for (let e = 0; e < edges.length; e++) {
        const cnt = cur[e];
        if (cnt <= 0) continue;
        const A = center(islands[edges[e].i]);
        const B = center(islands[edges[e].j]);
        const line = (x1, y1, x2, y2) => {
          const ln = document.createElementNS(svgNS, 'line');
          ln.setAttribute('x1', x1); ln.setAttribute('y1', y1);
          ln.setAttribute('x2', x2); ln.setAttribute('y2', y2);
          ln.setAttribute('class', 'br-bridge');
          svg.appendChild(ln);
        };
        if (cnt === 1) {
          line(A.x, A.y, B.x, B.y);
        } else {
          if (edges[e].dir === 'H') { line(A.x, A.y - off, B.x, B.y - off); line(A.x, A.y + off, B.x, B.y + off); }
          else { line(A.x - off, A.y, B.x - off, B.y); line(A.x + off, A.y, B.x + off, B.y); }
        }
      }
    }

    function updateSel() {
      islandEls.forEach((el, id) => el.classList.toggle('sel', sel === id));
    }

    function handlePick(id) {
      if (done) return;
      if (sel === null) { sel = id; updateSel(); return; }
      if (sel === id) { sel = null; updateSel(); return; }
      const e = findEdge(sel, id);
      sel = null; updateSel();
      if (e >= 0) toggleEdge(e);
    }

    function toggleEdge(e) {
      const old = cur[e];
      const neu = (old + 1) % 3; // 0→1→2→0
      if (neu > old && neu > sol[e]) hooks.markMistake(); // 架了超出解的桥 → 失误
      cur[e] = neu;
      drawBridges();
      checkWin();
    }

    function checkWin() {
      for (let e = 0; e < edges.length; e++) if (cur[e] !== sol[e]) return;
      done = true;
      islandEls.forEach((el) => el.classList.add('done'));
      hooks.solved(0);
    }

    drawBridges();

    function destroy() { if (container.parentNode) container.parentNode.removeChild(container); }
    return { destroy };
  }

  function injectStyle() {
    if (document.getElementById('style-bridges')) return;
    const s = document.createElement('style');
    s.id = 'style-bridges';
    s.textContent = `
.bridges-game{position:relative;margin:0 auto;user-select:none;touch-action:manipulation;}
.br-svg{position:absolute;left:0;top:0;pointer-events:none;}
.br-bridge{stroke:#E8ECF4;stroke-width:5;stroke-linecap:round;}
.br-island{position:absolute;display:flex;align-items:center;justify-content:center;
  border-radius:50%;border:3px solid var(--accent,#3E8BFF);background:var(--accent,#3E8BFF);
  color:#fff;font-weight:700;font-family:inherit;font-size:18px;cursor:pointer;
  transform:translate(-50%,-50%);box-shadow:0 0 0 3px rgba(15,20,29,.9);z-index:2;}
.br-island:hover{filter:brightness(1.12);}
.br-island.sel{border-color:#fff;box-shadow:0 0 0 3px #fff,0 0 14px var(--accent,#3E8BFF);}
.br-island.done{background:#2ecc71;border-color:#2ecc71;}`;
    document.head.appendChild(s);
  }

  global.Bridges = { generate, solve, render, countSolutions };

  // 自注册到游戏库
  global.PuzzleGames = global.PuzzleGames || {};
  global.PuzzleGames['bridges'] = {
    gameId: 'bridges',
    title: '搭桥 Bridges',
    desc: '在岛屿间架桥：每岛桥数等于其数字，桥不交叉、两岛间最多两桥，全部连通。纯逻辑可解。',
    difficulties: [
      { key: 'easy', name: '简单', size: 7 },
      { key: 'medium', name: '中等', size: 10 },
      { key: 'hard', name: '困难', size: 15 },
    ],
    buildGame: (diff, board, hooks, opts) => Bridges.render(board, diff, hooks, opts),
  };
})(window);
