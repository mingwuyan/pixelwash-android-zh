// 融合与字符分区共用的图像工具：只读三遍 box blur 近似高斯、Chamfer 距离变换、亮度/统计辅助。

export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

// 三次 box blur 近似高斯（O(N)，与 sigma 无关），仅在 ROI 内计算，src 始终只读。
export function boxBlurH(src, dst, W, r, R) {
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
export function boxBlurV(src, dst, W, r, R) {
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
export function blurInto(src, out, mid, W, H, sigma, R) {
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

export function makeBuf(n) { return new Float32Array(n); }

export function lumaOf(data, out, N) {
  for (let k = 0, i = 0; k < N; k++, i += 4) {
    out[k] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
}

export function percentile(arr, p) {
  if (!arr.length) return 1;
  const a = Float32Array.from(arr).sort();
  return a[Math.min(a.length - 1, Math.max(0, Math.floor(p * (a.length - 1))))];
}

// Chamfer 3-4 距离变换：bin 为 0 的像素距离 0，bin 为 1 的像素求到最近 0 的距离。
export function chamferDist(bin, W, H) {
  const d = new Float32Array(W * H);
  const D1 = 1, D2 = 1.41421356;
  for (let k = 0, N = W * H; k < N; k++) d[k] = bin[k] ? 1e9 : 0;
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
