const fs = require('fs');
function load(f){ new Function(fs.readFileSync('js/'+f,'utf8'))(); }
load('killer-gen.js');
const KG = globalThis.KillerGen;
const sol = KG.genSolution();
console.log('sol ok:', !!sol);
const cages = KG.makeCages(2, 4, true).map(cells => ({ cells, sum: cells.reduce((s,i)=>s+sol[i],0) }));
console.log('cages:', cages.length, 'sizes:', cages.map(c=>c.cells.length).sort().join(','));
const t0=Date.now();
const res = KG.countSolutions(cages, 400000);
console.log('count:', res.count, 'complete:', res.complete, '耗时', Date.now()-t0, 'ms');
