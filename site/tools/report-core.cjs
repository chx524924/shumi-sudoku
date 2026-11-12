#!/usr/bin/env node
/*
 * report-core.cjs — 数谜 ShuMi 经营数据聚合内核（只读、零依赖，Node 模块）
 *
 * 同时被两处复用，保证「命令行日报」与「在线看板」口径完全一致：
 *   - tools/daily-report.cjs   生成 HTML / CSV 静态报表
 *   - server.js  /api/admin/report  在线看板数据源
 *
 * 只读 users.json / scores.json，绝不写入任何业务数据。
 *
 * 口径（别把换算当实测）：
 *   [实测] createdAt / startTs / game / level / completed / time / mistakes / uid
 *   [换算] 活跃设备 = clientId 去重；活跃账号 = 非 g_ 开头的 uid 去重（≠ 注册数、≠ 登录数）
 *   [缺失] 无登录事件流（只有 lastLoginAt）；未通关局无结束时间；积分是榜单相对分，非单局得分
 *
 * 所有日期按北京时间 UTC+8 分桶（服务端 entryDate 用的是 UTC，别混用）。
 */
'use strict';

const fs = require('fs');
const path = require('path');

/* 游戏 ID → 中文名：来自 js/leaderboard.js 的 GAMES + js/variants-data.js 的 RULES */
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

const TZ = 8 * 3600 * 1000;
function bjDay(ts) {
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
function readJSON(dir, file) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')); }
  catch (e) { return { __error: '读取失败 ' + file + '：' + e.message }; }
}
function statOf(dir, file) {
  try { return fs.statSync(path.join(dir, file)).mtimeMs; } catch { return 0; }
}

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
    timed: times.length, // 已通关且上报了用时的局数（ ≠ done：有些通关局 time 为 0/空）
    timeTotal: times.reduce((a, b) => a + b, 0),
    timeAvg: avg(times), timeMin: times.length ? Math.min(...times) : 0,
    timeMax: times.length ? Math.max(...times) : 0,
    mistakes, mistakesAvg: done ? doneMistakes / done : 0,
  };
}

function detailRows(list) {
  const m = {};
  for (const e of list) {
    const who = e.name || '(游客)';
    const key = who + '\u0000' + (e.game || '(未标注)') + '\u0000' + (e.level || '—');
    (m[key] = m[key] || []).push(e);
  }
  return Object.entries(m).map(([key, arr]) => {
    const [who, game, level] = key.split('\u0000');
    return { who, game, level, ...summarize(arr) };
  }).sort((a, b) => b.starts - a.starts);
}

/**
 * 构建完整报表数据。
 * @param {string} dataDir  site/data 目录的绝对路径
 * @returns {object} 结构化数据；出错时 errors 数组非空
 */
function build(dataDir) {
  const dir = path.resolve(dataDir);
  const errors = [];
  const usersRaw = readJSON(dir, 'users.json');
  const scoresRaw = readJSON(dir, 'scores.json');
  if (usersRaw.__error) errors.push(usersRaw.__error);
  if (scoresRaw.__error) errors.push(scoresRaw.__error);

  const users = Object.values(usersRaw.byUid || {});
  const logs = Array.isArray(scoresRaw.playlog) ? scoresRaw.playlog : [];

  /* 注册 / 最后登录（对外只暴露名字与时间，绝不外泄 hash/salt/email/uid/clientId） */
  const regByDay = {};
  const lastLogin = [];
  for (const u of users) {
    const d = bjDay(u.createdAt);
    if (d) (regByDay[d] = regByDay[d] || []).push(String(u.name || '(无名)'));
    if (u.lastLoginAt > 0) lastLogin.push({
      name: String(u.name || '(无名)'), ts: u.lastLoginAt, day: bjDay(u.lastLoginAt),
    });
  }
  lastLogin.sort((a, b) => b.ts - a.ts);

  /* 按北京日期归档 */
  const byDay = {};
  for (const e of logs) {
    const d = bjDay(e.startTs || e.ts);
    if (!d) continue;
    (byDay[d] = byDay[d] || []).push(e);
  }
  const allDays = Array.from(new Set([...Object.keys(byDay), ...Object.keys(regByDay)])).sort();

  const dayRows = allDays.slice().reverse().map(d => {
    const list = byDay[d] || [];
    const gameGroups = {};
    for (const e of list) {
      const g = e.game || '(未标注)';
      (gameGroups[g] = gameGroups[g] || []).push(e);
    }
    const games = Object.entries(gameGroups)
      .map(([game, arr]) => ({ game, name: gname(game), ...summarize(arr) }))
      .sort((a, b) => b.starts - a.starts);
    return {
      day: d,
      regs: regByDay[d] || [],
      ...summarize(list),
      games,
      details: detailRows(list),
    };
  });

  /* 全站游戏分布 */
  const gameMap = {};
  for (const e of logs) {
    const g = e.game || '(未标注)';
    (gameMap[g] = gameMap[g] || []).push(e);
  }
  const gameRows = Object.entries(gameMap)
    .map(([game, list]) => ({ game, name: gname(game), ...summarize(list) }))
    .sort((a, b) => b.starts - a.starts);

  const starts = logs.length;
  const done = logs.filter(e => e.completed).length;
  return {
    generatedAt: Date.now(),
    dataDir: dir,
    errors,
    snapshots: { users: statOf(dir, 'users.json'), scores: statOf(dir, 'scores.json') },
    totals: {
      users: users.length,
      days: allDays.length,
      firstDay: allDays[0] || null,
      lastDay: allDays[allDays.length - 1] || null,
      starts, done,
      rate: starts ? done / starts * 100 : 0,
      games: Object.keys(gameMap).length,
    },
    dayRows,
    gameRows,
    lastLogin,
    users: users.map(u => ({
      name: String(u.name || '(无名)'),
      createdAt: u.createdAt || 0,
      lastLoginAt: u.lastLoginAt || 0,
      clients: (u.linkedClients || []).length,
      hasEmail: !!u.email,
      hasPassword: !!u.hash,
    })),
  };
}

