/* VX 数独难度核查：在固定 V/X 标记数下，需要多少提示数才能保持唯一解。
 * 用法：node tools/verify_vx_givens.cjs [targets] [trials]
 * 默认：targets=21,23,25  trials=80
 */
'use strict';
const VX = require('../js/vx-gen.js');

function shuffle(a){for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));const t=a[i];a[i]=a[j];a[j]=t;}return a;}

// 生成一份解，使其 V/X 标记数落在 target±1
function genWithMarks(target){
  let best=null,bestD=99;
  for(let attempt=0;attempt<12;attempt++){
    const s0=VX.genSolution();
    if(!s0) continue;
    const sol=VX.hillClimbMarks(s0,target,1500);
    const n=VX.deriveMarks(sol).length;
    const d=Math.abs(n-target);
    if(d<bestD){bestD=d;best={sol,marks:VX.deriveMarks(sol),n};}
    if(d<=1) return {sol,marks:best.marks,n};
  }
  return best;
}

// countSolutions，自适应预算：先 200k，若中断再 600k 复测（避免误判）
function countU(marks,puzzle){
  let r=VX.countSolutions(marks,puzzle,200000);
  if(!r.complete) r=VX.countSolutions(marks,puzzle,600000);
  return r;
}

// 贪心挖洞：从满盘出发，随机顺序逐格尝试移除，移除后若仍唯一则保留移除
// 多次随机重启，取达到的最小提示数
function greedyMin(sol,marks,restarts,budget){
  let bestG=Infinity, bestPuzzle=null;
  for(let r=0;r<restarts;r++){
    const puzzle=sol.slice();
    const order=shuffle([...Array(81).keys()]);
    for(const i of order){
      if(puzzle[i]===0) continue;
      const bak=puzzle[i];
      puzzle[i]=0;
      const res=countU(marks,puzzle);
      if(!(res.complete&&res.count===1)) puzzle[i]=bak;
    }
    const g=puzzle.filter(x=>x).length;
    if(g<bestG){bestG=g;bestPuzzle=puzzle.slice();}
    if(bestG<=2) break;
  }
  return {givens:bestG,puzzle:bestPuzzle};
}

const targets=(process.argv[2]?process.argv[2].split(',').map(Number):[21,23,25]);
const TRIALS=process.argv[3]?parseInt(process.argv[3],10):80;
const RESTARTS=6;

console.log(`VX 唯一解所需提示数核查 | 标记档=${targets.join('/')} | 每档样本=${TRIALS} | 重启=${RESTARTS}`);
console.log('='.repeat(70));

const stats={};
for(const tgt of targets){
  const mins=[];
  const buckets={2:0,3:0,4:0,5:0,ge6:0};
  let marksOnlyUnique=0, marksOnlyTwo=0;
  let t0=Date.now();
  for(let k=0;k<TRIALS;k++){
    const cd=genWithMarks(tgt);
    // 标记数自检
    const {givens}=greedyMin(cd.sol,cd.marks,RESTARTS);
    mins.push(givens);
    if(givens<=2) buckets[2]++;
    else if(givens===3) buckets[3]++;
    else if(givens===4) buckets[4]++;
    else if(givens===5) buckets[5]++;
    else buckets.ge6++;
    // 标记数本身的唯一性（0 提示）
    const mo=countU(cd.marks,cd.sol.map(()=>0));
    if(mo.complete&&mo.count===1) marksOnlyUnique++;
    else if(mo.complete&&mo.count===2) marksOnlyTwo++;
  }
  mins.sort((a,b)=>a-b);
  const med=mins[Math.floor(mins.length/2)];
  const mean=(mins.reduce((a,b)=>a+b,0)/mins.length).toFixed(2);
  const pct=(x)=>((x/TRIALS)*100).toFixed(0);
  stats[tgt]={mins,med,mean,min:mins[0],max:mins[mins.length-1],buckets,marksOnlyUnique,marksOnlyTwo};
  console.log(`\n[标记数=${tgt}]  样本=${TRIALS}  耗时=${((Date.now()-t0)/1000).toFixed(0)}s`);
  console.log(`  最小提示数分布: <=2:${buckets[2]}(${pct(buckets[2])}%)  3:${buckets[3]}  4:${buckets[4]}  5:${buckets[5]}  >=6:${buckets.ge6}`);
  console.log(`  最小提示数: 最小=${mins[0]}  中位=${med}  平均=${mean}  最大=${mins[mins.length-1]}`);
  console.log(`  0提示(仅标记)唯一解: 唯一=${marksOnlyUnique}(${pct(marksOnlyUnique)}%)  恰2解=${marksOnlyTwo}(${pct(marksOnlyTwo)}%)`);
  // 分位数
  const q=(p)=>mins[Math.min(mins.length-1,Math.floor(p*TRIALS))];
  console.log(`  分位: p10=${q(0.1)}  p25=${q(0.25)}  p50=${med}  p75=${q(0.75)}  p90=${q(0.9)}`);
}

console.log('\n'+'='.repeat(70));
console.log('结论速读：');
for(const tgt of targets){
  const s=stats[tgt];
  console.log(`  标记${tgt}: 仅标记→${s.marksOnlyUnique===0?'非唯一(通常2解)':'唯一'}；要唯一解至少需 中位${s.med}个提示，P90=${s.p90??s.max}个；≤2提示可唯一的比例=${((s.buckets[2]/TRIALS)*100).toFixed(0)}%`);
}
