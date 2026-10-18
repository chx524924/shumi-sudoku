/* 端到端验证：通关提交后 /api/board 是否会立刻返回新成绩。
 * 用法：node tools/_test_board_on_complete.cjs
 */
'use strict';
const { spawn } = require('child_process');
const path = require('path');

const PORT = 4251;
const BASE = `http://127.0.0.1:${PORT}`;

function startServer() {
  return new Promise((res, rej) => {
    const srv = path.join(__dirname, '..', 'server.js');
    const p = spawn(process.execPath, [srv], { env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'pipe'] });
    p.stdout.once('data', () => res(p));
    p.stderr.on('data', d => process.stderr.write('[srv] ' + d));
    setTimeout(() => rej(new Error('server start timeout')), 8000);
  });
}

async function post(p, body) {
  const r = await fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return r.json();
}
async function get(p) {
  const r = await fetch(BASE + p);
  return r.json();
}

(async () => {
  const srv = await startServer();
  const cid = 'e2e_' + Date.now();
  const level = '简单';
  const game = 'sudoku';

  try {
    // 1) 开局
    const st = await post('/api/playlog/start', { clientId: cid, name: 'E2E测试员', level, game });
    console.log('1) start ->', st.ok ? 'ok id=' + st.id : JSON.stringify(st));

    const q = (period) => `/api/board?period=${period}&game=${game}&level=${encodeURIComponent(level)}&clientId=${cid}`;

    // 2) 提交前：今日榜快照
    const before = await get(q('day'));
    console.log('2) 通关前 day 榜条数 =', before.board.length, '| 含我 =', before.board.some(b => b.clientId === cid));

    // 3) 通关提交（time 必须 >=10，否则被服务端"异常局"过滤）
    const done = await post('/api/playlog/complete', { id: st.id, time: 120, mistakes: 0, name: 'E2E测试员', clientId: cid });
    console.log('3) complete ->', done.ok ? 'ok' : JSON.stringify(done));

    // 4) 提交后立即查榜（模拟玩家通关后前端刷新）
    const after = await get(q('day'));
    const me = after.board.find(b => b.clientId === cid);
    console.log('4) 通关后 day 榜条数 =', after.board.length, '| 含我 =', !!me, me ? `time=${me.time} rank=${me.rank}` : '');

    // 5) 分难度隔离：换个难度查，不应出现我（我只打了"简单"）
    const other = await get(`/api/board?period=all&game=${game}&level=${encodeURIComponent('困难')}&clientId=${cid}`);
    console.log('5) 全部周期"困难"榜含我 =', other.board.some(b => b.clientId === cid), '(应为 false)');

    // 6) 小于 10 秒的异常局是否会被剔除
    const st2 = await post('/api/playlog/start', { clientId: cid + '_x', name: '作弊哥', level, game });
    await post('/api/playlog/complete', { id: st2.id, time: 3, mistakes: 0, name: '作弊哥', clientId: cid + '_x' });
    const cheat = await get(q('day'));
    console.log('6) 3秒异常局是否进榜 =', cheat.board.some(b => b.clientId === cid + '_x'), '(应为 false)');

    const pass = !!me && me.time === 120;
    console.log('\n结论：', pass ? '✅ 后端「通关→上榜」链路正常' : '❌ 后端未即时上榜');
  } catch (e) {
    console.error('测试异常:', e);
  } finally {
    srv.kill();
  }
})();
