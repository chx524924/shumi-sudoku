// 验证 syncLevelActive 的高亮切换逻辑（从 genius-controller.js 抽取真实函数体执行）
const fs = require('fs');
const src = fs.readFileSync(__dirname + '/../js/genius-controller.js', 'utf8');
const m = src.match(/function syncLevelActive\(\)\s*\{[\s\S]*?\n    \}/);
if (!m) { console.log('!! 未匹配到 syncLevelActive'); process.exit(1); }

// 最小 DOM 桩
function mkEl(cls, level) {
  const set = new Set(cls ? cls.split(' ') : []);
  return {
    cls: set, dataset: { level },
    get classList() { const s = set; return { add: c => s.add(c), remove: c => s.delete(c), contains: c => s.has(c) }; }
  };
}
const pills = [mkEl('lobby-pill active', '简单'), mkEl('lobby-pill', '中等'), mkEl('lobby-pill', '困难')];
const chals = [mkEl('lobby-chal', '每日数独'), mkEl('lobby-chal', '每周数独'), mkEl('lobby-chal', '每月数独')];
const all = [...pills, ...chals];
const document = {
  querySelectorAll: () => all.filter(e => e.cls.has('lobby-pill') || e.cls.has('lobby-chal')),
  querySelector: sel => { const mm = sel.match(/data-level="([^"]+)"/); const lv = mm && mm[1]; return all.find(e => e.dataset.level === lv) || null; }
};

// 用 Function 注入 document + level，执行真实函数体
const Sync = new Function('document', 'level', '\n' + m[0] + '\nreturn syncLevelActive();');

function check(lv, expect) {
  Sync(document, lv);
  const active = pills.filter(p => p.cls.has('active')).map(p => p.dataset.level)
    .concat(chals.filter(c => c.cls.has('active')).map(c => c.dataset.level));
  const ok = active.join(',') === expect;
  console.log(`level=${lv.padEnd(4,'　')} -> 高亮=[${active}] ${ok ? '✓' : '✗ 期望=' + expect}`);
  return ok;
}

let pass = true;
pass &= check('简单', '简单');
pass &= check('每日数独', '每日数独');
pass &= check('每周数独', '每周数独');
pass &= check('困难', '困难');
pass &= check('每月数独', '每月数独');
// 关键回归：从「每日数独」切回「简单」，确认简单重新高亮且每日取消
pass &= check('简单', '简单');
console.log(pass ? '\n✅ 全部通过：高亮随 level 在 常规药丸 与 挑战卡片 间严格二选一' : '\n❌ 存在失败');
process.exit(pass ? 0 : 1);
