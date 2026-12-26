// Geist 字体随应用/网站一并打包（OFL-1.1）：不向 Google 请求字体，离线也能保持一致的视觉效果
import '@fontsource/geist-sans/400.css';
import '@fontsource/geist-sans/500.css';
import '@fontsource/geist-sans/600.css';
import '@fontsource/geist-mono/400.css';
import '@fontsource/geist-mono/500.css';
import './style.css';
import { renderHome, REPO } from './ui/home.js';
import { renderUpscale } from './ui/upscale.js';
import { renderAi } from './ui/ai.js';
import * as videoLib from './lib/video.js';
import * as MB from 'mediabunny';
import { toast, errDetail } from './ui/common.js';

// 兜底捕获未处理的异步错误（例如动态加载内部模块失败导致的 network error）
window.addEventListener('unhandledrejection', e => {
  const msg = e.reason && (e.reason.message || String(e.reason)) || '未知错误';
  console.error('未处理的异步错误', e.reason);
  toast('内部错误：' + msg + '。如反复出现请重启应用。', 'error', { detail: errDetail(e.reason) });
});

const LOGO = `<svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="pw" x1="0" y1="0" x2="1" y2="1">
  <stop offset="0" stop-color="#007cf0"/><stop offset=".5" stop-color="#7928ca"/><stop offset="1" stop-color="#ff0080"/></linearGradient></defs>
  <rect x="1" y="1" width="22" height="22" rx="6" fill="url(#pw)"/><path d="M6 15.5c2.2-1.6 3.8-1.6 6 0s3.8 1.6 6 0M6 10.5c2.2-1.6 3.8-1.6 6 0s3.8 1.6 6 0" stroke="#fff" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>`;

document.body.innerHTML = `
<header class="nav"><div class="wrap">
  <a class="brand" href="#/">${LOGO}Pixelwash</a>
  <a class="link" data-r="/ai" href="#/ai">AI去水印</a>
  <a class="link" data-r="/upscale" href="#/upscale">画质增强</a>
  <a class="link hide-sm" href="${REPO}" target="_blank" rel="noopener">GitHub</a>
  <button class="icon-btn ghost" id="theme" aria-label="切换深色模式"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg></button>
</div></header>
<main id="view"></main>
<footer><div class="wrap">
  <p>Pixelwash 免费且开源（MIT 协议）。视频全程在你的设备上处理，绝不上传。请仅去除你拥有版权或已获授权视频中的水印。</p>
  <p class="hint">基于 <a href="https://mediabunny.dev" target="_blank" rel="noopener">Mediabunny</a>（MPL-2.0）、<a href="https://github.com/xinntao/Real-ESRGAN" target="_blank" rel="noopener">Real-ESRGAN</a>（BSD-3）和 <a href="https://onnxruntime.ai" target="_blank" rel="noopener">ONNX Runtime</a>（MIT）构建。<a href="${REPO}" target="_blank" rel="noopener">源代码</a> · <a href="privacy.html">隐私政策</a></p>
</div></footer>`;

// 主题：默认跟随系统，记住手动选择
const root = document.documentElement;
try { const t = localStorage.getItem('pixelwash.theme'); if (t) root.dataset.theme = t; } catch { /* 存储不可用 */ }
document.getElementById('theme').onclick = () => {
  const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  root.dataset.theme = dark ? 'light' : 'dark';
  try { localStorage.setItem('pixelwash.theme', root.dataset.theme); } catch { /* 存储不可用 */ }
};

const routes = { '/': renderHome, '/ai': renderAi, '/upscale': renderUpscale };
function route() {
  const path = (location.hash.replace(/^#/, '') || '/').split('?')[0];
  const r = routes[path] || renderHome;
  const view = document.getElementById('view');
  view.innerHTML = ''; r(view);
  document.querySelectorAll('.nav a.link[data-r]').forEach(a => a.classList.toggle('on', a.dataset.r === path));
  document.title = path === '/ai' ? 'AI去水印 · Pixelwash' : path === '/upscale' ? '画质增强 · Pixelwash' : 'Pixelwash';
  window.scrollTo(0, 0);
}
addEventListener('hashchange', route);
route();

// 网站离线支持（安卓版应用已把全部文件打包进 APK）
if ('serviceWorker' in navigator && location.protocol === 'https:' && !window.Capacitor) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

// 调试钩子（设置 localStorage.pwDebug = '1'）：暴露视频处理函数，便于在真机上测试
try { if (localStorage.getItem('pwDebug') === '1') window.__pw = { ...videoLib, MB }; } catch { /* 存储不可用 */ }
