// 首页：介绍两个工具、工作原理、隐私保护和安卓应用。
import { isNative } from './common.js';

export const REPO = 'https://github.com/mehdiaasar/pixelwash';

export function renderHome(root) {
  root.innerHTML = `
  <section class="hero"><div class="wrap">
    <p class="eyebrow">免费 · 开源 · 纯本地运行</p>
    <h1>无需上传，就能清理并增强你的视频。</h1>
    <p class="lead">Pixelwash 可直接在浏览器或安卓手机上去除水印、提升画质。你的文件永远不会离开设备。</p>
    <div class="cta"><a class="btn primary pill" href="#/ai">AI去水印</a><a class="btn pill" href="#/upscale">画质增强</a></div>
    <p class="hint" style="margin-top:12px">已内置 MI-GAN 模型，导入视频后自动识别或手动涂抹水印区域即可处理，全程在本机完成。</p>
  </div></section>
  <section class="section"><div class="wrap">
    <p class="eyebrow">两大工具</p><h2 class="section-title">按视频需要选择功能</h2>
    <div class="grid2">
      <a class="card tool-card" href="#/ai">
        <div class="art">${artRemove()}</div>
        <div><h3>AI去水印</h3><p>自动识别或手动框选、涂抹水印区域，采用统一斜率亮度反解与 MI-GAN 分区融合，保留人物发丝细节并补全暗背景；支持分段处理与中断续跑。</p></div>
        <span class="go">打开 AI去水印 →</span>
      </a>
      <a class="card tool-card" href="#/upscale">
        <div class="art">${artUpscale()}</div>
        <div><h3>画质增强</h3><p>Lanczos 缩放配合自适应对比度锐化，或选择 AI 混合：将 Real-ESRGAN 与经典结果融合，轮廓更清晰且保留 3D 质感。</p></div>
        <span class="go">打开画质增强 →</span>
      </a>
    </div>
  </div></section>
  <section class="section" style="padding-top:0"><div class="wrap">
    <div class="grid3">
      <div class="card feature"><p class="eyebrow">隐私优先</p><h3 style="margin-top:8px">不上传任何内容</h3><p>解码、处理与编码全部借助 WebCodecs 和 WebGL 在你的设备上完成，不存在服务器。</p></div>
      <div class="card feature"><p class="eyebrow">诚实算法</p><h3 style="margin-top:8px">反解 + AI 分区融合</h3><p>半透明水印走亮度反解，平坦暗背景由 MI-GAN 补全；水印区域外的像素保持原样。</p></div>
      <div class="card feature"><p class="eyebrow">即存即发</p><h3 style="margin-top:8px">保留关键要素</h3><p>帧率不变、音轨原样复制、高码率 H.264 编码。内置短视频 1080×1920 与 4K 预设。</p></div>
    </div>
  </div></section>
  ${isNative() ? '' : `<section class="section" style="padding-top:0"><div class="wrap">
    <div class="card" style="display:flex;flex-wrap:wrap;gap:20px;align-items:center;justify-content:space-between">
      <div><p class="eyebrow">安卓版</p><h3 style="margin-top:8px">Android 版 Pixelwash</h3><p style="margin:6px 0 0;max-width:560px">同样两大功能打包为手机应用，在本机处理视频，无需上传、无需注册账号。</p></div>
      <a class="btn primary pill" href="${REPO}/releases/latest">下载 APK</a>
    </div>
  </div></section>`}`;
}

function artRemove() {
  return `<svg width="220" height="120" viewBox="0 0 220 120" fill="none" aria-hidden="true">
    <rect x="1" y="1" width="218" height="118" rx="8" fill="var(--elevated)" stroke="var(--hairline)"/>
    <path d="M12 96 L60 52 L92 80 L130 40 L208 104" stroke="var(--hairline-strong)" stroke-width="2"/>
    <circle cx="170" cy="30" r="10" fill="var(--hairline)"/>
    <g opacity=".9"><rect x="150" y="80" width="54" height="26" rx="5" stroke="var(--mark-man)" stroke-width="2" stroke-dasharray="4 3"/>
    <path d="M168 93 l5-6 l5 6 l-5 6 z" fill="var(--mark-man)" opacity=".35"/></g></svg>`;
}
function artUpscale() {
  return `<svg width="220" height="120" viewBox="0 0 220 120" fill="none" aria-hidden="true">
    <rect x="1" y="1" width="218" height="118" rx="8" fill="var(--elevated)" stroke="var(--hairline)"/>
    <g fill="var(--hairline-strong)">${Array.from({ length: 16 }, (_, i) => `<rect x="${18 + (i % 4) * 12}" y="${28 + Math.floor(i / 4) * 12}" width="10" height="10" rx="1" opacity="${0.35 + ((i * 7) % 5) / 8}"/>`).join('')}</g>
    <path d="M88 60 h30 m-8 -8 l8 8 l-8 8" stroke="var(--ink)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="168" cy="60" r="30" stroke="var(--ink)" stroke-width="2"/><circle cx="168" cy="60" r="14" fill="var(--soft)" stroke="var(--hairline-strong)"/></svg>`;
}
