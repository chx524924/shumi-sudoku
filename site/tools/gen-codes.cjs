#!/usr/bin/env node
/*
 * gen-codes.cjs — 批量生成爱发电兑换码（零依赖）
 *
 * 用法：
 *   node site/tools/gen-codes.cjs --tier silver --days 30 --count 100
 *   node site/tools/gen-codes.cjs --tier bronze --count 200 --out site/data/codes-bronze.txt
 *
 * 参数：
 *   --tier   bronze | silver | gold | founder   （默认 silver）
 *   --days   有效天数（默认 30；founder 默认 3650）
 *   --count  生成数量（默认 50）
 *   --out    额外导出纯文本文件（一行一码，直接粘进爱发电「自动发货」）
 *   --dry    只打印不写库
 *
 * 结果会合并进 site/data/codes.json，服务端启动时加载。
 * 注意：服务运行中生成的码，重启一次服务（或等下一次写盘）才会生效。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const CODES_FILE = path.join(DATA_DIR, 'codes.json');

const TIERS = { bronze: 'B', silver: 'S', gold: 'G', founder: 'F' };
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // 去掉易混的 O/0/I/1/L

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i > -1 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : def;
}
const has = (n) => process.argv.includes('--' + n);

const tier = arg('tier', 'silver');
if (!TIERS[tier]) { console.error('未知档位：' + tier + '（可选 ' + Object.keys(TIERS).join(' / ') + '）'); process.exit(1); }
const days = Number(arg('days', tier === 'founder' ? 3650 : 30));
const count = Math.max(1, Math.min(5000, Number(arg('count', 50))));
const outFile = arg('out', '');
const dry = has('dry');

function randomCode() {
  const bytes = crypto.randomBytes(15);
  let s = '';
  for (let i = 0; i < 15; i++) s += ALPHABET[bytes[i] % ALPHABET.length];
  return 'SM' + TIERS[tier] + s; // 2 + 1 + 15 = 18 位
}

let codes = {};
try { if (fs.existsSync(CODES_FILE)) codes = JSON.parse(fs.readFileSync(CODES_FILE, 'utf8')) || {}; } catch {}

const made = [];
const now = Date.now();
while (made.length < count) {
  const c = randomCode();
  if (codes[c] || made.includes(c)) continue;
  codes[c] = { tier, days, createdAt: now, usedBy: null, usedAt: null };
  made.push(c);
}

if (!dry) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = CODES_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(codes, null, 1));
  fs.renameSync(tmp, CODES_FILE);
}

if (outFile) {
  const p = path.isAbsolute(outFile) ? outFile : path.join(ROOT, '..', outFile);
  fs.writeFileSync(p, made.join('\n') + '\n');
  console.log('已导出：' + p);
}

console.log(`生成 ${made.length} 个「${tier}」码（${days} 天）${dry ? '（dry-run，未写库）' : '，已并入 ' + CODES_FILE}`);
console.log('示例：' + made.slice(0, 3).join('  '));
console.log('当前码池总量：' + Object.keys(codes).length);
