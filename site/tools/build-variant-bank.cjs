/* build-variant-bank.cjs — 为变形数独生成静态题库 JSON
 * 产出：bank/<id>/<level>.json
 *   - 困难(hard).json  → 数组（随机抽一题）
 *   - 每日(daily).json / 每周(weekly).json / 每月(monthly).json → 对象，键为日期标签，
 *     值即该题；同一日期所有玩家一致（数据来自同一份文件）。
 * 设计：复用浏览器端引擎（SudokuVariants.generate），题目以完整 {puzzle,solution,extras} 形态落盘，
 *       玩家端 common.js 直接 pickSync 取用，零实时生成、不卡 UI。
 *
 * 用法：
 *   node build-variant-bank.cjs                 # 全量构建（11 变体 × 困难/每日/周/月）
 *   VARIANT=outside node build-variant-bank.cjs # 仅构建某一种（联调用）
 *   DRY=1 node build-variant-bank.cjs          # 小样本冒烟（每档 1 题，验证管线）
 */
const fs = require('fs');
const path = require('path');

// —— 加载引擎（副作用：挂到 globalThis；注意不要用返回值覆盖全局副作用）——
require('../js/variants-data.js');   // -> globalThis.VariantsData
require('../js/killer-gen.js');      // -> globalThis.KillerGen
require('../js/vx-gen.js');          // -> globalThis.VXGen
require('../js/outside-gen.js');     // -> globalThis.OutsideGen
require('../js/sudoku-variants.js'); // -> globalThis.SudokuVariants
const SV = globalThis.SudokuVariants;

const DRY = process.env.DRY === '1';
const ONLY = process.env.VARIANT || null;
const ROOT = path.join(__dirname, '..');
const BANK_DIR = path.join(ROOT, 'bank');

// 仅纳入走 common.js 控制器的 11 种变体（standard 用 game.js、honeycomb 独立引擎，不在此列）
const VARIANT_IDS = ['killer', 'vx', 'outside', 'consecutive', 'nonconsecutive', 'jigsaw', 'diagonal', 'pyramid', 'pyramid-diag', 'windoku', 'window-diag'];

// 与 bank.js 完全一致的日期键
function dayKey(d) { return d.getUTCFullYear() + '-' + (d.getUTCMonth() + 1) + '-' + d.getUTCDate(); }
function weekKey(d) {
  const onejan = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const wk = Math.ceil((((d - onejan) / 86400000) + onejan.getUTCDay() + 1) / 7);
  return d.getUTCFullYear() + '-W' + wk;
}
function monthKey(d) { return d.getUTCFullYear() + '-' + (d.getUTCMonth() + 1); }
function addPeriod(mode, base, k) {
  if (mode === 'daily') return new Date(base.getTime() + k * 86400000);
  if (mode === 'weekly') return new Date(base.getTime() + k * 7 * 86400000);
  return new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + k, base.getUTCDate()));
}
const fileKey = { '困难': 'hard', '每日': 'daily', '每周': 'weekly', '每月': 'monthly' };

function gen(rule, level) {
  const t0 = Date.now();
  const res = SV.generate(rule, level);
  const ms = Date.now() - t0;
  if (!res || !res.puzzle) throw new Error('generate returned empty');
  return { res, ms };
}

// —— 入库前强制校验：任何一项不过都拒绝落盘 ——
function connected(cells) {
  const set = new Set(cells);
  const seen = new Set([cells[0]]);
  const q = [cells[0]];
  while (q.length) {
    const x = q.pop();
    const r = Math.floor(x / 9), c = x % 9;
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nr = r + dr, nc = c + dc;
      if (nr < 0 || nr > 8 || nc < 0 || nc > 8) continue;
      const j = nr * 9 + nc;
      if (set.has(j) && !seen.has(j)) { seen.add(j); q.push(j); }
    }
  }
  return seen.size === set.size;
}

