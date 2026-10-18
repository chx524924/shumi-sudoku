const fs=require('fs');
new Function('document',fs.readFileSync('js/honeycomb.js','utf8'))({getElementById:()=>null,addEventListener:()=>{}});
const HE=globalThis.HoneyEngine;
const LINES=HE.LINES, N=HE.N, lineLen=HE.lineLen;
const RANGE=()=>{const s=new Set();for(let v=1;v<=9;v++)s.add(v);return s;};

function propagate(board,cand){
  let changed=true;
  while(changed){
    changed=false;
    for(let li=0;li<LINES.length;li++){
      const line=LINES[li], len=lineLen[li];
      const P=[]; for(const c of line) if(board[c]) P.push(board[c]);
      if(!P.length) continue;
      const mn=Math.min(...P), mx=Math.max(...P);
      const klo=Math.max(1,mx-len+1), khi=Math.min(9-len+1,mn);
      if(klo>khi) return false;
      const win=new Set(); for(let k=klo;k<=khi;k++) for(let v=k;v<=k+len-1;v++) win.add(v);
      for(const c of line){ if(board[c])continue;
        for(const v of [...cand[c]]) if(!win.has(v)){ cand[c].delete(v); changed=true; if(!cand[c].size) return false; }
      }
    }
  }
  return true;
}
// 返回求解所需的“猜测分支数”——越多越难
function difficulty(puzzle){
  const board=puzzle.slice();
  const cand=Array.from({length:N},()=>RANGE());
  for(let i=0;i<N;i++) if(board[i]) cand[i]=new Set([board[i]]);
  if(!propagate(board,cand)) return -1;
  let branches=0;
  const rec=()=>{
    // 取候选最少空格
    let best=-1,bestN=10;
    for(let i=0;i<N;i++){ if(board[i])continue; const sz=cand[i].size; if(sz===0)return false; if(sz<bestN){bestN=sz;best=i;if(sz===1)break;} }
    if(best===-1) return true;
    if(bestN===1){ const v=[...cand[best]][0]; board[best]=v; const ok=propagate(board,cand); board[best]=0; if(ok&&rec())return true; return false; }
    branches++;
    for(const v of [...cand[best]]){ board[best]=v; const c2=cand.map(s=>new Set(s)); c2[best]=new Set([v]); if(propagate(board,c2)){ cand.length=0; for(let i=0;i<N;i++)cand[i]=c2[i]; if(rec())return true; } board[best]=0; }
    return false;
  };
  rec();
  return branches;
}
function minClues(lv){
  let best=61;
  for(let a=0;a<6;a++){ const r=HE.generate(lv); if(!r)continue; let p=r.puzzle.slice(); let clues=61;
    const order=[...Array(N).keys()].sort(()=>Math.random()-0.5);
    for(const c of order){ if(clues<=best)break; const b=p[c]; p[c]=0; if(HE.countSolutions(p.slice(),60000)!==1)p[c]=b; else clues--; }
    best=Math.min(best,clues);
  } return best;
}
const levels=['入门','简单','中等','困难','每日数独','每周数独','每月数独'];
console.log('档位       提示数  猜测分支(均值) 猜测分支(最高)');
for(const lv of levels){ let tot=0,mx=0; for(let k=0;k<4;k++){ const r=HE.generate(lv); const d=difficulty(r.puzzle); tot+=d; mx=Math.max(mx,d);} console.log(lv.padEnd(8),String(HE.CLUES[lv]).padStart(5),'      ',String(Math.round(tot/4)).padStart(6),'       ',String(mx).padStart(5)); }
console.log('\n最低唯一解提示数（各档都可挖到的下限）：');
for(const lv of ['入门','中等','困难','每月数独']) console.log('  '+lv+': '+minClues(lv));

console.log('\n=== 自定义目标提示数：能否唯一解 + 求解难度 ===');
for(const T of [32,28,24,20,16]){
  let ok=0, tot=0, mx=0, minCl=99;
  for(let k=0;k<6;k++){ const r=HE.generate('困难',{clues:T,budgetMs:2500}); if(!r)continue; const uniq=HE.countSolutions(r.puzzle.slice(),800000); if(uniq===1){ok++; tot+=difficulty(r.puzzle); mx=Math.max(mx,difficulty(r.puzzle)); minCl=Math.min(minCl,r.clues);} }
  console.log('目标'+String(T).padStart(2)+'  唯一解成功 '+ok+'/6  实际最低提示 '+minCl+'  分支均值 '+(ok?Math.round(tot/ok):'-')+'  分支最高 '+mx);
}
