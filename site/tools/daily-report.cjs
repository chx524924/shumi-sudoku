#!/usr/bin/env node
/*
 * daily-report.cjs — 数谜 ShuMi 每日经营日报（只读，零依赖，无构建）
 *
 * 用法（在服务器上或本地均可）：
 *   node site/tools/daily-report.cjs
 *   node site/tools/daily-report.cjs --data /www/wwwroot/puzzle/site/data --days 30
 *   node site/tools/daily-report.cjs --out reports/2026-11-12.html
 *
 * 只读 users.json / scores.json，绝不修改任何业务数据，不触碰线上服务进程。
 * 产物默认写到项目根的 reports/（不在 site/ 静态目录内，避免报表被公网访问）。
 *
 * 口径说明（重要，别把近似当实测）：
 *   [实测]  直接来自落盘字段：createdAt、startTs、game、level、completed、time、mistakes、uid
 *   [换算]  由实测字段按 clientId / uid 去重或聚合得到，口径已在表格里写明
 *   [缺失]  系统当前没有埋点，无法回答，报表里明确留空而不是估算
 *
 * 所有日期按北京时间 UTC+8 分桶（服务端 entryDate 用的是 UTC，两者会差一天，别混用）。
 */
'use strict';

const fs = require('fs');
const path = require('path');

/* ---------- 参数 ---------- */
const argv = process.argv.slice(2);
function arg(name, dflt) {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
}
const ROOT = path.resolve(__dirname, '..', '..');           // 项目根
const DATA_DIR = path.resolve(arg('--data', path.join(__dirname, '..', 'data')));
const OUT_HTML = path.resolve(arg('--out', path.join(ROOT, 'reports', 'daily-report.html')));
const OUT_CSV = path.join(path.dirname(OUT_HTML), path.basename(OUT_HTML, '.html') + '.csv');
const DAYS = Math.max(0, Number(arg('--days', 0)) || 0);   // 0 = 全部

/* ---------- 游戏名 ---------- */
const GAME_NAME = {
  sudoku: '标准数独', genius: '九联数独',
  nonogram: '数织', thermometers: '温度计', slant: '划斜线',
  lightup: '点灯', slitherlink: '数回', bridges: '搭桥', kakuro: '数和',
  killer: '杀手数独', vx: 'VX 数独', outside: '外提示数独',
  consecutive: '连续数独', nonconsecutive: '不连续数独',
  jigsaw: '锯齿数独', diagonal: '对角线数独',
  pyramid: '金字塔数独', 'pyramid-diag': '金字塔对角线数独',
  honeycomb: '蜂巢数独', windoku: '窗口数独', 'window-diag': '窗口对角线数独',
};
const gname = id => GAME_NAME[id] || (id || '(未标注)');

/* ---------- 工具 ---------- */
const TZ = 8 * 3600 * 1000;
function bjDay(ts) {                       // 毫秒时间戳 → 北京日期 YYYY-MM-DD
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return null;
  return new Date(n + TZ).toISOString().slice(0, 10);
}
function bjTime(ts) {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return '—';
  return new Date(n + TZ).toISOString().replace('T', ' ').slice(0, 16);
}
function mmss(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  return String((s / 60) | 0).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}
function avg(arr) { return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0; }
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function readJSON(file) {
  try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8')); }
  catch (e) { console.error('读取失败 ' + file + '：' + e.message); return null; }
}
function stat(file) {
  try { return fs.statSync(path.join(DATA_DIR, file)); } catch { return null; }
}

/* ---------- 读数据 ---------- */
const usersRaw = readJSON('users.json');
const scoresRaw = readJSON('scores.json');
if (!usersRaw || !scoresRaw) { console.error('缺少数据文件，终止。用 --data 指定 data 目录。'); process.exit(1); }

const users = Object.values(usersRaw.byUid || {});
const logs = Array.isArray(scoresRaw.playlog) ? scoresRaw.playlog : [];
const uSt = stat('users.json'), sSt = stat('scores.json');

/* ---------- 注册 / 最后登录 ---------- */
const regByDay = {};       // 北京日期 → 账号数组
const lastLogin = [];       // {name, ts}
for (const u of users) {
  const d = bjDay(u.createdAt);
  if (d) (regByDay[d] = regByDay[d] || []).push(u);
  if (u.lastLoginAt > 0) lastLogin.push({ name: u.name, ts: u.lastLoginAt, day: bjDay(u.lastLoginAt) });
}
lastLogin.sort((a, b) => b.ts - a.ts);

