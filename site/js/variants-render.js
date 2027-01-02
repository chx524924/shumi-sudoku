/* ===== 数谜 ShuMi — 变形数独棋盘覆盖层渲染 =====
 * 在 common.js 建好的 9×9 棋盘之上，叠加该玩法的可视化标记：
 *  杀手笼虚线+和、V/X 标记、连续白点、外提示条、对角线/金字塔/窗口/锯齿/蜂巢区域着色。
 * 用一块透明 SVG 覆盖 540×540 棋盘，按 60px/格定位。
 */
(function (global) {
  'use strict';

  const CELL = 60; // 540/9

  function ensureOverlay(rule) {
    let ov = global.__variantOv;
    if (ov) { ov.remove(); global.__variantOv = null; }
    const boardEl = document.getElementById('board');
    if (!boardEl) return null;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'variant-overlay');
    svg.setAttribute('viewBox', '0 0 540 540');
    // 直接挂进棋盘元素本身对齐格子区：绝对定位的基准是 padding box
    // （已在 3px 外边框内侧），left/top/right/bottom 全 0 即与格子区
    // content box 完全重合，标记坐标严格落在两格公共边中点。
    // 注意不能写 3px：那会把边框重复算一遍，覆盖层再内缩 3px 向中心
    // 收缩、边缘标记差 3px（2027-01-02 本地实测 rect 证实）。
    // 不能按父级 .board-wrap 铺满：≤1100px 时棋盘曾被旧规则限宽 540px、
    // wrap 却按 --b 更宽，覆盖层被拉大，锯齿区域框/杀手笼/VX 标记整体
    // 向右下错位（站长 2027-01-02 手机截图）。挂进棋盘后无论棋盘实际
    // 多大、wrap 多宽、窗口怎么缩放，覆盖层永远与格子区同尺寸同位置。
    boardEl.style.position = 'relative';
    svg.setAttribute('style', 'position:absolute;left:0;top:0;right:0;bottom:0;width:auto;height:auto;pointer-events:none;z-index:5');
    boardEl.appendChild(svg);
    global.__variantOv = svg;
    return svg;
  }

  const NS = 'http://www.w3.org/2000/svg';
  function el(tag, attrs) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }
  const rc = (i) => ({ r: Math.floor(i / 9), c: i % 9 });
  const cx = (c) => c * CELL + CELL / 2;
  const cy = (r) => r * CELL + CELL / 2;

  function draw(rule, extras) {
    const svg = ensureOverlay(rule);
    if (!svg) return;
    const t = rule.type;

    // 1) 区域着色（对角线/金字塔/窗口/锯齿/蜂巢）
    //    统一配色：窗口 / 金字塔 / 对角线 X 三者同色（浅蓝填充 #3E8BFF 17% + #4A7AD9 描边）
    if (rule.regions && (t === 'diagonal' || t === 'pyramid' || t === 'pyramid-diag' || t === 'windoku' || t === 'window-diag' || t === 'jigsaw' || t === 'honeycomb')) {
      const REGION_FILL = 'rgba(62,139,255,.17)', REGION_STROKE = '#4A7AD9';
      if (t === 'diagonal' || t === 'pyramid-diag' || t === 'window-diag' || t === 'honeycomb') {
        // 高亮两条对角线：逐格着色 + 沿对角线真实周长描边（形成清晰的 X）
        for (let d = 0; d < 2; d++) {
          const cells = [];
          for (let i = 0; i < 9; i++) cells.push(d === 0 ? i * 9 + i : i * 9 + (8 - i));
          for (const i of cells) shade(svg, i, REGION_FILL);
          const outline = cageOutlinePath(cells, 0);
          if (outline) svg.appendChild(el('path', { d: outline, fill: 'none', stroke: REGION_STROKE, 'stroke-width': 2, 'stroke-linejoin': 'round' }));
        }
      }
      if (t === 'windoku' || t === 'window-diag') {
        // 高亮4窗口
        const spans = [[1,2,3,1,2,3],[1,2,3,5,6,7],[5,6,7,1,2,3],[5,6,7,5,6,7]];
        for (const [r1,r2,r3,c1,c2,c3] of spans) {
          svg.appendChild(el('rect', { x: c1*CELL, y: r1*CELL, width: 3*CELL, height: 3*CELL, fill: REGION_FILL, stroke: REGION_STROKE, 'stroke-width': 2, rx: 6 }));
        }
      }
      if (t === 'pyramid' || t === 'pyramid-diag') {
        // 金字塔区域：逐格着色 + 沿区域真实周长描边（三角/菱形轮廓都准确）
        for (const reg of rule.regions.slice(0, 4)) {
          for (const i of reg) shade(svg, i, REGION_FILL);
          const outline = cageOutlinePath(reg, 0);
          if (outline) svg.appendChild(el('path', { d: outline, fill: 'none', stroke: REGION_STROKE, 'stroke-width': 2, 'stroke-linejoin': 'round' }));
        }
      }
      if (t === 'jigsaw') {
        // 锯齿宫：格子底色由 common.js 上实色，此处沿每个区域真实周长画深色粗描边，让相邻区域的边界一目了然
        for (const reg of rule.regions) {
          const outline = cageOutlinePath(reg, 0);
          if (outline) svg.appendChild(el('path', { d: outline, fill: 'none', stroke: '#2F3B52', 'stroke-width': 3, 'stroke-linejoin': 'round' }));
        }
      }
    }

    // 2) VX 标记
    if (extras.marks && (t === 'vx' || t === 'consecutive')) {
      // 格线是左侧/上侧格子的 border（box-sizing:border-box），整条线宽都
      // 落在公共边的左/上侧：粗宫线 3px 的像素中点在公共边左/上 1.5px，
      // 细线 1px 在 0.5px（站长 2026-12-31 指出左右宫分割线上的 X 不在
      // 线宽中点）。标记中心须对齐线宽中点而非公共边本身。线宽是恒定
      // CSS px，SVG 坐标按棋盘实际宽度换算（540 单位 = overlay 宽）。
      const ovW = svg.getBoundingClientRect().width || 540;
      const lineCenter = (divider) => ((divider % 3 === 0 ? 3 : 1) / 2) * (540 / ovW);
      for (const m of extras.marks) {
        const A = rc(m.a), B = rc(m.b);
        let x = (A.c + B.c) / 2 * CELL + CELL / 2;
        let y = (A.r + B.r) / 2 * CELL + CELL / 2;
        if (A.r === B.r) x -= lineCenter(Math.max(A.c, B.c)); // 竖线：左移半线宽
        else y -= lineCenter(Math.max(A.r, B.r));              // 横线：上移半线宽
        if (m.type === 'con') {
          svg.appendChild(el('circle', { cx: x, cy: y, r: 4.5, fill: '#0E9F6E', stroke: '#fff', 'stroke-width': 1.2 }));
        } else {
          // V/X 用路径笔画而非文字：SVG text 的 text-anchor/dominant-baseline
          // 按字体 em 框对齐，字形墨迹实际偏左上，格线穿不过字母中心（站长
          // 2026-12-31 手机截图指出）。路径以 (x,y) 为几何中心对称绘制，
          // 格线必过中心点，手机/电脑/任何字体一致。半宽 5、半高 5.5
          // （约原 16px 字号墨迹大小），不贴候选数。
          const hw = 5, hh = 5.5;
          const d = m.type === 'V'
            ? 'M' + (x - hw) + ' ' + (y - hh) + 'L' + x + ' ' + (y + hh) + 'L' + (x + hw) + ' ' + (y - hh)
            : 'M' + (x - hw) + ' ' + (y - hh) + 'L' + (x + hw) + ' ' + (y + hh) +
              'M' + (x + hw) + ' ' + (y - hh) + 'L' + (x - hw) + ' ' + (y + hh);
          svg.appendChild(el('path', {
            d: d, fill: 'none', stroke: m.type === 'V' ? '#0E9F6E' : '#2563EB',
            'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
            'data-vx-mark': m.type
          }));
        }
      }
    }

    // 3) 杀手笼 —— 沿笼实际周长描边并向内缩 1.5px（严格紧贴格边，只比格子边框小一点点），
    //    把整格内部空间让给候选数；旧版内缩 5px 会穿过下排候选(7/8/9)且相邻笼间出现双虚线。
    if (extras.cageSums) {
      for (const cage of extras.cageSums) {
        const d = cageOutlinePath(cage.cells, 1);
        if (d) {
          svg.appendChild(el('path', {
            d: d, fill: 'none', stroke: '#4B5563', 'stroke-width': 1.8,
            'stroke-linejoin': 'round', 'stroke-dasharray': '7 5'
          }));
        }
        // 和标在笼内"最上且最左"的格子的左上角（随内缩偏移）
        const cells = cage.cells.map(rc);
        let tl = cells[0];
        cells.forEach(p => { if (p.r < tl.r || (p.r === tl.r && p.c < tl.c)) tl = p; });
        const sx = tl.c * CELL + 2.5, sy = tl.r * CELL + 11;
        // 先画一块白底小圆角方块，遮住穿过此角的虚线（重叠处只显示数字，不显示虚线）。
        // 框宽按位数收紧（旧版固定 22×16，一位数也占两位数宽，右缘盖住候选数 1）：
        // 11px 等宽字每位约 6.6px，框 = 位数×6.6 + 2.6 内边距，高 12.3。
        // 以 60px 格计：两位数框右缘在格内 16.8px、下缘 13.5px，
        // 候选 1 字形约在 x 17.3–23.1 / y 14.4–24.1（见 style.css 杀手候选内边距），不重叠。
        const digits = String(cage.sum).length;
        svg.appendChild(el('rect', {
          x: sx - 1.5, y: sy - 9.8, width: digits * 6.6 + 2.6, height: 12.3, rx: 2, fill: '#FFFFFF', opacity: 0.96
        }));
        const sumText = el('text', {
          x: sx, y: sy,
          'font-family': 'monospace', 'font-size': 11, 'font-weight': 700, fill: '#C2410C'
        });
        sumText.textContent = cage.sum;
        svg.appendChild(sumText);
      }
    }

    // 4) 外提示
    if (extras.outside && t === 'outside') {
      // 提示已渲染在 label 区域（见 common.js 的 buildLabels）；这里不需要额外 SVG
    }
  }

  function shade(svg, i, color) {
    const { r, c } = rc(i);
    svg.appendChild(el('rect', { x: c * CELL, y: r * CELL, width: CELL, height: CELL, fill: color, 'stroke-width': 0 }));
  }

  /* 沿笼实际周长生成 SVG 路径，可指定内缩像素 inset（避免虚线框压在格子边框上）。
     做法：先按未内缩的边界段链成闭环，再把每段向笼内侧平移 inset，
     相邻段若垂直则在交点处相接，共线则直接延续。
     关键：必须做越界判断，否则 c-1=-1 会算成上一行最后一格(r*9-1)，
     导致"上排末格与下行首格"被误判为相邻而画出虚假连接边。 */
  function cageOutlinePath(cellIdxs, inset) {
    inset = inset || 0;
    const m = inset / CELL; // 单位坐标下的内缩量
    const inCage = new Set(cellIdxs);
    const has = (r, c) => (r < 0 || r >= 9 || c < 0 || c >= 9) ? false : inCage.has(r * 9 + c);
    // 每段携带：h=是否水平边，f=固定坐标，inward=内缩方向(+1/-1)
    const segs = [];
    for (const i of cellIdxs) {
      const r = Math.floor(i / 9), c = i % 9;
      if (!has(r - 1, c)) segs.push({ x1: c + 1, y1: r, x2: c, y2: r, h: true, f: r, inward: +1 });
      if (!has(r, c - 1)) segs.push({ x1: c, y1: r, x2: c, y2: r + 1, h: false, f: c, inward: +1 });
      if (!has(r + 1, c)) segs.push({ x1: c, y1: r + 1, x2: c + 1, y2: r + 1, h: true, f: r + 1, inward: -1 });
      if (!has(r, c + 1)) segs.push({ x1: c + 1, y1: r + 1, x2: c + 1, y2: r, h: false, f: c + 1, inward: -1 });
    }
    if (!segs.length) return '';
    const key = (x, y) => x + ',' + y;
    const out = new Map();
    segs.forEach((s, idx) => { const k = key(s.x1, s.y1); if (!out.has(k)) out.set(k, []); out.get(k).push(idx); });
    const used = new Array(segs.length).fill(false);
    let d = '';
    for (let start = 0; start < segs.length; start++) {
      if (used[start]) continue;
      let cur = start; const loop = []; let guard = 0;
      while (cur !== -1 && !used[cur] && guard++ < segs.length * 2) {
        used[cur] = true; loop.push(segs[cur]);
        const cands = (out.get(key(segs[cur].x2, segs[cur].y2)) || []).filter(x => !used[x]);
        cur = cands.length ? cands[0] : -1;
      }
      if (loop.length >= 3) {
        const pts = [];
        for (let k = 0; k < loop.length; k++) {
          const A = loop[k], B = loop[(k + 1) % loop.length];
          const fa = A.f + A.inward * m, fb = B.f + B.inward * m;
          if (A.h !== B.h) {
            // 垂直相接：交点 = (水平段的固定 y, 垂直段的固定 x)
            pts.push(A.h ? { x: fb, y: fa } : { x: fa, y: fb });
          } else {
            // 共线延续：取下一段的起点参数
            pts.push(A.h ? { x: B.x1, y: fa } : { x: fa, y: B.y1 });
          }
        }
        d += 'M' + pts[0].x * CELL + ' ' + pts[0].y * CELL;
        for (let k = 1; k < pts.length; k++) d += 'L' + pts[k].x * CELL + ' ' + pts[k].y * CELL;
        d += 'Z';
      }
    }
    return d;
  }

  global.VariantsRender = { draw, ensureOverlay, cageOutlinePath };
})(typeof window !== 'undefined' ? window : globalThis);