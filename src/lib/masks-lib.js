// 蒙版库：保存/导出/套用/跨分辨率映射。格式统一为严格二值透明 PNG（alpha=255 为修复区）。

import { writeFile, readBytes, readBlob, removeFile, writeJson, readJson } from './storage.js';
import { decodeMaskImage, makeMask, canvasToPngBlob } from './mask.js';

const DIR = 'masks', INDEX = 'masks/index.json';
const RECALL_KEY = 'pixelwash.maskRecall.v1';

export function maskHash(mask) {
  let h = 0x811c9dc5;
  for (let i = 0; i < mask.length; i += 7) { h ^= mask[i]; h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0') + '-' + mask.length;
}

export function maskToPngBlob(mask, W, H) {
  const c = new OffscreenCanvas(W, H), ctx = c.getContext('2d');
  const img = ctx.createImageData(W, H), d = img.data;
  for (let k = 0, i = 0; k < mask.length; k++, i += 4) {
    d[i] = d[i + 1] = d[i + 2] = 255;
    d[i + 3] = mask[k] ? 255 : 0;
  }
  ctx.putImageData(img, 0, 0);
  return canvasToPngBlob(c);
}

async function getIndex() { return (await readJson(INDEX)) || []; }
async function setIndex(list) { await writeJson(INDEX, list); }

export async function saveMask({ name, mask, W, H, sourceName = '' }) {
  const list = await getIndex();
  const id = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const filename = `${DIR}/${id}.png`;
  await writeFile(filename, await maskToPngBlob(mask, W, H));
  const rec = {
    id, name: (name || '未命名蒙版').trim(), file: filename,
    baseW: W, baseH: H, sourceName, createdAt: Date.now(), hash: maskHash(mask),
  };
  list.unshift(rec);
  await setIndex(list.slice(0, 50));
  return rec;
}

export async function listMasks() { return await getIndex(); }

export async function loadMask(rec) {
  const blob = await readBlob(rec.file, 'image/png');
  if (!blob) throw new Error('蒙版文件不存在，可能已被清理');
  const r = await decodeMaskImage(blob, rec.baseW, rec.baseH, 'alpha');
  return r.mask;
}

export async function deleteMask(id) {
  const list = await getIndex();
  const rec = list.find(m => m.id === id);
  if (rec) await removeFile(rec.file);
  await setIndex(list.filter(m => m.id !== id));
}

export async function renameMask(id, name) {
  const list = await getIndex();
  const rec = list.find(m => m.id === id);
  if (rec) { rec.name = name.trim() || rec.name; await setIndex(list); }
}

// 跨分辨率映射：fill=拉伸铺满；contain=按宽度等比缩放并居中（推荐）
export async function remapMask(rec, dstW, dstH, mode = 'contain') {
  const src = await loadMask(rec);
  const sw = rec.baseW, sh = rec.baseH;
  const bmp = await createImageBitmap(await maskToPngBlob(src, sw, sh));
  const c = new OffscreenCanvas(dstW, dstH), ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = false;
  if (mode === 'fill') {
    ctx.drawImage(bmp, 0, 0, sw, sh, 0, 0, dstW, dstH);
  } else {
    const scale = Math.min(dstW / sw, dstH / sh);
    const w = sw * scale, h = sh * scale;
    ctx.drawImage(bmp, (dstW - w) / 2, (dstH - h) / 2, w, h);
  }
  bmp.close && bmp.close();
  const d = ctx.getImageData(0, 0, dstW, dstH).data;
  const out = makeMask(dstW, dstH);
  for (let k = 0, i = 0; k < out.length; k++, i += 4) out[k] = d[i + 3] > 0 ? 1 : 0;
  return out;
}

// 自动记忆：同一视频（名称+时长+分辨率）上次套用的蒙版 id
export function recallId(info) {
  const key = `${info.name}|${info.duration.toFixed(1)}|${info.width}x${info.height}`;
  try { return JSON.parse(localStorage.getItem(RECALL_KEY) || '{}')[key] || null; } catch { return null; }
}
export function rememberId(info, id) {
  const key = `${info.name}|${info.duration.toFixed(1)}|${info.width}x${info.height}`;
  try {
    const all = JSON.parse(localStorage.getItem(RECALL_KEY) || '{}');
    if (id) all[key] = id; else delete all[key];
    localStorage.setItem(RECALL_KEY, JSON.stringify(all));
  } catch { /* 忽略 */ }
}
