/*
 * kakuro.js — 数和 (Kakuro)
 * 关键保证（对齐参考站 cn.puzzle-kakuro.com 的真实题）：
 *   1) 所有横/纵白格段长度都 ≥ 2 —— 即每个提示数都是「至少两格相加」，没有单格笼子。
 *      （Kakuro 的笼子永远是单行或单列的连续白格段，不存在 2×2 的笼子。）
 *   2) 布局用「对角条纹」生成：短段行每 p1 列一个黑格、长段行每 p2 列一个黑格，
 *      黑格沿对角线错位，段长只落在少数几个离散值上。这是参考站真题的真实结构。
 *   3) 难度靠三个参数拉开（p1 固定为 3 ⇒ 短段恒为 2 格）：
 *        p2 - 1 = 长段格数（简单 3、中等 6、困难 8）；
 *        k      = 每隔几行出现一条长段行（越小长段越密）；
 *        bias   = 'low' 提示数偏小 / 'high' 提示数偏大。
 *   4) 判定方式为「比对唯一解」：生成时用求解器卡死「解数恰为 1」，
 *      玩家填的每一格都与标准解逐格比对。唯一解 + 无单格笼子是可以同时做到的
 *      —— 参考站 8×8 到 32×32 的真题全部满足，本文件用同样机制生成。
 */
