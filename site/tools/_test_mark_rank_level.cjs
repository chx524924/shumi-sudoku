// 验证 markRankLevel：标题带难度、重复切换不累积后缀、元素缺失不报错
const fs = require('fs');
const files = ['js/common.js', 'js/game.js', 'js/genius-controller.js', 'js/honeycomb.js'];

function mkEl(tag, cls) {
  const set = new Set(cls ? cls.split(' ') : []);
  return {
    tag, cls: set, dataset: {}, _text: '',
    get classList() { const s = set; return { add: c => s.add(c), remove: c => s.delete(c), contains: c => s.has(c) }; },
    get textContent() { return this._text; },
    set textContent(v) { this._text = v; },
    querySelector(sel) { return sel === '.c-title' ? this._title || null : null; },
    closest(sel) { return sel === '.rank-card' && this.cls.has('rank-card') ? this : null; }
  };
}

let allPass = true;
for (const f of files) {
  const src = fs.readFileSync(__dirname + '/../' + f, 'utf8');
  // 用花括号配对精确提取函数体（各文件缩进不同，靠缩进正则会截错）
  const headIdx = src.indexOf('function markRankLevel(el, lv)');
  let body = null;
  if (headIdx >= 0) {
    const open = src.indexOf('{', headIdx);
    let depth = 0;
    for (let i = open; i < src.length; i++) {
      const ch = src[i];
      if (ch === '{') depth++;
      else if (ch === '}') { depth--; if (depth === 0) { body = src.slice(headIdx, i + 1); break; } }
    }
  }
  if (!body) { console.log(`${f}: ✗ 未找到 markRankLevel`); allPass = false; continue; }

  const card = mkEl('div', 'rank-card');
  const title = mkEl('span', 'c-title');
  title._text = '🏆 最快榜单';
  card._title = title;
  const list = mkEl('div', 'rank-list');
  list.closest = sel => (sel === '.rank-card' ? card : null);

  const fn = new Function('document', '\n' + body + '\nreturn markRankLevel;')({});

  // 连续切换到不同难度：不应累积后缀
  fn(list, '简单');
  const t1 = title.textContent;
  fn(list, '困难');
  const t2 = title.textContent;
  fn(list, '每月数独');
  const t3 = title.textContent;

  const ok1 = t1 === '🏆 最快榜单 · 简单';
  const ok2 = t2 === '🏆 最快榜单 · 困难';
  const ok3 = t3 === '🏆 最快榜单 · 每月数独';

  // 元素缺失不应抛错
  let noThrow = true;
  try { fn(mkEl('div', 'other'), '简单'); fn(null, '简单'); fn({}, '简单'); } catch (e) { noThrow = false; }

  const pass = ok1 && ok2 && ok3 && noThrow;
  allPass = allPass && pass;
  console.log(`${f}: ${pass ? '✓' : '✗'}  简单→"${t1}" | 困难→"${t2}" | 每月数独→"${t3}" | 缺失安全=${noThrow}`);
}
console.log(allPass ? '\n✅ 全部通过：标题正确带难度、切换不累积、缺失元素不报错' : '\n❌ 存在失败');
process.exit(allPass ? 0 : 1);
