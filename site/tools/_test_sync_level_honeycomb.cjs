// 验证 honeycomb.js 中 syncLevelActive 的高亮切换逻辑（从真实文件抽取函数体执行）
const fs = require('fs');
const src = fs.readFileSync(__dirname + '/../js/honeycomb.js', 'utf8');
const m = src.match(/function syncLevelActive\(\)\s*\{[\s\S]*?\n    \}/);
if (!m) { console.log('!! 未匹配到 syncLevelActive'); process.exit(1); }

function mkEl(cls, level) {
  const set = new Set(cls ? cls.split(' ') : []);
  return {
    cls: set, dataset: { level },
    get classList() { const s = set; return { add: c => s.add(c), remove: c => s.delete(c), contains: c => s.has(c) }; }
  };
}
// 蜂巢含 简单/中等/困难/残酷/地狱 五个常规药丸 + 三个挑战卡
const pills = ['简单', '中等', '困难', '残酷', '地狱'].map(l => mkEl(l === '简单' ? 'lobby-pill active' : 'lobby-pill', l));
const chals = ['每日数独', '每周数独', '每月数独'].map(l => mkEl('lobby-chal', l));
const all = [...pills, ...chals];
const document = {
  querySelectorAll: () => all.filter(e => e.cls.has('lobby-pill') || e.cls.has('lobby-chal')),
  querySelector: sel => { const mm = sel.match(/data-level="([^"]+)"/); const lv = mm && mm[1]; return all.find(e => e.dataset.level === lv) || null; }
};

const Sync = new Function('document', 'level', '\n' + m[0] + '\nreturn syncLevelActive();');

function check(lv, expect) {
  Sync(document, lv);
  const active = pills.filter(p => p.cls.has('active')).map(p => p.dataset.level)
    .concat(chals.filter(c => c.cls.has('active')).map(c => c.dataset.level));
  const ok = active.join(',') === expect;
  console.log(`level=${lv.padEnd(4, '　')} -> 高亮=[${active}] ${ok ? '✓' : '✗ 期望=' + expect}`);
  return ok;
}

let pass = true;
pass &= check('简单', '简单');
pass &= check('每日数独', '每日数独');
pass &= check('每周数独', '每周数独');
pass &= check('地狱', '地狱');
pass &= check('每月数独', '每月数独');
pass &= check('困难', '困难'); // 回归：切回常规药丸，挑战卡应取消
console.log(pass ? '\n✅ 全部通过：蜂巢高亮随 level 在 常规药丸 与 挑战卡片 间严格二选一' : '\n❌ 存在失败');
process.exit(pass ? 0 : 1);
