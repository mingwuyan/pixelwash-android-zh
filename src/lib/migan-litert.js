// MI-GAN 512 的 LiteRT 原生 GPU 后端（migan_fp16.tflite，16.3 MB，MIT）。
// 与 ONNX 版同一个 MI-GAN 模型，但通过安卓原生 LiteRT GPU（ML Drift）推理，不依赖 WebView WebGPU。
// 模型契约：输入 [1,4,512,512]=concat(mask-0.5, rgb*mask)，输出 [1,3,512,512] in [-1,1]。

import { registerPlugin } from '@capacitor/core';

const MiganLiteRt = registerPlugin('MiganLiteRt');

const S = 512;

function toB64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

function fromB64(b64) {
  const bin = atob(b64), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function keepToCanvas(keep, W, H) {
  const c = new OffscreenCanvas(W, H), ctx = c.getContext('2d');
  const img = ctx.createImageData(W, H), d = img.data;
  for (let k = 0, i = 0; k < keep.length; k++, i += 4) {
    const v = keep[k] ? 255 : 0;
    d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

export class LiteRtMigan {
  static async create(onStatus = () => {}) {
    onStatus('正在初始化 MI-GAN 原生 GPU 模型（16 MB）…');
    const r = await MiganLiteRt.init();
    const gpu = r.backend !== 'cpu-fallback';
    return new LiteRtMigan(MiganLiteRt, gpu ? 'litert-gpu' : 'litert-cpu', r.backend);
  }

  constructor(plugin, backend, nativeBackend) {
    this.plugin = plugin;
    this.backend = backend;
    this.nativeBackend = nativeBackend;
    this._maskCache = null;
    this.frames = 0;
    this.ms = 0;
  }

  async frame(src, keep, W, H) {
    const t0 = performance.now();
    // 必须先在 await 之前把解码器临时帧复制出来：原生推理耗时数百毫秒，
    // 期间 VideoFrame 可能被释放，await 之后再 drawImage(src) 会得到空/黑画布。
    const orig = new OffscreenCanvas(W, H);
    orig.getContext('2d').drawImage(src, 0, 0, W, H);

    if (!this._maskCache || this._maskCache.W !== W || this._maskCache.H !== H || this._maskCache.keep !== keep) {
      this._maskCache = { W, H, keep, canvas: keepToCanvas(keep, W, H) };
    }
    const maskSrc = this._maskCache.canvas;

    // 整帧归一到 512×512（与模型训练尺寸一致，无黑边填充）
    const rgbC = new OffscreenCanvas(S, S), rgbCtx = rgbC.getContext('2d', { willReadFrequently: true });
    rgbCtx.imageSmoothingEnabled = true;
    rgbCtx.imageSmoothingQuality = 'high';
    rgbCtx.drawImage(orig, 0, 0, W, H, 0, 0, S, S);
    const rgba = rgbCtx.getImageData(0, 0, S, S).data;
    const rgb = new Uint8Array(3 * S * S);
    for (let k = 0, i = 0; k < S * S; k++, i += 4) {
      rgb[k] = rgba[i]; rgb[S * S + k] = rgba[i + 1]; rgb[2 * S * S + k] = rgba[i + 2];
    }

    // 关键：模型输入 mask 必须是严格二值 0/1，软边会令 rgb*mask 变暗并产生暗色残影
    const maskC = new OffscreenCanvas(S, S), maskCtx = maskC.getContext('2d', { willReadFrequently: true });
    maskCtx.imageSmoothingEnabled = false;
    maskCtx.drawImage(maskSrc, 0, 0, W, H, 0, 0, S, S);
    const md = maskCtx.getImageData(0, 0, S, S).data;
    const mask = new Uint8Array(S * S);
    for (let k = 0, i = 0; k < mask.length; k++, i += 4) mask[k] = md[i] >= 128 ? 255 : 0;

    const res = await this.plugin.inpaint({ rgb: toB64(rgb), mask: toB64(mask) });
    const out = fromB64(res.rgb);
    const fixed = new OffscreenCanvas(S, S), fctx = fixed.getContext('2d');
    const img = fctx.createImageData(S, S), d = img.data;
    for (let k = 0, i = 0; k < S * S; k++, i += 4) {
      d[i] = out[k]; d[i + 1] = out[S * S + k]; d[i + 2] = out[2 * S * S + k]; d[i + 3] = 255;
    }
    fctx.putImageData(img, 0, 0);

    // 只把「修复区域」贴回原帧；512 二值蒙版双线性放大后提供柔和过渡边
    const patch = new OffscreenCanvas(W, H), pctx = patch.getContext('2d');
    pctx.imageSmoothingEnabled = true;
    pctx.imageSmoothingQuality = 'high';
    pctx.drawImage(fixed, 0, 0, S, S, 0, 0, W, H);
    const a512 = new OffscreenCanvas(S, S), a512ctx = a512.getContext('2d');
    const aimg = a512ctx.createImageData(S, S), ad = aimg.data;
    for (let k = 0, i = 0; k < mask.length; k++, i += 4) {
      // destination-in 按源的 alpha 通道裁切：修复区 alpha=255，保留区 alpha=0
      ad[i] = ad[i + 1] = ad[i + 2] = 255; ad[i + 3] = mask[k] ? 0 : 255;
    }
    a512ctx.putImageData(aimg, 0, 0);
    const alpha = new OffscreenCanvas(W, H), actx = alpha.getContext('2d');
    actx.imageSmoothingEnabled = true;
    actx.drawImage(a512, 0, 0, S, S, 0, 0, W, H);
    pctx.globalCompositeOperation = 'destination-in';
    pctx.drawImage(alpha, 0, 0);

    const dst = new OffscreenCanvas(W, H), dctx = dst.getContext('2d');
    dctx.drawImage(orig, 0, 0, W, H);
    dctx.drawImage(patch, 0, 0);
    this.frames++;
    this.ms += performance.now() - t0;
    return dst;
  }

  dispose() {}
}
