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
const { execSync, exec } = require('child_process');

const PORT = process.env.PORT || 4000;
const ROOT = __dirname;                 // site/ 目录
// 数据目录：默认 site/data，云部署时可经环境变量指向持久化卷（如 Fly.io volume / Render Disk）
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const DATA_FILE = path.join(DATA_DIR, 'scores.json');
// 广告填充监测：浏览器把「请求→是否有素材」的结果回报到此文件，与成绩数据分开存放
const ADSTATS_FILE = path.join(DATA_DIR, 'adstats.json');

function loadAdStats() {
  try {
    if (fs.existsSync(ADSTATS_FILE)) {
      const o = JSON.parse(fs.readFileSync(ADSTATS_FILE, 'utf8'));
      return { days: o.days || {}, recent: Array.isArray(o.recent) ? o.recent.slice(-100) : [] };
    }
  } catch (e) {
    console.error('读取广告统计失败，使用空数据:', e.message);
  }
  return { days: {}, recent: [] };
}
let adStats = loadAdStats();
let adStatsSaveTimer = null;
function saveAdStats() {
  if (adStatsSaveTimer) return;
  adStatsSaveTimer = setTimeout(function () {
    adStatsSaveTimer = null;
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = ADSTATS_FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(adStats, null, 2));
      fs.renameSync(tmp, ADSTATS_FILE);
    } catch (e) {
      console.error('写广告统计失败:', e.message);
    }
  }, 500);
}
function localDayKey(ts) {
  const d = new Date(ts);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

/* ============ 计分说明 ============
 * 成绩仅以「完成用时（秒）」衡量，越快越好；不再使用积分 / 算力值。
 */

/* ============ 账号 / 密码 ============ */
// 密码用 scrypt 加盐哈希存储，绝不明文保存
function makeSalt() { return crypto.randomBytes(16).toString('hex'); }
function hashPassword(pw, salt) { return crypto.scryptSync(String(pw), salt, 64).toString('hex'); }

// 登录 / 注册合一：昵称不存在则注册，存在则校验密码。
// 身份以 users.json 的 uid 为准（clientId 只是设备号，见「用户库」一节）。
function handleLogin(name, password, clientId) {
  name = String(name || '').trim().slice(0, 16);
  const pw = String(password || '');
  if (!name) return { ok: false, error: '请填写昵称' };
  if (!pw) return { ok: false, error: '请填写密码' };
  const cid = String(clientId || '').slice(0, 64);
  let uid = findUidByName(name);
  let registered = false;
  let u;
  if (uid) {
    u = users.byUid[uid];
    if (u.hash) {
      if (!safeEqual(hashPassword(pw, u.salt), u.hash)) return { ok: false, error: '密码错误' };
    } else {
      if (pw.length < 6 || pw.length > 128) return { ok: false, error: '新密码需 6~128 位' };
      // 只有游客记录、尚未设密码的老昵称：首次登录即设密码
      u.salt = makeSalt();
      u.hash = hashPassword(pw, u.salt);
      registered = true;
    }
  } else {
    if (pw.length < 6 || pw.length > 128) return { ok: false, error: '新密码需 6~128 位' };
    uid = newUid();
    u = blankUser(uid, name);
    u.salt = makeSalt();
    u.hash = hashPassword(pw, u.salt);
    users.byUid[uid] = u;
    registered = true;
  }
  u.lastLoginAt = Date.now();
  if (cid) {
    linkClient(uid, cid);        // 同一台设备换账号：设备号跟随当前登录者
    claimGuestRecords(uid, cid); // 把登录前的游客成绩并入该账号
  }
  saveUsers();
  return {
    ok: true, name: u.name, uid, registered,
    tier: u.afdian.tier, expiresAt: u.afdian.expiresAt,
  };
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

/* ============ 用户库（uid 主键 / 多设备合并 / 权益） ============
 * 为什么需要：playlog 以 clientId（浏览器 UUID）为身份，而账号只按昵称存密码，
 * 两者没有绑定 → 换设备即换人，成绩分裂、积分/权益/勋章无处挂。
 * users.json 用 uid 做唯一身份，把同一玩家的多个 clientId 收进 linkedClients。
 */
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const Score = require(path.join(ROOT, 'js', 'score.js'));

let users = { byUid: {}, byClient: {} };

function newUid() { return 'u_' + crypto.randomBytes(5).toString('hex'); }

function blankUser(uid, name) {
  return {
    uid,
    name,
    nameLower: String(name).toLowerCase(),
    salt: '',
    hash: '',
    email: '',        // 找回密码用（可选填写，未填写不影响游玩）
    emailLower: '',
    emailAt: 0,       // 最近一次设置/修改邮箱的时间
    createdAt: Date.now(),
    lastLoginAt: 0,
    linkedClients: [],
    afdian: { tier: 'free', expiresAt: 0, source: '', orderIds: [] },
  };
}

function rebuildClientIndex() {
  const idx = {};
  for (const uid of Object.keys(users.byUid)) {
    const u = users.byUid[uid];
    for (const c of (u.linkedClients || [])) idx[c] = uid;
  }
  users.byClient = idx;
}

let userSaveTimer = null;
function saveUsers() {
  if (userSaveTimer) return;
  userSaveTimer = setTimeout(() => {
    userSaveTimer = null;
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = USERS_FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ version: 2, byUid: users.byUid }, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, USERS_FILE);
    } catch (e) { console.error('用户库写盘失败:', e.message); }
  }, 300);
}

function findUidByName(name) {
  const key = String(name || '').trim().toLowerCase();
  if (!key) return '';
  for (const uid of Object.keys(users.byUid)) {
    if (users.byUid[uid].nameLower === key) return uid;
  }
  return '';
}

// 设备号 → uid（未登录/未登记返回空串）
function uidOfClient(clientId) {
  if (!clientId) return '';
  return users.byClient[clientId] || '';
}

function linkClient(uid, clientId) {
  if (!clientId || !users.byUid[uid]) return;
  for (const k of Object.keys(users.byUid)) {
    if (k === uid) continue;
    const u = users.byUid[k];
    const i = (u.linkedClients || []).indexOf(clientId);
    if (i >= 0) u.linkedClients.splice(i, 1);
  }
  const me = users.byUid[uid];
  if (!me.linkedClients) me.linkedClients = [];
  if (!me.linkedClients.includes(clientId)) me.linkedClients.push(clientId);
  rebuildClientIndex();
}

// 把该设备上「未登录时」产生的成绩并入账号（幂等，只动 g_ 前缀）
function claimGuestRecords(uid, clientId) {
  if (!uid || !clientId) return 0;
  const guest = 'g_' + clientId;
  let n = 0;
  for (const s of data.playlog) {
    if (s.uid === guest) { s.uid = uid; n++; }
  }
  if (n) { saveData(); invalidateAgg(); }
  return n;
}

// 老数据迁移：accounts(昵称+哈希) + players(clientId→昵称) + playlog → users
function migrateUsers() {
  const byUid = {};
  const nameIndex = {};
  for (const name of Object.keys(data.accounts || {})) {
    const acc = data.accounts[name] || {};
    const uid = newUid();
    const u = blankUser(uid, name);
    u.salt = acc.salt || '';
    u.hash = acc.hash || '';
    byUid[uid] = u;
    nameIndex[u.nameLower] = uid;
  }
  for (const cid of Object.keys(data.players || {})) {
    const name = String((data.players[cid] || {}).name || '').trim().slice(0, 16);
    if (!name) continue;
    const key = name.toLowerCase();
    let uid = nameIndex[key];
    if (!uid) {
      uid = newUid();
      byUid[uid] = blankUser(uid, name);
      nameIndex[key] = uid;
    }
    const u = byUid[uid];
    if (!u.linkedClients.includes(cid)) u.linkedClients.push(cid);
  }
  users.byUid = byUid;
  rebuildClientIndex();
  let fixed = 0;
  for (const s of data.playlog) {
    if (s.uid) continue;
    s.uid = users.byClient[s.clientId] || ('g_' + (s.clientId || 'anon'));
    fixed++;
  }
  saveUsers();
  saveData();
  console.log(`[users] 迁移完成：${Object.keys(byUid).length} 个用户，回填 ${fixed} 条成绩 uid`);
  return fixed;
}

function ensureUsers() {
  let loaded = null;
  try {
    if (fs.existsSync(USERS_FILE)) loaded = JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
  } catch (e) { console.error('读取用户库失败，将重建:', e.message); }
  if (loaded && loaded.byUid) {
    users.byUid = loaded.byUid;
    rebuildClientIndex();
    let fixed = 0;
    for (const s of data.playlog) {
      if (!s.uid) { s.uid = uidOfClient(s.clientId) || ('g_' + (s.clientId || 'anon')); fixed++; }
    }
    if (fixed) saveData();
    console.log(`[users] 已加载 ${Object.keys(users.byUid).length} 个用户${fixed ? `，回填 ${fixed} 条旧成绩` : ''}`);
    return;
  }
  migrateUsers();
}

/* ============ 爱发电赞助 / 兑换码 ============
 * 链路：爱发电后台「自动发货」把兑换码发给付款用户 → 用户回站内兑换 →
 *       服务端校验一次性 → 写 users.afdian（tier + expiresAt）。
 * 不走爱发电开放接口（无官方 Webhook，只能轮询），零密钥、零回调。
 */
