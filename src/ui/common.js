// 两个工具共用的小型界面辅助函数。
import { openVideo, frameAt, supported } from '../lib/video.js';
import { Input, BlobSource, CanvasSink, ALL_FORMATS } from 'mediabunny';

export const $ = (s, r = document) => r.querySelector(s);
export function h(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }
export const fmtBytes = b => b > 1e9 ? (b / 1e9).toFixed(2) + ' GB' : b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.round(b / 1e3) + ' KB';
export const fmtTime = s => !isFinite(s) ? '–' : s < 60 ? Math.round(s) + ' 秒' : Math.floor(s / 60) + ' 分 ' + String(Math.round(s % 60)).padStart(2, '0') + ' 秒';
export const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const MODE_NAME = { fusion: '分区融合（反解 + AI）', inverse: '只用反解', ai: '纯 AI 修复' };
export const isNative = () => !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());

export function unsupportedNote() {
  if (supported()) return '';
  return `<div class="note warn">当前浏览器无法在设备本地处理视频（需要 WebCodecs 支持）。请使用较新版本的 Chrome、Edge，或安装安卓版应用。</div>`;
}

// 文件选择器 + 拖放区域。选中视频后调用 onVideo(v)。
export function dropzone(root, onVideo, onError) {
  const z = h(`<div class="drop" tabindex="0" role="button" aria-label="选择视频">
      <div class="circle"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg></div>
      <strong>选择视频</strong>或将文件拖到这里<div class="hint" style="margin-top:6px">支持 MP4、MOV、WebM · 始终留在本机</div>
      <input type="file" accept="video/*" hidden></div>`);
  const input = $('input', z);
  const open = async f => {
    if (!f) return;
    try { onVideo(await openVideo(f)); } catch (e) { onError(e); }
  };
  z.onclick = () => input.click();
  z.onkeydown = e => (e.key === 'Enter' || e.key === ' ') && input.click();
  input.onchange = () => open(input.files[0]);
  z.ondragover = e => { e.preventDefault(); z.classList.add('over'); };
  z.ondragleave = () => z.classList.remove('over');
  z.ondrop = e => { e.preventDefault(); z.classList.remove('over'); open(e.dataTransfer.files[0]); };
  root.appendChild(z);
  return z;
}

export function metaLine(info) {
  return `${esc(info.name)} · ${info.width}×${info.height} · ${info.fps.toFixed(2)} fps · ${info.duration.toFixed(1)} 秒 · ${fmtBytes(info.size)}${info.audio ? ' · 音频 ' + info.audio : ' · 无音频'}`;
}

// 屏幕顶部浮层提示：用于不常操作的结果与错误，避免只在页面底部状态栏显示而看不到。
let toastBox = null;
export function toast(msg, type = 'info', { ms = 4200, detail = '' } = {}) {
  if (!document.body) return null;
  if (!toastBox || !document.body.contains(toastBox)) {
    toastBox = document.createElement('div');
    toastBox.className = 'pw-toasts';
    document.body.appendChild(toastBox);
  }
  const el = document.createElement('div');
  el.className = 'pw-toast ' + type;
  const text = document.createElement('div');
  text.className = 'pw-toast-text';
  text.textContent = String(msg);
  el.appendChild(text);
  if (detail) {
    const pre = document.createElement('pre');
    pre.className = 'pw-toast-detail';
    pre.textContent = detail;
    if (type !== 'error') pre.style.display = 'none';
    el.appendChild(pre);
    const btn = document.createElement('button');
    btn.className = 'pw-toast-btn';
    btn.textContent = pre.style.display === 'none' ? '详情' : '收起';
    btn.onclick = () => {
      const open = pre.style.display === 'none';
      pre.style.display = open ? 'block' : 'none';
      btn.textContent = open ? '收起' : '详情';
    };
    el.appendChild(btn);
  }
  const close = document.createElement('button');
  close.className = 'pw-toast-close';
  close.textContent = '×';
  close.setAttribute('aria-label', '关闭提示');
  close.onclick = () => el.remove();
  el.appendChild(close);
  toastBox.appendChild(el);
  const life = type === 'error' ? Math.max(ms, 12000) : ms;
  const timer = setTimeout(() => el.remove(), life);
  el.addEventListener('pointerenter', () => clearTimeout(timer));
  return el;
}

