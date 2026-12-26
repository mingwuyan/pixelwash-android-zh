// 稳定反解与 MI-GAN 分区融合（黑/白描边修复版）。
// 全片一次校准得到统一斜率 (A, d) 与反解权重 w；逐帧在「水印包围盒 + 安全边距」内：
//   1) 各向同性归一化卷积求亮度背景场（σ16 用于反解，σ8 用于边缘过渡）
//   2) 亮度反解 Yu = L16 + w * ((Yorig - A) / d - L16)，并在蒙版内距边界 0-4px
//      过渡到 σ8 背景、4px 以上回到反解结果，消除黑/白描边
//   3) 色度自洽重构：由干净像素色度差 + 亮度引导色度差给出 drf/dbf，
//      Rb = Yu + drf, Bb = Yu + dbf, Gb = (Yu - 0.299Rb - 0.114Bb) / 0.587，
//      保证任意颜色水印去除后不产生整体色偏
//   4) 分区融合模式按纹理/亮度软权重与 MI-GAN 混合；只用反解模式直接输出反解结果。
// 注：实验性「测地保边」实现已隔离在 src/lib/geodesic/geo-field.js（默认不启用）。

import { sampleFrames } from './video.js';
import { clamp, blurInto, makeBuf, lumaOf, percentile, chamferDist } from './fusion-utils.js';
import { createCharAssigner } from './char-zone.js';

const MARGIN = 64;        // 计算区外扩（> 最大级联模糊半径）
const K_CALIB = 40;       // 校准抽帧数

