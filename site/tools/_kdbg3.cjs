const path = require('path');
const KG = require(path.join(__dirname, '..', 'js', 'killer-gen.js'));

// 1) 生成一个完整解
const sol = KG.genSolution();
console.log('sol?', !!sol, sol && sol.slice(0, 9));

// 2) 构造 9 个「行笼」：每行 = 笼，sum=45。这种配置下应唯一还原 sol。
const cages = [];
for (let r = 0; r < 9; r++) {
  const cells = [];
  for (let c = 0; c < 9; c++) cells.push(r * 9 + c);
  cages.push({ cells, sum: 45 });
}
const res = KG.countSolutions(cages, 500000);
console.log('行笼 countSolutions:', JSON.stringify(res));

// 3) 更弱的配置：每行拆成 3 个 3 格笼（r0: c0-2,c3-5,c6-8） sum 各不相同
const cages2 = [];
for (let r = 0; r < 9; r++) {
  for (let g = 0; g < 3; g++) {
    const cells = [];
    for (let c = g * 3; c < g * 3 + 3; c++) cells.push(r * 9 + c);
    let s = 0; cells.forEach(i => s += sol[i]);
    cages2.push({ cells, sum: s });
  }
}
const res2 = KG.countSolutions(cages2, 500000);
console.log('3格行笼 countSolutions:', JSON.stringify(res2));

// 4) 一个明显有 2+ 解的配置：整盘一个笼（所有 81 格），sum=405。不唯一。
const allCage = [{ cells: [...Array(81).keys()], sum: 405 }];
const res3 = KG.countSolutions(allCage, 5000);
console.log('全盘单笼(应多解/abort):', JSON.stringify(res3));
