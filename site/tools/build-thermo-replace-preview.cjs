/* 生成「27 道去假设替换」单文件试玩对照页
 * 复用 site/tmp/thermometers-difficulty-report.html 的引擎与页面骨架，只换数据与文案。
 * 数据来自 site/tmp/thermo-replace-report.json + 备份题库（原题）+ 现题库（新题）。
 * 产物：site/tmp/thermometers-replace-preview.html（noindex、不含 solution）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const TMP = path.join(ROOT, 'tmp');
const BACKUP = path.join(TMP, 'backup-thermo-20261115');
const BANK = path.join(ROOT, 'bank', 'thermometers');

global.window = global;
require(path.join(ROOT, 'js', 'thermometers.js'));
const T = global.Thermometers;

const TIERS = [
  { key: '4x4',    name: '4x4',       file: '4x4.json' },
  { key: '4x4b',   name: '4x4 弯曲',   file: '4x4 弯曲.json' },
  { key: '6x6',    name: '6x6',       file: '6x6.json' },
  { key: '6x6b',   name: '6x6 弯曲',   file: '6x6 弯曲.json' },
  { key: '10x10',  name: '10x10',     file: '10x10.json' },
  { key: '10x10b', name: '10x10 弯曲', file: '10x10 弯曲.json' },
];
const rep = JSON.parse(fs.readFileSync(path.join(TMP, 'thermo-replace-report.json'), 'utf8'));

function measure(p) {
  const clues = p.clues || { rowCounts: p.rowCounts, colCounts: p.colCounts };
  return T.measure(clues, p.thermos, p.R, p.C);
}
function uniq(p) {
  const clues = p.clues || { rowCounts: p.rowCounts, colCounts: p.colCounts };
  return T.countSolutions(clues, p.thermos, p.R, p.C, 60000);
}
function validate(p) {
  const errs = [];
  const seen = Array.from({ length: p.R }, () => new Array(p.C).fill(0));
  for (const th of p.thermos) for (let i = 0; i < th.length; i++) {
    const [r, c] = th[i];
    if (r < 0 || r >= p.R || c < 0 || c >= p.C) { errs.push('坐标越界'); continue; }
    seen[r][c]++;
    if (i && Math.abs(th[i - 1][0] - r) + Math.abs(th[i - 1][1] - c) !== 1) errs.push('管路不连续');
  }
  for (let r = 0; r < p.R; r++) for (let c = 0; c < p.C; c++) if (seen[r][c] !== 1) { errs.push('覆盖数≠1'); break; }
  for (let r = 0; r < p.R; r++) {
    let n = 0; for (let c = 0; c < p.C; c++) if (p.solution[r][c]) n++;
    if (n !== p.rowCounts[r]) errs.push('行线索不符 r=' + r);
  }
  for (let c = 0; c < p.C; c++) {
    let n = 0; for (let r = 0; r < p.R; r++) if (p.solution[r][c]) n++;
    if (n !== p.colCounts[c]) errs.push('列线索不符 c=' + c);
  }
  if (T.hasExtremeClues(p.rowCounts, p.colCounts, p.R, p.C)) errs.push('含 0/满 提示数');
  return errs;
}
function rowOf(tier, p, tag, index, pairId) {
  const m = measure(p);
  const clues = p.clues || { rowCounts: p.rowCounts, colCounts: p.colCounts };
  const key = tier.key + ':' + tag + ':' + index;
  const row = {
    key, tier: tier.key, tierName: tier.name, file: tier.file,
    id: tag + '#' + index, pairId,
    R: p.R, C: p.C, thermos: p.thermos.length,
    cells: m.cells, firstPassCells: m.firstPassCells,
    firstPassPct: +(m.firstPassPct * 100).toFixed(2),
    rounds: m.rounds, gains: m.gains, needsLookahead: m.needsLookahead,
    converged: m.converged, contradiction: m.contradiction,
    unique: uniq(p), errors: validate(p),
  };
  return { row, puzzle: { key, value: { R: p.R, C: p.C, thermos: p.thermos, rowCounts: p.rowCounts, colCounts: p.colCounts, clues } } };
}
const avg = a => +(a.reduce((x, y) => x + y, 0) / (a.length || 1)).toFixed(2);
function summary(tier, label, rs) {
  const fp = rs.map(r => r.firstPassPct), rd = rs.map(r => r.rounds);
  return {
    tier: tier.key, name: tier.name + ' · ' + label, file: tier.file, n: rs.length,
    size: rs.length ? rs[0].R + 'x' + rs[0].C : '-',
    fpAvg: avg(fp), fpMin: +Math.min(...fp).toFixed(2), fpMax: +Math.max(...fp).toFixed(2),
    rdAvg: avg(rd), rdMin: Math.min(...rd), rdMax: Math.max(...rd),
    lookahead: rs.filter(r => r.needsLookahead).length,
    converged: rs.filter(r => r.converged).length,
    unique: rs.filter(r => r.unique === 1).length,
    errors: rs.filter(r => r.errors.length).length,
    ids: rs.map(r => r.id),
  };
}

const rows = [], puzzles = {}, summaries = [];
for (const tier of TIERS) {
  const info = rep.report.find(r => r.tier === tier.name);
  if (!info || !info.detail || !info.detail.length) continue;
  const now = JSON.parse(fs.readFileSync(path.join(BANK, tier.file), 'utf8'));
  const old = JSON.parse(fs.readFileSync(path.join(BACKUP, tier.file), 'utf8'));
  const newRows = [], oldRows = [];
  for (const d of info.detail) {
    const i = d.index - 1;
    const a = rowOf(tier, now[i], '新', d.index, '原#' + d.index);
    const b = rowOf(tier, old[i], '原', d.index, '新#' + d.index);
    rows.push(a.row, b.row); newRows.push(a.row); oldRows.push(b.row);
    puzzles[a.row.key] = a.puzzle.value; puzzles[b.row.key] = b.puzzle.value;
  }
  summaries.push(summary(tier, '替换后（新题）', newRows), summary(tier, '替换前（原题）', oldRows));
}

const payload = {
  generatedAt: rep.generatedAt, seed: 'replace-20261115', perTier: 0,
  tiers: TIERS.filter(t => summaries.some(s => s.tier === t.key)),
  rows, summaries, puzzles,
  note: '只替换 6 档中需要假设的 27 道题；其余题、周期题与 15x15 两档未动。全部指标逐题实测。',
};
const dataJs = JSON.stringify(payload).replace(/<\/script/gi, '<\\/script');

let html = fs.readFileSync(path.join(TMP, 'thermometers-difficulty-report.html'), 'utf8');
function sw(old, next, label) {
  if (!html.includes(old)) throw new Error('页面文案未找到：' + label);
  html = html.replace(old, next);
}
const dataRe = /<script>const DATA=[\s\S]*?;<\/script>/;
if (!dataRe.test(html)) throw new Error('未找到内嵌 DATA');
html = html.replace(dataRe, '<script>const DATA=' + dataJs + ';</script>');
sw('<title>温度计难度体检 · 统计表与试玩</title>', '<title>温度计 · 27 道「需假设」题替换对照（试玩页）</title>', 'title');
sw('<h1>温度计 · 难度体检统计表</h1>', '<h1>温度计 · 27 道「需假设」题替换对照</h1>', 'h1');
sw('<div class="warn"><b>先看结论：</b>首轮确认格比例越高，开局越「一眼看穿」；轮数越少，推理链越短。表里所有数字都是把题库原题逐题跑求解器算出来的，不是估算。抽样用固定种子，可复算。</div>',
  '<div class="warn"><b>先看结论：</b>被换掉的 27 道原题都需要「假设/归谬」才能推下去；新题全部纯传播可解（无需假设），且优先挑了轮数更多的候选。其余 213 道题、周期题、15x15 两档一律没动。题号下拉里「新#x / 原#x」成对，点「对照原题/新题」可直接比。所有指标逐题实测，非估算。</div>', 'warn');
sw('<h2>一、各难度汇总（每档 10 题）</h2>', '<h2>一、各档新旧对照汇总</h2>', 'h2-1');
sw('<h2>四、抽样索引（同种子可复算）</h2>', '<h2>四、被替换的题号清单</h2>', 'h2-4');
sw('<button id="cmp">对照本档第 1 题</button>', '<button id="cmp">对照原题 / 新题</button>', 'cmp-label');
sw("  document.getElementById('meta').textContent='生成于 '+D.generatedAt+' ｜ 固定种子 '+D.seed+' ｜ 每档 '+D.perTier+' 题 ｜ 共 '+D.rows.length+' 题';",
  "  document.getElementById('meta').textContent='27 道需假设题已替换 ｜ 新题 + 原题对照 ｜ 共 '+D.rows.length+' 题 ｜ '+D.generatedAt;", 'meta');
const cmpOld = `  $('cmp').onclick=()=>{
    const rs=tierRows(),a=rs[qi],b=rs[0];
    $('msg').innerHTML='<b>对照本档第 1 题</b><br>当前 '+a.id+'：首轮 '+pct(a.firstPassPct)+' / '+a.rounds+' 轮<br>'+
      '第 1 题 '+b.id+'：首轮 '+pct(b.firstPassPct)+' / '+b.rounds+' 轮<br>'+
      '<span class="mut">上方「题号」下拉可切过去试玩</span>';
  };`;
const cmpNew = `  $('cmp').onclick=()=>{
    const rs=tierRows(),a=rs[qi],b=rs.find(r=>r.id===a.pairId);
    $('msg').innerHTML='<b>新旧对照</b><br>当前 '+a.id+'：首轮 '+pct(a.firstPassPct)+' / '+a.rounds+' 轮 / '+(a.needsLookahead?'需假设':'无假设')+
      (b?'<br>对照 '+b.id+'：首轮 '+pct(b.firstPassPct)+' / '+b.rounds+' 轮 / '+(b.needsLookahead?'需假设':'无假设'):'')+
      '<br><span class="mut">题号下拉里「原#x」就是被换掉的旧题，可切过去试玩</span>';
  };`;
sw(cmpOld, cmpNew, 'cmp-js');
sw('<footer>生成脚本：site/tools/thermometers-difficulty-report.cjs ｜ 数据：site/bank/thermometers/*.json ｜ 本页内嵌题目不含答案字段，答案由浏览器端求解器现算；本页 noindex、单文件、离线可开，未部署、未提交。</footer>',
  '<footer>生成脚本：site/tools/thermometers-replace-lookahead.cjs + build-thermo-replace-preview.cjs ｜ 新题：site/bank/thermometers/*.json（本地已改、未部署）｜ 原题：site/tmp/backup-thermo-20261115/ ｜ 本页内嵌题目不含答案字段，答案浏览器端现算；noindex、单文件、离线可开。</footer>', 'footer');

const out = path.join(TMP, 'thermometers-replace-preview.html');
fs.writeFileSync(out, html);
fs.writeFileSync(path.join(TMP, 'thermometers-replace-payload.json'), JSON.stringify(payload, null, 2));
console.log('产物：site/tmp/thermometers-replace-preview.html', (html.length / 1024).toFixed(0) + ' KB');
console.log('对照行数', rows.length, '｜ 汇总行', summaries.length, '｜ 内嵌题目', Object.keys(puzzles).length);
console.log('含 solution 字段：', /"solution"/.test(dataJs) ? '有（不该出现）' : '无 ✓');
