// 逐字符「AI / 反解」硬分配（抗锯齿轮廓 + 干净环带高频中位数 + 定时自适应复核）。
// 设计要点：
//   1) 不膨胀蒙版，处理范围完全由用户蒙版/外扩决定；
//   2) 先对蒙版做轻微高斯抗锯齿，避免手涂锯齿边沿被误判为高纹理；
//   3) 用垂直/水平投影把连续水印切成字符单元（横排字幕用垂直投影，天然一个数字/字母一块）；
//   4) 每个单元只统计外侧 2-24px 干净环带的高频纹理「中位数」（抗门缝黑线等离群），
//      平坦 -> 100% MI-GAN，高频纹理（人物发丝/木纹）-> 100% 亮度反解；
//   5) 每 6 帧复核一次，带迟滞、3 次滑动中位与连续 2 次确认，场景变化只整字切换，不逐帧重算、不闪。

import { blurInto, chamferDist } from './fusion-utils.js';

const THR_AI = 0.14;      // 当前为 AI 时，低于此值才切回 AI（迟滞下限）
const THR_INV = 0.30;     // 当前为反解时，高于此值才切到反解（迟滞上限）
const THR_INIT = 0.25;    // 首次分配阈值
const CHECK_EVERY = 6;    // 每 6 帧（约 0.2 秒）复核一次
const CONFIRM = 2;        // 连续 2 次复核跨阈值才切换
const RING_LO = 2.0, RING_HI = 24.0, RING_MID = 10.0, RING_SIG = 8.0;

function makeBuf(n) { return new Float32Array(n); }

// 沿主轴找连续空白投影带，把蒙版切成字符单元
function splitAxis(bin, W, H, x0, y0, x1, y1, vertical) {
  const span = vertical ? x1 - x0 : y1 - y0;
  if (span < 12) return null;
  const prof = new Int32Array(span);
  for (let y = y0; y < y1; y++) {
    const row = y * W;
    for (let x = x0; x < x1; x++) if (bin[row + x]) prof[vertical ? x - x0 : y - y0]++;
  }
  const minGap = 3;
  const cuts = [];
  let s = -1;
  for (let i = 0; i <= span; i++) {
    const empty = i < span && prof[i] === 0;
    if (empty && s < 0) s = i;
    if (!empty && s >= 0) {
      if (i - s >= minGap) cuts.push([s, i]);
      s = -1;
    }
  }
  if (cuts.length < 1) return null;
  const cells = [];
  let cur = 0;
  for (const [a, b] of cuts) {
    if (a > cur) cells.push(vertical ? [x0 + cur, y0, x0 + a, y1] : [x0, y0 + cur, x1, y0 + a]);
    cur = b;
  }
  if (cur < span) cells.push(vertical ? [x0 + cur, y0, x1, y1] : [x0, y0 + cur, x1, y1]);
  return cells.length > 1 ? cells : null;
}

