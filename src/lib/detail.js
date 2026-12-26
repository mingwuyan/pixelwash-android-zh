// 半透明水印的细节回注（频率分离）：
// 半透明叠加是线性混合，水印笔画内部是平滑的低频层，真实的发丝/衣物纹理仍以高频形式保留在画面里。
// 直接把整块交给 MI-GAN 会重画并抹平这些细节；本模块把原帧的高频残差（限幅后）回注到
// 笔画核心区，并对高频做运动门控时域稳定，既找回纹理又不会带出水印笔画边缘的残影。
// 纯像素运算，无需额外模型。

function erodeBinary(src, W, H, r) {
  const out = new Uint8Array(W * H);
  const k = [];
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r) k.push([dx, dy]);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let ok = src[y * W + x] ? 1 : 0;
    if (!ok) continue;
    for (let i = 0; i < k.length; i++) {
      const xx = x + k[i][0], yy = y + k[i][1];
      if (xx < 0 || xx >= W || yy < 0 || yy >= H || !src[yy * W + xx]) { ok = 0; break; }
    }
    out[y * W + x] = ok;
  }
  return out;
}

function blurBinary(src, W, H, sigma) {
  const r = Math.max(1, Math.ceil(sigma * 2.5));
  const k = new Float32Array(2 * r + 1);
  let sum = 0;
  for (let i = -r; i <= r; i++) { const v = Math.exp(-(i * i) / (2 * sigma * sigma)); k[i + r] = v; sum += v; }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const tmp = new Float32Array(W * H), out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = 0;
    for (let j = -r; j <= r; j++) { const xx = Math.min(W - 1, Math.max(0, x + j)); v += k[j + r] * src[y * W + xx]; }
    tmp[y * W + x] = v;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = 0;
    for (let j = -r; j <= r; j++) { const yy = Math.min(H - 1, Math.max(0, y + j)); v += k[j + r] * tmp[yy * W + x]; }
    out[y * W + x] = v;
  }
  return out;
}

// 可分离高斯模糊 RGB（σ≈2.5，9-tap 近似），结果写入 out（3*W*H 平面）
function blurRgb(rgb, W, H, r, k, tmp, out) {
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let cr = 0, cg = 0, cb = 0;
    for (let j = -r; j <= r; j++) {
      const xx = Math.min(W - 1, Math.max(0, x + j)) * 3, base = (y * W) * 3, w = k[j + r];
      cr += w * rgb[base + xx]; cg += w * rgb[base + xx + 1]; cb += w * rgb[base + xx + 2];
    }
    const o = (y * W + x) * 3; tmp[o] = cr; tmp[o + 1] = cg; tmp[o + 2] = cb;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let cr = 0, cg = 0, cb = 0;
    for (let j = -r; j <= r; j++) {
      const yy = Math.min(H - 1, Math.max(0, y + j)), o = (yy * W + x) * 3, w = k[j + r];
      cr += w * tmp[o]; cg += w * tmp[o + 1]; cb += w * tmp[o + 2];
    }
    const o = (y * W + x) * 3; out[o] = cr; out[o + 1] = cg; out[o + 2] = cb;
  }
}

export function createDetailEnhancer(keep, W, H) {
  // 修复区二值图，腐蚀 10px + 高斯 σ=2 再乘内缩 2px，确保只回注笔画内部，不外泄边缘
  const repair = new Uint8Array(W * H);
  for (let k = 0; k < keep.length; k++) repair[k] = keep[k] ? 0 : 255;
  const core = erodeBinary(repair, W, H, 10);
  const inner = erodeBinary(repair, W, H, 2);
  const wblur = blurBinary(core, W, H, 2.0);
  const weight = new Float32Array(W * H);
  for (let k = 0; k < weight.length; k++) weight[k] = inner[k] ? wblur[k] : 0;

  const r = 7, k = new Float32Array(2 * r + 1);
  let sum = 0;
  for (let i = -r; i <= r; i++) { const v = Math.exp(-(i * i) / (2 * 2.5 * 2.5)); k[i + r] = v; sum += v; }
  for (let i = 0; i < k.length; i++) k[i] /= sum;

  const N = W * H;
  const rgb = new Float32Array(3 * N), blur = new Float32Array(3 * N);
  const tmp = new Float32Array(3 * N), hf = new Float32Array(3 * N), prevH = new Float32Array(3 * N);
  const BW = 32, bw = Math.ceil(W / BW), bh = Math.ceil(H / BW);
  const small = new OffscreenCanvas(bw, bh), sctx = small.getContext('2d', { willReadFrequently: true });
  const big = new OffscreenCanvas(W, H), bctx = big.getContext('2d', { willReadFrequently: true });
  const gate = new OffscreenCanvas(bw, bh), gctx = gate.getContext('2d');
  const gateImg = gctx.createImageData(bw, bh);
  let prevSmall = null, hasPrev = false;

  return function enhance(orig, fixed) {
    const od = orig.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
    for (let p = 0, i = 0; p < N; p++, i += 4) {
      rgb[p] = od[i]; rgb[N + p] = od[i + 1]; rgb[2 * N + p] = od[i + 2];
    }
    blurRgb(rgb, W, H, r, k, tmp, blur);
    for (let p = 0; p < 3 * N; p++) hf[p] = Math.max(-10, Math.min(10, rgb[p] - blur[p]));

    // 高频的运动门控时域稳定：静止区域借上一帧高频，稳住发丝/衣物纹理
    sctx.drawImage(orig, 0, 0, bw, bh);
    const curSmall = sctx.getImageData(0, 0, bw, bh).data;
    const gd = gateImg.data;
    for (let p = 0, i = 0; p < bw * bh; p++, i += 4) {
      const d = prevSmall
        ? (Math.abs(curSmall[i] - prevSmall[i]) + Math.abs(curSmall[i + 1] - prevSmall[i + 1]) + Math.abs(curSmall[i + 2] - prevSmall[i + 2])) / 3
        : 8;
      const v = Math.round(Math.max(0.25, Math.min(1, d / 8)) * 255);
      gd[i] = gd[i + 1] = gd[i + 2] = v; gd[i + 3] = 255;
    }
    prevSmall = curSmall.slice();
    gctx.putImageData(gateImg, 0, 0);
    bctx.clearRect(0, 0, W, H);
    bctx.imageSmoothingEnabled = true;
    bctx.drawImage(gate, 0, 0, bw, bh, 0, 0, W, H);
    const alpha = bctx.getImageData(0, 0, W, H).data;

    const fd = fixed.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H);
    const f = fd.data;
    for (let p = 0, i = 0; p < N; p++, i += 4) {
      if (keep[p] !== 0 || weight[p] <= 0) continue;
      const w = weight[p], a = alpha[i + 3] / 255, b = 1 - a;
      const ch = [0, 1, 2];
      for (let c = 0; c < 3; c++) {
        const idx = c * N + p;
        let v = hasPrev ? a * hf[idx] + b * prevH[idx] : hf[idx];
        f[i + c] = Math.max(0, Math.min(255, f[i + c] + v * w));
      }
    }
    prevH.set(hf); hasPrev = true;
    const out = new OffscreenCanvas(W, H);
    out.getContext('2d').putImageData(fd, 0, 0);
    return out;
  };
}
