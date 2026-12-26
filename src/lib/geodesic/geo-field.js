// 【实验性 · 默认不启用】全蒙版测地保边反解（Geodesic Edge-Preserving Inverse Alpha）。
// 隔离存放：该方案能消除亮/暗交界处的黑侵染，但逐帧独立求测地路径会造成
// 相邻帧背景源跳变、画面闪烁；静态测地源与背景场时间 EMA 亦未能把抖动降到
// 稳定回退版水平。保留于此便于后续研究，主路径已回退到 src/lib/fusion.js。
// 原注释：
// 核心：水印跨越亮/暗交界时，普通各向同性高斯会把暗背景混进亮侧笔画，
// 造成「0」右侧被黑侵染。本实现以「跨亮度交界高代价」的多源测地距离求
// 每个水印像素的同侧干净源，并由同一套保边背景场完成：
//   1) 全片统一斜率 (A, d) 校准
//   2) 逐帧亮度反解 Y = Lgeo + w * ((Yorig - A) / d - Lgeo)
//   3) 色度自洽重构（Rb = Yu + drf, Bb = Yu + dbf, Gb 由 BT.601 反解）
//   4) 蒙版内距边界 0-4px 过渡到保边背景、4-7px 回到反解结果
// 全部计算限制在水印包围盒 + 安全边距内，其余像素直接沿用原帧。

import { sampleFrames } from '../video.js';

const LAM = 0.60;          // 测地跨界惩罚系数
const GEO_MARGIN = 48;     // 测地计算区外扩（保证能绕到同侧干净区）
const MINI_W = 480;        // 全片校准降分辨率宽度
const K_CALIB = 40;        // 校准抽帧数
const INF = 1e30;
const BIL_ITERS = 3;       // 保边背景双边平滑轮数
const BIL_R = 3;           // 7x7 双边核半径
const BIL_SC = 12.0;       // sigmaColor
const BIL_SS = 3.0;        // sigmaSpace

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

// 三次 box blur 近似高斯（O(N)，与 sigma 无关），仅在 ROI 内计算，src 只读。
function boxBlurH(src, dst, W, r, R) {
  const [rx, ry, rw, rh] = R, xR = rx + rw - 1, yEnd = ry + rh, inv = 1 / (2 * r + 1);
  const inLo = rx + r, inHi = xR - r - 1;
  for (let y = ry; y < yEnd; y++) {
    const row = y * W;
    let sum = 0;
    for (let x = rx - r; x <= rx + r; x++) sum += src[row + (x < rx ? rx : x > xR ? xR : x)];
    for (let x = rx; x < inLo && x <= xR; x++) {
      dst[row + x] = sum * inv;
      const add = x + r + 1; sum += src[row + (add > xR ? xR : add)] - src[row + rx];
    }
    for (let x = inLo; x <= inHi; x++) {
      dst[row + x] = sum * inv;
      sum += src[row + x + r + 1] - src[row + x - r];
    }
    for (let x = Math.max(inLo, inHi + 1); x <= xR; x++) {
      dst[row + x] = sum * inv;
      const sub = x - r; sum += src[row + xR] - src[row + (sub < rx ? rx : sub)];
    }
  }
}
function boxBlurV(src, dst, W, r, R) {
  const [rx, ry, rw, rh] = R, xEnd = rx + rw, yR = ry + rh - 1, inv = 1 / (2 * r + 1);
  const inLo = ry + r, inHi = yR - r - 1, yTop = ry * W, yBot = yR * W;
  for (let x = rx; x < xEnd; x++) {
    let sum = 0;
    for (let y = ry - r; y <= ry + r; y++) sum += src[(y < ry ? yTop : y > yR ? yBot : y * W) + x];
    for (let y = ry; y < inLo && y <= yR; y++) {
      dst[y * W + x] = sum * inv;
      const add = y + r + 1; sum += src[(add > yR ? yBot : add * W) + x] - src[yTop + x];
    }
    for (let y = inLo; y <= inHi; y++) {
      dst[y * W + x] = sum * inv;
      sum += src[(y + r + 1) * W + x] - src[(y - r) * W + x];
    }
    for (let y = Math.max(inLo, inHi + 1); y <= yR; y++) {
      dst[y * W + x] = sum * inv;
      const sub = y - r; sum += src[yBot + x] - src[(sub < ry ? yTop : sub * W) + x];
    }
  }
}
function blurInto(src, out, mid, W, H, sigma, R) {
  const s = Math.max(0.6, sigma);
  const wIdeal = Math.sqrt((12 * s * s) / 3 + 1);
  const wl = Math.floor(wIdeal), wu = wl + 1;
  const m = (12 * s * s - 3 * wl * wl - 12 * wl - 9) / (-4 * wl - 4);
  const r0 = Math.max(1, Math.round((wl - 1) / 2));
  boxBlurH(src, mid, W, r0, R);
  boxBlurV(mid, out, W, r0, R);
  for (let pass = 1; pass < 3; pass++) {
    const r = Math.max(1, Math.round(((pass < m ? wl : wu) - 1) / 2));
    boxBlurH(out, mid, W, r, R);
    boxBlurV(mid, out, W, r, R);
  }
  return out;
}

