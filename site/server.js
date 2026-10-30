'use strict';
/*
 * 数谜 ShuMi — 后端服务（零依赖，仅用 Node 内置模块）
 * 同时托管前端静态资源 + 提供排行榜 API + JSON 文件持久化
 *
 * 启动：node server.js  (默认端口 4000，可用 PORT 环境变量覆盖)
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');
const { execSync } = require('child_process');

const PORT = process.env.PORT || 4000;
const ROOT = __dirname;                 // site/ 目录
// 数据目录：默认 site/data，云部署时可经环境变量指向持久化卷（如 Fly.io volume / Render Disk）
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const DATA_FILE = path.join(DATA_DIR, 'scores.json');

/* ============ 计分说明 ============
 * 成绩仅以「完成用时（秒）」衡量，越快越好；不再使用积分 / 算力值。
 */

/* ============ 账号 / 密码 ============ */
// 密码用 scrypt 加盐哈希存储，绝不明文保存
function makeSalt() { return crypto.randomBytes(16).toString('hex'); }
function hashPassword(pw, salt) { return crypto.scryptSync(String(pw), salt, 64).toString('hex'); }

// 登录 / 注册合一：昵称不存在则注册，存在则校验密码
function handleLogin(name, password) {
  name = String(name || '').trim().slice(0, 16);
  const pw = String(password || '');
  if (!name) return { ok: false, error: '请填写昵称' };
  if (!pw) return { ok: false, error: '请填写密码' };
  const acc = data.accounts[name];
  if (acc) {
    if (hashPassword(pw, acc.salt) !== acc.hash) return { ok: false, error: '密码错误' };
    return { ok: true, name, registered: false };
  }
  const salt = makeSalt();
  data.accounts[name] = { salt, hash: hashPassword(pw, salt) };
  saveData();
  return { ok: true, name, registered: true };
}

/* ============ 题库持久化（独立文件，避免撑大 scores.json） ============
 * 每个游戏、每个难度生成的题目都登记入库，拿到全局唯一 ID。
 * 后续按 ID 重玩历史题 / 每日每周每月固定题 / 收费回放都基于这里。
 */
const PUZZLES_FILE = path.join(DATA_DIR, 'puzzles.json');
function loadPuzzles() {
  try {
    if (fs.existsSync(PUZZLES_FILE)) {
      const obj = JSON.parse(fs.readFileSync(PUZZLES_FILE, 'utf8'));
      return { byId: obj.byId || {}, order: obj.order || [] };
    }
  } catch (e) { console.error('读取题库失败，使用空题库:', e.message); }
  return { byId: {}, order: [] };
}
let puzzles = loadPuzzles();
let puzzleSaveTimer = null;
function savePuzzles() {
  if (puzzleSaveTimer) return;
  puzzleSaveTimer = setTimeout(() => {
    puzzleSaveTimer = null;
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(PUZZLES_FILE, JSON.stringify(puzzles, null, 1));
    } catch (e) { console.error('题库写盘失败:', e.message); }
  }, 500);
}
const PUZZLE_MAX = 20000; // 题库容量上限（防止无限膨胀），超出时淘汰最旧的题
const GAME_CODE = {
  sudoku: 'SD', variants: 'VR', genius: 'GE', nonogram: 'NM',
  thermometers: 'TH', slant: 'SL', lightup: 'LU',
  slitherlink: 'SK', bridges: 'BR', kakuro: 'KK'
};

/* ============ 数据持久化 ============ */
function loadData() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      const obj = JSON.parse(raw);
      const playlog = obj.playlog || [];
      // 兼容旧版本：把旧的 submissions 成绩迁移为「已完成」的游玩日志
      if (obj.submissions && obj.submissions.length && !obj.__migrated) {
        for (const s of obj.submissions) {
          const ts = s.ts || Date.now();
          playlog.push({
            id: s.id || crypto.randomUUID(),
            clientId: s.clientId, name: s.name, game: s.game || '',
            level: s.level, startTs: ts - (s.time || 0) * 1000,
            completed: true, time: s.time || 0, mistakes: s.mistakes || 0,
            ts, entryDate: utcDayKey(ts),
          });
        }
        obj.playlog = playlog;
        obj.__migrated = true;
        try { fs.writeFileSync(DATA_FILE, JSON.stringify(obj, null, 2)); } catch {}
      }
      return {
        playlog,
        players: obj.players || {},
        accounts: obj.accounts || {},
      };
    }
  } catch (e) {
    console.error('读取数据失败，使用空数据:', e.message);
  }
  return { playlog: [], players: {}, accounts: {} };
}