export function createCharAssigner(W, H, bin) {
  const N = W * H;
  const mid = makeBuf(N), tmp = makeBuf(N), tmp2 = makeBuf(N);
  let soft = makeBuf(N), msF = makeBuf(N), invMs = new Uint8Array(N);
  const clean = makeBuf(N);
  let sumCalib = makeBuf(N);
  const ema = makeBuf(N);
  for (let k = 0; k < N; k++) clean[k] = bin[k] ? 0 : 1;
  const full = [0, 0, W, H];

  // 1) 蒙版轮廓抗锯齿：σ1.6 高斯 -> <0.65 阈值 -> σ1.0 平滑（不改变处理范围）
  blurInto(clean, soft, mid, W, H, 1.6, full);
  for (let k = 0; k < N; k++) msF[k] = soft[k] < 0.65 ? 1 : 0;
  blurInto(msF, soft, mid, W, H, 1.0, full);
  // chamferDist 把 0 像素作距离源：水印(soft>0.5)设 0，干净区求到水印的距离
  for (let k = 0; k < N; k++) invMs[k] = soft[k] > 0.5 ? 0 : 1;

  // 2) 干净像素到水印轮廓的距离，构造外侧环带权重
  let distOut = chamferDist(invMs, W, H);
  const ringW = makeBuf(N);
  for (let k = 0; k < N; k++) {
    const d = distOut[k];
    if (d > RING_LO && d < RING_HI) {
      const z = (d - RING_MID) / RING_SIG;
      ringW[k] = Math.exp(-z * z);
    }
  }

  // 3) 字符切分：先垂直投影（横排文字），不行再水平投影（竖排/多块），再不行整块一块
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let k = 0; k < N; k++) if (bin[k]) {
    const x = k % W, y = (k / W) | 0;
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const cells = (x1 >= 0 ? (
    splitAxis(bin, W, H, x0, y0, x1 + 1, y1 + 1, true)
    || splitAxis(bin, W, H, x0, y0, x1 + 1, y1 + 1, false)
    || [[x0, y0, x1 + 1, y1 + 1]]
  ) : [[0, 0, W, H]]);
  for (const c of cells) {
    c[4] = Math.max(0, c[0] - 24); c[5] = Math.max(0, c[1] - 24);
    c[6] = Math.min(W, c[2] + 24); c[7] = Math.min(H, c[3] + 24);
  }

  const modes = new Array(cells.length).fill('ai');
  const streak = new Int32Array(cells.length);
  const hist = cells.map(() => []);
  const charWeight = makeBuf(N);
  const scoreField = makeBuf(N);
  let frames = 0, calibN = 0;
  let lastScores = new Array(cells.length).fill(0);

  function cellScore(c, field) {
    const vals = [];
    for (let y = c[5]; y < c[7]; y++) {
      const row = y * W;
      for (let x = c[4]; x < c[6]; x++) {
        const k = row + x;
        if (ringW[k] > 0.2) vals.push(field[k]);
      }
    }
    if (!vals.length) return 0;
    vals.sort((a, b) => a - b);
    return vals[vals.length >> 1];
  }

  // 从亮度场求高频纹理场：g - σ4(g)，只保留高于局部平均的高频部分
  // 不作大半径空间扩散，避免相邻字符/人物纹理互相泄漏
  function computeHF(yField) {
    blurInto(yField, tmp, mid, W, H, 1.0, full);
    for (let y = 1; y < H - 1; y++) {
      const row = y * W, up = row - W, dn = row + W;
      for (let x = 1; x < W - 1; x++) {
        const k = row + x;
        scoreField[k] = (Math.abs(tmp[k + 1] - tmp[k - 1]) + Math.abs(tmp[dn + x] - tmp[up + x])) * 0.5;
      }
    }
    blurInto(scoreField, tmp2, mid, W, H, 4.0, full);
    for (let k = 0; k < N; k++) {
      const v = scoreField[k] - tmp2[k];
      scoreField[k] = v < 0 ? 0 : v > 20 ? 20 : v;
    }
    return scoreField;
  }

  function rebuild() {
    charWeight.fill(0);
    for (let i = 0; i < cells.length; i++) {
      if (modes[i] !== 'inv') continue;
      const c = cells[i];
      for (let y = c[1]; y < c[3]; y++) {
        const row = y * W;
        for (let x = c[0]; x < c[2]; x++) if (bin[row + x]) charWeight[row + x] = 1;
      }
    }
    // 仅在字符边界做极窄平滑（σ1.2），避免硬边锯齿；字符内部保持纯 0 或纯 1
    blurInto(charWeight, tmp2, mid, W, H, 1.2, full);
    for (let k = 0; k < N; k++) charWeight[k] = bin[k] ? Math.min(1, tmp2[k]) : 0;
  }

  return {
    charWeight,
    cells,
    get modes() { return modes.slice(); },
    get lastScores() { return lastScores.slice(); },
    // 校准阶段逐帧累加评分场，避免首帧偶然
    addCalib(yField) {
      const f = computeHF(yField);
      for (let k = 0; k < N; k++) sumCalib[k] += f[k];
      calibN++;
    },
    finishCalib() {
      const inv = calibN || 1;
      for (let k = 0; k < N; k++) sumCalib[k] /= inv;
      ema.set(sumCalib);
      lastScores = cells.map(c => cellScore(c, sumCalib));
      for (let i = 0; i < cells.length; i++) modes[i] = lastScores[i] > THR_INIT ? 'inv' : 'ai';
      rebuild();
      // 校准完成后立即释放一次性大缓冲，降低安卓 WebView 内存峰值
      sumCalib = null; soft = null; msF = null; invMs = null; distOut = null;
      return lastScores;
    },
    // 每 CHECK_EVERY 帧复核一次，带 3 次滑动中位 + 迟滞 + 连续确认
    check(yField) {
      frames++;
      if (frames % CHECK_EVERY !== 0) return false;
      const f = computeHF(yField);
      // 时间 EMA 抑制单帧噪点/零值波动，又能跟随场景变化
      for (let k = 0; k < N; k++) ema[k] = 0.8 * ema[k] + 0.2 * f[k];
      let changed = false;
      for (let i = 0; i < cells.length; i++) {
        const raw = cellScore(cells[i], ema);
        const q = hist[i]; q.push(raw); if (q.length > 3) q.shift();
        const sorted = q.slice().sort((a, b) => a - b);
        const s = sorted[sorted.length >> 1];
        lastScores[i] = s;
        const want = modes[i] === 'inv'
          ? (s < THR_AI ? 'ai' : null)
          : (s > THR_INV ? 'inv' : null);
        if (want && want !== modes[i]) {
          if (++streak[i] >= CONFIRM) { modes[i] = want; streak[i] = 0; changed = true; }
        } else streak[i] = 0;
      }
      if (changed) rebuild();
      return changed;
    },
  };
}