function makeBuf(n) { return new Float32Array(n); }

function lumaOf(data, out, N) {
  for (let k = 0, i = 0; k < N; k++, i += 4) {
    out[k] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
}

function percentile(arr, p) {
  if (!arr.length) return 1;
  const a = Float32Array.from(arr).sort();
  return a[Math.min(a.length - 1, Math.max(0, Math.floor(p * (a.length - 1))))];
}

function resizeField(src, sw, sh, dw, dh) {
  const out = makeBuf(dw * dh);
  for (let y = 0; y < dh; y++) {
    const fy = (y + 0.5) * sh / dh - 0.5;
    const y0 = Math.max(0, Math.min(sh - 1, Math.floor(fy))), y1 = Math.min(sh - 1, y0 + 1);
    const wy = Math.max(0, Math.min(1, fy - y0));
    for (let x = 0; x < dw; x++) {
      const fx = (x + 0.5) * sw / dw - 0.5;
      const x0 = Math.max(0, Math.min(sw - 1, Math.floor(fx))), x1 = Math.min(sw - 1, x0 + 1);
      const wx = Math.max(0, Math.min(1, fx - x0));
      const a = src[y0 * sw + x0] * (1 - wx) + src[y0 * sw + x1] * wx;
      const b = src[y1 * sw + x0] * (1 - wx) + src[y1 * sw + x1] * wx;
      out[y * dw + x] = a * (1 - wy) + b * wy;
    }
  }
  return out;
}

// 由填充掩码计算：G 为测地计算区（全蒙版包围盒 + 边距），O 为输出区。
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
  if (x1 < 0) return { G: [0, 0, W, H], O: [0, 0, W, H], area: W * H };
  const gx0 = clamp(x0 - GEO_MARGIN, 0, W), gy0 = clamp(y0 - GEO_MARGIN, 0, H);
  const gx1 = clamp(x1 + 1 + GEO_MARGIN, 0, W), gy1 = clamp(y1 + 1 + GEO_MARGIN, 0, H);
  const ox0 = clamp(x0 - 8, 0, W), oy0 = clamp(y0 - 8, 0, H);
  const ox1 = clamp(x1 + 9, 0, W), oy1 = clamp(y1 + 9, 0, H);
  return {
    G: [gx0, gy0, gx1 - gx0, gy1 - gy0],
    O: [ox0, oy0, ox1 - ox0, oy1 - oy0],
    area: (gx1 - gx0) * (gy1 - gy0),
  };
}

// Chamfer 3-4 距离变换（近似欧氏，用于 0-7px 边缘羽化，仅需计算一次）
function chamferDist(bin, W, H) {
  const d = new Float32Array(W * H);
  const D1 = 1, D2 = 1.41421356;
  for (let k = 0, N = W * H; k < N; k++) d[k] = bin[k] ? INF : 0;
  for (let y = 0; y < H; y++) {
    const row = y * W, up = row - W;
    for (let x = 0; x < W; x++) {
      const k = row + x; let v = d[k];
      if (x > 0) { const a = d[k - 1] + D1; if (a < v) v = a; }
      if (y > 0) {
        let a = d[up + x] + D1; if (a < v) v = a;
        if (x > 0) { a = d[up + x - 1] + D2; if (a < v) v = a; }
        if (x < W - 1) { a = d[up + x + 1] + D2; if (a < v) v = a; }
      }
      d[k] = v;
    }
  }
  for (let y = H - 1; y >= 0; y--) {
    const row = y * W, dn = row + W;
    for (let x = W - 1; x >= 0; x--) {
      const k = row + x; let v = d[k];
      if (x < W - 1) { const a = d[k + 1] + D1; if (a < v) v = a; }
      if (y < H - 1) {
        let a = d[dn + x] + D1; if (a < v) v = a;
        if (x > 0) { a = d[dn + x - 1] + D2; if (a < v) v = a; }
        if (x < W - 1) { a = d[dn + x + 1] + D2; if (a < v) v = a; }
      }
      d[k] = v;
    }
  }
  return d;
}

