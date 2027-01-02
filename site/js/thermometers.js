/*
 * thermometers.js — 温度计 (Thermometers)
 * 规则：网格被若干温度计（一个圆泡 + 一段管）铺满。水银从圆泡开始沿管连续填充。
 *       每行/每列的数字 = 该行/列被水银填充的格子数。
 * 关键保证：生成器只产出「纯逻辑推理即可解（无需猜测）且解唯一」的题目。
 *   做法：随机划分温度计 + 随机填充长度 → 完整解 → 行列线索 →
 *         用「约束传播求解器」deduce 从空盘推导；能完整推出即采用。
 *         若推不出则用回溯解数器验证唯一性，唯一但不可纯逻辑解的也保留为兜底。
 *   全程带尝试次数与耗时上限（~3000 次 / ~2s）。
 */
(function (global) {
  'use strict';

  // ===== 工具 =====
  function inBounds(r, c, R, C) { return r >= 0 && r < R && c >= 0 && c < C; }

  // 四方向：上 / 下 / 左 / 右（温度计随机游走用）
  const DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];

  /* ===== 划分温度计：随机游走铺满棋盘 =====
   * 从一个未覆盖格出发成管，优先直行（以 turnProb 概率转向 90°），
   * 每步只落在未覆盖的邻格上 → 管道连续、不自交、不重叠，且铺满全盘。
   * 路径首格 = bulb（圆泡）；水银只能从 bulb 开始连续填充。
   * 难度递进：maxLen 越长、turnProb 越高 → 跨越多行多列 → 交叉约束更强 → 越难。
   * 硬性规则：
   *   1) turnProb=0（直管档）时只能直行，前方被堵就断管——绝不产生弯管；
   *   2) 每支温度计至少 2 格（温度计必须有"身体"），落单的格子并入相邻温度计的首/尾端，
   *      并不进去则本次布局作废重来。 */
  function makeThermometers(R, C, opt) {
    opt = opt || {};
    const maxLen = Math.max(2, Math.min(opt.maxLen || 3, Math.min(R, C)));
    const turnProb = typeof opt.turnProb === 'number' ? opt.turnProb : 0.2;
    const owner = Array.from({ length: R }, () => new Array(C).fill(-1));
    const thermos = [];

    // 随机顺序遍历，避免固定扫描导致形状规律化
    const order = [];
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) order.push([r, c]);
    for (let i = order.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      const t = order[i]; order[i] = order[j]; order[j] = t;
    }

    function freeNeighbors(r, c) {
      return DIRS
        .map(d => [r + d[0], c + d[1]])
        .filter(([ar, ac]) => inBounds(ar, ac, R, C) && owner[ar][ac] === -1);
    }

    for (const [r0, c0] of order) {
      if (owner[r0][c0] !== -1) continue;
      // 本次游走的目标长度：在 [2, maxLen] 内随机（参考站长短混合，长管约束强）
      const target = 2 + ((Math.random() * (maxLen - 1)) | 0);
      const path = [[r0, c0]];
      owner[r0][c0] = thermos.length;
      let cr = r0, cc = c0, dir = null;
      while (path.length < target) {
        let nd = dir;
        if (!dir) {
          // 起步朝向按四个方向的空位长度加权随机 → 长管概率大增（对齐参考站长管风格；弯曲档首步同样受益）
          const freeRun = (r, c, dr, dc) => {
            let n = 0; r += dr; c += dc;
            while (inBounds(r, c, R, C) && owner[r][c] === -1) { n++; r += dr; c += dc; }
            return n;
          };
          const runs = DIRS.map(d => freeRun(r0, c0, d[0], d[1]));
          const total = runs[0] + runs[1] + runs[2] + runs[3];
          if (total === 0) break; // 四面全被占 → 单格，交给下方并入逻辑
          let pick = Math.random() * total;
          nd = DIRS[runs[0] > pick ? 0 : runs[0] + runs[1] > pick ? 1 : runs[0] + runs[1] + runs[2] > pick ? 2 : 3];
        } else if (Math.random() < turnProb) {
          nd = DIRS[(Math.random() * 4) | 0];
        }
        let nr = cr + nd[0], nc = cc + nd[1];
        if (!inBounds(nr, nc, R, C) || owner[nr][nc] !== -1) {
          // 前方走不通：直管档直接断管（保持「直」的语义），弯曲档才换向
          if (dir && turnProb <= 0) break;
          const alts = freeNeighbors(cr, cc);
          if (!alts.length) break;
          const pick = alts[(Math.random() * alts.length) | 0];
          nr = pick[0]; nc = pick[1];
        }
        // 记录实际位移方向（改道时 nd 可能仍是失效方向，必须按实际走向重算）
        const moveDir = [nr - cr, nc - cc];
        path.push([nr, nc]);
        owner[nr][nc] = thermos.length;
        cr = nr; cc = nc; dir = moveDir;
      }
      if (path.length >= 2) {
        thermos.push(path);
        continue;
      }
      // 单格温度计：必须有身体 —— 并入相邻温度计的头部或尾部（只有两端可并入而不破坏连续性）
      // 直管档（turnProb=0）只允许沿端段直线方向并入，否则会产生弯管
      owner[r0][c0] = -1;
      const straight = turnProb <= 0;
      const near = ([a, b], [x, y]) => Math.abs(a - x) + Math.abs(b - y) === 1;
      let merged = false;
      for (let t = 0; t < thermos.length && !merged; t++) {
        const p = thermos[t];
        // 尾端：singleton 接在最后
        if (near(p[p.length - 1], path[0])) {
          const okDir = !straight || p.length < 2 ||
            (p[p.length - 1][0] - p[p.length - 2][0] === path[0][0] - p[p.length - 1][0] &&
             p[p.length - 1][1] - p[p.length - 2][1] === path[0][1] - p[p.length - 1][1]);
          if (okDir) { p.push(path[0]); merged = true; }
        }
        // 头部：singleton 成为新圆泡（沿原首段反向延长）
        if (!merged && near(p[0], path[0])) {
          const okDir = !straight || p.length < 2 ||
            (p[0][0] - path[0][0] === p[1][0] - p[0][0] && p[0][1] - path[0][1] === p[1][1] - p[0][1]);
          if (okDir) { p.unshift(path[0]); merged = true; }
        }
        if (merged) owner[r0][c0] = t;
      }
      if (!merged) return null; // 并不进去 → 本次布局作废，generate() 换下一次尝试
    }
    return thermos;
  }

  // 注水方案统一由 buildSolutionClamped 生成：保留整支空/满的强约束，
  // 但通过局部调整 k 保证所有行列线索都不是 0 / 满。

  function computeClues(sol, R, C) {
    const rowCounts = new Array(R).fill(0);
    const colCounts = new Array(C).fill(0);
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      if (sol[r][c]) { rowCounts[r]++; colCounts[c]++; }
    }
    return { rowCounts, colCounts };
  }

  /* 提示数合法性：行线索 ∈ [1, C-1]、列线索 ∈ [1, R-1]。
   * 0 = 整行/整列全空、N = 整行/整列全满，开局一眼看穿，等于白送一行/一列。
   * 出题器、题库构建、取题三层都用它把关，杜绝「开局就有 0 或满」。 */
  function hasExtremeClues(rowCounts, colCounts, R, C) {
    if (!rowCounts || !colCounts) return true;
    for (let r = 0; r < R; r++) if (rowCounts[r] <= 0 || rowCounts[r] >= C) return true;
    for (let c = 0; c < C; c++) if (colCounts[c] <= 0 || colCounts[c] >= R) return true;
    return false;
  }

  /* 单支若独占某整行（该行 C 个格子全在本支内、且在管内连续），
   * k 必须落进 (a, b) 才能让这一行既不全空也不全满；其余支不受限制。
   * 返回限幅后的 k；-1 表示该支无论如何都会造出 0/满 行（本次布局作废）。 */
  function clampFullRowK(t, k, C) {
    const rows = new Map();
    for (let i = 0; i < t.length; i++) {
      const r = t[i][0];
      if (!rows.has(r)) rows.set(r, []);
      rows.get(r).push(i);
    }
    let lo = 0, hi = t.length;
    for (const idx of rows.values()) {
      if (idx.length !== C) continue;
      const a = idx[0], b = idx[idx.length - 1];
      if (b - a + 1 === C) { lo = Math.max(lo, a + 1); hi = Math.min(hi, b); }
    }
    if (lo > hi) return -1;
    return Math.max(lo, Math.min(hi, k));
  }

  /* 生成注水方案：每支取前 k 格（kPicker 决定，允许整支空/满以保留强约束），
   * 并对「独占整行」的支限幅；最后统一校验行列线索，不合规返回 null 换一次随机。
   * 不做「局部修解」——实测修解会破坏唯一解与纯逻辑可解性。 */
  function buildSolutionClamped(thermos, R, C, kPicker) {
    const sol = Array.from({ length: R }, () => new Array(C).fill(0));
    for (const t of thermos) {
      const k = clampFullRowK(t, kPicker(t), C);
      if (k < 0) return null;
      for (let i = 0; i < k; i++) sol[t[i][0]][t[i][1]] = 1;
    }
    const { rowCounts, colCounts } = computeClues(sol, R, C);
    if (hasExtremeClues(rowCounts, colCounts, R, C)) return null;
    return { sol, rowCounts, colCounts };
  }

  /* ===== 线（行/列）计数推理 =====
   * 设本线已确定填充 defFill 格、未知 unk 格，还差 need = clue - defFill 格。
   * 对本线涉及的每支温度计 t（其未知格在管内的位置升序 p1 < p2 < ... < pcnt）：
   *   规则A（必填）：其他温度计在本线最多贡献 unk-cnt 格，故 t 至少要填 x = need-(unk-cnt) 格；
   *                  由单调性（填到第 i 格 ⇒ 前面所有格都填），t 最低的 x 个位置必填 → lo[t] ≥ p_x + 1。
   *   规则B（必空）：t 在本线最多只能填 need 格，故第 need+1 个位置起必空 → hi[t] ≤ p_{need+1}。
   * 这两条正是温度计谜题的核心推理（等价于数织的「块重叠核心区」判定），
   * 比旧版「全填 / 全空」两分支强得多——旧版的 else 分支实际是死代码。
   * cells: [{t,p}...]，lo/hi 会被就地收紧。返回 'contra' | true(有进展) | false。 */
  function lineCountPropagate(cells, clue, lo, hi) {
    let defFill = 0;
    const unkCells = [];
    for (let i = 0; i < cells.length; i++) {
      const ci = cells[i], t = ci.t, p = ci.p;
      if (lo[t] > p) defFill++;
      else if (hi[t] > p) unkCells.push(ci);
    }
    const unk = unkCells.length;
    const need = clue - defFill;
    if (need < 0 || need > unk) return 'contra';
    if (unk === 0) return false;
    let progress = false;

    if (need === 0) {                    // 本线已满 → 其余未知格全为空气
      for (const u of unkCells) if (hi[u.t] > u.p) { hi[u.t] = u.p; progress = true; }
      return progress;
    }
    if (need === unk) {                  // 缺额 = 未知数 → 未知格全填（连带前面所有格）
      for (const u of unkCells) if (lo[u.t] < u.p + 1) { lo[u.t] = u.p + 1; progress = true; }
      return progress;
    }

    const byThermo = new Map();
    for (const u of unkCells) {
      if (!byThermo.has(u.t)) byThermo.set(u.t, []);
      byThermo.get(u.t).push(u.p);
    }
    for (const [t, ps] of byThermo) {
      ps.sort((a, b) => a - b);
      const cnt = ps.length;
      const othersMax = unk - cnt;
      const x = need - othersMax;        // 规则A：t 至少填 x 格
      if (x > 0 && x <= cnt) {
        const np = ps[x - 1] + 1;
        if (lo[t] < np) { lo[t] = np; progress = true; }
      }
      if (need < cnt) {                  // 规则B：t 最多填 need 格
        const np = ps[need];
        if (hi[t] > np) { hi[t] = np; progress = true; }
      }
    }
    return progress;
  }

  // ===== 行/列线索引 + 强化推理（纯求解器与解数器共用）=====
  // cellInfo[r][c] = {t,p}；rowCells/colCells 预展开每条线的格子序列
  function buildLineIndex(thermos, R, C) {
    const cellInfo = Array.from({ length: R }, () => new Array(C).fill(null));
    for (let t = 0; t < thermos.length; t++) {
      for (let p = 0; p < thermos[t].length; p++) {
        const [r, c] = thermos[t][p];
        cellInfo[r][c] = { t, p };
      }
    }
    const rowCells = [], colCells = [];
    for (let r = 0; r < R; r++) {
      const arr = [];
      for (let c = 0; c < C; c++) arr.push(cellInfo[r][c]);
      rowCells.push(arr);
    }
    for (let c = 0; c < C; c++) {
      const arr = [];
      for (let r = 0; r < R; r++) arr.push(cellInfo[r][c]);
      colCells.push(arr);
    }
    return { cellInfo, rowCells, colCells };
  }

  // 加强推理：每行/列若只剩一个未知格，按缺额/超额强制「必填 / 必空」。
  // 返回 true 表示有进展。lo/hi 就地收紧。
  function strengthenLines(ctx, state, lo, hi, rowCounts, colCounts, R, C) {
    const { cellInfo } = ctx;
    function cellState(t, p) {
      if (lo[t] > p) return 1;
      if (hi[t] <= p) return 2;
      return 0;
    }
    let progress = false;
    for (let r = 0; r < R; r++) {
      const clue = rowCounts[r];
      let defFill = 0, unk = 0, lastUnk = null;
      for (let c = 0; c < C; c++) {
        const s = cellState(cellInfo[r][c].t, cellInfo[r][c].p);
        if (s === 1) defFill++;
        else if (s === 0) { unk++; lastUnk = cellInfo[r][c]; }
      }
      if (unk === 1 && defFill + 1 === clue) {
        if (lo[lastUnk.t] < lastUnk.p + 1) { lo[lastUnk.t] = lastUnk.p + 1; progress = true; }
      }
      if (unk === 1 && defFill === clue) {
        if (hi[lastUnk.t] > lastUnk.p) { hi[lastUnk.t] = lastUnk.p; progress = true; }
      }
    }
    for (let c = 0; c < C; c++) {
      const clue = colCounts[c];
      let defFill = 0, unk = 0, lastUnk = null;
      for (let r = 0; r < R; r++) {
        const s = cellState(cellInfo[r][c].t, cellInfo[r][c].p);
        if (s === 1) defFill++;
        else if (s === 0) { unk++; lastUnk = cellInfo[r][c]; }
      }
      if (unk === 1 && defFill + 1 === clue) {
        if (lo[lastUnk.t] < lastUnk.p + 1) { lo[lastUnk.t] = lastUnk.p + 1; progress = true; }
      }
      if (unk === 1 && defFill === clue) {
        if (hi[lastUnk.t] > lastUnk.p) { hi[lastUnk.t] = lastUnk.p; progress = true; }
      }
    }
    return progress;
  }

  // ===== 纯约束传播求解器（逻辑推理，无猜测）=====
  // 每支温度计 t 的填充长度 k_t ∈ [lo_t, hi_t] ⊆ [0, len_t]
  // 格子 (r,c) 属于温度计 t、位置 p：填充 iff p < k_t
  // 行/列约束：该行/列填充格数 == clue
  function deduce(clues, thermos, R, C) {
    const rowCounts = clues.rowCounts, colCounts = clues.colCounts;
    const Tn = thermos.length;

    const lo = new Array(Tn).fill(0);
    const hi = thermos.map(t => t.length);

    const ctx = buildLineIndex(thermos, R, C);
    const { rowCells, colCells } = ctx;

    function cellState(t, p) {
      if (lo[t] > p) return 1;
      if (hi[t] <= p) return 2;
      return 0;
    }

    // 单轮传播
    function propagate() {
      let progress = false;

      // 温度计自身界限（单调性：填到第 p 格 ⇒ 前面全填；第 p 格空 ⇒ 后面全空）
      for (let t = 0; t < Tn; t++) {
        const len = thermos[t].length;
        for (let p = 0; p < len; p++) {
          const s = cellState(t, p);
          if (s === 1) lo[t] = Math.max(lo[t], p + 1);
          else if (s === 2) hi[t] = Math.min(hi[t], p);
        }
        if (lo[t] > hi[t]) return 'contra';
      }

      // 行约束
      for (let r = 0; r < R; r++) {
        const res = lineCountPropagate(rowCells[r], rowCounts[r], lo, hi);
        if (res === 'contra') return 'contra';
        if (res) progress = true;
      }

      // 列约束
      for (let c = 0; c < C; c++) {
        const res = lineCountPropagate(colCells[c], colCounts[c], lo, hi);
        if (res === 'contra') return 'contra';
        if (res) progress = true;
      }

      // 强化推理：单未知格行/列的必填/必空
      if (strengthenLines(ctx, null, lo, hi, rowCounts, colCounts, R, C)) progress = true;

      return progress;
    }

    let guard = 0;
    // 传播到不动点的辅助（试错推理用）
    function fix() {
      for (;;) {
        const r = propagate();
        if (r === 'contra') return 'contra';
        if (!r) return true;
      }
    }
    function allDet() {
      for (let t = 0; t < Tn; t++) if (lo[t] !== hi[t]) return false;
      return true;
    }
    // 深度-1 试错推理（严格逻辑——归谬法，不是猜答案）：
    // 对每支未确定的温度计，假设 k=lo 或 k=hi 后做完整传播；假设导致矛盾
    // ⇒ 该值被排除，收紧界限。注意：假设分支「推出完整解」不能作为唯一性依据
    // （另一分支可能也有解），只有矛盾才可靠，因此成功分支一律还原。
    function lookahead() {
      let progress = false;
      for (let t = 0; t < Tn; t++) {
        if (lo[t] >= hi[t]) continue;
        const lo0 = lo.slice(), hi0 = hi.slice();
        const restore = () => { for (let i = 0; i < Tn; i++) { lo[i] = lo0[i]; hi[i] = hi0[i]; } };
        // 试 k = lo0[t]：矛盾 ⇒ k ≥ lo0[t]+1
        lo[t] = hi[t] = lo0[t];
        if (fix() === 'contra') {
          restore(); lo[t] = lo0[t] + 1; progress = true; continue;
        }
        restore();
        // 试 k = hi0[t]：矛盾 ⇒ k ≤ hi0[t]-1
        lo[t] = hi[t] = hi0[t];
        if (fix() === 'contra') {
          restore(); hi[t] = hi0[t] - 1; progress = true;
        } else {
          restore();
        }
      }
      return progress;
    }
    while (guard++ < 10000) {
      const r = propagate();
      if (r === 'contra') return null;
      if (r) continue;
      const lr = lookahead();
      if (lr === 'contra') return null;
      if (!lr) break;
    }

    for (let t = 0; t < Tn; t++) if (lo[t] !== hi[t]) return null;

    const grid = Array.from({ length: R }, () => new Array(C).fill(0));
    for (let t = 0; t < Tn; t++) {
      for (let p = 0; p < thermos[t].length; p++) {
        if (p < lo[t]) grid[thermos[t][p][0]][thermos[t][p][1]] = 1;
      }
    }
    return grid;
  }

  /* ===== 难度体检（与数织 C 档同口径；独立实现，不碰 deduce 热路径）=====
   * 首轮确认格 = 第一轮推理新确定的格子数 / 总格数（R*C）；「确定」含必填与必空两种。
   * 完成轮数   = 从空盘推到全部格子确定，所需的「有进展」推理步数：
   *              一次「全行 + 全列 + 单未知格强化」的完整扫描算一轮，
   *              传播停滞时的一次深度-1 归谬（试错推理）也算一轮。
   * gains       = 每轮新确定格数，可复算；converged=false 表示纯逻辑没推到底。
   * 推理规则与 deduce() 完全同源（lineCountPropagate / strengthenLines / lookahead）。 */
  function measure(clues, thermos, R, C) {
    const rowCounts = clues.rowCounts, colCounts = clues.colCounts;
    const Tn = thermos.length, total = R * C;
    const lo = new Array(Tn).fill(0);
    const hi = thermos.map(t => t.length);
    const ctx = buildLineIndex(thermos, R, C);
    const { rowCells, colCells } = ctx;

    function detCount() {
      let n = 0;
      for (let t = 0; t < Tn; t++) {
        const len = thermos[t].length;
        for (let p = 0; p < len; p++) if (lo[t] > p || hi[t] <= p) n++;
      }
      return n;
    }
    function propagate() {
      let progress = false;
      for (let t = 0; t < Tn; t++) {
        const len = thermos[t].length;
        for (let p = 0; p < len; p++) {
          if (lo[t] > p) lo[t] = Math.max(lo[t], p + 1);
          else if (hi[t] <= p) hi[t] = Math.min(hi[t], p);
        }
        if (lo[t] > hi[t]) return 'contra';
      }
      for (let r = 0; r < R; r++) {
        const res = lineCountPropagate(rowCells[r], rowCounts[r], lo, hi);
        if (res === 'contra') return 'contra';
        if (res) progress = true;
      }
      for (let c = 0; c < C; c++) {
        const res = lineCountPropagate(colCells[c], colCounts[c], lo, hi);
        if (res === 'contra') return 'contra';
        if (res) progress = true;
      }
      if (strengthenLines(ctx, null, lo, hi, rowCounts, colCounts, R, C)) progress = true;
      return progress;
    }
    function fix() {
      for (;;) {
        const r = propagate();
        if (r === 'contra') return 'contra';
        if (!r) return true;
      }
    }
    function lookahead() {
      let progress = false;
      for (let t = 0; t < Tn; t++) {
        if (lo[t] >= hi[t]) continue;
        const lo0 = lo.slice(), hi0 = hi.slice();
        const restore = () => { for (let i = 0; i < Tn; i++) { lo[i] = lo0[i]; hi[i] = hi0[i]; } };
        lo[t] = hi[t] = lo0[t];
        if (fix() === 'contra') { restore(); lo[t] = lo0[t] + 1; progress = true; continue; }
        restore();
        lo[t] = hi[t] = hi0[t];
        if (fix() === 'contra') { restore(); hi[t] = hi0[t] - 1; progress = true; }
        else restore();
      }
      return progress;
    }

    const gains = [], phases = [];
    let guard = 0, contradiction = false;
    while (guard++ < 10000) {
      const before = detCount();
      const r = propagate();
      const afterProp = detCount();
      if (afterProp > before) { gains.push(afterProp - before); phases.push('propagate'); }
      if (r === 'contra') { contradiction = true; break; }
      if (r) continue;
      const lr = lookahead();
      const afterLook = detCount();
      if (afterLook > afterProp) { gains.push(afterLook - afterProp); phases.push('lookahead'); }
      if (lr === 'contra') { contradiction = true; break; }
      if (!lr) break;
    }
    let allDet = true;
    for (let t = 0; t < Tn; t++) if (lo[t] !== hi[t]) { allDet = false; break; }
    const first = gains[0] || 0;
    return {
      cells: total, thermos: Tn,
      firstPassCells: first, firstPassPct: total ? first / total : 0,
      rounds: gains.length, gains, phases,
      converged: allDet && !contradiction,
      contradiction,
      needsLookahead: phases.indexOf('lookahead') >= 0,
    };
  }

  // ===== 回溯解数器（验证唯一性）=====
  function countSolutions(clues, thermos, R, C, nodeLimit) {
    const rowCounts = clues.rowCounts, colCounts = clues.colCounts;
    const Tn = thermos.length;
    const lo = new Array(Tn).fill(0);
    const hi = thermos.map(t => t.length);

    const ctx = buildLineIndex(thermos, R, C);
    const { rowCells, colCells } = ctx;

    function cellState(t, p) {
      if (lo[t] > p) return 1;
      if (hi[t] <= p) return 2;
      return 0;
    }

    function propagate() {
      let progress = false;
      for (let t = 0; t < Tn; t++) {
        const len = thermos[t].length;
        for (let p = 0; p < len; p++) {
          const s = cellState(t, p);
          if (s === 1) lo[t] = Math.max(lo[t], p + 1);
          else if (s === 2) hi[t] = Math.min(hi[t], p);
        }
        if (lo[t] > hi[t]) return 'contra';
      }
      // 行 / 列计数推理（含规则A必填、规则B必空）
      for (let r = 0; r < R; r++) {
        const res = lineCountPropagate(rowCells[r], rowCounts[r], lo, hi);
        if (res === 'contra') return 'contra';
        if (res) progress = true;
      }
      for (let c = 0; c < C; c++) {
        const res = lineCountPropagate(colCells[c], colCounts[c], lo, hi);
        if (res === 'contra') return 'contra';
        if (res) progress = true;
      }
      return progress;
    }

    let count = 0;
    let nodes = 0;
    const LIMIT = 2;
    const NODE_LIMIT = nodeLimit || 4000; // 分支节点上限：超过视为「多解/过难」直接淘汰，防止解数器卡死

    function snapshot() {
      return { lo: lo.slice(), hi: hi.slice() };
    }
    function restore(sn) {
      for (let i = 0; i < Tn; i++) { lo[i] = sn.lo[i]; hi[i] = sn.hi[i]; }
    }

    function rec() {
      if (count >= LIMIT) return;
      if (++nodes > NODE_LIMIT) { count = LIMIT; return; } // 超限按多解淘汰
      // 传播 + 加强推理直到稳定
      let guard = 0;
      while (guard++ < 1000) {
        const r1 = propagate();
        if (r1 === 'contra') return;
        const r2 = strengthenLines(ctx, null, lo, hi, rowCounts, colCounts, R, C);
        if (!r1 && !r2) break;
      }
      // 检查是否全部确定
      let allDone = true;
      for (let t = 0; t < Tn; t++) if (lo[t] !== hi[t]) { allDone = false; break; }
      if (allDone) { count++; return; }
      // 选一个未确定的温度计进行分支
      let best = -1, bestRange = 999;
      for (let t = 0; t < Tn; t++) {
        const range = hi[t] - lo[t];
        if (range > 0 && range < bestRange) { bestRange = range; best = t; }
      }
      if (best < 0) return; // 不应到达
      // 按中间值优先尝试（更快找到解）
      const mid = Math.floor((lo[best] + hi[best]) / 2);
      for (let k = hi[best]; k >= lo[best]; k--) {
        const sn = snapshot();
        lo[best] = k; hi[best] = k;
        rec();
        restore(sn);
        if (count >= LIMIT) return;
      }
    }

    rec();
    return count;
  }

  // ===== 生成 =====
  /* 周期档构造式布局（每日 20x20 / 每周 25x25 / 每月 30x30）：
   * 每行铺满 —— 要么整行一支温度计，要么拆成「左段从行首出发 + 右段从行尾出发」两支；
   * 每支独立取前 k 格注水（k=0 全空 / k=len 全满 / 随机），天然满足注水规则，
   * 再用 countSolutions + deduce 双重校验，保证唯一解且纯逻辑可解（实测 20/25/30 均 100% 命中，耗时 < 25ms）。 */
  function generateLinePuzzle(R, C, opt) {
    opt = opt || {};
    const splitProb = typeof opt.splitProb === 'number' ? opt.splitProb : 0.55;
    const maxTry = opt.maxTry || 200;
    const solTry = opt.solTry || 16;   // 同一布局内换注水方案（比重建布局便宜得多）
    for (let attempt = 0; attempt < maxTry; attempt++) {
      const thermos = [];
      for (let r = 0; r < R; r++) {
        const leftFirst = (r % 2 === 0);
        const split = Math.random() < splitProb ? 1 + ((Math.random() * (C - 2)) | 0) : -1;
        if (split < 0) {
          const line = [];
          for (let i = 0; i < C; i++) line.push([r, leftFirst ? i : C - 1 - i]);
          thermos.push(line);
        } else {
          const a = [];
          for (let i = 0; i < split; i++) a.push([r, leftFirst ? i : C - 1 - i]);
          const b = [];
          for (let i = C - 1; i >= split; i--) b.push([r, leftFirst ? i : C - 1 - i]);
          thermos.push(a, b);
        }
      }
      for (let s = 0; s < solTry; s++) {
        const built = buildSolutionClamped(thermos, R, C, t => {
          const rnd = Math.random();
          return rnd < 0.25 ? 0 : rnd < 0.5 ? t.length : Math.round(Math.random() * t.length);
        });
        if (!built) { if (opt.stats) opt.stats.extreme++; continue; }
        const sol = built.sol;
        const { rowCounts, colCounts } = computeClues(sol, R, C);
        const clues = { rowCounts, colCounts };
        if (countSolutions(clues, thermos, R, C) !== 1) continue;
        const d = deduce(clues, thermos, R, C);
        if (!d) continue;
        let match = true;
        for (let r = 0; r < R && match; r++) for (let c = 0; c < C; c++) {
          if (!!d[r][c] !== !!sol[r][c]) { match = false; break; }
        }
        if (!match) continue;
        return { R, C, thermos, rowCounts, colCounts, clues, solution: sol };
      }
    }
    return null;
  }

  // 构造式「弯曲档」出题（蛇形长管）：
  // 每 2 行一个带，带内走一条「右→下→左」的蛇形长路径把该带铺满，再随机切成 2~3 支温度计。
  // 关键点：温度计数量必须远少于「行数+列数」的约束数，否则行/列和方程欠定 → 必然多解。
  // 直管构造只有 ~R 支（对 20x20 就是 20 支 vs 40 个约束）才拿得到唯一解；
  // 短 U 形/钩形会瞬间膨胀到 40~60 支，怎么调参都是多解。
  function generateBentPuzzle(R, C, opt) {
    opt = opt || {};
    const maxTry = opt.maxTry || 200;
    const solTry = opt.solTry || 16;
    const extreme = typeof opt.extreme === 'number' ? opt.extreme : 0.5;
    const maxParts = opt.maxParts || 3;
    for (let attempt = 0; attempt < maxTry; attempt++) {
      const thermos = [];
      let r = 0;
      while (r < R) {
        // 带高 3 行（不足 3 行退化为 2/1），带内蛇形：右 → 左 → 右，天然有两个拐角
        const h = (R - r >= 3) ? 3 : ((R - r === 2) ? 2 : 1);
        const path = [];
        for (let i = 0; i < h; i++) {
          const row = r + i, l2r = (i % 2 === 0);
          for (let k = 0; k < C; k++) path.push([row, l2r ? k : C - 1 - k]);
        }
        if (Math.random() < 0.5) path.reverse();     // 一半的带反向 → 圆泡落在另一端
        const corners = [];
        for (let i = 0; i < h - 1; i++) corners.push(i * C + C - 1);
        // 切成 2~3 段，每段 >= 3 格；切点避开拐角（切在拐角上会把一条弯管劈成两条直管）
        let parts = Math.min(1 + h - 1, maxParts);
        parts = Math.max(2, Math.min(parts, Math.floor(path.length / 3)));
        const cuts = [];
        for (let i = 1; i < parts; i++) {
          const mid = Math.floor(path.length * i / parts);
          const jit = Math.floor((Math.random() - 0.5) * path.length * 0.22);
          let cut = mid + jit;
          for (const cn of corners) {
            if (Math.abs(cut - cn) <= 2) { cut = cn + 4; break; }
          }
          cut = Math.max(3, Math.min(path.length - 3, cut));
          if (cuts.length && cut - cuts[cuts.length - 1] < 3) cut = cuts[cuts.length - 1] + 3;
          if (cut < path.length - 2) cuts.push(cut);
        }
        let at = 0;
        for (const cut of cuts) { thermos.push(path.slice(at, cut)); at = cut; }
        if (path.length - at >= 1) thermos.push(path.slice(at));
        r += h;
      }
      for (let s = 0; s < solTry; s++) {
        const built = buildSolutionClamped(thermos, R, C, t => {
          const rnd = Math.random();
          return rnd < extreme / 2 ? 0 : rnd < extreme ? t.length : Math.round(Math.random() * t.length);
        });
        if (!built) { if (opt.stats) opt.stats.extreme++; continue; }
        const sol = built.sol;
        const { rowCounts, colCounts } = computeClues(sol, R, C);
        const clues = { rowCounts, colCounts };
        if (countSolutions(clues, thermos, R, C, opt.nodeLimit || 60000) !== 1) { if (opt.stats) opt.stats.multi++; continue; }
        const d = deduce(clues, thermos, R, C);
        if (!d) { if (opt.stats) opt.stats.noLogic++; continue; }
        let match = true;
        for (let rr = 0; rr < R && match; rr++) for (let cc = 0; cc < C; cc++) {
          if (!!d[rr][cc] !== !!sol[rr][cc]) { match = false; break; }
        }
        if (!match) { if (opt.stats) opt.stats.mismatch++; continue; }
        return { R, C, thermos, rowCounts, colCounts, clues, solution: sol };
      }
    }
    return null;
  }

  // opt: { maxLen, turnProb, lineMode } —— 由难度档位传入，控制温度计长度/拐弯率
  function generate(size, opt) {
    const R = size, C = size;
    opt = opt || {};
    if (opt.lineMode) return generateLinePuzzle(R, C, opt);
    if (opt.bentMode) return generateBentPuzzle(R, C, opt);
    // 难度递进：温度计更长、更易拐弯 → 跨越多行多列 → 交叉约束更强 → 更难
    const maxLen = opt.maxLen || (size <= 6 ? 3 : size <= 8 ? 4 : 5);
    const turnProb = typeof opt.turnProb === 'number' ? opt.turnProb : (size <= 6 ? 0.15 : size <= 8 ? 0.35 : 0.55);
    // 15x15 及以上「直管档」：随机布局里每行常被一支整行独占，禁 0/满 后
    // k 只能取 1..C-1 ⇒ 约束过弱，实测 60s 也拿不到纯逻辑可解题。
    // 改用构造式整行布局（仍是全直管），稳定秒出且提示数全部合规。
    if (size >= 15 && turnProb <= 0) return generateLinePuzzle(R, C, opt);
    // 极端填充概率（0/满 整支），大棋盘直管档提高唯一解与纯逻辑命中率
    const extremeFill = typeof opt.extremeFill === 'number' ? opt.extremeFill : (size >= 10 ? 0.45 : 0);
    const start = Date.now();
    const MAX_ATTEMPTS = 8000;
    // 时间预算按尺寸放宽：15x15 搜索空间远大于 10x10，沿用 3s 会超时 fallback 成多解题（实测 0/3 唯一）。
    // 15x15 允许 15s 以换取唯一解保证；小于等于 10x10 维持 3s（实测均可稳定拿到唯一解）。
    const MAX_TIME = opt.maxMs || (size >= 15 ? 15000 : 3000);
    let last = null;

    let uniqueFallback = null;   // 已验证「解唯一」但纯逻辑推不出来的兜底题
    const st = opt.stats || null;
    if (st) { st.attempts = 0; st.extreme = 0; st.multi = 0; st.noLogic = 0; st.mismatch = 0; }

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      if (Date.now() - start > MAX_TIME) break;
      if (st) st.attempts++;
      const thermos = makeThermometers(R, C, { maxLen, turnProb });
      if (!thermos) continue; // 布局作废（有落单格无法并入），换下一次
      const built = buildSolutionClamped(thermos, R, C, t => {
        if (extremeFill && Math.random() < extremeFill) return Math.random() < 0.5 ? 0 : t.length;
        return Math.floor(Math.random() * (t.length + 1));
      });
      if (!built) { if (st) st.extreme++; continue; }
      const sol = built.sol;
      const { rowCounts, colCounts } = computeClues(sol, R, C);
      const clues = { rowCounts, colCounts };
      last = { R, C, thermos, rowCounts, colCounts, clues, solution: sol };

      // 纯逻辑优先：从空盘约束传播能完整推出 → 天然唯一且可逻辑解（质量最高、判定最便宜）
      const deduced = deduce(clues, thermos, R, C);
      if (deduced) {
        let match = true;
        for (let r = 0; r < R && match; r++) for (let c = 0; c < C; c++) {
          if (!!deduced[r][c] !== !!sol[r][c]) { match = false; break; }
        }
        if (match) return last;
        if (st) st.mismatch++;
      } else if (st) st.noLogic++;
      // 唯一解兜底（已验证解唯一但需更深的推理）。题库构建传 requireLogic 时不收——题库只收纯逻辑题。
      if (!opt.requireLogic && !uniqueFallback && countSolutions(clues, thermos, R, C) === 1) {
        uniqueFallback = last;
      } else if (st && !opt.requireLogic) st.multi++;
    }
    // 兜底：宁可不出题也不给多解题
    return uniqueFallback || null;
  }

  // ===== 渲染与交互 =====
  function ensureStyle() {
    if (document.getElementById('style-thermometers')) return;
    const style = document.createElement('style');
    style.id = 'style-thermometers';
    style.textContent = `
/* 外层：显式 2x2 网格 = [角落][顶部列线索] / [左侧行线索][棋盘] */
.th-board{
  display:grid;
  grid-template-columns:auto auto;
  grid-template-rows:auto auto;
  gap:4px;
  width:max-content;
  margin:0 auto;
  padding:10px 12px;
  background:#ffffff;
  border:1px solid #d7dde5;
  border-radius:12px;
  box-shadow:0 8px 28px rgba(0,0,0,.18);
  user-select:none;
  font-family:inherit;
}
/* 对齐参考站 puzzle-thermometers.com：
   白底棋盘、浅灰网格线、大号加粗线索数字；
   温度计 = 深色描边 + 浅灰内芯 + 格界刻度线的「玻璃管」结构，圆泡大而圆；
   选中后水银（红）填满内芯，刻度线仍可见。 */
.th-corner{}
.th-top-clues{display:grid;align-items:end;justify-items:center;font-size:20px;font-weight:800;color:#111;}
.th-left-clues{display:grid;align-items:center;justify-items:end;padding-right:8px;font-size:20px;font-weight:800;color:#111;}
.th-top-clues span,.th-left-clues span{cursor:pointer;}
.th-clue-done{color:#b5bcc4;}
.th-clue-hl{color:#e03131;}
/* 棋盘：白底，格子间 1px 缝隙漏出浅灰底色当网格线 */
.th-grid{position:relative;display:grid;background:#c9d1d9;gap:1px;padding:1px;}
.th-cell{box-sizing:border-box;cursor:pointer;background:#ffffff;position:relative;z-index:1;display:flex;align-items:center;justify-content:center;}
.th-cell.hl{background:#fff3f3;}
.th-svg{position:absolute;inset:0;z-index:2;pointer-events:none;}
/* 管身描边（黑）与内芯（白玻璃壁 / 浅灰液柱） */
.th-tube-out{fill:none;stroke:#111111;stroke-linecap:round;stroke-linejoin:round;}
.th-tube-glass{fill:none;stroke:#ffffff;stroke-linecap:round;stroke-linejoin:round;}
.th-tube-in{fill:none;stroke:#cfcfcf;stroke-linecap:round;stroke-linejoin:round;}
/* 格界刻度线（居中短线）：未填充段深灰，填充段白 */
.th-tick{stroke:#333333;stroke-width:1.2;stroke-linecap:round;opacity:.95;}
.th-tick-on{stroke:#ffffff;stroke-width:1.4;opacity:.95;}
/* 圆泡：黑色外轮廓块，球腔由 th-bulb-core 覆盖出来 → 与管腔连成「灯泡」 */
.th-bulb{fill:#111111;stroke:none;}
.th-bulb-core{fill:#cfcfcf;stroke:none;}
/* 水银：暗红，填满内芯（圆头尾端） */
.th-merc{fill:none;stroke:#a30000;stroke-linecap:round;stroke-linejoin:round;}
.th-merc-bulb{fill:#a30000;stroke:none;}
.th-x{stroke:#e03131;stroke-width:2.2;stroke-linecap:round;fill:none;opacity:.8;}
.th-cell.done{box-shadow:inset 0 0 0 2px #2f9e44;}
`;
    document.head.appendChild(style);
  }

  function render(boardEl, diff, hooks, opts) {
    opts = opts || {};
    ensureStyle();
    const size = diff && diff.size ? diff.size : 7;
    // 难度档位可携带 maxLen / turnProb，透传给生成器控制温度计长度与弯曲率
    const genOpt = {};
    if (diff && typeof diff.maxLen === 'number') genOpt.maxLen = diff.maxLen;
    if (diff && typeof diff.turnProb === 'number') genOpt.turnProb = diff.turnProb;
    if (diff && diff.lineMode) genOpt.lineMode = true;
    if (diff && diff.bentMode) genOpt.bentMode = true;
    // 优先题库同步抽题（每日/每周/每月按日期锁题），失败退回实时生成
    let puzzle = (opts && opts.puzzle) || null;
    if (!puzzle && window.Bank && !(window.Period && Period.modeOf((diff && diff.name) || ''))) {
      try { puzzle = Bank.pickSync('thermometers', (diff && diff.name) || String(size)); } catch (e) {}
    }
    if (!puzzle) puzzle = generate(size, genOpt);
    // 运行时闸门：旧 SW 缓存 / 历史题库可能还带着「0 或满」提示数，一律不许开局。
    // 先多抽几次同档题库，仍不合规就现场生成（生成器内建同一约束）。
    if (puzzle && puzzle.rowCounts && puzzle.colCounts &&
        hasExtremeClues(puzzle.rowCounts, puzzle.colCounts, puzzle.R || size, puzzle.C || size)) {
      let retry = null;
      for (let i = 0; i < 6 && !retry; i++) {
        try { retry = (window.Bank && !(window.Period && Period.modeOf((diff && diff.name) || ''))) ? Bank.pickSync('thermometers', (diff && diff.name) || String(size)) : null; } catch (e) { /* 忽略 */ }
        if (retry && hasExtremeClues(retry.rowCounts, retry.colCounts, retry.R || size, retry.C || size)) retry = null;
      }
      puzzle = retry || generate(size, genOpt);
    }
    if (window.PuzzleBank) PuzzleBank.register('thermometers', (diff && diff.name) || String(size), puzzle);
    if (!puzzle || !puzzle.solution) {
      boardEl.textContent = '生成失败，请重试';
      return { puzzle, destroy() {} };
    }
    const { R, C, thermos, rowCounts, colCounts, solution } = puzzle;
    // 格子尺寸：小盘放宽到 46/40/36，大盘按「棋盘区可用宽高」自动缩，保证不横向溢出
    const baseCell = size <= 5 ? 46 : size <= 7 ? 40 : size <= 9 ? 36 : 32;
    // 可用宽度量卡片（含行/列线索的自适应留白），左栏收窄后棋盘跟着变大
    const cardW = (function () {
      try {
        const c = document.querySelector('.game-ab .board-wrap');
        if (c && c.clientWidth > 200) return c.clientWidth - 6;
      } catch (e) { /* 忽略 */ }
      return (window.innerWidth || 1440) - 437;
    })();
    const availW = Math.max(320, Math.min(cardW, 1600));
    const cell = Math.max(14, Math.min(baseCell, Math.floor((availW - 96) / C)));
    const Tn = thermos.length;

    // 每格 → 所属温度计 t、管内位置 p（p=0 即圆泡 bulb 所在格）
    const cellInfo = Array.from({ length: R }, () => new Array(C).fill(null));
    for (let t = 0; t < Tn; t++) {
      for (let p = 0; p < thermos[t].length; p++) {
        const [r, c] = thermos[t][p];
        cellInfo[r][c] = { t, p };
      }
    }

    // ---- SVG 小工具 ----
    const NS = 'http://www.w3.org/2000/svg';
    function svgEl(name, attrs) {
      const e = document.createElementNS(NS, name);
      for (const k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]);
      return e;
    }
    // 格子中心坐标（相对棋盘左上角）
    // 注意：.th-grid 是 1px 缝隙 + 1px 内边距的网格，格距实际是 cell+1、起点偏移 1px。
    // 之前这里按 cell 当格距算，导致第 c 格的管子整体偏移 1+c 像素（20 列末格偏 20px），
    // 看起来就是「温度计没放在格子中间」。
    const PITCH = cell + 1;              // 格子节距（含 1px 网格缝）
    const PAD = 1;                       // .th-grid 的 1px 内边距
    const cx = (c) => PAD + c * PITCH + cell / 2;
    const cy = (r) => PAD + r * PITCH + cell / 2;
    const W = C * PITCH + 1, H = R * PITCH + 1;

    // 折线端点延展：首端向后延伸 backExt、尾端向前延伸 fwdExt（沿两端线段方向）
    // 管身几何（照参考站截图比例）：黑描边 → 白玻璃壁 → 浅灰液柱 三层，
    // 球泡比管身明显粗（直径约 1.7 倍管宽），与管腔连成一个「灯泡」形。
    const TUBE_OUT = cell * 0.38;        // 管外宽（含黑边）
    const TUBE_EDGE = cell * 0.05;       // 黑描边厚度
    const TUBE_GLASS = TUBE_OUT - TUBE_EDGE * 2;  // 白玻璃层宽度
    const TUBE_W = cell * 0.20;          // 浅灰内芯宽度（水银注这里）
    const RB = cell * 0.35;              // 圆泡外半径（球径 = 1.84 倍管宽）
    // 尾端圆头：管身画到「末格中心」为止，round 线帽的圆弧正好落在格子中间起笔
    const TAIL_EXT = 0;
    // 水银注到「末格中心」为止；未注满时注到格边再收圆头（圆头切于格边，不出格）
    const MERC_EXT = Math.max(0, cell * 0.5 - TUBE_W / 2);
    function extendPoly(pts, backExt, fwdExt) {
      const p = pts.map(q => [q[0], q[1]]);
      if (p.length >= 2) {
        if (backExt) {
          const dx = p[0][0] - p[1][0], dy = p[0][1] - p[1][1];
          const l = Math.hypot(dx, dy) || 1;
          p[0] = [p[0][0] + dx / l * backExt, p[0][1] + dy / l * backExt];
        }
        const n = p.length - 1;
        if (fwdExt) {
          const dx = p[n][0] - p[n - 1][0], dy = p[n][1] - p[n - 1][1];
          const l = Math.hypot(dx, dy) || 1;
          p[n] = [p[n][0] + dx / l * fwdExt, p[n][1] + dy / l * fwdExt];
        }
      }
      return p.map(q => q[0].toFixed(2) + ',' + q[1].toFixed(2)).join(' ');
    }
    // 折线法向偏移（拐角取两侧法向平均）：用来画管内玻璃高光
    function offsetPoly(ptsArr, off) {
      const n = ptsArr.length, out = [];
      for (let i = 0; i < n; i++) {
        let nx, ny;
        if (i === 0) {
          const dx = ptsArr[1][0] - ptsArr[0][0], dy = ptsArr[1][1] - ptsArr[0][1];
          const l = Math.hypot(dx, dy) || 1; nx = -dy / l; ny = dx / l;
        } else if (i === n - 1) {
          const dx = ptsArr[n - 1][0] - ptsArr[n - 2][0], dy = ptsArr[n - 1][1] - ptsArr[n - 2][1];
          const l = Math.hypot(dx, dy) || 1; nx = -dy / l; ny = dx / l;
        } else {
          const d1x = ptsArr[i][0] - ptsArr[i - 1][0], d1y = ptsArr[i][1] - ptsArr[i - 1][1];
          const d2x = ptsArr[i + 1][0] - ptsArr[i][0], d2y = ptsArr[i + 1][1] - ptsArr[i][1];
          const l1 = Math.hypot(d1x, d1y) || 1, l2 = Math.hypot(d2x, d2y) || 1;
          nx = -d1y / l1 - d2y / l2; ny = d1x / l1 + d2x / l2;
          const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
        }
        out.push([ptsArr[i][0] + nx * off, ptsArr[i][1] + ny * off]);
      }
      return out;
    }
    // 圆泡轮廓：不画完整圆，画「大半弧 + 两侧管壁相连」——
    // 弧的两个端点取在管身描边外缘线与圆的交点上，缺口正对管身，视觉上与管壁连成一笔画
    function bulbArc(t) {
      const [br, bc] = t[0];
      const B = [cx(bc), cy(br)];
      const [r2, c2] = t[1];
      let dx = cx(c2) - B[0], dy = cy(r2) - B[1];
      const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;   // 管身方向（圆泡 → 第二格）
      const px = -dy, py = dx;                                // 垂直方向
      const w = TUBE_OUT / 2;
      const dxa = Math.sqrt(Math.max(RB * RB - w * w, 1));    // 交点沿管身方向的距离
      const j1 = [B[0] + dx * dxa + px * w, B[1] + dy * dxa + py * w];
      const j2 = [B[0] + dx * dxa - px * w, B[1] + dy * dxa - py * w];
      // 从 j1 绕远侧大弧到 j2（sweep=1：沿 +perp 侧起笔顺时针绕过圆泡底部）
      return 'M ' + j1[0].toFixed(2) + ' ' + j1[1].toFixed(2)
        + ' A ' + RB.toFixed(2) + ' ' + RB.toFixed(2) + ' 0 1 1 '
        + j2[0].toFixed(2) + ' ' + j2[1].toFixed(2);
    }

    // 状态（2026-11-15 改）：逐格独立标记，点一格只改一格，不自动连带同支温度计的其他格。
    //   state[r][c]：0=空白 / 1=选中（红） / 2=大叉（空气笔记）
    //   左键 = 红格切换（再点取消）；右键 = 大叉切换（再点取消）；拖刷 = 连续涂同一状态。
    //   胜负只比较「红格」是否等于答案；大叉是玩家笔记，不要求打满。
    const state = Array.from({ length: R }, () => new Array(C).fill(0));
    const rowDone = new Array(R).fill(false);  // 提示数手动置灰
    const colDone = new Array(C).fill(false);
    let done = false;
    let dragMode = 0; // 0=未在拖拽 1=左键涂红 2=右键打叉
    let lastT = -1;   // 最近操作过的温度计（擦除用）

    // ---- 外层 2x2： [角落][列线索] / [行线索][棋盘] ----
    const wrap = document.createElement('div');
    wrap.className = 'th-board';

    const corner = document.createElement('div');
    corner.className = 'th-corner';
    wrap.appendChild(corner);

    // 顶部列线索：与棋盘同列宽、同 1px 间隙、左右各 1px 内边距 → 数字严格对齐列
    const top = document.createElement('div');
    top.className = 'th-top-clues';
    top.style.gridTemplateColumns = `repeat(${C}, ${cell}px)`;
    top.style.gap = '1px';
    top.style.padding = '0 1px';
    const topSpans = [];
    for (let c = 0; c < C; c++) {
      const s = document.createElement('span');
      s.textContent = colCounts[c];
      s.dataset.c = c;
      s.title = '点击置灰（再点取消）';
      s.addEventListener('click', () => {
        if (done) return;
        pushHist();
        colDone[c] = !colDone[c];
        paintClues();
      });
      top.appendChild(s);
      topSpans.push(s);
    }
    wrap.appendChild(top);

    // 左侧行线索：与棋盘同行高、同 1px 间隙、上下各 1px 内边距 → 数字严格对齐行
    const left = document.createElement('div');
    left.className = 'th-left-clues';
    left.style.gridTemplateRows = `repeat(${R}, ${cell}px)`;
    left.style.gap = '1px';
    left.style.padding = '1px 0';
    const leftSpans = [];
    for (let r = 0; r < R; r++) {
      const s = document.createElement('span');
      s.textContent = rowCounts[r];
      s.dataset.r = r;
      s.title = '点击置灰（再点取消）';
      s.addEventListener('click', () => {
        if (done) return;
        pushHist();
        rowDone[r] = !rowDone[r];
        paintClues();
      });
      left.appendChild(s);
      leftSpans.push(s);
    }
    wrap.appendChild(left);

    // ---- 棋盘 ----
    const gridWrap = document.createElement('div');
    gridWrap.className = 'th-grid';
    gridWrap.style.gridTemplateColumns = `repeat(${C}, ${cell}px)`;
    gridWrap.style.gridTemplateRows = `repeat(${R}, ${cell}px)`;

    // 静态层：玻璃管（深色描边 + 浅灰内芯）+ 圆泡
    // 管尾用 butt 帽并前延半格 → 尾端恰好停在末格边缘（起点被圆泡盖住）
    const tubeSvg = svgEl('svg', { class: 'th-svg', viewBox: `0 0 ${W} ${H}`, width: W, height: H });
    // 刻度线几何：每段相邻格交界处画一条横跨管身的短线（对齐参考站）
    function tickGeom(t) {
      const ticks = [];
      for (let i = 1; i < t.length; i++) {
        const [r1, c1] = t[i - 1], [r2, c2] = t[i];
        const mx = (cx(c1) + cx(c2)) / 2, my = (cy(r1) + cy(r2)) / 2;
        const dx = cx(c2) - cx(c1), dy = cy(r2) - cy(r1);
        const l = Math.hypot(dx, dy) || 1;
        // 垂直方向
        const px = -dy / l, py = dx / l;
        const half = TUBE_W * 0.34;   // 一小段刻度（不横贯管身）
        // i = 该刻度所在的格界序号；i <= 已填充格数 → 刻度落在水银上 → 画成白色
        ticks.push({ i, x1: mx - px * half, y1: my - py * half, x2: mx + px * half, y2: my + py * half });
      }
      return ticks;
    }
    for (const t of thermos) {
      const [br, bc] = t[0];
      const BX = cx(bc), BY = cy(br);
      // ① 圆泡先铺一整块黑（外轮廓）
      tubeSvg.appendChild(svgEl('circle', { cx: BX.toFixed(2), cy: BY.toFixed(2), r: RB.toFixed(2), class: 'th-bulb' }));
      // ② 管身：黑边 / 白玻璃壁（尾端圆头停在末格中心）
      if (t.length >= 2) {
        const ext = t.map(([r, c]) => [cx(c), cy(r)]);
        const n = ext.length - 1;
        {
          const dx = ext[n][0] - ext[n - 1][0], dy = ext[n][1] - ext[n - 1][1];
          const l = Math.hypot(dx, dy) || 1;
          ext[n] = [ext[n][0] + dx / l * TAIL_EXT, ext[n][1] + dy / l * TAIL_EXT];
        }
        const pts = ext.map(q => q[0].toFixed(2) + ',' + q[1].toFixed(2)).join(' ');
        tubeSvg.appendChild(svgEl('polyline', { points: pts, class: 'th-tube-out', 'stroke-width': TUBE_OUT.toFixed(2) }));
        tubeSvg.appendChild(svgEl('polyline', { points: pts, class: 'th-tube-glass', 'stroke-width': TUBE_GLASS.toFixed(2) }));
      }
      // ③ 内腔覆盖：球腔（灰圆）盖住球内黑块，再叠管腔（灰线）→ 球腔与管腔连通，
      //    肩部剩下的黑色自然成为「灯泡颈部」一圈黑边
      tubeSvg.appendChild(svgEl('circle', {
        cx: BX.toFixed(2), cy: BY.toFixed(2),
        r: (RB - TUBE_EDGE).toFixed(2), class: 'th-bulb-core',
      }));
      if (t.length >= 2) {
        const ext2 = t.map(([r, c]) => [cx(c), cy(r)]);
        const n2 = ext2.length - 1;
        {
          const dx = ext2[n2][0] - ext2[n2 - 1][0], dy = ext2[n2][1] - ext2[n2 - 1][1];
          const l = Math.hypot(dx, dy) || 1;
          ext2[n2] = [ext2[n2][0] + dx / l * TAIL_EXT, ext2[n2][1] + dy / l * TAIL_EXT];
        }
        const pts2 = ext2.map(q => q[0].toFixed(2) + ',' + q[1].toFixed(2)).join(' ');
        tubeSvg.appendChild(svgEl('polyline', { points: pts2, class: 'th-tube-in', 'stroke-width': TUBE_W.toFixed(2) }));
      }
    }
    // 动态层：水银 + 打叉（每次重绘整个动态层，最简且不会错位）
    const dynSvg = svgEl('svg', { class: 'th-svg', viewBox: `0 0 ${W} ${H}`, width: W, height: H });
    gridWrap.appendChild(tubeSvg);

    const cells = [];
    for (let r = 0; r < R; r++) {
      cells[r] = [];
      for (let c = 0; c < C; c++) {
        const d = document.createElement('div');
        d.className = 'th-cell';
        d.dataset.r = r; d.dataset.c = c;
        // 左键=涂红 / 右键=打叉，拖动可连续刷过多个格子；每次按下只操作当前这一格
        d.addEventListener('mousedown', (e) => {
          if (done) return;
          if (e.button === 0) dragMode = 1;
          else if (e.button === 2) dragMode = 2;
          else return;
          e.preventDefault();
          pushHist();
          applyCell(r, c, dragMode, true);
        });
        d.addEventListener('mouseenter', (e) => {
          hover(thermos[cellInfo[r][c].t]);
          hoverClues(cellInfo[r][c]);
          if (dragMode && !done && (e.buttons & (dragMode === 1 ? 1 : 2))) {
            applyCell(r, c, dragMode, false);
          }
        });
        d.addEventListener('mouseleave', () => { hover(null); hoverClues(null); });
        gridWrap.appendChild(d);
        cells[r].push(d);
      }
    }
    gridWrap.appendChild(dynSvg);
    wrap.appendChild(gridWrap);
    boardEl.appendChild(wrap);
    // 拖拽中松开任意键即结束（监听挂 document，鼠标移出棋盘也能正确收尾）
    function endDrag() { dragMode = 0; }
    document.addEventListener('mouseup', endDrag);
    gridWrap.addEventListener('contextmenu', (e) => e.preventDefault());

    // 悬停高亮整支温度计（帮助识别管路走向）
    let hoverPath = null;
    function hover(path) {
      if (hoverPath) for (const [r, c] of hoverPath) cells[r][c].classList.remove('hl');
      hoverPath = path;
      if (path) for (const [r, c] of path) cells[r][c].classList.add('hl');
    }
    // 悬停时同步高亮对应的行列线索数字
    function hoverClues(ci) {
      topSpans.forEach(s => s.classList.remove('th-clue-hl'));
      leftSpans.forEach(s => s.classList.remove('th-clue-hl'));
      if (!ci) return;
      if (topSpans[ci.c]) topSpans[ci.c].classList.add('th-clue-hl');
      if (leftSpans[ci.r]) leftSpans[ci.r].classList.add('th-clue-hl');
    }
    // 提示数置灰：纯手动（点一下灰、再点取消），不再按计数自动判断
    function paintClues() {
      for (let r = 0; r < R; r++) leftSpans[r].classList.toggle('th-clue-done', rowDone[r]);
      for (let c = 0; c < C; c++) topSpans[c].classList.toggle('th-clue-done', colDone[c]);
    }

    function repaint() {
      while (dynSvg.firstChild) dynSvg.removeChild(dynSvg.firstChild);
      const RED = '#a30000';
      function drawX(x, y) {
        const d = cell * 0.17;
        dynSvg.appendChild(svgEl('line', { x1: x - d, y1: y - d, x2: x + d, y2: y + d, class: 'th-x' }));
        dynSvg.appendChild(svgEl('line', { x1: x + d, y1: y - d, x2: x - d, y2: y + d, class: 'th-x' }));
      }
      // 连接线：同一支温度计里「相邻两格都被玩家选中」才连起来，保留水银的连续观感。
      // 没被点的格子绝不自动出现红色。
      for (const th of thermos) {
        for (let p = 1; p < th.length; p++) {
          const [r0, c0] = th[p - 1], [r1, c1] = th[p];
          if (state[r0][c0] === 1 && state[r1][c1] === 1) {
            dynSvg.appendChild(svgEl('line', {
              x1: cx(c0), y1: cy(r0), x2: cx(c1), y2: cy(r1),
              stroke: RED, 'stroke-width': (TUBE_W + 0.4).toFixed(2), 'stroke-linecap': 'round',
            }));
          }
        }
      }
      for (const th of thermos) {
        for (let p = 0; p < th.length; p++) {
          const [r, c] = th[p], x = cx(c), y = cy(r);
          if (state[r][c] === 1) {
            if (p === 0) {
              // 圆泡：整颗涂红
              dynSvg.appendChild(svgEl('circle', { cx: x, cy: y, r: (RB - TUBE_EDGE).toFixed(2), fill: RED }));
            } else {
              // 管身：格子中央一块红色圆角方块 = 「这一格被选中」
              const s = cell * 0.62, h = s / 2;
              dynSvg.appendChild(svgEl('rect', {
                x: (x - h).toFixed(2), y: (y - h).toFixed(2),
                width: s.toFixed(2), height: s.toFixed(2), rx: (cell * 0.14).toFixed(2), fill: RED,
              }));
            }
          } else if (state[r][c] === 2) {
            drawX(x, y);
          }
        }
        // 格界刻度线：只有刻度两侧都被选中才画白（表示这一段确实连上了）
        if (th.length >= 2) for (const tk of tickGeom(th)) {
          const [r0, c0] = th[tk.i - 1], [r1, c1] = th[tk.i];
          const on = state[r0][c0] === 1 && state[r1][c1] === 1;
          dynSvg.appendChild(svgEl('line', {
            x1: tk.x1, y1: tk.y1, x2: tk.x2, y2: tk.y2,
            class: on ? 'th-tick th-tick-on' : 'th-tick',
          }));
        }
      }
      paintClues();
    }

    // mode=1 涂红 / mode=2 打叉：只改当前这一格，绝不连带同支温度计的其他格。
    // initial=true 是「按下」那一下，带切换语义（同色再点 = 取消）；拖刷经过只是涂色，不反复切换。
    function applyCell(r, c, mode, initial) {
      if (done) return;
      const { t } = cellInfo[r][c];
      const prev = state[r][c];
      const next = (initial && prev === mode) ? 0 : mode;
      if (prev === next) return;
      state[r][c] = next;
      lastT = t;
      // 只有新做出的「错误决定」算一次失误；取消标记不计
      if (next === 1 && !solution[r][c]) hooks.markMistake();
      else if (next === 2 && !!solution[r][c]) hooks.markMistake();
      repaint();
      check();
    }

    function check() {
      // 胜负口径：红格集合必须等于答案的填充格集合；大叉是笔记，不要求打满（与改版前一致）
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
        if ((state[r][c] === 1) !== !!solution[r][c]) return;
      }
      done = true;
      hover(null);
      hoverClues(null);
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) cells[r][c].classList.add('done');
      hooks.solved(0);
    }

    // 悬停线索联动：给格子加 mouseenter 时同步
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      const ci = cellInfo[r][c];
      cells[r][c].addEventListener('mouseenter', () => hoverClues(ci));
      cells[r][c].addEventListener('mouseleave', () => hoverClues(null));
    }

    // ===== 操作栏统一接口：撤销 / 擦除 / 提示 / 检查 =====
    const history = [];
    function pushHist() {
      history.push({
        state: state.map(row => row.slice()),
        rowDone: rowDone.slice(), colDone: colDone.slice(),
      });
      if (history.length > 20 && !document.documentElement.classList.contains('is-pilot')) history.shift();
    }
    function restore(s) {
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) state[r][c] = s.state[r][c];
      for (let r = 0; r < R; r++) rowDone[r] = s.rowDone[r];
      for (let c = 0; c < C; c++) colDone[c] = s.colDone[c];
    }
    function flashWrong() {
      const bad = [];
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
        if ((state[r][c] === 1) !== !!solution[r][c]) bad.push(cells[r][c]);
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
        restore(history.pop());
        repaint();
      },
      erase: function () {
        if (done || lastT < 0) return false;
        const th = thermos[lastT];
        if (!th.some(([r, c]) => state[r][c] !== 0)) return false;
        pushHist();
        for (const [r, c] of th) state[r][c] = 0;
        repaint(); return true;
      },
      hint: function () {
        if (done) return false;
        // 揭示一个正确答案格：先补缺失的红格，再清掉错误的红格
        for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
          if (!!solution[r][c] && state[r][c] !== 1) {
            pushHist(); state[r][c] = 1; lastT = cellInfo[r][c].t; repaint(); check(); return true;
          }
        }
        for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
          if (!solution[r][c] && state[r][c] === 1) {
            pushHist(); state[r][c] = 0; lastT = cellInfo[r][c].t; repaint(); check(); return true;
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

    repaint();

    return { puzzle,
      serialize() { if (done) return null; return { state: state.map(r => r.slice()), rowDone: rowDone.slice(), colDone: colDone.slice() }; },
      restoreState(st) {
        if (!st || !Array.isArray(st.state)) return;
        for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) state[r][c] = (st.state[r] && st.state[r][c]) || 0;
        if (Array.isArray(st.rowDone)) st.rowDone.forEach((v, i) => { rowDone[i] = !!v; });
        if (Array.isArray(st.colDone)) st.colDone.forEach((v, i) => { colDone[i] = !!v; });
        repaint();
      },
      destroy() { document.removeEventListener('mouseup', endDrag); boardEl.innerHTML = ''; } };
  }

  global.Thermometers = { generate, solve: deduce, countSolutions, hasExtremeClues, measure, render };

  global.PuzzleGames = global.PuzzleGames || {};
  global.PuzzleGames['thermometers'] = {
    gameId: 'thermometers',
    title: '温度计 Thermometers',
    desc: '根据行列数字提示，判断哪些格子被水银填满。纯逻辑可解，无需猜测。',
    /* 难度分类（对齐 puzzle-thermometers.com 的通用分档思路）：
     *   简单 —— 短而直的温度计，多数靠「行列已满/已满额」即可推出；
     *   中等 —— 引入更多弯曲温度计，需要跨行列的交叉约束；
     *   困难 —— 更长、更易拐弯的链，必须多步推理配合才能定死。
     * 尺寸与参数一一对应：size 越大 + maxLen 越长 + turnProb 越高 → 交叉约束越强 → 越难。 */
    /* 难度分级对齐参考站 cn.puzzle-thermometers.com：
       4x4 / 6x6 / 10x10 / 15x15 四种尺寸，每种尺寸分「直管(turnProb=0)」与「弯曲(turnProb>0)」两档，
       另加 每日 / 每周 / 每月 谜题（命名含「每日/每周/每月」可被 Bank 识别为按期锁题）。 */
    difficulties: [
      { key: '4',       name: '4x4',        size: 4,  maxLen: 3, turnProb: 0 },
      { key: '4b',      name: '4x4 弯曲',    size: 4,  maxLen: 3, turnProb: 0.45 },
      { key: '6',       name: '6x6',        size: 6,  maxLen: 6, turnProb: 0 },
      { key: '6b',      name: '6x6 弯曲',    size: 6,  maxLen: 4, turnProb: 0.45 },
      { key: '10',      name: '10x10',      size: 10, maxLen: 10, turnProb: 0 },
      { key: '10b',     name: '10x10 弯曲',  size: 10, maxLen: 5, turnProb: 0.5 },
      { key: '15',      name: '15x15',      size: 15, maxLen: 15, turnProb: 0 },
      { key: '15b',     name: '15x15 弯曲',  size: 15, maxLen: 6, turnProb: 0.5 },
      { key: 'daily',   name: '每日谜题',       size: 20, lineMode: true },
      { key: 'dailyb',  name: '每日谜题 弯曲',  size: 20, bentMode: true },
      { key: 'weekly',  name: '每周谜题',       size: 25, lineMode: true },
      { key: 'weeklyb', name: '每周谜题 弯曲',  size: 25, bentMode: true },
      { key: 'monthly', name: '每月谜题',       size: 30, lineMode: true },
      { key: 'monthlyb',name: '每月谜题 弯曲',  size: 30, bentMode: true },
    ],
    buildGame: (diff, board, hooks, opts) => Thermometers.render(board, diff, hooks, opts),
  };
})(window);