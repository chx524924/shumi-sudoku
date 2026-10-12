/* ===== 数独周/月题库（12宫=12×12 / 16宫=16×16），与数织 Bank 同款思路 =====
 * 仅「每周 / 每月」用题库模式：每周生成 1 个 12宫、每月生成 1 个 16宫，全玩家一致。
 * 每日谜题不入库（即时生成、偏难）。
 * 存储：data/sudoku-bank.json
 *   { weekKey, monthKey, weekly: {<game>:{...}}, monthly:{<game>:{...}} }
 */
(function (global) {
  'use strict';
  const PATH = (typeof process !== 'undefined')
    ? require('path').join(__dirname, '..', 'data', 'sudoku-bank.json')
    : 'data/sudoku-bank.json';

  function weekKeyOf(d) { d = d || new Date(); const y = d.getFullYear(); const w = getISOWeek(d); return y + '-W' + w; }
  function monthKeyOf(d) { d = d || new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1); }
  function getISOWeek(d) {
    const dt = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const day = dt.getUTCDay() || 7;
    dt.setUTCDate(dt.getUTCDate() + 4 - day);
    const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
    return Math.ceil((((dt - yearStart) / 86400000) + 1) / 7);
  }

  function loadSync() {
    try {
      if (typeof require !== 'undefined') {
        const fs = require('fs');
        if (fs.existsSync(PATH)) return JSON.parse(fs.readFileSync(PATH, 'utf8'));
      }
    } catch (e) {}
    return { weekKey: '', monthKey: '', weekly: {}, monthly: {} };
  }

  function saveSync(data) {
    if (typeof require !== 'undefined') {
      const fs = require('fs');
      const path = require('path');
      fs.mkdirSync(path.dirname(PATH), { recursive: true });
      fs.writeFileSync(PATH, JSON.stringify(data, null, 2));
    }
  }

  // 浏览器端：异步拉取（Node 端同步即可，这里统一提供 read 包装）
  async function load() {
    if (typeof fetch !== 'undefined') {
      try { const r = await fetch(PATH); if (r.ok) return await r.json(); } catch (e) {}
      return { weekKey: '', monthKey: '', weekly: {}, monthly: {} };
    }
    return loadSync();
  }

  // 取某游戏本周/本月题库题（无则返回 null）
  function get(gameId, mode, data) {
    data = data || loadSync();
    const key = mode === 'weekly' ? data.weekKey : data.monthKey;
    const bucket = mode === 'weekly' ? data.weekly : data.monthly;
    return (bucket && bucket[gameId]) || null;
  }

  global.SudokuBank = { weekKeyOf, monthKeyOf, loadSync, saveSync, load, get, PATH };
})(typeof window !== 'undefined' ? window : globalThis);
if (typeof module !== 'undefined' && module.exports) module.exports = globalThis.SudokuBank;
