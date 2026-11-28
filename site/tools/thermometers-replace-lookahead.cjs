/* 温度计：把 6 个自由练习档里「需要假设(归谬)」的题换成纯传播可解的题
 *
 * 用户 2026-11-15 拍板：只换掉 27 道需要假设的题，其余题 / 周期题 / 15x15 两档一律不动。
 * 附加偏好：新题在同档候选中优先挑「轮数更多、首轮确认格更低」的（不改其他题的轮数）。
 *
 * 用法：
 *   node site/tools/thermometers-replace-lookahead.cjs            # 只生成 site/tmp/ 预览与试玩页
 *   node site/tools/thermometers-replace-lookahead.cjs --apply     # 额外把结果写入正式题库（本地，不提交不部署）
 *
 * 安全：写正式题库前先整份备份到 site/tmp/backup-thermo-20261115/；试玩页不内嵌 solution。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const BANK = path.join(ROOT, 'bank', 'thermometers');
const TMP = path.join(ROOT, 'tmp');
const APPLY = process.argv.includes('--apply');
const BACKUP = path.join(TMP, 'backup-thermo-20261115');

global.window = global;
require(path.join(ROOT, 'js', 'thermometers.js'));
const T = global.Thermometers;

// 与 build-puzzle-bank.cjs 的 practice 参数保持一致
const TIERS = [
  { key: '4x4',     name: '4x4',        file: '4x4.json',        size: 4,  gen: { maxLen: 3,  turnProb: 0 } },
  { key: '4x4b',    name: '4x4 弯曲',    file: '4x4 弯曲.json',    size: 4,  gen: { maxLen: 3,  turnProb: .45 } },
  { key: '6x6',     name: '6x6',        file: '6x6.json',        size: 6,  gen: { maxLen: 6,  turnProb: 0 } },
  { key: '6x6b',    name: '6x6 弯曲',    file: '6x6 弯曲.json',    size: 6,  gen: { maxLen: 4,  turnProb: .45 } },
  { key: '10x10',   name: '10x10',      file: '10x10.json',      size: 10, gen: { maxLen: 10, turnProb: 0 } },
  { key: '10x10b',  name: '10x10 弯曲',  file: '10x10 弯曲.json',  size: 10, gen: { maxLen: 5,  turnProb: .5 } },
];

function measure(p) {
  const clues = p.clues || { rowCounts: p.rowCounts, colCounts: p.colCounts };
  return T.measure(clues, p.thermos, p.R, p.C);
}
function puzzleKey(p) {
  return JSON.stringify([p.thermos, p.rowCounts, p.colCounts]);
}
function verify(p) {
  const clues = p.clues || { rowCounts: p.rowCounts, colCounts: p.colCounts };
  if (T.hasExtremeClues(p.rowCounts, p.colCounts, p.R, p.C)) return false;
  if (T.countSolutions(clues, p.thermos, p.R, p.C, 60000) !== 1) return false;
  const g = T.solve(clues, p.thermos, p.R, p.C);
  if (!g) return false;
  for (let r = 0; r < p.R; r++) for (let c = 0; c < p.C; c++) {
    if (!!g[r][c] !== !!p.solution[r][c]) return false;
  }
  const m = T.measure(clues, p.thermos, p.R, p.C);
  return m.converged && !m.needsLookahead;
}

fs.mkdirSync(TMP, { recursive: true });
if (APPLY) fs.mkdirSync(BACKUP, { recursive: true });

const report = [];
for (const tier of TIERS) {
  const file = path.join(BANK, tier.file);
  const raw = fs.readFileSync(file, 'utf8');
  if (APPLY) fs.writeFileSync(path.join(BACKUP, tier.file), raw);   // 只在写正式题库前备份原件
  const arr = JSON.parse(raw);
  const bad = [];
  arr.forEach((p, i) => { if (measure(p).needsLookahead) bad.push(i); });
  if (!bad.length) { report.push({ tier: tier.name, need: 0 }); console.log(tier.name.padEnd(12), '无需替换'); continue; }

  const seen = new Set(arr.map(puzzleKey));
  const candidates = [];
  const t0 = Date.now();
  const want = Math.max(bad.length * 3, 20);   // 多收候选，好挑轮数更高的
  const maxMs = 240000;
  let tries = 0;
  while (candidates.length < want && Date.now() - t0 < maxMs) {
    tries++;
    const p = T.generate(tier.size, Object.assign({ maxMs: 8000 }, tier.gen));
    if (!p || !p.solution) continue;
    const k = puzzleKey(p);
    if (seen.has(k)) continue;
    const m = measure(p);
    if (!m.converged || m.needsLookahead) continue;
    if (!verify(p)) continue;
    seen.add(k);
    candidates.push({ p, m });
  }
  if (candidates.length < bad.length) {
    throw new Error(tier.name + ' 候选不足：需要 ' + bad.length + '，只生成 ' + candidates.length + '（尝试 ' + tries + ' 次）');
  }
  // 轮数多优先；同轮数时首轮确认格低优先
  candidates.sort((a, b) => (b.m.rounds - a.m.rounds) || (a.m.firstPassPct - b.m.firstPassPct));
  const chosen = candidates.slice(0, bad.length);

  const detail = [];
  bad.forEach((idx, j) => {
    const oldM = measure(arr[idx]);
    const { p, m } = chosen[j];
    detail.push({
      index: idx + 1,
      old: { rounds: oldM.rounds, firstPassPct: +(oldM.firstPassPct * 100).toFixed(1), needsLookahead: oldM.needsLookahead },
      new: { rounds: m.rounds, firstPassPct: +(m.firstPassPct * 100).toFixed(1), needsLookahead: m.needsLookahead },
    });
    arr[idx] = p;    // 原位替换，题数与顺序不变
  });
  fs.writeFileSync(path.join(TMP, 'thermo-replace-' + tier.key + '.json'), JSON.stringify({
    tier: tier.name, file: tier.file, replaced: detail, newPuzzles: chosen.map(x => x.p),
  }, null, 2));
  if (APPLY) fs.writeFileSync(file, JSON.stringify(arr));
  report.push({ tier: tier.name, need: bad.length, tries, candidates: candidates.length,
    ms: Date.now() - t0, detail, applied: APPLY });
  console.log(tier.name.padEnd(12), '替换', String(bad.length).padStart(2), '题 ｜ 候选', candidates.length,
    '｜尝试', tries, '｜耗时', ((Date.now() - t0) / 1000).toFixed(1) + 's',
    '｜新题轮数', detail.map(d => d.new.rounds).join(','));
}
fs.writeFileSync(path.join(TMP, 'thermo-replace-report.json'), JSON.stringify({ generatedAt: new Date().toISOString(), applied: APPLY, report }, null, 2));
console.log('\n合计替换', report.reduce((s, r) => s + (r.need || 0), 0), '题；--apply =', APPLY);
