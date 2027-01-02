/* ===== 数谜 ShuMi — 变形数独规则描述与固定模板 =====
 * 每个 Rule 描述一种玩法：约束(regions/marks/cageSums/outside/nonconsecutive)
 * + 难度档位 holes/minGivens + 页面/名称/文案。
 * 约束一律用"格索引(0..80 = r*9+c)"表达，供 sudoku-variants.js 生成/校验，
 * 供 variants-render.js 绘制覆盖层。
 */
(function (global) {
  'use strict';

  // 常用固定模板：4 个窗口(第2-4行×2-4列、2-4×6-8、6-8×2-4、6-8×6-8)
  function windowRegions() {
    const regs = [];
    const rowSpans = [[1,2,3],[1,2,3],[5,6,7],[5,6,7]];
    const colSpans = [[1,2,3],[5,6,7],[1,2,3],[5,6,7]];
    for (let k = 0; k < 4; k++) {
      const cells = [];
      for (const r of rowSpans[k]) for (const c of colSpans[k]) cells.push(r * 9 + c);
      regs.push(cells);
    }
    return regs;
  }

  // 两条长对角线
  function diagonalRegions() {
    const a = [], b = [];
    for (let i = 0; i < 9; i++) { a.push(i * 9 + i); b.push(i * 9 + (8 - i)); }
    return [a, b];
  }

  // 4 个金字塔区域（按标准金字塔数独棋盘截图逐格提取，四块形状 90° 旋转对称，各 9 格）
  // 顶三角(尖朝下) ← 左菱形 → 底三角(尖朝上) → 右菱形，旋转关系：(r,c)→(c,8-r)
  function pyramidRegions() {
    const T = [[0,3],[0,4],[0,5],[0,6],[0,7],[1,4],[1,5],[1,6],[2,5]]; // 顶部三角（5-3-1）
    const R = [[3,8],[4,7],[4,8],[5,6],[5,7],[5,8],[6,7],[6,8],[7,8]]; // 右侧菱形（1-2-3-2-1）
    const B = [[6,3],[7,2],[7,3],[7,4],[8,1],[8,2],[8,3],[8,4],[8,5]]; // 底部三角（1-3-5）
    const L = [[1,0],[2,0],[2,1],[3,0],[3,1],[3,2],[4,0],[4,1],[5,0]]; // 左侧菱形（1-2-3-2-1）
    return [T, R, B, L].map(d => d.map(([r, c]) => r * 9 + c));
  }

  // 锯齿数独：9 个不规则九格区域（区域代替 3×3 宫，行/列/区域各自 1-9 不重复）
  // 旧版手写固定模板本身非法（9 区中 5 个不连通，导致锯齿形状显示错误）——
  // 改为在加载时用已验证的随机区域生成器产出一套合法区域（交换法保证 9 格、全覆盖、四连通）。
  function jigsawRegions() {
    return randomJigsawRegions(400);
  }

  /* 随机锯齿区域生成器（专业做法：交换法）
   * 1) 从标准 3×3 宫出发；
   * 2) 反复随机挑一对「相邻且属于不同区域」的格子交换归属；
   * 3) 只有当交换后两个区域仍然各自连通时才接受，否则回滚。
   * 保证：每个区域恰好 9 格、四连通（绝无飞地）、每局形状都不同。 */
  function randomJigsawRegions(moves) {
    moves = moves || 400;
    const reg = new Array(81);
    for (let br = 0; br < 3; br++) for (let bc = 0; bc < 3; bc++)
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++)
        reg[(br * 3 + r) * 9 + (bc * 3 + c)] = br * 3 + bc;
    const members = Array.from({ length: 9 }, () => new Set());
    for (let i = 0; i < 81; i++) members[reg[i]].add(i);

    function connected(set) {
      if (!set.size) return false;
      const arr = [...set];
      const seen = new Set([arr[0]]);
      const q = [arr[0]];
      while (q.length) {
        const x = q.pop();
        const r = Math.floor(x / 9), c = x % 9;
        for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nr = r + dr, nc = c + dc;
          if (nr < 0 || nr > 8 || nc < 0 || nc > 8) continue;
          const j = nr * 9 + nc;
          if (set.has(j) && !seen.has(j)) { seen.add(j); q.push(j); }
        }
      }
      return seen.size === set.size;
    }

    for (let m = 0; m < moves; m++) {
      const i = Math.floor(Math.random() * 81);
      const r = Math.floor(i / 9), c = i % 9;
      const nbs = [];
      if (r > 0) nbs.push(i - 9);
      if (r < 8) nbs.push(i + 9);
      if (c > 0) nbs.push(i - 1);
      if (c < 8) nbs.push(i + 1);
      const j = nbs[Math.floor(Math.random() * nbs.length)];
      const a = reg[i], b = reg[j];
      if (a === b) continue;
      // ① 把 i 从区域 a 转移到 b（i 不能是 a 的割点，否则 a 断开）
      members[a].delete(i);
      if (!connected(members[a])) { members[a].add(i); continue; }
      members[a].add(i);
      members[a].delete(i); members[b].add(i); reg[i] = b;
      // ② 从 b 里挑一个格子 k 移回 a 补齐尺寸（优先与 a 相邻的，保持区域紧凑）
      const adj = [], others = [];
      for (const k of members[b]) {
        if (k === i) continue;
        const kr = Math.floor(k / 9), kc = k % 9;
        let touchA = false;
        for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nr = kr + dr, nc = kc + dc;
          if (nr < 0 || nr > 8 || nc < 0 || nc > 8) continue;
          if (reg[nr * 9 + nc] === a) { touchA = true; break; }
        }
        (touchA ? adj : others).push(k);
      }
      const order = adj.concat(others);
      let done = false;
      for (const k of order) {
        members[b].delete(k); members[a].add(k);
        if (connected(members[b]) && connected(members[a])) { reg[k] = a; done = true; break; }
        members[b].add(k); members[a].delete(k);
      }
      // ② 全部失败 → 回滚 ①
      if (!done) { members[b].delete(i); members[a].add(i); reg[i] = a; }
    }
    const regions = Array.from({ length: 9 }, () => []);
    for (let i = 0; i < 81; i++) regions[reg[i]].push(i);
    return regions;
  }

  // 蜂巢（简化）：方形 9×9 + 两条长对角线（视觉做成六边形风格；功能可玩）
  function honeycombRegions() {
    return diagonalRegions();
  }

  // 外提示数 3 数独：生成解后从解中取每行/列前 3 格集合作为提示
  function makeOutsideFromSolution(solution) {
    const S = (idx) => [...new Set(idx.map(i => solution[i]))].sort((a, b) => a - b).join(',');
    const top = [], bottom = [], left = [], right = [];
    for (let c = 0; c < 9; c++) {
      top.push(S([0 * 9 + c, 1 * 9 + c, 2 * 9 + c]));
      bottom.push(S([8 * 9 + c, 7 * 9 + c, 6 * 9 + c]));
    }
    for (let r = 0; r < 9; r++) {
      left.push(S([r * 9 + 0, r * 9 + 1, r * 9 + 2]));
      right.push(S([r * 9 + 8, r * 9 + 7, r * 9 + 6]));
    }
    return { top, bottom, left, right };
  }

  // 杀手笼模板：全盘随机生长「连通笼」，允许跨 3×3 宫；每格只沿正交相邻扩展，
  // 因此不会出现"上排末格接下行首格"的跨行回绕。笼大小 2~5 格。
  // 返回 [{cells:[...], sum:0}]，sum 由引擎从解推导
  function killerTemplate() {
    const all = [];
    for (let i = 0; i < 81; i++) all.push(i);
    for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = all[i]; all[i] = all[j]; all[j] = t; }
    const used = new Array(81).fill(false);
    const cages = [];
    const nb = (r, c) => {
      const a = [];
      if (r > 0) a.push((r - 1) * 9 + c);
      if (r < 8) a.push((r + 1) * 9 + c);
      if (c > 0) a.push(r * 9 + c - 1);
      if (c < 8) a.push(r * 9 + c + 1);
      return a;
    };
    for (const seed of all) {
      if (used[seed]) continue;
      const size = 2 + Math.floor(Math.random() * 4); // 2~5 格
      const cage = [seed];
      used[seed] = true;
      while (cage.length < size) {
        const cands = [];
        for (const ci of cage) {
          const r = Math.floor(ci / 9), c = ci % 9;
          for (const n of nb(r, c)) if (!used[n]) cands.push(n);
        }
        if (!cands.length) break;
        const pick = cands[Math.floor(Math.random() * cands.length)];
        used[pick] = true; cage.push(pick);
      }
      cages.push({ cells: cage, sum: 0 });
    }
    return cages;
  }

  const RULES = [
    {
      id: 'standard', name: '标准数独', label: 'Standard', page: 'sudoku.html',
      desc: '每行、每列、每 3×3 宫 1-9 不重复。',
      levels: ['简单', '中等', '困难', '每日数独', '每周数独', '每月数独'],
      holes: { '简单': 45, '中等': 52, '困难': 58, '每日数独': 62, '每周数独': 65, '每月数独': 68 },
      minGivens: 11, type: 'standard', base: 800, weight: 10,
    },
    {
      id: 'killer', name: '杀手数独', label: 'Killer', page: 'killer.html',
      desc: '虚线笼内数字之和=角标和，且笼内不重复；标准行列宫不重复。',
      // 专业难度模型（对齐 sudoku-online-puzzles）：难度↑ = 笼更大更少、1格笼消失、45规则依赖↑
      levels: ['简单', '中等', '困难', '每日数独', '每周数独', '每月数独'], holes: {}, minGivens: 12,
      type: 'killer', base: 1600, weight: 20,
      cageTemplate: killerTemplate(),
    },
    {
      id: 'vx', name: 'VX 数独', label: 'VX', page: 'vx.html',
      desc: '相邻格标 V 则和=5，标 X 则和=10；未标则不能为 5 或 10。',
      // 难度↑ = V/X 标记更少 + 提示数更少
      levels: ['简单', '中等', '困难', '每日数独', '每周数独', '每月数独'], holes: {}, minGivens: 17,
      type: 'vx', base: 1400, weight: 18,
    },
    {
      id: 'outside', name: '外提示数独', label: 'Outside', page: 'outside.html',
      desc: '盘内无提示数；外围数字必须出现在该行/列最近的 3 格中。',
      // 专业规则（对齐 sudoku.by / gridpuzzle）：盘内全空，每行/列可有 0~3 个外围数字，
      // 难度↑ = 外围提示更少、3数字提示占比更低
      levels: ['入门', '进阶', '精英', '大师', '每日数独', '每周数独', '每月数独'], holes: {}, minGivens: 0,
      type: 'outside', base: 1200, weight: 15,
    },
    {
      id: 'consecutive', name: '连续数独', label: 'Consecutive', page: 'consecutive.html',
      desc: '白点/短线相邻两格差=1；无标记相邻差≠1。',
      // 全标规则：唯一性校验必须带「标记对差=1 + 未标记对差≠1」，可挖到极少提示
      levels: ['入门', '进阶', '精英', '大师', '每日数独', '每周数独', '每月数独'],
      // holes 为题库未加载时的实时生成兜底挖洞数（对齐七档题库给定均值：29/21/16/11/8/8/8）
      holes: { '入门': 52, '进阶': 60, '精英': 65, '大师': 70, '每日': 73, '每周': 73, '每月': 73 },
      minGivens: 5,
      minGivensByLevel: { '入门': 28, '进阶': 20, '精英': 14, '大师': 10, '每日': 6, '每周': 6, '每月': 6 },
      type: 'consecutive', base: 1400, weight: 18,
    },
    {
      id: 'nonconsecutive', name: '不连续数独', label: 'Nonconsecutive', page: 'nonconsecutive.html',
      desc: '任意正交相邻格差≠1。',
      // 难度纯粹由提示数决定（负约束全盘一致），越难挖越深
      levels: ['简单', '中等', '困难', '每日数独', '每周数独', '每月数独'],
      holes: { '简单': 40, '中等': 48, '困难': 56, '每日': 62, '每周': 63, '每月': 64 },
      minGivens: 16,
      minGivensByLevel: { '简单': 30, '中等': 22, '困难': 18, '每日': 17, '每周': 16, '每月': 16 },
      type: 'nonconsecutive', base: 1300, weight: 16,
    },
    {
      id: 'jigsaw', name: '锯齿数独', label: 'Jigsaw', page: 'jigsaw.html',
      desc: '行列不重复，9 个不规则锯齿区域各 1-9 不重复。',
      levels: ['简单', '中等', '困难', '每日数独', '每周数独', '每月数独'],
      holes: { '简单': 40, '中等': 50, '困难': 58, '每日': 60, '每周': 61, '每月': 62 }, minGivens: 18,
      type: 'jigsaw', base: 1200, weight: 15,
      regions: jigsawRegions(),
    },
    {
      id: 'diagonal', name: '对角线数独', label: 'Diagonal', page: 'diagonal.html',
      desc: '标准数独 + 两条长对角线 1-9 不重复。',
      levels: ['入门', '进阶', '精英', '大师', '每日数独', '每周数独', '每月数独'],
      // holes 为题库未加载时的实时生成兜底挖洞数（对齐新标准七档题库给定均值：38/29/26/25/28/25/25）
      holes: { '入门': 43, '进阶': 52, '精英': 55, '大师': 56, '每日': 53, '每周': 56, '每月': 56 }, minGivens: 17,
      type: 'diagonal', base: 1100, weight: 14,
      regions: diagonalRegions(),
    },
    {
      id: 'pyramid', name: '金字塔数独', label: 'Pyramid', page: 'pyramid.html',
      desc: '标准数独 + 4 个金字塔区域各 1-9 不重复。',
      levels: ['简单', '中等', '困难', '每日数独', '每周数独', '每月数独'],
      holes: { '简单': 40, '中等': 50, '困难': 58, '每日': 62, '每周': 63, '每月': 64 }, minGivens: 18,
      type: 'pyramid', base: 1200, weight: 15,
      regions: pyramidRegions(),
    },
    {
      id: 'pyramid-diag', name: '金字塔对角线数独', label: 'Pyramid Diag', page: 'pyramid-diag.html',
      desc: '对角线 + 金字塔：两对角线 + 4 金字塔区域均 1-9 不重复。',
      levels: ['简单', '中等', '困难', '每日数独', '每周数独', '每月数独'],
      holes: { '简单': 40, '中等': 50, '困难': 56, '每日': 61, '每周': 62, '每月': 63 }, minGivens: 20,
      type: 'pyramid-diag', base: 1400, weight: 18,
      regions: pyramidRegions().concat(diagonalRegions()),
    },
    {
      id: 'honeycomb', name: '蜂巢数独', label: 'Honeycomb', page: 'honeycomb.html',
      desc: '61 格六边形蜂窝盘：横向行、左斜列、右斜列的数字连续（不一定从 1 开始）且不重复。',
      levels: ['简单', '中等', '困难', '残酷', '地狱', '每日数独', '每周数独', '每月数独'], holes: {}, minGivens: 20,
      type: 'honeycomb', base: 1500, weight: 20,
      standalone: true,  // 独立引擎（js/honeycomb.js），不走 9×9 变体控制器
    },
    {
      id: 'windoku', name: '窗口数独', label: 'Windoku', page: 'windoku.html',
      desc: '标准数独 + 4 个阴影 3×3 窗口各 1-9 不重复。',
      levels: ['入门', '进阶', '精英', '大师', '每日数独', '每周数独', '每月数独'],
      // holes 为题库未加载时的实时生成兜底挖洞数（对齐七档题库给定均值：38/30/25/24/25/24/24）
      holes: { '入门': 43, '进阶': 51, '精英': 56, '大师': 57, '每日': 56, '每周': 57, '每月': 57 }, minGivens: 18,
      type: 'windoku', base: 1200, weight: 15,
      regions: windowRegions(),
    },
    {
      id: 'window-diag', name: '窗口对角线数独', label: 'Window Diag', page: 'window-diag.html',
      desc: '窗口 + 对角线：4 窗口 + 两对角线均 1-9 不重复。',
      levels: ['简单', '中等', '困难', '每日数独', '每周数独', '每月数独'],
      holes: { '简单': 40, '中等': 50, '困难': 56, '每日': 61, '每周': 62, '每月': 63 }, minGivens: 20,
      type: 'window-diag', base: 1400, weight: 18,
      regions: windowRegions().concat(diagonalRegions()),
    },
  ];

  // 供 variants-render 使用：对角线/窗口/金字塔/锯齿/蜂巢的区域标注
  function regionKind(id, regs) {
    // 用于着色区分：返回每格所属额外区域编号(除标准行列宫)
    return null; // 由 renderer 按 type 特殊绘制
  }

  const byId = {};
  RULES.forEach(r => (byId[r.id] = r));
  global.VariantsData = { RULES, byId, windowRegions, diagonalRegions, pyramidRegions, jigsawRegions, randomJigsawRegions, honeycombRegions, makeOutsideFromSolution };
})(typeof window !== 'undefined' ? window : globalThis);