function makeRoi(W, H, bin) {
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      if (bin[row + x]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return { R: [0, 0, W, H], O: [0, 0, W, H], area: W * H };
  const ax0 = clamp(x0 - MARGIN, 0, W), ay0 = clamp(y0 - MARGIN, 0, H);
  const ax1 = clamp(x1 + 1 + MARGIN, 0, W), ay1 = clamp(y1 + 1 + MARGIN, 0, H);
  const ox0 = clamp(x0 - 8, 0, W), oy0 = clamp(y0 - 8, 0, H);
  const ox1 = clamp(x1 + 9, 0, W), oy1 = clamp(y1 + 9, 0, H);
  return { R: [ax0, ay0, ax1 - ax0, ay1 - ay0], O: [ox0, oy0, ox1 - ox0, oy1 - oy0], area: (ax1 - ax0) * (ay1 - ay0) };
}

// 全片一次校准：抽帧估计统一斜率 (A, d) 与反解权重（对齐工作台 σ32 / var>30 中位 / d 场平滑）
export async function createFusion(v, keep, onStatus = () => {}) {
  const W = v.info.width, H = v.info.height, N = W * H;
  const bin = new Uint8Array(N);
  for (let k = 0; k < N; k++) bin[k] = keep[k] ? 0 : 1;
  const clean = new Float32Array(N);
  for (let k = 0; k < N; k++) clean[k] = bin[k] ? 0 : 1;
  const { R, O, area } = makeRoi(W, H, bin);
  const full = [0, 0, W, H];
  const distIn = chamferDist(bin, W, H);
  const blend = makeBuf(N);
  for (let k = 0; k < N; k++) {
    const t = distIn[k] / 4;
    blend[k] = t < 0 ? 0 : t > 1 ? 1 : t;
  }

  const mid = makeBuf(N), den16 = makeBuf(N), den9 = makeBuf(N), den8 = makeBuf(N);
  blurInto(clean, den16, mid, W, H, 16.0, full);
  blurInto(clean, den9, mid, W, H, 9.0, full);
  blurInto(clean, den8, mid, W, H, 8.0, full);

  // 全分辨率单遍增量校准（与工作台 σ32 / var>30 中位数 / d 场 σ12 平滑逐项对齐）
  // 只累加 ΣY、ΣL、ΣYL、ΣL²，不保存 40 帧，内存约 25 MB。
  const den32 = makeBuf(N);
  blurInto(clean, den32, mid, W, H, 32.0, full);
  const sumY = makeBuf(N), sumL = makeBuf(N), sumYL = makeBuf(N), sumL2 = makeBuf(N);
  const assigner = createCharAssigner(W, H, bin);
  const cy = makeBuf(N), cnum = makeBuf(N), cout = makeBuf(N);
  let got = 0;
  onStatus && onStatus(`正在校准统一反解参数（${K_CALIB} 帧）…`);
  await sampleFrames(v, K_CALIB, canvas => {
    const d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
    lumaOf(d, cy, N);
    for (let k = 0; k < N; k++) cnum[k] = cy[k] * clean[k];
    blurInto(cnum, cout, mid, W, H, 32.0, full);
    for (let k = 0; k < N; k++) {
      const lv = Math.min(255, cout[k] / Math.max(1e-4, den32[k]));
      sumY[k] += cy[k]; sumL[k] += lv; sumYL[k] += cy[k] * lv; sumL2[k] += lv * lv;
    }
    assigner.addCalib(cy);
    got++;
  });

  const n = got || 1;
  const com = makeBuf(N), clm = makeBuf(N), cD = makeBuf(N), dArr = [];
  for (let k = 0; k < N; k++) {
    const om = sumY[k] / n, lm = sumL[k] / n;
    com[k] = om; clm[k] = lm;
    const cov = sumYL[k] / n - om * lm;
    const varv = Math.max(0, sumL2[k] / n - lm * lm) + 1e-3;
    cD[k] = Math.max(0.20, Math.min(1.0, cov / varv));
    if (bin[k] && varv > 30) dArr.push(cD[k]);
  }
  const dGlob = percentile(dArr, 0.50);
  const cA = makeBuf(N), cW = makeBuf(N), cSm = makeBuf(N);
  blurInto(cD, cSm, mid, W, H, 12.0, full);
  for (let k = 0; k < N; k++) {
    const dk = 0.5 * cSm[k] + 0.5 * dGlob;
    cD[k] = dk;
    cA[k] = com[k] - dk * clm[k];
    cW[k] = Math.max(0.25, Math.min(0.85, 1 - 1.2 * Math.max(0.02, Math.min(0.80, 1 - dk)))) * 1.10;
  }
  const A = cA, d = cD, wBase = cW;
  assigner.finishCalib();
  onStatus && onStatus(`统一斜率 ${dGlob.toFixed(3)} 校准完成 · 字符分区 ${assigner.cells.length} 块 · 局部计算 ${(100 * area / N).toFixed(0)}%`);

  return {
    W, H, N, fill: bin, clean, den16, den9, den8, blend, A, d, wBase, dGlob, R, O, assigner,
    _y: makeBuf(N), _num: makeBuf(N), _L16: makeBuf(N), _L8: makeBuf(N), _mid: makeBuf(N),
    _db: makeBuf(N), _dr: makeBuf(N), _db0: makeBuf(N), _dr0: makeBuf(N),
    _guide: makeBuf(N), _wg: makeBuf(N), _dbg: makeBuf(N), _drg: makeBuf(N),
    // 仅旧软分区回退才需要这 6 个全分辨率缓冲；逐字符硬分配时不分配，省约 17MB@1080p
    ...(assigner ? {} : {
      _tex: makeBuf(N), _tex7: makeBuf(N), _bright: makeBuf(N),
      _gate2: makeBuf(N), _fw: makeBuf(N),
    }),
    _Ynew: makeBuf(N),
  };
}

// 对一帧原图做反解 + 与 MI-GAN 结果分区融合；ganCanvas 为 null 时只做反解。
export function fuseFrame(origCanvas, ganCanvas, C) {
  const onlyInv = !ganCanvas || !!C.onlyInverse;
  const { W, H, N, fill, clean, den16, den9, den8, blend, A, d, wBase, R, O } = C;
  const od = origCanvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  const gd = onlyInv ? null : ganCanvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  const [rx, ry, rw, rh] = R, rxEnd = rx + rw, ryEnd = ry + rh;
  const [ox, oy, ow, oh] = O, oxEnd = ox + ow, oyEnd = oy + oh;
  const mid = C._mid, y = C._y, num = C._num, L16 = C._L16, L8 = C._L8, Ynew = C._Ynew;
  lumaOf(od, y, N);
  if (!onlyInv && C.assigner) C.assigner.check(y);

  for (let yy = ry; yy < ryEnd; yy++) {
    const row = yy * W;
    for (let x = rx; x < rxEnd; x++) {
      const k = row + x;
      num[k] = y[k] * clean[k];
      C._db[k] = (od[k * 4 + 2] - y[k]) * clean[k];  // B - Y
      C._dr[k] = (od[k * 4] - y[k]) * clean[k];      // R - Y
    }
  }
  blurInto(num, L16, mid, W, H, 16.0, R);
  blurInto(num, L8, mid, W, H, 8.0, R);
  for (let yy = ry; yy < ryEnd; yy++) {
    const row = yy * W;
    for (let x = rx; x < rxEnd; x++) {
      const k = row + x;
      L16[k] = Math.min(255, L16[k] / Math.max(1e-4, den16[k]));
      L8[k] = Math.min(255, L8[k] / Math.max(1e-4, den8[k]));
    }
  }

  for (let yy = ry; yy < ryEnd; yy++) {
    const row = yy * W;
    for (let x = rx; x < rxEnd; x++) {
      const k = row + x;
      const inv = (y[k] - A[k]) / Math.max(0.20, d[k]);
      let val = L16[k] + wBase[k] * (inv - L16[k]);
      val = L8[k] * (1 - blend[k]) + val * blend[k];
      Ynew[k] = val < 0 ? 0 : val > 255 ? 255 : val;
    }
  }

  // 色度：干净像素 σ9 场 + 亮度引导 σ9 场（0.35 / 0.65）
  const db = C._db, dr = C._dr;
  blurInto(db, C._db0, mid, W, H, 9.0, R);
  blurInto(dr, C._dr0, mid, W, H, 9.0, R);
  for (let yy = ry; yy < ryEnd; yy++) {
    const row = yy * W;
    for (let x = rx; x < rxEnd; x++) {
      const k = row + x;
      C._db0[k] /= Math.max(1e-4, den9[k]);
      C._dr0[k] /= Math.max(1e-4, den9[k]);
    }
  }
  {
    const guide = C._guide;
    for (let yy = ry; yy < ryEnd; yy++) {
      const row = yy * W;
      for (let x = rx; x < rxEnd; x++) {
        const k = row + x;
        guide[k] = Math.exp(-Math.abs(y[k] - Ynew[k]) / 20.0) * clean[k];
        db[k] *= guide[k];
        dr[k] *= guide[k];
      }
    }
    blurInto(db, C._dbg, mid, W, H, 9.0, R);
    blurInto(dr, C._drg, mid, W, H, 9.0, R);
    blurInto(guide, C._wg, mid, W, H, 9.0, R);
    for (let yy = ry; yy < ryEnd; yy++) {
      const row = yy * W;
      for (let x = rx; x < rxEnd; x++) {
        const k = row + x, dng = Math.max(1e-4, C._wg[k]);
        C._dbg[k] /= dng; C._drg[k] /= dng;
      }
    }
  }
  if (!onlyInv && !C.assigner) {
    // F3 分区权重（无字符分区回退）：纹理/亮度高 -> 反解；平坦暗背景 -> MI-GAN
    for (let yy = Math.max(1, ry); yy < Math.min(H - 1, ryEnd); yy++) {
      const row = yy * W;
      for (let x = Math.max(1, rx); x < Math.min(W - 1, rxEnd); x++) {
        const k = row + x;
        C._tex[k] = (Math.abs(y[k + 1] - y[k - 1]) + Math.abs(y[k + W] - y[k - W])) * 0.5;
      }
    }
    blurInto(C._tex, C._tex7, mid, W, H, 7.0, R);
    blurInto(y, C._bright, mid, W, H, 12.0, R);
    for (let yy = ry; yy < ryEnd; yy++) {
      const row = yy * W;
      for (let x = rx; x < rxEnd; x++) {
        const k = row + x;
        const tg = (C._tex7[k] - 1.5) / 8;
        const bg2 = (C._bright[k] - 40) / 60;
        C._gate2[k] = Math.max(tg < 0 ? 0 : tg > 1 ? 1 : tg, 0.25 * (bg2 < 0 ? 0 : bg2 > 1 ? 1 : bg2));
      }
    }
    blurInto(C._gate2, C._fw, mid, W, H, 4.0, R);
  }

  const out = new OffscreenCanvas(W, H), octx = out.getContext('2d');
  octx.drawImage(origCanvas, 0, 0);
  const img = octx.createImageData(ow, oh), res = img.data;
  let wSum = 0, wCnt = 0;
  for (let yy = oy; yy < oyEnd; yy++) {
    const row = yy * W, orow = (yy - oy) * ow;
    for (let x = ox; x < oxEnd; x++) {
      const k = row + x, o = (orow + x - ox) * 4;
      if (!fill[k]) {
        res[o] = od[k * 4]; res[o + 1] = od[k * 4 + 1]; res[o + 2] = od[k * 4 + 2]; res[o + 3] = 255;
        continue;
      }
      const Yv = Ynew[k];
      const dbf = 0.35 * C._db0[k] + 0.65 * C._dbg[k];
      const drf = 0.35 * C._dr0[k] + 0.65 * C._drg[k];
      // 逐字符硬分配：平坦字符 100% AI，高频纹理字符 100% 反解；无分区时回退旧软权重
      const wf = onlyInv ? 1 : C.assigner ? C.assigner.charWeight[k] : 0.75 + 0.25 * C._fw[k];
      wSum += wf; wCnt++;
      let r = Yv + drf, b = Yv + dbf;
      let g = (Yv - 0.299 * r - 0.114 * b) / 0.587;
      if (!onlyInv) {
        r = wf * r + (1 - wf) * gd[k * 4];
        g = wf * g + (1 - wf) * gd[k * 4 + 1];
        b = wf * b + (1 - wf) * gd[k * 4 + 2];
      }
      res[o] = r < 0 ? 0 : r > 255 ? 255 : r;
      res[o + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
      res[o + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      res[o + 3] = 255;
    }
  }
  octx.putImageData(img, ox, oy);
  out.fusionWeight = wCnt ? wSum / wCnt : 0;
  return out;
}
