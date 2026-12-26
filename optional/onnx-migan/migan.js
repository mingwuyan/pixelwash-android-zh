// 【可选归档模块 · 未参与当前 APK 构建】
// MI-GAN（Picsart, ICCV 2023, MIT）ONNX Runtime Web 版：支持 WASM CPU 与 WebGPU 后端。
// 模型输入 image [1,3,H,W] uint8 RGB、mask [1,1,H,W] uint8（255=保留，0=修复），输出 result [1,3,H,W] uint8。
// 模型为 MI-GAN 完整 ONNX pipeline，内部按 mask 包围盒裁剪并缩放到 512 推理，再融合回原尺寸。
//
// 重新启用方式（三步）：
// 1. 将本目录 models/migan.onnx 复制回 public/models/migan.onnx；
// 2. 将本文件复制回 src/lib/migan.js；
// 3. 在 src/ui/ai.js 中 import { MiganInpainter } from '../lib/migan.js' 并接回后端切换分支。
// 实测速度（1280×720，30 帧）：WebGPU 866 ms/帧、WASM CPU 1999 ms/帧；
// 当前主用的 LiteRT fp16（src/lib/migan-litert.js + MiganLiteRtPlugin.java）约 678 ms/帧。

let ortP = null;
async function loadOrt() {
  if (!ortP) ortP = import('onnxruntime-web/webgpu').then(ort => {
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
    return ort;
  });
  return ortP;
}

// 安卓 WebView 上 WebGPU 初始化可能永久挂起（既不 resolve 也不 reject），必须加超时
function withTimeout(p, ms, msg) {
  let id;
  return Promise.race([p, new Promise((_, rej) => { id = setTimeout(() => rej(new Error(msg)), ms); })])
    .finally(() => clearTimeout(id));
}

// 部分 Android System WebView 的 WebGPU 是「半实现」：navigator.gpu 与 requestAdapter 可用，
// 但 adapter.info 为 undefined。ONNX Runtime 1.30 在 requestDevice().then() 里执行
// "adapterInfo" in device || (device.adapterInfo = adapter.info)，随后 C++ 侧读取
// adapterInfo.subgroupMinSize，导致 "Cannot read properties of undefined (reading 'subgroupMinSize')"。
// 因此这里同时拦截 requestAdapter 与 requestDevice，确保 adapter.info 和 device.adapterInfo 都有效。
const DEFAULT_ADAPTER_INFO = {
  vendor: '', architecture: '', device: '', description: '',
  isFallbackAdapter: false, subgroupMinSize: 4, subgroupMaxSize: 128,
};

async function safeAdapterInfo(adapter) {
  let info = adapter.info;
  if (!info && typeof adapter.requestAdapterInfo === 'function') {
    try { info = await withTimeout(adapter.requestAdapterInfo(), 5000, 'GPU 信息请求超时'); }
    catch (_) { info = null; }
  }
  return { info: info || { ...DEFAULT_ADAPTER_INFO }, patched: !info };
}

function wrapDevice(device, info) {
  try {
    if (!('adapterInfo' in device) || !device.adapterInfo) {
      Object.defineProperty(device, 'adapterInfo', { value: info, configurable: true });
    }
    return device;
  } catch (_) {
    return new Proxy(device, {
      get(t, p) {
        if (p === 'adapterInfo') return info;
        const v = Reflect.get(t, p, t);
        return typeof v === 'function' ? v.bind(t) : v;
      },
    });
  }
}

function wrapAdapter(adapter, info) {
  const origDevice = typeof adapter.requestDevice === 'function'
    ? adapter.requestDevice.bind(adapter) : null;
  return new Proxy(adapter, {
    get(target, prop) {
      if (prop === 'info') return info;
      if (prop === 'requestDevice' && origDevice) {
        return (...args) => origDevice(...args).then(d => wrapDevice(d, info));
      }
      const val = Reflect.get(target, prop, target);
      return typeof val === 'function' ? val.bind(target) : val;
    },
  });
}