function verifyPuzzle(id, res) {
  const { puzzle, solution, extras } = res;
  if (!puzzle || !solution || puzzle.length !== 81 || solution.length !== 81) throw new Error('结构不完整');
  for (let i = 0; i < 81; i++) {
    if (puzzle[i] !== 0 && puzzle[i] !== solution[i]) throw new Error('题面与解不一致 @' + i);
    if (solution[i] < 1 || solution[i] > 9) throw new Error('解含非法值 @' + i);
  }
  const rule = globalThis.VariantsData.byId[id];
  // 锯齿：必须自带 9 区域，且 9×9 全覆盖、互不重叠、四连通；用实际区域校验
  let eff = rule;
  if (id === 'jigsaw') {
    const regs = extras && extras.regions;
    if (!regs || regs.length !== 9) throw new Error('jigsaw 缺少 regions（渲染会错）');
    const seen = new Set();
    for (const reg of regs) {
      if (!Array.isArray(reg) || reg.length !== 9) throw new Error('jigsaw 区域大小≠9');
      for (const i of reg) { if (seen.has(i)) throw new Error('jigsaw 区域重叠 @' + i); seen.add(i); }
      if (!connected(reg)) throw new Error('jigsaw 区域不连通');
    }
    if (seen.size !== 81) throw new Error('jigsaw 区域未覆盖 81 格');
    eff = Object.assign({}, rule, { regions: regs });
  }
  // 解的合法性。vx/killer/outside 的专属约束由各自专用求解器验证，这里只查行/列/宫（标准约束）
  const stdLike = (id === 'vx' || id === 'killer' || id === 'outside') ? { type: 'standard' } : eff;
  const ctx = SV.buildCtx(stdLike);
  for (let i = 0; i < 81; i++) {
    const v = solution[i];
    solution[i] = 0;
    const ok = SV.isLegal(ctx, solution, i, v);
    solution[i] = v;
    if (!ok) throw new Error('解违反变体约束 @' + i);
  }
  // 唯一解：按各变体自己的求解语义验证
  if (id === 'vx') {
    // V/X 全标语义：标记是约束（标记对和=5/10，未标记对不得为 5/10）
    const vr = globalThis.VXGen.countSolutions(extras.marks || [], puzzle.slice(), 300000);
    if (!(vr.complete && vr.count === 1)) throw new Error('vx 非唯一解（VX语义 count=' + vr.count + '）');
    const expect = SV.deriveExtras({ type: 'vx' }, solution).marks;
    const key = m => Math.min(m.a, m.b) + ',' + Math.max(m.a, m.b) + m.type;
    const s1 = new Set(expect.map(key)), s2 = new Set((extras.marks || []).map(key));
    if (!s2.size) throw new Error('vx 无任何 V/X 标记');
    if (s1.size !== s2.size || ![...s1].every(k => s2.has(k))) throw new Error('vx V/X 标记与解不一致');
  } else if (id === 'killer') {
    const ka = globalThis.KillerGen.solveAlt(extras.cageSums || [], solution, 500000);
    if (ka.found || !ka.complete) throw new Error('killer 非唯一解或校验未完成（found='+ka.found+' complete='+ka.complete+'）');
    for (const c of (extras.cageSums || [])) {
      const s = c.cells.reduce((acc, i) => acc + solution[i], 0);
      if (s !== c.sum) throw new Error('killer 笼和不符');
      const uniq = new Set(c.cells.map(i => solution[i]));
      if (uniq.size !== c.cells.length) throw new Error('killer 笼内数字重复');
    }
    if (!(extras.cageSums || []).length) throw new Error('killer 缺少笼和');
  } else if (id === 'outside') {
    const hints = reconstructOutsideHints(extras.outside, solution);
    const or2 = globalThis.OutsideGen.countSolutions(hints, 300000);
    if (!(or2.complete && or2.count === 1)) throw new Error('outside 非唯一解（外提示语义 count=' + or2.count + '）');
    const _lines=[...extras.outside.top,...extras.outside.bottom,...extras.outside.left,...extras.outside.right].filter(x=>x);
    const _n3=_lines.filter(x=>x.split(',').length===3).length;
    if (_lines.length>32 || _n3>16) throw new Error('outside 提示过强 lines='+_lines.length+' n3='+_n3);
  } else if (id === 'consecutive') {
    // 全标白点语义：标记对差=1、未标记正交对差≠1
    const cnt = SV.countSolutions(ctx, puzzle.slice(), 2, extras.marks || []);
    if (cnt !== 1) throw new Error('consecutive 非唯一解（全标语义 count=' + cnt + '）');
    const expect = SV.deriveExtras(eff, solution).marks;
    const key = m => Math.min(m.a, m.b) + ',' + Math.max(m.a, m.b);
    const s1 = new Set(expect.map(key)), s2 = new Set((extras.marks || []).map(key));
    if (s1.size !== s2.size || ![...s1].every(k => s2.has(k))) throw new Error('consecutive 白点与解不一致');
  } else {
    const cnt = SV.countSolutions(ctx, puzzle.slice(), 2);
    if (cnt !== 1) throw new Error('非唯一解（count=' + cnt + '）');
  }
  if (id === 'jigsaw' && !(extras.regions && extras.regions.length === 9)) throw new Error('jigsaw extras 缺 regions');
}

