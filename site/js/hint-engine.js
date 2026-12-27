/* hint-engine.js — 19.9 赞助「逻辑提示」引擎（纯函数，浏览器/Node 共用）
 *
 * 口径（站长 2026-12-26/27 定版）：
 *  - 只给「技巧 + 大致区域」，不点格、不给数字（text 里绝不出现答案数字；
 *    区域编号如「第 3 宫 / 第 5 行」是位置描述，允许）；
 *  - 基于玩家当前盘面实时计算：已填出的目标不再生成，填错先拦截
 *    （status:'wrong'，调用方不扣次数）；
 *  - 每次不同：调用方传 excludeKeys（本局已给提示的 key），引擎跳过；
 *  - 技巧逻辑移植自 site/tools/sudoku-technique.cjs（T1–T3 + XY-Wing），
 *    并按变体约束扩展候选剪枝：额外区域/锯齿区域/连续全标/不连续/
 *    VX 标记（无标记≠5/10）/杀手笼和组合/外提示窗口。
 *
 * 入口：
 *  sudokuHint({board, solution, extraUnits, boxUnits, adjacency, marks,
 *              cages, outside, excludeKeys})
 *    board/solution: 81 数组（0=空）；marks:[{a,b,type:'con'|'V'|'X'}]
 *    cages:[{cells,sum}]；outside:{top,bottom,left,right}（每项为数字数组
 *    或 "1,2,3" 字符串，空=无提示）；adjacency:[{a,b,type:'con'|'non'}]
 *    （不连续全盘相邻对由调用方展开，或传 nonconsecutive:true）
 *  nonogramHint({state,rowClues,colClues,solution,excludeKeys})
 *    state: R×C（0未知 1黑 2叉）；solution: R×C 布尔/0-1
 *  kakuroHint({values,solution,runs,excludeKeys})
 *    values/solution: R×C 数字（黑格 0）；runs:[{cells:[{r,c}],sum,dir:'H'|'V'}]
 * 返回 {status:'ok'|'wrong'|'none'|'done', hint?:{key,technique,region,text}}
 */
