#!/usr/bin/env node
/*
 * nonogram-difficulty-presets.cjs — 数织难度参数预设（可切换）
 *
 * 存在的理由：用户 2026-11-13 明确要求「把测试环境的两次参数调整记住，
 * 以后可能出一个简单版」。这里把两轮参数+实测结果存档，并把当前正式参数
 * 抽成可执行预设；以后加简单版只需新增一个 preset，用环境变量切换即可。
 *
 * ============ 参数历史（本机实测，非估算） ============
 *
 * 【第 1 轮】v1-c-base，提交 1caa389，试玩页首版 40 道样题
 *   闸门：白拿线 = 0；首轮确定格 ≤ 40%（5×5 放宽到 60%）；
 *         推理轮数 ≥ 4（5×5 为 3）；纯逻辑可解（converged）；唯一解独立复核。
 *   图案：逐格独立随机 + 强制打断长块（散点图案）。
 *   实测首轮确定格：5×5 34.4% / 10×10 6.8% / 15×15 35.4% / 20×20 27.9% /
 *                    25×25 21.3% / 每日 23.9% / 每周 19.3% / 每月 10.4%。
 *   用户反馈：10×10 提示数充斥「1」（1 占比 63.2%，平均块长 1.42）；
 *             各档首轮比例不符合预期，要求按档位指定。
 *   实现位置：nonogram-c-metrics.cjs 的 gradeC()（现仍保留，供对照）。
 *
 * 【第 2 轮】v2-c-target，提交 af756f6，当前正式采用 ← 用户试玩后确认「结果很棒」
 *   闸门：白拿线 = 0；首轮确定格落在「每档独立目标区间」；推理轮数 ≥ 4（5×5 为 3）；
 *         纯逻辑可解；唯一解独立复核；10×10 额外硬闸门「线索 1 占比 ≤ 45%」。
 *   算法：从已验证唯一解 + 纯逻辑可解的种子出发做局部翻转爬山，
 *         小棋盘用自造成块/散点图案筛天然收敛，大棋盘复用上一轮样题作种子。
 *   8 档 × 5 题 = 40 道全部命中目标区间；10×10 的 1 占比 63.2% → 39.9%，
 *   平均块长 1.42 → 2.11。详见下方 preset 'c-target' 的 target 字段。
 *   实现位置：nonogram-c-metrics.cjs 的 gradeTarget() / clueShape()。
 *
 * 【已知取舍】首轮比例压得越低，线索必然越碎：除 10×10 外其他档「1」占比
 *   反而上升（15×15 22.9%→32.7%、每月 19.4%→24.9%）。生成器加了软偏好压低，
 *   想同时压低必须放宽首轮目标 —— 这正是「简单版」最自然的切入口。
 *
 * ============ 用法 ============
 *   NONOGRAM_PRESET=c-target node site/tools/gen-nonogram-c.cjs <输出> <题数> <档位>
 *   默认 c-target。加简单版：在 presets 里新增一项，改环境变量即可，
 *   生成结果仍需跑试玩页验收（单文件、离线、noindex、可对照），不要直接上线。
 */
'use strict';

const HISTORY = [
  {
    id: 'v1-c-base', date: '2026-11-13', commit: '1caa389', adopted: false,
    gates: { freeLines: 0, maxFirstPass: 0.40, maxFirstPass5x5: 0.60, minRounds: 4, minRounds5x5: 3 },
    measuredFirstPass: { '5x5': 0.344, '10x10': 0.068, '15x15': 0.354, '20x20': 0.279,
      '25x25': 0.213, daily: 0.239, weekly: 0.193, monthly: 0.104 },
    note: '散点图案，10x10 的 1 占比 63.2%、平均块长 1.42；未按档位指定首轮比例。',
  },
  {
    id: 'v2-c-target', date: '2026-11-13', commit: 'af756f6', adopted: true,
    gates: { freeLines: 0, targetPerTier: true, minRounds: 4, minRounds5x5: 3, maxOnePct10x10: 0.45 },
    note: '按档位目标区间爬山出题；40/40 命中；10x10 的 1 占比 39.9%、平均块长 2.11。',
  },
];