// 多源 Dijkstra：从所有干净像素出发，跨亮度差大的边代价高。
// 所有 fill 像素被 settle 后立即终止，避免遍历整帧。
// 结果 src[lk] 为该局部位置对应的「同侧干净像素」的全帧索引。
function geoSrc(Y, bin, W, G, S) {
  const [gx, gy, gw, gh] = G, gsz = gw * gh;
  const dist = S.dist, src = S.src, hD = S.hD, hK = S.hK;
  dist.fill(INF); src.fill(-1);
  let hs = 0, remain = 0;
  const push = (dd, kk) => {
    let i = hs++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hD[p] <= dd) break;
      hD[i] = hD[p]; hK[i] = hK[p]; i = p;
    }
    hD[i] = dd; hK[i] = kk;
  };
  for (let ly = 0; ly < gh; ly++) {
    const row = (gy + ly) * W + gx, lrow = ly * gw;
    for (let lx = 0; lx < gw; lx++) {
      const lk = lrow + lx, gk = row + lx;
      if (bin[gk]) { remain++; continue; }
      dist[lk] = 0; src[lk] = gk; push(0, lk);
    }
  }
  while (hs > 0 && remain > 0) {
    const d = hD[0], lk = hK[0];
    const ld = hD[--hs], lk2 = hK[hs];
    if (hs > 0) {
      let i = 0;
      for (;;) {
        let c = (i << 1) + 1;
        if (c >= hs) break;
        if (c + 1 < hs && hD[c + 1] < hD[c]) c++;
        if (ld <= hD[c]) break;
        hD[i] = hD[c]; hK[i] = hK[c]; i = c;
      }
      hD[i] = ld; hK[i] = lk2;
    }
    if (d > dist[lk] + 1e-5) continue;
    const ly = (lk / gw) | 0, lx = lk - ly * gw;
    const gk = (gy + ly) * W + gx + lx;
    if (bin[gk]) remain--;
    const yv = Y[gk], sk = src[lk];
    let nk, nd;
    if (lx > 0) {
      nk = lk - 1; nd = d + 1 + LAM * Math.abs(yv - Y[gk - 1]);
      if (nd < dist[nk] - 1e-5) { dist[nk] = nd; src[nk] = sk; push(nd, nk); }
    }
    if (lx < gw - 1) {
      nk = lk + 1; nd = d + 1 + LAM * Math.abs(yv - Y[gk + 1]);
      if (nd < dist[nk] - 1e-5) { dist[nk] = nd; src[nk] = sk; push(nd, nk); }
    }
    if (ly > 0) {
      nk = lk - gw; nd = d + 1 + LAM * Math.abs(yv - Y[gk - W]);
      if (nd < dist[nk] - 1e-5) { dist[nk] = nd; src[nk] = sk; push(nd, nk); }
    }
    if (ly < gh - 1) {
      nk = lk + gw; nd = d + 1 + LAM * Math.abs(yv - Y[gk + W]);
      if (nd < dist[nk] - 1e-5) { dist[nk] = nd; src[nk] = sk; push(nd, nk); }
    }
  }
  return src;
}

