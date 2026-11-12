#!/usr/bin/env node
/*
 * daily-report.cjs — 数谜 ShuMi 每日经营日报（只读，零依赖，无构建）
 *
 * 用法（服务器或本地）：
 *   node site/tools/daily-report.cjs
 *   node site/tools/daily-report.cjs --data /www/wwwroot/puzzle/site/data --days 30
 *   node site/tools/daily-report.cjs --out reports/2026-11-12.html
 *
 * 聚合逻辑统一由 tools/report-core.cjs 提供，与在线看板 /api/admin/report 同口径。
 * 产物默认写到项目根的 reports/（不在 site/ 静态目录内，避免报表被公网访问）。
 * 想在线随时看，用带管理员登录的看板：https://51congming.com/admin.html
 */
'use strict';

const fs = require('fs');
const path = require('path');
const core = require('./report-core.cjs');
const { gname, bjTime, mmss } = core;

const argv = process.argv.slice(2);
function arg(name, dflt) {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
}
const ROOT = path.resolve(__dirname, '..', '..');
const DATA_DIR = path.resolve(arg('--data', path.join(__dirname, '..', 'data')));
const OUT_HTML = path.resolve(arg('--out', path.join(ROOT, 'reports', 'daily-report.html')));
const OUT_CSV = path.join(path.dirname(OUT_HTML), path.basename(OUT_HTML, '.html') + '.csv');
const DAYS = Math.max(0, Number(arg('--days', 0)) || 0);

const R = core.build(DATA_DIR);
if (R.errors.length) R.errors.forEach(e => console.error('⚠ ' + e));
const days = DAYS > 0 ? R.dayRows.slice(0, DAYS) : R.dayRows;
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- CSV：每日 × 游戏（与在线看板导出共用 core.toCSV） ---------- */
fs.mkdirSync(path.dirname(OUT_HTML), { recursive: true });
fs.writeFileSync(OUT_CSV, core.toCSV(days), 'utf8');

/* ---------- HTML ---------- */
const css = `
:root{--bg:#f7f8fa;--card:#fff;--line:#e4e7ec;--text:#1f2937;--muted:#6b7280;--accent:#2563eb;--warn:#b45309;--ok:#047857}
*{box-sizing:border-box}body{margin:0;padding:28px 20px 60px;background:var(--bg);color:var(--text);font:14px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif}
.wrap{max-width:1180px;margin:0 auto}h1{font-size:24px;margin:0 0 6px}h2{font-size:17px;margin:30px 0 12px;padding-left:10px;border-left:3px solid var(--accent)}
.sub{color:var(--muted);font-size:13px;margin-bottom:18px}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:16px 18px;margin-bottom:16px}
.kpis{display:flex;gap:12px;flex-wrap:wrap;margin-bottom:18px}.kpi{flex:1;min-width:150px;background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px 16px}
.kpi .n{font-size:26px;font-weight:700;line-height:1.2}.kpi .l{font-size:12px;color:var(--muted);margin-top:4px}
table{width:100%;border-collapse:collapse;font-size:13px;background:var(--card)}
th,td{padding:8px 10px;border-bottom:1px solid var(--line);text-align:right;white-space:nowrap}
th{background:#f1f3f7;color:#475569;font-weight:600;position:sticky;top:0}
th:first-child,td:first-child,th:nth-child(2),td:nth-child(2){text-align:left}
.scroll{overflow:auto;max-height:560px;border:1px solid var(--line);border-radius:10px}
tr:hover td{background:#f8fafc}.dim{color:var(--muted)}.ok{color:var(--ok);font-weight:600}
.tag{display:inline-block;font-size:11px;padding:1px 7px;border-radius:10px;margin-right:6px;vertical-align:1px}
.t-real{background:#dcfce7;color:#166534}.t-calc{background:#dbeafe;color:#1e40af}.t-miss{background:#fee2e2;color:#991b1b}
.note{background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:14px 16px;margin-bottom:18px;font-size:13px}
.note b{color:var(--warn)}.note ul{margin:8px 0 0;padding-left:20px}.note li{margin:4px 0}
details{margin-top:8px}summary{cursor:pointer;color:var(--accent);font-size:13px;padding:6px 0}
.small{font-size:12px;color:var(--muted);margin-top:8px}
code{background:#eef1f6;padding:1px 5px;border-radius:4px;font-size:12px}
`;

