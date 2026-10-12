/* ===== 数谜 ShuMi — 天才数独棋（九联数独）引擎 =====
 * 9 个标准 9x9 数独按 3x3 排列连接，相邻共享边界宫。
 * 棋盘 21x21=441 格。约束：每个数独的每行/每列/每宫 1-9 不重复（共享宫去重）。
 * 该引擎与 81 格引擎（sudoku-variants.js）完全独立。
 * 导出：global.GeniusEngine = { buildCtx, generate, countSolutions }
 */
(function (global) {
  'use strict';

  const N = 21;                 // 棋盘边长（格）
  const TOTAL = N * N;          // 441
  const ORIGINS = [[0,0],[0,6],[0,12],[6,0],[6,6],[6,12],[12,0],[12,6],[12,12]];
  const IDX = (r, c) => r * N + c     // (r,c) -> 全局索引 0..440
  const RC = (i) => ({ r: Math.floor(i / N), c: i % N });

  // 一个格子(r,c)属于哪些数独（返回数独下标数组）
  function cellSudokus(r, c) {
    const res = [];
    for (let k = 0; k < ORIGINS.length; k++) {
      const or = ORIGINS[k][0], oc = ORIGINS[k][1];
      if (r >= or && r < or + 9 && c >= oc && c < oc + 9) res.push(k);
    }
    return res;
  }

  // 预构建约束结构
  function buildCtx() {
    const groups = [];   // 每组是格索引数组
    const boxKeys = new Set();
    for (const [or, oc] of ORIGINS) {
      // 该数独的 9 行
      for (let dr = 0; dr < 9; dr++) {
        const g = [];
        for (let dc = 0; dc < 9; dc++) g.push(IDX(or + dr, oc + dc));
        groups.push(g);
      }
      // 该数独的 9 列
      for (let dc = 0; dc < 9; dc++) {
        const g = [];
        for (let dr = 0; dr < 9; dr++) g.push(IDX(or + dr, oc + dc));
        groups.push(g);
      }
      // 该数独的 9 宫（跨数独共享边界宫去重）
      for (let br = 0; br < 3; br++) for (let bc = 0; bc < 3; bc++) {
        const key = (or + br * 3) + ',' + (oc + bc * 3);
        if (boxKeys.has(key)) continue; // 相邻数独共享的边界宫
        boxKeys.add(key);
        const g = [];
        for (let dr = 0; dr < 3; dr++) for (let dc = 0; dc < 3; dc++) g.push(IDX(or + br * 3 + dr, oc + bc * 3 + dc));
        groups.push(g);
      }
    }
    // 每格所属组索引
    const cellGroups = Array.from({ length: TOTAL }, () => []);
    groups.forEach((g, gi) => g.forEach(i => cellGroups[i].push(gi)));
    // CSR 扁平版（求解器热路径用，避免反复遍历嵌套数组）
    const cgStart = new Int32Array(TOTAL + 1);
    for (let i = 0; i < TOTAL; i++) cgStart[i + 1] = cgStart[i] + cellGroups[i].length;
    const cgFlat = new Int32Array(cgStart[TOTAL]);
    { let p = 0; for (let i = 0; i < TOTAL; i++) for (const gi of cellGroups[i]) cgFlat[p++] = gi; }
    return { groups, cellGroups, boxKeys, cgStart, cgFlat };
  }

  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  // 位掩码工具：ALL=bit1..bit9，POP=位计数表（用于 MRV 选最少候选格）
  const ALL = 0x3FE;
  const POP = new Uint8Array(1024);
  for (let i = 0; i < 1024; i++) { let x = i, c = 0; while (x) { c += x & 1; x >>= 1; } POP[i] = c; }

  /* 快速填满完整解：9 张子盘按顺序填充，相邻盘共享的 3x3 宫由前一盘决定（作预置）。
     每张子盘只需一次 81 格位掩码 + MRV 随机回溯，比 441 格整体回溯快几个数量级。 */
  function fillGrid(ctx, g) {
    const out = (g && g.length === TOTAL) ? g : new Array(TOTAL).fill(0);
    for (let k = 0; k < 9; k++) {
      const or = ORIGINS[k][0], oc = ORIGINS[k][1];
      const rows = new Int32Array(9), cols = new Int32Array(9), boxs = new Int32Array(9);
      const cells = [];
      for (let dr = 0; dr < 9; dr++) for (let dc = 0; dc < 9; dc++) {
        const i = IDX(or + dr, oc + dc);
        cells.push(i);
        if (out[i]) {
          const b = 1 << out[i];
          rows[dr] |= b; cols[dc] |= b; boxs[((dr / 3) | 0) * 3 + ((dc / 3) | 0)] |= b;
        }
      }
      if (!fill81(out, or, oc, rows, cols, boxs, cells, 0)) return false;
    }
    return true;
  }

  // 单张 9x9 子盘的位掩码 + MRV 随机回溯填充
  function fill81(g, or, oc, rows, cols, boxs, cells, depth) {
    if (depth > 200) return false;
    let best = -1, bestMask = 0, bestCnt = 10;
    for (let t = 0; t < cells.length; t++) {
      const i = cells[t];
      if (g[i]) continue;
      const r = Math.floor(i / N) - or, c = (i % N) - oc;
      const m = ALL & ~(rows[r] | cols[c] | boxs[((r / 3) | 0) * 3 + ((c / 3) | 0)]);
      if (m === 0) return false;
      const cnt = POP[m];
      if (cnt < bestCnt) { bestCnt = cnt; best = i; bestMask = m; if (cnt === 1) break; }
    }
    if (best === -1) return true;   // 该子盘已填满
    const r = Math.floor(best / N) - or, c = (best % N) - oc;
    const bi = ((r / 3) | 0) * 3 + ((c / 3) | 0);
    const nums = shuffle([1,2,3,4,5,6,7,8,9]);
    for (const v of nums) {
      const bit = 1 << v;
      if (!(bestMask & bit)) continue;
      g[best] = v; rows[r] |= bit; cols[c] |= bit; boxs[bi] |= bit;
      if (fill81(g, or, oc, rows, cols, boxs, cells, depth + 1)) return true;
      g[best] = 0; rows[r] &= ~bit; cols[c] &= ~bit; boxs[bi] &= ~bit;
    }
    return false;
  }

  // 兼容旧调用（441 格朴素回溯，慢，仅作兜底）
  function fillGridLegacy(ctx, g, used) {
    for (let i = 0; i < TOTAL; i++) {
      if (g[i] !== 0) continue;
      const myGroups = ctx.cellGroups[i];
      const nums = shuffle([1,2,3,4,5,6,7,8,9]);
      outer: for (const v of nums) {
        const bit = 1 << v;
        for (const gi of myGroups) if (used[gi] & bit) continue outer;
        g[i] = v;
        for (const gi of myGroups) used[gi] |= bit;
        if (fillGridLegacy(ctx, g, used)) return true;
        g[i] = 0;
        for (const gi of myGroups) used[gi] &= ~bit;
      }
      return false;
    }
    return true;
  }

  /* ===== 高速解数器 =====
     441 格九联盘判断「是否唯一解」用朴素回溯要分钟级，这里用：
       ① 候选位掩码 cand[i]
       ② 每组每数字的候选计数 cnt[gi][v]（增量维护）
       ③ 显性唯一（cand 只剩 1 位）+ 隐性唯一（组内某数字只剩 1 格）传播
       ④ 传播不动了再用 MRV 回溯
     单次检查降到毫秒级，挖空才能挖到很低（提示数从 ~290 降到 ~100）。 */
  const _S = {
    ctx: null, ng: 0, cap: 1 << 18,
    g: new Uint8Array(TOTAL), cand: new Uint16Array(TOTAL),
    used: null, cnt: null,
    sCand: null, sCandOld: null, sCnt: null, sUsed: null, sUsedBit: null, sAsg: null,
    q: [], qn: 0, pCand: 0, pCnt: 0, pUsed: 0, pAsg: 0, nodes: 0,
  };

  function solverInit(ctx) {
    if (_S.ng !== ctx.groups.length) {
      _S.ng = ctx.groups.length;
      _S.used = new Uint16Array(_S.ng);
      _S.cnt = new Uint8Array(_S.ng * 10);
      _S.cap = 1 << 18;
      _S.sCand = new Int32Array(_S.cap); _S.sCandOld = new Uint16Array(_S.cap);
      _S.sCnt = new Int32Array(_S.cap); _S.sUsed = new Int32Array(_S.cap);
      _S.sUsedBit = new Int32Array(_S.cap); _S.sAsg = new Int32Array(_S.cap);
    }
    _S.ctx = ctx;
  }

  function solverGrow() {
    const nc = _S.cap * 2;
    const a = new Int32Array(nc); a.set(_S.sCand); _S.sCand = a;
    const b = new Uint16Array(nc); b.set(_S.sCandOld); _S.sCandOld = b;
    const c = new Int32Array(nc); c.set(_S.sCnt); _S.sCnt = c;
    const d = new Int32Array(nc); d.set(_S.sUsed); _S.sUsed = d;
    const e = new Int32Array(nc); e.set(_S.sUsedBit); _S.sUsedBit = e;
    const f = new Int32Array(nc); f.set(_S.sAsg); _S.sAsg = f;
    _S.cap = nc;
  }

  // 落子 i=v，并做增量传播（发现隐性唯一时入队）
  function solverAssign(i, v) {
    const ctx = _S.ctx, cgStart = ctx.cgStart, cgFlat = ctx.cgFlat, groups = ctx.groups;
    const cand = _S.cand, cnt = _S.cnt, used = _S.used, g = _S.g, q = _S.q;
    const bit = 1 << v;
    const old = cand[i];
    if (!(old & bit)) return false;
    if (_S.pCand + 4 >= _S.cap || _S.pCnt + 40 >= _S.cap) solverGrow();
    _S.sCand[_S.pCand] = i; _S.sCandOld[_S.pCand] = old; _S.pCand++;
    _S.sAsg[_S.pAsg++] = i;
    cand[i] = 0; g[i] = v;
    // 1) i 不再是未填格：扣掉它在所属各组各数字上的候选计数
    for (let t = cgStart[i]; t < cgStart[i + 1]; t++) {
      const gi = cgFlat[t];
      used[gi] |= bit; _S.sUsed[_S.pUsed] = gi; _S.sUsedBit[_S.pUsed] = bit; _S.pUsed++;
      for (let v2 = 1; v2 <= 9; v2++) {
        if (!(old & (1 << v2))) continue;
        const idx = gi * 10 + v2;
        cnt[idx]--; _S.sCnt[_S.pCnt++] = idx;
        if (cnt[idx] === 0 && !(used[gi] & (1 << v2))) return false;   // 该数字在本组无处可放
      }
    }
    // 2) 同组其它格不能再放 v
    for (let t = cgStart[i]; t < cgStart[i + 1]; t++) {
      const cells = groups[cgFlat[t]];
      for (let k = 0; k < cells.length; k++) {
        const j = cells[k];
        if (g[j] || !(cand[j] & bit)) continue;
        if (_S.pCand + 4 >= _S.cap) solverGrow();
        _S.sCand[_S.pCand] = j; _S.sCandOld[_S.pCand] = cand[j]; _S.pCand++;
        cand[j] &= ~bit;
        if (cand[j] === 0) return false;                                // 该格无候选 → 死路
        for (let t2 = cgStart[j]; t2 < cgStart[j + 1]; t2++) {
          const gj = cgFlat[t2], idx = gj * 10 + v;
          cnt[idx]--; _S.sCnt[_S.pCnt++] = idx;
          if (cnt[idx] === 0 && !(used[gj] & bit)) return false;
          if (cnt[idx] === 1 && !(used[gj] & bit)) {
            const cs = groups[gj];                                      // 隐性唯一：整组只剩这一格能放 v
            for (let m = 0; m < cs.length; m++) {
              const j2 = cs[m];
              if (!g[j2] && (cand[j2] & bit)) { q[_S.qn++] = j2; q[_S.qn++] = v; break; }
            }
          }
        }
      }
    }
    return true;
  }

  // 处理隐性唯一队列，直到没有可推的格子
  function solverPropagate() {
    const q = _S.q, g = _S.g, cand = _S.cand;
    while (_S.qn > 0) {
      const i = q[_S.qn - 2], v = q[_S.qn - 1]; _S.qn -= 2;
      if (g[i]) { if (g[i] !== v) return false; continue; }
      if (!(cand[i] & (1 << v))) continue;
      if (!solverAssign(i, v)) return false;
    }
    return true;
  }

  function solverSearch(limit) {
    if (limit <= 0) return 0;
    if (--_S.nodes < 0) return -1;          // 节点预算耗尽 → 放弃判定（调用方保守视为非唯一）
    const cand = _S.cand, g = _S.g;
    let best = -1, bestMask = 0, bestCnt = 10;
    for (let i = 0; i < TOTAL; i++) {
      if (g[i]) continue;
      const c = POP[cand[i]];
      if (c === 0) return 0;
      if (c < bestCnt) { bestCnt = c; best = i; bestMask = cand[i]; if (c === 1) break; }
    }
    if (best === -1) return 1;                       // 全填满 → 一解
    const m0 = _S.pCand, m1 = _S.pCnt, m2 = _S.pUsed, m3 = _S.pAsg, m4 = _S.qn;
    let total = 0;
    for (let v = 1; v <= 9; v++) {
      if (!(bestMask & (1 << v))) continue;
      let ok = solverAssign(best, v);
      if (ok) ok = solverPropagate();
      if (ok) {
        const sub = solverSearch(limit - total);
        if (sub < 0) return -1;             // 预算耗尽，向上传播
        total += sub;
      }
      // 回溯：把 4 个 trail 栈与队列恢复到本层入口
      while (_S.pCand > m0) { _S.pCand--; cand[_S.sCand[_S.pCand]] = _S.sCandOld[_S.pCand]; }
      while (_S.pCnt > m1) { _S.pCnt--; _S.cnt[_S.sCnt[_S.pCnt]]++; }
      while (_S.pUsed > m2) { _S.pUsed--; _S.used[_S.sUsed[_S.pUsed]] &= ~_S.sUsedBit[_S.pUsed]; }
      while (_S.pAsg > m3) { _S.pAsg--; g[_S.sAsg[_S.pAsg]] = 0; }
      _S.qn = m4;
      if (total >= limit) break;
    }
    return total;
  }

  // 解数（限 2 即可判断唯一性）
  function countSolutions(ctx, g, limit, nodeBudget) {
    limit = limit || 2;
    solverInit(ctx);
    _S.nodes = nodeBudget || 150000;
    const groups = ctx.groups, cgStart = ctx.cgStart, cgFlat = ctx.cgFlat;
    const cand = _S.cand, cnt = _S.cnt, used = _S.used, gg = _S.g;
    gg.fill(0); cand.fill(0); cnt.fill(0); used.fill(0);
    _S.pCand = _S.pCnt = _S.pUsed = _S.pAsg = _S.qn = 0;
    // 载入给定
    for (let i = 0; i < TOTAL; i++) {
      const v = g[i];
      if (!v) continue;
      gg[i] = v;
      const bit = 1 << v;
      for (let t = cgStart[i]; t < cgStart[i + 1]; t++) used[cgFlat[t]] |= bit;
    }
    // 初始候选
    for (let i = 0; i < TOTAL; i++) {
      if (gg[i]) { cand[i] = 0; continue; }
      let m = ALL;
      for (let t = cgStart[i]; t < cgStart[i + 1]; t++) m &= ~used[cgFlat[t]];
      cand[i] = m;
      if (m === 0) return 0;
    }
    // 初始计数 + 首轮隐性唯一
    for (let gi = 0; gi < _S.ng; gi++) {
      const cells = groups[gi];
      for (let v = 1; v <= 9; v++) {
        const bit = 1 << v;
        if (used[gi] & bit) { cnt[gi * 10 + v] = 0; continue; }
        let c = 0, only = -1;
        for (let k = 0; k < cells.length; k++) {
          const j = cells[k];
          if (!gg[j] && (cand[j] & bit)) { c++; only = j; }
        }
        cnt[gi * 10 + v] = c;
        if (c === 0) return 0;
        if (c === 1) { _S.q[_S.qn++] = only; _S.q[_S.qn++] = v; }
      }
    }
    if (!solverPropagate()) return 0;
    return solverSearch(limit);
  }

  /* 难度 = 保留的提示数（clues），越少越难。
     九联盘 441 格、9 子盘经 12 个共享宫互相耦合，可挖到很低仍唯一解。（旧版按「挖空个数」算，留下 290+ 提示等于送分；现改为按提示数控制。） */
  const CLUES = {
    '简单': 150, '中等': 122, '困难': 112,
    '每日数独': 104, '每周数独': 102, '每月数独': 96,
  };

  // 生成唯一解题
  function generate(level, opt) {
    opt = opt || {};
    const target = opt.clues || CLUES[level] || 120;
    const budget = opt.budgetMs || 1800;   // 挖空时间预算，避免卡页面
    const ctx = buildCtx();
    let solution = null;
    for (let attempt = 0; attempt < 30; attempt++) {
      const g = new Array(TOTAL).fill(0);
      if (fillGrid(ctx, g)) { solution = g; break; }
    }
    if (!solution) return null; // 理论几乎不可能失败

    // 挖空：随机顺序逐格试挖，唯一解才保留；多轮扫描，直到达标 / 挖不动 / 超时
    const puzzle = solution.slice();
    let clues = TOTAL;
    const deadline = Date.now() + budget;
    let removed = 0;
    for (let round = 0; round < 8 && clues > target; round++) {
      let dug = 0;
      const order = shuffle([...Array(TOTAL).keys()]);
      for (const p of order) {
        if (clues <= target) break;
        if (puzzle[p] === 0) continue;
        if (Date.now() > deadline) break;   // 时间预算到点就收手
        const backup = puzzle[p];
        puzzle[p] = 0;
        if (countSolutions(ctx, puzzle, 2, opt.nodeBudget || 150000) !== 1) puzzle[p] = backup;
        else { clues--; removed++; dug++; }
      }
      if (!dug || Date.now() > deadline) break;
    }
    // 共享宫的高亮信息（12 个跨数独共享宫）
    const sharedBoxes = getSharedBoxes(ctx);
    return { puzzle, solution, ctx, sharedBoxes, removed, holes: TOTAL - clues, clues, target };
  }

  // 找出跨数独共享的边界宫（重复宫）
  function getSharedBoxes(ctx) {
    // 通过盒原点出现次数 >1 判断共享
    const originCount = {};
    for (const [or, oc] of ORIGINS) {
      for (let br = 0; br < 3; br++) for (let bc = 0; bc < 3; bc++) {
        const key = (or + br * 3) + ',' + (oc + bc * 3);
        originCount[key] = (originCount[key] || 0) + 1;
      }
    }
    const shared = [];
    for (const key in originCount) {
      if (originCount[key] > 1) {
        const [r, c] = key.split(',').map(Number);
        const cells = [];
        for (let dr = 0; dr < 3; dr++) for (let dc = 0; dc < 3; dc++) cells.push(IDX(r + dr, c + dc));
        shared.push({ r, c, cells });
      }
    }
    return shared;
  }

  // 判断把 v 放到 i 是否与当前 board 冲突（组冲突）
  function isLegal(ctx, board, i, v) {
    for (const gi of ctx.cellGroups[i]) {
      for (const j of ctx.groups[gi]) {
        if (j !== i && board[j] === v) return false;
      }
    }
    return true;
  }

  // 与 i 共享任一行/列/宫的格子集合（用于高亮）
  function peerSet(ctx, i) {
    const set = new Set();
    for (const gi of ctx.cellGroups[i]) {
      for (const j of ctx.groups[gi]) set.add(j);
    }
    return set;
  }

  global.GeniusEngine = { buildCtx, generate, countSolutions, shuffle, IDX, RC, N, TOTAL, ORIGINS, isLegal, peerSet };
})(typeof window !== 'undefined' ? window : globalThis);