// 从 extras.outside（四边字符串数组）还原外提示 hints，并校验提示与解一致
function reconstructOutsideHints(o, solution) {
  if (!o || o.top.length !== 9 || o.bottom.length !== 9 || o.left.length !== 9 || o.right.length !== 9) throw new Error('outside 四边结构缺失');
  const IDX = (r, c) => r * 9 + c;
  const hints = [];
  const parse = s => (s || '').split(',').map(x => +x).filter(v => v >= 1 && v <= 9);
  const add = (side, idx, cells, s) => {
    const digits = parse(s);
    if (!digits.length) return;
    // 提示必须等于该窗口 3 格在解中的去重值集合（否则提示与解不一致）
    const winVals = new Set(cells.map(i => solution[i]));
    for (const d of digits) if (!winVals.has(d)) throw new Error('outside 提示含窗口外数字 @' + side + idx);
    hints.push({ side, idx, cells, digits: digits.sort((a, b) => a - b) });
  };
  for (let c = 0; c < 9; c++) add('top', c, [IDX(0, c), IDX(1, c), IDX(2, c)], o.top[c]);
  for (let c = 0; c < 9; c++) add('bottom', c, [IDX(8, c), IDX(7, c), IDX(6, c)], o.bottom[c]);
  for (let r = 0; r < 9; r++) add('left', r, [IDX(r, 0), IDX(r, 1), IDX(r, 2)], o.left[r]);
  for (let r = 0; r < 9; r++) add('right', r, [IDX(r, 8), IDX(r, 7), IDX(r, 6)], o.right[r]);
  if (!hints.length) throw new Error('outside 无任何提示');
  return hints;
}

// 生成 + 校验（不过就重试，最多 5 次；全失败才抛错——绝不让坏题入库）
function genVerified(rule, level) {
  let lastErr;
  for (let a = 0; a < 5; a++) {
    const { res, ms } = gen(rule, level);
    try { verifyPuzzle(rule.id, res); return { res, ms }; }
    catch (e) { lastErr = e; console.warn(`  [${rule.id}] 校验未过（重试 ${a + 1}/5）: ${e.message}`); }
  }
  throw lastErr;
}

