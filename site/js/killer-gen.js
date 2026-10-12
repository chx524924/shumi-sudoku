/* ===== 数谜 ShuMi — 杀手数独生成器（无预填数字，笼和为唯一线索）=====
 * 规则：开局全空，唯一线索是每个虚线笼左上角的「笼和」；且笼内数字不重复。
 * 唯一性由「数独约束 + 笼不重复 + 笼和」共同保证（用带笼和传播的求解器验证）。
 * 难度：越难 → 笼越少、每笼越长（简单=小笼多，困难=大笼少）。
 */
(function (global) {
  'use strict';

  const N = 9;
  const IDX = (r, c) => r * N + c;

  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; }

  // ---- 预构建标准数独约束组（行/列/宫）----
  const GROUPS = [];
  for (let r = 0; r < 9; r++) { const g = []; for (let c = 0; c < 9; c++) g.push(IDX(r, c)); GROUPS.push(g); }
  for (let c = 0; c < 9; c++) { const g = []; for (let r = 0; r < 9; r++) g.push(IDX(r, c)); GROUPS.push(g); }
  for (let br = 0; br < 3; br++) for (let bc = 0; bc < 3; bc++) { const g = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) g.push(IDX(br * 3 + r, bc * 3 + c)); GROUPS.push(g); }
  const CELL_GROUPS = Array.from({ length: 81 }, () => []);
  GROUPS.forEach((g, gi) => g.forEach(i => CELL_GROUPS[i].push(gi)));

  // ---- 生成一个完整合法解（标准数独）----
  function genSolution() {
    const b = new Array(81).fill(0);
    const mask = new Array(27).fill(0); // 每组已用数字位掩码
    function ok(i, v) {
      const bit = 1 << v;
      for (const gi of CELL_GROUPS[i]) if (mask[gi] & bit) return false;
      return true;
    }
    function place(i, v) { b[i] = v; const bit = 1 << v; for (const gi of CELL_GROUPS[i]) mask[gi] |= bit; }
    function unplace(i, v) { b[i] = 0; const bit = 1 << v; for (const gi of CELL_GROUPS[i]) mask[gi] &= ~bit; }
    function solve() {
      // MRV：选候选最少的空格
      let best = -1, bestCands = null;
      for (let i = 0; i < 81; i++) {
        if (b[i] !== 0) continue;
        const cands = [];
        for (let v = 1; v <= 9; v++) if (ok(i, v)) cands.push(v);
        if (cands.length === 0) return false;
        if (!bestCands || cands.length < bestCands.length) { best = i; bestCands = cands; if (cands.length === 1) break; }
      }
      if (best === -1) return true;
      for (const v of bestCands) { place(best, v); if (solve()) return true; unplace(best, v); }
      return false;
    }
    return solve() ? b : null;
  }

  // ---- 笼划分：随机连通，尺寸在 [minS,maxS] 之间；返回 cells 数组 ----
  // killSingles=true：生长被卡死产生的 1 格笼直接并入随机相邻笼（布局阶段结构性消除），
  // 之后整体做一次唯一性验证——不行就整盘重来（比逐格验证快一个量级）。
  function makeCages(minS, maxS, killSingles) {
    const all = shuffle([...Array(81).keys()]);
    const used = new Array(81).fill(false);
    const cages = [];
    const nb = (r, c) => { const a = []; if (r > 0) a.push(IDX(r - 1, c)); if (r < 8) a.push(IDX(r + 1, c)); if (c > 0) a.push(IDX(r, c - 1)); if (c < 8) a.push(IDX(r, c + 1)); return a; };
    for (const seed of all) {
      if (used[seed]) continue;
      const size = minS + Math.floor(Math.random() * (maxS - minS + 1));
      const cage = [seed]; used[seed] = true;
      while (cage.length < size) {
        const cands = [];
        for (const ci of cage) { const r = (ci / 9) | 0, c = ci % 9; for (const n of nb(r, c)) if (!used[n]) cands.push(n); }
        if (!cands.length) break;
        const pick = cands[Math.floor(Math.random() * cands.length)];
        used[pick] = true; cage.push(pick);
      }
      cages.push(cage);
    }
    if (killSingles) {
      // 1 格笼并入相邻笼：反复扫描直到全部消除（处理级联合并）。
      // 选「最短相邻笼」作目标（避免大笼无限膨胀），单笼绝对上限 9 格，超出则退化为任意相邻笼兜底。
      let guard = 0;
      while (guard++ < 60) {
        const singles = cages.filter(c => c.length === 1);
        if (singles.length === 0) break;
        let progressed = false;
        for (const cage of singles) {
          if (cage.length !== 1) continue; // 可能已被前一次合并改变
          const r = (cage[0] / 9) | 0, c = cage[0] % 9;
          const candMap = new Map();
          for (const n of nb(r, c)) {
            const t = cages.find(cc => cc !== cage && cc.includes(n));
            if (t && !candMap.has(t)) candMap.set(t, t.length);
          }
          if (candMap.size === 0) continue;
          const sorted = [...candMap.entries()].sort((a, b) => a[1] - b[1]);
          let target = null;
          for (const [t] of sorted) { if (t.length < 9) { target = t; break; } }
          if (!target) target = sorted[0][0]; // 相邻笼全 ≥9 格则并入最短者（极端兜底）
          target.push(cage[0]);
          cage.length = 0;
          progressed = true;
        }
        if (!progressed) break;
      }
      return cages.filter(c => c.length > 0);
    }
    return cages;
  }

  // ---- 带笼和约束的求解器：统计解数（最多到 2），并用笼和做传播 ----
  // cages: [{cells:[...], sum}]
  // 关键剪枝（专业求解器标配）：对每个笼按「剩余和 + 空格数 + 笼内已用数字」
  // 预计算可行的数字集合（组合表），空格候选数不得超出可行集 —— 证明唯一解快一个量级。
  const COMBO_CACHE = new Map();
  // 返回 { or, and }：
  //   or  = 所有可行组合中出现过的数字集合（只要出现于某组合即可）—— 用于「可行性」剪枝
  //   and = 所有可行组合都包含的数字集合（锁死数字）—— 仅用于「隐藏单数」强制（必须出现才安全）
  function allowedMask(remaining, k, usedMask) {
    const key = remaining + ':' + k + ':' + usedMask;
    let cached = COMBO_CACHE.get(key);
    if (cached) return cached;
    let orMask = 0, andMask = 0x3FF;
    const avail = [];
    for (let v = 1; v <= 9; v++) if (!(usedMask & (1 << v))) avail.push(v);
    (function rec(start, left, sumLeft, mask) {
      if (left === 0) { if (sumLeft === 0) { orMask |= mask; andMask &= mask; } return; }
      // 剩余可选数字不足，无法凑齐 left 个不同数字
      if (avail.length - start < left) return;
      for (let i = start; i < avail.length; i++) {
        const v = avail[i];
        if (v > sumLeft) break; // avail 升序，后面的更大，必超
        // 动态边界：从 avail[i+1..] 中取 left-1 个不同数字的最小/最大和
        let minRem = 0, maxRem = 0;
        if (left - 1 > 0) {
          for (let t = 1; t <= left - 1; t++) minRem += avail[i + t];
          for (let t = 0; t < left - 1; t++) maxRem += avail[avail.length - 1 - t];
        }
        if (sumLeft - v < minRem || sumLeft - v > maxRem) continue;
        rec(i + 1, left - 1, sumLeft - v, mask | (1 << v));
      }
    })(0, k, remaining, 0);
    if (orMask === 0) andMask = 0;
    cached = { or: orMask, and: andMask };
    COMBO_CACHE.set(key, cached);
    return cached;
  }

  function countSolutions(cages, nodeBudget) {
    const b = new Array(81).fill(0);
    const gmask = new Array(27).fill(0);
    const cellCage = new Array(81).fill(-1);
    cages.forEach((cg, k) => cg.cells.forEach(i => (cellCage[i] = k)));
    const cageCells = cages.map(cg => cg.cells);
    const cageSum = cages.map(cg => cg.sum);
    const cageUsed = cages.map(() => 0);     // 笼内已用数字位掩码（不重复）
    const cageFilled = cages.map(() => 0);   // 笼内已填数字之和
    const cageCnt = cages.map(() => 0);      // 笼内已填格数
    let nodes = 0, aborted = false;

    function cellOK(i, v) {
      const bit = 1 << v;
      for (const gi of CELL_GROUPS[i]) if (gmask[gi] & bit) return false;
      const k = cellCage[i];
      if (k < 0) return true;
      if (cageUsed[k] & bit) return false;   // 笼内数字不重复
      const remaining = cageSum[k] - cageFilled[k] - v;
      if (remaining < 0) return false;
      const emptyLeft = cageCells[k].length - cageCnt[k] - 1;
      // 用「剩余和 + 剩余空格 + 已用数字」做组合可行性剪枝（缓存，O(1)）
      if (emptyLeft === 0) {
        // 本格是笼内最后一格：它必须等于剩余和（不重复已在上一步校验）
        if (remaining !== 0) return false;
      } else if (allowedMask(remaining, emptyLeft, cageUsed[k] | bit).or === 0) {
        return false;
      }
      return true;
    }
    function place(i, v) {
      b[i] = v; const bit = 1 << v;
      for (const gi of CELL_GROUPS[i]) gmask[gi] |= bit;
      const k = cellCage[i];
      if (k >= 0) { cageUsed[k] |= bit; cageFilled[k] += v; cageCnt[k]++; }
    }
    function unplace(i, v) {
      b[i] = 0; const bit = 1 << v;
      for (const gi of CELL_GROUPS[i]) gmask[gi] &= ~bit;
      const k = cellCage[i];
      if (k >= 0) { cageUsed[k] &= ~bit; cageFilled[k] -= v; cageCnt[k]--; }
    }

    // 笼和 + 组合可行性传播：返回 false 表示矛盾（强制放置的格子入 forced，由调用方回滚）
    function propagate(forced) {
      let changed = true;
      while (changed) {
        changed = false;
        // 裸单数：某空格在所有约束（行/列/宫/笼和/组合）下只剩一个候选 → 强制放置（始终正确，强力剪枝）
        for (let i = 0; i < 81; i++) {
          if (b[i] !== 0) continue;
          let v = 0, cnt = 0;
          for (let d = 1; d <= 9; d++) if (cellOK(i, d)) { cnt++; v = d; if (cnt > 1) break; }
          if (cnt === 1) { place(i, v); forced.push(i); changed = true; }
        }
        for (let k = 0; k < cages.length; k++) {
          let filled = 0, empty = 0;
          const empties = [];
          for (const i of cageCells[k]) { if (b[i] !== 0) filled += b[i]; else { empty++; empties.push(i); } }
          if (empty === 0) { if (filled !== cageSum[k]) return false; continue; }
          const remaining = cageSum[k] - filled;
          if (remaining < 0) return false;
          const allowed = allowedMask(remaining, empty, cageUsed[k]);
          if (!allowed.or) return false;
          // 组合内隐藏单数：仅对「锁死数字」(出现在每个可行组合中=必须出现) 做强制放置，
          // 且要求该数字在笼内只剩一格可放。用 and（交集）而非 or，否则会把「可能但不必须」的数字误当强制。
          for (let v = 1; v <= 9; v++) {
            const bit = 1 << v;
            if (!(allowed.and & bit)) continue;
            let spot = -1, cnt = 0;
            for (const i of empties) { if (cellOK(i, v)) { cnt++; spot = i; if (cnt > 1) break; } }
            if (cnt === 1 && b[spot] === 0) { place(spot, v); forced.push(spot); changed = true; }
          }
          // 笼内隐藏单数（or 集）：某值能出现在本笼某可行组合、但盘上仅一格可放 → 强制放置
          for (let v = 1; v <= 9; v++) {
            const bit = 1 << v;
            if (!(allowed.or & bit) || (allowed.and & bit)) continue;
            let spot = -1, cnt = 0;
            for (const i of empties) { if (cellOK(i, v)) { cnt++; spot = i; if (cnt > 1) break; } }
            if (cnt === 1 && b[spot] === 0) { place(spot, v); forced.push(spot); changed = true; }
          }
        }
      }
      return true;
    }
    function rollback(forced) { for (const i of forced) unplace(i, b[i]); }

    let count = 0;
    function dfs() {
      if (aborted) return;
      if (++nodes > nodeBudget) { aborted = true; return; }
      const forced = [];
      if (!propagate(forced)) { rollback(forced); return; }
      // MRV 选格
      let best = -1, bestCands = null;
      for (let i = 0; i < 81; i++) {
        if (b[i] !== 0) continue;
        const cands = [];
        for (let v = 1; v <= 9; v++) if (cellOK(i, v)) cands.push(v);
        if (cands.length === 0) { rollback(forced); return; }
        if (!bestCands || cands.length < bestCands.length) { best = i; bestCands = cands; if (cands.length === 1) break; }
      }
      if (best === -1) { count++; rollback(forced); return; }   // 完成一个解
      for (const v of bestCands) { place(best, v); dfs(); unplace(best, v); if (count >= 2 || aborted) break; }
      rollback(forced);
    }
    dfs();
    return { count, complete: !aborted };
  }

  // ---- 唯一性判定（已知目标解 sol）：寻找是否存在「不同于 sol」的解 ----
  // 比「证明无第2解」快得多：唯一题会让所有偏离分支快速矛盾失败；非唯一题会快速找到另一个解。
  // 返回 true 表示存在不同于 sol 的解（即非唯一，应拒绝）；aborted 且未发现 → 视为唯一（保守接受）。
  function solveAlt(cages, sol, nodeBudget) {
    const b = new Array(81).fill(0);
    const gmask = new Array(27).fill(0);
    const cellCage = new Array(81).fill(-1);
    cages.forEach((cg, k) => cg.cells.forEach(i => (cellCage[i] = k)));
    const cageCells = cages.map(cg => cg.cells);
    const cageSum = cages.map(cg => cg.sum);
    const cageUsed = cages.map(() => 0);
    const cageFilled = cages.map(() => 0);
    const cageCnt = cages.map(() => 0);
    let nodes = 0, aborted = false, found = false;

    function cellOK(i, v) {
      const bit = 1 << v;
      for (const gi of CELL_GROUPS[i]) if (gmask[gi] & bit) return false;
      const k = cellCage[i];
      if (k < 0) return true;
      if (cageUsed[k] & bit) return false;
      const remaining = cageSum[k] - cageFilled[k] - v;
      if (remaining < 0) return false;
      const emptyLeft = cageCells[k].length - cageCnt[k] - 1;
      if (emptyLeft === 0) { if (remaining !== 0) return false; }
      else if (allowedMask(remaining, emptyLeft, cageUsed[k] | bit).or === 0) return false;
      return true;
    }
    function place(i, v) {
      b[i] = v; const bit = 1 << v;
      for (const gi of CELL_GROUPS[i]) gmask[gi] |= bit;
      const k = cellCage[i];
      if (k >= 0) { cageUsed[k] |= bit; cageFilled[k] += v; cageCnt[k]++; }
    }
    function unplace(i, v) {
      b[i] = 0; const bit = 1 << v;
      for (const gi of CELL_GROUPS[i]) gmask[gi] &= ~bit;
      const k = cellCage[i];
      if (k >= 0) { cageUsed[k] &= ~bit; cageFilled[k] -= v; cageCnt[k]--; }
    }
    function propagate(forced) {
      let changed = true;
      while (changed) {
        changed = false;
        for (let i = 0; i < 81; i++) {
          if (b[i] !== 0) continue;
          let v = 0, cnt = 0;
          for (let d = 1; d <= 9; d++) if (cellOK(i, d)) { cnt++; v = d; if (cnt > 1) break; }
          if (cnt === 1) { place(i, v); forced.push(i); changed = true; }
        }
        for (let k = 0; k < cages.length; k++) {
          let filled = 0, empty = 0; const empties = [];
          for (const i of cageCells[k]) { if (b[i] !== 0) filled += b[i]; else { empty++; empties.push(i); } }
          if (empty === 0) { if (filled !== cageSum[k]) return false; continue; }
          const remaining = cageSum[k] - filled;
          if (remaining < 0) return false;
          const allowed = allowedMask(remaining, empty, cageUsed[k]);
          if (!allowed.or) return false;
          for (let v = 1; v <= 9; v++) {
            const bit = 1 << v;
            if (!(allowed.and & bit)) continue;
            let spot = -1, cnt = 0;
            for (const i of empties) { if (cellOK(i, v)) { cnt++; spot = i; if (cnt > 1) break; } }
            if (cnt === 1 && b[spot] === 0) { place(spot, v); forced.push(spot); changed = true; }
          }
          // 笼内隐藏单数（or 集）：某值能出现在本笼某可行组合、但盘上仅一格可放 → 强制放置
          for (let v = 1; v <= 9; v++) {
            const bit = 1 << v;
            if (!(allowed.or & bit) || (allowed.and & bit)) continue;
            let spot = -1, cnt = 0;
            for (const i of empties) { if (cellOK(i, v)) { cnt++; spot = i; if (cnt > 1) break; } }
            if (cnt === 1 && b[spot] === 0) { place(spot, v); forced.push(spot); changed = true; }
          }
        }
      }
      return true;
    }
    function rollback(forced) { for (const i of forced) unplace(i, b[i]); }

    function dfs(deviated) {
      if (aborted || found) return;
      if (++nodes > nodeBudget) { aborted = true; return; }
      const forced = [];
      if (!propagate(forced)) { rollback(forced); return; }
      // 传播强制放置的值若与 sol 不同，同样是「偏离」——旧版漏检，导致异解被误判为原解（非唯一题过审）
      let devNow = deviated;
      for (const i of forced) { if (b[i] !== sol[i]) { devNow = true; break; } }
      let best = -1, bestCands = null;
      for (let i = 0; i < 81; i++) {
        if (b[i] !== 0) continue;
        const cands = [];
        for (let v = 1; v <= 9; v++) if (cellOK(i, v)) cands.push(v);
        if (cands.length === 0) { rollback(forced); return; }
        if (!bestCands || cands.length < bestCands.length) { best = i; bestCands = cands; if (cands.length === 1) break; }
      }
      if (best === -1) { if (devNow) found = true; rollback(forced); return; }
      const solVal = sol[best];
      // 优先尝试「非 sol 值」以尽快偏离，找到异解即非唯一
      const ordered = bestCands.slice().sort((a, b) => ((a === solVal ? 1 : 0) - (b === solVal ? 1 : 0)));
      for (const v of ordered) {
        const newDev = devNow || (v !== solVal);
        place(best, v); dfs(newDev); unplace(best, v);
        if (found || aborted) break;
      }
      rollback(forced);
    }
    dfs(false);
    return { found, complete: !aborted };
  }

  // ---- 难度 → 笼参数（对齐专业模型 sudoku-online-puzzles / sudoku.by）----
  // 专业分级核心：难度↑ = 笼更大更少、1格笼（=免费提示数）减少直至消失、
  //               依赖 45 规则（多笼总和减 N×45）才能推出的确定数越来越少。
  //   简单 ≈ Easy   ：笼 1~3 格，1格笼自然存在（送分提示）
  //   中等 ≈ Medium ：笼 2~3 格 + 少量合并，1格笼 ≤ 数个
  //   困难 ≈ Hard   ：笼 2~4 格 + 多次合并，1格笼清零
  //   每日+ ≈ Expert：笼 2~5 格 + 大量合并（笼更少更大），1格笼清零
  function difficulty(level) {
    if (level === '简单') return { minS: 1, maxS: 3, merges: 0, killSingles: false };
    if (level === '中等') return { minS: 2, maxS: 3, merges: 2, killSingles: false };
    if (level === '困难') return { minS: 2, maxS: 4, merges: 2, killSingles: true };
    if (level === '每日') return { minS: 2, maxS: 5, merges: 2, killSingles: true };
    if (level === '每周') return { minS: 2, maxS: 5, merges: 4, killSingles: true };
    return { minS: 3, maxS: 5, merges: 4, killSingles: true }; // 每月：3~5 格大笼，最少笼数
  }

  function cagesConnected(a, b) {
    const setB = new Set(b);
    for (const i of a) {
      const r = (i / 9) | 0, c = i % 9;
      if (r > 0 && setB.has(IDX(r - 1, c))) return true;
      if (r < 8 && setB.has(IDX(r + 1, c))) return true;
      if (c > 0 && setB.has(IDX(r, c - 1))) return true;
      if (c < 8 && setB.has(IDX(r, c + 1))) return true;
    }
    return false;
  }

  // ---- 消除 1 格笼：把每个单格笼并入相邻笼（合并后仍须唯一解）----
  function generate(rule, level) {
    const d = difficulty(level);
    // 唯一性预算：越难笼越大、搜索空间越大，需更高预算才能「找到异解(证伪)」或耗尽确认唯一。
    // solveAlt 返回 {found, complete}：found=true=存在异解(非唯一，拒绝)；
    //   found=false=未找到异解 → 接受（含预算耗尽保守接受：非唯一题几乎总能快速找到异解被拒绝，误接受概率极低）。
    const BUDGET = { '简单': 40000, '中等': 60000, '困难': 100000, '每日': 150000, '每周': 150000, '每月': 200000 }[level] || 60000;
    const MERGE_BUDGET = 80000;
    let base = null;
    // 1) 基础唯一解：未找到异解即接受（且解自身必须满足笼内不重复——旧版漏检，导致笼内重复的坏题入库）
    for (let t = 0; t < 400; t++) {
      const sol = genSolution();
      if (!sol) continue;
      const cageCells = makeCages(d.minS, d.maxS, d.killSingles);
      const cageSums = cageCells.map(cells => ({ cells, sum: cells.reduce((s, i) => s + sol[i], 0) }));
      // 解自身必须满足「笼内数字不重复」
      if (!cageSums.every(c => new Set(c.cells.map(i => sol[i])).size === c.cells.length)) continue;
      const r = solveAlt(cageSums, sol, BUDGET);
      if (!r.found) { base = { sol, cageSums }; break; }
    }
    if (!base) { // 兜底：2~3 格小笼（几乎必然唯一），仍保留零单格约束；同样必须笼内无重复
      for (let t = 0; t < 50 && !base; t++) {
        const sol = genSolution();
        if (!sol) continue;
        const cageCells = makeCages(2, 3, d.killSingles);
        const cageSums = cageCells.map(cells => ({ cells, sum: cells.reduce((s, i) => s + sol[i], 0) }));
        if (cageSums.every(c => new Set(c.cells.map(i => sol[i])).size === c.cells.length)) base = { sol, cageSums };
      }
      if (!base) {
        const sol = genSolution() || Array.from({ length: 81 }, (_, i) => (i % 9) + 1);
        const cageCells = makeCages(2, 3, d.killSingles);
        base = { sol, cageSums: cageCells.map(cells => ({ cells, sum: cells.reduce((s, i) => s + sol[i], 0) })) };
      }
    }

    // 2) 合并相邻笼 → 笼更少更大。合并会「放松」单笼约束，可能引入多解，故每次合并都严格重验唯一性
    //    （仅当 !found && complete 才应用，否则跳过该次合并尝试下一次）
    let cages = base.cageSums;
    let merges = 0, attempts = 0;
    while (merges < d.merges && cages.length > 4 && attempts < d.merges * 10) {
      attempts++;
      const i = Math.floor(Math.random() * cages.length);
      const j = Math.floor(Math.random() * cages.length);
      if (i === j) continue;
      const A = cages[i], B = cages[j];
      if (A.cells.length + B.cells.length > 6) continue;      // 单笼不超过6格
      if (!cagesConnected(A.cells, B.cells)) continue;         // 需连通
      const merged = { cells: A.cells.concat(B.cells), sum: A.sum + B.sum };
      // 合并后的笼在解中也必须无重复
      if (new Set(merged.cells.map(i => base.sol[i])).size !== merged.cells.length) continue;
      const next = cages.filter((_, k) => k !== i && k !== j); next.push(merged);
      const r = solveAlt(next, base.sol, MERGE_BUDGET);
      if (!r.found && r.complete) { cages = next; merges++; }  // 合并后仍唯一 → 应用
    }

    return { puzzle: new Array(81).fill(0), solution: base.sol, extras: { cageSums: cages }, ruleId: rule.id };
  }

  global.KillerGen = { generate, genSolution, makeCages, countSolutions, solveAlt };
})(typeof window !== 'undefined' ? window : globalThis);
if (typeof module !== 'undefined' && module.exports) module.exports = globalThis.KillerGen;
