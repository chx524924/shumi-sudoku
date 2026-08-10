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

const PORT = process.env.PORT || 4000;
const ROOT = __dirname;                 // site/ 目录
// 数据目录：默认 site/data，云部署时可经环境变量指向持久化卷（如 Fly.io volume / Render Disk）
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const DATA_FILE = path.join(DATA_DIR, 'scores.json');

/* ============ 基础配置 ============ */
const BASE = {
  '入门': 500, '简单': 800, '中等': 1200, '困难': 1600,
  '每日数独': 2000, '每周数独': 2800, '每月数独': 4000,
};

// 每完成一局获得的基础算力值（按难度阶梯）
const LEVEL_BASE_POINTS = {
  '入门': 5, '简单': 10, '中等': 15, '困难': 20,
  '每日数独': 25, '每周数独': 30, '每月数独': 40,
};

// 每日 0 点结算：按当天名次发算力值奖励
function rankBonus(rank) {
  if (rank === 1) return 200;
  if (rank === 2) return 180;
  if (rank === 3) return 160;
  if (rank === 4) return 140;
  if (rank === 5) return 120;
  if (rank === 6) return 100;
  if (rank === 7) return 80;
  if (rank === 8) return 60;
  if (rank <= 20) return 50;
  if (rank <= 100) return 40;
  return 30;
}

function gameScore(level, time, mistakes) {
  const base = BASE[level] || 1600;
  return Math.max(0, base - mistakes * 100 - Math.floor(time / 3));
}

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

/* ============ 数据持久化 ============ */
function loadData() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      const obj = JSON.parse(raw);
      return {
        submissions: obj.submissions || [],
        players: obj.players || {},
        accounts: obj.accounts || {},
      };
    }
  } catch (e) {
    console.error('读取数据失败，使用空数据:', e.message);
  }
  return { submissions: [], players: {}, accounts: {} };
}

let data = loadData();

