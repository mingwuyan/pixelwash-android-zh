// 运动门控的时域稳定器：对修复区做逐块加权 EMA。
// 背景静止/慢动时融合前几帧修复结果以压掉单帧模型抖动；
// 快速运动或切镜时自动降低平滑权重/重置缓存，避免拖影和鬼影。
// 纯像素运算，无需额外模型，与分段处理状态连续（跨 10 秒段不重置）。

const BLOCK = 32;
const CUT = 20;          // 全帧平均帧差超过 20 视为切镜
const MOTION_SCALE = 8;  // 块平均帧差达到 8 色阶时完全信任当前帧
const ALPHA_MIN = 0.15;  // 静止块最多融合 85% 的上一帧

export function createStabilizer(keep, W, H) {
  const bw = Math.ceil(W / BLOCK), bh = Math.ceil(H / BLOCK);
  const small = new OffscreenCanvas(bw, bh), sctx = small.getContext('2d', { willReadFrequently: true });
  const big = new OffscreenCanvas(W, H), bctx = big.getContext('2d', { willReadFrequently: true });
  const gate = new OffscreenCanvas(bw, bh), gctx = gate.getContext('2d');
  const gateImg = gctx.createImageData(bw, bh);

  let prevSmall = null, prevOut = null;

  return function frame(orig, fixed) {
    // 1. 当前原帧的块级低分辨率表示，与上一帧比较得到运动量
    sctx.drawImage(orig, 0, 0, bw, bh);
    const curSmall = sctx.getImageData(0, 0, bw, bh).data;
    if (!prevSmall || !prevOut) {
      prevSmall = curSmall.slice();
      prevOut = fixed.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data.slice();
      return fixed;
    }
    let total = 0;
    const gd = gateImg.data;
    for (let k = 0, i = 0; k < bw * bh; k++, i += 4) {
      const d = (Math.abs(curSmall[i] - prevSmall[i])
        + Math.abs(curSmall[i + 1] - prevSmall[i + 1])
        + Math.abs(curSmall[i + 2] - prevSmall[i + 2])) / 3;
      total += d;
      const a = Math.max(ALPHA_MIN, Math.min(1, d / MOTION_SCALE));
      const v = Math.round(a * 255);
      gd[i] = gd[i + 1] = gd[i + 2] = v; gd[i + 3] = 255;
    }
    prevSmall = curSmall.slice();
    if (total / (bw * bh) > CUT) {
      // 切镜：直接采用当前帧修复结果并重设缓存
      prevOut = fixed.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data.slice();
      return fixed;
    }

    // 2. 把块级门控双线性放大到全分辨率（alpha 通道即每像素的当前帧权重）
    gctx.putImageData(gateImg, 0, 0);
    bctx.clearRect(0, 0, W, H);
    bctx.imageSmoothingEnabled = true;
    bctx.drawImage(gate, 0, 0, bw, bh, 0, 0, W, H);
    const alpha = bctx.getImageData(0, 0, W, H).data;

    // 3. 只在修复区做 EMA 融合；保留区仍是原像素
    const fd = fixed.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H);
    const out = fd.data;
    for (let k = 0, i = 0; k < keep.length; k++, i += 4) {
      if (keep[k] !== 0) continue;                  // 0 = 交给模型修复的区域
      const a = alpha[i + 3] / 255;
      const b = 1 - a;
      out[i] = a * out[i] + b * prevOut[i];
      out[i + 1] = a * out[i + 1] + b * prevOut[i + 1];
      out[i + 2] = a * out[i + 2] + b * prevOut[i + 2];
      out[i + 3] = 255;
    }
    prevOut = out.slice();
    const c = new OffscreenCanvas(W, H);
    c.getContext('2d').putImageData(fd, 0, 0);
    return c;
  };
}
