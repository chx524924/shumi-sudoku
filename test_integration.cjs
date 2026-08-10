/* 数谜前端集成测试（jsdom）：验证 登录含密码 + 笔记模式开关 + 确认/笔记输入行为 */
const { JSDOM } = require('jsdom');
const path = require('path');
const fs = require('fs');

const HTML = path.resolve(__dirname, 'site/sudoku.html');
const SITE = path.resolve(__dirname, 'site');
const results = [];
const assert = (name, cond) => results.push([name, !!cond]);

(async () => {
  // 读取页面，去掉外部资源引用，改为内联脚本，避免走网络
  let html = fs.readFileSync(HTML, 'utf8')
    .replace(/<link[^>]*fonts\.googleapis[^>]*>/g, '')
    .replace(/<script src="js\/sudoku\.js"><\/script>/, '')
    .replace(/<script src="js\/game\.js"><\/script>/, '');
  const sudokuJs = fs.readFileSync(path.join(SITE, 'js/sudoku.js'), 'utf8');
  const gameJs = fs.readFileSync(path.join(SITE, 'js/game.js'), 'utf8');
  html = html.replace('</body>',
    '\n<script>' + sudokuJs + '</script>\n<script>' + gameJs + '</script>\n</body>');

  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    url: 'http://localhost/sudoku.html',
    beforeParse(w) {
      w.fetch = async (url, opts) => {
        const u = String(url); let body = {};
        if (u.includes('/api/login')) {
          const p = JSON.parse((opts && opts.body) || '{}');
          body = (!p.name || !p.password) ? { ok: false, error: '请填写密码' }
                                         : { ok: true, name: p.name, registered: true };
        } else if (u.includes('/api/board')) body = { ok: true, period: 'day', board: [] };
        else if (u.includes('/api/me')) body = { ok: true, profile: { name: '', games: 0, totalScore: 0, bonusTotal: 0, best: null, dayRank: null } };
        else if (u.includes('/api/submit')) body = { ok: true, score: 1000, profile: { name: '', games: 1, totalScore: 10, best: { time: 1, level: '简单', score: 1000 } } };
        else if (u.includes('/api/feed')) body = { ok: true, feed: [] };
        else if (u.includes('/api/health')) body = { ok: true, players: 0 };
        return { ok: true, json: async () => body, text: async () => JSON.stringify(body) };
      };
      if (!w.crypto || !w.crypto.randomUUID) {
        w.crypto = w.crypto || {};
        w.crypto.randomUUID = () => 'id-' + Math.random().toString(16).slice(2);
      }
      w.Math.random = () => 0.5; // 固定谜题，便于渲染
    },
  });
  const { window } = dom;
  const { document } = window;
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  await wait(400);

  // 1) 登录弹窗含密码
  assert('登录弹窗存在', document.getElementById('login-pop'));
  assert('昵称输入框存在', document.getElementById('login-name'));
  assert('密码输入框存在', document.getElementById('login-pass'));
  assert('错误提示元素存在', document.getElementById('login-err'));
  assert('笔记模式切换按钮存在', document.getElementById('tg-notes'));

  // 2) 笔记模式开关（按钮）
  const tg = document.getElementById('tg-notes');
  assert('初始笔记模式=关', tg.getAttribute('aria-pressed') === 'false');
  tg.click();
  assert('点击→笔记模式=开', tg.getAttribute('aria-pressed') === 'true');
  tg.click();
  assert('再点击→笔记模式=关', tg.getAttribute('aria-pressed') === 'false');

  // 3) 登录流程
  document.getElementById('login-name').value = '测试员';
  document.getElementById('login-pass').value = 'pw123';
  document.getElementById('login-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await wait(150);
  assert('登录后弹窗关闭', !document.getElementById('login-pop').classList.contains('show'));
  assert('登录后显示用户态', document.getElementById('lp-user').style.display !== 'none');
  assert('localStorage 记住登录', window.localStorage.getItem('shumi_logged_in') === '1');
  assert('localStorage 存昵称', window.localStorage.getItem('shumi_player_name') === '测试员');

  // 4) 开始游戏渲染棋盘
  document.getElementById('btn-start-game').click();
  await wait(250);
  const cells = document.querySelectorAll('#board .cell');
  assert('棋盘渲染81格', cells.length === 81);

  // 5) 确认模式：填数字 + 同数清除
  let e1 = -1; cells.forEach((c, i) => { if (e1 < 0 && !c.classList.contains('given')) e1 = i; });
  assert('存在可填空格', e1 >= 0);
  cells[e1].click();
  document.dispatchEvent(new window.KeyboardEvent('keydown', { key: '5', bubbles: true }));
  await wait(60);
  assert('确认模式填入数字5', cells[e1].querySelector('.num').textContent === '5');
  document.dispatchEvent(new window.KeyboardEvent('keydown', { key: '5', bubbles: true }));
  await wait(60);
  assert('再次输入同数→清除', cells[e1].querySelector('.num').textContent === '');

  // 6) 笔记模式：写候选数
  document.getElementById('tg-notes').click();
  assert('进入笔记模式', document.getElementById('tg-notes').getAttribute('aria-pressed') === 'true');
  let e2 = -1; cells.forEach((c, i) => { if (e2 < 0 && i !== e1 && !c.classList.contains('given')) e2 = i; });
  cells[e2].click();
  document.dispatchEvent(new window.KeyboardEvent('keydown', { key: '3', bubbles: true }));
  await wait(60);
  const nt = cells[e2].querySelector('.notes');
  assert('笔记模式写入候选3', nt.children[2].style.visibility === 'visible');

  // 汇总
  let pass = 0;
  results.forEach(([n, ok]) => { console.log((ok ? 'PASS' : 'FAIL') + '  ' + n); if (ok) pass++; });
  console.log(`\n${pass}/${results.length} passed`);
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error('TEST ERROR', e); process.exit(2); });