let h = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>数谜 ShuMi 每日经营日报</title><style>${css}</style></head><body><div class="wrap">
<h1>数谜 ShuMi · 每日经营日报</h1>
<div class="sub">生成时间 ${bjTime(R.generatedAt)}（北京时间）｜数据源目录 <code>${esc(R.dataDir)}</code><br>
users.json 快照 ${bjTime(R.snapshots.users)}｜scores.json 快照 ${bjTime(R.snapshots.scores)}</div>

<div class="note"><b>数据可信度声明（请先读）</b>
<ul>
<li><span class="tag t-real">实测</span>注册时间、开局时间、游戏、难度、是否通关、通关用时、错误数 —— 均直接取自落盘字段，精确可溯源。</li>
<li><span class="tag t-calc">换算</span>「活跃设备」按 clientId 去重、「活跃注册账号」按非 g_ 开头的 uid 去重。一台设备可换账号、一个账号可多设备，<b>这两个数不等于注册数也不等于登录数</b>。</li>
<li><span class="tag t-miss">缺失</span>系统当前<b>没有登录事件日志</b>（users.json 只有 lastLoginAt 最后一次），所以「每天有多少人登录」暂时无法统计；未通关局没有结束时间，其时长无法计算；本站「积分」是按榜单名次算的相对分，<b>不是单局绝对得分</b>，故本报表用「用时 + 错误数」作为成绩口径。</li>
<li><b>本地快照 ≠ 线上经营数据</b>：开发库含批量植入的种子账号与验收测试号，且记录大量来自自动化测试。要看线上真实数据，请在服务器对 <code>/www/wwwroot/puzzle/site/data</code> 运行本脚本，或打开在线看板 <code>/admin.html</code>。</li>
</ul></div>

<div class="kpis">
<div class="kpi"><div class="n">${R.totals.users}</div><div class="l">注册账号总数 [实测]</div></div>
<div class="kpi"><div class="n">${R.totals.days}</div><div class="l">有数据天数 [换算]</div></div>
<div class="kpi"><div class="n">${R.totals.starts}</div><div class="l">累计开局数 [实测]</div></div>
<div class="kpi"><div class="n">${R.totals.done}</div><div class="l">累计通关数 [实测]</div></div>
<div class="kpi"><div class="n">${R.totals.rate.toFixed(1)}%</div><div class="l">通关率 [换算]</div></div>
<div class="kpi"><div class="n">${R.totals.games}</div><div class="l">涉及游戏数 [换算]</div></div>
</div>

<h2>每日汇总</h2>
<div class="scroll"><table><thead><tr>
<th>日期(北京)</th><th>新注册账号</th><th>开局</th><th>通关</th><th>通关率</th><th>活跃设备</th><th>活跃账号</th>
<th>已完成总时长</th><th>平均用时</th><th>最快</th><th>最慢</th><th>平均错误</th>
</tr></thead><tbody>`;
for (const r of days) {
  h += `<tr><td><b>${r.day}</b></td>
<td>${r.regs.length ? '<span class="ok">' + r.regs.length + '</span> ' + esc(r.regs.join('、')) : '<span class="dim">0</span>'}</td>
<td>${r.starts}</td><td>${r.done}</td><td>${r.starts ? (r.done / r.starts * 100).toFixed(1) + '%' : '—'}</td>
<td>${r.devices}</td><td>${r.accounts}</td>
<td>${r.timeTotal ? mmss(r.timeTotal) : '—'}</td><td>${r.timeAvg ? mmss(r.timeAvg) : '—'}</td>
<td>${r.timeMin ? mmss(r.timeMin) : '—'}</td><td>${r.timeMax ? mmss(r.timeMax) : '—'}</td>
<td>${r.done ? r.mistakesAvg.toFixed(2) : '—'}</td></tr>`;
}
h += `</tbody></table></div>
<div class="small">「已完成总时长 / 平均用时 / 平均错误」只统计 completed=true 且上报了用时的对局；未通关局计入开局数但不计时长。所有时间按 mm:ss 显示。</div>