// 7x7 双边空间权重表（sigmaSpace = 3）
const SP_W = (() => {
  const a = new Float32Array((2 * BIL_R + 1) * (2 * BIL_R + 1));
  for (let dy = -BIL_R; dy <= BIL_R; dy++) {
    for (let dx = -BIL_R; dx <= BIL_R; dx++) {
      a[(dy + BIL_R) * (2 * BIL_R + 1) + dx + BIL_R] =
        Math.exp(-(dx * dx + dy * dy) / (2 * BIL_SS * BIL_SS));
    }
  }
  return a;
})();
const COLOR_DEN = 2 * BIL_SC * BIL_SC;
// exp(-x) 查表：x = d² / COLOR_DEN ∈ [0, 8]，|d| > 36 时权重 < 0.001
const EXP_N = 1024, EXP_STEP = 8 / EXP_N;
const EXP_LUT = (() => {
  const a = new Float32Array(EXP_N + 1);
  for (let i = 0; i <= EXP_N; i++) a[i] = Math.exp(-i * EXP_STEP);
  return a;
})();
function colorW(d) {
  if (d > 36 || d < -36) return 0;
  const x = (d * d) / COLOR_DEN;
  return EXP_LUT[(x / EXP_STEP) | 0];
}

// 由测地源索引查 RGB 得到保边背景场，再做 3 轮 7x7 双边平滑（只更新 fill 区）。
// 同时输出背景亮度 Lf（用于反解与羽化），以及背景 RGB（用于色度差）。
function geoField(Y, pix, bin, W, G, S, out) {
  out.Lf.set(Y);
  const [gx, gy, gw, gh] = G;
  const src = geoSrc(Y, bin, W, G, S);
  const bgR = out.bgR, bgG = out.bgG, bgB = out.bgB;
  const tR = out.tR, tG = out.tG, tB = out.tB;
  const hasRgb = !!pix;
  for (let ly = 0; ly < gh; ly++) {
    const row = (gy + ly) * W + gx, lrow = ly * gw;
    for (let lx = 0; lx < gw; lx++) {
      const sk = src[lrow + lx], k = row + lx;
      if (hasRgb) {
        const o = sk * 4;
        bgR[k] = pix[o]; bgG[k] = pix[o + 1]; bgB[k] = pix[o + 2];
      } else {
        bgR[k] = bgG[k] = bgB[k] = Y[sk];
      }
    }
  }
  const cap = 2 * BIL_R + 1;
  for (let it = 0; it < BIL_ITERS; it++) {
    for (let ly = BIL_R; ly < gh - BIL_R; ly++) {
      const row = (gy + ly) * W + gx;
      for (let lx = BIL_R; lx < gw - BIL_R; lx++) {
        const k = row + lx;
        if (!bin[k]) continue;
        const r0 = bgR[k], g0 = bgG[k], b0 = bgB[k];
        let sr = 0, sg = 0, sb = 0, wrSum = 0, wgSum = 0, wbSum = 0;
        for (let dy = -BIL_R; dy <= BIL_R; dy++) {
          const nrow = k + dy * W, wrow = (dy + BIL_R) * cap;
          for (let dx = -BIL_R; dx <= BIL_R; dx++) {
            const nk = nrow + dx;
            const sp = SP_W[wrow + dx + BIL_R];
            const wr = sp * colorW(bgR[nk] - r0);
            const wg = sp * colorW(bgG[nk] - g0);
            const wb = sp * colorW(bgB[nk] - b0);
            sr += bgR[nk] * wr; wrSum += wr;
            sg += bgG[nk] * wg; wgSum += wg;
            sb += bgB[nk] * wb; wbSum += wb;
          }
        }
        tR[k] = sr / Math.max(1e-4, wrSum);
        tG[k] = sg / Math.max(1e-4, wgSum);
        tB[k] = sb / Math.max(1e-4, wbSum);
      }
    }
    for (let ly = BIL_R; ly < gh - BIL_R; ly++) {
      const row = (gy + ly) * W + gx;
      for (let lx = BIL_R; lx < gw - BIL_R; lx++) {
        const k = row + lx;
        if (bin[k]) { bgR[k] = tR[k]; bgG[k] = tG[k]; bgB[k] = tB[k]; }
      }
    }
  }
  for (let ly = 0; ly < gh; ly++) {
    const row = (gy + ly) * W + gx;
    for (let lx = 0; lx < gw; lx++) {
      const k = row + lx;
      if (bin[k]) out.Lf[k] = 0.299 * bgR[k] + 0.587 * bgG[k] + 0.114 * bgB[k];
      else out.Lf[k] = Y[k];
    }
  }
}

