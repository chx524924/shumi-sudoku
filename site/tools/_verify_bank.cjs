/* _verify_bank.cjs — 用 build-variant-bank.cjs 同款校验器审计既有题库
 * 从 build-variant-bank.cjs 提取 connected/verifyPuzzle/reconstructOutsideHints，
 * 对 bank/<id>/<level>.json 逐题校验；坏题打印明细，末尾汇总。
 */
const fs = require('fs');
const path = require('path');
require('../js/variants-data.js');   // -> globalThis.VariantsData
require('../js/killer-gen.js');      // -> globalThis.KillerGen
require('../js/vx-gen.js');          // -> globalThis.VXGen
require('../js/outside-gen.js');     // -> globalThis.OutsideGen
require('../js/sudoku-variants.js'); // -> globalThis.SudokuVariants
const SV = globalThis.SudokuVariants;
const ROOT = path.join(__dirname, '..');

// —— 从 build-variant-bank.cjs 同步校验器（保持一致，勿单独改这里）——
function connected(cells) {
  const set = new Set(cells);
  const seen = new Set([cells[0]]);
  const q = [cells[0]];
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

function verifyPuzzle(id, res) {
  const { puzzle, solution, extras } = res;
  if (!puzzle || !solution || puzzle.length !== 81 || solution.length !== 81) throw new Error('结构不完整');
  for (let i = 0; i < 81; i++) {
    if (puzzle[i] !== 0 && puzzle[i] !== solution[i]) throw new Error('题面与解不一致 @' + i);
    if (solution[i] < 1 || solution[i] > 9) throw new Error('解含非法值 @' + i);
  }
  const rule = globalThis.VariantsData.byId[id];
  let eff = rule;
  if (id === 'jigsaw') {
    const regs = extras && extras.regions;
    if (!regs || regs.length !== 9) throw new Error('jigsaw 缺少 regions（渲染会错）');
    const seen = new Set();
    for (const reg of regs) {
      if (!Array.isArray(reg) || reg.length !== 9) throw new Error('jigsaw 区域大小≠9');
      for (const i of reg) { if (seen.has(i)) throw new Error('jigsaw 区域重叠 @' + i); seen.add(i); }
      if (!connected(reg)) throw new Error('jigsaw 区域不连通');
    }
    if (seen.size !== 81) throw new Error('jigsaw 区域未覆盖 81 格');
    eff = Object.assign({}, rule, { regions: regs });
  }
  const stdLike = (id === 'vx' || id === 'killer' || id === 'outside') ? { type: 'standard' } : eff;
  const ctx = SV.buildCtx(stdLike);
  for (let i = 0; i < 81; i++) {
    const v = solution[i];
    solution[i] = 0;
    const ok = SV.isLegal(ctx, solution, i, v);
    solution[i] = v;
    if (!ok) throw new Error('解违反变体约束 @' + i);
  }
  if (id === 'vx') {
    const vr = globalThis.VXGen.countSolutions(extras.marks || [], puzzle.slice(), 300000);
    if (!(vr.complete && vr.count === 1)) throw new Error('vx 非唯一解（VX语义 count=' + vr.count + '）');
    const expect = SV.deriveExtras({ type: 'vx' }, solution).marks;
    const key = m => Math.min(m.a, m.b) + ',' + Math.max(m.a, m.b) + m.type;
    const s1 = new Set(expect.map(key)), s2 = new Set((extras.marks || []).map(key));
    if (!s2.size) throw new Error('vx 无任何 V/X 标记');
    if (s1.size !== s2.size || ![...s1].every(k => s2.has(k))) throw new Error('vx V/X 标记与解不一致');
  } else if (id === 'killer') {
    const ka = globalThis.KillerGen.solveAlt(extras.cageSums || [], solution, 500000);
    if (ka.found) throw new Error('killer 非唯一解（存在其他解）');
    for (const c of (extras.cageSums || [])) {
      const s = c.cells.reduce((acc, i) => acc + solution[i], 0);
      if (s !== c.sum) throw new Error('killer 笼和不符');
      const uniq = new Set(c.cells.map(i => solution[i]));
      if (uniq.size !== c.cells.length) throw new Error('killer 笼内数字重复');
    }
    if (!(extras.cageSums || []).length) throw new Error('killer 缺少笼和');
  } else if (id === 'outside') {
    const hints = reconstructOutsideHints(extras.outside, solution);
    const or2 = globalThis.OutsideGen.countSolutions(hints, 300000);
    if (!(or2.complete && or2.count === 1)) throw new Error('outside 非唯一解（外提示语义 count=' + or2.count + '）');
  } else if (id === 'consecutive') {
    const cnt = SV.countSolutions(ctx, puzzle.slice(), 2, extras.marks || []);
    if (cnt !== 1) throw new Error('consecutive 非唯一解（全标语义 count=' + cnt + '）');
    const expect = SV.deriveExtras(eff, solution).marks;
    const key = m => Math.min(m.a, m.b) + ',' + Math.max(m.a, m.b);
    const s1 = new Set(expect.map(key)), s2 = new Set((extras.marks || []).map(key));
    if (s1.size !== s2.size || ![...s1].every(k => s2.has(k))) throw new Error('consecutive 白点与解不一致');
  } else {
    const cnt = SV.countSolutions(ctx, puzzle.slice(), 2);
    if (cnt !== 1) throw new Error('非唯一解（count=' + cnt + '）');
  }
  if (id === 'jigsaw' && !(extras.regions && extras.regions.length === 9)) throw new Error('jigsaw extras 缺 regions');
}

function reconstructOutsideHints(o, solution) {
  if (!o || o.top.length !== 9 || o.bottom.length !== 9 || o.left.length !== 9 || o.right.length !== 9) throw new Error('outside 四边结构缺失');
  const IDX = (r, c) => r * 9 + c;
  const hints = [];
  const parse = s => (s || '').split(',').map(x => +x).filter(v => v >= 1 && v <= 9);
  const add = (side, idx, cells, s) => {
    const digits = parse(s);
    if (!digits.length) return;
    const winVals = new Set(cells.map(i => solution[i]));
    for (const d of digits) if (!winVals.has(d)) throw new Error('outside 提示含窗口外数字 @' + side + idx);
    hints.push({ side, idx, cells, digits: digits.sort((a, b) => a - b) });
  };
  for (let c = 0; c < 9; c++) add('top', c, [IDX(0, c), IDX(1, c), IDX(2, c)], o.top[c]);
  for (let c = 0; c < 9; c++) add('bottom', c, [IDX(8, c), IDX(7, c), IDX(6, c)], o.bottom[c]);
  for (let r = 0; r < 9; r++) add('left', r, [IDX(r, 0), IDX(r, 1), IDX(r, 2)], o.left[r]);
  for (let r = 0; r < 9; r++) add('right', r, [IDX(r, 8), IDX(r, 7), IDX(r, 6)], o.right[r]);
  if (!hints.length) throw new Error('outside 无任何提示');
  return hints;
}

// —— 审计全部题库 ——
const ids = ['killer', 'vx', 'outside', 'consecutive', 'nonconsecutive', 'jigsaw', 'diagonal', 'pyramid', 'pyramid-diag', 'windoku', 'window-diag'];
let tot = 0, bad = 0;
for (const id of ids) {
  const dir = path.join(ROOT, 'bank', id);
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir)) {
    const raw = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const entries = Array.isArray(raw) ? raw : Object.keys(raw).map(k => raw[k]);
    let fileBad = 0;
    for (const p of entries) {
      tot++;
      try { verifyPuzzle(id, p); }
      catch (e) { bad++; fileBad++; if (fileBad <= 2) console.log('  BAD', id + '/' + f + ':', e.message); }
    }
    console.log((id + '/' + f).padEnd(28), entries.length + '题', fileBad ? ('❌ ' + fileBad + ' 坏') : '✓');
  }
}
console.log('\n审计结束：共', tot, '题，坏题', bad);