export function errDetail(e) {
  if (!e) return '';
  const msg = e.message || String(e);
  const stack = e.stack ? '\n' + String(e.stack).split('\n').slice(0, 6).join('\n') : '';
  return (msg + stack).slice(0, 1200);
}

// 进度条 + 状态提示与预计剩余时间。
export function progress(root) {
  const bar = $('.bar > div', root), st = $('.status', root);
  let t0 = 0;
  return {
    start(text) { t0 = performance.now(); bar.style.width = '0'; st.textContent = text; },
    set(p, text) {
      bar.style.width = (Math.max(0, Math.min(1, p)) * 100).toFixed(1) + '%';
      const el = (performance.now() - t0) / 1000, eta = p > 0.02 ? el / p - el : NaN;
      st.textContent = `${text} · ${Math.round(p * 100)}%` + (isFinite(eta) ? ` · 约剩 ${fmtTime(eta)}` : '');
    },
    done(text) { bar.style.width = '100%'; st.textContent = text; toast(text, 'ok'); },
    error(e) {
      const msg = e && (e.message || e) || '未知错误';
      st.innerHTML = `<span class="err">${esc(msg)}</span>`;
      toast('操作失败：' + msg, 'error', { detail: errDetail(e) });
    },
  };
}

// 将画布源绘制到显示画布。
export function show(canvas, src) {
  canvas.width = src.width; canvas.height = src.height;
  canvas.getContext('2d').drawImage(src, 0, 0);
}

// 视频某一时刻的处理前/处理后对比滑块。
export async function compare(root, srcVideo, outBlob, t) {
  const before = await frameAt(srcVideo, t);
  const input = new Input({ source: new BlobSource(outBlob), formats: ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  const sink = new CanvasSink(track, { poolSize: 1 });
  const first = await track.getFirstTimestamp();
  const after = (await sink.getCanvas(Math.max(first, t)))?.canvas;
  root.innerHTML = '';
  const box = h(`<div class="cmp"><canvas></canvas><div class="after"><canvas></canvas></div><div class="div"></div><span class="tag" style="left:10px">处理前</span><span class="tag" style="right:10px">处理后</span></div>`);
  root.appendChild(box);
  const [cb, ca] = box.querySelectorAll('canvas');
  // 两幅图均按输出尺寸显示，便于一一对照
  cb.width = ca.width = after.width; cb.height = ca.height = after.height;
  cb.getContext('2d').drawImage(before, 0, 0, after.width, after.height);
  ca.getContext('2d').drawImage(after, 0, 0);
  const aw = $('.after', box), dv = $('.div', box);
  let split = 0.5;
  const set = () => { aw.style.clipPath = `inset(0 0 0 ${split * 100}%)`; dv.style.left = split * 100 + '%'; };
  const move = e => { const r = box.getBoundingClientRect(); split = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); set(); };
  box.addEventListener('pointerdown', e => { box.setPointerCapture(e.pointerId); move(e); });
  box.addEventListener('pointermove', e => { if (box.hasPointerCapture(e.pointerId)) move(e); });
  set();
}

// 安卓端：把结果一次性写入应用缓存（按 3 MB 分片以 base64 写入，降低内存占用），
// 供「保存到相册」和「分享」复用。缓存中仅保留最新一份结果。
let cached = null;                                 // { blob, name, uri }
async function toCache(blob, name) {
  if (cached && cached.blob === blob && cached.name === name) return cached.uri;
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  await Filesystem.rmdir({ path: 'Pixelwash', directory: Directory.Cache, recursive: true }).catch(() => {});
  const path = 'Pixelwash/' + name;
  const CH = 3 * 1024 * 1024;
  for (let off = 0; off < blob.size; off += CH) {
    const b64 = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob.slice(off, off + CH)); });
    if (off === 0) await Filesystem.writeFile({ path, data: b64, directory: Directory.Cache, recursive: true });
    else await Filesystem.appendFile({ path, data: b64, directory: Directory.Cache });
  }
  const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache });
  cached = { blob, name, uri };
  return uri;
}

