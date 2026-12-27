/*
 * bank.js — 数谜 ShuMi 本地题库（零依赖，浏览器 + Node 双用）
 *
 * 题目以静态 JSON 存于 bank/<game>/<level>.json：
 *  - 自由练习（5x5 / 10x10 / … / 25x25）：数组，随机抽一题。
 *  - 每日 / 每周 / 每月：对象，键为日期标签（"2026-10-02" / "2026-W40" / "2026-8"），
 *    值即该题。同一日期 -> 同一题，对所有玩家完全一致（数据来自同一份 JSON），
 *    且不受题库增长影响（不再用 hash % 长度，避免扩容后旧日期错位）。
 *
 * 抽题：
 *  - pickSync(game, level, mode, date)：date 模式按日期取固定题；自由练习随机抽。
 *  - listPast(game, mode, n)：返回最近 n 期（每日30/每周15/每月6）已生成的题，
 *    降序（最近在前），供「棋盘下方历史谜题选择列表」重玩。
 *
 * 加载：浏览器走 fetch（server.js 静态服务 bank/），Node 走 fs（构建脚本）。
 * 页面启动 Bank.preload 预热；render 内同步 pickSync，未加载/未生成则退回实时生成，永不卡死。
 */
(function (global) {
  'use strict';

  var cache = {};   // "game/level" -> array | object
  var loading = {}; // 防浏览器并发重复拉取

  // 难度名 → 英文存储键（避免中文文件名/日期模式歧义；与 nonogram 的 daily/weekly/monthly 一致）
  function modeOf(level) {
    if (level === 'daily' || level === 'weekly' || level === 'monthly') return level;
    // 温度计弯曲档题库键 daily-bent / weekly-bent / monthly-bent，期号口径同基础档
    if (level === 'daily-bent' || level === 'weekly-bent' || level === 'monthly-bent') return level.slice(0, -5);
    if (level && level.indexOf('每日') >= 0) return 'daily';
    if (level && level.indexOf('每周') >= 0) return 'weekly';
    if (level && level.indexOf('每月') >= 0) return 'monthly';
    return null;
  }
  function fileKey(level) {
    var m = modeOf(level);
    // 每日/每周/每月 → daily/weekly/monthly；带「弯曲」/ -bent 后缀的是另一套题库 → daily-bent 等
    if (m) return (level.indexOf('弯曲') >= 0 || /-bent$/.test(level)) ? m + '-bent' : m;
    if (level === '简单') return 'easy';
    if (level === '中等') return 'medium';
    if (level === '困难') return 'hard';
    // 标准数独 7 档自由练习（2026-12-25 接线）：入门/进阶/精英/大师
    if (level === '入门') return 'beginner';
    if (level === '进阶') return 'advanced';
    if (level === '精英') return 'elite';
    if (level === '大师') return 'master';
    // 「5x5 普通」「25x30 困难」「7x7 Dense」等 尺寸+难度 档位 → '5x5-normal' 形式
    var m2 = /^(\d+x\d+)\s*(简单|普通|中等|困难|Dense)$/.exec(level);
    if (m2) return m2[1] + '-' + (m2[2] === '简单' ? 'easy' : (m2[2] === '普通' || m2[2] === '中等') ? 'normal' : m2[2] === '困难' ? 'hard' : 'dense');
    return level;
  }
  function rel(game, level) { return 'bank/' + game + '/' + fileKey(level) + '.json'; }
  function isDateMode(level) { return modeOf(level) != null; }

  function readNode(game, level) {
    try {
      var fs = require('fs');
      var p = rel(game, level);
      if (!fs.existsSync(p)) return null;
      var data = JSON.parse(fs.readFileSync(p, 'utf8'));
      // 分片题库：<level>-2.json、-3.json…（单文件过大时拆分，合并为一份）
      if (data && !Array.isArray(data)) {
        for (var i = 2; ; i++) {
          var pp = p.replace(/\.json$/, '-' + i + '.json');
          if (!fs.existsSync(pp)) break;
          var part = JSON.parse(fs.readFileSync(pp, 'utf8'));
          for (var k in part) data[k] = part[k];
        }
      }
      return data;
    } catch (e) { return null; }
  }

  // 统一的缓存键：按 fileKey 归一（'每日谜题' 与 'daily' 指向同一份数据）
  function ckey(game, level) { return game + '/' + fileKey(level); }

  // 返回数据（Node 同步）/ null（浏览器异步加载中，稍后再取）
  function load(game, level) {
    var key = ckey(game, level);
    if (cache[key] !== undefined) return cache[key];
    if (typeof document !== 'undefined') {
      if (loading[key]) return null;
      loading[key] = true;
      var base = rel(game, level);
      window.fetch(base)
        .then(function (r) { return r.ok ? r.json() : (isDateMode(level) ? {} : []); })
        .catch(function () { return isDateMode(level) ? {} : []; })
        .then(function (a) {
          a = a || (isDateMode(level) ? {} : []);
          if (!isDateMode(level) || Array.isArray(a)) return a;
          // 分片题库：依次拉 <level>-2.json、-3.json… 直到 404，合并
          var chain = Promise.resolve(a);
          var fetchPart = function (i) {
            return window.fetch(base.replace(/\.json$/, '-' + i + '.json'))
              .then(function (r) { return r.ok ? r.json() : null; })
              .catch(function () { return null; })
              .then(function (part) {
                if (!part) return a;
                for (var k in part) a[k] = part[k];
                return fetchPart(i + 1);
              });
          };
          return chain.then(function () { return fetchPart(2); });
        })
        .then(function (a) { cache[key] = a || (isDateMode(level) ? {} : []); loading[key] = false; });
      return null;
    }
    var data = readNode(game, level);
    cache[key] = data == null ? (isDateMode(level) ? {} : []) : data;
    return cache[key];
  }

  // —— 日期标签 ——（注意：与 tools/build-bank.cjs 的 key 格式保持一致，day 不补零）
  var WD = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  function bj(d){return new Date(d.getTime()+8*3600000);} function dayKey(d0) { var d=bj(d0); return d.getUTCFullYear() + '-' + (d.getUTCMonth() + 1) + '-' + d.getUTCDate(); }
  // ISO 8601 周号：周一为一周第一天（保证「每周谜题」每周一换题）
  function weekKey(d0) { var d=bj(d0);
    var t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    var dn = (t.getUTCDay() + 6) % 7;        // 周一=0 … 周日=6
    t.setUTCDate(t.getUTCDate() - dn + 3);   // 移到本周周四
    var isoYear = t.getUTCFullYear();
    var jan4 = new Date(Date.UTC(isoYear, 0, 4));
    var jdn = (jan4.getUTCDay() + 6) % 7;
    jan4.setUTCDate(jan4.getUTCDate() - jdn + 3);
    var wk = 1 + Math.round((t - jan4) / 604800000);
    return isoYear + '-W' + wk;
  }
  function monthKey(d0) { var d=bj(d0); return d.getUTCFullYear() + '-' + (d.getUTCMonth() + 1); }
  function keyOf(level, d) { var m = modeOf(level) || 'daily'; return m === 'daily' ? dayKey(d) : m === 'weekly' ? weekKey(d) : monthKey(d); }

  function dayLabel(d) { return dayKey(d) + ' ' + WD[bj(d).getUTCDay()]; }
  function weekLabel(d) { var wk = weekKey(d).split('-W'); return wk[0] + ' 第' + wk[1] + '周'; }
  function monthLabel(d0) { var d = bj(d0); return d.getUTCFullYear() + '年' + (d.getUTCMonth() + 1) + '月'; }
  function labelOf(level, d) { var m = modeOf(level) || 'daily'; return m === 'daily' ? dayLabel(d) : m === 'weekly' ? weekLabel(d) : monthLabel(d); }

  function addPeriod(mode, base, k) {
    mode = modeOf(mode) || mode;
    if (mode === 'daily') return new Date(base.getTime() + k * 86400000);
    if (mode === 'weekly') return new Date(base.getTime() + k * 7 * 86400000);
    // 月份按北京时间、固定月中，避免月末溢出跳月（如 1-31 减 1 月变 3 月）
    var b = bj(base);
    return new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth() + k, 15));
  }

  // 同步抽题：仅当该关已预加载完成才返回；否则 null（render 退回 generate）
  function pickSync(game, level, mode, date) {
    var data = cache[ckey(game, level)];
    if (data == null) return null;
    if (isDateMode(level)) {
      var d = date ? new Date(date) : new Date();
      var tag = keyOf(level, d);
      return (data && data[tag]) ? data[tag] : null;
    }
    if (Array.isArray(data) && data.length) return data[Math.floor(Math.random() * data.length)];
    return null;
  }

  // 按确切日期键直接取题（重玩列表用，避免日期字符串重新解析的时区/补零歧义）
  function getByKey(game, level, key) {
    var data = cache[ckey(game, level)];
    if (data && typeof data === 'object' && data[key]) return data[key];
    return null;
  }

  // 最近 n 期已生成的题（降序，含当前期），用于 9.9 历史重玩列表；mode 可带 -bent
  function listPast(game, mode, n) {
    var data = cache[ckey(game, mode)];
    if (!data || typeof data !== 'object') return [];
    var out = [];
    var now = new Date();
    for (var i = 0; i < n; i++) {
      var d = addPeriod(mode, now, -i);
      var k = keyOf(mode, d);
      if (data[k]) out.push({ key: k, label: labelOf(mode, d), puzzle: data[k] });
    }
    return out;
  }

  // 全部过去期（19.9 历史周期题）：键解析为期起始日，只收 <= 当前期的，将来期一律不列。
  // 9.9 走 listPast 的筛选器范围（每日30/每周15/每月6），19.9 走本函数全量过去期。
  function keyDate(mode, k) {
    mode = modeOf(mode) || mode;
    var m;
    if (mode === 'daily' && (m = /^(\d+)-(\d+)-(\d+)$/.exec(k))) return Date.UTC(+m[1], +m[2] - 1, +m[3]);
    if (mode === 'monthly' && (m = /^(\d+)-(\d+)$/.exec(k))) return Date.UTC(+m[1], +m[2] - 1, 1);
    if (mode === 'weekly' && (m = /^(\d+)-W(\d+)$/.exec(k))) {
      var jan4 = Date.UTC(+m[1], 0, 4);
      var dn = (new Date(jan4).getUTCDay() + 6) % 7;
      return jan4 - dn * 86400000 + (+m[2] - 1) * 604800000;
    }
    return null;
  }
  function listAllPast(game, mode) {
    var data = cache[ckey(game, mode)];
    if (!data || typeof data !== 'object') return [];
    var cur = keyDate(mode, keyOf(mode, new Date()));
    return Object.keys(data)
      .map(function (k) { return { key: k, t: keyDate(mode, k), puzzle: data[k] }; })
      .filter(function (x) { return x.t != null && x.t <= cur; })
      .sort(function (a, b) { return b.t - a.t; })
      .map(function (x) { return { key: x.key, label: labelOf(mode, new Date(x.t + 12 * 3600000)), puzzle: x.puzzle }; });
  }

  // 异步抽题：确保加载后再抽（兜底）
  function pick(game, level, mode, date) {
    return new Promise(function (resolve) {
      var sync = pickSync(game, level, mode, date);
      if (sync) return resolve(sync);
      var arr = load(game, level);
      if (arr) return resolve(pickSync(game, level, mode, date));
      setTimeout(function () { resolve(pickSync(game, level, mode, date)); }, 60);
    });
  }

  // 页面启动预热当前游戏的全部难度题库（fire-and-forget）
  function preload(game, levels) {
    (levels || []).forEach(function (lv) { load(game, lv); });
  }

  // 等待某关题库加载完成（已有缓存直接 resolve；超时 5s 也 resolve，由调用方兜底）
  function ensure(game, level) {
    var key = ckey(game, level);
    if (cache[key] !== undefined) return Promise.resolve(cache[key]);
    load(game, level);
    return new Promise(function (resolve) {
      var t = setInterval(function () {
        if (cache[key] !== undefined) { clearInterval(t); resolve(cache[key]); }
      }, 25);
      setTimeout(function () { clearInterval(t); resolve(cache[key] === undefined ? null : cache[key]); }, 5000);
    });
  }

  global.Bank = {
    load: load,
    ensure: ensure,
    pick: pick,
    pickSync: pickSync,
    getByKey: getByKey,
    cacheKey: ckey,
    listPast: listPast,
    listAllPast: listAllPast,
    preload: preload,
    size: function (game, level) {
      var a = cache[ckey(game, level)];
      if (!a) return 0;
      return Array.isArray(a) ? a.length : Object.keys(a).length;
    },
    _cache: cache,
  };
})(typeof window !== 'undefined' ? window : globalThis);