let webgpuReady = null;
async function prepareWebGpuAdapter(ort, onStatus) {
  if (!navigator.gpu || typeof navigator.gpu.requestAdapter !== 'function') return null;
  if (webgpuReady) return webgpuReady;
  webgpuReady = (async () => {
    const orig = navigator.gpu.requestAdapter.bind(navigator.gpu);
    let patched = false, features = 0;
    navigator.gpu.requestAdapter = async (...args) => {
      const a = await orig(...args);
      if (!a) return a;
      const { info, patched: p } = await safeAdapterInfo(a);
      patched = patched || p;
      features = a.features ? Array.from(a.features).length : 0;
      return wrapAdapter(a, info);
    };
    const adapter = await withTimeout(
      navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }),
      8000, 'GPU 适配器请求超时'
    );
    if (!adapter) return null;
    if (ort.env && ort.env.webgpu) ort.env.webgpu.adapter = adapter;
    onStatus && onStatus(patched
      ? '已兼容系统 WebView 的 WebGPU 缺陷，正在初始化 GPU…'
      : '已获取 WebGPU 适配器，正在初始化 GPU…');
    return { patched, features };
  })();
  try { return await webgpuReady; }
  catch (e) { webgpuReady = null; throw e; }
}

export class MiganInpainter {
  static async create(mode = 'cpu', onStatus = () => {}) {
    const ort = await loadOrt();
    const url = new URL('./models/migan.onnx', document.baseURI).href;
    onStatus('正在加载 MI-GAN 模型（29 MB）…');
    const buf = await (await fetch(url)).arrayBuffer();
    const eps = mode === 'cpu' ? ['wasm'] : mode === 'gpu' ? ['webgpu'] : ['webgpu', 'wasm'];
    let lastErr = null, diag = null;
    if (mode !== 'cpu') {
      try { diag = await prepareWebGpuAdapter(ort, onStatus); }
      catch (e) { lastErr = e; }
    }
    for (const ep of eps) {
      if (ep === 'webgpu' && (!navigator.gpu || !diag)) {
        lastErr = lastErr || new Error('当前系统 WebView 无法获取 WebGPU 适配器'); continue;
      }
      try {
        onStatus(ep === 'webgpu' ? '正在初始化 GPU 推理（最多等待 15 秒）…' : '正在初始化 CPU 推理…');
        const session = await withTimeout(
          (async () => {
            const s = await ort.InferenceSession.create(buf, {
              executionProviders: [ep], graphOptimizationLevel: 'all',
            });
            // 预热一次，提前排除 WebGPU 对 uint8 算子不兼容等运行期失败
            const inImg = new Uint8Array(3 * 64 * 64).fill(128);
            const inMask = new Uint8Array(64 * 64).fill(255);
            await s.run({
              image: new ort.Tensor('uint8', inImg, [1, 3, 64, 64]),
              mask: new ort.Tensor('uint8', inMask, [1, 1, 64, 64]),
            });
            return s;
          })(), 15000, ep === 'webgpu' ? 'GPU 初始化超时（15 秒）' : 'CPU 初始化超时'
        );
        return new MiganInpainter(ort, session, ep, diag);
      } catch (e) {
        console.warn('MI-GAN 后端 ' + ep + ' 启动失败', e);
        lastErr = e;
        if (ep === 'webgpu' && mode !== 'gpu') onStatus('GPU 未就绪，正在切换 CPU 推理…');
      }
    }
    const msg = lastErr ? lastErr.message : '未知错误';
    throw new Error('MI-GAN 模型无法启动：' + msg + '。'
      + (mode === 'cpu' ? '可尝试 GPU 后端。' : '该机 WebView 的 WebGPU 不可用，请切换到 CPU 后端或更新 Android System WebView。'));
  }

  constructor(ort, session, backend, diag = null) {
    this.ort = ort; this.session = session; this.backend = backend; this.diag = diag; this._c = null;
  }

  async frame(src, keep, W, H) {
    const c = this._c || (this._c = new OffscreenCanvas(W, H));
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(src, 0, 0, W, H);
    const d = ctx.getImageData(0, 0, W, H).data;
    const plane = W * H;
    const image = new Uint8Array(3 * plane);
    for (let k = 0, i = 0; k < plane; k++, i += 4) {
      image[k] = d[i]; image[plane + k] = d[i + 1]; image[2 * plane + k] = d[i + 2];
    }
    const res = await this.session.run({
      image: new this.ort.Tensor('uint8', image, [1, 3, H, W]),
      mask: new this.ort.Tensor('uint8', keep, [1, 1, H, W]),
    });
    const out = res.result, data = await out.getData();
    out.dispose && out.dispose();
    const dst = new OffscreenCanvas(W, H), dctx = dst.getContext('2d');
    const img = dctx.createImageData(W, H), o = img.data;
    for (let k = 0, i = 0; k < plane; k++, i += 4) {
      o[i] = data[k]; o[i + 1] = data[plane + k]; o[i + 2] = data[2 * plane + k]; o[i + 3] = 255;
    }
    dctx.putImageData(img, 0, 0);
    return dst;
  }

  dispose() { this.session && this.session.release && this.session.release(); }
}