let data = loadData();

let saveTimer = null;
function saveData() {
  // 防抖写盘，避免高频 IO
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      // 防无限增长：playlog 超过 5 万条时裁掉最旧的（排行榜/档案都是聚合计算，历史局无长期价值）
      const MAX_PLAYLOG = 50000;
      if (Array.isArray(data.playlog) && data.playlog.length > MAX_PLAYLOG) {
        data.playlog = data.playlog.slice(data.playlog.length - MAX_PLAYLOG);
      }
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      // 原子写：先写临时文件再 rename，避免进程中断写坏 scores.json
      const tmp = DATA_FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
      fs.renameSync(tmp, DATA_FILE);
    } catch (e) {
      console.error('写盘失败:', e.message);
    }
  }, 300);
}

/* ============ 时间工具 ============ */
// 以 UTC 日期分组（避免客户端时区差异导致结算错乱）
function utcDayKey(ts) {
  const d = new Date(ts);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function periodRange(period) {
  const now = new Date();
  if (period === 'all') {
    // 总排名：不限时段
    return { start: 0, end: Infinity };
  }
  if (period === 'week') {
    // 以周一为一周起点（UTC）
    const day = now.getUTCDay(); // 0=Sun..6=Sat
    const diffToMon = (day === 0 ? -6 : 1 - day);
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + diffToMon, 0, 0, 0));
    return { start: start.getTime(), end: Infinity };
  }
  if (period === 'month') {
    const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0);
    return { start, end: Infinity };
  }
  // day
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0);
  const end = start + 86400000;
  return { start, end };
}

/* ============ 排行榜计算 ============ */
// 单局经验奖励：按难度类型区分（每日谜题 6 / 每周谜题 45 / 每月谜题 199 / 其他 3）
function rewardFor(level) {
  if (!level) return 3;
  if (level.indexOf('每日') >= 0) return 6;
  if (level.indexOf('每周') >= 0) return 45;
  if (level.indexOf('每月') >= 0) return 199;
  return 3;
}

// 玩家档案：仅统计通关对局（经验按难度发放），最佳用时（不再计算积分）
function computeProfile(clientId) {
  const all = data.playlog.filter(s => s.clientId === clientId);
  const subs = all.filter(s => s.completed);
  // 最佳单局（用时最短）+ 累计用时 + 各游戏分项（供等级系统使用）
  let best = null;
  let totalTime = 0;
  let xp = 0;
  const perGame = {};
  for (const s of subs) {
    const t = Number(s.time) || 0;
    totalTime += t;
    const r = rewardFor(s.level);
    xp += r;
    if (!perGame[s.game]) perGame[s.game] = { completed: 0, totalTime: 0, xp: 0 };
    perGame[s.game].completed += 1;
    perGame[s.game].totalTime += t;
    perGame[s.game].xp += r;
    if (!best || s.time < best.time) best = { time: s.time, level: s.level, game: s.game };
  }
  return {
    name: (data.players[clientId] && data.players[clientId].name) || '无名氏',
    games: all.length,
    completedGames: subs.length,
    totalTime,
    xp,
    perGame,
    best,
  };
}

// 难度名归一：去掉「数独」/「谜题」后缀，让新名（每周数独、每周谜题）与旧数据（每周）能对齐
function normLevel(l) { return String(l || '').replace(/谜题$/, '').replace(/数独$/, ''); }