/* 每档：key / R / C / target 首轮确定格闭区间 / minR 推理轮数下限 /
   maxOne 线索「1」占比硬闸门 / mode 种子方式 / budgetMs 单档总预算 */
const PRESETS = {
  /* 当前正式难度（用户 2026-11-13 指定并验收通过） */
  'c-target': [
    { key: '5x5',     R: 5,  C: 5,  target: [0.23, 0.25],   minR: 3, maxOne: null, mode: 'pattern',  budgetMs: 60000  },
    { key: '10x10',   R: 10, C: 10, target: [0.20, 0.25],   minR: 4, maxOne: 0.45, mode: 'pattern',  budgetMs: 90000  },
    { key: '15x15',   R: 15, C: 15, target: [0.14, 0.16],   minR: 4, maxOne: null, mode: 'generate', budgetMs: 150000 },
    { key: '20x20',   R: 20, C: 20, target: [0.08, 0.09],   minR: 4, maxOne: null, mode: 'generate', budgetMs: 180000 },
    { key: '25x25',   R: 25, C: 25, target: [0.06, 0.07],   minR: 4, maxOne: null, mode: 'generate', budgetMs: 180000 },
    { key: 'daily',   R: 25, C: 30, target: [0.045, 0.055], minR: 4, maxOne: null, mode: 'generate', budgetMs: 210000 },
    { key: 'weekly',  R: 30, C: 30, target: [0.03, 0.04],   minR: 4, maxOne: null, mode: 'generate', budgetMs: 240000 },
    { key: 'monthly', R: 50, C: 50, target: [0.015, 0.025], minR: 4, maxOne: null, mode: 'generate', budgetMs: 300000 },
  ],

  /* 简单版建议起点（用户「以后可能出一个简单版」预留；未经实测、未启用，切勿直接上线）
     思路：放宽首轮确定格、降低推理轮数下限，线索自然变长块、「1」占比下降；
     白拿线仍保持 0（生成器 hit() 硬要求），若简单版想保留「看一眼白拿一行」的爽感，
     需要在 gradeTarget() 里增加 allowFree 参数，属于后续明确需求再做。 */
  'easy-draft': [
    { key: '5x5',     R: 5,  C: 5,  target: [0.55, 0.65],   minR: 2, maxOne: null, mode: 'pattern',  budgetMs: 60000  },
    { key: '10x10',   R: 10, C: 10, target: [0.45, 0.55],   minR: 2, maxOne: 0.35, mode: 'pattern',  budgetMs: 90000  },
    { key: '15x15',   R: 15, C: 15, target: [0.35, 0.45],   minR: 3, maxOne: null, mode: 'generate', budgetMs: 150000 },
    { key: '20x20',   R: 20, C: 20, target: [0.25, 0.35],   minR: 3, maxOne: null, mode: 'generate', budgetMs: 180000 },
    { key: '25x25',   R: 25, C: 25, target: [0.20, 0.25],   minR: 3, maxOne: null, mode: 'generate', budgetMs: 180000 },
    { key: 'daily',   R: 25, C: 30, target: [0.18, 0.22],   minR: 3, maxOne: null, mode: 'generate', budgetMs: 210000 },
    { key: 'weekly',  R: 30, C: 30, target: [0.15, 0.18],   minR: 3, maxOne: null, mode: 'generate', budgetMs: 240000 },
    { key: 'monthly', R: 50, C: 50, target: [0.10, 0.12],   minR: 3, maxOne: null, mode: 'generate', budgetMs: 300000 },
  ],
};

function get(name) {
  const key = name || process.env.NONOGRAM_PRESET || 'c-target';
  if (!PRESETS[key]) throw new Error('未知数织难度预设: ' + key + '（可选 ' + Object.keys(PRESETS).join(' / ') + '）');
  return PRESETS[key].map(t => ({ ...t }));
}

module.exports = { HISTORY, PRESETS, get, DEFAULT: 'c-target' };