let saveTimer = null;
function saveData() {
  // 防抖写盘，避免高频 IO
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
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

/* ============ 排行榜 / 算力值计算 ============ */
// 某 UTC 日内，每个玩家的最佳成绩 { clientId: bestScore }
function dailyBestByPlayer(dayKey) {
  const map = {};
  for (const s of data.submissions) {
    if (utcDayKey(s.ts) !== dayKey) continue;
    if (!map[s.clientId] || s.score > map[s.clientId]) map[s.clientId] = s.score;
  }
  return map;
}

// 计算某玩家在某一天的排名（按最佳成绩降序）
function rankOnDay(clientId, dayKey) {
  const best = dailyBestByPlayer(dayKey);
  if (!(clientId in best)) return null;
  const sorted = Object.entries(best).sort((a, b) => b[1] - a[1]);
  return sorted.findIndex(([cid]) => cid === clientId) + 1;
}

// 玩家累计算力值：每完成一局 +1，加上每日结算奖励
function computeProfile(clientId) {
  const subs = data.submissions.filter(s => s.clientId === clientId);
  const games = subs.length;
  let bonusTotal = 0;
  const days = new Set(subs.map(s => utcDayKey(s.ts)));
  for (const d of days) {
    const rank = rankOnDay(clientId, d);
    if (rank) bonusTotal += rankBonus(rank);
  }
  const baseTotal = subs.reduce((sum, s) => sum + (LEVEL_BASE_POINTS[s.level] || 10), 0);
  const totalScore = baseTotal + bonusTotal;
  // 最佳单局
  let best = null;
  for (const s of subs) {
    if (!best || s.score > best.score) best = { time: s.time, level: s.level, score: s.score };
  }
  return { name: (data.players[clientId] && data.players[clientId].name) || '无名氏', games, totalScore, bonusTotal, best };
}

function getBoard(period, clientId) {
  const { start, end } = periodRange(period);
  const inRange = data.submissions.filter(s => s.ts >= start && s.ts < end);
  const bestByPlayer = {};
  for (const s of inRange) {
    if (!bestByPlayer[s.clientId] || s.score > bestByPlayer[s.clientId].score) {
      bestByPlayer[s.clientId] = {
        clientId: s.clientId,
        name: s.name,
        score: s.score,
        time: s.time,
        level: s.level,
      };
    }
  }
  const arr = Object.values(bestByPlayer).sort((a, b) => b.score - a.score || a.time - b.time);
  return arr.map((e, i) => ({ rank: i + 1, ...e, isMe: e.clientId === clientId }));
}

const FEED_VERBS = ['在', '征服了', '速通了', '拿下了', '攻克了'];
function getFeed(limit = 12) {
  const recent = data.submissions.slice(-limit).reverse();
  return recent.map(s => {
    const prof = computeProfile(s.clientId);
    const isRecord = prof.best && prof.best.score === s.score && prof.games === 1; // 简化：首局或最佳
    let text;
    if (isRecord) {
      text = `大神「${s.name}」在「${s.level}」数独中刷新了自己的纪录，成绩 ${s.score} 分！`;
    } else {
      text = `「${s.name}」刚刚完成了「${s.level}」数独，用时 ${fmtSec(s.time)}，得分 ${s.score}。`;
    }
    return {
      name: s.name,
      level: s.level,
      time: s.time,
      score: s.score,
      ts: s.ts,
      text,
    };
  });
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
  if (!full.startsWith(ROOT)) return null; // 防路径穿越
  return full;
}

/* ============ API 路由 ============ */
async function handleApi(req, res, url) {
  const route = url.pathname;

  // 健康检查
  if (route === '/api/health') return sendJSON(res, 200, { ok: true, players: Object.keys(data.players).length });

  // 登录 / 注册（昵称 + 密码，scrypt 加盐哈希）
  if (route === '/api/login' && req.method === 'POST') {
    const b = await readBody(req);
    const result = handleLogin(b.name, b.password);
    return sendJSON(res, 200, result);
  }

  // 提交成绩
  if (route === '/api/submit' && req.method === 'POST') {
    const b = await readBody(req);
    const clientId = String(b.clientId || '').slice(0, 64);
    const name = String(b.name || '无名氏').slice(0, 16) || '无名氏';
    const level = String(b.level || '困难');
    const time = Math.max(0, Math.floor(Number(b.time) || 0));
    const mistakes = Math.max(0, Math.floor(Number(b.mistakes) || 0));
    if (!clientId) return sendJSON(res, 400, { ok: false, error: 'missing clientId' });

    const score = gameScore(level, time, mistakes);
    const sub = {
      id: crypto.randomUUID(),
      clientId, name, level, time, mistakes, score,
      ts: Date.now(),
    };
    data.submissions.push(sub);
    data.players[clientId] = { name, lastSeen: Date.now() };
    saveData();

    const prof = computeProfile(clientId);
    return sendJSON(res, 200, {
      ok: true,
      score,
      profile: { name: prof.name, games: prof.games, totalScore: prof.totalScore, best: prof.best },
    });
  }

  // 排行榜
  if (route === '/api/board' && req.method === 'GET') {
    const period = ['day', 'week', 'month'].includes(url.searchParams.get('period')) ? url.searchParams.get('period') : 'day';
    const clientId = url.searchParams.get('clientId') || '';
    const board = getBoard(period, clientId).slice(0, 50);
    return sendJSON(res, 200, { ok: true, period, board });
  }

  // 动态 feed
  if (route === '/api/feed' && req.method === 'GET') {
    return sendJSON(res, 200, { ok: true, feed: getFeed(12) });
  }

  // 玩家档案（算力值 / 名次）
  if (route === '/api/me' && req.method === 'GET') {
    const clientId = url.searchParams.get('clientId') || '';
    if (!clientId) return sendJSON(res, 400, { ok: false, error: 'missing clientId' });
    const prof = computeProfile(clientId);
    const dayRank = rankOnDay(clientId, utcDayKey(Date.now()));
    return sendJSON(res, 200, {
      ok: true,
      profile: { name: prof.name, games: prof.games, totalScore: prof.totalScore, bonusTotal: prof.bonusTotal, best: prof.best, dayRank },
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
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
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
  console.log(`当前记录: ${data.submissions.length} 局, ${Object.keys(data.players).length} 名玩家`);
});