const CODES_FILE = path.join(DATA_DIR, 'codes.json');
const TIERS = {
  free: { name: '免费', rank: 0, price: 0, days: 0, tips: '基础玩法与每日谜题' },
  bronze: { name: '青铜发电', rank: 1, price: 5, days: 30, tips: '解锁当月全部历史谜题' },
  silver: { name: '白银发电', rank: 2, price: 15, days: 30, tips: '解锁全部历史谜题 + AO 全榜数据' },
  gold: { name: '黄金发电', rank: 3, price: 30, days: 30, tips: '全部权益 + 每月 3 次提示 + 金色主页边框' },
  founder: { name: '创始会员', rank: 2, price: 39.9, days: 3650, tips: '永久白银权益 + 绝版「创始者」章' },
};

let codes = {};
function loadCodes() {
  try {
    if (fs.existsSync(CODES_FILE)) codes = JSON.parse(fs.readFileSync(CODES_FILE, 'utf8')) || {};
  } catch (e) { console.error('读取兑换码失败:', e.message); codes = {}; }
}
let codeSaveTimer = null;
function saveCodes() {
  if (codeSaveTimer) return;
  codeSaveTimer = setTimeout(() => {
    codeSaveTimer = null;
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = CODES_FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(codes, null, 1), { mode: 0o600 });
      fs.renameSync(tmp, CODES_FILE);
    } catch (e) { console.error('兑换码写盘失败:', e.message); }
  }, 300);
}

// 兑换频率限制（内存版，重启即清空；防暴力猜码）
const redeemHits = Object.create(null);
function redeemAllowed(uid) {
  const now = Date.now();
  const arr = (redeemHits[uid] || []).filter(t => now - t < 60000);
  if (arr.length >= 5) return false;
  arr.push(now);
  redeemHits[uid] = arr;
  return true;
}

function tierExpired(u) {
  const a = u && u.afdian;
  if (!a || !a.tier || a.tier === 'free') return true;
  return a.expiresAt ? a.expiresAt < Date.now() : false;
}
function effectiveTier(u) { return tierExpired(u) ? 'free' : (u.afdian.tier || 'free'); }

function redeemCode(code, uid) {
  code = String(code || '').trim().toUpperCase().replace(/[\s-]/g, '');
  if (!/^[A-Z0-9]{12,24}$/.test(code)) return { ok: false, error: '兑换码格式不对' };
  const rec = codes[code];
  if (!rec) return { ok: false, error: '兑换码无效' };       // 不复述具体原因，防枚举
  if (rec.usedBy) return { ok: false, error: '兑换码已被使用' };
  const u = users.byUid[uid];
  if (!u) return { ok: false, error: '用户不存在' };
  const t = TIERS[rec.tier] ? rec.tier : 'bronze';
  const days = Number(rec.days) > 0 ? Number(rec.days) : (TIERS[t].days || 30);
  const now = Date.now();
  const base = Math.max(now, u.afdian.expiresAt || 0);   // 续费不吞剩余时长
  u.afdian.tier = (TIERS[u.afdian.tier] && TIERS[u.afdian.tier].rank > TIERS[t].rank && !tierExpired(u))
    ? u.afdian.tier : t;
  u.afdian.expiresAt = base + days * 86400000;
  u.afdian.source = 'code';
  u.afdian.orderIds = (u.afdian.orderIds || []).concat([code]).slice(-20);
  rec.usedBy = uid;
  rec.usedAt = now;
  saveUsers();
  saveCodes();
  return { ok: true, tier: u.afdian.tier, tierName: TIERS[u.afdian.tier].name, expiresAt: u.afdian.expiresAt };
}


/* ============ 排名预聚合（积分榜） ============
 * 排名页要算 21 个游戏 × ~10 个难度 × 4 个榜 ≈ 800+ 个格子，
 * 每次请求全表扫会卡死，因此把 boards 预聚合成 agg，通关后失效重建。
 */
const GAME_ORDER = ['nonogram', 'sudoku', 'genius', 'thermometers', 'slant', 'lightup',
  'slitherlink', 'bridges', 'kakuro', 'killer', 'vx', 'outside', 'consecutive',
  'nonconsecutive', 'jigsaw', 'diagonal', 'pyramid', 'pyramid-diag', 'honeycomb',
  'windoku', 'window-diag'];
const GAME_NAMES = {
  nonogram: '数织', sudoku: '标准数独', genius: '九联数独', thermometers: '温度计',
  slant: '划斜线', lightup: '点灯', slitherlink: '数回', bridges: '搭桥', kakuro: '数和',
  killer: '杀手数独', vx: 'VX 数独', outside: '外提示数独', consecutive: '连续数独',
  nonconsecutive: '不连续数独', jigsaw: '锯齿数独', diagonal: '对角线数独',
  pyramid: '金字塔数独', 'pyramid-diag': '金字塔对角线数独', honeycomb: '蜂巢数独',
  windoku: '窗口数独', 'window-diag': '窗口对角线数独',
};

function isPeriodLevel(lv) { return /每日|每周|每月/.test(String(lv || '')); }

/* 历史脏难度：早期版本残留的「裸档位名」（无尺寸前缀），现已从难度清单下线。
 * 它们只会在个人档案里多出一列、且让「总分」与可见表格对不上，故统一清除：
 *   ① 启动时把对应游玩记录删掉（幂等）；
 *   ② 档案页构建时再兜底过滤一次，保证即使没重启也不显示。 */
const DIRTY_LEVELS = { kakuro: ['简单', '中等', '困难'] };

function isDirtyLevel(game, lv) {
  const list = DIRTY_LEVELS[game];
  return !!list && list.indexOf(String(lv || '')) >= 0;
}

function purgeDirtyLevels() {
  if (!Array.isArray(data.playlog)) return 0;
  const before = data.playlog.length;
  data.playlog = data.playlog.filter(s => !isDirtyLevel(s.game, s.level));
  const n = before - data.playlog.length;
  if (n) {
    invalidateAgg();
    saveData();
    console.log(`[clean] 已清除 ${n} 条脏难度游玩记录（如 数和·简单）`);
  }
  return n;
}


// 成绩有效性：服务端唯一口径（原榜单 <2s、AO 榜 <10s 两套阈值已统一）
const MIN_TIME = 2;
const MAX_TIME = 86400; // 24h 上限，防异常值
function isValidRun(s) {
  if (!s || !s.completed || s.time == null) return false;
  const t = Number(s.time);
  return Number.isFinite(t) && t >= MIN_TIME && t <= MAX_TIME;
}

let levelsCache = null, levelsMtime = 0;
function loadLevelsManifest() {
  const f = path.join(ROOT, 'data', 'levels.json');
  try {
    const st = fs.statSync(f);
    if (levelsCache && st.mtimeMs === levelsMtime) return levelsCache;
    const j = JSON.parse(fs.readFileSync(f, 'utf8'));
    levelsMtime = st.mtimeMs;
    levelsCache = (j && j.games) || {};
    return levelsCache;
  } catch (e) {
    return levelsCache || {};
  }
}

let agg = null;
function invalidateAgg() { agg = null; }

function buildAgg() {
  const groups = Object.create(null);
  const names = Object.create(null);
  for (const s of data.playlog) {
    if (!isValidRun(s)) continue;
    const lv = String(s.level || '');
    if (!lv || isPeriodLevel(lv)) continue;          // 每日/每周/每月不进积分表
    const g = String(s.game || '');
    if (!g) continue;
    const uid = s.uid || ('g_' + s.clientId);
    names[uid] = s.name || names[uid] || '无名氏';
    const key = g + '\u0001' + lv;
    if (!groups[key]) groups[key] = { game: g, level: lv, byUid: Object.create(null) };
    const b = groups[key].byUid[uid] ||
      (groups[key].byUid[uid] = { uid, times: [] });
    b.times.push(Number(s.time));
  }
  const out = { games: Object.create(null), totals: [], totalPlayers: 0, builtAt: Date.now() };
  const totalByUid = Object.create(null);

  for (const key of Object.keys(groups)) {
    const gr = groups[key];
    const uids = Object.keys(gr.byUid);
    const boards = {};
    // 最佳：单人单难度最快一局
    const bestItems = uids.map(u => ({
      uid: u, name: names[u], v: Math.min.apply(null, gr.byUid[u].times),
    }));
    boards.best = Score.rankBoard(bestItems);
    // AO3 / AO5 / AO12：取最快 N 局的均值，局数不足不上榜
    for (const n of [3, 5, 12]) {
      const items = [];
      for (const u of uids) {
        const ts = gr.byUid[u].times.slice().sort((a, b) => a - b).slice(0, n);
        if (ts.length < n) continue;
        const avg = ts.reduce((a, b) => a + b, 0) / n;
        items.push({ uid: u, name: names[u], v: Math.round(avg * 10) / 10 });
      }
      boards['ao' + n] = Score.rankBoard(items);
    }
    if (!out.games[gr.game]) out.games[gr.game] = Object.create(null);
    out.games[gr.game][gr.level] = boards;
    for (const mode of Object.keys(boards)) {
      for (const e of boards[mode]) totalByUid[e.uid] = (totalByUid[e.uid] || 0) + e.score;
    }
  }

  const arr = Object.keys(totalByUid).map(u => ({
    uid: u, name: names[u] || '无名氏', score: Math.round(totalByUid[u] * 100) / 100,
  })).sort((a, b) => (b.score - a.score) || a.uid.localeCompare(b.uid));
  let rank = 0, prev = null;
  arr.forEach((e, i) => {
    if (prev === null || e.score !== prev) { rank = i + 1; prev = e.score; }
    e.rank = rank;
  });
  out.totals = arr;
  out.totalPlayers = arr.length;

  // 单个游戏的总分榜（对应截图里「slant 16.186 · 432/9673」）
  out.gameTotals = Object.create(null);
  for (const g of Object.keys(out.games)) {
    const m = Object.create(null);
    for (const lv of Object.keys(out.games[g])) {
      const boards = out.games[g][lv];
      for (const mode of Object.keys(boards)) {
        for (const e of boards[mode]) m[e.uid] = (m[e.uid] || 0) + e.score;
      }
    }
    const ga = Object.keys(m).map(u => ({ uid: u, score: Math.round(m[u] * 100) / 100 }))
      .sort((a, b) => (b.score - a.score) || a.uid.localeCompare(b.uid));
    let r = 0, pv = null;
    ga.forEach((e, i) => {
      if (pv === null || e.score !== pv) { r = i + 1; pv = e.score; }
      e.rank = r;
    });
    out.gameTotals[g] = ga;
  }
  return out;
}

