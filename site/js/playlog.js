/* ===== 数谜 ShuMi — 游玩日志（按游戏） =====
 * 字段说明：
 *   玩家可见：开始时间、难度、用时、是否完成
 *   不可见（记录于 tr 的 data-* 上）：录入日期、记录ID、clientId、错误数、完成时间戳、游戏标识
 * 用法：Playlog.render(containerEl, gameId)
 */
(function (global) {
  'use strict';

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function fmtTime(sec) {
    if (sec == null) return '—';
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(Math.floor(sec % 60)).padStart(2, '0');
    return m + ':' + s;
  }
  function fmtStart(ts) {
    if (!ts) return '—';
    const d = new Date(ts);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  function ensureStyle() {
    if (document.getElementById('playlog-style')) return;
    const style = document.createElement('style');
    style.id = 'playlog-style';
    style.textContent = `
.playlog{margin-top:18px;border-top:1px dashed var(--line,#222a36);padding-top:16px}
.playlog-title{font-size:14px;font-weight:700;color:var(--text,#e8ecf4);margin-bottom:10px;display:flex;align-items:center;gap:8px}
.playlog-title .pl-dot{width:8px;height:8px;border-radius:50%;background:var(--accent,#3E8BFF)}
.playlog table{width:100%;border-collapse:collapse;font-size:13px}
.playlog th{text-align:left;color:var(--text-3,#5b6675);font-weight:600;padding:6px 8px;border-bottom:1px solid var(--line,#222a36)}
.playlog td{padding:7px 8px;border-bottom:1px solid var(--line,#222a36);color:var(--text,#e8ecf4)}
.playlog tr td:first-child,.playlog tr th:first-child{color:var(--text-2,#9aa6b6)}
.playlog .pl-done{color:var(--success,#34D399);font-weight:600}
.playlog .pl-no{color:var(--text-3,#5b6675)}
.playlog-empty{padding:14px 8px;font-size:12px;color:var(--text-3,#5b6675)}`;
    document.head.appendChild(style);
  }

  function isToday(ts) {
    if (!ts) return false;
    const d = new Date(ts), n = new Date();
    return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  }
  function bestFirst(a, b) {
    const ac = !!a.completed, bc = !!b.completed;
    if (ac !== bc) return ac ? -1 : 1;                 // 通关优先
    if (ac && bc) return (a.time || 0) - (b.time || 0); // 用时短优先
    return (b.startTs || 0) - (a.startTs || 0);        // 未完成：开始时间新在前
  }
  let _midnightTimer = null;
  function scheduleMidnightRefresh(cb) {
    if (_midnightTimer) return;
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 3);
    const ms = Math.max(1000, next - now);
    _midnightTimer = setTimeout(() => { _midnightTimer = null; try { cb(); } catch (e) {} }, ms);
  }

  async function render(container, gameId) {
    if (!container || !gameId) return;
    const _tk = (render._tks || (render._tks = new WeakMap())).get(container) + 1 || 1;
    render._tks.set(container, _tk);
    ensureStyle();
    container.innerHTML = '<div class="playlog-title"><span class="pl-dot"></span>今日游玩日志</div>';
    const cid = (global.Auth && global.Auth.clientId) ? global.Auth.clientId() : '';
    let list = [];
    try {
      const r = await fetch(`/api/playlog?game=${encodeURIComponent(gameId)}&clientId=${encodeURIComponent(cid)}`);
      if (r.ok) { const j = await r.json(); list = (j.list || []).filter(e => isToday(e.startTs)); }
    } catch { /* 忽略，展示空 */ }
    if (render._tks.get(container) !== _tk) return; // 已有更新的渲染，丢弃过期结果
    list.sort(bestFirst);
    // 跨零点自动刷新：次日“今日”过滤为空，日志自然清空
    scheduleMidnightRefresh(() => render(container, gameId));

    if (!list.length) {
      const d = document.createElement('div');
      d.className = 'playlog-empty';
      d.textContent = '今天还没有游玩记录，来玩一局吧～';
      container.appendChild(d);
      return;
    }

    const table = document.createElement('table');
    table.innerHTML = `
      <thead><tr>
        <th>开始时间</th><th>难度</th><th>用时</th><th>是否完成</th>
      </tr></thead>
      <tbody>
        ${list.map(e => `
          <tr data-id="${escapeHtml(e.id || '')}" data-client="${escapeHtml(e.clientId || '')}"
              data-mistakes="${e.mistakes != null ? e.mistakes : ''}" data-ts="${e.ts || ''}"
              data-entrydate="${escapeHtml(e.entryDate || '')}" data-game="${escapeHtml(e.game || '')}">
            <td>${fmtStart(e.startTs)}</td>
            <td>${escapeHtml(e.level || '')}</td>
            <td>${fmtTime(e.time)}</td>
            <td class="${e.completed ? 'pl-done' : 'pl-no'}">${e.completed ? '是' : '否'}</td>
          </tr>`).join('')}
      </tbody>`;
    container.appendChild(table);
  }

  global.Playlog = { render };
})(window);