// cheat=true 时返回「外挂程序」榜：只收 time < 2s 的异常完成局（正常榜剔除的那些）。
// 异常成绩照样记录、照样展示，但与正常成绩分榜，互不污染。
function getBoard(period, clientId, gameFilter, levelFilter, cheat, periodKey) {
  const { start, end } = periodRange(period);
  const wantLevel = normLevel(levelFilter);
  // 指定期号（每日/每周/每月）时：直接按该期成绩出榜，不受时间窗限制（历史题也有独立榜单）
  const byPeriod = !!periodKey;
  const timeOK = cheat
    ? (t) => Number(t) < 2    // 异常局（简单谜题 9 秒内属真人实力，只有 <2s 才疑似外挂）
    : (t) => Number(t) >= 2;  // 正常局
  const inRange = data.playlog.filter(s =>
    s.completed && timeOK(s.time) &&
    (byPeriod ? (s.periodKey === periodKey) : (s.ts >= start && s.ts < end)) &&
    (!gameFilter || s.game === gameFilter) &&
    (!wantLevel || normLevel(s.level) === wantLevel));
  const bestByPlayer = {};
  for (const s of inRange) {
    // 每个玩家取该时段内最短用时（外挂榜取「最快完成」同样成立：越快越可疑）
    if (!bestByPlayer[s.clientId] || s.time < bestByPlayer[s.clientId].time) {
      bestByPlayer[s.clientId] = {
        clientId: s.clientId,
        name: s.name,
        time: s.time,
        level: s.level,
      };
    }
  }
  // 用时升序（越快越靠前），同分按 clientId 保证稳定
  const arr = Object.values(bestByPlayer).sort((a, b) => a.time - b.time || a.clientId.localeCompare(b.clientId));
  return arr.map((e, i) => ({ rank: i + 1, ...e, isMe: e.clientId === clientId }));
}

// 平均成绩榜（AO3 / AO5 / AO10）：每个玩家取该游戏+难度下「最快 N 局」的平均用时。
// 局数不足 N 的玩家不上榜（字面意义：N 次平均成绩）。返回按平均用时升序的前 50 名。
function getAverageBoard(gameFilter, levelFilter, n, clientId) {
  n = Math.max(1, Math.min(20, Math.floor(Number(n) || 3)));
  const byPlayer = {};
  for (const s of data.playlog) {
    if (!s.completed || s.time == null || Number(s.time) < 10) continue; // 剔除异常局
    if (gameFilter && s.game !== gameFilter) continue;
    if (levelFilter && s.level !== levelFilter) continue;
    if (!byPlayer[s.clientId]) byPlayer[s.clientId] = [];
    byPlayer[s.clientId].push({ time: s.time, name: s.name });
  }
  const arr = [];
  for (const cid of Object.keys(byPlayer)) {
    const times = byPlayer[cid].map(e => e.time).sort((a, b) => a - b).slice(0, n);
    if (times.length < n) continue;
    const avg = times.reduce((a, b) => a + b, 0) / n;
    arr.push({ clientId: cid, name: byPlayer[cid][0].name, avg: Math.round(avg), games: byPlayer[cid].length });
  }
  arr.sort((a, b) => a.avg - b.avg || a.clientId.localeCompare(b.clientId));
  return arr.slice(0, 50).map((e, i) => ({ rank: i + 1, name: e.name, avg: e.avg, games: e.games, isMe: e.clientId === clientId }));
}

const FEED_VERBS = ['在', '征服了', '速通了', '拿下了', '攻克了'];
function getFeed(limit = 12) {
  const recent = data.playlog.filter(s => s.completed).slice(-limit).reverse();
  return recent.map(s => ({
    name: s.name,
    level: s.level,
    time: s.time,
    ts: s.ts,
    text: `「${s.name}」刚刚完成了「${s.level}」数谜，用时 ${fmtSec(s.time)}。`,
  }));
}

function fmtSec(sec) {
  if (sec == null) return '--:--';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/* ============ HTTP 辅助 ============ */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

function sendJSON(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve) => {
    let buf = '';
    req.on('data', c => { buf += c; if (buf.length > 1e6) req.destroy(); });
    req.on('end', () => {
      try { resolve(buf ? JSON.parse(buf) : {}); }
      catch { resolve({}); }
    });
  });
}

// 安全路径：禁止越级访问
function safePath(urlPath) {
  let p = decodeURIComponent(urlPath.split('?')[0]);
  if (p === '/' || p === '') p = '/index.html';
  const full = path.normalize(path.join(ROOT, p));
  // 必须以 ROOT+分隔符 开头（或恰为 ROOT），否则 ..\site2 之类的兄弟目录也能通过 startsWith
  if (full !== ROOT && !full.startsWith(ROOT + path.sep)) return null; // 防路径穿越
  return full;
}

