/* ===== 数独引擎：生成完整解、按难度挖空并保证唯一解 ===== */
const Sudoku = (() => {
  const N = 9;

  function emptyGrid() {
    return Array.from({ length: N }, () => Array(N).fill(0));
  }

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function isValid(g, r, c, v) {
    for (let i = 0; i < N; i++) {
      if (g[r][i] === v) return false;
      if (g[i][c] === v) return false;
    }
    const br = Math.floor(r / 3) * 3, bc = Math.floor(c / 3) * 3;
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++)
        if (g[br + i][bc + j] === v) return false;
    return true;
  }

  function fillGrid(g) {
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if (g[r][c] === 0) {
          const nums = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9]);
          for (const v of nums) {
            if (isValid(g, r, c, v)) {
              g[r][c] = v;
              if (fillGrid(g)) return true;
              g[r][c] = 0;
            }
          }
          return false;
        }
      }
    }
    return true;
  }

  // 统计解的数量（最多数到 limit，用于判断唯一解）
  function countSolutions(g, limit = 2) {
    let r = -1, c = -1;
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        if (g[i][j] === 0) { r = i; c = j; break; }
      }
      if (r !== -1) break;
    }
    if (r === -1) return 1;
    let count = 0;
    for (let v = 1; v <= 9; v++) {
      if (isValid(g, r, c, v)) {
        g[r][c] = v;
        count += countSolutions(g, limit);
        g[r][c] = 0;
        if (count >= limit) return count;
      }
    }
    return count;
  }

  // holes: 期望挖空数量；实际可能因唯一解约束略少
  function generate(holes) {
    const solution = emptyGrid();
    fillGrid(solution);
    const puzzle = solution.map(row => row.slice());
    const positions = shuffle([...Array(81).keys()]);
    let removed = 0;
    for (const p of positions) {
      if (removed >= holes) break;
      const r = Math.floor(p / 9), c = p % 9;
      if (puzzle[r][c] === 0) continue;
      const backup = puzzle[r][c];
      puzzle[r][c] = 0;
      const copy = puzzle.map(row => row.slice());
      if (countSolutions(copy, 2) !== 1) {
        puzzle[r][c] = backup; // 破坏唯一解，撤销
      } else {
        removed++;
      }
    }
    return { puzzle, solution };
  }

  const DIFFICULTY = {
    '入门':     35,
    '简单':     45,
    '中等':     52,
    '困难':     58,
    '每日数独': 62,
    '每周数独': 65,
    '每月数独': 68,
  };

  function newGame(level) {
    const holes = DIFFICULTY[level] ?? 45;
    return generate(holes);
  }

  return { newGame, DIFFICULTY };
})();
