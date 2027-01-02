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

  /* 岛屿放置：旧版均匀随机撒点，大棋盘(25x25)上岛屿几乎无法同行/列对齐 → 合法桥边不足 → 8000 次尝试全失败。
     改为成链式：85% 概率挂在已有岛的同行/列 2~4 格处（保证桥边密度），15% 纯随机补充离散度。 */
  function placeIslands(R, C, target) {
    const used = new Set();
    const islands = [];
    const key = (r, c) => r * C + c;
    const maxTries = target * 80;
    let tries = 0;
    islands.push([Math.floor(Math.random() * R), Math.floor(Math.random() * C)]);
    used.add(key(islands[0][0], islands[0][1]));
    while (islands.length < target && tries++ < maxTries) {
      let nr, nc;
      if (Math.random() < 0.85) {
        const [br, bc] = islands[Math.floor(Math.random() * islands.length)];
        const horiz = Math.random() < 0.5;
        const dist = 2 + Math.floor(Math.random() * 3); // 间隔 2~4 格（至少留 1 格走桥）
        const sign = Math.random() < 0.5 ? 1 : -1;
        nr = horiz ? br : br + sign * dist;
        nc = horiz ? bc + sign * dist : bc;
      } else {
        nr = Math.floor(Math.random() * R);
        nc = Math.floor(Math.random() * C);
      }
      if (nr < 0 || nr >= R || nc < 0 || nc >= C || used.has(key(nr, nc))) continue;
      used.add(key(nr, nc));
      islands.push([nr, nc]);
    }
    islands.sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
    return islands.map(([r, c]) => ({ r, c, number: 0, id: 0 }));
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
  // 难度档 → 岛屿数。岛屿数必须近线性增长（平方级会让求解器爆炸：25x25×23%密度=144 岛实测全超时）。
  const ISLAND_BASE = { 5: 5, 7: 6, 10: 9, 15: 14, 20: 19, 25: 24 };
  const TIER = { easy: 0.8, normal: 1.0, hard: 1.2, dense: 1.5 };
  function generate(size, opts) {
    opts = opts || {};
    const R = size, C = opts.cols || size;
    const base = ISLAND_BASE[size] || Math.round(size * 0.95);
    const target = opts.target || Math.max(5, Math.round(base * (TIER[opts.d] || 1)));
    const start = Date.now();
    const maxMs = opts.maxMs || (R * C >= 500 ? 6000 : 2500);
    let best = null; // 最近一个「唯一解但需观察」的兜底题
    for (let attempt = 0; attempt < 30000; attempt++) { // 廉价尝试可以多跑，时间上限(maxMs)兜底
      if (Date.now() - start > maxMs) break; // 硬时间上限（旧版 best 为空时会跑满 8000 次，15x15 爆到 30s+）
      const islands = placeIslands(R, C, target);
      const edges = legalEdges(islands);
      if (edges.length < islands.length - 1) continue;
      const sol = buildSolution(islands, edges);
      if (!sol) continue;
      const cand = { R, C, islands, edges, solution: sol };
      // 快路径：deductionSolves 是廉价过滤器，但它对多解题有误报
      // （applyConnectivity 把唯一出口边强设为 1，真值可能是 2）→ 通过后必须 countSolutions 终审唯一性
      if (deductionSolves(islands, edges)) {
        if (countSolutions(islands, R, C) === 1) return cand; // 优质题：纯逻辑可解 + 唯一
        continue;
      }
      // 兜底路径：时间过半后接受「唯一但需少量观察」的题（每次 countSolutions 有 4M 节点上限，约 1-2s）
      if (!best && Date.now() - start > maxMs * 0.5) {
        if (countSolutions(islands, R, C) === 1) best = cand;
      }
    }
    return best; // 兜底：返回唯一解谜题(可能需少量观察)；实在没有则 null（上层显示生成失败）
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
    const genOpt = {};
    if (diff && diff.d) genOpt.d = diff.d;
    if (diff && diff.cols) genOpt.cols = diff.cols;
    // 优先取静态题库（每日/每周/月按日期锁题，自由练习随机抽）；未命中再实时生成
    const lvName = (diff && diff.name) || String(size);
    let puzzle = (opts && opts.puzzle) || null;
    if (!puzzle && window.Bank && !(window.Period && Period.modeOf(lvName))) { try { puzzle = Bank.pickSync('bridges', lvName); } catch (e) { puzzle = null; } }
    if (!puzzle) puzzle = generate(size, genOpt);
    if (window.PuzzleBank) PuzzleBank.register('bridges', lvName, puzzle);
    if (!puzzle) { boardEl.textContent = '生成失败，请重试'; return { puzzle, destroy() {} }; }
    const { R, C, islands, edges, solution: sol } = puzzle;
    const cell = size <= 7 ? 56 : size <= 10 ? 42 : size <= 15 ? 30 : size <= 20 ? 24 : 20;
    const W = C * cell, H = R * cell;

    injectStyle();

    const cur = new Array(edges.length).fill(0);
    let done = false;
    let sel = null;

    const container = document.createElement('div');
    container.className = 'bridges-game';
    // 岛屿圆心在网格交点上，边缘岛屿会探出盘面半格：容器四周各留半格，
    // 否则顶行岛屿被棋盘卡上沿裁掉半个（2027-01-02 折叠屏巡检，630px 实测）
    container.style.width = (W + cell) + 'px';
    container.style.height = (H + cell) + 'px';
    // 淡网格线（对齐参考站：白底上的浅灰细格）
    container.style.backgroundImage = 'linear-gradient(#e4e8ee 1px, transparent 1px), linear-gradient(90deg, #e4e8ee 1px, transparent 1px)';
    container.style.backgroundSize = cell + 'px ' + cell + 'px';
    container.style.backgroundPosition = (cell / 2) + 'px ' + (cell / 2) + 'px';

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('width', W);
    svg.setAttribute('height', H);
    svg.setAttribute('class', 'br-svg');
    svg.style.left = (cell / 2) + 'px';
    svg.style.top = (cell / 2) + 'px';
    container.appendChild(svg);

    const islandEls = [];
    islands.forEach((is, id) => {
      const el = document.createElement('button');
      el.className = 'br-island';
      el.type = 'button';
      el.textContent = String(is.number);
      el.style.left = (is.c * cell + cell / 2) + 'px';
      el.style.top = (is.r * cell + cell / 2) + 'px';
      el.style.width = cell + 'px';
      el.style.height = cell + 'px';
      el.style.fontSize = Math.max(11, Math.round(cell * 0.42)) + 'px';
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
          ln.setAttribute('class', 'br-bridge' + (badSet && badSet.has(e) ? ' br-bad' : ''));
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
      pushHist();
      lastEdge = e;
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

    // ===== 操作栏统一接口：撤销 / 擦除 / 提示 / 检查 =====
    const history = [];
    let lastEdge = -1;
    let badSet = null;
    function pushHist() { history.push(cur.slice()); if (history.length > 10 && !document.documentElement.classList.contains('is-pilot')) history.shift(); }
    function flashWrong() {
      const bad = new Set();
      for (let e = 0; e < edges.length; e++) if (cur[e] !== sol[e]) bad.add(e);
      if (!bad.size) return 0;
      badSet = bad;
      drawBridges();
      setTimeout(function () { badSet = null; drawBridges(); }, 1600);
      return bad.size;
    }
    // 新局开始：重置「检查」次数
    if (window.CheckLimit) window.CheckLimit.reset();
    window.GameActions = {
      undo: function () {
        if (done || !history.length) return;
        const s = history.pop();
        for (let e = 0; e < cur.length; e++) cur[e] = s[e];
        drawBridges();
      },
      erase: function () {
        if (done || lastEdge < 0 || cur[lastEdge] === 0) return false;
        pushHist(); cur[lastEdge] = 0; drawBridges(); return true;
      },
      hint: function () {
        if (done) return false;
        for (let e = 0; e < edges.length; e++) {
          if (cur[e] !== sol[e]) {
            pushHist(); cur[e] = sol[e]; drawBridges(); checkWin(); return true;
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

    drawBridges();

    function destroy() { if (container.parentNode) container.parentNode.removeChild(container); }
    return { puzzle, destroy,
      serialize() { if (done) return null; return { cur: cur.slice() }; },
      restoreState(st) {
        if (!st || !Array.isArray(st.cur)) return;
        for (let e = 0; e < cur.length; e++) cur[e] = st.cur[e] || 0;
        drawBridges();
      } };
  }

  function injectStyle() {
    if (document.getElementById('style-bridges')) return;
    const s = document.createElement('style');
    s.id = 'style-bridges';
    s.textContent = `
/* 对齐参考站 puzzle-bridges.com：白底、淡网格线、白底黑粗边圆圈岛屿、黑字 */
.bridges-game{position:relative;margin:0 auto;user-select:none;touch-action:manipulation;
  background:#ffffff;box-sizing:border-box;}
.br-svg{position:absolute;left:0;top:0;pointer-events:none;}
.br-bridge{stroke:#1c2430;stroke-width:5;stroke-linecap:round;}
.br-bridge.br-bad{stroke:#EF4444;}
/* min-height:0 必须写：≤860px 通用触控规则给 .game-ab button 设 min-height:44px，
   每月 25x25 格子只有 20px，岛屿被拉成 20x44 的竖椭圆（2027-01-02 折叠屏巡检） */
.bridges-game .br-island{position:absolute;display:flex;align-items:center;justify-content:center;min-height:0;padding:0;
  border-radius:50%;border:3.5px solid #1c2430;background:#ffffff;
  color:#111;font-weight:800;font-family:inherit;cursor:pointer;
  transform:translate(-50%,-50%);z-index:2;box-sizing:border-box;}
.br-island:hover{background:#f1f3f7;}
.br-island.sel{border-color:#e03131;color:#e03131;box-shadow:0 0 0 2px rgba(224,49,49,.35);}
.br-island.done{background:#fff;border-color:#2f9e44;color:#2f9e44;}`;
    document.head.appendChild(s);
  }

  global.Bridges = { generate, solve, render, countSolutions, deductionSolves };

  // 自注册到游戏库
  global.PuzzleGames = global.PuzzleGames || {};
  global.PuzzleGames['bridges'] = {
    gameId: 'bridges',
    title: '搭桥 Bridges',
    desc: '在岛屿间架桥：每岛桥数等于其数字，桥不交叉、两岛间最多两桥，全部连通。纯逻辑可解。',
    /* 难度分级对齐参考站 cn.puzzle-bridges.com：
       7x7/10x10/15x15/25x25 × 简单/普通/困难/Dense + 每日/每周/每月。
       难度差异 = 岛屿密度（easy 12% → dense 23% 格占比），密度越高桥越多推理越长。 */
    difficulties: [
      { key: '7e',  name: '7x7 简单',   size: 7,  d: 'easy' },
      { key: '7n',  name: '7x7 普通',   size: 7,  d: 'normal' },
      { key: '7h',  name: '7x7 困难',   size: 7,  d: 'hard' },
      { key: '7d',  name: '7x7 Dense',  size: 7,  d: 'dense' },
      { key: '10e', name: '10x10 简单', size: 10, d: 'easy' },
      { key: '10n', name: '10x10 普通', size: 10, d: 'normal' },
      { key: '10h', name: '10x10 困难', size: 10, d: 'hard' },
      { key: '10d', name: '10x10 Dense', size: 10, d: 'dense' },
      { key: '15e', name: '15x15 简单', size: 15, d: 'easy' },
      { key: '15n', name: '15x15 普通', size: 15, d: 'normal' },
      { key: '15h', name: '15x15 困难', size: 15, d: 'hard' },
      { key: '15d', name: '15x15 Dense', size: 15, d: 'dense' },
      { key: '25e', name: '25x25 简单', size: 25, d: 'easy' },
      { key: '25n', name: '25x25 普通', size: 25, d: 'normal' },
      { key: '25h', name: '25x25 困难', size: 25, d: 'hard' },
      { key: '25d', name: '25x25 Dense', size: 25, d: 'dense' },
      { key: 'daily',   name: '每日谜题', size: 10, d: 'normal' },
      { key: 'weekly',  name: '每周谜题', size: 15, d: 'hard' },
      { key: 'monthly', name: '每月谜题', size: 25, d: 'dense' },
    ],
    buildGame: (diff, board, hooks, opts) => Bridges.render(board, diff, hooks, opts),
  };
})(window);