/** 每日 × 游戏 明细 CSV（命令行报表与在线看板「导出」共用同一份口径） */
function toCSV(dayRows) {
  const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const lines = [['日期(北京)', '游戏', '开局数', '通关数', '通关率', '活跃设备', '活跃注册账号',
    '已完成总时长(秒)', '已完成平均用时(秒)', '平均错误数', '新注册数', '新注册账号'].join(',')];
  for (const r of dayRows) {
    const empty = { name: '(无开局)', starts: 0, done: 0, devices: 0, accounts: 0, timeTotal: 0, timeAvg: 0, mistakesAvg: 0 };
    const targets = r.games.length ? r.games : [empty];
    targets.forEach((g, i) => {
      lines.push([r.day, g.name, g.starts, g.done, g.starts ? (g.done / g.starts * 100).toFixed(1) + '%' : '—',
        g.devices, g.accounts, g.timeTotal, g.timeAvg.toFixed(1), g.mistakesAvg.toFixed(2),
        i === 0 ? r.regs.length : 0, i === 0 ? r.regs.join(' / ') : ''].map(q).join(','));
    });
  }
  return '\ufeff' + lines.join('\r\n');
}

/**
 * 按「所选时间窗口」生成排行榜，输入必须是已按范围裁剪的 dayRows。
 * 与「每日汇总」完全同源（同一份 dayRows），不是全站历史累计。
 *
 * 口径（别把换算当实测）：
 *   [实测] 通关数 done、开局数 starts、已完成局用时 timeTotal、错误数 mistakes
 *   [换算] 名次/占比/平均用时/通关率 —— 由上述实测值计算
 *   [缺失] 未通关/放弃局没有结束时间与用时，一律不计入「游玩总时长」
 *
 * 返回：
 *   timeRank    —— 每个游戏的游玩总时长排名（降序）
 *   clearByGame —— 每个游戏的通关次数排名（降序）+ 按难度拆分的通关数
 *   clearRank   —— 「游戏 × 难度」通关次数明细排名（降序）
 */
function rankingsFor(windowRows) {
  const tMap = {}, cMap = {}, gMap = {};
  let allTime = 0, allDone = 0;
  for (const d of (windowRows || [])) {
    for (const g of (d.games || [])) {
      const t = tMap[g.game] || (tMap[g.game] = {
        game: g.game, name: gname(g.game), timeTotal: 0, timed: 0, starts: 0, done: 0,
      });
      t.timeTotal += Number(g.timeTotal) || 0;
      t.timed += Number(g.timed) || 0;
      t.starts += Number(g.starts) || 0;
      t.done += Number(g.done) || 0;
      allTime += Number(g.timeTotal) || 0;
    }
    for (const x of (d.details || [])) {
      const game = x.game || '(未标注)', level = x.level || '—';
      const key = game + '\u0000' + level;
      const c = cMap[key] || (cMap[key] = {
        game, name: gname(game), level,
        done: 0, starts: 0, timeTotal: 0, timed: 0, mistakes: 0,
      });
      const G = gMap[game] || (gMap[game] = {
        game, name: gname(game), done: 0, starts: 0, timeTotal: 0, timed: 0, mistakes: 0, levels: {},
      });
      for (const o of [c, G]) {
        o.done += Number(x.done) || 0;
        o.starts += Number(x.starts) || 0;
        o.timeTotal += Number(x.timeTotal) || 0;
        o.timed += Number(x.timed) || 0;
        o.mistakes += Number(x.mistakes) || 0;
      }
      G.levels[level] = (G.levels[level] || 0) + (Number(x.done) || 0);
      allDone += Number(x.done) || 0;
    }
  }
  const finish = o => Object.assign({}, o, {
    timeAvg: o.timed ? o.timeTotal / o.timed : 0,
    rate: o.starts ? o.done / o.starts * 100 : 0,
    mistakesAvg: o.done ? o.mistakes / o.done : 0,
  });
  const timeRank = Object.values(tMap).map(t => Object.assign(finish(t), {
    share: allTime ? t.timeTotal / allTime * 100 : 0,
  })).sort((a, b) => (b.timeTotal - a.timeTotal) || (b.starts - a.starts));
  const clearRank = Object.values(cMap).map(finish)
    .sort((a, b) => (b.done - a.done) || (b.starts - a.starts));
  const clearByGame = Object.values(gMap).map(G => Object.assign(finish(G), {
    share: allDone ? G.done / allDone * 100 : 0,
    levels: Object.entries(G.levels).map(([level, done]) => ({ level, done }))
      .sort((a, b) => (b.done - a.done) || String(a.level).localeCompare(String(b.level), 'zh-CN')),
  })).sort((a, b) => (b.done - a.done) || (b.starts - a.starts));
  return {
    timeRank, clearRank, clearByGame,
    totals: { timeTotal: allTime, done: allDone, timed: timeRank.reduce((s, t) => s + t.timed, 0) },
  };
}

module.exports = { build, toCSV, rankingsFor, GAME_NAME, gname, bjDay, bjTime, mmss, avg, summarize, detailRows };