function makeGeoState(gw, gh) {
  const gsz = gw * gh;
  return {
    dist: new Float32Array(gsz), src: new Int32Array(gsz),
    hD: new Float32Array(gsz * 2), hK: new Int32Array(gsz * 2),
  };
}

function makeFieldBufs(N) {
  return {
    Lf: makeBuf(N), bgR: makeBuf(N), bgG: makeBuf(N), bgB: makeBuf(N),
    tR: makeBuf(N), tG: makeBuf(N), tB: makeBuf(N),
  };
}

// 全片一次校准：抽帧求保边背景场并估计统一斜率 (A, d) 与反解权重 w。
export async function createGeodesicFusion(v, keep, onStatus = () => {}) {
  const W = v.info.width, H = v.info.height, N = W * H;
  const bin = new Uint8Array(N);
  for (let k = 0; k < N; k++) bin[k] = keep[k] ? 0 : 1;
  const { G, O, area } = makeRoi(W, H, bin);
  const distIn = chamferDist(bin, W, H);
  const wgt = makeBuf(N);
  for (let k = 0; k < N; k++) {
    const t = (distIn[k] - 4) / 3;
    wgt[k] = t < 0 ? 0 : t > 1 ? 1 : t;
  }

  // 校准在降分辨率上完成（保边场语义一致，dpx 平滑尺度同步缩放）
  const CW = Math.min(MINI_W, W), CH = Math.round(H * CW / W), CN = CW * CH;
  const scale = CW / W;
  const cbin = new Uint8Array(CN);
  for (let y = 0; y < CH; y++) {
    const sy = Math.min(H - 1, Math.floor((y + 0.5) / scale));
    for (let x = 0; x < CW; x++) {
      const sx = Math.min(W - 1, Math.floor((x + 0.5) / scale));
      cbin[y * CW + x] = bin[sy * W + sx];
    }
  }
  const cG = makeRoi(CW, CH, cbin).G;
  const cS = makeGeoState(cG[2], cG[3]);
  const cOut = makeFieldBufs(CN);
  const cY = makeBuf(CN);

  const ys = [], Ls = [];
  onStatus && onStatus(`正在校准保边反解参数（${K_CALIB} 帧）…`);
  await sampleFrames(v, K_CALIB, canvas => {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const d = ctx.getImageData(0, 0, CW, CH).data;
    lumaOf(d, cY, CN);
    geoField(cY, d, cbin, CW, cG, cS, cOut);
    ys.push(cY.slice()); Ls.push(cOut.Lf.slice());
  }, [CW, CH]);

  const n = ys.length || 1;
  const com = makeBuf(CN), clm = makeBuf(CN), ccov = makeBuf(CN), cvar = makeBuf(CN);
  for (let t = 0; t < n; t++) for (let k = 0; k < CN; k++) { com[k] += ys[t][k]; clm[k] += Ls[t][k]; }
  for (let k = 0; k < CN; k++) { com[k] /= n; clm[k] /= n; }
  for (let t = 0; t < n; t++) for (let k = 0; k < CN; k++) {
    const dl = Ls[t][k] - clm[k];
    ccov[k] += (ys[t][k] - com[k]) * dl;
    cvar[k] += dl * dl;
  }
  const cD = makeBuf(CN), dArr = [];
  for (let k = 0; k < CN; k++) {
    const v = cvar[k] / n;
    cD[k] = Math.max(0.20, Math.min(1.0, (ccov[k] / n) / (v + 1e-3)));
    if (cbin[k] && v > 30) dArr.push(cD[k]);
  }
  const dGlob = percentile(dArr, 0.50);
  const cA = makeBuf(CN), cW = makeBuf(CN), cmid = makeBuf(CN), cdSm = makeBuf(CN);
  blurInto(cD, cdSm, cmid, CW, CH, Math.max(1, 12 * scale), [0, 0, CW, CH]);
  for (let k = 0; k < CN; k++) {
    const dk = 0.5 * cdSm[k] + 0.5 * dGlob;
    cD[k] = dk;
    cA[k] = com[k] - dk * clm[k];
    cW[k] = Math.max(0.25, Math.min(0.85, 1 - 1.2 * Math.max(0.02, Math.min(0.80, 1 - dk)))) * 1.10;
  }
  const A = resizeField(cA, CW, CH, W, H);
  const d = resizeField(cD, CW, CH, W, H);
  const wBase = resizeField(cW, CW, CH, W, H);
  onStatus && onStatus(`保边斜率 ${dGlob.toFixed(3)} 校准完成 · 计算区 ${(100 * area / N).toFixed(0)}%`);

  return {
    W, H, N, bin, G, O, wgt, A, d, wBase, dGlob,
    S: makeGeoState(G[2], G[3]),
    F: makeFieldBufs(N),
    _y: makeBuf(N), _mid: makeBuf(N), _tex: makeBuf(N), _tex7: makeBuf(N),
    _bright: makeBuf(N), _gate2: makeBuf(N), _fw: makeBuf(N),
    _Yu: makeBuf(N),
  };
}