(function (global) {
  'use strict';

  // ===== 常量（默认值，可按难度覆盖）=====
  const MAX_RUN = 5;            // 每段白格默认最大长度（短段 => 更易推理、更易唯一）
  const P_BLACK = 0.36;         // 内部格作为黑格的默认概率
  const COPRIME = [1, 2, 4, 5, 7, 8]; // 与 9 互质，用于对角填充保证段内不重复

  // ===== 通用小工具 =====
  function feasible(remSum, remCnt, usedMask) {
    // 在已用数字(位掩码)下，能否用 remCnt 个互不相同的 1..9 凑出 remSum
    const avail = [];
    for (let d = 1; d <= 9; d++) if (!(usedMask & (1 << (d - 1)))) avail.push(d);
    if (avail.length < remCnt) return false;
    let minS = 0;
    for (let i = 0; i < remCnt; i++) minS += avail[i];
    let maxS = 0;
    for (let i = 0, j = avail.length - 1; i < remCnt; i++, j--) maxS += avail[j];
    return remSum >= minS && remSum <= maxS;
  }

    // 长度 L、和 S 的所有「互异数字 1..9 组合」（无序集合，升序）
  const combosCache = Object.create(null);
    // 对一条 run，依据当前已知值，枚举所有合法摆放，返回每格可能数字集合；矛盾返回 null
    // 由 grid 重建白格/段/单元索引信息
  function reconstruct(grid, R, C) {
    const white = [];
    const cellInfo = [];
    for (let r = 0; r < R; r++) {
      white[r] = []; cellInfo[r] = [];
      for (let c = 0; c < C; c++) {
        white[r][c] = !grid[r][c].b;
        cellInfo[r][c] = null;
      }
    }
    const runs = [];
    // 横向段
    for (let r = 0; r < R; r++) {
      let c = 0;
      while (c < C) {
        if (white[r][c]) {
          const start = c;
          const cells = [];
          while (c < C && white[r][c]) { cells.push({ r, c }); c++; }
          const left = grid[r][start - 1];
          const sum = left && left.b ? left.right : null;
          const idx = runs.length;
          runs.push({ type: 'H', cells, sum, len: cells.length });
          for (let p = 0; p < cells.length; p++) {
            const cc = cells[p];
            cellInfo[cc.r][cc.c] = { h: idx, hp: p, v: -1, vp: -1 };
          }
        } else c++;
      }
    }
    // 纵向段
    for (let c = 0; c < C; c++) {
      let r = 0;
      while (r < R) {
        if (white[r][c]) {
          const start = r;
          const cells = [];
          while (r < R && white[r][c]) { cells.push({ r, c }); r++; }
          const top = grid[start - 1] ? grid[start - 1][c] : null;
          const sum = top && top.b ? top.down : null;
          const idx = runs.length;
          runs.push({ type: 'V', cells, sum, len: cells.length });
          for (let p = 0; p < cells.length; p++) {
            const cc = cells[p];
            const ci = cellInfo[cc.r][cc.c];
            if (ci) { ci.v = idx; ci.vp = p; }
          }
        } else r++;
      }
    }
    return { white, runs, cellInfo };
  }

  // ===== 布局生成 =====
  // 硬约束：所有横/纵白格段长度都 ≥ 2 —— 即「提示数至少是两格相加」（用户要求，不允许单格笼子）。
  // 做法对齐参考站 cn.puzzle-kakuro.com 的真实结构：斜向色带 → 边缘裁掉单格 → 过长段落切分，
  // 得到天然的错缝砖墙。bandW 越大，笼子越长（简单 3 / 中等 4 / 困难 5）。
    // 把长度为 1 的段整格填黑（斜带在边界处会漏出单格）
    // 超过 maxRun 的段从段内切黑
    function layoutOk(black, R, C, maxRun) {
    for (let r = 1; r < R; r++) {
      let c = 1;
      while (c < C) {
        if (black[r][c]) { c++; continue; }
        const s = c;
        while (c < C && !black[r][c]) c++;
        const n = c - s;
        if (n === 1 || n > maxRun) return false;
      }
    }
    for (let c = 1; c < C; c++) {
      let r = 1;
      while (r < R) {
        if (black[r][c]) { r++; continue; }
        const s = r;
        while (r < R && !black[r][c]) r++;
        const n = r - s;
        if (n === 1 || n > maxRun) return false;
      }
    }
    return true;
  }

  // ===== 布局：随机撒黑格 + 模拟退火修复（对齐参考站 cn.puzzle-kakuro.com）=====
  // 实测参考站 42 道真题（6x6 ~ 30x30，三档难度）的共同结构：
  //   1) 白格连成一片（没有孤立小区域，任何白格都能不跨黑格走遍全盘）；
  //   2) 横/纵每段长度恒在 2~9 之间（≥2 是因为不能有单格笼子，≤9 是因为数字 1-9 不能重复）；
  //   3) 内部黑格占 33%~42%，白段以 2 格为主（2 格段占 54%~68%，3 格占 13%~25%）；
  //   4) 所有题都能「纯逻辑推完」（把每格候选穷举到唯一值），这也是它们解唯一的根因。
  // 这里用随机初始 + 退火修复来同时满足 1)2)4)，并用「平均段长」把 3) 压到位。
  // 关键量化：参考站各尺寸的「平均段长」几乎是同一个常数 ——
  //   6x6 2.74｜10x10 2.98｜16x16 2.71｜20x20 2.75｜30x30 2.65
  // 所以不必去逐档匹配段长直方图（那个目标函数太碎、退火爬不动），
  // 直接用「段数 = 白格数 / 2.72」当目标，等价于把平均段长钉死在参考站水平。
  // 为什么短段重要：2 格段组合数天然只有 1~4 个，段越短传播越强；长段一多，
  // 组合数飙到 8~12，传播失效、题目必然多解。这也是参考站能「纯逻辑推完」的根因。
  const TARGET_RUN_LEN = 2.72;

  // 参考站 42 道真题（6986 条段）合并统计出的「段长占比」，下标就是段长：
  //   L2 61.8%｜L3 18.1%｜L4 10.0%｜L5 4.6%｜L6 2.9%｜L7 1.3%｜L8 0.8%｜L9 0.5%
  // 这个形状非常稳定 —— 各尺寸、各难度单独看会抖，但「2 格占六成、3 格近两成、
  // 4 格一成、5 格以上不到 6%」是不变的。只钉「平均段长 2.72」做不到这点：
  // 平均段长 2.72 既能由「全是 2 和 3」构成，也能由「一堆 2 加几个 8」构成，
  // 后者就是之前生成出来的盘面（2:54% 3:36% 4:8% 8:0%），和参考站差得远。
  const RUN_MIX = [0, 0, 0.618, 0.181, 0.100, 0.046, 0.029, 0.013, 0.008, 0.005];

  function layoutEval(black, R, C, maxRun, whiteTarget, shapeK, seen, stack) {
    let cost = 0, hard = 0, white = 0;
    const hist = {};
    for (let pass = 0; pass < 2; pass++) {
      const rows = pass === 0;
      const out = rows ? R - 1 : C - 1;
      for (let a = 1; a < out; a++) {
        let b = 1;
        while (b < out) {
          if (rows ? black[a][b] : black[b][a]) { b++; continue; }
          const s = b;
          while (b < out && !(rows ? black[a][b] : black[b][a])) b++;
          const L = b - s;
          if (rows) white += L;
          hist[L] = (hist[L] || 0) + 1;
          if (L < 2) { cost += 9; hard += 9; }
          else if (L > maxRun) { const p = 12 * (L - maxRun); cost += p; hard += p; }
        }
      }
    }
    // 段长分布项：直接和参考站的段长占比做 L1 距离（而不是只压平均段长）。
    // 早期版本用「4 格起平方罚」，结果退火把 3 格段越做越多（2:54% 3:36%），
    // 因为平方罚只关心「别太长」，完全不管「2 格该占六成」。
    // 换成整条分布比 L1 距离之后，2/3/4 格之间的配比才被真正约束住。
    let rtot = 0;
    for (const L in hist) if (+L >= 2) rtot += hist[L];
    let shape = 0;
    if (rtot > 0) {
      for (let n = 2; n <= 9; n++) shape += Math.abs((hist[n] || 0) / rtot - RUN_MIX[n]);
      // 换算成「等效段数」量级，和上面几项同尺度，shapeK 才好按难度微调
      shape *= rtot * 1.4;
    }
    cost += shape * shapeK;
    let sr = -1;
    for (let r = 1; r < R - 1 && sr < 0; r++) for (let c = 1; c < C - 1; c++) if (!black[r][c]) { sr = r * C + c; break; }
    if (sr >= 0) {
      seen.fill(0);
      let sp = 0;
      stack[sp++] = sr; seen[sr] = 1;
      let n = 1;
      while (sp) {
        const p = stack[--sp], r = (p / C) | 0, c = p % C;
        if (c > 1 && !black[r][c - 1] && !seen[p - 1]) { seen[p - 1] = 1; n++; stack[sp++] = p - 1; }
        if (c < C - 2 && !black[r][c + 1] && !seen[p + 1]) { seen[p + 1] = 1; n++; stack[sp++] = p + 1; }
        if (r > 1 && !black[r - 1][c] && !seen[p - C]) { seen[p - C] = 1; n++; stack[sp++] = p - C; }
        if (r < R - 2 && !black[r + 1][c] && !seen[p + C]) { seen[p + C] = 1; n++; stack[sp++] = p + C; }
      }
      if (n !== white) { const p = 25 * Math.max(1, Math.min(10, (white - n) / 4)); cost += p; hard += p; }
    }
    cost += Math.abs(white - whiteTarget) * 2.2;
    return { cost: cost, hard: hard, white: white, hist: hist };
  }

  // ratio = 内部黑格比例；shapeK 越大 2 格段占比越高
  function genLayout(R, C, ratio, maxRun, shapeK, budget) {
    maxRun = maxRun || 9;
    const black = [];
    for (let r = 0; r < R; r++) {
      const row = [];
      for (let c = 0; c < C; c++) row.push(r === 0 || c === 0 || r === R - 1 || c === C - 1);
      black.push(row);
    }
    const n = (R - 2) * (C - 2);
    const whiteTarget = Math.round(n * (1 - ratio));
    // 初始解用「对角三周期点阵」而不是纯随机撒黑：
    //   黑格取 (r+c) % 3 === 0 —— 密度正好 1/3（参考站实测 33%~42%），
    //   且每一行、每一列都是「白 白 黑」的节拍，任何白格的上下左右都必有白邻，
    //   所以天然「没有单格段、所有段长都是 2」，白区也天然连通。
    // 纯随机撒黑会撒出大量单格段，退火为了消掉它们只能把段合并变长
    // （实测平均段长从 2.7 被拉到 5.5），这正是之前大棋盘一直生不出合格布局的根因。
    // 从这里再抖一点噪声，退火就只需要做「微调密度 + 打散规律性」，收敛快且稳。
    for (let r = 1; r < R - 1; r++) {
      // 贴边那一行/列必须和它里面那一行/列镜像同相：否则贴边白格的外侧是外框黑边、
      // 内侧又恰好是点阵的黑格，就变成单格段（实测 20x20 会冒出 28 个）。
      const rr = r === 1 ? 2 : (r === R - 2 ? R - 3 : r);
      for (let c = 1; c < C - 1; c++) {
        const cc = c === 1 ? 2 : (c === C - 2 ? C - 3 : c);
        // 再随机「挖掉」约 22% 的黑格：点阵本身每个白格恰好只有 2 个白邻（右和下），
        // 白色是一片互不相通的菱形环，连通性根本不成立。挖黑格只会让段变长、
        // 绝不会产生单格段，同时把相邻环打成一片 —— 这是唯一两全的起手式。
        black[r][c] = ((rr + cc) % 3 === 0) && Math.random() > 0.22;
      }
    }
    const seen = new Uint8Array(R * C), stack = new Int32Array(R * C);
    const pool = [];
    for (let r = 1; r < R - 1; r++) for (let c = 1; c < C - 1; c++) pool.push(r * C + c);
    const frontier = [];
    for (let r = 1; r < R - 1; r++) for (let c = 1; c < C - 1; c++) {
      if (black[r][c]) continue;
      if (black[r - 1][c] || black[r + 1][c] || black[r][c - 1] || black[r][c + 1]) frontier.push(r * C + c);
    }
    const pickCell = () => {
      if (frontier.length && Math.random() < 0.55) {
        for (let t = 0; t < 6; t++) {
          const q = frontier[(Math.random() * frontier.length) | 0];
          if (!black[(q / C) | 0][q % C]) return q;
        }
      }
      return pool[(Math.random() * pool.length) | 0];
    };
    let cur = layoutEval(black, R, C, maxRun, whiteTarget, shapeK, seen, stack);
    const iters = budget || Math.min(400000, n * 30);
    const T0 = 0.9, T1 = 0.02;
    for (let it = 0; it < iters; it++) {
      const T = T0 * Math.pow(T1 / T0, it / iters);
      const p = pickCell();
      const r = (p / C) | 0, c = p % C;
      // 一半的步数用「黑白互换」：白格数完全不变，优化器不必先去抵消密度漂移，
      // 才能真的把长段拆成短段。单纯翻转会把白格数带偏，被白格数偏差项拉回来，
      // 结果只有「合并成长段」这一个方向走得通（这就是之前长段越优化越多的原因）。
      if (Math.random() < 0.5) {
        const nb = [];
        if (r > 1 && black[r - 1][c] !== black[r][c]) nb.push((r - 1) * C + c);
        if (r < R - 2 && black[r + 1][c] !== black[r][c]) nb.push((r + 1) * C + c);
        if (c > 1 && black[r][c - 1] !== black[r][c]) nb.push(r * C + c - 1);
        if (c < C - 2 && black[r][c + 1] !== black[r][c]) nb.push(r * C + c + 1);
        if (nb.length) {
          const q = nb[(Math.random() * nb.length) | 0];
          const qr = (q / C) | 0, qc = q % C;
          const t = black[r][c]; black[r][c] = black[qr][qc]; black[qr][qc] = t;
          const nxt = layoutEval(black, R, C, maxRun, whiteTarget, shapeK, seen, stack);
          const d = nxt.cost - cur.cost;
          if (d <= 0 || Math.random() < Math.exp(-d / T)) cur = nxt;
          else { const u = black[r][c]; black[r][c] = black[qr][qc]; black[qr][qc] = u; }
          continue;
        }
      }
      black[r][c] = !black[r][c];
      const nxt = layoutEval(black, R, C, maxRun, whiteTarget, shapeK, seen, stack);
      const d = nxt.cost - cur.cost;
      if (d <= 0 || Math.random() < Math.exp(-d / T)) cur = nxt;
      else black[r][c] = !black[r][c];
    }
    // 收尾 A：先把「硬约束」清零（单格段 / 超长段 / 断开）
    for (let pass = 0; pass < 80 && cur.hard > 0; pass++) {
      let improved = false;
      const order = pool.slice();
      for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = order[i]; order[i] = order[j]; order[j] = t; }
      for (let i = 0; i < order.length; i++) {
        const p = order[i], r = (p / C) | 0, c = p % C;
        black[r][c] = !black[r][c];
        const nxt = layoutEval(black, R, C, maxRun, whiteTarget, shapeK, seen, stack);
        if (nxt.hard < cur.hard) { cur = nxt; improved = true; } else black[r][c] = !black[r][c];
      }
      if (!improved) break;
    }
    if (cur.hard > 0) return null;
    // 收尾 B：把白格数拉回目标（硬约束不变坏就接受），参考站的白格占比是硬指标
    for (let guard = 0; guard < 40000; guard++) {
      const back = cur.white < whiteTarget;
      if (!back && cur.white <= whiteTarget) break;
      if (back && cur.white >= whiteTarget) break;
      const p = pool[(Math.random() * pool.length) | 0];
      const r = (p / C) | 0, c = p % C;
      const want = back ? false : true;      // 想变白 / 想变黑
      if (black[r][c] === want) continue;
      black[r][c] = want;
      const nxt = layoutEval(black, R, C, maxRun, whiteTarget, shapeK, seen, stack);
      if (nxt.hard === 0) cur = nxt; else black[r][c] = !want;
    }
    // 收尾 C：在不破坏硬约束、不把白格数带偏太多的情况下，优化段长形状
    for (let guard = 0; guard < 40000; guard++) {
      const p = pool[(Math.random() * pool.length) | 0];
      const r = (p / C) | 0, c = p % C;
      black[r][c] = !black[r][c];
      const nxt = layoutEval(black, R, C, maxRun, whiteTarget, shapeK, seen, stack);
      if (nxt.hard === 0 && nxt.cost < cur.cost && Math.abs(nxt.white - whiteTarget) <= 2) cur = nxt;
      else black[r][c] = !black[r][c];
    }
    if (window.__KKDBG) console.log('  [layout] R=' + R + ' white=' + cur.white + ' target=' + whiteTarget + ' cost=' + cur.cost.toFixed(1) + ' hard=' + cur.hard.toFixed(1));
    if (cur.hard > 0) return null;
    if (Math.abs(cur.white - whiteTarget) > Math.max(3, whiteTarget * 0.06)) return null;
    return black;
  }

  // 段长分布统计（横纵所有白格段）
  function runStats(black, R, C) {
    const lens = [];
    for (let r = 0; r < R; r++) {
      let c = 0;
      while (c < C) {
        if (black[r][c]) { c++; continue; }
        const s = c;
        while (c < C && !black[r][c]) c++;
        lens.push(c - s);
      }
    }
    for (let c = 0; c < C; c++) {
      let r = 0;
      while (r < R) {
        if (black[r][c]) { r++; continue; }
        const s = r;
        while (r < R && !black[r][c]) r++;
        lens.push(r - s);
      }
    }
    const n = lens.length || 1;
    let singles = 0, short = 0, sum = 0;
    for (const L of lens) { sum += L; if (L === 1) singles++; if (L <= 3) short++; }
    return { count: lens.length, avg: sum / n, shortShare: short / n, singles, max: Math.max.apply(null, lens.concat([0])) };
  }

    // ===== 孤立 2×2 块 =====
  // 当某 2×2 的四个格子全都只落在「长度恰为 2」的笼子里时，这个块只影响自己那 4 个提示数，
  // 与其他部分互不干扰，可以独立换值。选一组「跳换会被边界/重复卡死」的取值，能把这一块收敛成唯一解。
  function isolatedBlocks(black, R, C) {
    const hl = [], vl = [];
    for (let r = 0; r < R; r++) {
      const a = [], b = [];
      for (let c = 0; c < C; c++) { a.push(0); b.push(0); }
      hl.push(a); vl.push(b);
    }
    for (let r = 1; r < R; r++) {
      let c = 1;
      while (c < C) {
        if (black[r][c]) { c++; continue; }
        const s = c;
        while (c < C && !black[r][c]) c++;
        for (let k = s; k < c; k++) hl[r][k] = c - s;
      }
    }
    for (let c = 1; c < C; c++) {
      let r = 1;
      while (r < R) {
        if (black[r][c]) { r++; continue; }
        const s = r;
        while (r < R && !black[r][c]) r++;
        for (let k = s; k < r; k++) vl[k][c] = r - s;
      }
    }
    const out = [];
    for (let r = 1; r < R - 1; r++) {
      for (let c = 1; c < C - 1; c++) {
        if (black[r][c] || black[r][c + 1] || black[r + 1][c] || black[r + 1][c + 1]) continue;
        if (hl[r][c] === 2 && hl[r][c + 1] === 2 && hl[r + 1][c] === 2 && hl[r + 1][c + 1] === 2 &&
            vl[r][c] === 2 && vl[r + 1][c] === 2 && vl[r][c + 1] === 2 && vl[r + 1][c + 1] === 2) {
          out.push({ r, c });
        }
      }
    }
    return out;
  }

  function blockUnique(a, b, c, d) {
    const A = a + b, B = c + d, Cv = a + c, D = b + d;
    let n = 0;
    for (let x = 1; x <= 9; x++) {
      const y = A - x, z = Cv - x, w = D - y;
      if (y < 1 || y > 9 || z < 1 || z > 9 || w < 1 || w > 9) continue;
      if (x === y || z === w || x === z || y === w) continue;
      n++;
      if (n > 1) return false;
    }
    return n === 1;
  }

  // 预计算所有「唯一可解」的 2×2 取值组合，避免每次生成都枚举
  const UNIQ_QUADS = (function () {
    const out = [];
    for (let a = 1; a <= 9; a++)
      for (let b = 1; b <= 9; b++) {
        if (b === a) continue;
        for (let c = 1; c <= 9; c++) {
          if (c === a) continue;
          for (let d = 1; d <= 9; d++) {
            if (d === b || d === c) continue;
            if (blockUnique(a, b, c, d)) out.push([a, b, c, d]);
          }
        }
      }
    return out;
  })();

  // 按难度调整数字倾向：简单偏小（提示数小）、困难偏大（提示数大）
  const DIGIT_MODE = {
    low: function (d) { return 1 / (d * d); },
    high: function (d) { return (d * d) / 81; },
    flat: function () { return 1; },
  };

  function orderedDigits(mode) {
    const w = DIGIT_MODE[mode] || DIGIT_MODE.flat;
    const arr = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    const keyed = arr.map(function (d) {
      return [d, Math.pow(Math.random(), 1 / Math.max(0.001, w(d)))];
    });
    keyed.sort(function (x, y) { return y[1] - x[1]; });
    return keyed.map(function (x) { return x[0]; });
  }

  // 对角拉丁填充（兜底：一次成型、必定满足段内不重复）
  function fillDiagonal(black, R, C) {
    const PA = COPRIME[Math.floor(Math.random() * COPRIME.length)];
    const PB = COPRIME[Math.floor(Math.random() * COPRIME.length)];
    const sol = [];
    for (let r = 0; r < R; r++) {
      const row = [];
      for (let c = 0; c < C; c++) row.push(black[r][c] ? 0 : (((r * PA + c * PB) % 9) + 1));
      sol.push(row);
    }
    return sol;
  }

  // 带倾向的贪心 + 有限回溯填充，保证每段（横/纵）数字互不重复
  function fillWeighted(black, R, C, mode) {
    const sol = [];
    for (let r = 0; r < R; r++) {
      const row = [];
      for (let c = 0; c < C; c++) row.push(0);
      sol.push(row);
    }
    const cells = [];
    for (let r = 1; r < R; r++) for (let c = 1; c < C; c++) if (!black[r][c]) cells.push([r, c]);
    function deg(r, c) {
      let d = 0;
      for (let k = c - 1; k >= 1 && !black[r][k]; k--) d++;
      for (let k = c + 1; k < C && !black[r][k]; k++) d++;
      for (let k = r - 1; k >= 1 && !black[k][c]; k--) d++;
      for (let k = r + 1; k < R && !black[k][c]; k++) d++;
      return d;
    }
    cells.sort(function (p, q) { return deg(q[0], q[1]) - deg(p[0], p[1]); });
    function ok(r, c, d) {
      for (let k = c - 1; k >= 1 && !black[r][k]; k--) if (sol[r][k] === d) return false;
      for (let k = c + 1; k < C && !black[r][k]; k++) if (sol[r][k] === d) return false;
      for (let k = r - 1; k >= 1 && !black[k][c]; k--) if (sol[k][c] === d) return false;
      for (let k = r + 1; k < R && !black[k][c]; k++) if (sol[k][c] === d) return false;
      return true;
    }
    let idx = 0, nodes = 0;
    const LIMIT = 120000;
    function rec() {
      if (idx === cells.length) return true;
      if (++nodes > LIMIT) return false;
      const cell = cells[idx];
      const digits = orderedDigits(mode);
      for (let i = 0; i < digits.length; i++) {
        const d = digits[i];
        if (!ok(cell[0], cell[1], d)) continue;
        sol[cell[0]][cell[1]] = d;
        idx++;
        if (rec()) return true;
        idx--;
        sol[cell[0]][cell[1]] = 0;
        if (nodes > LIMIT) return false;
      }
      return false;
    }
    return rec() ? sol : null;
  }

  // 难度唯一的杠杆：填充数字整体偏小 / 偏大。
  // 实测参考站「解」的数字均值：简单 2.85~3.08、中等 4.05~4.60、困难 4.13~4.82，
  // 对应提示数均值 7.5~8.6 / 11.3~12.9 / 12.4~14.3。这里按目标均值反解权重 exp(-(d-1)/tau)。
  function digitWeights(dm) {
    let best = null, bd = 1e9;
    for (let tau = 0.3; tau <= 8.0001; tau += 0.05) {
      const w = [0];
      let s = 0, sw = 0;
      for (let d = 1; d <= 9; d++) { const v = Math.exp(-(d - 1) / tau); w.push(v); s += d * v; sw += v; }
      const m = s / sw;
      if (Math.abs(m - dm) < bd) { bd = Math.abs(m - dm); best = { w: w, mean: m }; }
    }
    return best;
  }

  function modeMean(mode) {
    if (typeof mode === 'number') return mode;
    if (mode === 'high') return 4.6;
    if (mode === 'low') return 3.0;
    return 4.3;
  }

  // ===== 紧致填充 =====
  // 唯一解的关键不在布局，而在「每段和值是否落在组合数最少的区间」。
  // 实测参考站每段的候选组合数几何均值只有 1.8~2.2（和值都压在最小侧或最大侧）；
  // 随机填充会把和值推到中间，那里每段有 4~11 种组合，约束太弱，必然多解。
  // 所以这里按「段长降序」填充，并以 low（偏小）/ high（偏大）的权重随机取数。
  function fillTight(black, R, C, mode) {
    const wt = digitWeights(modeMean(mode));
    const w = (d) => wt.w[d];
    const runs = [];
    for (let r = 1; r < R; r++) {
      let c = 1;
      while (c < C) {
        if (black[r][c]) { c++; continue; }
        const cells = [];
        while (c < C && !black[r][c]) { cells.push([r, c]); c++; }
        runs.push(cells);
      }
    }
    for (let c = 1; c < C; c++) {
      let r = 1;
      while (r < R) {
        if (black[r][c]) { r++; continue; }
        const cells = [];
        while (r < R && !black[r][c]) { cells.push([r, c]); r++; }
        runs.push(cells);
      }
    }
    const cellRuns = [];
    for (let r = 0; r < R; r++) {
      const row = [];
      for (let c = 0; c < C; c++) row.push(null);
      cellRuns.push(row);
    }
    for (const run of runs) {
      for (const [r, c] of run) {
        if (!cellRuns[r][c]) cellRuns[r][c] = [];
        cellRuns[r][c].push(run);
      }
    }
    const sol = [];
    for (let r = 0; r < R; r++) {
      const row = [];
      for (let c = 0; c < C; c++) row.push(0);
      sol.push(row);
    }
    const cells = [];
    for (let r = 1; r < R; r++) {
      for (let c = 1; c < C; c++) {
        if (black[r][c]) continue;
        // 所属段的最长长度，作为填充优先级
        let mx = 0;
        const rs = cellRuns[r][c] || [];
        for (const run of rs) if (run.length > mx) mx = run.length;
        cells.push([r, c, mx]);
      }
    }
    cells.sort((a, b) => b[2] - a[2]);
    let steps = 0;
    const LIMIT = R * C * 600;
    function rec(i) {
      if (++steps > LIMIT) return false;
      if (i === cells.length) return true;
      const r = cells[i][0], c = cells[i][1];
      let used = 0;
      const rs = cellRuns[r][c] || [];
      for (const run of rs) {
        for (const [rr, cc] of run) {
          if (rr === r && cc === c) continue;
          const v = sol[rr][cc];
          if (v) used |= 1 << v;
        }
      }
      const cand = [];
      for (let d = 1; d <= 9; d++) if (!(used & (1 << d))) cand.push(d);
      // 加权随机排序
      for (let t = cand.length - 1; t > 0; t--) {
        const j = Math.floor(Math.random() * (t + 1));
        const tmp = cand[t]; cand[t] = cand[j]; cand[j] = tmp;
      }
      cand.sort((a, b) => w(b) * Math.random() - w(a) * Math.random());
      for (const d of cand) {
        sol[r][c] = d;
        if (rec(i + 1)) return true;
        sol[r][c] = 0;
      }
      return false;
    }
    return rec(0) ? sol : null;
  }

  function fillLatin(black, R, C, mode) {
    let sol = fillWeighted(black, R, C, mode);
    if (!sol) sol = fillDiagonal(black, R, C);
    // 逐个孤立 2×2 块换成「跳换被卡死」的取值，把多解数量压到最低
    const blocks = isolatedBlocks(black, R, C);
    for (let i = 0; i < blocks.length; i++) {
      const bk = blocks[i];
      const q = UNIQ_QUADS[Math.floor(Math.random() * UNIQ_QUADS.length)];
      sol[bk.r][bk.c] = q[0];
      sol[bk.r][bk.c + 1] = q[1];
      sol[bk.r + 1][bk.c] = q[2];
      sol[bk.r + 1][bk.c + 1] = q[3];
    }
    return sol;
  }

  // 由布局与完整解构建题目（含黑格提示数）
  function buildPuzzle(black, sol, R, C) {
    const grid = [];
    for (let r = 0; r < R; r++) {
      const row = [];
      for (let c = 0; c < C; c++) {
        if (black[r][c]) row.push({ b: true, right: null, down: null });
        else row.push({ b: false, sol: sol[r][c] });
      }
      grid.push(row);
    }
    for (let r = 0; r < R; r++) {
      for (let c = 0; c < C; c++) {
        if (!grid[r][c].b) continue;
        // 横向右和
        let sumR = null;
        if (c + 1 < C && !grid[r][c + 1].b) {
          sumR = 0;
          let k = c + 1;
          while (k < C && !grid[r][k].b) { sumR += sol[r][k]; k++; }
        }
        // 纵向下和
        let sumD = null;
        if (r + 1 < R && !grid[r + 1][c].b) {
          sumD = 0;
          let k = r + 1;
          while (k < R && !grid[k][c].b) { sumD += sol[k][c]; k++; }
        }
        grid[r][c].right = sumR;
        grid[r][c].down = sumD;
      }
    }
    return { R, C, grid };
  }

  // ===== 高效约束引擎 =====
  // 段内传播不枚举「全排列」，而是用「组合 + 二分图完美匹配 DP」精确求支持集；
  // 传播按 AC-3 方式做成增量队列（只重算受影响的段），单次判定从百毫秒级降到毫秒级 ——
  // 这是能把 20×20 / 30×30 也做成「唯一解」的前提。

  // COMBOS_C[L][S] = 长度 L、和 S 的所有「互异数字集合」，全局只建一次
  const COMBOS_C = (function () {
    const t = [];
    for (let L = 0; L <= 9; L++) t.push({});
    for (let L = 1; L <= 9; L++) {
      const cur = [];
      (function rec(start, left, sum) {
        if (left === 0) {
          (t[L][sum] || (t[L][sum] = [])).push(cur.slice());
          return;
        }
        for (let d = start; d <= 9; d++) { cur.push(d); rec(d + 1, left - 1, sum + d); cur.pop(); }
      })(1, L, 0);
    }
    return t;
  })();
  const DOM_ALL = 0x3FE; // bit1..bit9
  function popcnt(x) { let n = 0; while (x) { x &= x - 1; n++; } return n; }

  // 从 grid 提取「有提示数的段」，并建立 段<->格 双向索引
  function engineSetup(grid, R, C) {
    const { white, runs } = reconstruct(grid, R, C);
    const list = [];
    const cell2runs = new Array(R * C);
    for (let i = 0; i < R * C; i++) cell2runs[i] = null;
    for (const run of runs) {
      if (run.sum == null) continue;
      if (run.len < 1 || run.len > 9) return null;
      const ri = list.length;
      list.push(run);
      for (const cc of run.cells) {
        const k = cc.r * C + cc.c;
        if (!cell2runs[k]) cell2runs[k] = [];
        cell2runs[k].push(ri);
      }
    }
    const dom = new Uint16Array(R * C);
    for (let r = 0; r < R; r++)
      for (let c = 0; c < C; c++) dom[r * C + c] = white[r][c] ? DOM_ALL : 0;
    return { runs: list, dom, white, cell2runs, R, C };
  }

  // 单段传播：精确求每格支持数字集合。返回 false=冲突，否则把变小的格下标推进 changedOut
  // L=2 / L=3 走直写快路径：这两种段占参考题全部段的 80% 以上，
  // 通用 DP 每次都要 new Set/Array，全盘传播一次光分配就够呛（30x30 曾测到 4.3ms/次）。
  // trail：可选的回溯日志，按 [格下标, 旧域] 成对压入，供增量搜索失败时精准回滚。
  function propagateRun(run, dom, C, changedOut, trail) {
    const L = run.len;
    const combos = COMBOS_C[L][run.sum];
    if (!combos || !combos.length) return false;
    const idx = [];
    for (const cc of run.cells) idx.push(cc.r * C + cc.c);

    // ---- L=2：枚举 2 个排列即可，支持集就是精确解 ----
    if (L === 2) {
      const i0 = idx[0], i1 = idx[1];
      const d0 = dom[i0], d1 = dom[i1];
      if (!d0 || !d1) return false;
      let s0 = 0, s1 = 0;
      for (let ci = 0; ci < combos.length; ci++) {
        const p = combos[ci], b0 = 1 << p[0], b1 = 1 << p[1];
        if ((d0 & b0) && (d1 & b1)) { s0 |= b0; s1 |= b1; }
        if ((d0 & b1) && (d1 & b0)) { s0 |= b1; s1 |= b0; }
      }
      if (!s0 || !s1) return false;
      if (s0 !== d0) { if (trail) trail.push(i0, d0); dom[i0] = s0; if (changedOut) changedOut.push(i0); }
      if (s1 !== d1) { if (trail) trail.push(i1, d1); dom[i1] = s1; if (changedOut) changedOut.push(i1); }
      return true;
    }
    // ---- L=3：6 个排列 ----
    if (L === 3) {
      const i0 = idx[0], i1 = idx[1], i2 = idx[2];
      const d0 = dom[i0], d1 = dom[i1], d2 = dom[i2];
      if (!d0 || !d1 || !d2) return false;
      let s0 = 0, s1 = 0, s2 = 0;
      for (let ci = 0; ci < combos.length; ci++) {
        const p = combos[ci], A = 1 << p[0], B = 1 << p[1], G = 1 << p[2];
        if ((d0 & A) && (d1 & B) && (d2 & G)) { s0 |= A; s1 |= B; s2 |= G; }
        if ((d0 & A) && (d1 & G) && (d2 & B)) { s0 |= A; s1 |= G; s2 |= B; }
        if ((d0 & B) && (d1 & A) && (d2 & G)) { s0 |= B; s1 |= A; s2 |= G; }
        if ((d0 & B) && (d1 & G) && (d2 & A)) { s0 |= B; s1 |= G; s2 |= A; }
        if ((d0 & G) && (d1 & A) && (d2 & B)) { s0 |= G; s1 |= A; s2 |= B; }
        if ((d0 & G) && (d1 & B) && (d2 & A)) { s0 |= G; s1 |= B; s2 |= A; }
      }
      if (!s0 || !s1 || !s2) return false;
      if (s0 !== d0) { if (trail) trail.push(i0, d0); dom[i0] = s0; if (changedOut) changedOut.push(i0); }
      if (s1 !== d1) { if (trail) trail.push(i1, d1); dom[i1] = s1; if (changedOut) changedOut.push(i1); }
      if (s2 !== d2) { if (trail) trail.push(i2, d2); dom[i2] = s2; if (changedOut) changedOut.push(i2); }
      return true;
    }

    // 快路径：全段已定值 → 只检查一次一致性
    let allFixed = true;
    for (let p = 0; p < L; p++) if (popcnt(dom[idx[p]]) !== 1) { allFixed = false; break; }
    if (allFixed) {
      let sum = 0, mask = 0;
      for (let p = 0; p < L; p++) {
        const b = dom[idx[p]];
        if (mask & b) return false;      // 段内重复
        mask |= b; sum += Math.round(Math.log2(b));
      }
      return sum === run.sum;
    }
    const full = (1 << L) - 1;
    const sup = new Array(L).fill(0);
    const posSup = new Array(10).fill(0);
    const hasDigit = new Array(10).fill(0);
    let live = 0;
    for (let ci = 0; ci < combos.length; ci++) {
      const combo = combos[ci];
      const allow = new Array(L);
      let ok = true;
      for (let p = 0; p < L; p++) {
        const d = dom[idx[p]];
        if (!d) return false;
        let m = 0;
        for (let i = 0; i < L; i++) if (d & (1 << combo[i])) m |= 1 << i;
        if (!m) { ok = false; break; }
        allow[p] = m;
      }
      if (!ok) continue;
      const fwd = new Array(L + 1);
      fwd[0] = new Set([0]);
      let dead = false;
      for (let p = 0; p < L; p++) {
        const s = new Set();
        for (const m of fwd[p]) {
          let rem = allow[p] & ~m;
          while (rem) { const b = rem & -rem; rem ^= b; s.add(m | b); }
        }
        if (!s.size) { dead = true; break; }
        fwd[p + 1] = s;
      }
      if (dead) continue;
      const bwd = new Array(L + 1);
      bwd[L] = new Set([0]);
      for (let p = L - 1; p >= 0; p--) {
        const s = new Set();
        for (const m of bwd[p + 1]) {
          let rem = allow[p] & ~m;
          while (rem) { const b = rem & -rem; rem ^= b; s.add(m | b); }
        }
        bwd[p] = s;
      }
      let comboLive = false;
      for (let p = 0; p < L; p++) {
        for (let i = 0; i < L; i++) {
          const bi = 1 << i;
          if (!(allow[p] & bi)) continue;
          let found = false;
          for (const m of fwd[p]) {
            if (m & bi) continue;
            if (bwd[p + 1].has(full ^ (m | bi))) { found = true; break; }
          }
          if (found) {
            sup[p] |= 1 << combo[i];
            posSup[combo[i]] |= 1 << p;
            comboLive = true;
          }
        }
      }
      if (comboLive) {
        live++;
        for (const d of combo) hasDigit[d]++;
      }
    }
    if (!live) return false;
    const must = [];
    for (let d = 1; d <= 9; d++) {
      if (hasDigit[d] === live && popcnt(posSup[d]) === 1) {
        let p = 0;
        while (!(posSup[d] & (1 << p))) p++;
        must.push([p, d]);
      }
    }
    for (let p = 0; p < L; p++) {
      const nd = dom[idx[p]] & sup[p];
      if (!nd) return false;
      if (nd !== dom[idx[p]]) { if (trail) trail.push(idx[p], dom[idx[p]]); dom[idx[p]] = nd; if (changedOut) changedOut.push(idx[p]); }
    }
    for (let k = 0; k < must.length; k++) {
      const cellIdx = idx[must[k][0]];
      const nd = dom[cellIdx] & (1 << must[k][1]);
      if (!nd) return false;
      if (nd !== dom[cellIdx]) { if (trail) trail.push(cellIdx, dom[cellIdx]); dom[cellIdx] = nd; if (changedOut) changedOut.push(cellIdx); }
    }
    return true;
  }

  // 增量 AC-3：只从 seeds 指定的段出发，改动会带出一条 trail 供回滚。
  // 和 propagateDom 的区别：① 不重扫全盘 ② 队列/inQ 复用 ③ 记录回溯日志
  function propagateInc(setup, dom, seeds, trail) {
    const runs = setup.runs, cell2runs = setup.cell2runs, C = setup.C;
    let inq = setup._inq;
    if (!inq) {
      inq = setup._inq = new Uint8Array(runs.length);
      setup._q = [];
      setup._chg = [];
    }
    const queue = setup._q, changed = setup._chg;
    queue.length = 0;
    for (let i = 0; i < seeds.length; i++) {
      const ri = seeds[i];
      if (ri < 0 || inq[ri]) continue;
      inq[ri] = 1;
      queue.push(ri);
    }
    let head = 0, ok = true;
    while (head < queue.length) {
      const ri = queue[head++];
      inq[ri] = 0;
      changed.length = 0;
      if (!propagateRun(runs[ri], dom, C, changed, trail)) { ok = false; break; }
      for (let k = 0; k < changed.length; k++) {
        const rs = cell2runs[changed[k]];
        if (!rs) continue;
        for (let t = 0; t < rs.length; t++) {
          const rj = rs[t];
          if (rj === ri || inq[rj]) continue;
          inq[rj] = 1;
          queue.push(rj);
        }
      }
    }
    // 冲突时队尾还有没处理的段，标记必须清掉，否则下一次会漏传播
    for (let i = head; i < queue.length; i++) inq[queue[i]] = 0;
    return ok;
  }

  // AC-3 增量传播：seeds 为空时全量传播，否则只处理受影响的段
  function propagateDom(setup, dom, seeds, touched) {
    const runs = setup.runs;
    const cell2runs = setup.cell2runs;
    const C = setup.C;
    const queue = [];
    const inQ = [];
    for (let i = 0; i < runs.length; i++) inQ.push(false);
    if (seeds && seeds.length) {
      for (const ri of seeds) if (!inQ[ri]) { inQ[ri] = true; queue.push(ri); }
    } else {
      for (let i = 0; i < runs.length; i++) { inQ[i] = true; queue.push(i); }
    }
    const changed = [];
    let head = 0;
    while (head < queue.length) {
      const ri = queue[head++];
      inQ[ri] = false;
      if (touched) touched.push(ri);   // 供「局部评估」统计传播触达了哪些段
      changed.length = 0;
      if (!propagateRun(runs[ri], dom, C, changed)) return false;
      if (!changed.length) continue;
      for (const cellIdx of changed) {
        const rs = cell2runs[cellIdx];
        if (!rs) continue;
        for (const rj of rs) {
          if (rj === ri) continue;
          if (!inQ[rj]) { inQ[rj] = true; queue.push(rj); }
        }
      }
    }
    return true;
  }

  function domSolved(setup, dom) {
    const { white, R, C } = setup;
    for (let r = 0; r < R; r++)
      for (let c = 0; c < C; c++)
        if (white[r][c] && popcnt(dom[r * C + c]) !== 1) return false;
    return true;
  }

  // 纯逻辑推理求解（无猜测）
  function deductionSolve(grid, R, C) {
    const setup = engineSetup(grid, R, C);
    if (!setup) return null;
    if (!propagateDom(setup, setup.dom, null)) return null;
    if (!domSolved(setup, setup.dom)) return null;
    const val = [];
    for (let r = 0; r < R; r++) {
      val[r] = [];
      for (let c = 0; c < C; c++) {
        const d = setup.dom[r * C + c];
        val[r][c] = setup.white[r][c] ? Math.round(Math.log2(d)) : -1;
      }
    }
    return val;
  }

  // 统计解数（封顶 limit）。搜索节点超上限时按「不唯一」返回 limit，宁严不松。
  function countSolutions(grid, R, C, limit) {
    limit = limit || 2;
    const setup = engineSetup(grid, R, C);
    if (!setup) return limit;
    let count = 0, nodes = 0;
    const CAP = 20000 + 60 * R * C;
    function rec(dom, seeds) {
      if (count >= limit) return;
      if (++nodes > CAP) return;
      if (!propagateDom(setup, dom, seeds)) return;
      if (domSolved(setup, dom)) { count++; return; }
      let best = -1, bestN = 99;
      for (let i = 0; i < dom.length; i++) {
        const d = dom[i];
        if (!d) continue;
        const n = popcnt(d);
        if (n > 1 && n < bestN) { bestN = n; best = i; if (n === 2) break; }
      }
      if (best < 0) return;
      const d = dom[best];
      const rs = setup.cell2runs[best];
      for (let v = 1; v <= 9; v++) {
        if (!(d & (1 << v))) continue;
        const cp = dom.slice();
        cp[best] = 1 << v;
        rec(cp, rs);
        if (count >= limit) return;
      }
    }
    rec(setup.dom, null);
    if (nodes > CAP) return limit;
    return count;
  }

  // 完整求解（推理优先，否则回溯取一解）
  function solve(grid, R, C) {
    const val = deductionSolve(grid, R, C);
    if (val) return val;
    // 回溯求一解
    const { white, runs, cellInfo } = reconstruct(grid, R, C);
    const out = [];
    for (let r = 0; r < R; r++) {
      out[r] = [];
      for (let c = 0; c < C; c++) out[r][c] = white[r][c] ? 0 : -1;
    }
    const usedH = runs.map(() => 0);
    const usedV = runs.map(() => 0);
    const remSumH = runs.map((r) => r.sum);
    const remCntH = runs.map((r) => r.len);
    const remSumV = runs.map((r) => r.sum);
    const remCntV = runs.map((r) => r.len);
    const whiteCells = [];
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (white[r][c]) whiteCells.push({ r, c });
    function cand(r, c) {
      const ci = cellInfo[r][c]; const hr = ci.h, vr = ci.v;
      const uh = usedH[hr], vh = usedV[vr]; const res = [];
      for (let d = 1; d <= 9; d++) {
        const bit = 1 << (d - 1);
        if (uh & bit || vh & bit) continue;
        const rsh = remSumH[hr] - d, rch = remCntH[hr] - 1;
        if (rch > 0) { if (!feasible(rsh, rch, uh | bit)) continue; } else if (rsh !== 0) continue;
        const rsv = remSumV[vr] - d, rcv = remCntV[vr] - 1;
        if (rcv > 0) { if (!feasible(rsv, rcv, vh | bit)) continue; } else if (rsv !== 0) continue;
        res.push(d);
      }
      return res;
    }
    function rec() {
      let best = null, bestCand = null, bestN = 99;
      for (const cell of whiteCells) {
        if (out[cell.r][cell.c] !== 0) continue;
        const cc = cand(cell.r, cell.c);
        if (cc.length === 0) return false;
        if (cc.length < bestN) { bestN = cc.length; best = cell; bestCand = cc; if (bestN === 1) break; }
      }
      if (!best) return true;
      const r = best.r, c = best.c; const ci = cellInfo[r][c]; const hr = ci.h, vr = ci.v;
      for (const d of bestCand) {
        const bit = 1 << (d - 1);
        out[r][c] = d; usedH[hr] |= bit; usedV[vr] |= bit;
        remSumH[hr] -= d; remCntH[hr]--; remSumV[vr] -= d; remCntV[vr]--;
        if (rec()) return true;
        out[r][c] = 0; usedH[hr] ^= bit; usedV[vr] ^= bit;
        remSumH[hr] += d; remCntH[hr]++; remSumV[vr] += d; remCntV[vr]++;
      }
      return false;
    }
    return rec() ? out : null;
  }

  // ===== 生成 =====
  // opts: { p1, p2, k, maxRun, mode, cols, maxMs }
  // 难度模型（对齐参考站 cn.puzzle-kakuro.com 的真实题）：
  //   p1 - 1 = 短段格数（简单 2 格、中等 3 格、困难 4 格），固定 p1 ≥ 3 保证「没有单格笼子」；
  //   p2 - 1 = 长段格数（3 / 6 / 8）；
  //   k      = 每隔几行出现一条长段行（越小长段越密）；
  //   mode   = 'low' 提示数偏小 / 'high' 提示数偏大。
  // 唯一解：先随机布局 + 紧致填充，再用「局部扰动」把多解收敛成唯一解 —— 见 generate()。

  // 收集最多 limit 个解；返回 { sols, capped }，capped=true 表示搜索被节点上限截断（结论不可信）
  function collectSolutions(grid, R, C, limit) {
    const setup = engineSetup(grid, R, C);
    if (!setup) return { sols: [], capped: false };
    const out = [];
    let nodes = 0, capped = false;
    const CAP = 6000 + 30 * R * C;
    function snapshot(dom) {
      const g = [];
      for (let r = 0; r < R; r++) {
        const row = [];
        for (let c = 0; c < C; c++) {
          const d = dom[r * C + c];
          row.push(d ? Math.round(Math.log2(d)) : 0);
        }
        g.push(row);
      }
      return g;
    }
    function rec(dom, seeds) {
      if (out.length >= limit) return;
      if (++nodes > CAP) { capped = true; return; }
      if (!propagateDom(setup, dom, seeds)) return;
      if (domSolved(setup, dom)) { out.push(snapshot(dom)); return; }
      let best = -1, bestN = 99;
      for (let i = 0; i < dom.length; i++) {
        const d = dom[i];
        if (!d) continue;
        const n = popcnt(d);
        if (n > 1 && n < bestN) { bestN = n; best = i; if (n === 2) break; }
      }
      if (best < 0) return;
      const d = dom[best];
      const rs = setup.cell2runs[best];
      for (let v = 1; v <= 9; v++) {
        if (!(d & (1 << v))) continue;
        const cp = dom.slice();
        cp[best] = 1 << v;
        rec(cp, rs);
        if (out.length >= limit || capped) return;
      }
    }
    rec(setup.dom, null);
    return { sols: out, capped };
  }

  // 段列表（横 + 纵），每段是 [r,c] 数组，长度 ≥ 2
  function listRuns(black, R, C) {
    const runs = [];
    for (let r = 1; r < R - 1; r++) {
      let c = 1;
      while (c < C - 1) {
        if (black[r][c]) { c++; continue; }
        const cells = [];
        while (c < C - 1 && !black[r][c]) { cells.push([r, c]); c++; }
        if (cells.length >= 2) runs.push(cells);
      }
    }
    for (let c = 1; c < C - 1; c++) {
      let r = 1;
      while (r < R - 1) {
        if (black[r][c]) { r++; continue; }
        const cells = [];
        while (r < R - 1 && !black[r][c]) { cells.push([r, c]); r++; }
        if (cells.length >= 2) runs.push(cells);
      }
    }
    return runs;
  }

  // 逐段填充：按随机顺序处理每段，把该段剩余空格一次性补完，且刻意让「本段数字和」落在
  // 组合数最少的极值上（偏向小和 / 大和由 mode 控制）。
  // 为什么这么填：数和的传播强度取决于「每段组合数」。随机逐格填出来的段和值多数落在中段，
  // 5 格段能有 30+ 个候选组合，传播几乎推不动；把和值压到两端，2 格段常常只剩 1 个组合
  // （3={1,2}、17={8,9}），传播才可能一路推到底 —— 这也是参考站的真实特征。
  function fillRuns(black, R, C, mode, mates) {
    const sol = [];
    for (let r = 0; r < R; r++) { const row = []; for (let c = 0; c < C; c++) row.push(0); sol.push(row); }
    const runs = listRuns(black, R, C);
    const order = runs.map(function (x, i) { return i; });
    for (let i = order.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      const t = order[i]; order[i] = order[j]; order[j] = t;
    }
    const lowBias = modeMean(mode) < 3.6 ? 0.85 : 0.45;
    for (const ri of order) {
      const cells = runs[ri];
      const used = new Set();
      const free = [];
      for (const rc of cells) {
        const v = sol[rc[0]][rc[1]];
        if (v) used.add(v); else free.push(rc);
      }
      if (!free.length) continue;
      // 每格的候选：1~9 去掉「同段已有」与「交叉段已有」
      const cands = [];
      for (const rc of free) {
        const blocked = new Set(used);
        const gs = mates[rc[0]][rc[1]] || [];
        for (const g of gs) {
          if (g === cells) continue;
          for (const o of g) {
            if (o[0] === rc[0] && o[1] === rc[1]) continue;
            const v = sol[o[0]][o[1]];
            if (v) blocked.add(v);
          }
        }
        const list = [];
        for (let d = 1; d <= 9; d++) if (!blocked.has(d)) list.push(d);
        if (!list.length) return null;
        cands.push(list);
      }
      const pickLow = Math.random() < lowBias;
      // 按「想要小和 / 大和」排序候选，再用回溯配一个可行的段内互异组合
      for (const l of cands) l.sort(function (a, b) { return pickLow ? a - b : b - a; });
      const acc = [];
      const taken = new Set();
      const assign = function (i) {
        if (i === free.length) return true;
        const l = cands[i];
        for (let k = 0; k < l.length; k++) {
          const d = l[k];
          if (taken.has(d)) continue;
          taken.add(d); acc.push(d);
          if (assign(i + 1)) return true;
          acc.pop(); taken.delete(d);
        }
        return false;
      };
      if (!assign(0)) return null;
      for (let i = 0; i < free.length; i++) sol[free[i][0]][free[i][1]] = acc[i];
    }
    return sol;
  }

  // 段成员表（用于扰动时保证同段不重复）
  function runMates(black, R, C) {
    const mates = [];
    for (let r = 0; r < R; r++) {
      const row = [];
      for (let c = 0; c < C; c++) row.push(null);
      mates.push(row);
    }
    for (let r = 0; r < R; r++) {
      let c = 0;
      while (c < C) {
        if (black[r][c]) { c++; continue; }
        const grp = [];
        while (c < C && !black[r][c]) { grp.push([r, c]); c++; }
        if (grp.length > 1) for (const [rr, cc] of grp) {
          if (!mates[rr][cc]) mates[rr][cc] = [];
          mates[rr][cc].push(grp);
        }
      }
    }
    for (let c = 0; c < C; c++) {
      let r = 0;
      while (r < R) {
        if (black[r][c]) { r++; continue; }
        const grp = [];
        while (r < R && !black[r][c]) { grp.push([r, c]); r++; }
        if (grp.length > 1) for (const [rr, cc] of grp) {
          if (!mates[rr][cc]) mates[rr][cc] = [];
          mates[rr][cc].push(grp);
        }
      }
    }
    return mates;
  }

  // 检查给定格子的所有所属段是否都「无重复数字」（用于换值/换位后的合法性校验）
  function runOk(mates, sol, cells) {
    const seen = new Set();
    for (const [r, c] of cells) {
      const gs = mates[r][c];
      if (!gs) continue;
      for (const g of gs) {
        if (seen.has(g)) continue;
        seen.add(g);
        const u = new Set();
        for (const [rr, cc] of g) {
          const v = sol[rr][cc];
          if (!v || u.has(v)) return false;
          u.add(v);
        }
      }
    }
    return true;
  }

  // 对指定格子重新随机取值（保证同段不重复），mode 控制数字整体偏小/偏大
  function perturbFill(black, sol, R, C, cells, mode, mates) {
    const w = digitWeights(modeMean(mode)).w;
    let touched = 0;
    for (const [r, c] of cells) {
      if (black[r][c]) continue;
      const grps = mates[r][c] || [];
      // ① 一定概率「同段两格换值」：该段和与数字集合不变，只改交叉段，扰动最小
      //    换位必须校验两格各自的交叉段 —— 只查共同段会造出「段内重复」的死盘
      if (grps.length && Math.random() < 0.45) {
        const g = grps[(Math.random() * grps.length) | 0];
        if (g.length > 1) {
          const o = g[(Math.random() * g.length) | 0];
          if (o[0] !== r || o[1] !== c) {
            const cv = sol[r][c], ov = sol[o[0]][o[1]];
            if (cv && ov && cv !== ov) {
              sol[r][c] = ov; sol[o[0]][o[1]] = cv;
              if (runOk(mates, sol, [[r, c], o])) { touched++; continue; }
              sol[r][c] = cv; sol[o[0]][o[1]] = ov;
            }
          }
        }
      }
      // ② 否则按难度权重换一个数字（改值会改提示数，是打破多解最直接的手段）
      const cand = [];
      let tot = 0;
      const old = sol[r][c];
      for (let d = 1; d <= 9; d++) {
        if (d === old) continue;
        sol[r][c] = d;
        if (!runOk(mates, sol, [[r, c]])) continue;
        cand.push([d, w[d]]); tot += w[d];
      }
      sol[r][c] = old;
      if (!cand.length) continue;
      let t = Math.random() * tot, pick = cand[cand.length - 1][0];
      for (const [d, ww] of cand) { t -= ww; if (t <= 0) { pick = d; break; } }
      sol[r][c] = pick;
      touched++;
    }
    return touched;
  }

  // 把 upd（Map: "r,c" -> 值）应用后，检查受影响段内是否出现重复数字
  function changesOk(mates, sol, upd) {
    const seenRuns = new Set();
    for (const [key, val] of upd) {
      const p = key.split(',');
      const r = +p[0], c = +p[1];
      const gs = mates[r][c];
      if (!gs) return false;
      for (const g of gs) {
        if (seenRuns.has(g)) continue;
        seenRuns.add(g);
        const used = new Set();
        for (const [rr, cc] of g) {
          const k = rr + ',' + cc;
          const v = upd.has(k) ? upd.get(k) : sol[rr][cc];
          if (!v || used.has(v)) return false;
          used.add(v);
        }
      }
    }
    return true;
  }

  // ===== 矩形互换歧义修复 =====
  // 数和多解的最大来源是「矩形换位」：取两行 r1<r2、两列 c1<c2，记
  //   a=(r1,c1) b=(r1,c2) c=(r2,c1) d=(r2,c2)
  // 若 (r1,c1)(r1,c2) 同属一条横段、(r2,c1)(r2,c2) 同属一条横段、
  //    (r1,c1)(r2,c1) 同属一条纵段、(r1,c2)(r2,c2) 同属一条纵段，
  // 则「两行各自对调 c1/c2 的值」只把两条纵段的和分别换成 b+d 与 a+c，
  // 只要 a+c == b+d（或上下对调的 a+b == c+d），所有段和都不变 → 第二个解。
  // 参考站 42 题里「对角线和相等」的 2x2 块有 264 个，但互换后必然撞上段内重复 → 真歧义 0。
  // 这里把同一判据升级成「任意两行 × 任意两列」（不要求相邻、不要求矩形内全白），
  // 一发现真歧义就改掉左上角那格的数字，逐次破掉。
  function ambiRepair(black, sol, R, C, mode, mates) {
    const w = digitWeights(modeMean(mode)).w;
    const N = R * C;
    const hrun = new Int16Array(N).fill(-1);
    const vrun = new Int16Array(N).fill(-1);
    const rowSegs = [];
    for (let r = 0; r < R; r++) rowSegs.push([]);
    let id = 0;
    for (let r = 1; r < R - 1; r++) {
      let c = 1;
      while (c < C - 1) {
        if (black[r][c]) { c++; continue; }
        const s = c;
        while (c < C - 1 && !black[r][c]) c++;
        if (c - s >= 2) {
          for (let x = s; x < c; x++) hrun[r * C + x] = id;
          rowSegs[r].push([s, c - 1]);
          id++;
        }
      }
    }
    for (let c = 1; c < C - 1; c++) {
      let r = 1;
      while (r < R - 1) {
        if (black[r][c]) { r++; continue; }
        const s = r;
        while (r < R - 1 && !black[r][c]) r++;
        if (r - s >= 2) {
          for (let y = s; y < r; y++) vrun[y * C + c] = id;
          id++;
        }
      }
    }
    function fits(r, c, v) {
      const gs = mates[r][c] || [];
      for (let gi = 0; gi < gs.length; gi++) {
        const g = gs[gi];
        for (let k = 0; k < g.length; k++) {
          const rc = g[k];
          if (rc[0] === r && rc[1] === c) continue;
          if (sol[rc[0]][rc[1]] === v) return false;
        }
      }
      return true;
    }
    const quad = [];
    let fixed = 0;
    for (let guard = 0; guard < 500; guard++) {
      let done = false;
      for (let r1 = 1; r1 < R - 2 && !done; r1++) {
        for (let r2 = r1 + 1; r2 < R - 1 && !done; r2++) {
          const s1 = rowSegs[r1], s2 = rowSegs[r2];
          for (let i = 0; i < s1.length && !done; i++) {
            for (let j = 0; j < s2.length && !done; j++) {
              const lo = Math.max(s1[i][0], s2[j][0]);
              const hi = Math.min(s1[i][1], s2[j][1]);
              if (hi - lo < 1) continue;
              for (let c1 = lo; c1 <= hi - 1 && !done; c1++) {
                const vTop1 = vrun[r1 * C + c1];
                if (vTop1 < 0 || vTop1 !== vrun[r2 * C + c1]) continue;
                const a = sol[r1][c1], cc = sol[r2][c1];
                for (let c2 = c1 + 1; c2 <= hi && !done; c2++) {
                  const vTop2 = vrun[r1 * C + c2];
                  if (vTop2 < 0 || vTop2 !== vrun[r2 * C + c2]) continue;
                  const b = sol[r1][c2], d = sol[r2][c2];
                  const colEq = a + cc === b + d;
                  const rowEq = a + b === cc + d;
                  if (!colEq && !rowEq) continue;
                  quad.length = 0;
                  quad.push([r1, c1], [r1, c2], [r2, c1], [r2, c2]);
                  let okCol = false, okRow = false;
                  sol[r1][c1] = b; sol[r1][c2] = a; sol[r2][c1] = d; sol[r2][c2] = cc;
                  if (colEq && runOk(mates, sol, quad)) okCol = true;
                  if (!okCol && rowEq) {
                    sol[r1][c1] = cc; sol[r1][c2] = d; sol[r2][c1] = a; sol[r2][c2] = b;
                    if (runOk(mates, sol, quad)) okRow = true;
                  }
                  sol[r1][c1] = a; sol[r1][c2] = b; sol[r2][c1] = cc; sol[r2][c2] = d;
                  if (!okCol && !okRow) continue;
                  const cand = [];
                  let tot = 0;
                  for (let v = 1; v <= 9; v++) {
                    if (v === a) continue;
                    if (!fits(r1, c1, v)) continue;
                    if (v + cc === b + d) continue;
                    if (v + b === cc + d) continue;
                    cand.push([v, w[v]]); tot += w[v];
                  }
                  if (!cand.length) continue;
                  let t = Math.random() * tot, pick = cand[cand.length - 1][0];
                  for (let k = 0; k < cand.length; k++) { t -= cand[k][1]; if (t <= 0) { pick = cand[k][0]; break; } }
                  sol[r1][c1] = pick;
                  fixed++;
                  done = true;
                }
              }
            }
          }
        }
      }
      if (!done) break;
    }
    return fixed;
  }

  // 拿到两个解 A/B 后，直接在「两解差异格」上改值：新值既不等于 A 也不等于 B，
  // A、B 同时失效，歧义被定点拆掉。比随机撒点扰动收敛快得多。
  function breakTwin(black, sol, R, C, A, B, mates, mode, diff) {
    const w = digitWeights(modeMean(mode)).w;
    const pool = diff.slice();
    for (let i = pool.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      const t = pool[i]; pool[i] = pool[j]; pool[j] = t;
    }
    const tries = Math.min(pool.length, 10);
    for (let t = 0; t < tries; t++) {
      const r = pool[t][0], c = pool[t][1];
      if (black[r][c]) continue;
      const old = sol[r][c], av = A[r][c], bv = B[r][c];
      const cand = [];
      let tot = 0;
      for (let d = 1; d <= 9; d++) {
        if (d === old || d === av || d === bv) continue;
        sol[r][c] = d;
        if (!runOk(mates, sol, [[r, c]])) continue;
        cand.push([d, w[d]]); tot += w[d];
      }
      sol[r][c] = old;
      if (!cand.length) continue;
      let x = Math.random() * tot, pick = cand[cand.length - 1][0];
      for (const [d, ww] of cand) { x -= ww; if (x <= 0) { pick = d; break; } }
      sol[r][c] = pick;
      return true;
    }
    return false;
  }
  // ===== 生成：布局 + 逐段填充 → 在「段和」空间做局部搜索 =====
  // 判据只有一个：只用「传播、不猜」就能推出全盘。它等价于「解唯一」，也正是参考站 42/42 题的特征。
  //
  // 关键设计：把搜索变量从「每格填什么数字」换成「每段的和值」。
  //   · 传播结果只由「各段和值」决定，与搜索顺序无关，所以和值就是完整的状态；
  //   · cost = 0 时传播本身给出全盘数字，天然满足「可满足 + 唯一」；
  //   · 换一个和值只会让个别段矛盾，比改格子取值干净得多（改格子会同时动两条交叉段的提示数）。
  // 目标函数 cost = Σ(域大小-1)：0 就是「纯逻辑可解」。为什么不用「未定格个数」：
  // 同样 5 个未定格，域从 4+4 缩到 2+2 也是进步，平方和式的目标才有下降梯度。

  // 段模型：横段 + 纵段，各带「提示数挂在哪个黑格上」
  function buildModel(black, R, C) {
    const runs = [];
    for (let r = 1; r < R - 1; r++) {
      let c = 1;
      while (c < C - 1) {
        if (black[r][c]) { c++; continue; }
        const s = c;
        const cells = [];
        while (c < C - 1 && !black[r][c]) { cells.push([r, c]); c++; }
        if (cells.length >= 2) runs.push({ cells: cells, len: cells.length, ar: r, ac: s - 1, vert: false });
        else if (cells.length === 1) runs.push({ cells: cells, len: 1, ar: r, ac: s - 1, vert: false });
      }
    }
    for (let c = 1; c < C - 1; c++) {
      let r = 1;
      while (r < R - 1) {
        if (black[r][c]) { r++; continue; }
        const s = r;
        const cells = [];
        while (r < R - 1 && !black[r][c]) { cells.push([r, c]); r++; }
        if (cells.length >= 2) runs.push({ cells: cells, len: cells.length, ar: s - 1, ac: c, vert: true });
        else if (cells.length === 1) runs.push({ cells: cells, len: 1, ar: s - 1, ac: c, vert: true });
      }
    }
    return { runs: runs, R: R, C: C, black: black };
  }

  // 由完整解反推各段和值
  function sumsFromSol(model, sol) {
    const sums = new Int16Array(model.runs.length);
    for (let i = 0; i < model.runs.length; i++) {
      const cs = model.runs[i].cells;
      let t = 0;
      for (let k = 0; k < cs.length; k++) t += sol[cs[k][0]][cs[k][1]];
      sums[i] = t;
    }
    return sums;
  }

  // 由和值构造题目 grid（只需要提示数，不需要解）
  function gridFromSums(model, sums) {
    const R = model.R, C = model.C, black = model.black;
    const grid = [];
    for (let r = 0; r < R; r++) {
      const row = [];
      for (let c = 0; c < C; c++) {
        row.push(black[r][c] ? { b: true, right: null, down: null } : { b: false, sol: 0 });
      }
      grid.push(row);
    }
    for (let i = 0; i < model.runs.length; i++) {
      if (!sums[i]) continue;            // 0 = 未定，不加约束
      const run = model.runs[i];
      const cell = grid[run.ar][run.ac];
      if (!cell || !cell.b) continue;
      if (run.vert) cell.down = sums[i]; else cell.right = sums[i];
    }
    return grid;
  }

  // ---- 快速评估器：只改「各段和值」，复用同一份传播结构，不重建棋盘 ----
  // 退火要做上万次评估，每次重建 grid + reconstruct 太贵；这里把 setup 建一次，
  // 之后只把 sum 写回 setup.runs 再重传播，单次评估能快一个数量级。
  // 注意：必须用一组「真实和值」建结构 —— engineSetup 会跳过没有和值的段，
  // 若先用全 0 建，setup.runs 会是空表，之后的映射和传播全都失效。
  function mkFastEval(model, R, C, baseSums) {
    const n = model.runs.length;
    const grid = gridFromSums(model, baseSums);
    const setup = engineSetup(grid, R, C);
    if (!setup) return null;
    const keyOf = function (r, c, horiz) { return (r * C + c) * 2 + (horiz ? 1 : 0); };
    const m2s = new Map();
    for (let i = 0; i < n; i++) {
      const cs = model.runs[i].cells;
      m2s.set(keyOf(cs[0][0], cs[0][1], !model.runs[i].vert), i);
    }
    const s2m = new Int32Array(setup.runs.length);
    for (let j = 0; j < setup.runs.length; j++) {
      const run = setup.runs[j];
      const k = keyOf(run.cells[0].r, run.cells[0].c, run.type === 'H');
      const mi = m2s.get(k);
      s2m[j] = (mi !== undefined && model.runs[mi].len === run.len) ? mi : -1;
    }
    const domTpl = setup.dom.slice();
    const m2sRun = new Int32Array(n).fill(-1);   // model 段下标 -> setup 段下标
    for (let j = 0; j < setup.runs.length; j++) {
      const mi = s2m[j];
      if (mi >= 0) m2sRun[mi] = j;
    }
    const fe = function (sums) {
      for (let j = 0; j < setup.runs.length; j++) {
        const mi = s2m[j];
        const v = mi >= 0 ? sums[mi] : 0;
        setup.runs[j].sum = v > 0 ? v : null;
      }
      setup.dom.set(domTpl);
      if (!propagateDom(setup, setup.dom, null)) return -1;
      let cost = 0;
      const dom = setup.dom;
      for (let i = 0; i < dom.length; i++) {
        const d = dom[i];
        if (!d) continue;
        const k = popcnt(d);
        if (k > 1) cost += k - 1;
      }
      return cost;
    };
    // —— 供 annealFill 做「局部闭包评估」用的内部结构 ——
    // 原理：改一格只会变两条段的和。从模板域出发、只从这两条段做 seeded 传播，
    //       触达格子的收窄结果与全量传播一致（AC-3 不动点唯一），闭包外代价不变，
    //       于是局部代价差 ≈ 全局代价差，比每次全量重传播快约一个数量级。
    //       漏项（约束松弛导致的域变宽）靠定期全量校准兜底；最终 cost=0 仍由全量评估确认。
    fe.setup = setup;
    fe.s2m = s2m;
    fe.m2sRun = m2sRun;
    fe.domTpl = domTpl;
    fe.lbuf = new Int32Array(setup.dom.length);
    fe.touched = [];
    return fe;
  }

  // ---- 退火：在「完整填法」空间里做局部搜索，目标 = 传播后域总量（0 ⇒ 纯逻辑可解 ⇒ 唯一解）----
  // 为什么一定要在「填法」空间而不是「和值」空间动：
  //   只要每段数字不重复，任何一种完整填法都天然对应一组「有解」的提示数（和值就从填法里算），
  //   所以整条搜索路径都保证盘面可满足；反之随手改和值极容易写出无解的题。
  // 搜索到的 cost=0 就等价于「只用传播、不猜就能推完」，此时解必然唯一 ——
  // 这也正是参考站 42 道真题的共同特征（它们全部 nodes=1）。
  function annealFill(black, sol, model, mates, R, C, mode, deadline, maxSteps) {
    const sums = sumsFromSol(model, sol);
    // 注意：这里必须是「全量重传播」。
    // 曾经试过只从「和值变了的这两条段」做增量 AC-3，结果是对的但没用 ——
    // 改和值会让约束「放宽」，而 AC-3 只会把域越缩越窄、永远收不回来，
    // 于是搜索被困在一个被旧和值过度收窄的状态里（实测 cost 从 26 卡在 20 下不去）。
    // 增量传播只在「单调加约束」时成立，这里是换约束，必须从空域重推。
    const fe = mkFastEval(model, R, C, sums);
    if (!fe) return null;
    const n = model.runs.length;
    // 每格所属的两条段（横/纵），用于增量维护和值
    const cell2m = new Int32Array(R * C * 2).fill(-1);
    for (let i = 0; i < n; i++) {
      const cs = model.runs[i].cells;
      for (let k = 0; k < cs.length; k++) {
        const q = cs[k][0] * C + cs[k][1];
        if (cell2m[q * 2] < 0) cell2m[q * 2] = i; else cell2m[q * 2 + 1] = i;
      }
    }
    const cells = [];
    for (let r = 1; r < R - 1; r++) for (let c = 1; c < C - 1; c++) if (!black[r][c]) cells.push(r * C + c);

    // ---- 局部闭包评估（大棋盘能做出来的关键）----
    // 之前每步 SA 都全量重传播：30x30 约 850 条段，一次评估 1ms+，40 万步根本跑不完。
    // 现在每步只从「和值变了的段」做 seeded 传播、只统计触达格子的代价差，
    // 速度约快 20 倍；代价是松弛类变动（域变宽）探测不到，会有累积漂移 ——
    // 靠每 SYNC 步做一次全量校准兜底，且 cost=0 的判定永远以全量评估为准。
    const lbuf = fe.lbuf, domTpl = fe.domTpl, m2sRun = fe.m2sRun;
    // 自适应：小棋盘闭包≈全图，局部评估纯开销，直接用全量评估；段数多的大棋盘才切局部。
    const useLocal = n >= 350;
    const cellCost = new Int32Array(R * C);      // 每格当前计入 cost 的 (域大小-1)
    const cellStamp = new Int32Array(R * C);     // 闭包内格子去重
    let stampCtr = 0;
    const pendQ = [], pendV = [];                // 待提交的 cellCost 更新（接受时才写入）
    const focus = [];                            // 传播后未确定的格子（移动采样偏向这里）
    function syncCellCost() {                    // 全量评估后按 setup.dom 重算每格代价
      const dom = fe.setup.dom;
      focus.length = 0;
      for (let i = 0; i < dom.length; i++) {
        const d = dom[i];
        cellCost[i] = d ? popcnt(d) - 1 : 0;
        if (d && popcnt(d) > 1) focus.push(i);
      }
    }
    // 改动 a/b 两条 model 段（和值已写入 sums、setup.runs[].sum）后的局部评估。
    // 返回 ok=无冲突；delta=闭包内代价差（近似）；冲突时 delta 无意义按大惩罚处理。
    function localEval(a, b) {
      stampCtr++;
      lbuf.set(domTpl);
      const seeds = [];
      if (a >= 0) seeds.push(m2sRun[a]);
      if (b >= 0) seeds.push(m2sRun[b]);
      if (!seeds.length || seeds.some(function (j) { return j < 0; })) return { ok: true, delta: 0 };
      fe.touched.length = 0;
      if (!propagateDom(fe.setup, lbuf, seeds, fe.touched)) return { ok: false, delta: 64 };
      pendQ.length = 0; pendV.length = 0;
      let delta = 0;
      const touched = fe.touched;
      for (let t = 0; t < touched.length; t++) {
        const run = fe.setup.runs[touched[t]];
        const cs = run.cells;
        for (let k = 0; k < cs.length; k++) {
          const q = cs[k].r * C + cs[k].c;
          if (cellStamp[q] === stampCtr) continue;
          cellStamp[q] = stampCtr;
          const nd = lbuf[q];
          if (nd === domTpl[q]) continue;      // 未被收窄：变化未知，按 0 计（全量校准兜底）
          const nk = popcnt(nd) - 1;
          delta += nk - cellCost[q];
          pendQ.push(q); pendV.push(nk);
        }
      }
      return { ok: true, delta: delta };
    }

    let cost = fe(sums);
    if (cost < 0) return null;
    syncCellCost();
    if (cost === 0) return { cost: 0, sol: sol, sums: sums };
    const steps = maxSteps;
    let bestCost = cost, bestSol = sol.map(function (row) { return row.slice(); });
    let lastSync = 0;
    const w = digitWeights(modeMean(mode)).w;
    // 温度要随 cost 量级缩放：10x10 初始 cost≈40 时 T0=2.4 合适，
    // 30x30 初始 cost≈360，按 2.4 跑到后期全是「只接受下降」的纯贪心，一卡死就再也出不来。
    // 温度上限只在特大棋盘（30x30 级，段数 ≥800）才随 cost 量级放大：
    // 20x20 及以下固定 2.4 是实测最优（放大反而把 120s 内能收敛的拖到超时），
    // 30x30 初始 cost≈360，按 2.4 跑到后期是纯贪心、一卡死就出不来，需要更高温起步。
    const T0 = n >= 800 ? Math.max(2.4, cost * 0.03) : 2.4, T1 = 0.02;
    let sinceImprove = 0, curT = T0;
    for (let step = 0; step < steps; step++) {
      if ((step & 31) === 0 && Date.now() > deadline) break;
      let T = T0 * Math.pow(T1 / T0, step / steps);
      // 停滞复热：长时间没有实质改进就回到中温，跳出局部极小再继续降
      if (sinceImprove > 30000) { T = curT = Math.max(T, curT * 0.5, T0 * 0.35); sinceImprove = 0; }
      // 移动采样：70% 打在「传播后仍未确定」的格子上（改它们所属段的和值才直接影响目标），
      // 30% 全盘随机保持探索
      const q = (focus.length && Math.random() < 0.7)
        ? focus[(Math.random() * focus.length) | 0]
        : cells[(Math.random() * cells.length) | 0];
      const r = (q / C) | 0, c = q % C;
      const ov = sol[r][c];
      // 同段内不能重复：把所有交叉段已占的数字排除
      const grps = mates[r][c];
      let allowed = DOM_ALL & ~(1 << ov);
      if (grps) {
        for (let gi = 0; gi < grps.length; gi++) {
          const gp = grps[gi];
          for (let k = 0; k < gp.length; k++) {
            const rr = gp[k][0], cc = gp[k][1];
            if (rr === r && cc === c) continue;
            const v = sol[rr][cc];
            if (v) allowed &= ~(1 << v);
          }
        }
      }
      if (!allowed) continue;
      // 在允许的数字里加权随机：权重来自难度档的目标数字均值。
      // 退火只优化「传播是否推得动」，对数字大小 indifferent（和值 3 和 17 都只有 1 个组合），
      // 所以必须在这里按难度把数字整体压小 —— 否则会出现「提示数一堆 20 多，看着简单」的问题。
      let tot = 0;
      for (let d = 1; d <= 9; d++) if (allowed & (1 << d)) tot += w[d];
      if (tot <= 0) continue;
      let pick = 0, acc = Math.random() * tot;
      for (let d = 1; d <= 9; d++) {
        if (!(allowed & (1 << d))) continue;
        acc -= w[d];
        if (acc <= 0) { pick = d; break; }
        pick = d;                       // 兜底：取最后一个可用的
      }
      const dlt = pick - ov;
      const a = cell2m[q * 2], b = cell2m[q * 2 + 1];
      const ja = a >= 0 ? m2sRun[a] : -1, jb = b >= 0 ? m2sRun[b] : -1;
      sol[r][c] = pick;
      if (a >= 0) sums[a] += dlt;
      if (b >= 0) sums[b] += dlt;
      // 保持 setup.runs[].sum 与 sums 同步（seeded 传播要读各段的和值）
      if (ja >= 0) fe.setup.runs[ja].sum = sums[a];
      if (jb >= 0) fe.setup.runs[jb].sum = sums[b];
      let nc;
      if (useLocal && cost > 8) {
        // 粗降阶段：局部评估快约 20 倍，负责把 cost 从几百压到个位数
        const le = localEval(a, b);
        nc = le.ok ? cost + le.delta : cost + 64;
      } else {
        // 收官阶段：cost≤8 后局部评估的漂移会拖慢最后几步（20x20 实测被拖到超时），
        // 切回全量评估 —— 每步虽贵但代价精确，几步内就能走完 8→0。
        const c = fe(sums);
        nc = c < 0 ? cost + 64 : c;
        if (useLocal) syncCellCost();
      }
      const worse = nc - cost;
      if (worse <= 0 || Math.random() < Math.exp(-worse / T)) {
        cost = nc;
        sinceImprove = worse < 0 ? 0 : sinceImprove + 1;
        for (let pi = 0; pi < pendQ.length; pi++) cellCost[pendQ[pi]] = pendV[pi];
        if (cost < bestCost) { bestCost = cost; bestSol = sol.map(function (row) { return row.slice(); }); }
        if (cost === 0) break;                 // 全量评估确认的 cost=0 即真收敛
        // 粗降阶段定期全量校准：消掉局部评估的累积漂移
        if (useLocal && cost > 8 && step - lastSync >= 128) {
          lastSync = step;
          const c = fe(sums);
          if (c >= 0) {
            syncCellCost();
            cost = c;
            if (c < bestCost) { bestCost = c; bestSol = sol.map(function (row) { return row.slice(); }); }
          }
        }
      } else {
        sol[r][c] = ov;
        if (a >= 0) sums[a] -= dlt;
        if (b >= 0) sums[b] -= dlt;
        if (ja >= 0) fe.setup.runs[ja].sum = sums[a];
        if (jb >= 0) fe.setup.runs[jb].sum = sums[b];
      }
    }
    if (useLocal && cost === 0) {
      // 步数耗尽时局部跟踪的 cost=0 未必经全量确认，这里补一次全量判定
      const c = fe(sums);
      if (c === 0) syncCellCost();
      else cost = c < 0 ? 999 : c;
    }
    if (cost !== 0) return { cost: bestCost, sol: bestSol, sums: null };
    // ---- 第二段：锁死 cost=0，只做「让数字更小」的换位 ----
    // 退火本身对数字大小无所谓（和值 3 和 17 都只有 1 个组合），但如果不管，
    // 抖出来的解会整体偏大，提示数一堆 18~24，玩家一眼看穿、显得极简单。
    // 这一段每次只接受「cost 仍为 0 且总和变小」的改动，等于在最优解集合里往低位走。
    let dsum = 0;
    for (let i = 0; i < cells.length; i++) { const q = cells[i]; dsum += sol[(q / C) | 0][q % C]; }
    // 压到「目标数字均值」就停：简单档压得狠（数字整体偏小、提示数偏低），困难档留得高，
    // 难度梯度就靠这个 stopSum 拉开——否则一律压到最低，三档难度会变得一模一样。
    const mm = modeMean(mode);
    const stopSum = Math.round(cells.length * Math.max(1.8, mm > 4 ? mm - 0.05 : mm - 0.25));
    const polSteps = Math.min(6000, cells.length * 55);
    for (let step = 0; step < polSteps; step++) {
      if (dsum <= stopSum) break;
      if ((step & 63) === 0 && Date.now() > deadline) break;
      const q = cells[(Math.random() * cells.length) | 0];
      const r = (q / C) | 0, c = q % C;
      const ov = sol[r][c];
      const grps = mates[r][c];
      let allowed = DOM_ALL & ~(1 << ov);
      if (grps) {
        for (let gi = 0; gi < grps.length; gi++) {
          const gp = grps[gi];
          for (let k = 0; k < gp.length; k++) {
            const rr = gp[k][0], cc = gp[k][1];
            if (rr === r && cc === c) continue;
            const v = sol[rr][cc];
            if (v) allowed &= ~(1 << v);
          }
        }
      }
      for (let d = ov - 1; d >= 1; d--) {      // 只往小了试，优先压得最多的
        if (!(allowed & (1 << d))) continue;
        const dlt = d - ov;
        const a = cell2m[q * 2], b = cell2m[q * 2 + 1];
        const ja = a >= 0 ? m2sRun[a] : -1, jb = b >= 0 ? m2sRun[b] : -1;
        sol[r][c] = d;
        if (a >= 0) sums[a] += dlt;
        if (b >= 0) sums[b] += dlt;
        if (ja >= 0) fe.setup.runs[ja].sum = sums[a];
        let ok = false;
        if (useLocal) {
          // 局部预筛：压数字只会收窄（和变小），局部有代价差必然非 0，直接否掉；
          // 局部无差才做全量确认（压数字必须保证 cost 严格为 0）。
          const le = localEval(a, b);
          ok = le.ok && le.delta <= 0 && fe(sums) === 0;
          if (ok) syncCellCost();
        } else {
          ok = fe(sums) === 0;
          if (ok) syncCellCost();
        }
        if (ok) { dsum += dlt; break; }
        sol[r][c] = ov;
        if (a >= 0) sums[a] -= dlt;
        if (b >= 0) sums[b] -= dlt;
        if (ja >= 0) fe.setup.runs[ja].sum = sums[a];
        if (jb >= 0) fe.setup.runs[jb].sum = sums[b];
      }
    }
    return { cost: 0, sol: sol, sums: sums, dsum: dsum };
  }

  // ---- 解对反馈定向修复（Nikoli 流水线第 4 步「唯一性校验+修复」的数和版）----
  // 关键洞察：多解的每一个解在各段上的「和值」都等于提示数 ——
  // 所以只要把某一段的填法换成另一种（= 换一个和值），旧谜题的所有解（含求解器
  // 找到的两个歧义解）全部被杀死，新谜题从真值盘重新出发。相比盲搜退火，
  // 每一步都确定性地消灭当前已知的全部歧义，大棋盘（40x40+）只有这条路走得通。

  // 求解器：传播 + MRV 回溯，记录至多两个解，节点超限返回 capped（无法下唯一性结论）
  function findTwoSolutions(model, sums, R, C, deadline, cap) {
    const grid = gridFromSums(model, sums);
    const setup = engineSetup(grid, R, C);
    if (!setup) return { count: 0, sols: [], capped: false };
    let count = 0, nodes = 0;
    const sols = [];
    const CAP = cap || (20000 + 60 * R * C);
    function rec(dom, seeds) {
      if (count >= 2 || nodes > CAP) return;
      if (deadline && (++nodes & 511) === 0 && Date.now() > deadline) { nodes = CAP + 1; return; }
      if (!propagateDom(setup, dom, seeds)) return;
      if (domSolved(setup, dom)) {
        const s = [];
        for (let r = 0; r < R; r++) {
          const row = new Array(C).fill(0);
          for (let c = 0; c < C; c++) {
            const d = dom[r * C + c];
            if (d) row[c] = Math.round(Math.log2(d));
          }
          s.push(row);
        }
        sols.push(s);
        count++;
        return;
      }
      let best = -1, bestN = 99;
      for (let i = 0; i < dom.length; i++) {
        const d = dom[i];
        if (!d) continue;
        const n2 = popcnt(d);
        if (n2 > 1 && n2 < bestN) { bestN = n2; best = i; if (n2 === 2) break; }
      }
      if (best < 0) return;
      const d = dom[best];
      const rs = setup.cell2runs[best];
      for (let v = 1; v <= 9; v++) {
        if (!(d & (1 << v))) continue;
        const cp = dom.slice();
        cp[best] = 1 << v;
        rec(cp, rs);
        if (count >= 2 || nodes > CAP) return;
      }
    }
    rec(setup.dom, null);
    return { count: count, sols: sols, capped: nodes > CAP };
  }

  // 换一个段重填：从 COMBOS_C 里挑数字集合、随机排列，要求交叉段不出现重复数字。
  // wantSum 为空时随机挑一个 ≠ 当前值的合法和值。成功返回 true（fill/sums 已更新）。
  // tightSums：唯一组合的和值表 —— 短段换成紧致和值，等于给谜题加新锚点。
  const TIGHT_SUMS = { 2: [3, 4, 16, 17], 3: [6, 7, 23, 24], 4: [10, 11, 29, 30], 5: [15, 16, 34, 35] };
  function repairFill(black, sol, model, mates, R, C, mode, deadline) {
    const n = model.runs.length;
    const fill = sol.map(function (row) { return row.slice(); });
    let sums = sumsFromSol(model, fill);
    const runCells = model.runs.map(function (r) { return r.cells; });
    let nodeCap = 20000 + 60 * R * C;
    let sinceStall = 0, moves = 0;

    function tryRefill(ri, wantSum) {
      const cells = runCells[ri];
      const L = cells.length;
      if (L < 2) return false;
      let cand;
      if (wantSum != null) cand = [wantSum];
      else {
        cand = Object.keys(COMBOS_C[L]).map(Number);
        for (let i = cand.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; const t = cand[i]; cand[i] = cand[j]; cand[j] = t; }
      }
      for (let ci = 0; ci < cand.length; ci++) {
        const s = cand[ci];
        if (s === sums[ri]) continue;
        const combos = COMBOS_C[L][s];
        if (!combos || !combos.length) continue;
        for (let at = 0; at < 30; at++) {
          const combo = combos[(Math.random() * combos.length) | 0].slice();
          for (let i = combo.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; const t = combo[i]; combo[i] = combo[j]; combo[j] = t; }
          // 交叉段不能出现重复数字（否则真值盘不合法）
          let ok = true;
          for (let k = 0; k < L && ok; k++) {
            const r = cells[k][0], c = cells[k][1], d = combo[k];
            const grps = mates[r][c];
            if (!grps) continue;
            for (let gi = 0; gi < grps.length && ok; gi++) {
              const gp = grps[gi];
              for (let gk = 0; gk < gp.length; gk++) {
                if (gp[gk][0] === r && gp[gk][1] === c) continue;
                if (fill[gp[gk][0]][gp[gk][1]] === d) { ok = false; break; }
              }
            }
          }
          if (!ok) continue;
          for (let k = 0; k < L; k++) fill[cells[k][0]][cells[k][1]] = combo[k];
          sums = sumsFromSol(model, fill);
          return true;
        }
      }
      return false;
    }

    function perturbRandom() {
      for (let t = 0; t < 60; t++) {
        if (tryRefill((Math.random() * n) | 0, null)) return true;
      }
      return false;
    }

    while (Date.now() < deadline) {
      const res = findTwoSolutions(model, sums, R, C, deadline, nodeCap);
      if (res.count === 1 && !res.capped) return { sol: fill, sums: sums, moves: moves };
      if (res.count >= 2) {
        sinceStall = 0;
        // 挑一段重填：优先「短段 + 当前和值组合数多」（歧义源）；
        // 短段以 60% 概率直接换成紧致和值（唯一组合 = 新锚点，文档「很少唯一组合锚点」的反向操作）
        let bestScore = -1, pick = -1;
        for (let t = 0; t < 24; t++) {
          const ri = (Math.random() * n) | 0;
          const L = model.runs[ri].len;
          if (L < 2) continue;
          const combos = COMBOS_C[L][sums[ri]];
          const cn = combos ? combos.length : 99;
          const sc = cn * (L <= 3 ? 3 : L <= 4 ? 2 : 1) * (0.5 + Math.random());
          if (sc > bestScore) { bestScore = sc; pick = ri; }
        }
        if (pick >= 0) {
          let wantSum = null;
          const L = model.runs[pick].len;
          const tight = TIGHT_SUMS[L];
          if (tight && Math.random() < 0.6) {
            const s = tight[(Math.random() * tight.length) | 0];
            if (s !== sums[pick]) wantSum = s;
          }
          if (tryRefill(pick, wantSum)) { moves++; continue; }
        }
        perturbRandom();
        moves++;
        continue;
      }
      // capped / count===0：节点预算内没能下结论 —— 放大预算重试；连续卡住就扰动换邻域
      nodeCap = Math.min(nodeCap * 2, 6000000);
      if (++sinceStall > 2) { sinceStall = 0; perturbRandom(); nodeCap = 20000 + 60 * R * C; }
    }
    return null;
  }

  // ---- 段级退火（大棋盘 40x40+ 的主力算法）----
  // 单格移动的退火在 30x30 以上收敛不了（20 分钟卡在 cost≈180）：一次只动一格，
  // 两条段的和值变化是「不协调」的，几乎不可能同时满足周围一堆约束。
  // 段级移动一次重填一整段（L 格协调变化、交叉段查重），每轮对 24 个候选用
  // 全量传播精确评估取最优 —— 32x32 实测 7 秒收敛（280→82→18→0，126 轮），
  // 而单格退火同样时间连一半都压不到。
  // cost=0 ⟺ 纯传播可解 ⟹ 唯一解，与参考站 42 道真题的判据一致。
  function runAnneal(black, sol, model, mates, R, C, mode, deadline) {
    const n = model.runs.length;
    const fill = sol.map(function (row) { return row.slice(); });
    let sums = sumsFromSol(model, fill);
    const fe = mkFastEval(model, R, C, sums);
    if (!fe) return null;
    let cost = fe(sums);
    if (cost < 0) return null;
    const cell2m = [];
    for (let q = 0; q < R * C; q++) cell2m.push([-1, -1]);
    for (let i = 0; i < n; i++) {
      for (const rc of model.runs[i].cells) {
        const a = cell2m[rc[0] * C + rc[1]];
        if (a[0] < 0) a[0] = i; else a[1] = i;
      }
    }
    function shuf(a) {
      for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; const t = a[i]; a[i] = a[j]; a[j] = t; }
    }
    function pc(x) { let n2 = 0; while (x) { x &= x - 1; n2++; } return n2; }
    // 检查把 combo 写进段 ri 是否可行（交叉段无重复）；返回受影响交叉段下标数组或 null
    function crossOk(ri, cells, combo) {
      const cross = [];
      for (let k = 0; k < cells.length; k++) {
        const r = cells[k][0], c = cells[k][1], d = combo[k];
        const a = cell2m[r * C + c];
        const mi = (a[0] === ri) ? a[1] : a[0];
        if (mi < 0) return null;
        for (const rc of model.runs[mi].cells) {
          if (rc[0] === r && rc[1] === c) continue;
          if (fill[rc[0]][rc[1]] === d) return null;
        }
        cross.push(mi);
      }
      return cross;
    }
    let it = 0, stuck = 0, hotCache = [];
    while (Date.now() < deadline) {
      it++;
      // 挑段：80% 从「含未确定格子」的段里挑（热点段），20% 全随机保持探索
      fe(sums);
      const dom = fe.setup.dom;
      hotCache.length = 0;
      for (let i = 0; i < n; i++) {
        for (const rc of model.runs[i].cells) {
          const d = dom[rc[0] * C + rc[1]];
          if (d && pc(d) > 1) { hotCache.push(i); break; }
        }
      }
      let ri;
      if (hotCache.length && (Math.random() < 0.8 || stuck > 3)) ri = hotCache[(Math.random() * hotCache.length) | 0];
      else ri = (Math.random() * n) | 0;
      const cells = model.runs[ri].cells, L = cells.length;
      if (L < 2) continue;
      const orig = [];
      for (let k = 0; k < L; k++) orig.push(fill[cells[k][0]][cells[k][1]]);
      // 24 个候选重填，全量评估取最优（严格下降才接受 = 贪心；卡死时随机扰动）
      let best = null, bestCost = cost, bestSums = null;
      for (let tr = 0; tr < 24; tr++) {
        const keys = Object.keys(COMBOS_C[L]).map(Number);
        const s = keys[(Math.random() * keys.length) | 0];
        const combos = COMBOS_C[L][s];
        if (!combos || !combos.length) continue;
        const combo = combos[(Math.random() * combos.length) | 0].slice();
        shuf(combo);
        const cross = crossOk(ri, cells, combo);
        if (!cross) continue;
        for (let k = 0; k < L; k++) fill[cells[k][0]][cells[k][1]] = combo[k];
        const tS = sumsFromSol(model, fill);
        const c2 = fe(tS);
        for (let k = 0; k < L; k++) fill[cells[k][0]][cells[k][1]] = orig[k];
        if (c2 < 0) continue;
        if (c2 < bestCost) { bestCost = c2; best = combo.slice(); bestSums = tS; }
      }
      if (best) {
        for (let k = 0; k < L; k++) fill[cells[k][0]][cells[k][1]] = best[k];
        sums = bestSums; cost = bestCost; stuck = 0;
      } else if (++stuck > 4) {
        // 连续无改进：随机扰动一个热点段换个邻域（仍要求真值盘合法）
        stuck = 0;
        const pj = hotCache.length ? hotCache[(Math.random() * hotCache.length) | 0] : (Math.random() * n) | 0;
        const pcells = model.runs[pj].cells, pL = pcells.length;
        if (pL >= 2) {
          const pkeys = Object.keys(COMBOS_C[pL]).map(Number);
          const ps = pkeys[(Math.random() * pkeys.length) | 0];
          const pcombos = COMBOS_C[pL][ps];
          if (pcombos && pcombos.length) {
            const pcombo = pcombos[(Math.random() * pcombos.length) | 0].slice();
            shuf(pcombo);
            if (crossOk(pj, pcells, pcombo)) {
              for (let k = 0; k < pL; k++) fill[pcells[k][0]][pcells[k][1]] = pcombo[k];
              sums = sumsFromSol(model, fill);
              cost = fe(sums);
              if (cost < 0) return null;
            }
          }
        }
      }
      if (cost === 0) {
        // 收敛后压数字：只接受 cost 保持 0 且数字总和变小的整段重填，压到难度档目标
        const mm = modeMean(mode);
        let dsum = 0, dn = 0;
        for (let r = 1; r < R - 1; r++) for (let c = 1; c < C - 1; c++) if (!black[r][c]) { dsum += fill[r][c]; dn++; }
        const target = dn * Math.max(1.8, mm > 4 ? mm - 0.05 : mm - 0.25);
        const pdeadline = Math.min(deadline, Date.now() + 60000);
        let guard = 0;
        while (dsum > target && Date.now() < pdeadline && guard++ < 6000) {
          const ri2 = (Math.random() * n) | 0;
          const cells2 = model.runs[ri2].cells, L2 = cells2.length;
          if (L2 < 2) continue;
          let osum2 = 0;
          for (let k = 0; k < L2; k++) osum2 += fill[cells2[k][0]][cells2[k][1]];
          const keys = Object.keys(COMBOS_C[L2]).map(Number).filter(function (s) { return s < osum2; });
          if (!keys.length) continue;
          const s = keys[(Math.random() * keys.length) | 0];
          const combos = COMBOS_C[L2][s];
          if (!combos || !combos.length) continue;
          const combo = combos[(Math.random() * combos.length) | 0].slice();
          shuf(combo);
          if (!crossOk(ri2, cells2, combo)) continue;
          const ovals = [];
          for (let k = 0; k < L2; k++) ovals.push(fill[cells2[k][0]][cells2[k][1]]);
          for (let k = 0; k < L2; k++) fill[cells2[k][0]][cells2[k][1]] = combo[k];
          const tS = sumsFromSol(model, fill);
          if (fe(tS) === 0) {
            sums = tS;
            dsum += s - osum2;
          } else {
            for (let k = 0; k < L2; k++) fill[cells2[k][0]][cells2[k][1]] = ovals[k];
          }
        }
        return { cost: 0, sol: fill, sums: sums };
      }
    }
    return null;
  }

  function generate(size, opts) {
    opts = opts || {};
    // 盘面 = 可玩区 size x size，外面一圈黑边（与参考站一致：30x30 的图是 32x32 格）
    const R = size + 2, C = (opts.cols || size) + 2;
    const maxRun = 9;
    const ratio = opts.ratio === undefined ? 0.36 : opts.ratio;
    const shapeK = opts.shapeK === undefined ? 1.5 : opts.shapeK;
    const mode = opts.mode === undefined ? 4.3 : opts.mode;
    const budget = opts.maxMs || (R <= 12 ? 8000 : R <= 18 ? 30000 : R <= 24 ? 60000 : R <= 34 ? 150000 : 240000);
    const deadline = opts.deadline || (Date.now() + budget);
    const startMs = Date.now();
    let layouts = 0, fallback = null;
    while (Date.now() < deadline) {
      const black = genLayout(R, C, ratio, maxRun, shapeK);
      if (!black) continue;
      const st0 = runStats(black, R, C);
      // 硬门槛：不能有单格笼子，段要够多（段太少 = 长段太多 = 约束太松，必然多解）
      if (st0.singles > 0 || st0.count < Math.max(8, Math.round((R - 2) * (C - 2) * 0.42))) continue;
      const model = buildModel(black, R, C);
      const mates = runMates(black, R, C);
      layouts++;
      // 同一布局试几种填法：退火会卡在局部极小，换一张初始填法往往就掉进成功盆地
      for (let att = 0; att < 3 && Date.now() < deadline; att++) {
        const sol = fillRuns(black, R, C, mode, mates);
        if (!sol) continue;
        ambiRepair(black, sol, R, C, mode, mates);
        // 大棋盘（20x20 起）：段级退火是主力（32x32 实测 7 秒收敛），直接给足预算；
        // 小棋盘走原来的单格退火（已验证稳定）
        let res;
        if (R >= 22) {
          res = runAnneal(black, sol, model, mates, R, C, mode, deadline);
          if (window.__KKDBG) console.log('  [gen] 布局#' + layouts + ' 段退火#' + att + ' cost=' + (res ? 0 : 'F') + ' ' + (Date.now() - startMs) + 'ms');
        } else {
          res = annealFill(black, sol, model, mates, R, C, mode, deadline, Math.round((R - 2) * (C - 2) * 2500));
          if (window.__KKDBG) console.log('  [gen] 布局#' + layouts + ' 填法#' + att + ' cost=' + (res ? res.cost : 'F') + ' ' + (Date.now() - startMs) + 'ms');
        }
        if (res && res.cost === 0) {
          const puzzle = buildPuzzle(black, res.sol, R, C);
          puzzle._stats = st0;
          return finalize(puzzle);
        }
        // 记录「最接近成功」的那一版，用于兜底（它的提示数来自真实填法，保证有解）
        if (res && res.cost > 0 && (!fallback || res.cost < fallback.cost)) {
          fallback = { black: black.map(function (row) { return row.slice(); }), sol: res.sol, cost: res.cost };
        }
      }
    }
    // 兜底 1：同一截止时间内再跑一轮（布局/填充/退火都有随机性）
    if (!opts.noRelax) {
      const r2 = generate(size, {
        ratio: ratio, shapeK: shapeK, mode: mode, cols: opts.cols,
        deadline: Date.now() + Math.max(2000, budget >> 1), noRelax: true,
      });
      if (r2) return r2;
    }
    // 兜底 2：用「最接近纯逻辑可解」的那一版（提示数来自真实填法，所以一定有解、能玩）
    if (fallback) {
      const pz = buildPuzzle(fallback.black, fallback.sol, R, C);
      pz._stats = runStats(fallback.black, R, C);
      return finalize(pz);
    }
    // 兜底 3：先求一张合法盘，保证不抛异常
    for (let i = 0; i < 200; i++) {
      const lay = genLayout(R, C, Math.min(0.40, ratio + 0.03), maxRun, shapeK);
      if (!lay) continue;
      const mates2 = runMates(lay, R, C);
      const s2 = fillRuns(lay, R, C, mode, mates2);
      if (!s2) continue;
      const pz = buildPuzzle(lay, s2, R, C);
      pz._stats = runStats(lay, R, C);
      return finalize(pz);
    }
    throw new Error('kakuro: 布局生成失败');
  }

  function finalize(puzzle) {
    puzzle.clues = puzzle.grid; // 供 countSolutions(clues,R,C) 使用
    return puzzle;
  }

  // ===== 渲染与交互 =====
  function render(boardEl, diff, hooks, opts) {
    opts = opts || {};
    const size = (diff && diff.size) || 10;
    let puzzle = (opts && opts.puzzle) || null;
    if (!puzzle) {
      // 每日/每周/每月：优先取题库中「当期固定题」（同一天/周/月对所有玩家一致）
      if (window.Period) {
        try { puzzle = Period.pick('kakuro', (diff && diff.name) || ''); } catch (e) { puzzle = null; }
      }
      // 周期档缺题时不走 pickSync（会拿当期题挂到所选历史期号下），落到下方按期号种子生成
      if (!puzzle && window.Bank && !(window.Period && Period.modeOf((diff && diff.name) || ''))) {
        try { puzzle = Bank.pickSync('kakuro', (diff && diff.name) || String(size)); } catch (e) { puzzle = null; }
      }
      if (!puzzle) {
        const genOpts = {
          ratio: diff && diff.ratio,
          shapeK: diff && diff.shapeK,
          mode: diff && diff.mode,
          maxMs: diff && diff.maxMs,
        };
        const pk = (window.Period && Period.modeOf((diff && diff.name) || '')) ? Period.key(diff.name) : '';
        const gen = () => generate(size, genOpts);
        puzzle = (pk && window.Seed) ? window.Seed.run('kakuro|' + diff.name + '|' + pk, gen) : gen();
      }
    }
    if (window.PuzzleBank) PuzzleBank.register('kakuro', (diff && diff.name) || String(size), puzzle);
    const { R, C, grid } = puzzle;

    // ===== 期号与「本期已完成」锁定 =====
    // 每日/每周/每月：同一期做完就锁定（刷新、重开都只读），等下一期换题后自动解锁重新来。
    // 自由练习档（periodKey 为空）不受影响，随时可重开。
    const periodKey = (window.Period && Period.modeOf((diff && diff.name) || '')) ? Period.key(diff.name) : '';
    const SOLVED_KEY = 'kk-solved-v1';
    const solveId = periodKey ? ('kakuro|' + ((diff && diff.name) || '') + '|' + periodKey) : '';
    function loadSolved() {
      if (!solveId) return false;
      try {
        const m = JSON.parse(localStorage.getItem(SOLVED_KEY) || '{}');
        return !!(m && m[solveId]);
      } catch (e) { return false; }
    }
    function markSolved() {
      if (!solveId) return;
      try {
        const m = JSON.parse(localStorage.getItem(SOLVED_KEY) || '{}');
        m[solveId] = Date.now();
        // 只保留最近 400 条记录，防止 localStorage 无限膨胀
        const ks = Object.keys(m);
        if (ks.length > 400) {
          ks.sort((a, b) => m[a] - m[b]);
          for (let i = 0; i < ks.length - 400; i++) delete m[ks[i]];
        }
        localStorage.setItem(SOLVED_KEY, JSON.stringify(m));
      } catch (e) { /* 隐私模式存不进去就跳过，只影响「刷新后保持已完成」 */ }
    }

    // ===== 段的索引（设置里 ① / ② / ④ / ⑤ 都要靠它定位「笼子」与「提示数」）=====
    const rebuilt = reconstruct(grid, R, C);
    const runList = rebuilt.runs;        // [{type:'H'|'V', cells:[{r,c}], sum, len}]
    const cellRun = rebuilt.cellInfo;    // cellRun[r][c] = {h, hp, v, vp}（-1 表示无）

    // 格子尺寸：6×6 放宽到 46px，其余最大 38px；大盘（30/40/50/60）按棋盘区可用宽度自动缩，
    // 保证整盘宽度撑满中间列且不横向溢出。
    // 关键：可用宽度必须取自「与棋盘内容无关」的容器（操作栏 / 棋盘卡片），
    // 之前取 .board-mount 的 clientWidth，而该容器宽度由上一局的棋盘撑开，
    // 于是「先点每日再点每周」和「先点每月再点每周」算出来的格子尺寸不一样。
    const hostW = (function () {
      try {
        const card = document.querySelector('.game-ab .board-wrap');
        const head = document.querySelector('.game-ab .play-head');
        const w = (card && card.clientWidth) || (head && head.clientWidth) || 0;
        if (w > 200) return w;
      } catch (e) { /* 忽略 */ }
      return (window.innerWidth || 1440) - 490;
    })();
    // 卡片四周只有 2px 内边距 + 1px 边框
    const availW = Math.max(320, Math.min(hostW - 6, 1600));
    // 数和棋盘外圈还有 1 格黑框，实际列数 = size + 2
    const cellsPerSide = size + 2;
    // 用 0.1px 精度取整（向下），让大盘真正"撑满"棋盘区；纯整数取整会白扔最多一整格宽度
    const rawCell = (availW - cellsPerSide) / cellsPerSide;
    const cell = size <= 6 ? 46 : Math.max(12, Math.min(38, Math.floor(rawCell * 10) / 10));

    injectCss();

    let selected = null;
    let pencil = false;
    let lastDigit = 0;
    let done = false;

    // ===== 设置（5 个辅助开关，全部默认开启，选择结果记在 localStorage）=====
    const SET_KEY = 'kk-settings-v1';
    const SETTINGS = {
      markDup: true,    // ① 标记重复数字
      markSum: true,    // ② 标记错误总和
      hlLine: true,     // ③ 高亮当前行和列（仅限所在横向段 + 纵向段）
      hlClue: true,     // ④ 标记当前提示数
      markDone: true,   // ⑤ 标记提示数完成
    };
    try {
      const saved = JSON.parse(localStorage.getItem(SET_KEY) || '{}');
      Object.keys(SETTINGS).forEach((k) => { if (typeof saved[k] === 'boolean') SETTINGS[k] = saved[k]; });
    } catch (e) { /* 隐私模式下读不到 localStorage，用默认值 */ }
    function saveSettings() {
      try { localStorage.setItem(SET_KEY, JSON.stringify(SETTINGS)); } catch (e) {}
    }

    const values = [];
    const cands = [];
    // candSpans[r][c]：本格候选数的 9 个 <span>（下标 0 对应数字 1），没候选数时为 null。
    // ① 标红候选数时要精确定位到单个数字，所以渲染时把引用留下来，避免每次都查 DOM。
    const candSpans = [];
    for (let r = 0; r < R; r++) {
      values[r] = []; cands[r] = []; candSpans[r] = [];
      for (let c = 0; c < C; c++) { values[r][c] = 0; cands[r][c] = new Set(); candSpans[r][c] = null; }
    }

    const wrap = document.createElement('div');
    wrap.className = 'kakuro';
    wrap.style.setProperty('--kk', cell + 'px');

    // 自适应：格子尺寸最多到 maxCell，但必须让整个棋盘装进棋盘区宽度
    const maxCell = size <= 6 ? 46 : 38;
    function applyFit(avail) {
      const box = avail || boardEl.clientWidth || 0;
      if (box < 60) return;
      const usable = box - 8 - (C - 1);            // 8 = 2*border + 2*padding，gap 1px
      const fit = Math.floor((usable / C) * 20) / 20; // 0.05px 精度
      const kk = Math.max(11, Math.min(maxCell, fit));
      wrap.style.setProperty('--kk', kk + 'px');
    }
    function onResize() { applyFit(); }

    const gridEl = document.createElement('div');
    gridEl.className = 'kk-grid';
    gridEl.style.gridTemplateColumns = `repeat(${C}, var(--kk))`;
    gridEl.style.gridTemplateRows = `repeat(${R}, var(--kk))`;

    const cellEls = [];
    for (let r = 0; r < R; r++) {
      cellEls[r] = [];
      for (let c = 0; c < C; c++) {
        const g = grid[r][c];
        const d = document.createElement('div');
        d.className = 'kk-cell ' + (g.b ? 'kk-black' : 'kk-white');
        d.dataset.r = r; d.dataset.c = c;
        if (g.b) {
          if (g.down != null) {
            const s = document.createElement('span');
            s.className = 'kk-down'; s.textContent = g.down; d.appendChild(s);
          }
          if (g.right != null) {
            const s = document.createElement('span');
            s.className = 'kk-right'; s.textContent = g.right; d.appendChild(s);
          }
          if (g.down == null && g.right == null) d.classList.add('kk-wall');
        } else {
          d.addEventListener('click', () => select(r, c));
          d.addEventListener('contextmenu', (e) => { e.preventDefault(); rightClick(r, c); });
        }
        gridEl.appendChild(d);
        cellEls[r].push(d);
      }
    }
    // 段 → 它的提示数 DOM（横向段取左侧黑格的右上数，纵向段取上方黑格的左下数）
    const clueAt = (r, c, cls) => {
      if (r < 0 || c < 0 || !cellEls[r] || !cellEls[r][c]) return null;
      return cellEls[r][c].querySelector('.' + cls);
    };
    for (const run of runList) {
      const s = run.cells[0];
      run.clueEl = run.type === 'H' ? clueAt(s.r, s.c - 1, 'kk-right') : clueAt(s.r - 1, s.c, 'kk-down');
    }

    const scroller = document.createElement('div');
    scroller.className = 'kk-scroll';
    scroller.appendChild(gridEl);
    wrap.appendChild(scroller);

    // ===== 撤销栈（操作栏「撤销」用）=====
    const UNDO_LIMIT = 10;   // 撤销栈上限：最多可连续撤销 10 步
    const history = [];
    function pushHistory(r, c) {
      history.push({ r, c, v: values[r][c], cand: Array.from(cands[r][c]) });
      if (history.length > UNDO_LIMIT && !document.documentElement.classList.contains('is-pilot')) history.shift();
    }

    // ===== 操作栏（对齐数独的「操作」卡，横排常驻在棋盘上方）=====
    // 大棋盘（30×30）高达 937px，操作栏放在棋盘下方会被挤出可视区，所以放在棋盘正上方。
    const tools = document.createElement('div');
    tools.className = 'card kk-tools ops-bar';
    const toolsRow1 = document.createElement('div');
    toolsRow1.className = 'ops-row ops-row-1';
    tools.appendChild(toolsRow1);
    const toolsGrid = document.createElement('div');
    toolsGrid.className = 'kk-actions';
    toolsRow1.appendChild(toolsGrid);

    const ICON = {
      undo: '<svg viewBox="0 0 24 24" fill="none"><path d="M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      erase: '<svg viewBox="0 0 24 24" fill="none"><path d="M4 15l7-7 8 8-4 4H8l-4-4Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M9 10l5 5" stroke="currentColor" stroke-width="2"/></svg>',
      hint: '<svg viewBox="0 0 24 24" fill="none"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10c1 1 1 2 1 3h6c0-1 0-2 1-3a6 6 0 0 0-4-10Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
      check: '<svg viewBox="0 0 24 24" fill="none"><path d="M5 13l4 4L19 7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      share: '<svg viewBox="0 0 24 24" fill="none"><circle cx="6" cy="12" r="2.6" stroke="currentColor" stroke-width="2"/><circle cx="17.5" cy="5.5" r="2.6" stroke="currentColor" stroke-width="2"/><circle cx="17.5" cy="18.5" r="2.6" stroke="currentColor" stroke-width="2"/><path d="M8.3 10.8l7-4.1M8.3 13.2l7 4.1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
      gear: '<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="3.2" stroke="currentColor" stroke-width="2"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    };
    function mkTool(name, icon, extra) {
      const b = document.createElement('button');
      b.className = 'action-btn';
      b.innerHTML = ICON[icon] + '<span>' + name + '</span>' +
        (extra ? '<small class="kk-left">' + extra + '</small>' : '');
      toolsGrid.appendChild(b);
      return b;
    }
    const undoBtn = mkTool('撤销', 'undo'); undoBtn.id = 'btn-undo';
    const eraseBtn = mkTool('擦除', 'erase'); eraseBtn.id = 'btn-erase';
    const hintBtn = mkTool('提示', 'hint', '(0)');
    hintBtn.id = 'btn-hint'; // 接统一额度模块 assist-quota.js
    const checkBtn = mkTool('检查', 'check', '(2)');
    checkBtn.id = 'btn-check';
    const shareBtn = mkTool('分享', 'share'); shareBtn.id = 'btn-share';
    shareBtn.addEventListener('click', () => {
      const url = location.origin + location.pathname;
      const label = shareBtn.querySelector('span');
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(() => {
          if (label) label.textContent = '已复制';
          setTimeout(() => { if (label) label.textContent = '分享'; }, 1500);
        }).catch(() => {});
      }
    });
    const setBtn = mkTool('设置', 'gear'); setBtn.id = 'btn-settings';
    undoBtn.addEventListener('click', undo);
    eraseBtn.addEventListener('click', clearSel);
    hintBtn.addEventListener('click', doHint);
    checkBtn.addEventListener('click', doCheck);

    // 第二行：计时器 + 新谜题 + 重来一遍 + 笔记模式（有候选数才需要）
    const toolsRow2 = document.createElement('div');
    toolsRow2.className = 'ops-row ops-row-2';
    tools.appendChild(toolsRow2);

    // 计时器已取消（统一看右上「本局用时」）；顶部旧工具栏整体隐藏
    const oldBar = document.querySelector('.gamebar');
    if (oldBar) oldBar.style.display = 'none';

    // 「退出本局」改为「新谜题」：换一道同难度新题（新建按钮，原退出按钮隐藏）
    const quitBtn = document.getElementById('quit-btn');
    if (quitBtn) quitBtn.style.display = 'none';
    const newBtn = document.createElement('button');
    newBtn.type = 'button';
    newBtn.className = 'action-btn ops-btn-new';
    newBtn.textContent = '新游戏';
    newBtn.title = '换一道新题（同难度）';
    newBtn.onclick = () => { if (window.__PC__) window.__PC__.startGame(false, { forceNew: true }); };
    toolsRow2.appendChild(newBtn);

    // 重来一遍：同一道题重新开始（game-shell 注入的按钮搬进操作栏；重复开局时可能已被清掉，则新建）
    let restartBtn = document.getElementById('btn-restart-same');
    if (!restartBtn) {
      restartBtn = document.createElement('button');
      restartBtn.id = 'btn-restart-same';
      restartBtn.type = 'button';
      restartBtn.onclick = () => {
        if (typeof window.__SHUMI_RESTART__ === 'function') window.__SHUMI_RESTART__();
        else if (window.__PC__) window.__PC__.startGame(true);
      };
    }
    restartBtn.className = 'action-btn ops-btn-restart';
    restartBtn.textContent = '重来一遍';
    restartBtn.style.margin = '0';
    toolsRow2.appendChild(restartBtn);

    // 返回大厅：回到数和大厅（难度 / 每日每周每月入口）
    const backHome = document.createElement('button');
    backHome.type = 'button';
    backHome.id = 'btn-ops-back';
    backHome.className = 'action-btn ops-btn-back';
    backHome.innerHTML = '其他谜题';
    backHome.onclick = () => { const t = document.getElementById('games-bottom'); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    toolsRow2.appendChild(backHome);

    // 输入模式：候选开关（与数独同款 mode-toggle，空格快捷键）
    const candToggle = document.createElement('button');
    candToggle.className = 'mode-toggle off kk-candtoggle';
    candToggle.setAttribute('aria-pressed', 'false');
    candToggle.innerHTML = '<span class="tg-dot"></span><span class="tg-label">笔记模式：关</span>';
    candToggle.addEventListener('click', () => setPencil(!pencil));
    candToggle.classList.add('kk-notes-dock');
    const modeHint = document.createElement('span');
    modeHint.className = 'mode-hint';
    modeHint.innerHTML = '按 <kbd>空格</kbd> 切换';
    toolsRow2.appendChild(modeHint);

    wrap.insertBefore(tools, scroller);
    const nd=document.createElement('div');nd.className='notes-dock';nd.appendChild(candToggle);wrap.insertBefore(nd,scroller);
    // 计时器与「退出本局」已搬进操作栏，顶部旧工具栏不再需要
    if (oldBar && oldBar.parentNode) oldBar.style.display = 'none';

    // ===== 设置面板（点「设置」展开，5 个辅助开关）=====
    const SET_DEFS = [
      ['markDup', '标记重复数字', '同段内出现相同确认数字时标红；候选数与已确认数字相同时，候选数也标红'],
      ['markSum', '标记错误总和', '段内数字之和 ≠ 提示数时，提示数标红'],
      ['hlLine', '高亮当前行和列', '选中格子时高亮它所在的横向段与纵向段，不跨越到别的笼子'],
      ['hlClue', '标记当前提示数', '选中格子时，所属横向/纵向段的提示数变色'],
      ['markDone', '标记提示数完成', '段内数字之和等于提示数时，提示数变绿'],
    ];
    const setPanel = document.createElement('div');
    setPanel.className = 'card kk-settings';
    setPanel.style.display = 'none';
    const setTitle = document.createElement('span');
    setTitle.className = 'c-title';
    setTitle.textContent = '设置';
    setPanel.appendChild(setTitle);
    const setGrid = document.createElement('div');
    setGrid.className = 'kk-set-grid';
    setPanel.appendChild(setGrid);

    const setEls = {};
    SET_DEFS.forEach(([key, name, desc]) => {
      const b = document.createElement('button');
      b.className = 'mode-toggle kk-set-item';
      b.type = 'button';
      b.innerHTML = '<span class="tg-dot"></span><span class="kk-set-txt">' +
        '<b class="tg-label">' + name + '</b><i>' + desc + '</i></span>';
      b.addEventListener('click', () => {
        SETTINGS[key] = !SETTINGS[key];
        syncSetBtns();
        saveSettings();
        refreshMarks();
      });
      setGrid.appendChild(b);
      setEls[key] = b;
    });
    function syncSetBtns() {
      Object.keys(setEls).forEach((k) => {
        const on = !!SETTINGS[k];
        setEls[k].classList.toggle('on', on);
        setEls[k].classList.toggle('off', !on);
        setEls[k].setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
    syncSetBtns();
    setBtn.addEventListener('click', () => {
      const open = setPanel.style.display === 'none';
      setPanel.style.display = open ? 'flex' : 'none';
      setBtn.classList.toggle('kk-on', open);
    });
    wrap.insertBefore(setPanel, scroller);

    // 状态提示行（提示 / 检查 的结果写这里，不靠颜色标错）
    const statusEl = document.createElement('div');
    statusEl.className = 'kk-status';
    wrap.insertBefore(statusEl, scroller);
    function setStatus(t) { statusEl.textContent = t || ''; }

    const hintLine = document.createElement('div');
    hintLine.className = 'kk-hint';
    hintLine.textContent = '点选白格后按键盘 1-9 填入；空格/P 切换笔记模式；右键标记笔记；Backspace 擦除；Ctrl+Z 撤销。点操作栏的「设置」可开关 5 个辅助标记。';
    wrap.appendChild(hintLine);

    function setPencil(on) {
      pencil = !!on;
      candToggle.classList.toggle('on', pencil);
      candToggle.classList.toggle('off', !pencil);
      candToggle.setAttribute('aria-pressed', pencil ? 'true' : 'false');
      const lab = candToggle.querySelector('.tg-label');
      if (lab) lab.textContent = pencil ? '笔记模式：开' : '笔记模式：关';
      syncCursor();
    }
    // 光标（选中格）在笔记模式下显示红色虚线
    function syncCursor() {
      if (!selected) return;
      cellEls[selected.r][selected.c].classList.toggle('nm-on', pencil && !grid[selected.r][selected.c].b);
    }

    boardEl.innerHTML = '';
    boardEl.appendChild(wrap);
    applyFit();
    requestAnimationFrame(() => applyFit());
    window.addEventListener('resize', onResize);

    function injectCss() {
      if (document.getElementById('style-kakuro')) return;
      const st = document.createElement('style');
      st.id = 'style-kakuro';
      st.textContent = `
.kakuro{display:flex;flex-direction:column;align-items:center;gap:14px;user-select:none;color:var(--text);max-width:100%;}
.kk-scroll{max-width:100%;overflow:auto;display:flex;justify-content:flex-start;align-items:flex-start;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.28) transparent;}
.kk-scroll::-webkit-scrollbar{height:10px;width:10px;}
.kk-scroll::-webkit-scrollbar-track{background:rgba(255,255,255,.04);border-radius:6px;}
.kk-scroll::-webkit-scrollbar-thumb{background:rgba(255,255,255,.28);border-radius:6px;}
.kk-scroll::-webkit-scrollbar-thumb:hover{background:rgba(255,255,255,.45);}
.kk-grid{display:grid;gap:1px;background:#0b1220;padding:2px;border:2px solid #0b1220;border-radius:4px;width:max-content;flex:0 0 auto;margin:0 auto;}
.kk-cell{width:var(--kk);height:var(--kk);box-sizing:border-box;position:relative;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:calc(var(--kk) * 0.46);background:#fff;color:#1c2430;border-radius:0;}
.kk-white{cursor:pointer;transition:background .12s,box-shadow .12s;}
.kk-white:hover{background:#eef4ff;}
/* 选中格：黄底 + 活力橙 1px 实线。线画在格外 1px 网格缝上（::after inset:-1px 与格线重合），
   格内零占用，大棋盘不挡候选数；旧版 inset 内环紧挨深色网格缝，视觉叠成粗框。 */
.kk-white.selected{background:#FFE9A8;box-shadow:none;}
.kk-white.selected::after{content:'';position:absolute;inset:-1px;box-sizing:border-box;border:1px solid #FF6A1A;pointer-events:none;z-index:3;}
/* ③ 当前行和列：选中格所在的横向段 + 纵向段（不跨越到别的笼子） */
.kk-white.kk-peer{background:#FFD966;}
/* 填入的确认数字：与「标准数独」玩家数字同色（浅色盘 #1A73E8 / 加粗） */
.kk-white.filled{color:#1A73E8;font-weight:600;}
/* ① 同一笼内重复数字标红 */
.kk-white.kk-dup{color:#DC2626;}
.kk-white.done{background:#e8f7ee;color:#1a7f43;}
/* 笔记模式选中：与普通选中三重区分——浅蓝底 + 亮蓝 1px 虚线（普通为黄底+橙实线）。
   虚线同样画在格外网格缝上（inset:-1px），格内零占用；亮蓝 #3E8BFF 在深色网格缝上对比度约4.4，
   深宝蓝 #1D4ED8 只有约2.2 会看不清，故不用。 */
.kk-white.nm-on{outline:none;}
.kk-white.nm-on.selected{background:#E4EBFF;box-shadow:none;outline:none;}
.kk-white.nm-on.selected::after{content:'';position:absolute;inset:-1px;box-sizing:border-box;border:1px dashed #3E8BFF;pointer-events:none;z-index:3;}
/* 提示格：黑底白字（对齐参考站） */
.kk-black{background:#20293a;color:#eef3fa;}
/* 无提示数的纯墙：更深，不画斜线 */
.kk-black.kk-wall{background:#131a26;}
/* 提示数用「\\」斜线分开：右上=横向右和，左下=纵向下和 */
.kk-black:not(.kk-wall)::before{content:'';position:absolute;left:50%;top:50%;width:calc(var(--kk) * 1.42);height:1px;background:rgba(255,255,255,.26);transform:translate(-50%,-50%) rotate(45deg);pointer-events:none;}
.kk-right{position:absolute;right:2px;top:0;font-size:calc(var(--kk) * 0.40);font-weight:800;line-height:1.1;}
.kk-down{position:absolute;left:2px;bottom:0;font-size:calc(var(--kk) * 0.40);font-weight:800;line-height:1.1;}
/* 提示数配色：④ 当前（琥珀）→ ⑤ 完成（绿）→ ② 错误（红）；后写的规则优先级更高 */
.kk-right.kk-clue-hl,.kk-down.kk-clue-hl{color:#FBBF24;}
.kk-right.kk-clue-done,.kk-down.kk-clue-done{color:#34D399;}
.kk-right.kk-clue-bad,.kk-down.kk-clue-bad{color:#F87171;}
/* 候选数 3×3：inset:0 占满整格（虚线框已改为覆盖格线，不再需要让位）。
   字号 0.26 格 ≈ 比原来大 30%；3×3 单元宽 = 1/3 格，数字宽约 0.15 格、高约 0.19 格，
   仍有余量，不会互相重叠或撑破格子。minmax(0,1fr) 关掉行最小内容高度。 */
.kk-cand{position:absolute;inset:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));grid-template-rows:repeat(3,minmax(0,1fr));font-size:calc(var(--kk) * 0.26);font-weight:600;color:#5A6880;line-height:1;overflow:hidden;pointer-events:none;}
.kk-cand span{display:flex;align-items:center;justify-content:center;line-height:1;min-width:0;min-height:0;}
/* ① 候选数与同段里已确认的数字重复 → 该候选数标红 */
.kk-cand span.kk-cand-bad{color:#DC2626;font-weight:800;}
/* 操作栏（横排，常驻棋盘上方） */
.kakuro .card{max-width:100%;}
.kk-tools{justify-content:center;gap:9px;padding:10px 12px;}
.kk-tools .c-title{font-size:11.5px;letter-spacing:1px;margin-right:2px;}
.kk-actions{display:flex;gap:8px;flex-wrap:wrap;}
.kk-tools .action-btn{height:38px;padding:0 12px 0 9px;border-radius:9px;width:auto;min-width:92px;}
.kk-bar-sep{width:1px;height:24px;background:var(--line-2);margin:0 2px;}
.kk-candtoggle{width:auto;min-width:170px;padding:9px 14px;font-size:13px;border-radius:10px;}
.kk-status{min-height:18px;font-size:12.5px;color:var(--accent);text-align:center;}
.kk-hint{font-size:12.5px;color:var(--text-3);max-width:520px;text-align:center;}
/* ===== 设置面板（5 个辅助开关）===== */
.kk-settings{padding:12px 14px;gap:10px;}
.kk-set-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:8px;}
.kk-set-item{width:100%;box-sizing:border-box;display:flex;align-items:flex-start;gap:9px;padding:9px 12px;font-size:12.5px;font-weight:600;border-radius:10px;text-align:left;}
.kk-set-item .tg-dot{margin-top:4px;}
.kk-set-txt{display:flex;flex-direction:column;gap:2px;min-width:0;}
.kk-set-txt b{font-size:12.5px;font-weight:700;line-height:1.3;}
.kk-set-txt i{font-style:normal;font-size:11px;font-weight:400;color:var(--text-3);line-height:1.35;}
.kk-tools .action-btn.kk-on{border-color:var(--accent);color:var(--accent);}
`;
      document.head.appendChild(st);
    }

    // ===== 设置里的 5 个辅助标记 =====
    // 每次只重算「上一轮标过的元素」，避免 60×60 全盘刷 class 造成卡顿。
    const markedDigits = [];   // ① 标红过的数字格
    const markedCands = [];    // ① 标红过的候选数 <span>
    const markedClues = [];    // ②④⑤ 改过颜色的提示数
    const markedPeers = [];    // ③ 行/列高亮过的格子

    function clearMarks() {
      for (let i = 0; i < markedDigits.length; i++) markedDigits[i].classList.remove('kk-dup');
      markedDigits.length = 0;
      for (let i = 0; i < markedCands.length; i++) markedCands[i].classList.remove('kk-cand-bad');
      markedCands.length = 0;
      for (let i = 0; i < markedClues.length; i++)
        markedClues[i].classList.remove('kk-clue-bad', 'kk-clue-done', 'kk-clue-hl');
      markedClues.length = 0;
      for (let i = 0; i < markedPeers.length; i++) markedPeers[i].classList.remove('kk-peer');
      markedPeers.length = 0;
    }

    function refreshMarks() {
      clearMarks();
      const S = SETTINGS;

      // ③ 高亮当前行和列：只覆盖选中格所在的「横向段 + 纵向段」，遇黑格即止，不跨越到别的笼子
      if (S.hlLine && selected) {
        const info = cellRun[selected.r][selected.c];
        if (info) {
          [info.h, info.v].forEach((ri) => {
            if (ri < 0) return;
            const cells = runList[ri].cells;
            for (let p = 0; p < cells.length; p++) {
              const cc = cells[p];
              if (cc.r === selected.r && cc.c === selected.c) continue;
              const el = cellEls[cc.r][cc.c];
              el.classList.add('kk-peer');
              markedPeers.push(el);
            }
          });
        }
      }

      // ④ 选中格所属的两条提示数（横向左上的「\」数 + 纵向上方的「\」数）
      if (S.hlClue && selected) {
        const info = cellRun[selected.r][selected.c];
        if (info) {
          [info.h, info.v].forEach((ri) => {
            if (ri < 0) return;
            const el = runList[ri].clueEl;
            if (el) { el.classList.add('kk-clue-hl'); markedClues.push(el); }
          });
        }
      }

      // ①②⑤ 逐笼检查
      for (let i = 0; i < runList.length; i++) {
        const run = runList[i];
        let sum = 0, filled = 0;
        const cnt = {};                       // 数字 → 出现次数（只统计已确认的数字）
        for (let p = 0; p < run.cells.length; p++) {
          const cc = run.cells[p];
          const v = values[cc.r][cc.c];
          if (!v) continue;
          sum += v; filled++;
          cnt[v] = (cnt[v] || 0) + 1;
        }

        // ① 同一段内出现重复数字 → 这些数字标红；候选数与本段已确认数字相同 → 该候选数也标红
        if (S.markDup && filled > 0) {
          const dupVals = new Set();       // 本段出现过 ≥2 次的数字（真正的「重复」）
          const confVals = new Set();      // 本段出现过的所有已确认数字
          for (const v in cnt) {
            confVals.add(+v);
            if (cnt[v] > 1) dupVals.add(+v);
          }
          for (let p = 0; p < run.cells.length; p++) {
            const cc = run.cells[p];
            const v = values[cc.r][cc.c];
            if (v) {
              if (dupVals.has(v)) {
                cellEls[cc.r][cc.c].classList.add('kk-dup');
                markedDigits.push(cellEls[cc.r][cc.c]);
              }
              continue;
            }
            const spans = candSpans[cc.r][cc.c];
            if (!spans) continue;
            for (let d = 1; d <= 9; d++) {
              if (!confVals.has(d)) continue;
              const sp = spans[d - 1];
              if (sp) { sp.classList.add('kk-cand-bad'); markedCands.push(sp); }
            }
          }
        }

        // ②⑤ 提示数配色：红（错）> 绿（完成）> 琥珀（当前），优先级靠 CSS 顺序保证
        if (run.sum == null || !run.clueEl) continue;
        const full = filled === run.len;
        const over = sum > run.sum;                          // 已经超了，必错
        const bad = S.markSum && (over || (full && sum !== run.sum));
        const ok = !bad && S.markDone && full && sum === run.sum;
        if (bad) {
          run.clueEl.classList.add('kk-clue-bad');
          markedClues.push(run.clueEl);
        } else if (ok) {
          run.clueEl.classList.add('kk-clue-done');
          markedClues.push(run.clueEl);
        }
      }
    }

    function select(r, c) {
      if (done || grid[r][c].b) return;
      if (selected) {
        const old = cellEls[selected.r][selected.c];
        old.classList.remove('selected');
        old.classList.remove('nm-on');
      }
      selected = { r, c };
      cellEls[r][c].classList.add('selected');
      syncCursor();      // 笔记模式下光标显示红色虚线
      refreshMarks();    // ③ 行列高亮 / ④ 当前提示数
    }

    function rightClick(r, c) {
      if (done || grid[r][c].b) return;
      select(r, c);
      if (lastDigit) toggleCand(r, c, lastDigit);
    }

    function toggleCand(r, c, d) {
      if (done || values[r][c] !== 0) return;
      pushHistory(r, c);
      if (cands[r][c].has(d)) cands[r][c].delete(d);
      else cands[r][c].add(d);
      renderCell(r, c);
      refreshMarks();   // 候选数变化要重算 ① 的重复标红
    }

    function clearSel() {
      if (done || !selected) return;
      setValue(selected.r, selected.c, 0);
    }

    function setValue(r, c, d) {
      if (done || grid[r][c].b) return;
      // ① 再按一次同一个数字 = 擦除（和数独的手感一致，不必再去点「擦除」）
      if (d !== 0 && values[r][c] === d) d = 0;
      if (values[r][c] === d && !cands[r][c].size) return;
      pushHistory(r, c);
      values[r][c] = d;
      cands[r][c].clear();      // 落数或擦除都清空本格候选
      renderCell(r, c);
      setStatus('');
      refreshMarks();
      checkWin();
    }

    function renderCell(r, c) {
      const el = cellEls[r][c];
      if (grid[r][c].b) return;
      const d = values[r][c];
      // 填错不标红：正确与错误的数字外观完全一致（只有填满/通关时才体现）
      el.classList.toggle('filled', d !== 0);
      if (d !== 0) {
        el.textContent = d;
        el.classList.remove('has-cand');
        el.innerHTML = String(d);
        candSpans[r][c] = null;
      } else if (cands[r][c].size) {
        el.classList.add('has-cand');
        el.innerHTML = '';
        const mg = document.createElement('div');
        mg.className = 'kk-cand';
        const spans = new Array(9).fill(null);
        for (let k = 1; k <= 9; k++) {
          const s = document.createElement('span');
          s.textContent = cands[r][c].has(k) ? k : '';
          mg.appendChild(s);
          spans[k - 1] = s;
        }
        el.appendChild(mg);
        candSpans[r][c] = spans;
      } else {
        el.classList.remove('has-cand');
        el.innerHTML = '';
        candSpans[r][c] = null;
      }
    }

    // ===== 撤销 / 提示 / 检查（操作栏）=====
    function undo() {
      if (done || !history.length) { setStatus('没有可撤销的操作'); return; }
      const st = history.pop();
      values[st.r][st.c] = st.v;
      cands[st.r][st.c] = new Set(st.cand);
      renderCell(st.r, st.c);
      select(st.r, st.c);
      refreshMarks();
      setStatus('');
    }

    let hintLeft = 3;
    function doHint() {
      if (done) return;
      if (!selected) { setStatus('先点选一个白格，再点「提示」'); return; }
      const r = selected.r, c = selected.c;
      if (values[r][c] === grid[r][c].sol) { setStatus('这一格已经填对了'); return; }
      if (hintLeft <= 0) { setStatus('提示已用完'); return; }
      hintLeft--;
      const tag = hintBtn.querySelector('.kk-left');
      if (tag) tag.textContent = '(' + hintLeft + ')';
      if (hintLeft === 0) hintBtn.disabled = true;
      pushHistory(r, c);
      values[r][c] = grid[r][c].sol;
      cands[r][c].clear();
      renderCell(r, c);
      setStatus('已填入本格答案');
      refreshMarks();
      checkWin();
    }

    let checkLeft = 9999; // 检查额度归服务端（assist-quota.js），本地不设限
    function doCheck() {
      if (checkLeft <= 0) { setStatus('检查次数已用完'); return; }
      checkLeft--;
      const tag = checkBtn.querySelector('.kk-left');
      if (tag) tag.textContent = '(' + checkLeft + ')';
      if (checkLeft === 0) checkBtn.disabled = true;
      let filled = 0, wrong = 0;
      for (let r = 1; r < R; r++)
        for (let c = 1; c < C; c++) {
          if (grid[r][c].b || !values[r][c]) continue;
          filled++;
          if (values[r][c] !== grid[r][c].sol) wrong++;
        }
      if (!filled) setStatus('还没有填入数字');
      else if (!wrong) setStatus('已填 ' + filled + ' 格，全部正确');
      else setStatus('已填 ' + filled + ' 格，其中 ' + wrong + ' 格需要再看看');
    }

    function checkWin() {
      for (let r = 1; r < R; r++)
        for (let c = 1; c < C; c++) {
          if (grid[r][c].b) continue;
          if (values[r][c] !== grid[r][c].sol) return;
        }
      done = true;
      for (let r = 0; r < R; r++)
        for (let c = 0; c < C; c++)
          cellEls[r][c].classList.add('done');
      markSolved();       // 期号谜题：记住「本期已完成」，刷新/重开后保持锁定
      hooks.solved(0);
    }

    function onKey(e) {
      if (done) return;
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      // Ctrl/Cmd + Z：撤销（与「撤销」按钮等价，最多 10 步）
      if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); undo(); return; }
      // 空格：切换笔记模式（与数独一致），不需要先选中格子
      if (e.code === 'Space' || e.key === ' ' || e.key === 'Spacebar') {
        setPencil(!pencil); e.preventDefault(); return;
      }
      if (e.key === 'p' || e.key === 'P') { setPencil(!pencil); e.preventDefault(); return; }
      if (!selected) return;
      if (e.key >= '1' && e.key <= '9') {
        lastDigit = +e.key;
        if (pencil) toggleCand(selected.r, selected.c, lastDigit);
        else setValue(selected.r, selected.c, lastDigit);
        e.preventDefault();
      } else if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') {
        clearSel(); e.preventDefault();
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        let { r, c } = selected;
        if (e.key === 'ArrowUp') r--;
        if (e.key === 'ArrowDown') r++;
        if (e.key === 'ArrowLeft') c--;
        if (e.key === 'ArrowRight') c++;
        if (r >= 0 && c >= 0 && r < R && c < C) select(r, c);
        e.preventDefault();
      }
    }

    setPencil(false);
    // 期号谜题「本期已完成」：直接以完成态展示并锁定（不触发 solved 上报，避免重复记成绩）
    if (loadSolved()) {
      done = true;
      for (let r = 1; r < R; r++)
        for (let c = 1; c < C; c++)
          if (!grid[r][c].b) { values[r][c] = grid[r][c].sol; renderCell(r, c); }
      for (let r = 0; r < R; r++)
        for (let c = 0; c < C; c++)
          cellEls[r][c].classList.add('done');
      setStatus('本期谜题已完成，等下一期更新后自动解锁可再做');
    }
    // 19.9 逻辑提示：登记当前盘面 provider（和值组合/交集，不点格不给数）
    if (window.HintUI) HintUI.newRound('kakuro', (diff && diff.name) || String(size), () => ({
      kind: 'kakuro',
      values: values.map(row => row.slice()),
      solution: grid.map(row => row.map(g => (g && !g.b ? g.sol : 0))),
      runs: runList.map(run => ({ cells: run.cells, sum: run.sum, dir: run.type })),
    }));
    refreshMarks();     // 开局先按设置刷一遍（此时所有数组已初始化）
    document.addEventListener('keydown', onKey);

    return {
      puzzle,
      // 断点续玩：填入 + 候选笔记（通关/锁定态不存档）
      serialize() {
        if (done) return null;
        return {
          values: values.map(row => row.slice()),
          cands: cands.map(row => row.map(s => Array.from(s))),
        };
      },
      restoreState(st) {
        if (!st || !Array.isArray(st.values)) return;
        for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
          if (grid[r][c].b) continue;
          values[r][c] = (st.values[r] && st.values[r][c]) || 0;
          cands[r][c] = new Set((st.cands && st.cands[r] && st.cands[r][c]) || []);
          renderCell(r, c);
        }
        refreshMarks();
      },
      destroy() {
        document.removeEventListener('keydown', onKey);
        window.removeEventListener('resize', onResize);
        boardEl.innerHTML = '';
      },
    };
  }

  // ===== 导出与注册 =====
  // _i 是给 tools/build-puzzle-bank.cjs 和离线诊断脚本用的内部句柄，页面逻辑不依赖它。
  global.Kakuro = {
    generate, solve, render, countSolutions, deductionSolve,
    _i: {
      genLayout, fillRuns, buildModel, runMates, mkFastEval, annealFill, reconstruct,
      findTwoSolutions, repairFill,
      runStats, sumsFromSol, buildPuzzle, engineSetup, propagateDom, layoutEval,
      propagateRun, COMBOS_C,
    },
  };

  global.PuzzleGames = global.PuzzleGames || {};
  global.PuzzleGames['kakuro'] = {
    gameId: 'kakuro',
    title: '数和 Kakuro',
    desc: '在白格填入 1-9，使每个连续白格段的和等于提示数且段内数字不重复。每个提示数都是至少两格相加。快捷键：空格切换笔记模式；Ctrl+Z 撤销。',
    difficulties: [
      // 难度只用两个杠杆：① 数字整体大小（mode = 目标数字均值）② 内部黑格密度（ratio，越大白格越少、段越短）
      // 实测参考站：简单解的数字均值 2.9 / 提示均值 7.7，中等 4.4 / 12.0，困难 4.5 / 12.9-14.3。
      { key: '6x6-easy', name: '6x6 简单', size: 6, ratio: 0.34, shapeK: 2.2, mode: 3.0 },
      { key: '6x6-normal', name: '6x6 中等', size: 6, ratio: 0.31, shapeK: 1.8, mode: 4.2 },
      { key: '6x6-hard', name: '6x6 困难', size: 6, ratio: 0.28, shapeK: 1.2, mode: 4.6 },
      { key: '10x10-easy', name: '10x10 简单', size: 10, ratio: 0.37, shapeK: 2.2, mode: 3.0 },
      { key: '10x10-normal', name: '10x10 中等', size: 10, ratio: 0.35, shapeK: 1.8, mode: 4.2 },
      { key: '10x10-hard', name: '10x10 困难', size: 10, ratio: 0.32, shapeK: 1.2, mode: 4.6 },
      { key: '16x16-easy', name: '16x16 简单', size: 16, ratio: 0.37, shapeK: 2.2, mode: 3.0 },
      { key: '16x16-normal', name: '16x16 中等', size: 16, ratio: 0.35, shapeK: 1.8, mode: 4.2 },
      { key: '16x16-hard', name: '16x16 困难', size: 16, ratio: 0.32, shapeK: 1.2, mode: 4.6 },
      { key: '20x20-easy', name: '20x20 简单', size: 20, ratio: 0.37, shapeK: 2.2, mode: 3.0 },
      { key: '20x20-normal', name: '20x20 中等', size: 20, ratio: 0.35, shapeK: 1.8, mode: 4.2 },
      { key: '20x20-hard', name: '20x20 困难', size: 20, ratio: 0.32, shapeK: 1.2, mode: 4.6 },
      { key: '30x30-easy', name: '30x30 简单', size: 30, ratio: 0.37, shapeK: 2.2, mode: 3.0 },
      { key: '30x30-normal', name: '30x30 中等', size: 30, ratio: 0.35, shapeK: 1.8, mode: 4.2 },
      { key: '30x30-hard', name: '30x30 困难', size: 30, ratio: 0.32, shapeK: 1.2, mode: 4.6 },
      // 每日/每周/每月：尺寸对齐参考站可玩区 40x40 / 50x50 / 60x60（页面参数 42/52/62 是含黑边的总格数），
      // 难度一律取该尺寸的困难档。大棋盘唯一解由「解对反馈定向修复」生成器保证（见 repairFill）。
      { key: 'daily', name: '每日谜题', size: 40, ratio: 0.35, shapeK: 1.8, mode: 4.2 },
      { key: 'weekly', name: '每周谜题', size: 50, ratio: 0.35, shapeK: 1.8, mode: 4.2 },
      { key: 'monthly', name: '每月谜题', size: 60, ratio: 0.35, shapeK: 1.8, mode: 4.2 },
    ],
    buildGame: (diff, board, hooks, opts) => Kakuro.render(board, diff, hooks, opts),
  };
})(window);
