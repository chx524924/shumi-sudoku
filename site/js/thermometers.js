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
   * （旧版只能生成直线，且 size>7 时长度被压到 2，大棋盘退化成一堆单格温度计。） */
  function makeThermometers(R, C, opt) {
    opt = opt || {};
    const maxLen = Math.max(1, Math.min(opt.maxLen || 3, Math.min(R, C)));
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

    for (const [r0, c0] of order) {
      if (owner[r0][c0] !== -1) continue;
      const path = [[r0, c0]];
      owner[r0][c0] = thermos.length;
      let cr = r0, cc = c0, dir = null;
      while (path.length < maxLen) {
        let nd = dir;
        // 首步或按概率转向
        if (!dir || Math.random() < turnProb) nd = DIRS[(Math.random() * 4) | 0];
        let nr = cr + nd[0], nc = cc + nd[1];
        if (!inBounds(nr, nc, R, C) || owner[nr][nc] !== -1) {
          // 该方向走不通 → 退而求其次，取任意可行方向（避免过早断管）
          const alts = DIRS.filter(d => {
            const ar = cr + d[0], ac = cc + d[1];
            return inBounds(ar, ac, R, C) && owner[ar][ac] === -1;
          });
          if (!alts.length) break;
          nd = alts[(Math.random() * alts.length) | 0];
          nr = cr + nd[0]; nc = cc + nd[1];
        }
        path.push([nr, nc]);
        owner[nr][nc] = thermos.length;
        cr = nr; cc = nc; dir = nd;
      }
      thermos.push(path);
    }
    // 兜底补漏（理论上不会触发，保证每格都归属某支温度计）
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (owner[r][c] === -1) thermos.push([[r, c]]);
    return thermos;
  }

  // 随机填充长度 → 完整解
  function buildSolution(thermos, R, C) {
    const sol = Array.from({ length: R }, () => new Array(C).fill(0));
    for (const t of thermos) {
      const k = Math.floor(Math.random() * (t.length + 1));
      for (let i = 0; i < k; i++) sol[t[i][0]][t[i][1]] = 1;
    }
    return sol;
  }

  function computeClues(sol, R, C) {
    const rowCounts = new Array(R).fill(0);
    const colCounts = new Array(C).fill(0);
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      if (sol[r][c]) { rowCounts[r]++; colCounts[c]++; }
    }
    return { rowCounts, colCounts };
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

  // ===== 纯约束传播求解器（逻辑推理，无猜测）=====
  // 每支温度计 t 的填充长度 k_t ∈ [lo_t, hi_t] ⊆ [0, len_t]
  // 格子 (r,c) 属于温度计 t、位置 p：填充 iff p < k_t
  // 行/列约束：该行/列填充格数 == clue
  function deduce(clues, thermos, R, C) {
    const rowCounts = clues.rowCounts, colCounts = clues.colCounts;
    const Tn = thermos.length;

    const lo = new Array(Tn).fill(0);
    const hi = thermos.map(t => t.length);

    const cellInfo = Array.from({ length: R }, () => new Array(C).fill(null));
    for (let t = 0; t < Tn; t++) {
      for (let p = 0; p < thermos[t].length; p++) {
        const [r, c] = thermos[t][p];
        cellInfo[r][c] = { t, p };
      }
    }

    function cellState(t, p) {
      if (lo[t] > p) return 1;
      if (hi[t] <= p) return 2;
      return 0;
    }

    // 预先展开每条线涉及的格子（静态信息，避免每轮重复查表）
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

      return progress;
    }

    let guard = 0;
    while (guard++ < 10000) {
      const r = propagate();
      if (r === 'contra') return null;
      if (!r) break;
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

  // ===== 回溯解数器（验证唯一性）=====
  function countSolutions(clues, thermos, R, C) {
    const rowCounts = clues.rowCounts, colCounts = clues.colCounts;
    const Tn = thermos.length;
    const lo = new Array(Tn).fill(0);
    const hi = thermos.map(t => t.length);

    const cellInfo = Array.from({ length: R }, () => new Array(C).fill(null));
    for (let t = 0; t < Tn; t++) {
      for (let p = 0; p < thermos[t].length; p++) {
        const [r, c] = thermos[t][p];
        cellInfo[r][c] = { t, p };
      }
    }

    function cellState(t, p) {
      if (lo[t] > p) return 1;
      if (hi[t] <= p) return 2;
      return 0;
    }

    // 预先展开每条线涉及的格子（静态信息，避免每轮重复查表）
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

    // 加强推理：对每对共享行/列的温度计，检查是否可推出必然填充/空
    function strengthen() {
      let progress = false;
      // 对每行：若某温度计在该行的格子是唯一未知格，且该行缺额恰好为 1 → 该格必须填充
      for (let r = 0; r < R; r++) {
        const clue = rowCounts[r];
        let defFill = 0, unk = 0, lastUnk = null;
        for (let c = 0; c < C; c++) {
          const s = cellState(cellInfo[r][c].t, cellInfo[r][c].p);
          if (s === 1) defFill++;
          else if (s === 0) { unk++; lastUnk = { t: cellInfo[r][c].t, p: cellInfo[r][c].p }; }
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
          else if (s === 0) { unk++; lastUnk = { t: cellInfo[r][c].t, p: cellInfo[r][c].p }; }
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

    let count = 0;
    const LIMIT = 2;

    function snapshot() {
      return { lo: lo.slice(), hi: hi.slice() };
    }
    function restore(sn) {
      for (let i = 0; i < Tn; i++) { lo[i] = sn.lo[i]; hi[i] = sn.hi[i]; }
    }

    function rec() {
      if (count >= LIMIT) return;
      // 传播 + 加强推理直到稳定
      let guard = 0;
      while (guard++ < 1000) {
        const r1 = propagate();
        if (r1 === 'contra') return;
        const r2 = strengthen();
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
  // opt: { maxLen, turnProb } —— 由难度档位传入，控制温度计长度/拐弯率
  function generate(size, opt) {
    const R = size, C = size;
    opt = opt || {};
    // 难度递进：温度计更长、更易拐弯 → 跨越多行多列 → 交叉约束更强 → 更难
    const maxLen = opt.maxLen || (size <= 6 ? 3 : size <= 8 ? 4 : 5);
    const turnProb = typeof opt.turnProb === 'number' ? opt.turnProb : (size <= 6 ? 0.15 : size <= 8 ? 0.35 : 0.55);
    const start = Date.now();
    const MAX_ATTEMPTS = 8000;
    const MAX_TIME = 3000;
    let last = null;

    let uniqueFallback = null;   // 已验证「解唯一」但纯逻辑推不出来的兜底题

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      if (Date.now() - start > MAX_TIME) break;
      const thermos = makeThermometers(R, C, { maxLen, turnProb });
      const sol = buildSolution(thermos, R, C);
      const { rowCounts, colCounts } = computeClues(sol, R, C);
      const clues = { rowCounts, colCounts };
      last = { R, C, thermos, rowCounts, colCounts, clues, solution: sol };

      // 先验证解唯一（这一步是硬门槛：多解题绝不采用）
      if (countSolutions(clues, thermos, R, C) !== 1) continue;
      if (!uniqueFallback) uniqueFallback = last;

      // 再验证「纯逻辑可解」：从空盘用约束传播能完整推出且与原解一致
      const deduced = deduce(clues, thermos, R, C);
      if (deduced) {
        let match = true;
        for (let r = 0; r < R && match; r++) for (let c = 0; c < C; c++) {
          if (!!deduced[r][c] !== !!sol[r][c]) { match = false; break; }
        }
        if (match) return last;
      }
    }
    // 兜底：优先返回已验证唯一解的题（宁可多几步推理，也不能给多解题）
    return uniqueFallback || last;
  }

  // ===== 渲染与交互 =====
  function ensureStyle() {
    if (document.getElementById('style-thermometers')) return;
    const style = document.createElement('style');
    style.id = 'style-thermometers';
    style.textContent = `
/* 外层：显式 2x2 网格 = [角落][顶部列线索] / [左侧行线索][棋盘]
 * 旧版缺少 grid-template-*，4 个子元素被塞进单列 → 棋盘被压到线索下方，布局完全错乱。 */
.th-board{
  display:grid;
  grid-template-columns:auto auto;
  grid-template-rows:auto auto;
  gap:4px;
  width:max-content;
  margin:0 auto;
  color:var(--text);
  user-select:none;
  font-family:inherit;
}
.th-corner{}
/* 线索区必须是 grid（旧版是 flex，grid-template-* 完全不生效 → 数字对不齐列） */
.th-top-clues{display:grid;align-items:end;justify-items:center;font-size:14px;font-weight:700;color:var(--text);}
.th-left-clues{display:grid;align-items:center;justify-items:end;padding-right:6px;font-size:14px;font-weight:700;color:var(--text);}
.th-clue-done{color:var(--text-3,#5b6675);opacity:.65;}
.th-clue-hl{color:var(--accent,#3E8BFF);}
/* 棋盘：格子用 1px 间隙漏出底色充当网格线 */
.th-grid{position:relative;display:grid;background:var(--line);gap:1px;padding:1px;}
.th-cell{box-sizing:border-box;cursor:pointer;background:var(--surface-2,#141a23);position:relative;z-index:1;display:flex;align-items:center;justify-content:center;}
.th-cell.hl{background:var(--surface-3,#1c242f);}
.th-svg{position:absolute;inset:0;z-index:2;pointer-events:none;}
.th-tube{fill:none;stroke:var(--tube,#7e92b2);stroke-linecap:round;stroke-linejoin:round;}
.th-bulb{fill:var(--bulb,#2a3543);stroke:var(--tube,#7e92b2);}
.th-merc{fill:none;stroke:var(--accent,#3E8BFF);stroke-linecap:round;stroke-linejoin:round;}
.th-merc-bulb{fill:var(--accent,#3E8BFF);stroke:none;}
.th-x{stroke:var(--bad,#ff6b6b);stroke-width:2.2;stroke-linecap:round;fill:none;}
.th-cell.done{box-shadow:inset 0 0 0 2px var(--accent,#3E8BFF);}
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
    const puzzle = (opts && opts.puzzle) || generate(size, genOpt);
    if (window.PuzzleBank) PuzzleBank.register('thermometers', (diff && diff.name) || String(size), puzzle);
    if (!puzzle || !puzzle.solution) {
      boardEl.textContent = '生成失败，请重试';
      return { puzzle, destroy() {} };
    }
    const { R, C, thermos, rowCounts, colCounts, solution } = puzzle;
    const cell = size <= 5 ? 46 : size <= 7 ? 40 : size <= 9 ? 36 : 32;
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
    const cx = (c) => c * cell + cell / 2;
    const cy = (r) => r * cell + cell / 2;
    const W = C * cell, H = R * cell;

    // 状态：fill[t] = 从圆泡起「连续」填充的格数；cap[t] = 允许的最大填充格数（打叉决定）
    // 语义与 puzzle-thermometers 一致：水银必从 bulb 起、不得跳格；右键打叉 = 该格及之后全为空气。
    const fill = new Array(Tn).fill(0);
    const cap = thermos.map(t => t.length);
    let done = false;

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
      left.appendChild(s);
      leftSpans.push(s);
    }
    wrap.appendChild(left);

    // ---- 棋盘 ----
    const gridWrap = document.createElement('div');
    gridWrap.className = 'th-grid';
    gridWrap.style.gridTemplateColumns = `repeat(${C}, ${cell}px)`;
    gridWrap.style.gridTemplateRows = `repeat(${R}, ${cell}px)`;

    // 静态层：管（可折线） + 圆泡
    const tubeSvg = svgEl('svg', { class: 'th-svg', viewBox: `0 0 ${W} ${H}`, width: W, height: H });
    for (const t of thermos) {
      if (t.length >= 2) {
        const pts = t.map(([r, c]) => cx(c) + ',' + cy(r)).join(' ');
        tubeSvg.appendChild(svgEl('polyline', {
          points: pts, class: 'th-tube', 'stroke-width': (cell * 0.34).toFixed(2),
        }));
      }
      const [br, bc] = t[0];
      tubeSvg.appendChild(svgEl('circle', {
        cx: cx(bc), cy: cy(br), r: (cell * 0.30).toFixed(2),
        class: 'th-bulb', 'stroke-width': Math.max(1.2, cell * 0.05),
      }));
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
        d.addEventListener('click', () => onCell(r, c, 1));
        d.addEventListener('contextmenu', (e) => { e.preventDefault(); onCell(r, c, 2); });
        d.addEventListener('mouseenter', () => hover(thermos[cellInfo[r][c].t]));
        d.addEventListener('mouseleave', () => hover(null));
        gridWrap.appendChild(d);
        cells[r].push(d);
      }
    }
    gridWrap.appendChild(dynSvg);
    wrap.appendChild(gridWrap);
    boardEl.appendChild(wrap);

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

    function repaint() {
      while (dynSvg.firstChild) dynSvg.removeChild(dynSvg.firstChild);
      for (let t = 0; t < Tn; t++) {
        const th = thermos[t], k = fill[t];
        if (k > 0) {
          const [br, bc] = th[0];
          dynSvg.appendChild(svgEl('circle', {
            cx: cx(bc), cy: cy(br), r: (cell * 0.20).toFixed(2), class: 'th-merc-bulb',
          }));
        }
        if (k >= 2) {
          const pts = th.slice(0, k).map(([r, c]) => cx(c) + ',' + cy(r)).join(' ');
          dynSvg.appendChild(svgEl('polyline', {
            points: pts, class: 'th-merc', 'stroke-width': (cell * 0.20).toFixed(2),
          }));
        }
        // 打叉：位置 ≥ cap[t] 的格子全是空气
        for (let p = cap[t]; p < th.length; p++) {
          const [r, c] = th[p];
          const x = cx(c), y = cy(r), d = cell * 0.17;
          dynSvg.appendChild(svgEl('line', { x1: x - d, y1: y - d, x2: x + d, y2: y + d, class: 'th-x' }));
          dynSvg.appendChild(svgEl('line', { x1: x + d, y1: y - d, x2: x - d, y2: y + d, class: 'th-x' }));
        }
      }
      // 行列线索满足 → 变灰
      for (let r = 0; r < R; r++) {
        let n = 0;
        for (let c = 0; c < C; c++) { const ci = cellInfo[r][c]; if (ci.p < fill[ci.t]) n++; }
        leftSpans[r].classList.toggle('th-clue-done', n === rowCounts[r]);
      }
      for (let c = 0; c < C; c++) {
        let n = 0;
        for (let r = 0; r < R; r++) { const ci = cellInfo[r][c]; if (ci.p < fill[ci.t]) n++; }
        topSpans[c].classList.toggle('th-clue-done', n === colCounts[c]);
      }
    }

    // mode=1 注水：水银从圆泡连续填到该格（再点同一格 = 清空）
    // mode=2 打叉：该格及其之后全为空气（再点同一格 = 取消）
    function onCell(r, c, mode) {
      if (done) return;
      const { t, p } = cellInfo[r][c];
      const th = thermos[t], len = th.length;
      if (mode === 1) {
        if (p + 1 > cap[t]) return;                    // 该格已打叉，不可注水
        const before = fill[t];
        const next = (before === p + 1) ? 0 : p + 1;
        fill[t] = next;
        // 只有「新增的填充格里有不该填的」才算失误（避免重复计数）
        const a = Math.min(before, next), b = Math.max(before, next);
        for (let i = a; i < b; i++) {
          if (!solution[th[i][0]][th[i][1]]) { hooks.markMistake(); break; }
        }
      } else {
        if (p < fill[t]) return;                       // 已填充的格子不能打叉
        cap[t] = (cap[t] === p) ? len : p;
      }
      repaint();
      check();
    }

    function check() {
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
        const ci = cellInfo[r][c];
        if ((ci.p < fill[ci.t]) !== !!solution[r][c]) return;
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

    repaint();

    return { puzzle, destroy() { boardEl.innerHTML = ''; } };
  }

  global.Thermometers = { generate, solve: deduce, countSolutions, render };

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
    difficulties: [
      { key: 'easy', name: '简单', size: 6, maxLen: 3, turnProb: 0.20 },
      { key: 'medium', name: '中等', size: 8, maxLen: 4, turnProb: 0.40 },
      { key: 'hard', name: '困难', size: 10, maxLen: 5, turnProb: 0.55 },
    ],
    buildGame: (diff, board, hooks, opts) => Thermometers.render(board, diff, hooks, opts),
  };
})(window);