<h2>各游戏累计表现</h2>
<div class="scroll"><table><thead><tr><th>游戏</th><th>ID</th><th>开局</th><th>通关</th><th>通关率</th><th>活跃设备</th><th>总时长</th><th>平均用时</th><th>平均错误</th></tr></thead><tbody>`;
for (const g of R.gameRows) {
  h += `<tr><td><b>${esc(g.name)}</b></td><td class="dim">${esc(g.game)}</td><td>${g.starts}</td><td>${g.done}</td>
<td>${g.starts ? (g.done / g.starts * 100).toFixed(1) + '%' : '—'}</td><td>${g.devices}</td>
<td>${g.timeTotal ? mmss(g.timeTotal) : '—'}</td><td>${g.timeAvg ? mmss(g.timeAvg) : '—'}</td>
<td>${g.done ? g.mistakesAvg.toFixed(2) : '—'}</td></tr>`;
}
h += `</tbody></table></div>

<h2>最近登录记录（只有最后一次，非每日登录数）</h2>
<div class="card">${R.lastLogin.length
    ? R.lastLogin.map(x => `<div>${esc(x.name)} <span class="dim">— ${bjTime(x.ts)}（${x.day}）</span></div>`).join('')
    : '<span class="dim">没有任何 lastLoginAt 记录</span>'}
<div class="small">这是每个账号<b>最后一次</b>登录时间。系统未记录登录事件流，因此无法回答「今天有几个人登录」。</div></div>

<h2>每日明细（玩家 × 游戏 × 难度）</h2>`;
for (const r of days.slice(0, 30)) {
  if (!r.details.length) continue;
  h += `<details><summary>${r.day} — ${r.starts} 次开局 / ${r.done} 次通关 / ${r.devices} 台设备</summary>
<div class="scroll" style="max-height:none"><table><thead><tr><th>玩家</th><th>游戏</th><th>难度</th><th>开局</th><th>通关</th><th>总时长</th><th>平均用时</th><th>平均错误</th></tr></thead><tbody>`;
  for (const d of r.details) {
    h += `<tr><td>${esc(d.who)}</td><td>${esc(gname(d.game))}</td><td class="dim">${esc(d.level)}</td>
<td>${d.starts}</td><td>${d.done}</td><td>${d.timeTotal ? mmss(d.timeTotal) : '—'}</td>
<td>${d.timeAvg ? mmss(d.timeAvg) : '—'}</td><td>${d.done ? d.mistakesAvg.toFixed(2) : '—'}</td></tr>`;
  }
  h += `</tbody></table></div></details>`;
}
h += `<div class="small">最多展开最近 30 天，完整数据见同目录 CSV。</div>

<h2>想完整回答「每天都有谁在玩」，还差什么</h2>
<div class="card">
<p><b>已有（本报表已覆盖）</b>：每日新注册数与账号名、玩了哪些游戏与难度、通关用时、错误数、活跃设备/账号。</p>
<p><b>缺埋点（需要改业务代码）</b>：</p>
<ol>
<li><b>每日登录人数</b>：在 <code>handleLogin()</code> 里追加登录事件（uid、时间、设备号）落盘。</li>
<li><b>未通关局的时长</b>：页面离开/切后台时上报「放弃」及结束时间。</li>
<li><b>单局绝对成绩</b>：现有积分是榜单相对分，需定义并落盘单局得分字段。</li>
</ol>
</div>

<div class="sub" style="margin-top:24px">CSV 明细：<code>${esc(path.basename(OUT_CSV))}</code>　｜　生成命令：<code>node site/tools/daily-report.cjs</code></div>
</div></body></html>`;

fs.writeFileSync(OUT_HTML, h, 'utf8');

console.log('数据源       :', R.dataDir);
console.log('注册账号     :', R.totals.users);
console.log('游玩记录     :', R.totals.starts, '（通关', R.totals.done, '）');
console.log('覆盖天数     :', R.totals.days, R.totals.firstDay, '~', R.totals.lastDay);
console.log('HTML 报表    :', OUT_HTML);
console.log('CSV  明细    :', OUT_CSV);
console.log('提示：报表含账号名，请勿放在 site/ 等可被公网访问的目录。在线看板请用 /admin.html。');