(function (global) {
  'use strict';
  var ROW = function (i) { return (i / 9) | 0; };
  var COL = function (i) { return i % 9; };
  var BOX = function (i) { return ((ROW(i) / 3) | 0) * 3 + ((COL(i) / 3) | 0); };
  var bit = function (d) { return 1 << (d - 1); };
  var pop = function (m) { var n = 0; while (m) { m &= m - 1; n++; } return n; };
  var digitsOf = function (m) { var a = []; for (var d = 1; d <= 9; d++) if (m & bit(d)) a.push(d); return a; };

  function areaName(cells) {
    var rs = cells.map(ROW), cs = cells.map(COL);
    var rMin = Math.min.apply(null, rs), rMax = Math.max.apply(null, rs);
    var cMin = Math.min.apply(null, cs), cMax = Math.max.apply(null, cs);
    var v = rMax <= 2 ? '上' : rMin >= 6 ? '下' : '中';
    var h = cMax <= 2 ? '左' : cMin >= 6 ? '右' : '中';
    if (v === '中' && h === '中') return '棋盘中部';
    return '棋盘' + (v === h ? v + '部' : v + h + '一带');
  }
  function unitRegion(u) {
    if (u.kind === 'row') return '第 ' + (ROW(u.cells[0]) + 1) + ' 行';
    if (u.kind === 'col') return '第 ' + (COL(u.cells[0]) + 1) + ' 列';
    if (u.kind === 'box') return u.label || ('第 ' + (BOX(u.cells[0]) + 1) + ' 宫');
    return u.label || areaName(u.cells);
  }

  /* ================= 数独家族 ================= */
  function sudokuHint(opts) {
    opts = opts || {};
    var board = (opts.board || []).slice();
    var solution = opts.solution || null;
    var exclude = {};
    (opts.excludeKeys || []).forEach(function (k) { exclude[k] = 1; });
    if (board.length !== 81) return { status: 'none' };
    if (board.every(function (v) { return v; })) return { status: 'done' };
    // 填错拦截：有解对照时逐格比对（不指出哪格错）
    if (solution && solution.length === 81) {
      for (var i = 0; i < 81; i++) if (board[i] && board[i] !== solution[i]) return { status: 'wrong' };
    }

    // ---- 单元（行/列/宫或锯齿区域/额外区域/杀手笼作不重复组）----
    var units = [];
    for (var r = 0; r < 9; r++) units.push({ kind: 'row', cells: [0,1,2,3,4,5,6,7,8].map(function (c) { return r * 9 + c; }) });
    for (var c = 0; c < 9; c++) units.push({ kind: 'col', cells: [0,1,2,3,4,5,6,7,8].map(function (rr) { return rr * 9 + c; }) });
    if (opts.boxUnits && opts.boxUnits.length === 9) {
      opts.boxUnits.forEach(function (cells, k) { units.push({ kind: 'box', label: '第 ' + (k + 1) + ' 个锯齿区域', cells: cells.slice() }); });
    } else {
      for (var b = 0; b < 9; b++) {
        var cells = [];
        for (var dr = 0; dr < 3; dr++) for (var dc = 0; dc < 3; dc++)
          cells.push((((b / 3) | 0) * 3 + dr) * 9 + (b % 3) * 3 + dc);
        units.push({ kind: 'box', cells: cells });
      }
    }
    (opts.extraUnits || []).forEach(function (cells) {
      units.push({ kind: 'extra', label: opts.extraLabel || null, cells: cells.slice() });
    });
    var cages = opts.cages || [];
    cages.forEach(function (cg) { units.push({ kind: 'cage', label: areaName(cg.cells) + '的笼子', cells: cg.cells.slice() }); });

    var peers = [];
    for (i = 0; i < 81; i++) peers.push({});
    units.forEach(function (u) {
      u.cells.forEach(function (a) { u.cells.forEach(function (bb) { if (a !== bb) peers[a][bb] = 1; }); });
    });
    // 无解对照时靠同单元冲突判错
    if (!solution) {
      for (i = 0; i < 81; i++) if (board[i]) {
        for (var p in peers[i]) if (+p > i && board[p] === board[i]) return { status: 'wrong' };
      }
    }

    // ---- 相邻约束：con 差=1 / non 差≠1 / V 和=5 / X 和=10 / vxNone 和≠5,10 ----
    var adj = [];
    for (i = 0; i < 81; i++) adj.push([]);
    function addAdj(a, bb, type) { adj[a].push({ j: bb, type: type }); adj[bb].push({ j: a, type: type }); }
    var markSet = {};
    (opts.marks || []).forEach(function (m) {
      markSet[Math.min(m.a, m.b) + ',' + Math.max(m.a, m.b)] = m.type;
      addAdj(m.a, m.b, m.type);
    });
    // 连续全标 / VX 全标 / 不连续：未标记的正交相邻对同样受约束
    if (opts.fullMark === 'con' || opts.fullMark === 'vx' || opts.nonconsecutive) {
      for (r = 0; r < 9; r++) for (c = 0; c < 9; c++) {
        i = r * 9 + c;
        [[r, c + 1], [r + 1, c]].forEach(function (rc) {
          if (rc[0] > 8 || rc[1] > 8) return;
          var j = rc[0] * 9 + rc[1];
          if (markSet[Math.min(i, j) + ',' + Math.max(i, j)]) return;
          addAdj(i, j, opts.fullMark === 'vx' ? 'vxNone' : 'non');
        });
      }
    }
    (opts.adjacency || []).forEach(function (e) { addAdj(e.a, e.b, e.type); });
    function adjOK(type, d, v) {
      if (type === 'con') return Math.abs(d - v) === 1;
      if (type === 'non') return Math.abs(d - v) !== 1;
      if (type === 'V') return d + v === 5;
      if (type === 'X') return d + v === 10;
      if (type === 'vxNone') return d + v !== 5 && d + v !== 10;
      return true;
    }

    // ---- 外提示窗口：提示数字必须出现在离边最近三格中 ----
    var windows = []; // {cells:[3], digits:[..], region}
    if (opts.outside) {
      var parse = function (x) {
        if (!x) return [];
        if (Array.isArray(x)) return x.map(Number).filter(Boolean);
        return String(x).split(/[,\s]+/).map(Number).filter(Boolean);
      };
      var o = opts.outside;
      for (c = 0; c < 9; c++) {
        var t = parse(o.top && o.top[c]), bo = parse(o.bottom && o.bottom[c]);
        if (t.length) windows.push({ cells: [c, 9 + c, 18 + c], digits: t, region: '第 ' + (c + 1) + ' 列上端' });
        if (bo.length) windows.push({ cells: [72 + c, 63 + c, 54 + c], digits: bo, region: '第 ' + (c + 1) + ' 列下端' });
      }
      for (r = 0; r < 9; r++) {
        var l = parse(o.left && o.left[r]), ri = parse(o.right && o.right[r]);
        if (l.length) windows.push({ cells: [r * 9, r * 9 + 1, r * 9 + 2], digits: l, region: '第 ' + (r + 1) + ' 行左端' });
        if (ri.length) windows.push({ cells: [r * 9 + 8, r * 9 + 7, r * 9 + 6], digits: ri, region: '第 ' + (r + 1) + ' 行右端' });
      }
    }

    // ---- 候选数（当前盘面实时算）----
    var val = board.slice();
    var cand = new Array(81).fill(0);
    function initCand() {
      for (var i2 = 0; i2 < 81; i2++) {
        if (val[i2]) { cand[i2] = 0; continue; }
        var used = 0;
        for (var p in peers[i2]) if (val[p]) used |= bit(val[p]);
        cand[i2] = ~used & 0x1ff;
        adj[i2].forEach(function (e) {
          if (!val[e.j]) return;
          for (var d = 1; d <= 9; d++) if ((cand[i2] & bit(d)) && !adjOK(e.type, d, val[e.j])) cand[i2] &= ~bit(d);
        });
      }
      // 杀手笼组合剪枝 + 外提示窗口剪枝（迭代到不动点，轮数封顶防病态）
      for (var round = 0; round < 6; round++) {
        var changed = false;
        cages.forEach(function (cg) {
          var empties = cg.cells.filter(function (x) { return !val[x]; });
          if (!empties.length) return;
          var filledSum = cg.cells.reduce(function (s, x) { return s + (val[x] || 0); }, 0);
          var combos = cageCombos(empties.length, cg.sum - filledSum,
            cg.cells.filter(function (x) { return val[x]; }).map(function (x) { return val[x]; }));
          if (!combos.length) return;
          var allow = 0;
          combos.forEach(function (cb) { cb.forEach(function (d) { allow |= bit(d); }); });
          empties.forEach(function (x) {
            var nc = cand[x] & allow;
            if (nc && nc !== cand[x]) { cand[x] = nc; changed = true; }
          });
        });
        windows.forEach(function (w) {
          var missing = w.digits.filter(function (d) { return !w.cells.some(function (x) { return val[x] === d; }); });
          var empties = w.cells.filter(function (x) { return !val[x]; });
          // 窗口空格数 == 待入数字数 → 窗口内只能是这些数字
          if (missing.length && missing.length === empties.length) {
            var allow = 0; missing.forEach(function (d) { allow |= bit(d); });
            empties.forEach(function (x) {
              var nc = cand[x] & allow;
              if (nc && nc !== cand[x]) { cand[x] = nc; changed = true; }
            });
          }
          // 某待入数字在窗口只剩一格 → 该格锁定（候选收至该数，供单数技巧识别）
          missing.forEach(function (d) {
            var spots = empties.filter(function (x) { return cand[x] & bit(d); });
            if (spots.length === 1 && cand[spots[0]] !== bit(d)) { cand[spots[0]] = bit(d); changed = true; }
          });
        });
        if (!changed) break;
      }
    }
    initCand();
    for (i = 0; i < 81; i++) if (!val[i] && !cand[i]) return { status: 'wrong' };

    var hints = [];
    function addHint(tier, key, technique, region, text, apply) {
      if (exclude[key]) { if (apply) hints.push({ tier: 99, key: key, apply: apply, excluded: true }); return; }
      hints.push({ tier: tier, key: key, technique: technique, region: region, text: text, apply: apply });
    }
    var spotsIn = function (u, d) { return u.cells.filter(function (x) { return !val[x] && (cand[x] & bit(d)); }); };
    var elimApply = function (list) {
      return function () {
        var n = 0;
        list.forEach(function (cd) { if (!val[cd[0]] && (cand[cd[0]] & bit(cd[1]))) { cand[cd[0]] &= ~bit(cd[1]); n++; } });
        return n;
      };
    };
    var elimCount = function (list) {
      return list.filter(function (cd) { return !val[cd[0]] && (cand[cd[0]] & bit(cd[1])); }).length;
    };

    function collect() {
      hints = [];
      var i2, u, d;
      // T1 裸单
      for (i2 = 0; i2 < 81; i2++) if (!val[i2] && pop(cand[i2]) === 1) {
        (function (cell) {
          addHint(1, 'naked-' + cell, '唯一候选（裸单）', '第 ' + (ROW(cell) + 1) + ' 行一带',
            '看第 ' + (ROW(cell) + 1) + ' 行：把空格的候选数标全，逐格核对行、列与宫里已填的数——这一行有一格只剩唯一候选，可以直接落数。',
            function () { val[cell] = digitsOf(cand[cell])[0] || val[cell]; cand[cell] = 0; return 1; });
        })(i2);
      }
      // T1 隐单
      units.forEach(function (uu) {
        for (var dd = 1; dd <= 9; dd++) {
          if (uu.cells.some(function (x) { return val[x] === dd; })) continue;
          var s = spotsIn(uu, dd);
          if (s.length === 1 && pop(cand[s[0]]) > 1) {
            (function (cell, digit, region) {
              addHint(1, 'hidden-' + cell + '-' + digit, '隐性单数', region,
                '看' + region + '：有一个数字在这一区域只剩一个位置可放（隐性单数）。把这一区域的候选数标全，逐个数字数它还能落在哪几格。',
                function () { val[cell] = digit; cand[cell] = 0; return 1; });
            })(s[0], dd, unitRegion(uu));
          }
        }
      });
      // 变体专属：杀手笼组合 / 外提示窗口 / 标记对
      cages.forEach(function (cg, ci) {
        var empties = cg.cells.filter(function (x) { return !val[x]; });
        if (empties.length < 2) return;
        var filledSum = cg.cells.reduce(function (s, x) { return s + (val[x] || 0); }, 0);
        var combos = cageCombos(empties.length, cg.sum - filledSum,
          cg.cells.filter(function (x) { return val[x]; }).map(function (x) { return val[x]; }));
        if (combos.length === 1) {
          var region = areaName(cg.cells) + '的笼子';
          addHint(2, 'cage-combo-' + ci + '-' + empties.join('.'), '笼和组合', region,
            '看' + region + '：这个笼子的剩余和只剩一种数字组合（笼和组合，笼内不重复）。先把组合定下来，再用行列宫排除组合里每个数字的位置。');
        }
      });
      windows.forEach(function (w, wi) {
        var missing = w.digits.filter(function (dd) { return !w.cells.some(function (x) { return val[x] === dd; }); });
        var empties = w.cells.filter(function (x) { return !val[x]; });
        if (missing.length && missing.length === empties.length && empties.length > 1) {
          addHint(2, 'outside-window-' + wi + '-' + empties.join('.'), '外提示窗口', w.region,
            '看' + w.region + '：盘外提示的数字必须落进离边最近的三格，而这三格剩下的空位刚好装满待入的提示数字——窗口里不会有别的数字，先据此收紧候选。');
        }
      });
      (opts.marks || []).forEach(function (m) {
        if (val[m.a] && val[m.b]) return;
        var empty = val[m.a] ? m.b : val[m.b] ? m.a : -1;
        if (empty < 0) return;
        var region = areaName([m.a, m.b]) + '的标记';
        var name = m.type === 'con' ? '连续标记' : m.type === 'V' ? 'V 标记' : 'X 标记';
        var rule = m.type === 'con' ? '白点两端相差一' : m.type === 'V' ? 'V 两端相加得五' : 'X 两端相加得十';
        addHint(2, 'mark-' + m.a + '-' + m.b, name, region,
          '看' + region + '：' + rule + '，一端已填，另一端的候选被标记关系直接收紧——把符合关系的候选留下，其余划掉。');
      });
      // T2 相邻弧一致性（连续/不连续/VX）：某候选在标记关系下无支撑
      var arcList = [], arcCell = -1;
      for (i2 = 0; i2 < 81; i2++) {
        if (val[i2]) continue;
        for (d = 1; d <= 9; d++) {
          if (!(cand[i2] & bit(d))) continue;
          var unsupported = adj[i2].some(function (e) {
            if (val[e.j]) return !adjOK(e.type, d, val[e.j]);
            return !digitsOf(cand[e.j]).some(function (x) { return x !== d && adjOK(e.type, d, x); });
          });
          if (unsupported) { arcList.push([i2, d]); if (arcCell < 0) arcCell = i2; }
        }
      }
      if (arcList.length && (opts.marks || opts.fullMark || opts.nonconsecutive || opts.adjacency)) {
        addHint(2, 'adjacency-arc-' + arcList.map(function (x) { return x.join(':'); }).join('.'),
          '标记关系排除', areaName([arcCell]) + '的标记',
          '看' + areaName([arcCell]) + '的标记：逐条核对相邻标记两端的候选兼容性——有些候选在标记关系下找不到任何搭配，可以先划掉，盘面会松动。',
          elimApply(arcList));
      }
      // T2 指向 / 区块
      units.forEach(function (uu) {
        if (uu.kind !== 'box' && uu.kind !== 'extra') return;
        var inU = {}; uu.cells.forEach(function (x) { inU[x] = 1; });
        for (var dd = 1; dd <= 9; dd++) {
          var s = spotsIn(uu, dd);
          if (s.length < 2) continue;
          var sameRow = s.every(function (x) { return ROW(x) === ROW(s[0]); });
          var sameCol = s.every(function (x) { return COL(x) === COL(s[0]); });
          if (!sameRow && !sameCol) continue;
          var list = [];
          for (var k = 0; k < 9; k++) {
            var cell = sameRow ? ROW(s[0]) * 9 + k : k * 9 + COL(s[0]);
            if (!inU[cell]) list.push([cell, dd]);
          }
          if (!elimCount(list)) continue;
          var region = unitRegion(uu);
          addHint(2, 'pointing-' + region + '-' + dd + '-' + s.join('.'), '指向排除', region,
            '看' + region + '：有一个数字在这一区域只能落在同一' + (sameRow ? '行' : '列') + '上（指向排除）——这一' + (sameRow ? '行' : '列') + '在区域之外的格子可以划掉这个候选。',
            elimApply(list));
        }
      });
      units.forEach(function (uu) {
        if (uu.kind !== 'row' && uu.kind !== 'col') return;
        for (var dd = 1; dd <= 9; dd++) {
          var s = spotsIn(uu, dd);
          if (s.length < 2) continue;
          units.forEach(function (reg) {
            if (reg.kind !== 'box' && reg.kind !== 'extra') return;
            var inReg = {}; reg.cells.forEach(function (x) { inReg[x] = 1; });
            if (!s.every(function (x) { return inReg[x]; })) return;
            var list = reg.cells.filter(function (x) { return s.indexOf(x) < 0; })
              .map(function (x) { return [x, dd]; });
            if (!elimCount(list)) return;
            var region = unitRegion(reg);
            addHint(2, 'claiming-' + unitRegion(uu) + '-' + dd + '-' + s.join('.'), '区块排除', region,
              '看' + unitRegion(uu) + '与' + region + '的交界：有一个数字在这一' + (uu.kind === 'row' ? '行' : '列') + '只能落在' + region + '内（区块排除）——' + region + '里不在这一' + (uu.kind === 'row' ? '行' : '列') + '的格子可以划掉这个候选。',
              elimApply(list));
          });
        }
      });
      // T2/T3 裸/隐子集（对/三）
      [2, 3].forEach(function (kk) {
        units.forEach(function (uu) {
          var empties = uu.cells.filter(function (x) { return !val[x]; });
          if (empties.length <= kk) return;
          var small = empties.filter(function (x) { var n = pop(cand[x]); return n >= 2 && n <= kk; });
          combosOf(small, kk).forEach(function (cellsSel) {
            var mask = 0; cellsSel.forEach(function (x) { mask |= cand[x]; });
            if (pop(mask) !== kk) return;
            var list = [];
            empties.forEach(function (x) {
              if (cellsSel.indexOf(x) >= 0) return;
              digitsOf(mask).forEach(function (dd) { list.push([x, dd]); });
            });
            if (!elimCount(list)) return;
            var region = unitRegion(uu);
            var name = kk === 2 ? '裸对' : '裸三';
            addHint(kk === 2 ? 2 : 3, 'naked' + kk + '-' + region + '-' + cellsSel.join('.'), name, region,
              '看' + region + '：有' + (kk === 2 ? '两' : '三') + '格的候选合起来恰好只有' + (kk === 2 ? '两' : '三') + '个数字（' + name + '）——这一区域其余格子可以划掉这组数字。',
              elimApply(list));
          });
          var present = [];
          for (var dd = 1; dd <= 9; dd++) { var s = spotsIn(uu, dd); if (s.length >= 2 && s.length <= kk) present.push(dd); }
          combosOf(present, kk).forEach(function (ds) {
            var cellSet = {};
            ds.forEach(function (dd2) { spotsIn(uu, dd2).forEach(function (x) { cellSet[x] = 1; }); });
            var cellList = Object.keys(cellSet).map(Number);
            if (cellList.length !== kk) return;
            var keep = 0; ds.forEach(function (dd2) { keep |= bit(dd2); });
            var list = [];
            cellList.forEach(function (x) {
              digitsOf(cand[x] & ~keep).forEach(function (dd2) { list.push([x, dd2]); });
            });
            if (!elimCount(list)) return;
            var region = unitRegion(uu);
            var name = kk === 2 ? '隐对' : '隐三';
            addHint(kk === 2 ? 2 : 3, 'hidden' + kk + '-' + region + '-' + ds.join('.'), name, region,
              '看' + region + '：有' + (kk === 2 ? '两' : '三') + '个数字在这一区域只出现在同样的' + (kk === 2 ? '两' : '三') + '格里（' + name + '）——这几格里的其他候选可以划掉。',
              elimApply(list));
          });
        });
      });
      // T3 X-Wing
      for (d = 1; d <= 9; d++) {
        [false, true].forEach(function (transpose) {
          var lines = [];
          for (var a = 0; a < 9; a++) {
            var pos = [];
            for (var bb = 0; bb < 9; bb++) {
              var cell = transpose ? bb * 9 + a : a * 9 + bb;
              if (!val[cell] && (cand[cell] & bit(d))) pos.push(bb);
            }
            lines.push(pos);
          }
          var candLines = [];
          for (a = 0; a < 9; a++) if (lines[a].length === 2) candLines.push(a);
          combosOf(candLines, 2).forEach(function (sel) {
            var cover = {};
            sel.forEach(function (a2) { lines[a2].forEach(function (x) { cover[x] = 1; }); });
            var coverList = Object.keys(cover).map(Number);
            if (coverList.length !== 2) return;
            var list = [];
            for (var a3 = 0; a3 < 9; a3++) {
              if (sel.indexOf(a3) >= 0) continue;
              coverList.forEach(function (x) { list.push([transpose ? x * 9 + a3 : a3 * 9 + x, d]); });
            }
            if (!elimCount(list)) return;
            var region = (transpose ? '第 ' + (sel[0] + 1) + ' 列与第 ' + (sel[1] + 1) + ' 列'
              : '第 ' + (sel[0] + 1) + ' 行与第 ' + (sel[1] + 1) + ' 行');
            addHint(3, 'xwing-' + d + '-' + sel.join('.') + '-' + (transpose ? 'c' : 'r'), 'X-Wing', region,
              '看' + region + '：有一个数字在这两' + (transpose ? '列' : '行') + '里都只剩两个位置、且对齐成矩形（X-Wing）——矩形另外两边所在' + (transpose ? '行' : '列') + '的其余格子可以划掉这个候选。',
              elimApply(list));
          });
        });
      }
      // T3 XY-Wing
      var bivalue = [];
      for (i2 = 0; i2 < 81; i2++) if (!val[i2] && pop(cand[i2]) === 2) bivalue.push(i2);
      bivalue.forEach(function (pivot) {
        var xy = digitsOf(cand[pivot]), x = xy[0], y = xy[1];
        var pincers = bivalue.filter(function (x2) { return x2 !== pivot && peers[pivot][x2]; });
        pincers.forEach(function (p1) {
          pincers.forEach(function (p2) {
            if (p1 >= p2) return;
            var d1 = digitsOf(cand[p1]), d2 = digitsOf(cand[p2]);
            var z1 = d1.filter(function (dd) { return dd !== x && dd !== y; })[0];
            var z2 = d2.filter(function (dd) { return dd !== x && dd !== y; })[0];
            if (d1.indexOf(x) < 0 || d1.indexOf(y) >= 0 || d2.indexOf(y) < 0 || d2.indexOf(x) >= 0) return;
            if (z1 === undefined || z1 !== z2) return;
            var list = [];
            for (var cell in peers[p1]) {
              cell = +cell;
              if (cell !== pivot && cell !== p2 && peers[p2][cell]) list.push([cell, z1]);
            }
            if (!elimCount(list)) return;
            var region = areaName([pivot, p1, p2]);
            addHint(3, 'xywing-' + pivot + '-' + p1 + '-' + p2, 'XY-Wing', region,
              '看' + region + '：找一个只剩两个候选的枢纽格，它同区域的两格各与枢纽共享一个候选、又共享第三个候选（XY-Wing）——同时看得见两翼的格子可以划掉那个共同候选。',
              elimApply(list));
          });
        });
      });
      hints.sort(function (a, bb) { return a.tier - bb.tier; });
    }

    // 当前盘面直接可用的技巧优先；没有时内部模拟排除/落数推进几轮再找
    // （模拟只在引擎内进行，绝不改玩家盘面；找到的技巧对当前盘面逻辑成立）
    for (var depth = 0; depth < 12; depth++) {
      collect();
      var fresh = hints.filter(function (h) { return !h.excluded; });
      if (fresh.length) {
        var h0 = fresh[0];
        return { status: 'ok', hint: { key: h0.key, technique: h0.technique, region: h0.region, text: h0.text } };
      }
      var progressed = false;
      for (var hi = 0; hi < hints.length; hi++) {
        if (hints[hi].apply && hints[hi].apply()) { progressed = true; break; }
      }
      if (!progressed) break;
      // 落数后刷新同伴候选
      for (i = 0; i < 81; i++) if (val[i]) {
        for (var p in peers[i]) if (!val[p]) cand[p] &= ~bit(val[i]);
      }
      if (val.every(function (v) { return v; })) break;
    }
    return { status: 'none' };
  }

  function combosOf(arr, k) {
    var out = [];
    (function rec(start, cur) {
      if (cur.length === k) { out.push(cur.slice()); return; }
      for (var i = start; i < arr.length; i++) { cur.push(arr[i]); rec(i + 1, cur); cur.pop(); }
    })(0, []);
    return out;
  }
  // 笼和组合：k 个互不相同数字和为 sum，且避开已用数字
  function cageCombos(k, sum, usedDigits) {
    var used = {};
    (usedDigits || []).forEach(function (d) { used[d] = 1; });
    var out = [];
    (function rec(start, left, remain, cur) {
      if (out.length > 40) return;
      if (left === 0) { if (remain === 0) out.push(cur.slice()); return; }
      for (var d = start; d <= 9; d++) {
        if (used[d]) continue;
        if (remain - d < 0) break;
        cur.push(d); rec(d + 1, left - 1, remain - d, cur); cur.pop();
      }
    })(1, k, sum, []);
    return out;
  }

  /* ================= 数织 ================= */
  // 单线 DP：边界状态前向/后向可达，算每格可能值（大盘 O(n·runs)）
  function linePossibilities(clue, line) {
    var n = line.length;
    var runs = (clue || []).filter(function (x) { return x > 0; });
    var K = runs.length;
    function runOK(s, len) {
      if (s + len > n) return false;
      for (var j = s; j < s + len; j++) if (line[j] === 2) return false;
      if (s + len < n && line[s + len] === 1) return false; // 段后须白/边
      return true;
    }
    // f[i][k]: 前 i 格已处理、放了 k 段、i 为边界（下一格可跳过或起段）
    var f = [], g = [], i, k;
    for (i = 0; i <= n; i++) { f.push(new Array(K + 1).fill(false)); g.push(new Array(K + 1).fill(false)); }
    f[0][0] = true;
    for (i = 0; i <= n; i++) for (k = 0; k <= K; k++) {
      if (!f[i][k]) continue;
      if (i < n && line[i] !== 1) f[i + 1][k] = true;
      if (k < K && runOK(i, runs[k])) f[Math.min(n, i + runs[k] + 1)][k + 1] = true;
    }
    g[n][K] = true;
    for (i = n; i >= 0; i--) for (k = K; k >= 0; k--) {
      if (i === n && k === K) continue;
      var ok = false;
      if (i < n && line[i] !== 1 && g[i + 1][k]) ok = true;
      if (!ok && k < K && runOK(i, runs[k]) && g[Math.min(n, i + runs[k] + 1)][k + 1]) ok = true;
      g[i][k] = ok;
    }
    var poss = [];
    for (i = 0; i < n; i++) {
      if (line[i] === 1) { poss.push([1]); continue; }
      if (line[i] === 2) { poss.push([0]); continue; }
      var canBlack = false, canWhite = false;
      for (k = 0; k < K && !canBlack; k++) {
        for (var s = Math.max(0, i - runs[k] + 1); s <= i; s++) {
          if (f[s][k] && runOK(s, runs[k]) && g[Math.min(n, s + runs[k] + 1)][k + 1]) { canBlack = true; break; }
        }
      }
      for (k = 0; k <= K && !canWhite; k++) {
        if (f[i][k] && g[i + 1][k]) canWhite = true; // 跳过本格
        // 本格作段后分隔：某段恰结束于 i
        if (!canWhite && k > 0 && i - runs[k - 1] >= 0) {
          var s2 = i - runs[k - 1];
          if (f[s2][k - 1] && runOK(s2, runs[k - 1]) && g[i + 1][k]) canWhite = true;
        }
      }
      var p = [];
      if (canBlack) p.push(1);
      if (canWhite) p.push(0);
      poss.push(p);
    }
    return poss;
  }

  function nonogramHint(opts) {
    opts = opts || {};
    var state = opts.state || [], rowClues = opts.rowClues || [], colClues = opts.colClues || [];
    var solution = opts.solution || null;
    var exclude = {};
    (opts.excludeKeys || []).forEach(function (k) { exclude[k] = 1; });
    var R = state.length, C = R ? state[0].length : 0;
    if (!R || !C) return { status: 'none' };
    var unknown = 0;
    for (var r = 0; r < R; r++) for (var c = 0; c < C; c++) {
      if (!state[r][c]) unknown++;
      if (solution && solution[r]) {
        var solBlack = !!solution[r][c];
        if (state[r][c] === 1 && !solBlack) return { status: 'wrong' };
        if (state[r][c] === 2 && solBlack) return { status: 'wrong' };
      }
    }
    if (!unknown) return { status: 'done' };
    var found = [];
    function scan(clues, getLine, isRow, idx) {
      var line = getLine(idx);
      var poss = linePossibilities(clues[idx], line);
      var forcedBlack = [], forcedWhite = [];
      for (var i = 0; i < line.length; i++) {
        if (line[i]) continue;
        if (poss[i].length === 1 && poss[i][0] === 1) forcedBlack.push(i);
        if (poss[i].length === 1 && poss[i][0] === 0) forcedWhite.push(i);
      }
      if (!forcedBlack.length && !forcedWhite.length) return;
      var clue = (clues[idx] || []).filter(function (x) { return x > 0; });
      var minLen = clue.reduce(function (s, x) { return s + x; }, 0) + Math.max(0, clue.length - 1);
      var region = (isRow ? '第 ' + (idx + 1) + ' 行' : '第 ' + (idx + 1) + ' 列');
      var technique, text;
      if (clue.length === 1 && clue[0] > line.length / 2 && forcedBlack.length) {
        technique = '长段重叠';
        text = '看' + region + '：这一线只有一段长黑块，把它贴左、贴右各摆一次，重叠到的格子必然涂黑（长段重叠）——先把重叠部分定下来。';
      } else if (minLen >= line.length - 1 && forcedBlack.length) {
        technique = '贴边重叠';
        text = '看' + region + '：这一线的线索总长几乎占满整线（贴边重叠），各段的活动余地很小——把每段推到最左、最右，重叠处必然涂黑。';
      } else if (forcedWhite.length && !forcedBlack.length) {
        technique = '逐线排除';
        text = '看' + region + '：结合这一线已涂黑与打叉的位置逐段核对，有些空格无论怎么摆都轮不到黑块（逐线排除），可以先打叉，交叉方向随之松动。';
      } else {
        technique = '逐线推演';
        text = '看' + region + '：把这一线的每种摆法都与当前涂黑、打叉对照（逐线推演），有些格子在所有摆法里结果一致，可以先定下来。';
      }
      var key = 'nono-' + (isRow ? 'r' : 'c') + idx + '-' +
        forcedBlack.join('.') + '/' + forcedWhite.join('.');
      if (!exclude[key]) found.push({ key: key, technique: technique, region: region, text: text });
    }
    // 早停：攒够几条候选就停（大盘逐线 DP 贵，提示只需一条当前有效的）
    for (r = 0; r < R && found.length < 4; r++) scan(rowClues, function (rr) { return state[rr].slice(); }, true, r);
    for (c = 0; c < C && found.length < 4; c++) scan(colClues, function (cc) {
      var col = []; for (var rr = 0; rr < R; rr++) col.push(state[rr][cc]); return col;
    }, false, c);
    if (!found.length) return { status: 'none' };
    return { status: 'ok', hint: found[0] };
  }

  /* ================= 数和 ================= */
  function kakuroHint(opts) {
    opts = opts || {};
    var values = opts.values || [], solution = opts.solution || null, runs = opts.runs || [];
    var exclude = {};
    (opts.excludeKeys || []).forEach(function (k) { exclude[k] = 1; });
    var R = values.length;
    if (!R || !runs.length) return { status: 'none' };
    var unknown = 0;
    runs.forEach(function (run) {
      run.cells.forEach(function (cell) {
        if (!values[cell.r][cell.c]) unknown++;
        if (solution && values[cell.r][cell.c] && solution[cell.r] &&
            values[cell.r][cell.c] !== solution[cell.r][cell.c]) unknown = -99999;
      });
    });
    if (unknown < 0) return { status: 'wrong' };
    if (!unknown) return { status: 'done' };

    // 每段候选组合 → 每格允许数字（横纵交集）
    var cellAllow = {}; // "r,c" -> mask
    var comboCache = {};
    var runInfo = runs.map(function (run, ri) {
      var empties = run.cells.filter(function (cell) { return !values[cell.r][cell.c]; });
      var filled = run.cells.filter(function (cell) { return values[cell.r][cell.c]; })
        .map(function (cell) { return values[cell.r][cell.c]; });
      var remain = run.sum - filled.reduce(function (s, x) { return s + x; }, 0);
      var ck = empties.length + '/' + remain + '/' + filled.slice().sort().join('.');
      var combos = !empties.length ? []
        : (comboCache[ck] || (comboCache[ck] = cageCombos(empties.length, remain, filled)));
      var allow = 0;
      combos.forEach(function (cb) { cb.forEach(function (d) { allow |= bit(d); }); });
      empties.forEach(function (cell) {
        var k = cell.r + ',' + cell.c;
        cellAllow[k] = (cellAllow[k] === undefined ? allow : cellAllow[k] & allow);
      });
      return { run: run, ri: ri, empties: empties, combos: combos, remain: remain };
    });

    var found = [];
    runInfo.forEach(function (info) {
      var run = info.run;
      if (!info.empties.length) return;
      var first = run.cells[0];
      var region = run.dir === 'V'
        ? '第 ' + (first.c + 1) + ' 列一带的纵段'
        : '第 ' + (first.r + 1) + ' 行一带的横段';
      if (info.empties.length === 1) {
        var key1 = 'kak-last-' + info.ri;
        if (!exclude[key1]) found.push({
          tier: 1, key: key1, technique: '段内剩余和', region: region,
          text: '看' + region + '：这一段只剩一个空格（段内剩余和）——用提示数减去段内已填数字之和，就是它该填的数。',
        });
        return;
      }
      if (info.combos.length === 1) {
        var key2 = 'kak-combo-' + info.ri + '-' + info.empties.length;
        if (!exclude[key2]) found.push({
          tier: 2, key: key2, technique: '和值组合', region: region,
          text: '看' + region + '：这一段的剩余和只剩一种不重复数字组合（和值组合）。先把组合定下来，再用交叉段逐格排除位置。',
        });
      }
    });
    // 横纵交集后只剩唯一候选的格（按行带描述，不点格）
    Object.keys(cellAllow).forEach(function (k) {
      if (pop(cellAllow[k]) !== 1) return;
      var rc = k.split(',').map(Number);
      if (values[rc[0]][rc[1]]) return;
      var region = '第 ' + (rc[0] + 1) + ' 行一带';
      var key = 'kak-cell-' + k;
      if (!exclude[key]) found.push({
        tier: 1, key: key, technique: '组合交集', region: region,
        text: '看' + region + '：把横段与纵段各自的和值组合取交集（组合交集），这一带有格子只剩唯一候选——逐格核对两段的组合就能找到。',
      });
    });
    if (!found.length) return { status: 'none' };
    found.sort(function (a, b) { return a.tier - b.tier; });
    var h = found[0];
    return { status: 'ok', hint: { key: h.key, technique: h.technique, region: h.region, text: h.text } };
  }

  var api = { sudokuHint: sudokuHint, nonogramHint: nonogramHint, kakuroHint: kakuroHint };
  global.HintEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