/* ---------- 游玩日志按日归档 ---------- */
const byDay = {};          // 北京日期 → 记录数组
for (const e of logs) {
  const d = bjDay(e.startTs || e.ts);
  if (!d) continue;
  (byDay[d] = byDay[d] || []).push(e);
}
let allDays = Object.keys(byDay).sort();
Object.keys(regByDay).forEach(d => { if (!allDays.includes(d)) allDays.push(d); });
allDays.sort();
if (DAYS > 0) allDays = allDays.slice(-DAYS);
const shownDays = allDays.slice().reverse();   // 报表从新到旧

/* 每行汇总 */
function summarize(list) {
  const devices = new Set(), accounts = new Set();
  let done = 0, mistakes = 0, doneMistakes = 0;
  const times = [];
  for (const e of list) {
    if (e.clientId) devices.add(e.clientId);
    if (e.uid && !String(e.uid).startsWith('g_')) accounts.add(e.uid);
    if (e.completed) {
      done++;
      if (Number.isFinite(Number(e.time)) && Number(e.time) > 0) times.push(Number(e.time));
      const m = Number(e.mistakes);
      if (Number.isFinite(m)) { doneMistakes += m; mistakes += m; }
    }
  }
  return {
    starts: list.length, done,
    devices: devices.size, accounts: accounts.size,
    timeTotal: times.reduce((a, b) => a + b, 0),
    timeAvg: avg(times), timeMin: times.length ? Math.min(...times) : 0,
    timeMax: times.length ? Math.max(...times) : 0,
    mistakes, mistakesAvg: done ? doneMistakes / done : 0,
  };
}

const dayRows = shownDays.map(d => {
  const list = byDay[d] || [];
  const s = summarize(list);
  return { day: d, regs: regByDay[d] || [], list, ...s };
});

/* 全站游戏分布 */
const gameMap = {};
for (const e of logs) {
  const g = e.game || '(未标注)';
  (gameMap[g] = gameMap[g] || []).push(e);
}
const gameRows = Object.entries(gameMap).map(([g, list]) => ({ game: g, ...summarize(list) }))
  .sort((a, b) => b.starts - a.starts);

/* 每日 × 玩家 × 游戏 明细 */
function detailRows(list) {
  const m = {};
  for (const e of list) {
    const who = e.name || '(游客)';
    const key = who + '\u0000' + (e.game || '(未标注)') + '\u0000' + (e.level || '—');
    (m[key] = m[key] || []).push(e);
  }
  return Object.entries(m).map(([key, arr]) => {
    const [who, game, level] = key.split('\u0000');
    const s = summarize(arr);
    return { who, game, level, ...s };
  }).sort((a, b) => b.starts - a.starts);
}

/* ---------- 生成 CSV（每日 × 游戏 明细，方便 Excel 透视） ---------- */
const csv = [];
csv.push(['日期(北京)', '游戏', '开局数', '通关数', '通关率', '活跃设备', '活跃注册账号',
  '已完成总时长(秒)', '已完成平均用时(秒)', '平均错误数', '新注册数', '新注册账号'].join(','));
const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
for (const r of dayRows) {
  const byG = {};
  for (const e of r.list) { const g = e.game || '(未标注)'; (byG[g] = byG[g] || []).push(e); }
  const gs = Object.keys(byG).sort();
  const targets = gs.length ? gs : ['(无开局)'];
  targets.forEach((g, i) => {
    const s = gs.length ? summarize(byG[g]) : { starts: 0, done: 0, devices: 0, accounts: 0, timeTotal: 0, timeAvg: 0, mistakesAvg: 0 };
    csv.push([r.day, gname(g), s.starts, s.done, s.starts ? (s.done / s.starts * 100).toFixed(1) + '%' : '—',
      s.devices, s.accounts, s.timeTotal, s.timeAvg.toFixed(1), s.mistakesAvg.toFixed(2),
      i === 0 ? r.regs.length : 0, i === 0 ? r.regs.map(u => u.name).join(' / ') : ''].map(q).join(','));
  });
}
fs.mkdirSync(path.dirname(OUT_HTML), { recursive: true });
fs.writeFileSync(OUT_CSV, '\ufeff' + csv.join('\r\n'), 'utf8');