// 对一帧原图做测地保边反解；ganCanvas 存在时按纹理/亮度门控与 MI-GAN 分区混合。
export function fuseGeodesicFrame(origCanvas, ganCanvas, C) {
  const onlyInv = !ganCanvas || !!C.onlyInverse;
  const { W, H, N, bin, G, O, wgt, A, d, wBase, S, F } = C;
  const od = origCanvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  const gd = onlyInv ? null : ganCanvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  const [gx, gy, gw, gh] = G, gxEnd = gx + gw, gyEnd = gy + gh;
  const [ox, oy, ow, oh] = O;
  const y = C._y, Yu = C._Yu, Lf = F.Lf;
  lumaOf(od, y, N);

  // 同帧求测地保边背景场（亮度 + RGB）
  geoField(y, od, bin, W, G, S, F);

  for (let yy = gy; yy < gyEnd; yy++) {
    const row = yy * W;
    for (let x = gx; x < gxEnd; x++) {
      const k = row + x;
      if (!bin[k]) continue;
      const inv = (y[k] - A[k]) / Math.max(0.20, d[k]);
      let v = Lf[k] + wBase[k] * (inv - Lf[k]);
      v = Lf[k] * (1 - wgt[k]) + v * wgt[k];
      Yu[k] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
  }

  let wf = 1;
  if (!onlyInv) {
    // 分区融合：新反解为主，平坦暗背景少量引入 MI-GAN
    for (let yy = gy; yy < gyEnd; yy++) {
      const row = yy * W;
      for (let x = Math.max(1, gx); x < Math.min(W - 1, gxEnd); x++) {
        const k = row + x;
        C._tex[k] = (Math.abs(y[k + 1] - y[k - 1]) + Math.abs(y[k + W] - y[k - W])) * 0.5;
      }
    }
    blurInto(C._tex, C._tex7, C._mid, W, H, 7.0, G);
    blurInto(y, C._bright, C._mid, W, H, 12.0, G);
    for (let yy = gy; yy < gyEnd; yy++) {
      const row = yy * W;
      for (let x = gx; x < gxEnd; x++) {
        const k = row + x;
        const tg = (C._tex7[k] - 1.5) / 8;
        const bg2 = (C._bright[k] - 40) / 60;
        C._gate2[k] = Math.max(tg < 0 ? 0 : tg > 1 ? 1 : tg, 0.25 * (bg2 < 0 ? 0 : bg2 > 1 ? 1 : bg2));
      }
    }
    blurInto(C._gate2, C._fw, C._mid, W, H, 4.0, G);
  }

  const out = new OffscreenCanvas(W, H), octx = out.getContext('2d');
  octx.drawImage(origCanvas, 0, 0);
  const img = octx.createImageData(ow, oh), res = img.data;
  let wSum = 0, wCnt = 0;
  for (let yy = oy; yy < oy + oh; yy++) {
    const row = yy * W, orow = (yy - oy) * ow;
    for (let x = ox; x < ox + ow; x++) {
      const k = row + x, o = (orow + x - ox) * 4;
      if (!bin[k]) {
        res[o] = od[k * 4]; res[o + 1] = od[k * 4 + 1]; res[o + 2] = od[k * 4 + 2]; res[o + 3] = 255;
        continue;
      }
      const Yv = Yu[k];
      // od/gd 均为 RGBA 顺序：drf = R - L，dbf = B - L
      const drf = F.bgR[k] - Lf[k], dbf = F.bgB[k] - Lf[k];
      wf = onlyInv ? 1 : 0.75 + 0.25 * C._fw[k];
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
