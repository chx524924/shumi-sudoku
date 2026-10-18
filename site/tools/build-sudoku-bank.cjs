/* 生成数独周/月题库：每周 1 个 12宫(12×12)、每月 1 个 16宫(16×16)。
 * 仅「每周 / 每月」入库；每日不入库（即时生成、偏难）。
 * 用法：node tools/build-sudoku-bank.cjs   （可选 --force 覆盖本周/本月）
 *
 * 配置表 GAME_CONFIGS：每个游戏给出 weekly / monthly 各自的引擎 config。
 *   - 标准数独已就绪；变形数独（杀手笼/VX/锯齿/金字塔/窗口/对角线等）的 12宫/16宫
 *     区域与笼定义在任务 #50 中逐步补充，补完后此处自动纳入生成。
 */
const path = require('path');
const makeEngine = require('../js/sudoku-core.js');
const Bank = require('../js/sudoku-bank.js');

const force = process.argv.includes('--force');

// ===== 游戏配置表（12宫=12×12 4×3宫；16宫=16×16 4×4宫）=====
// 每项为 { weekly: engineCfg, monthly: engineCfg }
// engineCfg: { N, boxRows, boxCols, extraGroups?, negative?, cages? }
const GAME_CONFIGS = {
  standard: {
    weekly:  { N: 12, boxRows: 3, boxCols: 4, holes: 70, minGivens: 16 },
    monthly: { N: 16, boxRows: 4, boxCols: 4, holes: 110, minGivens: 20 },
  },
  // 变形数独示例（任务#50 补充完整规则后解注释）：
  // killer: {
  //   weekly:  { N: 12, boxRows: 3, boxCols: 4, cages: KILLER_CAGES_12, holes: 80, minGivens: 18 },
  //   monthly: { N: 16, boxRows: 4, boxCols: 4, cages: KILLER_CAGES_16, holes: 120, minGivens: 24 },
  // },
};

function genOne(gameId, mode, cfg) {
  const e = makeEngine({ N: cfg.N, boxRows: cfg.boxRows, boxCols: cfg.boxCols, extraGroups: cfg.extraGroups, negative: cfg.negative, cages: cfg.cages });
  const g = e.newGame(cfg.holes, cfg.minGivens);
  if (!g) throw new Error(`${gameId}/${mode} 生成失败`);
  const cnt = e.countSolutions(g.puzzle.slice(), 2);
  if (cnt !== 1) throw new Error(`${gameId}/${mode} 非唯一解 cnt=${cnt}`);
  return {
    game: gameId, mode,
    N: cfg.N, boxRows: cfg.boxRows, boxCols: cfg.boxCols,
    puzzle: g.puzzle, solution: g.solution,
    givens: g.puzzle.filter(x => x !== 0).length,
    holes: cfg.holes,
  };
}

const data = Bank.loadSync();
const wk = Bank.weekKeyOf(), mk = Bank.monthKeyOf();
let did = [];

if (data.weekKey !== wk || force) {
  data.weekly = data.weekly || {};
  for (const [gid, c] of Object.entries(GAME_CONFIGS)) {
    data.weekly[gid] = genOne(gid, 'weekly', c.weekly);
    did.push(`周(${wk}) ${gid} 12宫 givens=${data.weekly[gid].givens}`);
  }
  data.weekKey = wk;
}
if (data.monthKey !== mk || force) {
  data.monthly = data.monthly || {};
  for (const [gid, c] of Object.entries(GAME_CONFIGS)) {
    data.monthly[gid] = genOne(gid, 'monthly', c.monthly);
    did.push(`月(${mk}) ${gid} 16宫 givens=${data.monthly[gid].givens}`);
  }
  data.monthKey = mk;
}

if (did.length) { Bank.saveSync(data); console.log('已生成：\n' + did.join('\n')); }
else console.log(`题库已是最新（周 ${wk} / 月 ${mk}），无需生成。用 --force 可覆盖。`);
