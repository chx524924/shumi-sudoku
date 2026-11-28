#!/usr/bin/env node
/* 生成 sitemap.xml：lastmod 取页面文件的真实修改时间，不再写死日期。
 * 用法：node tools/gen-sitemap.cjs  （或 npm run sitemap）
 * 规则：只收录对外正常 200 的公开页面；内测门禁页与后台页面一律排除。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SITE = 'https://51congming.com';
const PAGES = [
  { file: 'index.html', path: '/', changefreq: 'daily', priority: '1.0' },
  { file: 'sudoku.html', changefreq: 'weekly', priority: '0.9' },
  { file: 'genius.html', changefreq: 'weekly', priority: '0.8' },
  { file: 'killer.html', changefreq: 'weekly', priority: '0.8' },
  { file: 'honeycomb.html', changefreq: 'weekly', priority: '0.8' },
  { file: 'outside.html', changefreq: 'weekly', priority: '0.8' },
  { file: 'jigsaw.html', changefreq: 'weekly', priority: '0.8' },
  { file: 'nonconsecutive.html', changefreq: 'weekly', priority: '0.8' },
  { file: 'diagonal.html', changefreq: 'weekly', priority: '0.8' },
  { file: 'consecutive.html', changefreq: 'weekly', priority: '0.8' },
  { file: 'vx.html', changefreq: 'weekly', priority: '0.8' },
  { file: 'windoku.html', changefreq: 'weekly', priority: '0.8' },
  { file: 'window-diag.html', changefreq: 'weekly', priority: '0.8' },
  { file: 'pyramid.html', changefreq: 'weekly', priority: '0.8' },
  { file: 'pyramid-diag.html', changefreq: 'weekly', priority: '0.8' },
  { file: 'variants.html', changefreq: 'weekly', priority: '0.7' },
  { file: 'puzzle.html', changefreq: 'weekly', priority: '0.8' },
  { file: 'nonogram.html', changefreq: 'weekly', priority: '0.8' },
  { file: 'kakuro.html', changefreq: 'weekly', priority: '0.8' },
  { file: 'rank.html', changefreq: 'daily', priority: '0.6' },
  { file: 'tutorial.html', changefreq: 'monthly', priority: '0.6' },
  { file: 'privacy.html', changefreq: 'yearly', priority: '0.3' },
  { file: 'terms.html', changefreq: 'yearly', priority: '0.3' },
];

// 与 server.js 的 LIMITED_PAGES 保持一致：这些页面对外 404，绝不能进 sitemap
const EXCLUDED = ['thermometers.html', 'slant.html', 'lightup.html', 'slitherlink.html', 'bridges.html'];

function localDate(d) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const urls = [];
for (const page of PAGES) {
  if (EXCLUDED.includes(page.file)) continue;
  const full = path.join(ROOT, page.file);
  if (!fs.existsSync(full)) { console.warn('跳过不存在的文件：' + page.file); continue; }
  const lastmod = localDate(fs.statSync(full).mtime);
  urls.push(`  <url>\n    <loc>${SITE}${page.path || '/' + page.file}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>${page.changefreq}</changefreq>\n    <priority>${page.priority}</priority>\n  </url>`);
}

const xml = '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  urls.join('\n') + '\n</urlset>\n';
fs.writeFileSync(path.join(ROOT, 'sitemap.xml'), xml, 'utf8');
console.log(`sitemap.xml 已生成：${urls.length} 条 URL，lastmod 取文件真实修改时间。`);
console.log('已排除内测门禁页：' + EXCLUDED.join(', '));
