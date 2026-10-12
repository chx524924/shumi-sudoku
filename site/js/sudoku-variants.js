/* ===== 数谜 ShuMi — 变形数独超集引擎 =====
 * 依据 variants-data.js 的 Rule 生成/校验含约束的唯一解。
 * 约束统一为"格索引(0..80)"空间：
 *  - 标准：行/列 + 3×3 宫（jigsaw 用 regions 代替宫）
 *  - regions：额外区域（对角线/金字塔/窗口/锯齿/蜂巢斜向）各 1-9 不重复
 *  - 负约束：VX(相邻和≠5/10)、连续/不连续(相邻差≠1)，在生成时即纳入
 *  - 标记 V/X/白点/外提示/笼和 均从解推导（保证"全标/笼和"天然成立）
 */
(function (global) {
  'use strict';

  const N = 9;

  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  // 预构建约束结构
  function buildCtx(rule) {
    const ctx = {
      rule,
      isJigsaw: rule.type === 'jigsaw',
      hasBox: rule.type !== 'jigsaw',           // jigsaw 用 regions 代替宫
      // 仅「不连续」是真正的负约束（生成时禁止任意正交相邻差=1）。
      // VX / 连续 属"标注型"变体：V/X 标记与白点只是解的注解，不额外缩小解空间，
      // 若在生成时施加负约束会导致解中不存在可标注的对（标记为空、看起来同标准数独）。
      negative: (rule.type === 'nonconsecutive'),
      negKind: 'diff',
      hasRegions: !!(rule.regions && rule.regions.length),
      // 每格的邻居预计算（正交）
      neighbors: Array.from({ length: 81 }, () => []),
    };
    // 邻居
    for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
      const i = r * 9 + c;
      if (r > 0) ctx.neighbors[i].push((r - 1) * 9 + c);
      if (r < 8) ctx.neighbors[i].push((r + 1) * 9 + c);
      if (c > 0) ctx.neighbors[i].push(r * 9 + (c - 1));
      if (c < 8) ctx.neighbors[i].push(r * 9 + (c + 1));
    }
    // 每格所属"宫/区域"（含标准宫 + 额外 regions），用于快速冲突判断
    // 用"区域分组"：每个约束组是一个格列表。生成时对每组检查不重复即可。
    const groups = [];   // 每组是格索引数组
    // 行
    for (let r = 0; r < 9; r++) { const g = []; for (let c = 0; c < 9; c++) g.push(r * 9 + c); groups.push(g); }
    // 列
    for (let c = 0; c < 9; c++) { const g = []; for (let r = 0; r < 9; r++) g.push(r * 9 + c); groups.push(g); }
    // 宫
    if (ctx.hasBox) {
      for (let br = 0; br < 3; br++) for (let bc = 0; bc < 3; bc++) {
        const g = [];
        for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) g.push((br * 3 + r) * 9 + (bc * 3 + c));
        groups.push(g);
      }
    }
    // 额外 regions
    if (rule.regions) for (const g of rule.regions) groups.push(g.slice());
    // 杀手笼：每笼也作为"不重复组"（笼内不允许重复）
    if (rule.cageTemplate) for (const cage of rule.cageTemplate) groups.push(cage.cells.slice());

    ctx.groups = groups;
    // 每格所属组索引（去重）
    ctx.cellGroups = Array.from({ length: 81 }, () => []);
    groups.forEach((g, gi) => g.forEach(i => ctx.cellGroups[i].push(gi)));
    return ctx;
  }

  // 放置 v 到 i 是否合法（仅组冲突 + 负约束）
  function isLegal(ctx, g, i, v) {
    // 组冲突
    for (const gi of ctx.cellGroups[i]) {
      for (const j of ctx.groups[gi]) {
        if (j !== i && g[j] === v) return false;
      }
    }
    // 负约束（正交邻居）:放置时若邻居已填，检查其与 v 的关系
    if (ctx.negative) {
      for (const nb of ctx.neighbors[i]) {
        const nv = g[nb];
        if (nv !== 0) {
          if (ctx.negKind === 'sum') { // VX: 不允许和=5或10
            if (nv + v === 5 || nv + v === 10) return false;
          } else { // 连续/不连续: 不允许差=1
            if (Math.abs(nv - v) === 1) return false;
          }
        }
      }
    }
    return true;
  }

  function fillGrid(ctx, g, budget) {
    // 位掩码 + 隐藏单数传播 + MRV：锯齿等弱约束下也能稳定毫秒级填满
    budget = budget || 40000;
    const masks = new Array(ctx.groups.length).fill(0);
    const neg = ctx.negative, negKind = ctx.negKind;
    // 节点预算：随机锯齿区域偶发病态搜索（分钟级），超预算快速失败 → generate 外层换一次重试
    let nodes = 0, aborted = false;
    function candOK(i, v) {
      const bit = 1 << v;
      for (const gi of ctx.cellGroups[i]) if (masks[gi] & bit) return false;
      if (neg) {
        for (const nb of ctx.neighbors[i]) {
          const nv = g[nb];
          if (!nv) continue;
          if (negKind === 'sum') { if (nv + v === 5 || nv + v === 10) return false; }
          else if (Math.abs(nv - v) === 1) return false;
        }
      }
      return true;
    }
    function place(i, v) { g[i] = v; const bit = 1 << v; for (const gi of ctx.cellGroups[i]) masks[gi] |= bit; }
    function unplace(i, v) { g[i] = 0; const bit = 1 << v; for (const gi of ctx.cellGroups[i]) masks[gi] &= ~bit; }
    function propagate() {
      const placed = [];
      let changed = true;
      while (changed) {
        changed = false;
        for (let gi = 0; gi < ctx.groups.length; gi++) {
          const grp = ctx.groups[gi];
          const gmask = masks[gi];
          for (let v = 1; v <= 9; v++) {
            const bit = 1 << v;
            if (gmask & bit) continue;
            let spot = -1, cnt = 0;
            for (let x = 0; x < grp.length; x++) {
              const i = grp[x];
              if (g[i]) continue;
              if (candOK(i, v)) { cnt++; spot = i; if (cnt > 1) break; }
            }
            if (cnt === 0) { for (const p of placed) unplace(p, g[p]); return null; }
            if (cnt === 1) { place(spot, v); placed.push(spot); changed = true; }
          }
        }
      }
      return placed;
    }
    function dfs() {
      if (aborted) return false;
      if (++nodes > budget) { aborted = true; return false; }
      const forced = propagate();
      if (forced === null) return false;
      let best = -1, bestCand = 0, bestN = 10;
      for (let i = 0; i < 81; i++) {
        if (g[i]) continue;
        let cand = 0, n = 0;
        for (let v = 1; v <= 9; v++) if (candOK(i, v)) { cand |= 1 << v; n++; }
        if (n === 0) { for (const p of forced) unplace(p, g[p]); return false; }
        if (n < bestN) { bestN = n; best = i; bestCand = cand; if (n === 1) break; }
      }
      if (best === -1) return true; // 填满且合法（forced 保留在盘上）
      const vals = [];
      for (let v = 1; v <= 9; v++) if (bestCand & (1 << v)) vals.push(v);
      shuffle(vals);
      for (const v of vals) {
        place(best, v);
        if (dfs()) return true;
        unplace(best, v);
      }
      for (const p of forced) unplace(p, g[p]);
      return false;
    }
    return dfs();
  }

  /* 数解（最多到 limit）。
   * marks（可选）：连续数独专用——全标规则下的白点对 [{a,b}]。
   *   传入后校验完整规则：标记对必须差=1，未标记正交对必须差≠1。
   *   （旧版挖洞时只查行列宫，未查「未标记差≠1」，导致连续数独提示数虚高、难度偏低） */
  function countSolutions(ctx, g, limit, marks) {
    limit = limit || 2;
    // 连续数独：标记对查表（键 = 小索引,大索引）
    let markPair = null;
    if (marks && marks.length) {
      markPair = new Set();
      for (const m of marks) markPair.add(Math.min(m.a, m.b) + ',' + Math.max(m.a, m.b));
    }
    // 位掩码：每组已用数字（锯齿等弱约束下比逐格扫描快一个量级以上）
    const masks = new Array(ctx.groups.length).fill(0);
    for (let i = 0; i < 81; i++) {
      const v = g[i];
      if (!v) continue;
      const bit = 1 << v;
      for (const gi of ctx.cellGroups[i]) {
        if (masks[gi] & bit) return 0; // 初始盘面已冲突
        masks[gi] |= bit;
      }
    }
    const neg = ctx.negative, negKind = ctx.negKind;
    function candOK(i, v) {
      const bit = 1 << v;
      for (const gi of ctx.cellGroups[i]) if (masks[gi] & bit) return false;
      if (neg) {
        for (const nb of ctx.neighbors[i]) {
          const nv = g[nb];
          if (!nv) continue;
          if (negKind === 'sum') { if (nv + v === 5 || nv + v === 10) return false; }
          else if (Math.abs(nv - v) === 1) return false;
        }
      }
      // 连续数独（全标）：标记对差=1，未标记对差≠1
      if (markPair) {
        for (const nb of ctx.neighbors[i]) {
          const nv = g[nb];
          if (!nv) continue;
          const marked = markPair.has(Math.min(i, nb) + ',' + Math.max(i, nb));
          const d = Math.abs(nv - v);
          if (marked ? d !== 1 : d === 1) return false;
        }
      }
      return true;
    }
    let count = 0;
    // 节点预算：弱约束下计数可能病态爆炸（分钟级）；超预算按 2（非唯一）保守返回，
    // 挖洞阶段只会"少挖一个洞"而不会破坏唯一性
    let nodes = 0, exhausted = false;
    // 隐藏单数传播：某组某数字只剩一格可放 → 强制放置（弱约束谜题的关键剪枝）
    function propagate() {
      const placed = [];
      let changed = true;
      while (changed) {
        changed = false;
        for (let gi = 0; gi < ctx.groups.length; gi++) {
          const grp = ctx.groups[gi];
          const gmask = masks[gi];
          for (let v = 1; v <= 9; v++) {
            const bit = 1 << v;
            if (gmask & bit) continue;
            let spot = -1, cnt = 0;
            for (let x = 0; x < grp.length; x++) {
              const i = grp[x];
              if (g[i]) continue;
              if (candOK(i, v)) { cnt++; spot = i; if (cnt > 1) break; }
            }
            if (cnt === 0) { rollback(placed); return null; }
            if (cnt === 1) {
              g[spot] = v;
              for (const gg of ctx.cellGroups[spot]) masks[gg] |= bit;
              placed.push(spot);
              changed = true;
            }
          }
        }
      }
      return placed;
    }
    function rollback(placed) {
      for (const i of placed) {
        const v = g[i]; g[i] = 0;
        for (const gi of ctx.cellGroups[i]) masks[gi] &= ~(1 << v);
      }
    }
    function dfs() {
      if (exhausted) return;
      if (++nodes > 400000) { exhausted = true; count = Math.max(count, 2); rollback(forced); return; }
      const forced = propagate();
      if (forced === null) return;
      // MRV：选候选数最少的空格
      let best = -1, bestCand = 0, bestN = 10;
      for (let i = 0; i < 81; i++) {
        if (g[i]) continue;
        let cand = 0, n = 0;
        for (let v = 1; v <= 9; v++) if (candOK(i, v)) { cand |= 1 << v; n++; }
        if (n === 0) { rollback(forced); return; }           // 死局
        if (n < bestN) { bestN = n; best = i; bestCand = cand; if (n === 1) break; }
      }
      if (best === -1) { count++; rollback(forced); return; }
      for (let v = 1; v <= 9; v++) {
        const bit = 1 << v;
        if (!(bestCand & bit)) continue;
        g[best] = v;
        for (const gi of ctx.cellGroups[best]) masks[gi] |= bit;
        dfs();
        g[best] = 0;
        for (const gi of ctx.cellGroups[best]) masks[gi] &= ~bit;
        if (count >= limit) break;
      }
      rollback(forced);
    }
    dfs();
    return count;
  }

  // 从满解推导该玩法的"标记/提示/笼和"数据
  function deriveExtras(rule, solution) {
    const idx = (r, c) => r * 9 + c;
    const extras = {};

    if (rule.type === 'vx') {
      const marks = []; // {a,b,type}
      for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
        const a = idx(r, c);
        if (c + 1 < 9) { const b = idx(r, c + 1); const s = solution[a] + solution[b]; if (s === 5) marks.push({ a, b, type: 'V' }); else if (s === 10) marks.push({ a, b, type: 'X' }); }
        if (r + 1 < 9) { const b = idx(r + 1, c); const s = solution[a] + solution[b]; if (s === 5) marks.push({ a, b, type: 'V' }); else if (s === 10) marks.push({ a, b, type: 'X' }); }
      }
      extras.marks = marks;
    } else if (rule.type === 'consecutive') {
      const marks = [];
      for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
        const a = idx(r, c);
        if (c + 1 < 9) { const b = idx(r, c + 1); if (Math.abs(solution[a] - solution[b]) === 1) marks.push({ a, b, type: 'con' }); }
        if (r + 1 < 9) { const b = idx(r + 1, c); if (Math.abs(solution[a] - solution[b]) === 1) marks.push({ a, b, type: 'con' }); }
      }
      extras.marks = marks;
    } else if (rule.type === 'outside') {
      extras.outside = global.VariantsData.makeOutsideFromSolution(solution);
    } else if (rule.type === 'killer') {
      // 笼和 = 解内每笼实际和
      extras.cageSums = rule.cageTemplate.map(c => ({ cells: c.cells, sum: c.cells.reduce((s, i) => s + solution[i], 0) }));
    } else if (rule.type === 'jigsaw' && rule.regions) {
      // 锯齿实际区域必须随题落库（引擎可能中途换过随机区域，渲染/高亮/校验都要用本题自己的区域）
      extras.regions = rule.regions;
    }
    return extras;
  }

  // 生成含唯一解的题
  // 锯齿区域合法性：9 区、每区 9 格、互不重叠、覆盖 81 格、每区四连通
  function jigsawRegionsOK(regs) {
    if (!regs || regs.length !== 9) return false;
    const seen = new Set();
    for (const reg of regs) {
      if (!Array.isArray(reg) || reg.length !== 9) return false;
      const set = new Set(reg);
      for (const i of reg) { if (seen.has(i)) return false; seen.add(i); }
      const q = [reg[0]]; const conn = new Set(q);
      while (q.length) {
        const x = q.pop(); const rr = (x / 9) | 0, cc = x % 9;
        for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nr = rr + dr, nc = cc + dc;
          if (nr < 0 || nr > 8 || nc < 0 || nc > 8) continue;
          const j = nr * 9 + nc;
          if (set.has(j) && !conn.has(j)) { conn.add(j); q.push(j); }
        }
      }
      if (conn.size !== 9) return false;
    }
    return seen.size === 81;
  }

  function generate(rule, level) {
    // 杀手数独走专用生成器：无预填数字，笼和为唯一线索，笼和约束保证唯一解
    if (rule.type === 'killer' && global.KillerGen) return global.KillerGen.generate(rule, level);
    // VX 数独走专用生成器：V/X 标记为约束，标记更少更难，唯一解
    if (rule.type === 'vx' && global.VXGen) return global.VXGen.generate(rule, level);
    // 外提示数独走专用生成器：盘内无提示数，外围数字为唯一线索
    if (rule.type === 'outside' && global.OutsideGen) return global.OutsideGen.generate(rule, level);
    const holes = (rule.holes && rule.holes[level]) || 45;
    const minGivens = (rule.minGivensByLevel && rule.minGivensByLevel[level]) || rule.minGivens || 11;
    let solution = null, puzzle = null, extras = {};
    let usedRule = rule;

    // 填满：锯齿等弱约束区域偶发病态搜索，每次失败就「换一组随机锯齿区域」重试，
    // 绝不使用非法 1..9 兜底（否则会出无法求解的题）
    const canReseed = rule.type === 'jigsaw' && global.VariantsData && global.VariantsData.randomJigsawRegions;
    for (let attempt = 0; attempt < 30; attempt++) {
      let r = rule;
      // 锯齿：attempt 0 也先检查区域合法性（9 区×9 格、全覆盖、四连通）；非法立即换随机区域
      if (canReseed && (attempt > 0 || !jigsawRegionsOK(r.regions))) r = Object.assign({}, rule, { regions: global.VariantsData.randomJigsawRegions(400) });
      const ctx = buildCtx(r);
      const g = new Array(81).fill(0);
      if (fillGrid(ctx, g)) { solution = g.slice(); usedRule = r; break; }
    }
    if (!solution) {
      // 极端兜底（30 次换区域全失败的概率≈0）：无预算求解，保证给出合法解
      const ctx = buildCtx(usedRule);
      const g = new Array(81).fill(0);
      fillGrid(ctx, g, Infinity);
      solution = g.slice();
    }

    // 挖空（保证唯一解）
    const ctx = buildCtx(usedRule);
    puzzle = solution.slice();
    // 连续数独（全标规则）：标记对由解确定，挖洞时校验「标记对差=1 + 未标记对差≠1」
    let digMarks = null;
    if (usedRule.type === 'consecutive') {
      digMarks = [];
      for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
        const a = r * 9 + c;
        if (c + 1 < 9 && Math.abs(solution[a] - solution[a + 1]) === 1) digMarks.push({ a, b: a + 1 });
        if (r + 1 < 9 && Math.abs(solution[a] - solution[a + 9]) === 1) digMarks.push({ a, b: a + 9 });
      }
    }
    const positions = shuffle([...Array(81).keys()]);
    let removed = 0;
    const maxRemove = Math.min(holes, 81 - minGivens);
    for (const p of positions) {
      if (removed >= maxRemove) break;
      if (puzzle[p] === 0) continue;
      const backup = puzzle[p];
      puzzle[p] = 0;
      const copy = puzzle.slice();
      if (countSolutions(ctx, copy, 2, digMarks) !== 1) puzzle[p] = backup;
      else removed++;
    }

    extras = deriveExtras(usedRule, solution);
    return { puzzle, solution, extras, ctx, ruleId: rule.id, usedRule };
  }

  global.SudokuVariants = { generate, buildCtx, isLegal, countSolutions, deriveExtras, shuffle };
})(typeof window !== 'undefined' ? window : globalThis);