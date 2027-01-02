/* ===== 数谜 ShuMi — 统一通关祝贺（数独 / 数谜 通用）=====
 * 通关弹出半透明祝贺框：完成用时 + 按用时/错误分档的赞扬 + 克制礼花，
 * 按钮：[extra] [新游戏] [返回大厅]；手机端（≤860px）中间加「选难度」，
 * 「返回大厅」改「其他谜题」并滚动到页面下方「换种谜题解」（站长 2026-12-31）。点框外或 × 可关闭看棋盘。
 * 用法：WinBar.show(boardWrapEl, { time, mistakes, level, onAgain, onHome, homeLabel, extraBtn })
 *       WinBar.clear(boardWrapEl)
 * 历史：原版有完成弹窗，后被改成棋盘上方祝贺条；2026-12-24 按站长要求恢复弹窗并升级。
 */
(function (global) {
  'use strict';

  function fmt(sec) {
    // 断点续玩墙钟：>=1h H:MM:SS，>=24h 如 2天03:15:20
    if (window.ResumePlay && ResumePlay.fmtElapsed) return ResumePlay.fmtElapsed(sec);
    sec = Math.max(0, Math.floor(sec || 0));
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return m + ':' + s;
  }

  function praise(time, mistakes) {
    if (mistakes === 0 && time <= 180) return '零失误，行云流水——这手感，绝了！';
    if (mistakes === 0) return '零失误通关，稳扎稳打，漂亮！';
    if (time <= 120) return '快如闪电，脑子转得比手还快！';
    if (time <= 300) return '干得漂亮，这道题被你拿下了。';
    if (time <= 900) return '一步一个脚印，硬是推出来了，了不起。';
    return '坚持到底就是胜利，这份耐心难能可贵。';
  }

  var CSS = ''
    + '.wb-overlay{position:fixed;inset:0;z-index:1200;display:flex;align-items:center;justify-content:center;'
    + 'background:rgba(15,23,42,.38);backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px);'
    + 'animation:wb-fade .25s ease both}'
    + '@keyframes wb-fade{from{opacity:0}to{opacity:1}}'
    + '.wb-card{position:relative;width:min(400px,calc(100vw - 40px));text-align:center;'
    + 'background:rgba(255,255,255,.92);border:1px solid rgba(29,78,216,.18);border-radius:20px;'
    + 'padding:34px 30px 28px;box-shadow:0 24px 60px rgba(15,23,42,.28);'
    + 'animation:wb-pop .38s cubic-bezier(.2,1.4,.4,1) both}'
    + '@keyframes wb-pop{from{transform:translateY(14px) scale(.94)}to{transform:none}}'
    + '.wb-close{position:absolute;top:10px;right:14px;border:0;background:none;font-size:22px;'
    + 'color:#94a3b8;cursor:pointer;line-height:1;padding:4px}'
    + '.wb-badge{width:58px;height:58px;margin:0 auto 14px;border-radius:50%;display:flex;'
    + 'align-items:center;justify-content:center;font-size:28px;color:#fff;'
    + 'background:linear-gradient(135deg,#1d4ed8,#ff6a1a);box-shadow:0 10px 24px rgba(29,78,216,.35)}'
    + '.wb-title{font-size:26px;font-weight:800;color:#0f172a;margin:0 0 6px}'
    + '.wb-praise{font-size:15px;color:#475569;margin:0 0 20px;line-height:1.6}'
    + '.wb-stats{display:flex;gap:12px;justify-content:center;margin-bottom:24px}'
    + '.wb-stat{flex:1;background:rgba(29,78,216,.06);border-radius:14px;padding:12px 6px}'
    + '.wb-stat .l{display:block;font-size:12px;color:#64748b;margin-bottom:4px}'
    + '.wb-stat .v{display:block;font-size:24px;font-weight:800;color:#1d4ed8;font-variant-numeric:tabular-nums}'
    + '.wb-actions{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}'
    + '.wb-actions .btn{border-radius:999px;padding:11px 22px;font-size:15px;font-weight:700;cursor:pointer;border:1px solid #cbd5e1;background:#fff;color:#334155}'
    + '.wb-actions .btn-primary{background:#1d4ed8;border-color:#1d4ed8;color:#fff}'
    + '.wb-actions .btn-primary:hover{background:#1e40af}'
    + '.wb-confetti{position:fixed;inset:0;z-index:1201;pointer-events:none}'
    + '@media (max-width:860px){.wb-card{padding:28px 18px 22px}.wb-actions{flex-wrap:nowrap;gap:8px;width:100%}'
    + '.wb-actions .btn{flex:1 1 0;min-width:0;box-sizing:border-box;padding:11px 2px;font-size:14px;white-space:nowrap;text-align:center}}'
    + '@media (prefers-color-scheme:dark){.wb-card{background:rgba(30,41,59,.94);border-color:rgba(125,180,255,.25)}'
    + '.wb-title{color:#f1f5f9}.wb-praise{color:#cbd5e1}.wb-stat{background:rgba(125,180,255,.1)}'
    + '.wb-stat .v{color:#7db4ff}.wb-actions .btn{background:#1e293b;color:#e2e8f0;border-color:#475569}}';

  function ensureCss() {
    if (document.getElementById('wb-css')) return;
    var st = document.createElement('style');
    st.id = 'wb-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  function confetti() {
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var cv = document.createElement('canvas');
    cv.className = 'wb-confetti';
    document.body.appendChild(cv);
    var ctx = cv.getContext('2d');
    cv.width = innerWidth; cv.height = innerHeight;
    var colors = ['#1d4ed8', '#ff6a1a', '#f59e0b', '#22c55e', '#7db4ff'];
    var parts = [];
    for (var i = 0; i < 90; i++) {
      parts.push({
        x: innerWidth / 2 + (Math.random() - 0.5) * innerWidth * 0.5,
        y: innerHeight * 0.32,
        vx: (Math.random() - 0.5) * 9,
        vy: -Math.random() * 9 - 4,
        w: 5 + Math.random() * 6,
        h: 8 + Math.random() * 8,
        r: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 0.3,
        c: colors[i % colors.length]
      });
    }
    var t0 = performance.now();
    (function frame(now) {
      var t = (now - t0) / 1000;
      ctx.clearRect(0, 0, cv.width, cv.height);
      parts.forEach(function (p) {
        p.vy += 0.32; p.x += p.vx; p.y += p.vy; p.r += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.r);
        ctx.globalAlpha = Math.max(0, 1 - t / 2.2);
        ctx.fillStyle = p.c;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      });
      if (t < 2.3) requestAnimationFrame(frame);
      else cv.remove();
    })(t0);
  }

  function clear() {
    var old = document.querySelector('.wb-overlay');
    if (old) old.remove();
    var bar = document.querySelector('.wb-bar');
    if (bar) bar.remove();
  }

  function show(target, opts) {
    opts = opts || {};
    ensureCss();
    clear();

    var ov = document.createElement('div');
    ov.className = 'wb-overlay';
    var stats = '<div class="wb-stat"><span class="l">完成用时</span><span class="v">' + fmt(opts.time) + '</span></div>';
    if (opts.mistakes != null) {
      stats += '<div class="wb-stat"><span class="l">错误</span><span class="v">' + opts.mistakes + '</span></div>';
    }
    if (opts.level) {
      stats += '<div class="wb-stat"><span class="l">难度</span><span class="v" style="font-size:19px;line-height:32px">' + opts.level + '</span></div>';
    }
    var isMobile = !!(window.matchMedia && window.matchMedia('(max-width:860px)').matches);
    var acts = '';
    if (opts.extraBtn) acts += '<button class="btn" data-act="extra">' + opts.extraBtn.label + '</button>';
    acts += '<button class="btn btn-primary" data-act="again">新游戏</button>';
    if (isMobile) acts += '<button class="btn" data-act="diff">选难度</button>';
    if (isMobile) acts += '<button class="btn" data-act="other">其他谜题</button>';
    else if (opts.onHome) acts += '<button class="btn" data-act="home">' + (opts.homeLabel || '返回大厅') + '</button>';

    ov.innerHTML =
      '<div class="wb-card" role="dialog" aria-label="通关">'
      + '<button class="wb-close" data-act="close" aria-label="关闭">&times;</button>'
      + '<div class="wb-badge">✓</div>'
      + '<h2 class="wb-title">通关！</h2>'
      + '<p class="wb-praise">' + praise(opts.time || 0, opts.mistakes) + '</p>'
      + '<div class="wb-stats">' + stats + '</div>'
      + '<div class="wb-actions">' + acts + '</div>'
      + '</div>';
    document.body.appendChild(ov);
    confetti();

    ov.addEventListener('click', function (e) {
      if (e.target === ov) clear();
    });
    var again = ov.querySelector('[data-act="again"]');
    var diff = ov.querySelector('[data-act="diff"]');
    var other = ov.querySelector('[data-act="other"]');
    var home = ov.querySelector('[data-act="home"]');
    var extra = ov.querySelector('[data-act="extra"]');
    var close = ov.querySelector('[data-act="close"]');
    if (again) again.onclick = function () { clear(); if (opts.onAgain) opts.onAgain(); };
    if (diff) diff.onclick = function () {
      clear();
      // 与游戏页「选难度」按钮同一弹窗（game-shell 暴露）；兜底点原按钮/滚到难度面板
      if (typeof window.__SHUMI_OPEN_DIFF__ === 'function') window.__SHUMI_OPEN_DIFF__();
      else {
        var b = document.getElementById('btn-pick-diff');
        if (b) b.click();
        else {
          var dp = document.getElementById('diff-panel');
          if (dp) dp.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
    };
    if (other) other.onclick = function () {
      clear();
      var t = document.getElementById('games-bottom');
      if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    if (home) home.onclick = function () { clear(); if (opts.onHome) opts.onHome(); };
    if (extra) extra.onclick = function () { if (opts.extraBtn && opts.extraBtn.onClick) opts.extraBtn.onClick(extra); };
    if (close) close.onclick = clear;
    return ov;
  }

  global.WinBar = { show: show, clear: clear, fmt: fmt };
})(typeof window !== 'undefined' ? window : globalThis);