/* ============ 自动部署（Gitee WebHook） ============
 * 推送到 Gitee 后，Gitee 自动 POST 到本接口 → 拉取最新代码 → 重启服务（若用 PM2）。
 * 校验：Gitee WebHook 的「密码」会放在 X-Gitee-Token 请求头，需与本机密钥一致。
 * 密钥优先级：环境变量 DEPLOY_TOKEN > site/deploy.secret 文件（已被 .gitignore 排除，不入库）。
 * 适用：宝塔反代 + PM2 常驻；纯前端改动（HTML/JS/CSS）git pull 后即生效，无需重启。
 */
function readDeploySecret() {
  if (process.env.DEPLOY_TOKEN) return String(process.env.DEPLOY_TOKEN);
  try {
    const f = path.join(ROOT, 'deploy.secret');
    if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8').trim();
  } catch {}
  return '';
}

function pullCode() {
  const repoRoot = path.join(ROOT, '..'); // 仓库根目录（含 site/ 子目录）
  // 仅快进合并，避免服务器端有本地改动时产生冲突把服务搞挂
  return execSync('git pull --ff-only', { cwd: repoRoot, timeout: 60000, encoding: 'utf8' }).trim();
}

// 重启服务（异步触发，由调用方在 HTTP 响应发出后再调用，避免自杀式重启打断响应）
function restartService() {
  const repoRoot = path.join(ROOT, '..');
  try {
    execSync('pm2 restart shumi', { cwd: repoRoot, timeout: 20000, encoding: 'utf8' });
    return 'pm2';
  } catch (e) {
    try {
      execSync('pm2 restart all', { cwd: repoRoot, timeout: 20000, encoding: 'utf8' });
      return 'pm2-all';
    } catch {
      return 'manual'; // 未使用 PM2：前端静态改动已即时生效，改了 server.js 请手动重启一次
    }
  }
}

