// 二值蒙版核心工具：掩码一律为 0/1（1=需要修复，0=保留），送 MI-GAN 前再转成 keep（255 保留 / 0 修复）。
// 半透明输入（PNG 透明通道或灰度）一律二值化，不保留 0~1 软边，避免修复错乱。

export function makeMask(W, H) { return new Uint8Array(W * H); }
export function cloneMask(m) { return m.slice(); }

export function toKeep(mask) {
  const keep = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) keep[i] = mask[i] ? 0 : 255;
  return keep;
}

function diskOffsets(r) {
  const out = [];
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++)
    if (dx * dx + dy * dy <= r * r + 1) out.push([dx, dy]);
  return out;
}

export function dilate(mask, W, H, r) {
  if (r < 1) return mask.slice();
  const offs = diskOffsets(r), out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!mask[y * W + x]) continue;
    for (let k = 0; k < offs.length; k++) {
      const xx = x + offs[k][0], yy = y + offs[k][1];
      if (xx >= 0 && xx < W && yy >= 0 && yy < H) out[yy * W + xx] = 1;
    }
  }
  return out;
}

export function erode(mask, W, H, r) {
  if (r < 1) return mask.slice();
  const offs = diskOffsets(r), out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let all = 1;
    for (let k = 0; k < offs.length && all; k++) {
      const xx = x + offs[k][0], yy = y + offs[k][1];
      if (xx < 0 || xx >= W || yy < 0 || yy >= H || !mask[yy * W + xx]) all = 0;
    }
    out[y * W + x] = all;
  }
  return out;
}

export function close(mask, W, H, r) { return erode(dilate(mask, W, H, r), W, H, r); }
export function open(mask, W, H, r) { return dilate(erode(mask, W, H, r), W, H, r); }

// 填充闭合轮廓内部的孔洞（从图像边界做外部 flood fill）
export function fillHoles(mask, W, H) {
  const out = mask.slice(), ext = new Uint8Array(W * H), q = new Int32Array(W * H);
  let head = 0, tail = 0;
  const push = (i) => { if (!ext[i] && !out[i]) { ext[i] = 1; q[tail++] = i; } };
  for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
  while (head < tail) {
    const i = q[head++], x = i % W, y = (i / W) | 0;
    if (x > 0) push(i - 1);
    if (x < W - 1) push(i + 1);
    if (y > 0) push(i - W);
    if (y < H - 1) push(i + W);
  }
  for (let i = 0; i < out.length; i++) if (!ext[i]) out[i] = 1;
  return out;
}

export function stats(mask, W, H) {
  let count = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i]) count++;
  // 连通域统计（8 邻域）
  const seen = new Uint8Array(mask.length), q = new Int32Array(mask.length);
  let comps = 0;
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || seen[i]) continue;
    comps++;
    let head = 0, tail = 0; seen[i] = 1; q[tail++] = i;
    while (head < tail) {
      const p = q[head++], x = p % W, y = (p / W) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || xx >= W || yy < 0 || yy >= H) continue;
        const j = yy * W + xx;
        if (mask[j] && !seen[j]) { seen[j] = 1; q[tail++] = j; }
      }
    }
  }
  return { coverage: count / mask.length, pixels: count, components: comps };
}

// 把底稿、矩形、笔迹合成为最终二值掩码
export function compose(base, rects, strokes, W, H) {
  const out = base.slice();
  for (const r of rects) {
    if (!r.enabled) continue;
    const x0 = Math.max(0, Math.round(r.x)), y0 = Math.max(0, Math.round(r.y));
    const x1 = Math.min(W, Math.round(r.x + r.w)), y1 = Math.min(H, Math.round(r.y + r.h));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) out[y * W + x] = 1;
  }
  for (let i = 0; i < out.length; i++) {
    if (strokes[i] === 1) out[i] = 1;
    else if (strokes[i] === 2) out[i] = 0;
  }
  return out;
}

// 绘制红色半透明高亮叠加层
export function overlayCanvas(frameCanvas, mask, W, H, opacity = 0.5) {
  const c = new OffscreenCanvas(W, H), ctx = c.getContext('2d');
  ctx.drawImage(frameCanvas, 0, 0, W, H);
  const img = ctx.createImageData(W, H), d = img.data;
  for (let k = 0, i = 0; k < mask.length; k++, i += 4) {
    if (mask[k]) { d[i] = 255; d[i + 1] = 40; d[i + 2] = 40; d[i + 3] = Math.round(255 * opacity); }
  }
  const tmp = new OffscreenCanvas(W, H);
  tmp.getContext('2d').putImageData(img, 0, 0);
  ctx.drawImage(tmp, 0, 0);
  return c;
}

// 解析用户导入的 PNG/JPG 蒙版，按视频尺寸缩放并严格二值化
// mode='alpha'：alpha>0 即全像素（含半透明）；mode='gray'：亮度>=128 即修复区；'auto' 自动判断
export async function decodeMaskImage(blob, W, H, mode = 'auto') {
  const bmp = await createImageBitmap(blob);
  const c = new OffscreenCanvas(W, H), ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(bmp, 0, 0, W, H);
  bmp.close && bmp.close();
  const d = ctx.getImageData(0, 0, W, H).data;
  let hasTransparency = false;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) { hasTransparency = true; break; }
  const useAlpha = mode === 'alpha' || (mode === 'auto' && hasTransparency);
  const mask = makeMask(W, H);
  for (let k = 0, i = 0; k < mask.length; k++, i += 4) {
    if (useAlpha) mask[k] = d[i + 3] > 0 ? 1 : 0;
    else mask[k] = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) >= 128 ? 1 : 0;
  }
  return { mask, mode: useAlpha ? 'alpha' : 'gray' };
}

// 画布导出 PNG Blob：兼容部分安卓 WebView 的 OffscreenCanvas 缺少 convertToBlob
function domToPngBlob(canvas) {
  const el = document.createElement('canvas');
  el.width = canvas.width; el.height = canvas.height;
  const ctx = el.getContext('2d');
  try {
    ctx.drawImage(canvas, 0, 0);
  } catch (_) {
    // 个别 WebView 不支持 drawImage(OffscreenCanvas)，退回像素拷贝
    const src = canvas.getContext('2d', { willReadFrequently: true });
    ctx.putImageData(src.getImageData(0, 0, canvas.width, canvas.height), 0, 0);
  }
  if (typeof el.toBlob === 'function') {
    return new Promise((resolve, reject) => {
      el.toBlob(b => b ? resolve(b) : reject(new Error('PNG 编码失败')), 'image/png');
    });
  }
  const data = el.toDataURL('image/png');
  const bin = atob(data.slice(data.indexOf(',') + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return Promise.resolve(new Blob([bytes], { type: 'image/png' }));
}

export function canvasToPngBlob(canvas) {
  if (!canvas || !canvas.width || !canvas.height) return Promise.reject(new Error('当前帧尚未就绪'));
  if (typeof canvas.toBlob === 'function') {
    return new Promise((resolve, reject) => {
      canvas.toBlob(b => b ? resolve(b) : reject(new Error('PNG 编码失败')), 'image/png');
    });
  }
  if (typeof canvas.convertToBlob === 'function') {
    try { return Promise.resolve(canvas.convertToBlob({ type: 'image/png' })).catch(() => domToPngBlob(canvas)); }
    catch (_) { return domToPngBlob(canvas); }
  }
  return domToPngBlob(canvas);
}

// 把当前帧导出为 PNG Blob（不含任何高亮叠加）
export async function frameToPngBlob(frameCanvas) {
  return canvasToPngBlob(frameCanvas);
}
