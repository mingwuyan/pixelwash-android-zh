// 画质增强工具：经典 Lanczos + CAS，或 AI 混合（Real-ESRGAN 与经典结果融合），全部在设备本地完成。
import { $, dropzone, metaLine, progress, compare, saveButtons, outName, isNative, keepAwake, unsupportedNote, fmtTime } from './common.js';
import { frameAt, convert } from '../lib/video.js';
import { PRESETS, targetSize, makeUpscaler, aiWorkSize } from '../lib/process.js';
import { AIUpscaler } from '../lib/ai.js';

export function renderUpscale(root) {
  const opts = Object.entries(PRESETS).map(([k, p]) => `<option value="${k}">${p.label}</option>`).join('');
  root.innerHTML = `
  <section class="page-head"><div class="wrap">
    <p class="eyebrow">工具二 · 画质增强</p>
    <h1>放大并锐化视频</h1>
    <p>默认采用经典算法：Lanczos 缩放配合自适应对比度锐化。若希望卡通和动画的眼睛、轮廓更清晰，可选择 AI 混合模式。</p>
  </div></section>
  <div class="wrap app">
    <div class="stack">
      <div class="card"><div id="drop"></div>${unsupportedNote()}<div id="meta" class="meta"></div></div>
      <div class="card" id="previewCard"><h2>预览</h2>
        <div class="viewer" id="viewer"><canvas id="cv" width="640" height="360"></canvas></div>
        <div class="row"><span class="hint">时间</span><input id="t" type="range" min="0" max="1" step="0.01" value="0" class="grow" disabled><span id="tl" class="hint">0.0 秒</span></div>
        <div class="row"><button id="test" disabled>预览当前帧</button><span class="hint" id="testSt">按当前设置处理单帧预览。</span></div>
      </div>
      <div class="card hidden" id="resultCard"><h2>结果</h2>
        <div class="center" id="cmp"></div>
        <div class="row"><span class="hint">对比时间点</span><input id="ct" type="range" min="0" max="1" step="0.01" value="0.5" class="grow"><span id="ctl" class="hint"></span></div>
        <div id="report" class="meta"></div>
        <div class="result-actions"><button class="primary" id="save">保存视频</button><button id="share" class="hidden">分享…</button></div>
        <div id="saved" class="hint" style="margin-top:8px" aria-live="polite"></div>
      </div>
    </div>
    <aside class="stack">
      <div class="card"><h2>输出设置</h2>
        <label class="f">尺寸<select id="preset">${opts}<option value="custom">自定义…</option></select></label>
        <div class="row hidden" id="customRow"><input id="cw" type="number" placeholder="宽度" min="16" max="7680"><span>×</span><input id="chh" type="number" placeholder="高度" min="16" max="7680"></div>
        <p class="hint" id="dims" style="margin-top:8px"></p>
        <label class="f" style="margin-top:16px">处理方式<div class="seg" id="method"><button data-v="classical" class="on">经典算法</button><button data-v="ai">AI 混合</button></div></label>
        <div id="classicalOpts">
          <label class="f">锐化强度 <b id="sv">0.45</b><input id="sharpen" type="range" min="0" max="1" step="0.05" value="0.45"></label>
          <label class="f">降噪强度 <b id="dv">0</b><input id="denoise" type="range" min="0" max="2" step="0.1" value="0"></label>
        </div>
        <div id="aiOpts" class="hidden">
          <label class="f">AI 占比 <b id="bv">50%</b><input id="blend" type="range" min="0.2" max="0.8" step="0.05" value="0.5"></label>
          <div class="note">Real-ESRGAN（动画视频模型）在你的 GPU 上运行，并与经典结果混合，使 3D 角色保留自然明暗。速度较慢：笔记本上每帧需数秒，手机上更久。建议先点「预览当前帧」试试。${isNative() ? '' : ' 首次运行会下载 AI 运行时（约 30 MB），仅此一次。'}</div>
        </div>
        <button class="primary block" id="go" style="margin-top:16px" disabled>开始增强</button>
        <div class="bar"><div></div></div><div class="status"></div>
      </div>
    </aside>
  </div>`;

  let v = null, method = 'classical', result = null, ai = null, frame = null;
  const cv = $('#cv'), prog = progress(root);

  dropzone($('#drop'), async vid => {
    v = vid; result = null;
    $('#meta').textContent = metaLine(v.info);
    $('#t').disabled = false; $('#t').max = Math.max(0, v.info.duration - 0.05); $('#t').value = Math.min(1, v.info.duration / 2);
    $('#go').disabled = false; $('#test').disabled = false; $('#resultCard').classList.add('hidden');
    // 合理默认值：竖屏视频 → 短视频 1080×1920，否则 16:9 4K
    $('#preset').value = v.info.height > v.info.width ? (v.info.height >= 1900 ? 'keep' : 'short_1080') : 'uhd_4k';
    dims(); await loadFrame();
  }, e => prog.error(e));

  function size() {
    const p = $('#preset').value;
    if (p === 'custom') { const w = +$('#cw').value, hh = +$('#chh').value; return w && hh ? targetSize(v.info.width, v.info.height, null, [w, hh]) : null; }
    return targetSize(v.info.width, v.info.height, p);
  }
  function dims() {
    $('#customRow').classList.toggle('hidden', $('#preset').value !== 'custom');
    if (!v) return;
    const s = size(); if (!s) { $('#dims').textContent = '请输入宽度和高度。'; return; }
    let t = `${v.info.width}×${v.info.height} → ${s[0]}×${s[1]}`;
    if (method === 'ai') { const [aw, ah] = aiWorkSize(v.info.width, v.info.height, s[0], s[1]); if (aw !== v.info.width) t += ` · AI 处理尺寸为 ${aw}×${ah}（源画面偏软：先缩小再由 AI ×4 重建）`; }
    $('#dims').textContent = t;
  }
  $('#preset').onchange = dims; $('#cw').oninput = dims; $('#chh').oninput = dims;
  $('#sharpen').oninput = () => $('#sv').textContent = $('#sharpen').value;
  $('#denoise').oninput = () => $('#dv').textContent = $('#denoise').value;
  $('#blend').oninput = () => $('#bv').textContent = Math.round($('#blend').value * 100) + '%';
  $('#method').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    method = b.dataset.v; $('#method').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    $('#classicalOpts').classList.toggle('hidden', method !== 'classical'); $('#aiOpts').classList.toggle('hidden', method !== 'ai');
    dims();
  };

  async function loadFrame() {
    const t = +$('#t').value; $('#tl').textContent = t.toFixed(1) + ' 秒';
    frame = await frameAt(v, t);
    if (frame) { cv.width = frame.width; cv.height = frame.height; cv.getContext('2d').drawImage(frame, 0, 0); }
  }
  let tt; $('#t').oninput = () => { $('#tl').textContent = (+$('#t').value).toFixed(1) + ' 秒'; clearTimeout(tt); tt = setTimeout(loadFrame, 120); };

  async function getAI() {
    if (!ai) {
      ai = await AIUpscaler.create(s => prog.start(s));
      prog.start('AI 模型已就绪（' + ai.backend + '）');   // 加载完成后替换「正在加载 AI 模型…」提示
    }
    return ai;
  }
  // 参数在开始处理时一次性读取，避免运行中拖动滑块导致报告与实际不一致
  function makeProc(s) {
    const opts = method === 'ai'
      ? { ai, blend: +$('#blend').value }
      : { sharpen: +$('#sharpen').value, denoise: +$('#denoise').value };
    return Object.assign(makeUpscaler(v.info.width, v.info.height, s[0], s[1], opts), { opts });
  }

  $('#test').onclick = async () => {
    const s = size(); if (!s || !frame) return;
    $('#test').disabled = true; $('#testSt').textContent = '处理中…';
    try {
      if (method === 'ai') await getAI();
      const t0 = performance.now();
      const up = makeProc(s);
      const out = await up.frame(frame);
      const dt = (performance.now() - t0) / 1000;
      cv.width = out.width; cv.height = out.height; cv.getContext('2d').drawImage(out, 0, 0);
      const est = dt * v.info.duration * v.info.fps;
      $('#testSt').textContent = `${s[0]}×${s[1]} 预览 · 单帧耗时 ${dt.toFixed(2)} 秒${method === 'ai' ? `（${ai.backend}）· 全片预计 ≈ ${fmtTime(est)}` : ''}`;
    } catch (e) { console.error(e); $('#testSt').textContent = '预览失败：' + e.message; }
    $('#test').disabled = false;
  };

  $('#go').onclick = async () => {
    const s = size(); if (!s) return;
    $('#go').disabled = true; $('#test').disabled = true;
    const lock = await keepAwake();
    try {
      if (method === 'ai') await getAI();
      const up = makeProc(s);
      const label = method === 'ai' ? 'AI 增强并编码' : '放大并编码';
      prog.start(label);
      const out = await convert(v, {
        outW: s[0], outH: s[1],
        process: async smp => up.frame(smp.toCanvasImageSource()),
        onProgress: p => prog.set(p, label),
      });
      result = { ...out, name: outName(v.info, method === 'ai' ? 'AI超分' : '超分', out.ext) }; resetSave();
      prog.done(`完成 · ${(out.blob.size / 1e6).toFixed(1)} MB`);
      $('#resultCard').classList.remove('hidden');
      const m = method === 'ai'
        ? `AI 混合：Real-ESRGAN ×4（${ai.backend}），处理尺寸 ${up.aiWork.join('×')}，与经典结果（平滑 + Lanczos + CAS 0.6）按 ${Math.round(up.opts.blend * 100)}% 混合`
        : `经典算法：Lanczos${up.opts.sharpen > 0 ? ' + CAS ' + up.opts.sharpen : ''}${up.opts.denoise > 0 ? ' + 降噪 ' + up.opts.denoise : ''}`;
      $('#report').innerHTML = `${s[0]}×${s[1]} · ${out.codec.toUpperCase()} · ${(out.bitrate / 1e6).toFixed(1)} Mbps · ${m}${up.layout.contain ? ' · 等比适配并以模糊背景填充留白' : ''}`;
      $('#ct').max = Math.max(0, v.info.duration - 0.05); $('#ct').value = +$('#t').value;
      await showCompare();
      $('#resultCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) { console.error(e); prog.error(e); }
    lock && lock.release && lock.release();
    $('#go').disabled = false; $('#test').disabled = false;
  };
  async function showCompare() { const t = +$('#ct').value; $('#ctl').textContent = t.toFixed(1) + ' 秒'; await compare($('#cmp'), v, result.blob, t); }
  let ct; $('#ct').oninput = () => { clearTimeout(ct); ct = setTimeout(showCompare, 150); };
  const resetSave = saveButtons($('#resultCard'), () => result && { blob: result.blob, name: result.name });
}