function getAgg() {
  if (!agg) agg = buildAgg();
  return agg;
}

function playerNameOf(uid) {
  if (!uid) return '无名氏';
  const u = users.byUid[uid];
  if (u && u.name) return u.name;
  for (let i = data.playlog.length - 1; i >= 0; i--) {
    const s = data.playlog[i];
    if ((s.uid || ('g_' + s.clientId)) === uid && s.name) return s.name;
  }
  return '无名氏';
}

// 个人排名页数据：每游戏一张表，行=最佳/AO3/AO5/AO12/合计，列=非周期难度
function buildProfile(uid) {
  const a = getAgg();
  const manifest = loadLevelsManifest();
  const games = [];
  let grand = 0;
  for (const g of GAME_ORDER) {
    const raw = manifest[g] || [];
    const lvs = raw.filter(l => l && !isPeriodLevel(l));
    if (!lvs.length) continue;
    // 题库里出现过、但难度清单里没有的旧档位名（如「简单」vs「5x5 简单」）也要成列，
    // 否则这些成绩会算进总分却看不到，表格与总分对不上；脏难度（见 DIRTY_LEVELS）除外。
    const extra = Object.keys(a.games[g] || {})
      .filter(lv => lvs.indexOf(lv) < 0 && !isPeriodLevel(lv) && !isDirtyLevel(g, lv))
      .sort();
    const cols = lvs.concat(extra);
    const cells = {};
    let gameSum = 0;
    for (const lv of cols) {
      const boards = (a.games[g] || {})[lv] || {};
      const cell = { level: lv, best: null, ao3: null, ao5: null, ao12: null, sum: 0 };
      for (const mode of ['best', 'ao3', 'ao5', 'ao12']) {
        const e = Score.findMe(boards[mode], uid);
        if (!e) continue;
        cell[mode] = { score: e.score, rank: e.rank, total: e.total, v: e.v };
        cell.sum += e.score;
      }
      cell.sum = Math.round(cell.sum * 100) / 100;
      gameSum += cell.sum;
      cells[lv] = cell;
    }
    gameSum = Math.round(gameSum * 100) / 100;
    grand += gameSum;
    const gt = (a.gameTotals[g] || []).filter(e => e.uid === uid)[0] || null;
    games.push({
      game: g, name: GAME_NAMES[g] || g, levels: cols, cells,
      sum: gameSum,
      rank: gt ? gt.rank : null,
      players: (a.gameTotals[g] || []).length,
    });
  }
  const me = a.totals.filter(t => t.uid === uid)[0] || null;
  return {
    user: {
      uid,
      name: playerNameOf(uid),
      email: (users.byUid[uid] && users.byUid[uid].email) || '',
      tier: users.byUid[uid] ? effectiveTier(users.byUid[uid]) : 'free',
      expiresAt: (users.byUid[uid] && users.byUid[uid].afdian.expiresAt) || 0,
    },
    totals: {
      score: Math.round(grand * 100) / 100,
      rank: me ? me.rank : null,
      players: a.totalPlayers,
    },
    games,
    builtAt: a.builtAt,
  };
}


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

// 动态里的难度文案：周期谜题补「谜题」二字，尺寸难度去掉多余空格（30x30 困难）
function feedLevelLabel(lv) {
  const s = String(lv || '').trim();
  if (!s) return '';
  if (/^(每日|每周|每月)$/.test(s)) return s + '谜题';
  return s.replace(/\s+/g, ' ').replace(/(\d+)\s*[xX×]\s*(\d+)/g, '$1x$2').trim();
}

// 动态里的游戏名称：优先用统一中文名，未知/缺失回退「数谜」
function feedGameLabel(game) {
  return GAME_NAMES[String(game || '')] || '数谜';
}