/* ---------- 生成 HTML ---------- */
const totalStarts = logs.length;
const totalDone = logs.filter(e => e.completed).length;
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

let html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>数谜 ShuMi 每日经营日报</title><style>${css}</style></head><body><div class="wrap">
<h1>数谜 ShuMi · 每日经营日报</h1>
<div class="sub">生成时间 ${bjTime(Date.now())}（北京时间）｜数据源目录 <code>${esc(DATA_DIR)}</code><br>
users.json 快照 ${uSt ? bjTime(uSt.mtimeMs) : '—'}｜scores.json 快照 ${sSt ? bjTime(sSt.mtimeMs) : '—'}</div>

<div class="note"><b>数据可信度声明（请先读）</b>
<ul>
<li><span class="tag t-real">实测</span>注册时间、开局时间、游戏、难度、是否通关、通关用时、错误数 —— 均直接取自落盘字段，精确可溯源。</li>
<li><span class="tag t-calc">换算</span>「活跃设备」按 clientId 去重、「活跃注册账号」按非 g_ 开头的 uid 去重。一台设备可换账号、一个账号可多设备，<b>这两个数不等于注册数也不等于登录数</b>。</li>
<li><span class="tag t-miss">缺失</span>系统当前<b>没有登录事件日志</b>（users.json 只有 lastLoginAt 最后一次），所以「每天有多少人登录」暂时无法统计；未通关局没有结束时间，其时长无法计算；本站「积分」是按榜单名次算的相对分，<b>不是单局绝对得分</b>，故本报表用「用时 + 错误数」作为成绩口径。</li>
<li><b>本地快照 ≠ 线上经营数据</b>：开发库含批量植入的种子账号与验收测试号，且记录大量来自自动化测试。要看线上真实数据，请在服务器对 <code>/www/wwwroot/puzzle/site/data</code> 运行本脚本。</li>
</ul></div>

<div class="kpis">
<div class="kpi"><div class="n">${users.length}</div><div class="l">注册账号总数 [实测]</div></div>
<div class="kpi"><div class="n">${allDays.length}</div><div class="l">有数据天数 [换算]</div></div>
<div class="kpi"><div class="n">${totalStarts}</div><div class="l">累计开局数 [实测]</div></div>
<div class="kpi"><div class="n">${totalDone}</div><div class="l">累计通关数 [实测]</div></div>
<div class="kpi"><div class="n">${totalStarts ? (totalDone / totalStarts * 100).toFixed(1) : 0}%</div><div class="l">通关率 [换算]</div></div>
<div class="kpi"><div class="n">${Object.keys(gameMap).length}</div><div class="l">涉及游戏数 [换算]</div></div>
</div>

<h2>每日汇总</h2>
<div class="scroll"><table><thead><tr>
<th>日期(北京)</th><th>新注册账号</th><th>开局</th><th>通关</th><th>通关率</th><th>活跃设备</th><th>活跃账号</th>
<th>已完成总时长</th><th>平均用时</th><th>最快</th><th>最慢</th><th>平均错误</th>
</tr></thead><tbody>`;
for (const r of dayRows) {
  html += `<tr><td><b>${r.day}</b></td>
<td>${r.regs.length ? '<span class="ok">' + r.regs.length + '</span> ' + esc(r.regs.map(u => u.name).join('、')) : '<span class="dim">0</span>'}</td>
<td>${r.starts}</td><td>${r.done}</td><td>${r.starts ? (r.done / r.starts * 100).toFixed(1) + '%' : '—'}</td>
<td>${r.devices}</td><td>${r.accounts}</td>
<td>${r.timeTotal ? mmss(r.timeTotal) : '—'}</td><td>${r.timeAvg ? mmss(r.timeAvg) : '—'}</td>
<td>${r.timeMin ? mmss(r.timeMin) : '—'}</td><td>${r.timeMax ? mmss(r.timeMax) : '—'}</td>
<td>${r.done ? r.mistakesAvg.toFixed(2) : '—'}</td></tr>`;
}
html += `</tbody></table></div>
<div class="small">「已完成总时长 / 平均用时 / 平均错误」只统计 completed=true 且上报了用时的对局；未通关局计入开局数但不计时长。所有时间按 mm:ss 显示。</div>

