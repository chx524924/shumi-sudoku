const fs = require('fs');
function load(f){ new Function(fs.readFileSync('js/'+f,'utf8'))(); }
load('killer-gen.js');
const KG = globalThis.KillerGen;
const sol = KG.genSolution();
const cages = KG.makeCages(2, 4, true).map(cells => ({ cells, sum: cells.reduce((s,i)=>s+sol[i],0) }));

// 复刻 countSolutions 内部结构来定位（复制逻辑，逐步放解，看哪里 cellOK 失败）
const b = new Array(81).fill(0);
const gmask = new Array(27).fill(0);
const cellCage = new Array(81).fill(-1);
cages.forEach((cg,k)=>cg.cells.forEach(i=>cellCage[i]=k));
const cageUsed = cages.map(()=>0);
const cageAllowed = cages.map(()=>0x3FF);
const COMBO = new Map();
function allowedMask(remaining,k,usedMask){
  const key=remaining+':'+k+':'+usedMask; let m=COMBO.get(key); if(m!==undefined)return m; m=0;
  const avail=[]; for(let v=1;v<=9;v++) if(!(usedMask&(1<<v))) avail.push(v);
  (function rec(start,left,sumLeft,mask){
    if(left===0){ if(sumLeft===0) m|=mask; return; }
    for(let i=start;i<avail.length;i++){ const v=avail[i]; if(v>sumLeft)break;
      if(sumLeft-v < ((left-1)*left)/2 || sumLeft-v > ((20-left)*(left-1))/2) continue;
      rec(i+1,left-1,sumLeft-v,mask|(1<<v)); }
  })(0,k,remaining,0);
  COMBO.set(key,m); return m;
}
function cellOK(i,v){ const bit=1<<v; for(const gi of globalThis.__CG[i]) if(gmask[gi]&bit) return false;
  const k=cellCage[i]; if(k>=0 && !(cageAllowed[k]&bit)) return false; return true; }
// rebuild CELL_GROUPS
const GROUPS=[];
for(let r=0;r<9;r++){const g=[];for(let c=0;c<9;c++)g.push(r*9+c);GROUPS.push(g);}
for(let c=0;c<9;c++){const g=[];for(let r=0;r<9;r++)g.push(r*9+c);GROUPS.push(g);}
for(let br=0;br<3;br++)for(let bc=0;bc<3;bc++){const g=[];for(let r=0;r<3;r++)for(let c=0;c<3;c++)g.push((br*3+r)*9+(bc*3+c));GROUPS.push(g);}
const CG=Array.from({length:81},()=>[]); GROUPS.forEach((g,gi)=>g.forEach(i=>CG[i].push(gi)));
function place(i,v){ b[i]=v; const bit=1<<v; for(const gi of CG[i]) gmask[gi]|=bit; const k=cellCage[i]; if(k>=0)cageUsed[k]|=bit; }
// 逐格放解
for(let i=0;i<81;i++){
  const v=sol[i], k=cellCage[i];
  // 先按当前 cageAllowed 检查（模拟 propagate 的约束）
  // 计算 allowed
  const cg=cages[k]; let filled=0,empty=0; const empties=[];
  for(const j of cg.cells){ if(b[j]) filled+=b[j]; else {empty++;empties.push(j);} }
  const rem=cg.sum-filled;
  const allowed=allowedMask(rem,empty,cageUsed[k]);
  if(!(allowed&(1<<v))){
    console.log('BUG at cell',i,'r',(i/9|0),'c',i%9,'v',v,'cage',k,'sum',cg.sum,'filled',filled,'empty',empty,'cageUsed',cageUsed[k],'allowed',allowed.toString(2).padStart(10,'0'));
    // 枚举 cage 剩余格子应放的数字
    console.log('剩余格子的解值:', empties.map(j=>sol[j]).join(','), '和应为', rem);
    process.exit(1);
  }
  place(i,v);
}
console.log('全部通过 — 传播无错');