function getFeed(limit = 12) {
  const recent = data.playlog.filter(s => s.completed).slice(-limit).reverse();
  return recent.map(s => {
    const game = feedGameLabel(s.game);
    const lv = feedLevelLabel(s.level);
    return {
      name: s.name,
      game,
      level: s.level,
      time: s.time,
      ts: s.ts,
      text: lv
        ? `「${s.name}」刚刚完成了「${lv}」${game}，用时 ${fmtSec(s.time)}。`
        : `「${s.name}」刚刚完成了${game}，用时 ${fmtSec(s.time)}。`,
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
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

function sendJSON(res, code, obj, extraHeaders) {
  const body = JSON.stringify(obj);
  const headers = Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff' }, extraHeaders || {});
  res.writeHead(code, headers);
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

/* ============ 自动部署（GitHub / Gitee WebHook） ============
 * 推送后，GitHub（或旧的 Gitee）自动 POST 到本接口 → 拉取最新代码 → 重启服务（若用 PM2）。
 * 校验：
 *  - GitHub：X-Hub-Signature-256 为用 WebHook Secret 对原始请求体做的 HMAC-SHA256；
 *    只部署 main 分支（ref=refs/heads/main），其他分支与 ping 事件直接返回 200 不部署。
 *  - Gitee（过渡期兼容）：X-Gitee-Token 请求头需与本机密钥一致。
 * 密钥优先级：环境变量 DEPLOY_TOKEN > site/deploy.secret 文件（已被 .gitignore 排除，不入库）。
 * GitHub WebHook 的 Secret 就填这同一把密钥。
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

// 读取原始请求体（Buffer），GitHub 签名校验必须用未解析的原始字节
function readRawBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    req.on('data', c => { size += c.length; if (size > 1e6) { req.destroy(); resolve(Buffer.alloc(0)); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', () => resolve(Buffer.alloc(0)));
  });
}

// 常量时间比较两个字符串，避免令牌被逐字符试探
function safeEqualStr(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// 服务器连 github.com:443 时好时坏（2026-12-15、12-17 多次部署都卡在这里），
// 单次 pull 失败就放弃会让 webhook 显示成功、线上却没更新，只能人工进宝塔重拉。
// 改为后台异步重试：间隔逐步拉长（15/30/60/120/240 秒），期间不阻塞网站正常访问；
// 拉到新代码才重启。另加每 10 分钟一次的自检：发现远端 main 比本地新就自动补拉，
// 这样即使某次 webhook 的重试全军覆没，网络恢复后也会自己追上，不用人工进宝塔。
const PULL_RETRY_DELAYS = [15000, 30000, 60000, 120000, 240000];
let pullInFlight = false;
let pullPending = false;
function pullCodeWithRetry(attempt = 1) {
  if (pullInFlight && attempt === 1) { pullPending = true; return; } // 防两个 pull 撞 git 锁
  pullInFlight = true;
  const repoRoot = path.join(ROOT, '..'); // 仓库根目录（含 site/ 子目录）
  // 仅快进合并，避免服务器端有本地改动时产生冲突把服务搞挂
  exec('git pull --ff-only', { cwd: repoRoot, timeout: 90000, encoding: 'utf8' }, (err, stdout, stderr) => {
    if (!err) {
      pullInFlight = false;
      const out = String(stdout || '').trim();
      console.log(`[deploy] git pull 完成（第 ${attempt} 次）:`, out);
      if (!/Already up to date|已经是最新的|已是最新/.test(out)) restartService();
      if (pullPending) { pullPending = false; pullCodeWithRetry(); }
      return;
    }
    const detail = String(stderr || err.message || err).trim().split('\n').pop();
    if (attempt <= PULL_RETRY_DELAYS.length) {
      const wait = PULL_RETRY_DELAYS[attempt - 1];
      console.error(`[deploy] git pull 第 ${attempt} 次失败：${detail}，${wait / 1000} 秒后重试`);
      setTimeout(() => pullCodeWithRetry(attempt + 1), wait);
    } else {
      pullInFlight = false;
      console.error(`[deploy] git pull 连续 ${attempt} 次失败，放弃本次部署（10 分钟自检会再补拉）：${detail}`);
      if (pullPending) { pullPending = false; pullCodeWithRetry(); }
    }
  });
}

// 部署自检：每 10 分钟 fetch 一次，远端 main 严格领先本地时自动补拉。
// 本地领先或分叉时不动（避免把服务器上的手工改动冲掉），只在日志留痕。
function deploySelfHeal() {
  if (pullInFlight) return;
  const repoRoot = path.join(ROOT, '..');
  if (!fs.existsSync(path.join(repoRoot, '.git'))) return;
  exec('git fetch origin main', { cwd: repoRoot, timeout: 90000, encoding: 'utf8' }, (err) => {
    if (err) return; // 网络抽风时静默，等下一轮
    exec('git merge-base --is-ancestor HEAD origin/main && git rev-parse HEAD origin/main',
      { cwd: repoRoot, timeout: 15000, encoding: 'utf8' }, (err2, stdout) => {
        if (err2) return;
        const [head, remote] = String(stdout || '').trim().split('\n');
        if (head && remote && head !== remote) {
          console.log('[deploy] 自检发现远端有新提交，自动补拉');
          pullCodeWithRetry();
        }
      });
  });
}
// 只在正式服务器上自检（以 deploy.secret 存在为准），本地开发跑 server.js 时不自动拉代码
if (fs.existsSync(path.join(ROOT, 'deploy.secret'))) {
  setInterval(deploySelfHeal, 10 * 60 * 1000).unref();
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

/* ============ 百度搜索资源平台 · 普通收录 API 推送 ============
 * 服务端代发：token 只落盘 data/baidu-push.json（data/ 目录静态访问已被封禁），不下发前端。
 * 官方接口：POST http://data.zz.baidu.com/urls?site=<站点>&token=<16位token>
 * text/plain 请求体，每行一个完整 URL，每次最多 2000 条。
 */
const BAIDU_PUSH_FILE = path.join(DATA_DIR, 'baidu-push.json');
const BAIDU_PUSH_HISTORY = path.join(DATA_DIR, 'baidu-push-history.json');
const BAIDU_PUSH_API = process.env.BAIDU_PUSH_API || 'http://data.zz.baidu.com/urls'; // 可用环境变量指向测试 mock
const BAIDU_SITE_DEFAULT = '51congming.com';

// 单批调用百度接口：返回 { status, result }；网络异常/超时返回 status=0 且 result=null
async function callBaiduPush(cfg, urls) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const r = await fetch(`${BAIDU_PUSH_API}?site=${encodeURIComponent(cfg.site)}&token=${encodeURIComponent(cfg.token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain', 'User-Agent': 'curl/7.12.1' },
      body: urls.join('\n'),
      signal: ctrl.signal,
    });
    const text = await r.text();
    let result;
    try { result = JSON.parse(text); } catch { result = { raw: String(text).slice(0, 500) }; }
    return { status: r.status, result };
  } catch (e) {
    return { status: 0, result: null, error: e.name === 'AbortError' ? '超时（20 秒）' : e.message };
  } finally { clearTimeout(timer); }
}
function baiduPushSucceeded(r) {
  return r.status === 200 && r.result && typeof r.result.success === 'number';
}
function baiduPushError(r) {
  if (r.error) return '请求百度接口失败：' + r.error;
  if (r.result && r.result.message) return `百度返回 ${r.result.error || r.status}：${r.result.message}`;
  return `百度返回 HTTP ${r.status}`;
}

function loadBaiduPushConfig() {
  try {
    const c = JSON.parse(fs.readFileSync(BAIDU_PUSH_FILE, 'utf8'));
    return { site: String(c.site || BAIDU_SITE_DEFAULT), token: String(c.token || ''), updatedAt: Number(c.updatedAt) || 0 };
  } catch { return { site: BAIDU_SITE_DEFAULT, token: '', updatedAt: 0 }; }
}
function loadBaiduPushHistory() {
  try {
    const h = JSON.parse(fs.readFileSync(BAIDU_PUSH_HISTORY, 'utf8'));
    return Array.isArray(h) ? h.slice(0, 30) : [];
  } catch { return []; }
}
function saveBaiduPushJson(file, obj) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
}
function maskBaiduToken(t) {
  return t ? String(t).slice(0, 4) + '****' + String(t).slice(-4) : '';
}
function baiduPushState() {
  const c = loadBaiduPushConfig();
  const history = loadBaiduPushHistory();
  const lastPushed = {};
  for (const h of history) {
    if (!h.ok || !Array.isArray(h.urls)) continue;
    for (const u of h.urls) if (!lastPushed[u]) lastPushed[u] = h.time;
  }
  let pages = [];
  try {
    const xml = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
    pages = Array.from(xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/gi), m => m[1].trim())
      .filter((u, i, arr) => /^https?:\/\//i.test(u) && arr.indexOf(u) === i)
      .map(u => ({ url: u, lastPushed: lastPushed[u] || null }));
  } catch {}
  return {
    site: c.site, tokenSet: !!c.token, tokenMask: maskBaiduToken(c.token), updatedAt: c.updatedAt,
    pages,
    history: history.map(h => ({ time: h.time, count: h.count, ok: h.ok, status: h.status, result: h.result })),
  };
}

/* ============ 超级管理员（在线经营看板 /admin.html） ============
 * 会话：HttpOnly + SameSite=Strict Cookie，HMAC-SHA256 签名，7 天有效。
 * 签名密钥只存在于进程内存（不写文件、不入库、不依赖 deploy.secret）：
 * 服务重启或改密后旧会话立即失效，需重新登录 —— 安全优先。
 * 初始凭据在代码里只存 scrypt 盐+哈希（明文不在仓库）；首次登录后请立即改密，
 * 改密结果写入 site/admin.secret（.gitignore 排除），内置凭据随即永久失效。
 */
const ADMIN_FILE = path.join(ROOT, 'admin.secret');
const ADMIN_COOKIE = 'shumi_admin';
const ADMIN_TTL = 7 * 24 * 3600 * 1000;
const BUILTIN_ADMIN = {
  user: 'admin',
  salt: 'c504081ab26125d942b8b811a77cb990',
  hash: 'cfd5a984483c7c6b263005be3e014a3ac86801a527c6932278002742301e5d8b32bc622357513f3694c207e5e59d54789438eca70fdcc7a7db699df105d1cfdb',
};
const ADMIN_SESSION_KEY = crypto.randomBytes(32);
const ReportCore = require(path.join(ROOT, 'tools', 'report-core.cjs'));

function loadAdminState() {
  try {
    const a = JSON.parse(fs.readFileSync(ADMIN_FILE, 'utf8'));
    if (a && a.user && a.salt && a.hash) return {
      user: String(a.user).slice(0, 32), salt: String(a.salt), hash: String(a.hash),
      ver: Math.max(1, Number(a.ver) || 1), custom: true,
    };
  } catch {}
  return { user: BUILTIN_ADMIN.user, salt: BUILTIN_ADMIN.salt, hash: BUILTIN_ADMIN.hash, ver: 1, custom: false };
}
let adminState = loadAdminState();

function adminSign(p) { return crypto.createHmac('sha256', ADMIN_SESSION_KEY).update(p).digest('base64url'); }
function adminToken() {
  const p = Buffer.from(JSON.stringify({ u: adminState.user, v: adminState.ver, exp: Date.now() + ADMIN_TTL })).toString('base64url');
  return p + '.' + adminSign(p);
}
function adminSession(req) {
  const raw = String(req.headers.cookie || '');
  const m = raw.match(new RegExp('(?:^|;\\s*)' + ADMIN_COOKIE + '=([^;]+)'));
  if (!m) return null;
  const parts = m[1].split('.');
  if (parts.length !== 2) return null;
  const a = Buffer.from(parts[1]), b = Buffer.from(adminSign(parts[0]));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (p.u !== adminState.user || p.v !== adminState.ver || !(p.exp > Date.now())) return null;
    return p.u;
  } catch { return null; }
}
function adminSetCookie(req, token, maxAge) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const host = String(req.headers.host || '').split(':')[0].toLowerCase();
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  // 线上反代有时不传 x-forwarded-proto：非本机域名一律按 https 处理，确保 Cookie 带 Secure
  const secure = (proto === 'https' || req.socket.encrypted || (!isLocal && !proto)) ? '; Secure' : '';
  return `${ADMIN_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}
function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
const adminFails = new Map();   // 登录失败限速：同 IP 5 次锁 10 分钟
const loginFails = new Map();   // 玩家登录失败限速：同 IP+昵称 10 次锁 10 分钟
function adminClientIp(req) {
  const ra = String(req.socket.remoteAddress || '');
  // 只有请求确实来自本机反代时才采信 X-Forwarded-For，避免直连攻击者伪造头绕过限速
  if (ra === '127.0.0.1' || ra === '::1' || ra === '::ffff:127.0.0.1') {
    const xf = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (xf) return 'xf:' + xf;
  }
  return ra || '?';
}
function adminBlockSec(ip) {
  const r = adminFails.get(ip);
  if (!r) return 0;
  // until 只在触发锁定后才有值；计数未满 5 次时 until=0，不能当成「已过期」把计数清掉
  if (r.until && Date.now() > r.until) { adminFails.delete(ip); return 0; }
  if (r.until && r.n >= 5) return Math.ceil((r.until - Date.now()) / 1000);
  return 0;
}
function adminRecordFail(ip) {
  const r = adminFails.get(ip) || { n: 0, until: 0 };
  r.n += 1;
  if (r.n >= 5) r.until = Date.now() + 10 * 60 * 1000;
  adminFails.set(ip, r);
}
function sendAdmin(res, code, obj, cookie) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    'X-Content-Type-Options': 'nosniff',
  };
  if (cookie) headers['Set-Cookie'] = cookie;
  res.writeHead(code, headers);
  res.end(JSON.stringify(obj));
}

async function handleAdminApi(req, res, url, route) {
  // 登录（唯一免鉴权接口）
  if (route === '/api/admin/login' && req.method === 'POST') {
    const ip = adminClientIp(req);
    const blocked = adminBlockSec(ip);
    if (blocked) return sendAdmin(res, 429, { ok: false, error: `尝试过多，请 ${blocked} 秒后再试` });
    const b = await readBody(req);
    const u = String(b.user || '').trim().slice(0, 32);
    const p = String(b.password || '');
    const ok = safeEqual(u, adminState.user) && safeEqual(hashPassword(p, adminState.salt), adminState.hash);
    if (!ok) { adminRecordFail(ip); return sendAdmin(res, 401, { ok: false, error: '账号或密码错误' }); }
    adminFails.delete(ip);
    return sendAdmin(res, 200, { ok: true, user: adminState.user, mustChange: !adminState.custom },
      adminSetCookie(req, adminToken(), Math.floor(ADMIN_TTL / 1000)));
  }

  // 以下全部要求有效会话
  const sess = adminSession(req);
  if (!sess) return sendAdmin(res, 401, { ok: false, error: '未登录或会话已过期' });

  if (route === '/api/admin/me' && req.method === 'GET') {
    return sendAdmin(res, 200, { ok: true, user: sess, mustChange: !adminState.custom, ver: adminState.ver });
  }
  if (route === '/api/admin/logout' && req.method === 'POST') {
    return sendAdmin(res, 200, { ok: true }, adminSetCookie(req, '', 0));
  }
  if (route === '/api/admin/password' && req.method === 'POST') {
    const b = await readBody(req);
    const oldP = String(b.oldPassword || ''), newP = String(b.newPassword || '');
    if (!safeEqual(hashPassword(oldP, adminState.salt), adminState.hash)) return sendAdmin(res, 401, { ok: false, error: '原密码错误' });
    if (newP.length < 10 || newP.length > 128) return sendAdmin(res, 400, { ok: false, error: '新密码需 10~128 位' });
    if (newP === oldP) return sendAdmin(res, 400, { ok: false, error: '新密码不能与原密码相同' });
    const salt = makeSalt();
    const next = { user: adminState.user, salt, hash: hashPassword(newP, salt), ver: adminState.ver + 1, updatedAt: Date.now() };
    try {
      const tmp = ADMIN_FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, ADMIN_FILE);
    } catch (e) { return sendAdmin(res, 500, { ok: false, error: '写入失败：' + e.message }); }
    adminState = { user: next.user, salt: next.salt, hash: next.hash, ver: next.ver, custom: true };
    return sendAdmin(res, 200, { ok: true }, adminSetCookie(req, adminToken(), Math.floor(ADMIN_TTL / 1000)));
  }
  /* ---- 百度普通收录 API 推送（需管理员会话） ---- */
  if (route === '/api/admin/baidu-push/state' && req.method === 'GET') {
    return sendAdmin(res, 200, { ok: true, ...baiduPushState() });
  }
  if (route === '/api/admin/baidu-push/token' && req.method === 'POST') {
    const b = await readBody(req);
    const token = String(b.token || '').trim();
    let site = String(b.site || '').trim().toLowerCase();
    site = site.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (token && !/^[A-Za-z0-9]{16}$/.test(token)) {
      return sendAdmin(res, 400, { ok: false, error: 'token 应为 16 位字母或数字，请从百度搜索资源平台「API推送」页复制' });
    }
    if (site && !/^[a-z0-9][a-z0-9.-]{1,100}$/.test(site)) {
      return sendAdmin(res, 400, { ok: false, error: '站点域名格式不正确' });
    }
    const cfg = { site: site || BAIDU_SITE_DEFAULT, token, updatedAt: Date.now() };
    try { saveBaiduPushJson(BAIDU_PUSH_FILE, cfg); }
    catch (e) { return sendAdmin(res, 500, { ok: false, error: '保存失败：' + e.message }); }
    return sendAdmin(res, 200, { ok: true, site: cfg.site, tokenSet: !!token, tokenMask: maskBaiduToken(token), updatedAt: cfg.updatedAt });
  }
  if (route === '/api/admin/baidu-push/push' && req.method === 'POST') {
    const b = await readBody(req);
    const cfg = loadBaiduPushConfig();
    if (!cfg.token) return sendAdmin(res, 200, { ok: false, error: '请先保存 API 推送 token' });
    const rawUrls = Array.isArray(b.urls) ? b.urls.map(u => String(u).trim()).filter(Boolean) : [];
    if (!rawUrls.length) return sendAdmin(res, 200, { ok: false, error: '请至少选择或填写 1 条 URL' });
    // 去重保序：重复 URL 只会白吃当天配额
    const urls = [];
    for (const u of rawUrls) if (urls.indexOf(u) < 0) urls.push(u);
    if (urls.length > 2000) return sendAdmin(res, 200, { ok: false, error: '百度每次最多推送 2000 条，请分批推送' });
    const host = cfg.site.toLowerCase().replace(/^www\./, '');
    const invalid = urls.filter(u => {
      try {
        const x = new URL(u);
        if (x.protocol !== 'https:' && x.protocol !== 'http:') return true;
        return x.hostname.toLowerCase().replace(/^www\./, '') !== host;
      } catch { return true; }
    });
    if (invalid.length) {
      return sendAdmin(res, 200, { ok: false, error: `有 ${invalid.length} 条 URL 不属于本站域名（${cfg.site}），请先修正`, invalid: invalid.slice(0, 10) });
    }

    const logBatch = (batch, r) => {
      const rec = { time: Date.now(), site: cfg.site, count: batch.length, urls: batch, ok: baiduPushSucceeded(r), status: r.status, result: r.result };
      if (r.error) rec.error = r.error;
      try { saveBaiduPushJson(BAIDU_PUSH_HISTORY, [rec, ...loadBaiduPushHistory()].slice(0, 30)); } catch {}
    };
    const readRemain = (r, fallback) => (r.result && Number.isFinite(Number(r.result.remain))) ? Number(r.result.remain) : fallback;

    // 第一步：单条探测。成功即说明 token 有效，并拿到当天剩余额度；失败则一条不推，避免整批浪费。
    const probeBatch = urls.slice(0, 1);
    const probe = await callBaiduPush(cfg, probeBatch);
    logBatch(probeBatch, probe);
    if (!baiduPushSucceeded(probe)) {
      const msg = baiduPushError(probe);
      const isQuota = probe.result && /quota/i.test(String(probe.result.message || ''));
      return sendAdmin(res, 200, {
        ok: false,
        error: '配额探测失败（第 1 条未推送）：' + msg + (isQuota ? '；今日配额已用完，明天 0 点后重置，或改用 sitemap 提交' : ''),
        result: probe.result,
        summary: { probed: 0, pushed: 0, remain: null, total: urls.length, pending: urls, batches: [], stopReason: '探测失败' },
        history: baiduPushState().history,
      });
    }

    let remain = readRemain(probe, urls.length - 1);
    let pushed = probe.result.success || 0;
    let cursor = 1;
    let lastError = null;
    const batches = [{ count: 1, status: probe.status, result: probe.result }];

    // 第二步：按当天剩余额度自动分批推送，绝不一次性把超过配额的 URL 丢给百度。
    while (cursor < urls.length && remain > 0 && !lastError) {
      const size = Math.min(remain, urls.length - cursor, 2000);
      const batch = urls.slice(cursor, cursor + size);
      const r = await callBaiduPush(cfg, batch);
      logBatch(batch, r);
      if (!baiduPushSucceeded(r)) {
        lastError = baiduPushError(r);
        batches.push({ count: batch.length, status: r.status, result: r.result, error: lastError });
        break;
      }
      const success = r.result.success || 0;
      const oldRemain = remain;
      pushed += success;
      cursor += batch.length;
      // 保守扣减：即便百度返回异常大的 remain，也不超当次实际可用额度
      remain = Math.min(readRemain(r, oldRemain - success), Math.max(0, oldRemain - success));
      batches.push({ count: batch.length, status: r.status, result: r.result });
    }

    const pending = urls.slice(cursor);
    const stopReason = lastError
      ? `第 ${batches.length + 1} 批失败：${lastError}`
      : (remain <= 0 && pending.length ? '今日 API 配额已用完' : null);
    return sendAdmin(res, 200, {
      ok: true,
      result: batches[batches.length - 1].result,
      summary: {
        probed: 1, pushed, remain, total: urls.length, pending, batches, stopReason,
        quotaToday: Number.isFinite(Number(probe.result.remain)) ? Number(probe.result.remain) + 1 : null,
      },
      history: baiduPushState().history,
    });
  }

  if (route === '/api/admin/report' && req.method === 'GET') {
    const days = Math.min(366, Math.max(1, Number(url.searchParams.get('days')) || 30));
    const r = ReportCore.build(DATA_DIR);
    const windowRows = r.dayRows.slice(0, days);
    return sendAdmin(res, 200, {
      ok: true, generatedAt: r.generatedAt, snapshots: r.snapshots, totals: r.totals,
      days: windowRows, gameRows: r.gameRows, lastLogin: r.lastLogin,
      // 排行榜与「每日汇总」同源、同时间窗口（7/30/90/全部），不是全站历史累计
      rankings: ReportCore.rankingsFor(windowRows), range: { days, from: windowRows.length ? windowRows[windowRows.length - 1].day : null, to: windowRows.length ? windowRows[0].day : null },
      users: r.users, errors: r.errors,
    });
  }
  if (route === '/api/admin/report.csv' && req.method === 'GET') {
    const days = Math.min(366, Math.max(1, Number(url.searchParams.get('days')) || 30));
    const r = ReportCore.build(DATA_DIR);
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="shumi-daily-${new Date().toISOString().slice(0, 10)}.csv"`,
      'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    });
    return res.end(ReportCore.toCSV(r.dayRows.slice(0, days)));
  }
  return sendAdmin(res, 404, { ok: false, error: 'not found' });
}

/* ============ API 路由 ============ */
async function handleApi(req, res, url) {
  const route = url.pathname;

  // 健康检查
  
// —— 题库水位（周期题余量报警，缓存10分钟）——
let _waterCache={t:0,v:null};
function bankWater(){
  if(Date.now()-_waterCache.t<600000&&_waterCache.v)return _waterCache.v;
  const fs2=require('fs'),path2=require('path');
  const bj=new Date(Date.now()+8*3600000);
  const cur={daily:bj.getUTCFullYear()+'-'+(bj.getUTCMonth()+1)+'-'+bj.getUTCDate(),monthly:bj.getUTCFullYear()+'-'+(bj.getUTCMonth()+1)};
  const warnings=[],levels={};
  try{
    for(const game of fs2.readdirSync(path2.join(__dirname,'bank'))){
      levels[game]={};
      for(const mode of ['daily','weekly','monthly']){
        const f=path2.join(__dirname,'bank',game,mode+'.json');
        if(!fs2.existsSync(f))continue;
        let _keys=Object.keys(JSON.parse(fs2.readFileSync(f,'utf8')));
        for(let i=2;;i++){const pf=f.replace(/\.json$/,'-'+i+'.json');if(!fs2.existsSync(pf))break;_keys=_keys.concat(Object.keys(JSON.parse(fs2.readFileSync(pf,'utf8'))));}
        const keys=_keys.sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
        const latest=keys[keys.length-1]||null;levels[game][mode]=latest;
        // 水位报警：把键解析成真实日期（daily=该日、weekly=ISO周周日、monthly=该月最后一天），
        // 按剩余天数报警：daily/weekly 提前14天，monthly 提前45天（字符串比较跨月/跨年不可靠，已弃用）
        const parseKey=(md,k)=>{if(!k)return null;const p=String(k).replace('W','').split('-').map(Number);if(p.some(isNaN))return null;
          if(md==='daily')return Date.UTC(p[0],p[1]-1,p[2]);
          if(md==='monthly')return Date.UTC(p[0],p[1],0);
          const jan4=Date.UTC(p[0],0,4),dow=(new Date(jan4).getUTCDay()+6)%7;return jan4-dow*86400000+(p[1]-1)*7*86400000+6*86400000;};
        const todayUtc=Date.UTC(bj.getUTCFullYear(),bj.getUTCMonth(),bj.getUTCDate());
        const lead={daily:14,weekly:14,monthly:45}[mode];
        const end=parseKey(mode,latest);
        if(end===null||end<todayUtc+lead*86400000)warnings.push(game+' '+mode+' 水位低 最新='+latest);
      }
    }
  }catch(e){warnings.push('water check error '+e.message);}
  _waterCache={t:Date.now(),v:{warnings,levels}};return _waterCache.v;
}

  if (route === '/api/health') { const w=bankWater(); return sendJSON(res, 200, { ok: true, players: Object.keys(data.players).length, bankWarnings: w.warnings }); }
  if (route === '/api/bank-water') return sendJSON(res, 200, bankWater());

  // 广告填充监测：ads.js 上报单次请求结果；只存聚合计数与最近 100 条，不存用户身份
  if (route === '/api/ad-beacon' && req.method === 'POST') {
    const b = await readBody(req);
    const result = ['fill', 'empty', 'error', 'timeout'].indexOf(b.result) >= 0 ? b.result : 'error';
    const slot = String(b.slot || '未命名').slice(0, 32);
    const pid = String(b.placementId || '').slice(0, 32);
    const detail = String(b.detail || '').slice(0, 120);
    const page = String(b.page || '').slice(0, 64) || '/';
    const phase = String(b.phase || 'initial').slice(0, 16);
    const ts = Date.now();
    const day = localDayKey(ts);
    if (!adStats.days[day]) adStats.days[day] = {};
    if (!adStats.days[day][slot]) adStats.days[day][slot] = { results: {}, placementId: pid };
    const bucket = adStats.days[day][slot];
    bucket.results[result] = (bucket.results[result] || 0) + 1;
    /* 按页面再分一层：一眼能看出首页和各游戏页分别有没有拿到素材 */
    if (!bucket.pages) bucket.pages = {};
    if (!bucket.pages[page]) bucket.pages[page] = {};
    bucket.pages[page][result] = (bucket.pages[page][result] || 0) + 1;
    adStats.recent.push({ ts, day, slot, placementId: pid, page, phase, result, detail });
    if (adStats.recent.length > 100) adStats.recent = adStats.recent.slice(-100);
    const days = Object.keys(adStats.days).sort();
    while (days.length > 31) delete adStats.days[days.shift()];
    saveAdStats();
    return sendJSON(res, 200, { ok: true });
  }
  // 广告状态查询：打开 /api/adstatus 即可看每天每个广告位的填充/空/失败次数
  if (route === '/api/adstatus' && req.method === 'GET') {
    return sendJSON(res, 200, { ok: true, days: adStats.days, recent: adStats.recent.slice(-20), now: Date.now() });
  }

  // 超级管理员看板：统一鉴权入口（登录接口除外，其余都必须持有效会话）
  if (route.startsWith('/api/admin/')) return handleAdminApi(req, res, url, route);

  // 自动部署（GitHub / Gitee WebHook）：校验通过后拉取最新代码并重载
  if (route === '/api/deploy' && req.method === 'POST') {
    const secret = readDeploySecret();
    if (!secret) return sendJSON(res, 403, { ok: false, error: 'forbidden' });
    const ghSig = req.headers['x-hub-signature-256'];
    if (ghSig) {
      // GitHub：HMAC-SHA256 签名校验（对原始请求体）
      const raw = await readRawBody(req);
      const expect = 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex');
      if (!safeEqualStr(ghSig, expect)) return sendJSON(res, 403, { ok: false, error: 'forbidden' });
      const event = req.headers['x-github-event'] || '';
      if (event === 'ping') return sendJSON(res, 200, { ok: true, ping: true });
      let payload = {};
      try { payload = JSON.parse(raw.toString('utf8') || '{}'); } catch {}
      if (event !== 'push' || payload.ref !== 'refs/heads/main') {
        console.log('[deploy] GitHub 事件跳过部署:', event, payload.ref || '');
        return sendJSON(res, 200, { ok: true, skipped: true, event, ref: payload.ref || null });
      }
      console.log('[deploy] GitHub main 推送校验通过，开始 git pull + 重启');
    } else {
      // Gitee（过渡期兼容）：令牌头或 ?token= 校验
      const token = req.headers['x-gitee-token'] || url.searchParams.get('token') || '';
      console.log('[deploy] 收到部署请求，来源 token 长度=', String(token).length);
      if (!safeEqualStr(token, secret)) return sendJSON(res, 403, { ok: false, error: 'forbidden' });
      console.log('[deploy] 令牌校验通过，开始 git pull + 重启');
    }
    // 先回 200 再异步 pull：服务器拉 GitHub 慢时同步 pull 会超过 GitHub webhook
    // 的超时（约 10 秒），导致投递失败。响应先行，部署在后台完成。
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, queued: true, at: new Date().toISOString() }));
    setTimeout(() => pullCodeWithRetry(), 300);
    return;
  }

  // 登录 / 注册（昵称 + 密码，scrypt 加盐哈希；返回 uid 并绑定当前设备）
  if (route === '/api/login' && req.method === 'POST') {
    const b = await readBody(req);
    // 失败限速：同 IP+昵称 10 次密码错误锁 10 分钟（防在线猜密码；注册/成功不受影响）
    const lk = adminClientIp(req) + '|' + String(b.name || '').trim().toLowerCase().slice(0, 16);
    const lr = loginFails.get(lk);
    if (lr && lr.until && Date.now() < lr.until) {
      return sendJSON(res, 429, { ok: false, error: '尝试过多，请 ' + Math.ceil((lr.until - Date.now()) / 1000) + ' 秒后再试' });
    }
    const result = handleLogin(b.name, b.password, b.clientId);
    if (result.ok) loginFails.delete(lk);
    else if (result.error === '密码错误') {
      const r = loginFails.get(lk) || { n: 0, until: 0 };
      r.n += 1; if (r.n >= 10) r.until = Date.now() + 10 * 60 * 1000;
      loginFails.set(lk, r);
      if (loginFails.size > 5000) loginFails.clear(); // 防内存膨胀兜底
    }
    const hdr = {};
    // 登录成功即签发玩家会话 Cookie，供内测游戏页面在服务端验身份
    if (result.ok && b.clientId) hdr['Set-Cookie'] = playerCookie(req, String(b.clientId).slice(0, 64), PLAYER_TTL);
    return sendJSON(res, 200, result, hdr);
  }

  // 退出登录：解绑「当前设备号 ↔ 账号」。
  // 只清 localStorage 是不够的 —— /api/me、/api/profile 都靠 uidOfClient(clientId) 判定身份，
  // 服务端仍记着绑定关系时，刷新后依旧显示已登录。成绩按 uid 归档，解绑不会丢；其他设备不受影响。
  if (route === '/api/logout' && req.method === 'POST') {
    const b = await readBody(req);
    const cid = String(b.clientId || '').slice(0, 64);
    if (cid) {
      let changed = false;
      for (const k of Object.keys(users.byUid)) {
        const u = users.byUid[k];
        if (!u.linkedClients) continue;
        const i = u.linkedClients.indexOf(cid);
        if (i >= 0) { u.linkedClients.splice(i, 1); changed = true; }
      }
      if (changed) { rebuildClientIndex(); saveUsers(); }
      else delete users.byClient[cid];
    }
    // 同步清掉玩家会话 Cookie，退出后立即失去内测游戏访问权
    return sendJSON(res, 200, { ok: true }, { 'Set-Cookie': playerCookie(req, '', 0) });
  }

  // 内测门禁：把「已登录设备」换成 HttpOnly 签名 Cookie，并返回是否白名单玩家。
  // 只认服务端 users 库里的绑定关系，前端传什么昵称都不影响判定。
  if (route === '/api/session' && req.method === 'POST') {
    const b = await readBody(req);
    const cid = String(b.clientId || '').slice(0, 64);
    const uid = cid ? uidOfClient(cid) : '';
    const noStore = { 'Cache-Control': 'no-store' };
    if (!uid) {
      return sendJSON(res, 200, { ok: false, pilot: false },
        Object.assign({ 'Set-Cookie': playerCookie(req, '', 0) }, noStore));
    }
    return sendJSON(res, 200, { ok: true, pilot: isPilotUid(uid) },
      Object.assign({ 'Set-Cookie': playerCookie(req, cid, PLAYER_TTL) }, noStore));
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
      uid: uidOfClient(clientId) || ('g_' + clientId),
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
    // 完成前可能刚登录：把身份从 g_<clientId> 提升到真实 uid
    const resolved = uidOfClient(entry.clientId);
    if (resolved) entry.uid = resolved;
    else if (!entry.uid) entry.uid = 'g_' + entry.clientId;
    if (entry.name) data.players[entry.clientId] = { name: entry.name, lastSeen: entry.ts };
    saveData();
    invalidateAgg();  // 新成绩入库 → 积分榜缓存失效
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

  // 难度清单（群英阁用）：?game=kakuro → 该游戏全部档位名（含尺寸与每日/每周/每月）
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

  // 平均成绩榜（群英阁 AO3/AO5/AO10）：?game=&level=&n=3|5|10&clientId=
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
    const uid = uidOfClient(clientId);
    const u = uid ? users.byUid[uid] : null;
    // 最常玩游戏（首页热身卡用）：按该 uid 的 playlog 开局数统计，平局看完成数与最近游玩
    let favoriteGame = null;
    if (uid) {
      const byGame = {};
      for (const e of data.playlog) {
        if (e.uid !== uid || !e.game) continue;
        const g = byGame[e.game] || (byGame[e.game] = { game: e.game, plays: 0, completed: 0, last: 0 });
        g.plays++; if (e.completed) g.completed++;
        g.last = Math.max(g.last, e.startTs || 0);
      }
      const top = Object.values(byGame).sort((a, b) =>
        b.plays - a.plays || b.completed - a.completed || b.last - a.last)[0];
      if (top) favoriteGame = { game: top.game, name: GAME_NAMES[top.game] || top.game, plays: top.plays, completed: top.completed };
    }
    return sendJSON(res, 200, {
      ok: true,
      profile: prof,
      uid: uid || ('g_' + clientId),
      loggedIn: !!u,
      name: (u && u.name) || prof.name,
      email: (u && u.email) || '',
      tier: u ? effectiveTier(u) : 'free',
      tierName: TIERS[u ? effectiveTier(u) : 'free'].name,
      expiresAt: (u && u.afdian.expiresAt) || 0,
      favoriteGame,
    });
  }

  // 设置 / 修改邮箱（用于以后找回密码；需登录 + 校验密码）
  if (route === '/api/set-email' && req.method === 'POST') {
    const b = await readBody(req);
    const clientId = String(b.clientId || '').slice(0, 64);
    const uid = uidOfClient(clientId);
    if (!uid || !users.byUid[uid]) return sendJSON(res, 401, { ok: false, error: '请先登录后再修改邮箱' });
    const u = users.byUid[uid];
    const pw = String(b.password || '');
    if (u.hash && !safeEqual(hashPassword(pw, u.salt), u.hash)) {
      return sendJSON(res, 200, { ok: false, error: '密码不正确' });
    }
    const raw = String(b.email || '').trim().slice(0, 120);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(raw)) {
      return sendJSON(res, 200, { ok: false, error: '邮箱格式不正确' });
    }
    const lower = raw.toLowerCase();
    for (const k of Object.keys(users.byUid)) {
      if (k !== uid && users.byUid[k].emailLower === lower) {
        return sendJSON(res, 200, { ok: false, error: '该邮箱已被其他账号绑定' });
      }
    }
    u.email = raw;
    u.emailLower = lower;
    u.emailAt = Date.now();
    saveUsers();
    console.log(`[email] ${u.name} 更新邮箱为 ${raw}`);
    return sendJSON(res, 200, { ok: true, email: raw });
  }

  // 总得分榜（个人总分排行）：?limit=20&clientId=xxx
  if (route === '/api/totals' && req.method === 'GET') {
    const limit = Math.max(1, Math.min(200, Math.floor(Number(url.searchParams.get('limit')) || 20)));
    const clientId = url.searchParams.get('clientId') || '';
    const me = uidOfClient(clientId) || (clientId ? 'g_' + clientId : '');
    const a = getAgg();
    const board = a.totals.slice(0, limit).map(e => ({
      rank: e.rank, name: e.name, score: e.score, isMe: e.uid === me,
    }));
    const mine = me ? (a.totals.filter(e => e.uid === me)[0] || null) : null;
    return sendJSON(res, 200, {
      ok: true, board, players: a.totalPlayers,
      me: mine ? { rank: mine.rank, score: mine.score, players: a.totalPlayers } : null,
    });
  }

  // 会员档位（前端渲染赞助面板用）
  if (route === '/api/tiers' && req.method === 'GET') {
    const list = Object.keys(TIERS).filter(k => k !== 'free').map(k => ({
      id: k, name: TIERS[k].name, price: TIERS[k].price, days: TIERS[k].days, tips: TIERS[k].tips,
    }));
    return sendJSON(res, 200, { ok: true, tiers: list });
  }

  // 兑换码核销（爱发电自动发货 → 站内兑换）
  if (route === '/api/redeem' && req.method === 'POST') {
    const b = await readBody(req);
    const clientId = String(b.clientId || '');
    const uid = uidOfClient(clientId);
    if (!uid) return sendJSON(res, 401, { ok: false, error: '请先登录再兑换' });
    if (!redeemAllowed(uid)) return sendJSON(res, 429, { ok: false, error: '操作太频繁，请 1 分钟后再试' });
    const r = redeemCode(b.code, uid);
    return sendJSON(res, r.ok ? 200 : 400, r);
  }

  // 个人排名页（每游戏一张表：最佳 / AO3 / AO5 / AO12 / 合计）
  // 传 u=<uid> 看别人主页；只传 clientId 则看自己
  if (route === '/api/profile' && req.method === 'GET') {
    const clientId = url.searchParams.get('clientId') || '';
    const want = url.searchParams.get('u') || url.searchParams.get('uid') || '';
    const uid = want || uidOfClient(clientId) || (clientId ? 'g_' + clientId : '');
    if (!uid) return sendJSON(res, 400, { ok: false, error: 'missing uid or clientId' });
    return sendJSON(res, 200, Object.assign({ ok: true }, buildProfile(uid)));
  }

  return sendJSON(res, 404, { ok: false, error: 'not found' });
}

/* ============ 内测游戏门禁（仅白名单账号可访问） ============
 * 数织 / 数和 已面向玩家开放；温度计 / 划斜线 / 点灯 / 数回 / 搭桥 仍在精调，
 * 除白名单玩家外（含游客、其他注册账号）一律不可访问。
 * 安全边界：前端隐藏入口只是体验，真正的拦截在 serveStatic —— 玩家身份以
 * HMAC 签名的 HttpOnly Cookie 为准，Cookie 里只存 clientId，每次请求都回查
 * uidOfClient(clientId)，所以退出登录解绑设备后 Cookie 立刻失效。
 */
const PILOT_NAMES = String(process.env.PILOT_NAMES || '闪电01')
  .split(',').map(s => s.trim()).filter(Boolean);
const PLAYER_COOKIE = 'shumi_ps';
const PLAYER_SESSION_KEY = crypto.randomBytes(32); // 进程内：重启后由前端自动补签
const PLAYER_TTL = 30 * 24 * 3600;
const LIMITED_GAMES = new Set(['thermometers', 'slant', 'lightup', 'slitherlink', 'bridges']);
const LIMITED_PAGES = new Set([
  '/thermometers.html', '/slant.html', '/lightup.html', '/slitherlink.html', '/bridges.html',
]);

function playerSign(cid) {
  return crypto.createHmac('sha256', PLAYER_SESSION_KEY).update(cid).digest('base64url');
}
function playerCookie(req, cid, maxAge) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const host = String(req.headers.host || '').split(':')[0].toLowerCase();
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  // 线上反代有时不传 x-forwarded-proto：非本机域名一律按 https 处理
  const secure = (proto === 'https' || req.socket.encrypted || (!isLocal && !proto)) ? '; Secure' : '';
  const val = cid ? cid + '.' + playerSign(cid) : '';
  return `${PLAYER_COOKIE}=${val}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}
function readPlayerCookie(req) {
  const raw = String(req.headers.cookie || '');
  const m = raw.match(new RegExp('(?:^|;\\s*)' + PLAYER_COOKIE + '=([^;]+)'));
  return m ? m[1] : '';
}
function playerUid(req) {
  const raw = readPlayerCookie(req);
  const i = raw.lastIndexOf('.');
  if (i <= 0) return '';
  const cid = raw.slice(0, i), sig = raw.slice(i + 1);
  if (!cid || !safeEqual(sig, playerSign(cid))) return '';
  return uidOfClient(cid); // 设备解绑（退出登录）后 Cookie 立即失效
}
function isPilotUid(uid) {
  const u = users.byUid[uid];
  return !!u && PILOT_NAMES.includes(String(u.name || '').trim());
}
function isPilotReq(req) { return isPilotUid(playerUid(req)); }

// 白名单外访问受限游戏：返回 404（对外等同不存在），不进任何缓存、不被收录。
// 页内自愈脚本：白名单玩家第一次直接输网址（还没 Cookie）时自动补签并重载。
function gateBlocked(res) {
  const html = '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="robots" content="noindex,nofollow">' +
    '<title>暂未开放 · 数谜 ShuMi</title>' +
    '<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;' +
    'background:#0e1116;color:#e8ecf4;font:16px/1.8 system-ui,"Microsoft YaHei",sans-serif;text-align:center}' +
    '.box{max-width:420px;padding:32px}h1{font-size:22px;margin:0 0 12px}p{color:#9aa6b6;margin:0 0 24px}' +
    'a{display:inline-block;padding:10px 22px;border-radius:10px;background:#3E8BFF;color:#fff;text-decoration:none}</style>' +
    '</head><body><div class="box"><h1>该游戏暂未开放</h1>' +
    '<p>这款数谜还在内测调优中，目前仅对测试账号开放。</p>' +
    '<a href="/index.html">返回游戏库</a></div>' +
    '<script>(function(){var t=0;try{t=Number(sessionStorage.getItem("shumi_gate_t")||0)}catch(e){}' +
    'var now=Date.now();if(now-t<15000)return;try{sessionStorage.setItem("shumi_gate_t",String(now))}catch(e){}' +
    'var cid="";try{cid=localStorage.getItem("shumi_client_id")||""}catch(e){}if(!cid)return;' +
    'fetch("/api/session",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",' +
    'body:JSON.stringify({clientId:cid})}).then(function(r){return r.json()})' +
    '.then(function(d){if(d&&d.pilot)location.replace(location.href)}).catch(function(){})})();</script>' +
    '</body></html>';
  res.writeHead(404, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    'X-Robots-Tag': 'noindex, nofollow',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(html);
}

/* ============ 静态托管 ============ */
function forbidStatic(res) {
  res.writeHead(403, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate',
  });
  return res.end('Forbidden');
}
function serveStatic(req, res, url) {
  const full = safePath(url.pathname);
  if (!full) return forbidStatic(res);
  // 私密数据目录：users.json 含邮箱/密码哈希/设备号，scores.json、puzzles.json 与 .bak 备份
  // 也不该被公网直接下载。前端只需要下面两份清单，其余一律 403。
  // 用 safePath 归一化后的真实路径判断，避免 %2f 之类的编码绕过。
  const rel = full.slice(ROOT.length).replace(/\\/g, '/');
  if (/^\/data\//i.test(rel) && !/^\/data\/(levels|sudoku-bank)\.json$/i.test(rel)) return forbidStatic(res);
  // 密钥文件（deploy.secret / admin.secret 及其 .tmp）、服务端工具脚本、点文件一律禁止静态访问。
  // 特别重要：deploy.secret 是 Gitee WebHook 令牌，曾可被公网直接下载。
  if (/\.secret(\.tmp)?$/i.test(rel) || /^\/tools\//i.test(rel) ||
      /^\/(server\.js|package(-lock)?\.json)$/i.test(rel) ||
      (/^\/\./i.test(rel) && !/^\/\.well-known\//i.test(rel))) return forbidStatic(res);
  // 内测游戏硬门禁：5 个独立页 + 旧的 puzzle.html?g= 集合页入口。
  // 用归一化后的 rel 判断，/ 编码、点路径、大小写等变形都绕不过去。
  const relLower = rel.toLowerCase();
  const gKey = String(url.searchParams.get('g') || '').toLowerCase();
  const isLimited = LIMITED_PAGES.has(relLower) ||
    (relLower === '/puzzle.html' && LIMITED_GAMES.has(gKey));
  if (isLimited && !isPilotReq(req)) return gateBlocked(res);
  // 内测游戏题库也只给白名单：这些 JSON 带 solution 标准答案，公开下载等于提前泄露未来正式题。
  // 数织 / 数和 是对全站开放的游戏，其题库绝不能 403 —— 否则 Bank.load 取空会退回实时随机生成，
  // 每日/每周/每月谜题将「每人每题不同」，历史重玩与榜单全部失效。
  if (/^\/bank\/(thermometers|slant|lightup|slitherlink|bridges)\//i.test(relLower) &&
      !isPilotReq(req)) return forbidStatic(res);
  fs.stat(full, (err, st) => {
    if (err || !st.isFile()) {
      // 真 404：本站所有页面都是实打实的 .html 文件，没有前端路由，
      // 早先「找不到就回 index.html」的 SPA 兜底会让任意乱码路径都返回 200+首页，
      // 被搜索引擎判为软 404 / 大量重复页，正好踩中联盟拒审的内容质量项。
      res.writeHead(404, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        'X-Robots-Tag': 'noindex, nofollow',
        'X-Content-Type-Options': 'nosniff',
      });
      return res.end('<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">' +
        '<meta name="robots" content="noindex,nofollow"><title>页面不存在 · 数谜 ShuMi</title></head>' +
        '<body><h1>404 - 页面不存在</h1><p>这个地址没有对应的页面。</p>' +
        '<p><a href="/index.html">返回游戏库</a></p></body></html>');
    }
    const ext = path.extname(full).toLowerCase();
    fs.readFile(full, (e3, buf) => {
      if (e3) { res.writeHead(500); return res.end('Server Error'); }
      // 代码类资源一律协商缓存：避免改了 js/css 浏览器还在用旧文件
      const noCache = ['.html', '.js', '.css', '.json', '.webmanifest'].includes(ext);
      const headers = {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': noCache ? 'no-cache, must-revalidate' : 'public, max-age=86400',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'SAMEORIGIN',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
      };
      // 管理后台页面本身也禁止任何缓存（其中不含数据，但避免登录态残留）
      if (rel === '/admin.html' || rel === '/seo-push.html') headers['Cache-Control'] = 'no-store, no-cache, must-revalidate';
      // 内测页面连白名单玩家也不做协商缓存，避免登录态相关内容落到共享缓存
      if (isLimited) headers['Cache-Control'] = 'no-store, no-cache, must-revalidate';
      res.writeHead(200, headers);
      res.end(buf);
    });
  });
}

/* ============ 启动 ============ */
ensureUsers(); // 用户库：有则加载，无则由 accounts/players/playlog 自动迁移
purgeDirtyLevels(); // 清除历史脏难度记录（数和·简单 等），幂等
loadCodes();   // 兑换码池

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
  console.log(`当前记录: ${data.playlog.length} 局游玩日志, ${Object.keys(data.players).length} 名玩家, ${Object.keys(users.byUid).length} 个用户`);
});
