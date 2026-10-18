// 幂等地给所有 *.html 注入 PWA 支持：head 加 manifest/theme/apple 标签，body 前注册 SW
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const HEAD_SNIP = `  <link rel="manifest" href="manifest.webmanifest">
  <meta name="theme-color" content="#0e1116">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
  <link rel="apple-touch-icon" href="icon.svg">
`;
const BODY_SNIP = `  <script>
  if('serviceWorker' in navigator){window.addEventListener('load',function(){navigator.serviceWorker.register('./sw.js').catch(function(){});});}
  </script>
`;

const files = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'));
let headN = 0, bodyN = 0;
for (const f of files) {
  const p = path.join(ROOT, f);
  let html = fs.readFileSync(p, 'utf8');
  if (!html.includes('manifest.webmanifest')) {
    if (html.includes('</head>')) {
      html = html.replace('</head>', HEAD_SNIP + '</head>');
      headN++;
    }
  }
  if (!html.includes('serviceWorker.register')) {
    if (html.includes('</body>')) {
      html = html.replace('</body>', BODY_SNIP + '</body>');
      bodyN++;
    }
  }
  fs.writeFileSync(p, html);
}
console.log(`injected head x${headN}, body x${bodyN} (of ${files.length} html files)`);