<h2>各游戏累计表现</h2>
<div class="scroll"><table><thead><tr><th>游戏</th><th>ID</th><th>开局</th><th>通关</th><th>通关率</th><th>活跃设备</th><th>总时长</th><th>平均用时</th><th>平均错误</th></tr></thead><tbody>`;
for (const g of gameRows) {
  html += `<tr><td><b>${esc(gname(g.game))}</b></td><td class="dim">${esc(g.game)}</td><td>${g.starts}</td><td>${g.done}</td>
<td>${g.starts ? (g.done / g.starts * 100).toFixed(1) + '%' : '—'}</td><td>${g.devices}</td>
<td>${g.timeTotal ? mmss(g.timeTotal) : '—'}</td><td>${g.timeAvg ? mmss(g.timeAvg) : '—'}</td>
<td>${g.done ? g.mistakesAvg.toFixed(2) : '—'}</td></tr>`;
}
html += `</tbody></table></div>

<h2>最近登录记录（只有最后一次，非每日登录数）</h2>
<div class="card">${lastLogin.length
    ? lastLogin.map(x => `<div>${esc(x.name)} <span class="dim">— ${bjTime(x.ts)}（${x.day}）</span></div>`).join('')
    : '<span class="dim">没有任何 lastLoginAt 记录</span>'}
<div class="small">这是每个账号<b>最后一次</b>登录时间。系统未记录登录事件流，因此无法回答「今天有几个人登录」。要补齐见下方建议。</div></div>

<h2>每日明细（玩家 × 游戏 × 难度）</h2>`;
for (const r of dayRows.slice(0, 30)) {
  const rows = detailRows(r.list);
  if (!rows.length) continue;
  html += `<details><summary>${r.day} — ${r.starts} 次开局 / ${r.done} 次通关 / ${r.devices} 台设备</summary>
<div class="scroll" style="max-height:none"><table><thead><tr><th>玩家</th><th>游戏</th><th>难度</th><th>开局</th><th>通关</th><th>总时长</th><th>平均用时</th><th>平均错误</th></tr></thead><tbody>`;
  for (const d of rows) {
    html += `<tr><td>${esc(d.who)}</td><td>${esc(gname(d.game))}</td><td class="dim">${esc(d.level)}</td>
<td>${d.starts}</td><td>${d.done}</td><td>${d.timeTotal ? mmss(d.timeTotal) : '—'}</td>
<td>${d.timeAvg ? mmss(d.timeAvg) : '—'}</td><td>${d.done ? d.mistakesAvg.toFixed(2) : '—'}</td></tr>`;
  }
  html += `</tbody></table></div></details>`;
}
html += `<div class="small">最多展开最近 30 天，完整数据见同目录 CSV。</div>

<h2>想完整回答你的问题，还差什么</h2>
<div class="card">
<p><b>已有（本报表已覆盖）</b>：每日新注册数与账号名、玩了哪些游戏与难度、通关用时、错误数、活跃设备/账号。</p>
<p><b>缺埋点（需要改业务代码才能实现）</b>：</p>
<ol>
<li><b>每日登录人数</b>：在 <code>handleLogin()</code> 里追加一条登录事件（uid、时间、设备号）落盘，之后才能按天统计登录次数与去重人数。</li>
<li><b>未通关局的时长</b>：目前只有 <code>startTs</code>，玩家中途离开不上报。需要在页面离开/切后台时上报一次「放弃」及其结束时间。</li>
<li><b>单局绝对成绩</b>：现有积分是榜单相对分（随参与人数变化），如果要「这局得了多少分」，需要定义并落盘单局得分字段。</li>
</ol>
<p class="small">以上三项都属于对 <code>server.js</code> 与前端上报逻辑的改动，本脚本<b>没有</b>动它们 —— 只读，不影响线上服务。</p>
</div>

<div class="sub" style="margin-top:24px">CSV 明细：<code>${esc(path.basename(OUT_CSV))}</code>　｜　生成命令：<code>node site/tools/daily-report.cjs</code></div>
</div></body></html>`;

fs.writeFileSync(OUT_HTML, html, 'utf8');

console.log('数据源       :', DATA_DIR);
console.log('注册账号     :', users.length);
console.log('游玩记录     :', totalStarts, '（通关', totalDone, '）');
console.log('覆盖天数     :', allDays.length, allDays[0], '~', allDays[allDays.length - 1]);
console.log('HTML 报表    :', OUT_HTML);
console.log('CSV  明细    :', OUT_CSV);
console.log('提示：报表含账号名，请勿放在 site/ 等可被公网访问的目录。');