// —— P0 管线：保留历史期，只补/换当前及未来期；水位 daily+90 / weekly+26 / monthly+12 ——
function bj(d){return new Date(d.getTime()+8*3600000);}
function dayKeyBJ(d){d=bj(d);return d.getUTCFullYear()+'-'+(d.getUTCMonth()+1)+'-'+d.getUTCDate();}
function weekKeyBJ(d){d=bj(d);const t=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()));const dn=(t.getUTCDay()+6)%7;t.setUTCDate(t.getUTCDate()-dn+3);const y=t.getUTCFullYear();const j=new Date(Date.UTC(y,0,4));const jd=(j.getUTCDay()+6)%7;j.setUTCDate(j.getUTCDate()-jd+3);return y+'-W'+(1+Math.round((t-j)/604800000));}
function monthKeyBJ(d){d=bj(d);return d.getUTCFullYear()+'-'+(d.getUTCMonth()+1);}
const keyBJ={daily:dayKeyBJ,weekly:weekKeyBJ,monthly:monthKeyBJ};
function shuffleA(a){for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
// 数独同构变换（数字置换+带/栈内行列置换+转置）：唯一性与难度结构保持，解与题面全新
function transformPuzzle(id,res){
  const digit=shuffleA([1,2,3,4,5,6,7,8,9]);
  const permAxis=()=>{const bands=shuffleA([0,1,2]);const out=[];for(const b of bands){const within=shuffleA([0,1,2]);for(const w of within)out.push(b*3+w);}return out;};
  const rp=permAxis(),cp=permAxis(),tr=Math.random()<0.5;
  const dih=Math.floor(Math.random()*8);
  const mapCell=i=>{let r=(i/9)|0,c=i%9;
    if(id==='outside'){ // 外提示窗口只在二面体变换下保持
      const t=[[r,c],[c,8-r],[8-r,8-c],[8-c,r],[r,8-c],[8-r,c],[c,r],[8-c,8-r]][dih];return t[0]*9+t[1];}
    if(tr)[r,c]=[c,r];return rp[r]*9+cp[c];};
  const mapArr=a=>{const o=new Array(81).fill(0);for(let i=0;i<81;i++)o[mapCell(i)]=a[i]?digit[a[i]-1]:0;return o;};
  const out={puzzle:mapArr(res.puzzle),solution:mapArr(res.solution),extras:JSON.parse(JSON.stringify(res.extras||{})),ruleId:id};
  if(id==='killer')out.extras.cageSums=res.extras.cageSums.map(cg=>({cells:cg.cells.map(mapCell),sum:cg.cells.reduce((s,i)=>s+out.solution[mapCell(i)],0)}));
  if(id==='outside'){
    const hints=reconstructOutsideHints(res.extras.outside,res.solution);
    const sides={top:Array(9).fill(''),bottom:Array(9).fill(''),left:Array(9).fill(''),right:Array(9).fill('')};
    for(const h of hints){
      const cells=h.cells.map(mapCell);
      const digits=h.digits.map(d=>digit[d-1]).sort((a,b)=>a-b).join(',');
      // 由变换后窗口格集合判定边线
      const rs=cells.map(i=>(i/9)|0),cs=cells.map(i=>i%9);
      if(cs[0]===cs[1]&&cs[1]===cs[2]&&Math.min(...rs)===0)sides.top[cs[0]]=digits;
      else if(cs[0]===cs[1]&&cs[1]===cs[2]&&Math.max(...rs)===8)sides.bottom[cs[0]]=digits;
      else if(rs[0]===rs[1]&&rs[1]===rs[2]&&Math.min(...cs)===0)sides.left[rs[0]]=digits;
      else if(rs[0]===rs[1]&&rs[1]===rs[2]&&Math.max(...cs)===8)sides.right[rs[0]]=digits;
      else throw new Error('outside 变换窗口判定失败');
    }
    out.extras.outside=sides;
  }
  return out;
}
const basePools={};
function genP0(rule,level){
  const id=rule.id;
  if(id!=='killer'&&id!=='outside')return genVerified(rule,level).res;
  const pk=id+'|'+level;
  if(!basePools[pk])basePools[pk]=[];
  const need=(level==='每周'||level==='每月')?1:3;
  if(basePools[pk].length<need){
    const {res,ms}=genVerified(rule,level);basePools[pk].push(res);
    console.log(`  [${id}] 基题 ${level} ${basePools[pk].length}/${need} ${ms}ms`);
    return res;
  }
  for(let a=0;a<20;a++){
    const base=basePools[pk][Math.floor(Math.random()*basePools[pk].length)];
    const res=transformPuzzle(id,base);
    try{/*同构变换保唯一性，基题已完整校验；此处只查一致性*/if(id==='killer'){for(const c of res.extras.cageSums){if(c.cells.reduce((a,i)=>a+res.solution[i],0)!==c.sum)throw new Error('cage sum');}}else{reconstructOutsideHints(res.extras.outside,res.solution);}return res;}catch(e){}
  }
  throw new Error(id+' 变换生成失败');
}
const AHEAD={daily:90,weekly:26,monthly:12};
const ids=(ONLY?[ONLY]:VARIANT_IDS.filter(x=>x!=='vx')); // VX 本轮不动
let total=0,fail=0;const stats={};
for(const id of ids){
  const rule=globalThis.VariantsData.byId[id];if(!rule)continue;
  const dir=path.join(BANK_DIR,id);fs.mkdirSync(dir,{recursive:true});
  stats[id]={deleted:0,added:0,kept:0};
  const seenSol=new Set(),seenPuz=new Set();
  const claim=res=>{const sk=res.solution.join(''),pk=JSON.stringify([res.puzzle,res.extras]);if(seenSol.has(sk)||seenPuz.has(pk))return false;seenSol.add(sk);seenPuz.add(pk);return true;};
  // 困难池：杀手/外提示整池重建60，其余保留
  if(id==='killer'||id==='outside'){
    const old=JSON.parse(fs.readFileSync(path.join(dir,'hard.json'),'utf8')||'[]');
    if(old.length>=60&&new Set(old.map(x=>x.solution.join(''))).size>=60){old.forEach(claim);console.log(`[${id}] hard 已重建保留 ${old.length}`);}
    else{
    stats[id].deleted+=old.length;
    const hard=[];
    while(hard.length<60){const res=genP0(rule,'困难');if(claim(res)){hard.push(res);total++;stats[id].added++;}}
    fs.writeFileSync(path.join(dir,'hard.json'),JSON.stringify(hard));
    console.log(`[${id}] hard 重建 ${hard.length}`);}
  }
  for(const mode of ['daily','weekly','monthly']){
    const f=path.join(dir,mode+'.json');
    const obj=fs.existsSync(f)?JSON.parse(fs.readFileSync(f,'utf8')):{};
    const now=new Date(),curKey=keyBJ[mode](now);
    // 历史期保留并登记去重；当前及未来期：杀手/外提示全换，其余缺失才补
    for(const k of Object.keys(obj)){
      const isPast=mode==='monthly'?k<curKey&&!(k.split('-')[0]===curKey.split('-')[0]&&+k.split('-')[1]>=+curKey.split('-')[1]):false;
      // 用期序比较：生成目标键集合后判定，见下
      void isPast;
    }
    const targets=[];
    for(let k=(mode==='monthly'&&obj[curKey]?1:0);k<=AHEAD[mode];k++)targets.push(keyBJ[mode](addPeriod(mode,now,k)));
    const targetSet=new Set(targets);
    for(const k of Object.keys(obj)){
      if(!targetSet.has(k)){claim(obj[k]);stats[id].kept++;}
      else if((id==='killer'||id==='outside')&&!targets.every(t=>obj[t])){delete obj[k];stats[id].deleted++;}
      else claim(obj[k]);
    }
    for(const key of targets){
      if(obj[key])continue;
      let done=false;
      for(let a=0;a<30&&!done;a++){
        try{const res=genP0(rule,mode==='daily'?'每日':mode==='weekly'?'每周':'每月');
          if(claim(res)){obj[key]=res;done=true;total++;stats[id].added++;}
        }catch(e){console.warn(`  [${id}] ${mode} ${key} ${e.message}`);}
      }
      if(!done){fail++;console.error(`  [${id}] ${mode} ${key} 生成失败`);}
    }
    // 键排序落盘
    const sorted={};for(const k of Object.keys(obj).sort())sorted[k]=obj[k];
    fs.writeFileSync(f,JSON.stringify(sorted));
    console.log(`[${id}] ${mode} 共 ${Object.keys(sorted).length} 期，最新 ${targets[targets.length-1]}`);
  }
}
console.log('\nP0构建结束 新增'+total+' 失败'+fail);
console.log(JSON.stringify(stats,null,1));
if(fail)process.exit(2);