/* ============ API 路由 ============ */
async function handleApi(req, res, url) {
  const route = url.pathname;

  // 健康检查
  if (route === '/api/health') return sendJSON(res, 200, { ok: true, players: Object.keys(data.players).length });

  // 自动部署（Gitee WebHook）：校验令牌后拉取最新代码并重载
  if (route === '/api/deploy' && req.method === 'POST') {
    const secret = readDeploySecret();
    const token = req.headers['x-gitee-token'] || url.searchParams.get('token') || '';
    console.log('[deploy] 收到部署请求，来源 token 长度=', String(token).length);
    if (!secret || token !== secret) return sendJSON(res, 403, { ok: false, error: 'forbidden' });
    console.log('[deploy] 令牌校验通过，开始 git pull + 重启');
    try {
      const pull = pullCode();
      // 关键：先发响应，再延迟重启——否则 pm2 restart 会杀掉正在处理本次请求的进程，
      // 导致 Gitee/Curl 收到空响应（curl: (52) Empty reply from server）
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, pull, restart: 'pm2', at: new Date().toISOString() }));
      setTimeout(() => { restartService(); }, 800);
      return;
    } catch (e) {
      return sendJSON(res, 500, { ok: false, error: String(e.message || e) });
    }
  }

  // 登录 / 注册（昵称 + 密码，scrypt 加盐哈希）
  if (route === '/api/login' && req.method === 'POST') {
    const b = await readBody(req);
    const result = handleLogin(b.name, b.password);
    return sendJSON(res, 200, result);
  }

  // 开始一局：写入游玩日志（开始时间、难度），通关前 completed=false
  if (route === '/api/playlog/start' && req.method === 'POST') {
    const b = await readBody(req);
    const clientId = String(b.clientId || '').slice(0, 64);
    const name = String(b.name || '').slice(0, 16);
    const level = String(b.level || '简单').slice(0, 16);
    const game = String(b.game || '').slice(0, 32);
    // 期号：每日 '2026-10-25' / 每周 '2026-W43' / 每月 '2026-10'（历史题重玩也归到该期榜单）
    const periodKey = String(b.periodKey || '').slice(0, 16);
    if (!clientId) return sendJSON(res, 400, { ok: false, error: 'missing clientId' });
    const entry = {
      id: crypto.randomUUID(),
      clientId, name, level, game, periodKey,
      startTs: Date.now(),
      completed: false, time: null, mistakes: null,
      ts: null, entryDate: null,
    };
    data.playlog.push(entry);
    saveData();
    return sendJSON(res, 200, { ok: true, id: entry.id });
  }

  // 通关：标记完成、记录用时、写入排行榜
  if (route === '/api/playlog/complete' && req.method === 'POST') {
    const b = await readBody(req);
    const id = String(b.id || '');
    const time = Math.max(0, Math.floor(Number(b.time) || 0));
    const mistakes = Math.max(0, Math.floor(Number(b.mistakes) || 0));
    const entry = data.playlog.find(s => s.id === id);
    if (!entry) return sendJSON(res, 404, { ok: false, error: 'session not found' });
    entry.completed = true;
    entry.time = time;
    entry.mistakes = mistakes;
    entry.ts = Date.now();
    entry.entryDate = utcDayKey(entry.ts);
    if (entry.name) data.players[entry.clientId] = { name: entry.name, lastSeen: entry.ts };
    saveData();
    const prof = computeProfile(entry.clientId);
    return sendJSON(res, 200, {
      ok: true,
      profile: prof,
    });
  }

  // 游玩日志查询（按游戏过滤，可选按玩家）
  if (route === '/api/playlog' && req.method === 'GET') {
    const game = url.searchParams.get('game') || '';
    const clientId = url.searchParams.get('clientId') || '';
    let list = data.playlog.filter(s => s.game === game);
    if (clientId) list = list.filter(s => s.clientId === clientId);
    list = list.slice(-50).reverse(); // 最近 50 条，新的在前
    return sendJSON(res, 200, { ok: true, list });
  }

  // 排行榜（period 支持 day/week/month/all；level 可选按难度过滤；limit 可选返回条数）
  if (route === '/api/board' && req.method === 'GET') {
    const period = ['day', 'week', 'month', 'all'].includes(url.searchParams.get('period')) ? url.searchParams.get('period') : 'day';
    const clientId = url.searchParams.get('clientId') || '';
    const level = url.searchParams.get('level') || '';
    const limit = Math.max(1, Math.min(1000, Math.floor(Number(url.searchParams.get('limit')) || 50)));
    const cheat = url.searchParams.get('mode') === 'cheat';
    const periodKey = (url.searchParams.get('periodKey') || '').slice(0, 16);
    const board = getBoard(period, clientId, url.searchParams.get('game'), level, cheat, periodKey).slice(0, limit);
    return sendJSON(res, 200, { ok: true, period, board });
  }

  // 难度清单（琅琊榜用）：?game=kakuro → 该游戏全部档位名（含尺寸与每日/每周/每月）
  // 数据源 data/levels.json，由 tools/gen-level-manifest.cjs 从各引擎真实注册表导出
  if (route === '/api/levels' && req.method === 'GET') {
    const game = url.searchParams.get('game') || '';
    try {
      const raw = fs.readFileSync(path.join(ROOT, 'data', 'levels.json'), 'utf8');
      const j = JSON.parse(raw);
      const levels = (j.games && j.games[game]) || [];
      return sendJSON(res, 200, { ok: true, game, levels });
    } catch (e) {
      return sendJSON(res, 200, { ok: true, game, levels: [] });
    }
  }

  // 平均成绩榜（琅琊榜 AO3/AO5/AO10）：?game=&level=&n=3|5|10&clientId=
  if (route === '/api/ao' && req.method === 'GET') {
    const n = ['3', '5', '10'].includes(url.searchParams.get('n')) ? Number(url.searchParams.get('n')) : 3;
    const clientId = url.searchParams.get('clientId') || '';
    const board = getAverageBoard(url.searchParams.get('game'), url.searchParams.get('level'), n, clientId);
    return sendJSON(res, 200, { ok: true, n, board });
  }

  // 动态 feed
  if (route === '/api/feed' && req.method === 'GET') {
    return sendJSON(res, 200, { ok: true, feed: getFeed(12) });
  }

  // 题库：登记新题（任何游戏、任何难度）
  if (route === '/api/puzzle/save' && req.method === 'POST') {
    const b = await readBody(req);
    const game = String(b.game || '').slice(0, 32);
    const level = String(b.level || '').slice(0, 24);
    if (!game || !b.data) return sendJSON(res, 400, { ok: false, error: 'missing game or data' });
    const raw = JSON.stringify(b.data);
    if (raw.length > 2e6) return sendJSON(res, 413, { ok: false, error: 'puzzle too large' });
    const code = GAME_CODE[game] || game.replace(/[^a-zA-Z]/g, '').slice(0, 2).toUpperCase() || 'PZ';
    const lv = level.replace(/\s+/g, '').slice(0, 12) || 'default';
    const id = code + '-' + lv + '-' + Date.now().toString(36).slice(-5) + crypto.randomBytes(2).toString('hex');
    puzzles.byId[id] = { id, game, level, createdAt: Date.now(), data: b.data };
    puzzles.order.push(id);
    while (puzzles.order.length > PUZZLE_MAX) {
      const old = puzzles.order.shift();
      delete puzzles.byId[old];
    }
    savePuzzles();
    return sendJSON(res, 200, { ok: true, id });
  }

  // 题库：按 ID 取题（含完整题目数据，供回放）
  if (route === '/api/puzzle' && req.method === 'GET') {
    const id = url.searchParams.get('id') || '';
    const p = puzzles.byId[id];
    if (!p) return sendJSON(res, 404, { ok: false, error: 'puzzle not found' });
    return sendJSON(res, 200, { ok: true, puzzle: p });
  }

  // 题库：按游戏/难度列历史题（只返回元数据，不含题目数据）
  if (route === '/api/puzzles' && req.method === 'GET') {
    const game = url.searchParams.get('game') || '';
    const level = url.searchParams.get('level') || '';
    let list = puzzles.order.map(id => puzzles.byId[id]).filter(Boolean);
    if (game) list = list.filter(p => p.game === game);
    if (level) list = list.filter(p => p.level === level);
    list = list.slice(-200).reverse().map(p => ({ id: p.id, game: p.game, level: p.level, createdAt: p.createdAt }));
    return sendJSON(res, 200, { ok: true, list });
  }

  // 玩家档案（对局数 / 最佳用时，不再有积分）
  if (route === '/api/me' && req.method === 'GET') {
    const clientId = url.searchParams.get('clientId') || '';
    if (!clientId) return sendJSON(res, 400, { ok: false, error: 'missing clientId' });
    const prof = computeProfile(clientId);
    return sendJSON(res, 200, {
      ok: true,
      profile: prof,
    });
  }

  return sendJSON(res, 404, { ok: false, error: 'not found' });
}

