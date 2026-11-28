#!/usr/bin/env node
/*
 * thermometers-difficulty-report.cjs — 温度计题库难度体检 + 单文件离线统计/试玩页
 *
 * 口径（与数织 C 档 nonogram-c-metrics.cjs 对齐，全部实测可复算）：
 *   首轮确认格 = 第一轮推理新确定的格子数 / 总格数 R*C（确定 = 必填或必空）
 *   完成轮数   = 从空盘到全部确定所需的「有进展」推理步数
 *                一次全行+全列+单未知格强化扫描 = 1 轮；传播停滞时一次深度-1 归谬 = 1 轮
 *   推理规则来自 Thermometers.measure()（与正式求解器 deduce 同源）
 *
 * 抽样：每个难度从现有正式题库里按固定种子 20261115 抽 10 题（日期档抽 10 个日期键），
 *       索引/日期键写进报告，任何人可用同种子复算。
 *
 * 用法：node site/tools/thermometers-difficulty-report.cjs
 * 产物：site/tmp/thermometers-stats.json
 *       site/tmp/thermometers-difficulty-report.html （单文件、离线、noindex、不依赖服务器）
 *
 * 注意：试玩页内嵌的题目**不含 solution 字段**，答案由浏览器端求解器现算，
 *       避免把内测题库答案写进一个可能被公开访问的静态页。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
global.window = global;
require(path.join(ROOT, 'js', 'thermometers.js'));
const T = global.Thermometers;

const SEED = 20261115;
const TIERS = [
  { key: '4',        name: '4x4',            file: '4x4.json' },
  { key: '4b',       name: '4x4 弯曲',        file: '4x4 弯曲.json' },
  { key: '6',        name: '6x6',            file: '6x6.json' },
  { key: '6b',       name: '6x6 弯曲',        file: '6x6 弯曲.json' },
  { key: '10',       name: '10x10',          file: '10x10.json' },
  { key: '10b',      name: '10x10 弯曲',      file: '10x10 弯曲.json' },
  { key: '15',       name: '15x15',          file: '15x15.json' },
  { key: '15b',      name: '15x15 弯曲',      file: '15x15 弯曲.json' },
  { key: 'daily',    name: '每日谜题',        file: 'daily.json' },
  { key: 'dailyb',   name: '每日谜题 弯曲',    file: 'daily-bent.json' },
  { key: 'weekly',   name: '每周谜题',        file: 'weekly.json' },
  { key: 'weeklyb',  name: '每周谜题 弯曲',    file: 'weekly-bent.json' },
  { key: 'monthly',  name: '每月谜题',        file: 'monthly.json' },
  { key: 'monthlyb', name: '每月谜题 弯曲',    file: 'monthly-bent.json' },
];
const PER_TIER = 10;

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(SEED);
function sampleIdx(n, k) {
  const a = Array.from({ length: n }, (_, i) => i);
  // 每个档位独立换一次随机流，保证换档位不影响其他档位的抽样结果
  for (let i = n - 1; i > 0; i--) {
    const j = (rnd() * (i + 1)) | 0;
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a.slice(0, Math.min(k, n)).sort((x, y) => x - y);
}

function validate(p) {
  const errs = [];
  const R = p.R, C = p.C;
  const seen = Array.from({ length: R }, () => new Array(C).fill(0));
  for (const t of p.thermos) {
    for (let i = 0; i < t.length; i++) {
      const [r, c] = t[i];
      if (r < 0 || r >= R || c < 0 || c >= C) { errs.push('坐标越界'); continue; }
      seen[r][c]++;
      if (i > 0) {
        const [pr, pc] = t[i - 1];
        if (Math.abs(pr - r) + Math.abs(pc - c) !== 1) errs.push('管路不连续');
      }
    }
  }
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    if (seen[r][c] !== 1) { errs.push('覆盖数≠1 @' + r + ',' + c); break; }
  }
  for (let r = 0; r < R; r++) {
    let n = 0; for (let c = 0; c < C; c++) if (p.solution[r][c]) n++;
    if (n !== p.rowCounts[r]) errs.push('行线索不符 r=' + r);
    if (p.clues && n !== p.clues.rowCounts[r]) errs.push('clues 行不符 r=' + r);
  }
  for (let c = 0; c < C; c++) {
    let n = 0; for (let r = 0; r < R; r++) if (p.solution[r][c]) n++;
    if (n !== p.colCounts[c]) errs.push('列线索不符 c=' + c);
    if (p.clues && n !== p.clues.colCounts[c]) errs.push('clues 列不符 c=' + c);
  }
  if (T.hasExtremeClues(p.rowCounts, p.colCounts, R, C)) errs.push('含 0/满 提示数');
  return errs;
}

const rows = [];
const puzzles = {};   // 内嵌用：不含 solution
const summaries = [];
let totalErr = 0;

for (const tier of TIERS) {
  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'bank', 'thermometers', tier.file), 'utf8'));
  const entries = Array.isArray(raw)
    ? raw.map((p, i) => ({ id: String(i + 1), p }))
    : Object.keys(raw).map(k => ({ id: k, p: raw[k] }));
  const idx = sampleIdx(entries.length, PER_TIER);
  const tierRows = [];
  for (const i of idx) {
    const { id, p } = entries[i];
    const clues = p.clues || { rowCounts: p.rowCounts, colCounts: p.colCounts };
    const m = T.measure(clues, p.thermos, p.R, p.C);
    const errs = validate(p);
    const unique = T.countSolutions(clues, p.thermos, p.R, p.C, 60000);
    const key = tier.key + ':' + id;
    const row = {
      key, tier: tier.key, tierName: tier.name, file: tier.file, id,
      R: p.R, C: p.C, thermos: p.thermos.length,
      cells: m.cells, firstPassCells: m.firstPassCells,
      firstPassPct: +(m.firstPassPct * 100).toFixed(2),
      rounds: m.rounds, gains: m.gains, needsLookahead: m.needsLookahead,
      converged: m.converged, contradiction: m.contradiction,
      unique, errors: errs,
    };
    rows.push(row); tierRows.push(row);
    puzzles[key] = {
      R: p.R, C: p.C, thermos: p.thermos,
      rowCounts: p.rowCounts, colCounts: p.colCounts, clues,
    };
    if (errs.length) totalErr++;
  }
  const avg = a => +(a.reduce((x, y) => x + y, 0) / (a.length || 1)).toFixed(2);
  const min = a => +Math.min(...a).toFixed(2);
  const max = a => +Math.max(...a).toFixed(2);
  const fp = tierRows.map(r => r.firstPassPct), rd = tierRows.map(r => r.rounds);
  summaries.push({
    tier: tier.key, name: tier.name, file: tier.file, n: tierRows.length,
    size: tierRows[0].R + 'x' + tierRows[0].C,
    fpAvg: avg(fp), fpMin: min(fp), fpMax: max(fp),
    rdAvg: avg(rd), rdMin: min(rd), rdMax: max(rd),
    lookahead: tierRows.filter(r => r.needsLookahead).length,
    converged: tierRows.filter(r => r.converged).length,
    unique: tierRows.filter(r => r.unique === 1).length,
    errors: tierRows.filter(r => r.errors.length).length,
    ids: tierRows.map(r => r.id),
  });
}

const payload = {
  generatedAt: new Date().toISOString(), seed: SEED, perTier: PER_TIER,
  tiers: TIERS, rows, summaries, puzzles,
  note: '全部数值为逐题实测（非估算）；首轮确认格与轮数定义见脚本头。',
};
fs.mkdirSync(path.join(ROOT, 'tmp'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'tmp', 'thermometers-stats.json'), JSON.stringify(payload, null, 2));

// ---------- 控制台摘要 ----------
console.log('档位'.padEnd(18) + '尺寸'.padEnd(8) + '样本  首轮确认格% (均/最小/最大)      完成轮数 (均/最小/最大)   归谬  收敛  唯一解  异常');
for (const s of summaries) {
  console.log(
    s.name.padEnd(16) + s.size.padEnd(8) + String(s.n).padEnd(5) +
    (s.fpAvg + ' / ' + s.fpMin + ' / ' + s.fpMax).padEnd(32) +
    (s.rdAvg + ' / ' + s.rdMin + ' / ' + s.rdMax).padEnd(24) +
    String(s.lookahead).padEnd(5) + String(s.converged).padEnd(5) +
    String(s.unique).padEnd(7) + s.errors
  );
}
console.log('\n样本总数 ' + rows.length + '，结构/线索异常 ' + totalErr + '，唯一解 ' + rows.filter(r => r.unique === 1).length + '，纯逻辑收敛 ' + rows.filter(r => r.converged).length);

// ---------- 单文件 HTML ----------
const engine = fs.readFileSync(path.join(ROOT, 'js', 'thermometers.js'), 'utf8').replace(/<\/script/gi, '<\\/script');
const dataJs = JSON.stringify(payload).replace(/<\/script/gi, '<\\/script');
const html = `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>温度计难度体检 · 统计表与试玩</title>
<style>
:root{--bg:#f6f7f9;--card:#fff;--line:#e3e7ec;--ink:#1c2430;--muted:#6b7684;--accent:#a30000;--ok:#137333}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}
header{padding:22px 28px;background:#fff;border-bottom:1px solid var(--line)}
h1{margin:0 0 6px;font-size:22px}h2{font-size:17px;margin:26px 0 10px}
.sub{color:var(--muted);font-size:13px}
.tag{display:inline-block;padding:2px 8px;border-radius:10px;background:#eef3fb;color:#2d5aa8;font-size:12px;margin-right:6px}
.warn{background:#fff5f5;border:1px solid #f3c9c9;color:#8a1c1c;padding:10px 14px;border-radius:8px;margin:14px 0;font-size:13px}
section{padding:0 28px 30px;max-width:1500px;margin:0 auto}
table{border-collapse:collapse;width:100%;background:var(--card);font-size:13px;border:1px solid var(--line)}
th,td{padding:7px 10px;border-bottom:1px solid var(--line);text-align:right;white-space:nowrap}
th{background:#eef1f5;font-weight:600;position:sticky;top:0;z-index:2}
td:first-child,th:first-child,td.l,th.l{text-align:left}
tbody tr:nth-child(even){background:#fafbfc}tbody tr:hover{background:#fff6f6}
.hi{color:var(--accent);font-weight:700}.ok{color:var(--ok)}.mut{color:var(--muted)}
.scroll{max-height:430px;overflow:auto;border:1px solid var(--line);border-radius:8px}
.scroll table{border:0}
.play{display:grid;grid-template-columns:320px minmax(0,1fr);gap:20px;align-items:start}
.panel{background:#fff;border:1px solid var(--line);border-radius:10px;padding:14px}
label{display:block;font-size:12px;color:var(--muted);margin:8px 0 3px}
select,button{font:inherit;padding:6px 10px;border:1px solid #cfd6df;border-radius:6px;background:#fff;color:var(--ink);cursor:pointer}
select{width:100%}button:hover{border-color:var(--accent);color:var(--accent)}
.btns{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.metric{background:#f7f9fc;border:1px solid var(--line);border-radius:8px;padding:10px;margin-top:10px;font-size:13px}
.metric b{font-size:18px;color:var(--accent)}
#board{margin-top:10px;overflow:auto;min-height:120px}
#msg{margin-top:8px;font-size:13px;color:var(--muted);min-height:20px}
.answer{display:grid;gap:1px;background:#c9d1d9;width:max-content;margin-top:10px;border:1px solid var(--line)}
.answer i{display:block;width:14px;height:14px;background:#fff}.answer i.on{background:#a30000}
footer{color:var(--muted);font-size:12px;padding:20px 28px;border-top:1px solid var(--line)}
@media(max-width:900px){.play{grid-template-columns:1fr}section{padding:0 14px 24px}header{padding:16px}}
</style></head><body>
<header><h1>温度计 · 难度体检统计表</h1>
<div class="sub"><span class="tag">实测逐题复算</span><span id="meta"></span></div>
<div class="sub">口径：首轮确认格 = 第一轮推理新确定格数 ÷ 总格数（必填/必空都算）；完成轮数 = 从空盘推到全部确定所需的有进展推理步数（一次全行+全列扫描或一次深度-1 归谬各算 1 轮）。</div></header>
<section>
<div class="warn"><b>先看结论：</b>首轮确认格比例越高，开局越「一眼看穿」；轮数越少，推理链越短。表里所有数字都是把题库原题逐题跑求解器算出来的，不是估算。抽样用固定种子，可复算。</div>
<h2>一、各难度汇总（每档 10 题）</h2>
<div class="scroll"><table id="sum"><thead><tr>
<th class="l">难度档位</th><th class="l">题库文件</th><th>尺寸</th><th>样本</th>
<th>首轮% 平均</th><th>最小</th><th>最大</th><th>轮数 平均</th><th>最少</th><th>最多</th>
<th>需归谬</th><th>纯逻辑收敛</th><th>唯一解</th><th>异常</th></tr></thead><tbody></tbody></table></div>
<h2>二、逐题试玩（新交互：点一格只红一格 / 提示数点一下置灰）</h2>
<div class="play"><div class="panel">
<label>难度档位</label><select id="tier"></select>
<label>题号 / 日期键</label><select id="q"></select>
<div class="metric" id="metric"></div>
<div class="btns">
<button id="undo">撤销</button><button id="erase">擦除</button><button id="hint">提示</button>
<button id="check">检查</button><button id="reload">重开本题</button>
</div>
<div class="btns"><button id="cmp">对照本档第 1 题</button><button id="ans">显示答案</button></div>
<div id="msg"></div><div id="answerBox"></div>
</div><div class="panel"><div id="board"></div></div></div>
<h2>三、逐题明细（<span id="nrows"></span> 行）</h2>
<div class="scroll"><table id="detail"><thead><tr>
<th class="l">档位</th><th class="l">题号</th><th>尺寸</th><th>温度计数</th><th>首轮确定格</th><th>总格数</th>
<th>首轮%</th><th>完成轮数</th><th class="l">各轮新增格</th><th>归谬</th><th>收敛</th><th>解数</th></tr></thead><tbody></tbody></table></div>
<h2>四、抽样索引（同种子可复算）</h2>
<div class="scroll"><table id="ids"><thead><tr><th class="l">档位</th><th class="l">抽中的题号 / 日期键</th></tr></thead><tbody></tbody></table></div>
</section>
<footer>生成脚本：site/tools/thermometers-difficulty-report.cjs ｜ 数据：site/bank/thermometers/*.json ｜ 本页内嵌题目不含答案字段，答案由浏览器端求解器现算；本页 noindex、单文件、离线可开，未部署、未提交。</footer>
<script>${engine}</script>
<script>const DATA=${dataJs};</script>
<script>
(function(){
  const T=window.Thermometers, D=DATA;
  const $=id=>document.getElementById(id);
  document.getElementById('meta').textContent='生成于 '+D.generatedAt+' ｜ 固定种子 '+D.seed+' ｜ 每档 '+D.perTier+' 题 ｜ 共 '+D.rows.length+' 题';
  $('nrows').textContent=D.rows.length;
  const pct=v=>v.toFixed(1)+'%';
  // 汇总表
  $('sum').querySelector('tbody').innerHTML=D.summaries.map(s=>'<tr><td class="l">'+s.name+'</td><td class="l mut">'+s.file+'</td><td>'+s.size+'</td><td>'+s.n+'</td>'+
    '<td class="hi">'+pct(s.fpAvg)+'</td><td>'+pct(s.fpMin)+'</td><td>'+pct(s.fpMax)+'</td>'+
    '<td class="hi">'+s.rdAvg+'</td><td>'+s.rdMin+'</td><td>'+s.rdMax+'</td>'+
    '<td>'+s.lookahead+'</td><td class="'+(s.converged===s.n?'ok':'hi')+'">'+s.converged+'/'+s.n+'</td>'+
    '<td class="'+(s.unique===s.n?'ok':'hi')+'">'+s.unique+'/'+s.n+'</td><td>'+s.errors+'</td></tr>').join('');
  // 明细表
  $('detail').querySelector('tbody').innerHTML=D.rows.map(r=>'<tr><td class="l">'+r.tierName+'</td><td class="l">'+r.id+'</td>'+
    '<td>'+r.R+'x'+r.C+'</td><td>'+r.thermos+'</td><td>'+r.firstPassCells+'</td><td>'+r.cells+'</td>'+
    '<td class="hi">'+pct(r.firstPassPct)+'</td><td>'+r.rounds+'</td><td class="l mut">'+r.gains.join(' → ')+'</td>'+
    '<td>'+(r.needsLookahead?'是':'—')+'</td><td class="'+(r.converged?'ok':'hi')+'">'+(r.converged?'是':'否')+'</td><td>'+r.unique+'</td></tr>').join('');
  $('ids').querySelector('tbody').innerHTML=D.summaries.map(s=>'<tr><td class="l">'+s.name+'</td><td class="l mut">'+s.ids.join(' , ')+'</td></tr>').join('');
  // 选择器
  $('tier').innerHTML=D.tiers.map((t,i)=>'<option value="'+i+'">'+t.name+'</option>').join('');
  let ti=0,qi=0,inst=null,mistakes=0;
  const tierRows=()=>D.rows.filter(r=>r.tier===D.tiers[ti].key);
  function fillQ(){const rs=tierRows();$('q').innerHTML=rs.map((r,i)=>'<option value="'+i+'">第 '+(i+1)+' 题 · '+r.id+'</option>').join('');}
  function hooks(){return {markMistake(){mistakes++;$('msg').textContent='失误 '+mistakes+' 次';},solved(){$('msg').textContent='✅ 完成本题（失误 '+mistakes+' 次）';}};}
  function show(){
    const rs=tierRows(), r=rs[qi], p=D.puzzles[r.key];
    if(inst){try{inst.destroy();}catch(e){}inst=null;}
    mistakes=0;$('msg').textContent='';$('answerBox').innerHTML='';
    const grid=T.solve(p.clues,p.thermos,p.R,p.C);
    if(!grid){$('board').innerHTML='<p class="hi">此题纯逻辑未收敛，跳过试玩</p>';return;}
    const puzzle=Object.assign({},p,{solution:grid});
    inst=T.render($('board'),{size:p.R,name:D.tiers[ti].name},hooks(),{puzzle});
    $('metric').innerHTML='<div>首轮确认格 <b>'+pct(r.firstPassPct)+'</b>（'+r.firstPassCells+' / '+r.cells+' 格）</div>'+
      '<div>完成轮数 <b>'+r.rounds+'</b> 轮 ｜ 各轮 '+r.gains.join(' → ')+'</div>'+
      '<div class="mut">'+r.R+'x'+r.C+' ｜ '+r.thermos+' 支温度计 ｜ 题号 '+r.id+' ｜ 解数 '+r.unique+(r.needsLookahead?' ｜ 需归谬':'')+'</div>';
  }
  $('tier').onchange=e=>{ti=+e.target.value;qi=0;fillQ();show();};
  $('q').onchange=e=>{qi=+e.target.value;show();};
  $('undo').onclick=()=>window.GameActions&&window.GameActions.undo();
  $('erase').onclick=()=>window.GameActions&&window.GameActions.erase();
  $('hint').onclick=()=>window.GameActions&&window.GameActions.hint();
  $('check').onclick=()=>{const n=window.GameActions?window.GameActions.check():0;$('msg').textContent=n?('检查：'+n+' 格不对'):'检查：当前红格全对';};
  $('reload').onclick=show;
  $('cmp').onclick=()=>{
    const rs=tierRows(),a=rs[qi],b=rs[0];
    $('msg').innerHTML='<b>对照本档第 1 题</b><br>当前 '+a.id+'：首轮 '+pct(a.firstPassPct)+' / '+a.rounds+' 轮<br>'+
      '第 1 题 '+b.id+'：首轮 '+pct(b.firstPassPct)+' / '+b.rounds+' 轮<br>'+
      '<span class="mut">上方「题号」下拉可切过去试玩</span>';
  };
  $('ans').onclick=()=>{
    const r=tierRows()[qi],p=D.puzzles[r.key],g=T.solve(p.clues,p.thermos,p.R,p.C);
    if(!g)return;
    let h='<div class="answer" style="grid-template-columns:repeat('+p.C+',14px)">';
    for(let y=0;y<p.R;y++)for(let x=0;x<p.C;x++)h+='<i class="'+(g[y][x]?'on':'')+'"></i>';
    $('answerBox').innerHTML=h+'</div><div class="mut" style="font-size:12px">红=答案填充格（浏览器端现算，页面数据里没有答案字段）</div>';
  };
  fillQ();show();
})();
</script></body></html>`;
fs.writeFileSync(path.join(ROOT, 'tmp', 'thermometers-difficulty-report.html'), html);
console.log('\n产物：site/tmp/thermometers-stats.json');
console.log('      site/tmp/thermometers-difficulty-report.html (' + (Buffer.byteLength(html) / 1024).toFixed(0) + ' KB)');
