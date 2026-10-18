/* 严格证明：21 标记下，2 提示数是否"可证明唯一"（高预算复核）。
 * 并对每块尝试压到 1 提示数，看是否还能唯一。
 * 用法：node tools/verify_vx_2given_proof.cjs [N=80]
 */
'use strict';
const VX=require('../js/vx-gen.js');
function shuffle(a){for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));const t=a[i];a[i]=a[j];a[j]=t;}return a;}
function gen21(){let best=null,bd=99;for(let a=0;a<12;a++){const s0=VX.genSolution();if(!s0)continue;const sol=VX.hillClimbMarks(s0,21,1500);const n=VX.deriveMarks(sol).length;const d=Math.abs(n-21);if(d<bd){bd=d;best={sol,marks:VX.deriveMarks(sol)};}if(d<=1)return best;}return best;}

const N=process.argv[2]?parseInt(process.argv[2],10):80;
let reached2=0, proven2=0, proven1=0, failedTo2=0;
const fails=[];
for(let k=0;k<N;k++){
  const cd=gen21();
  // 贪心挖到最小
  let bestG=Infinity,bestP=null;
  for(let r=0;r<8;r++){
    const p=cd.sol.slice();const order=shuffle([...Array(81).keys()]);
    for(const i of order){if(p[i]===0)continue;const b=p[i];p[i]=0;const res=VX.countSolutions(cd.marks,p,300000);if(!(res.complete&&res.count===1))p[i]=b;}
    const g=p.filter(x=>x).length;if(g<bestG){bestG=g;bestP=p.slice();}if(bestG<=2)break;
  }
  if(bestG<=2){reached2++;
    // 高预算严格复核 2 提示数唯一性
    const res2=VX.countSolutions(cd.marks,bestP,5000000);
    if(res2.complete&&res2.count===1){proven2++;
      // 尝试压到 1 提示数
      const idx=bestP.map((v,i)=>v?i:-1).filter(i=>i>=0);
      let oneOk=false;
      for(const rm of idx){const p1=bestP.slice();p1[rm]=0;const r1=VX.countSolutions(cd.marks,p1,5000000);if(r1.complete&&r1.count===1){oneOk=true;break;}}
      if(oneOk)proven1++;
    } else failedTo2++;
  } else {failedTo2++;fails.push(bestG);}
}
console.log(`21标记 严格证明 | 样本=${N}`);
console.log(`  能挖到≤2提示数: ${reached2}/${N} (${(reached2/N*100).toFixed(0)}%)`);
console.log(`  其中"2提示数严格唯一(预算500万)": ${proven2}/${N} (${(proven2/N*100).toFixed(0)}%)`);
console.log(`  其中"可进一步压到1提示数仍唯一": ${proven1}/${N} (${(proven1/N*100).toFixed(0)}%)`);
console.log(`  未能达到2提示数(挖不动/未证明): ${failedTo2}`);
if(fails.length)console.log(`  未达2时的最小提示数样本:`, fails.slice(0,20));
