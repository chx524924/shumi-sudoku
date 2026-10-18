const fs=require('fs'),path=require('path'),vm=require('vm');
const code=fs.readFileSync(path.join(__dirname,'..','js','nonogram.js'),'utf8');
const sb={window:{},console,Math,Date,Symbol,Array,Object,JSON};sb.window=sb;vm.createContext(sb);vm.runInContext(code,sb);
const NG=sb.Nonogram;
const cases=[{name:'5x5',R:5,C:5},{name:'10x10',R:10,C:10},{name:'15x15',R:15,C:15},{name:'20x20',R:20,C:20}];
const N=5;
for(const c of cases){
  const diffs={};let nodes=0,fail=0,t0=Date.now();
  for(let i=0;i<N;i++){const p=NG.generate({R:c.R,C:c.C});if(!p||!p.solution){fail++;continue;}
    const n=NG.countSolutions(p.rowClues,p.colClues,p.R,p.C,2);diffs[p.diff]=(diffs[p.diff]||0)+1;nodes+=(p.nodes||0);
    if(n!==1)console.log(`    ⚠ ${c.name} 解数=${n}`);}
  console.log(`\n--- ${c.name} 样本${N} 耗时${Date.now()-t0}ms ---`);
  console.log('  diff 分布:',diffs,'  nodes均值:',Math.round(nodes/Math.max(1,N-fail)),fail?`  失败:${fail}`:'');
}
console.log('\nDIFF_LEVELS =',NG.DIFF_LEVELS.join(','));