// 保存结果：网页端为下载；安卓端直接存入手机相册（Movies/Pixelwash）。
// 返回一句简短提示，说明保存位置。
export async function saveBlob(blob, name) {
  if (isNative()) {
    const uri = await toCache(blob, name);
    const { registerPlugin } = await import('@capacitor/core');
    const GallerySaver = registerPlugin('GallerySaver');
    const r = await GallerySaver.saveVideo({ path: decodeURIComponent(new URL(uri).pathname), name, mime: blob.type || 'video/mp4' });
    return `已保存到相册：${r.folder || 'Movies/Pixelwash'}。`;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return '已下载 ' + name + '。';
}

// 仅安卓端：把结果交给其他应用（如 YouTube、Drive、WhatsApp…）。
export async function shareBlob(blob, name) {
  const uri = await toCache(blob, name);
  const { Share } = await import('@capacitor/share');
  await Share.share({ title: name, files: [uri], dialogTitle: '分享你的视频' });
}

// 绑定结果卡片上的「保存 / 分享」按钮。getFile() → { blob, name } 或 null。
// 返回 reset()，用于在新结果替换旧结果时重置状态。
export function saveButtons(card, getFile) {
  const save = $('#save', card), share = $('#share', card), msg = $('#saved', card);
  const label = isNative() ? '保存到相册' : '保存视频';
  save.textContent = label;
  share.classList.toggle('hidden', !isNative());
  const busy = (on, text) => { save.disabled = share.disabled = on; if (text != null) save.textContent = text; };
  let savedBlob = null;                            // 安卓端：每份结果只向相册保存一次，避免出现「名称 (1).mp4」重复文件
  save.onclick = async () => {
    const f = getFile(); if (!f || save.disabled) return;
    if (isNative() && f.blob === savedBlob) return;
    busy(true, '保存中…'); msg.textContent = '';
    try {
      const text = await saveBlob(f.blob, f.name);
      msg.textContent = text; savedBlob = f.blob; busy(false, isNative() ? '已保存 ✓' : label);
      toast(text, 'ok');
    } catch (e) {
      busy(false, label); msg.innerHTML = `<span class="err">${esc(e.message || e)}</span>`;
      toast('保存失败：' + (e.message || e), 'error', { detail: errDetail(e) });
    }
  };
  share.onclick = async () => {
    const f = getFile(); if (!f) return;
    busy(true); msg.textContent = '';
    try { await shareBlob(f.blob, f.name); }
    catch (e) {
      if (!/cancel|取消/i.test(e.message || '')) {
        msg.innerHTML = `<span class="err">${esc(e.message || e)}</span>`;
        toast('分享失败：' + (e.message || e), 'error', { detail: errDetail(e) });
      }
    }
    busy(false);
  };
  return () => { savedBlob = null; busy(false, label); msg.textContent = ''; };
}

export function outName(info, tag, ext) {
  let stem = info.name.replace(/\.[^.]+$/, '');
  // 安卓系统选图器交付的文件名可能只是纯数字（如 1000236696.mp4）：改用易读名称
  if (/^\d+$/.test(stem)) { const d = new Date(), p = n => String(n).padStart(2, '0'); stem = `Pixelwash_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; }
  return `${stem}_${tag}.${ext}`;
}

// 在支持的设备上，长时间处理期间保持屏幕常亮。
export async function keepAwake() {
  try { if ('wakeLock' in navigator) return await navigator.wakeLock.request('screen'); } catch { /* 不允许 */ }
  return null;
}