/* ============ 静态托管 ============ */
function serveStatic(req, res, url) {
  const full = safePath(url.pathname);
  if (!full) { res.writeHead(403); return res.end('Forbidden'); }
  fs.stat(full, (err, st) => {
    if (err || !st.isFile()) {
      // SPA 兜底：找不到就回 index.html
      const idx = path.join(ROOT, 'index.html');
      fs.readFile(idx, (e2, buf) => {
        if (e2) { res.writeHead(404); return res.end('Not Found'); }
        res.writeHead(200, { 'Content-Type': MIME['.html'] });
        res.end(buf);
      });
      return;
    }
    const ext = path.extname(full).toLowerCase();
    fs.readFile(full, (e3, buf) => {
      if (e3) { res.writeHead(500); return res.end('Server Error'); }
      // 代码类资源一律协商缓存：避免改了 js/css 浏览器还在用旧文件
      const noCache = ['.html', '.js', '.css', '.json', '.webmanifest'].includes(ext);
      const headers = {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': noCache ? 'no-cache, must-revalidate' : 'public, max-age=86400',
      };
      res.writeHead(200, headers);
      res.end(buf);
    });
  });
}

/* ============ 启动 ============ */
const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname.startsWith('/api/')) {
    handleApi(req, res, url).catch(e => {
      console.error('API error:', e);
      sendJSON(res, 500, { ok: false, error: 'internal' });
    });
    return;
  }
  serveStatic(req, res, url);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`数谜 ShuMi 后端已启动: http://0.0.0.0:${PORT} (ROOT=${ROOT}, DATA_DIR=${DATA_DIR})`);
  console.log(`当前记录: ${data.playlog.length} 局游玩日志, ${Object.keys(data.players).length} 名玩家`);
});
