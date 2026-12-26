// 蒙版工作台：定位点、自动识别、全屏绘图、蒙版库复用、分段断点续处理 + MI-GAN LiteRT 推理。
import { $, dropzone, metaLine, progress, compare, saveButtons, outName, keepAwake, unsupportedNote, saveBlob, esc, toast, MODE_NAME } from './common.js';
import { frameAt, openVideo } from '../lib/video.js';
import { LiteRtMigan } from '../lib/migan-litert.js';
import { makeMask, toKeep, dilate, overlayCanvas, decodeMaskImage, frameToPngBlob, stats } from '../lib/mask.js';
import { detectWatermark } from '../lib/detect.js';
import { saveMask, remapMask, recallId, rememberId, maskHash, listMasks } from '../lib/masks-lib.js';
import { createJob, resumeJob, listJobs, taskKey } from '../lib/jobs.js';
import { createStabilizer } from '../lib/temporal.js';
import { createFusion } from '../lib/fusion.js';
import { openMasksDialog } from './masks.js';
import { openJobsDialog } from './jobs.js';
import { openDrawEditor } from './draw.js';

const MARK_KEY = 'pixelwash.marks.v1';

function loadMarks(key) {
  try { return JSON.parse(localStorage.getItem(MARK_KEY) || '{}')[key] || []; }
  catch { return []; }
}
function saveMarks(key, marks) {
  try {
    const all = JSON.parse(localStorage.getItem(MARK_KEY) || '{}');
    all[key] = marks;
    const names = Object.keys(all);
    if (names.length > 10) delete all[names[0]];
    localStorage.setItem(MARK_KEY, JSON.stringify(all));
  } catch { /* 忽略 */ }
}

export function renderAi(root) {
  root.innerHTML = `
  <section class="page-head"><div class="wrap">
    <p class="eyebrow">AI去水印 · 蒙版工作台</p>
    <h1>自动抠水印，也能亲手精修</h1>
    <p>在时间轴打定位点记住最清晰的水印画面，自动识别或进入绘图界面放大涂抹；蒙版可保存复用，长视频分段落盘、中断可续跑。</p>
  </div></section>
  <div class="wrap app">
    <div class="stack">
      <div class="card hidden" id="pendingCard"></div>
      <div class="card"><div id="drop"></div>${unsupportedNote()}<div id="meta" class="meta"></div></div>
      <div class="card" id="previewCard"><h2>画面与蒙版</h2>
        <div class="viewer draw" id="viewer"><canvas id="cv" width="640" height="360"></canvas></div>
        <div class="row"><span class="hint">时间</span>
          <div class="timeline" id="timeline"><input id="t" type="range" min="0" max="1" step="0.01" value="0" class="grow" disabled><div id="marks" class="marks"></div></div>
          <span id="tl" class="hint">0.0 秒</span>
        </div>
        <div class="row tools-row">
          <button id="addMark" disabled>＋ 定位</button><button id="delMark" disabled>删除最近定位</button><button id="clearMarks" disabled>清空定位</button>
        </div>
        <p class="hint" id="markHint">点「＋ 定位」在当前时间打圆点；点圆点立即跳转，长按圆点删除。</p>
        <div class="row tools-row">
          <button id="autoDetect" class="primary" disabled>自动识别水印</button>
          <button id="openDraw" disabled>进入绘图</button>
        </div>
        <div class="row detect-params">
          <label class="f">梯度阈值 <input id="magT" type="range" min="3" max="30" value="10"><span id="magTL">10</span></label>
          <label class="f">相干阈值 <input id="cohT" type="range" min="0.4" max="0.95" step="0.01" value="0.68"><span id="cohTL">0.68</span></label>
          <label class="check"><input id="bandOnly" type="checkbox"> 仅外围边带</label>
        </div>
        <div class="row tools-row">
          <button id="exportFrame" disabled>导出当前帧</button>
          <button id="importMask" disabled>导入蒙版 PNG</button>
          <input id="maskFile" type="file" accept="image/*" class="hidden">
          <button id="saveMask" disabled>保存蒙版</button>
          <button id="openMasks">蒙版库</button>
          <button id="clearMask" disabled>清空蒙版</button>
          <button id="undoMask" disabled>撤销蒙版</button>
        </div>
        <div class="row detect-params">
          <label class="f">套用映射 <select id="mapMode"><option value="contain">等比居中</option><option value="fill">拉伸铺满</option></select></label>
        </div>
        <p class="hint" id="maskInfo" style="margin-top:8px">红色高亮为待修复区域。</p>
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
      <div class="card"><h2>推理模型</h2>
        <p class="hint">内置 MI-GAN LiteRT fp16（16.3 MB）：直接调用安卓 GPU，不依赖系统 WebView，全部在本机完成。</p>
        <p class="hint" style="margin-top:8px">默认「分区融合」＝统一斜率亮度反解（保人物发丝细节）与 MI-GAN（补平坦暗背景）按纹理分区混合；红色高亮区域外的像素保持原样。</p>
      </div>
      <div class="card"><h2>分段处理（支持中断续跑）</h2>
        <label class="f">处理模式<select id="mode">
          <option value="fusion" selected>分区融合（推荐 · 反解 + AI）</option>
          <option value="inverse">只用反解（最保细节 · 可能留水印）</option>
          <option value="ai">纯 AI 修复（MI-GAN）</option>
        </select></label>
        <p class="hint" id="modeHint" style="margin-top:8px">分区融合：按字符整体分配——平坦背景交 AI、复杂纹理交反解，定时自适应复核。</p>
        <label class="f" style="margin-top:8px">蒙版外扩 <input id="expand" type="range" min="0" max="5" step="1" value="0"><span id="expandL">0 px</span></label>
        <p class="hint" style="margin-top:4px">默认 0 px，严格只修你涂到的像素；需要覆盖半透明水印边缘时再按需外扩，红区会同步扩大。</p>
        <label class="f" style="margin-top:8px">每段时长<select id="segSec"><option value="5">5 秒</option><option value="10" selected>10 秒</option><option value="15">15 秒</option><option value="30">30 秒</option></select></label>
        <label class="check" id="stabilizeRow" style="margin-top:8px;display:none"><input id="stabilize" type="checkbox" checked> 时序稳定（减少帧间闪烁与波动，几乎不增加耗时）</label>
        <p class="hint" style="margin-top:8px">每处理完一段立即写入本机并记录进度；中断或退出后可在「处理记录」里继续，已完成段不会重算。</p>
        <div class="row"><button class="primary grow" id="go" disabled>开始分段处理</button><button id="pause" disabled>暂停</button></div>
        <div class="bar"><div></div></div><div class="status"></div>
        <div id="stat" class="meta" style="margin-top:8px"></div>
        <div class="row"><button id="openJobs" class="grow">处理记录 / 继续任务</button></div>
        <div class="note">请仅去除你拥有版权或已获授权视频中的水印。若平台要求保留「AI 生成」或「内容经过修改」标识，发布时请予以保留。</div>
      </div>
    </aside>
  </div>`;

  let v = null, mask = null, baseMask = null, keep = null, frame = null, result = null, busy = false, expandPx = 0;

  // 显式释放解码器与文件流：安卓 WebView 不会及时回收 Input/CanvasSink，
  // 反复导入视频或重试任务会累积 MediaCodec 实例与失效的 File 句柄。
  function releaseDecoder(obj) {
    if (!obj) return;
    if (obj.input) { try { obj.input.dispose(); } catch { /* 已释放 */ } }
    obj.input = null; obj.track = null; obj.sink = null;
  }
  // 预览解码器按需恢复：不在失败后立刻重开，避免与下一次处理竞争同一视频文件。
  async function ensurePreview() {
    if (v && v.file && !v.sink) {
      try { Object.assign(v, await openVideo(v.file)); }
      catch (e) { console.warn('恢复预览解码器失败', e); }
    }
  }
  let marks = [], markKey = '', prevMask = null, pauseCtrl = null;
  const cv = $('#cv'), ctx = cv.getContext('2d'), prog = progress(root);
  const ALL_TOOLS = ['addMark', 'delMark', 'clearMarks', 'autoDetect', 'openDraw', 'exportFrame',
    'importMask', 'saveMask', 'clearMask', 'undoMask', 'go', 'segSec', 'mode'];

  function syncModeUi() {
    const m = $('#mode').value;
    $('#stabilizeRow').style.display = m === 'ai' ? '' : 'none';
    $('#modeHint').textContent = m === 'fusion'
      ? '分区融合：按字符整体分配——周围平坦的数字/字母交 MI-GAN 完整重画，压在人物/复杂纹理上的交亮度反解；每 0.2 秒自适应复核一次，场景变化只整字切换，不闪。'
      : m === 'inverse'
        ? '只用反解：不调用 AI，按统一斜率还原被半透明水印遮挡的亮度与色度，最大程度保留细节、速度最快，但水印痕迹可能残留。'
        : '纯 AI 修复：逐帧 MI-GAN 重画，可开启时序稳定压掉帧间抖动；平坦暗背景最干净，但纹理细节略柔。';
  }
  $('#mode').onchange = syncModeUi;
  // 安卓 WebView 重载页面时可能恢复上次的表单选择，这里强制回到默认「分区融合」
  $('#mode').value = 'fusion';
  syncModeUi();

  function setButtons(on) {
    for (const id of ALL_TOOLS) $('#' + id).disabled = !on;
    $('#t').disabled = !on;
    $('#undoMask').disabled = !prevMask;
    $('#pause').disabled = !pauseCtrl;
  }

  async function showPending() {
    const jobs = await listJobs(), pending = jobs.filter(j => j.status !== 'done');
    const card = $('#pendingCard');
    if (!pending.length) { card.classList.add('hidden'); return; }
    const j = pending[0];
    card.classList.remove('hidden');
    card.innerHTML = `<h2>未完成的处理任务</h2>
      <p><b>${esc(j.source.name)}</b> · 模式：${esc(MODE_NAME[j.mode] || j.mode || '纯 AI 修复')} · 已处理 ${j.done.length}/${j.totalSegments} 段（${Math.round(j.done.length / j.totalSegments * 100)}%）· 已保存约 ${(j.bytes / 1e6).toFixed(1)} MB</p>
      <button id="resumePending" class="primary">查看记录并继续</button>`;
    $('#resumePending').onclick = () => openJobsDialog({ onResume: job => resumePrompt(job) });
  }

  function renderMarks() {
    const box = $('#marks'); box.innerHTML = '';
    if (!v) return;
    for (const t of marks) {
      const dot = document.createElement('button');
      dot.className = 'mark-dot'; dot.type = 'button';
      dot.style.left = (Math.max(0, Math.min(1, t / v.info.duration)) * 100) + '%';
      dot.title = `${t.toFixed(1)} 秒（点按跳转，长按删除）`;
      let timer = null, long = false;
      const start = () => { long = false; timer = setTimeout(() => { long = true; marks = marks.filter(x => x !== t); commitMarks(); }, 550); };
      const end = () => clearTimeout(timer);
      dot.addEventListener('pointerdown', start);
      dot.addEventListener('pointerup', end);
      dot.addEventListener('pointerleave', end);
      dot.addEventListener('click', e => { e.stopPropagation(); if (long) return; $('#t').value = t; loadFrame(); });
      box.appendChild(dot);
    }
  }
  function commitMarks() {
    marks = [...new Set(marks.map(t => Math.round(t * 10) / 10))].sort((a, b) => a - b).slice(0, 20);
    saveMarks(markKey, marks); renderMarks();
    $('#delMark').disabled = !marks.length; $('#clearMarks').disabled = !marks.length;
  }

  function applyMask(m, text) {
    if (baseMask) prevMask = baseMask.slice();
    const W = v.info.width, H = v.info.height;
    baseMask = m.slice();
    mask = dilate(baseMask, W, H, expandPx);
    keep = toKeep(mask);
    const s = stats(mask, W, H);
    $('#maskInfo').textContent = `${text || '当前蒙版'} · 覆盖率 ${(s.coverage * 100).toFixed(1)}% · ${s.components} 个连通区域`
      + (expandPx ? ` · 已外扩 ${expandPx} px` : '');
    draw();
  }
  $('#expand').oninput = e => {
    expandPx = +e.target.value;
    $('#expandL').textContent = expandPx + ' px';
    if (v && baseMask) applyMask(baseMask, `蒙版外扩 ${expandPx} px`);
  };
  function draw() {
    if (!frame || !mask) return;
    const W = v.info.width, H = v.info.height;
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(overlayCanvas(frame, mask, W, H), 0, 0);
  }

  dropzone($('#drop'), async vid => {
    releaseDecoder(v);
    v = vid; result = null; prevMask = null; baseMask = null;
    markKey = `${v.info.name}|${v.info.duration.toFixed(1)}|${v.info.width}x${v.info.height}`;
    marks = loadMarks(markKey);
    $('#meta').textContent = metaLine(v.info);
    $('#t').max = Math.max(0, v.info.duration - 0.05); $('#t').value = Math.min(1, v.info.duration / 2);
    $('#resultCard').classList.add('hidden'); $('#stat').textContent = '';
    applyMask(makeMask(v.info.width, v.info.height), '请自动识别水印或进入绘图涂抹');
    setButtons(true); commitMarks();
    await loadFrame();
    const rid = recallId(v.info);
    if (rid) {
      const r = (await listMasks()).find(x => x.id === rid);
      if (r) {
        try { applyMask(await remapMask(r, v.info.width, v.info.height, $('#mapMode').value), `已自动套用蒙版「${r.name}」`); }
        catch { /* 忽略损坏的蒙版 */ }
      }
    }
  }, e => prog.error(e));

  async function loadFrame() {
    if (!v) return;
    if (!v.sink) await ensurePreview();
    const t = +$('#t').value; $('#tl').textContent = t.toFixed(1) + ' 秒';
    frame = await frameAt(v, t);
    if (frame) draw();
  }
  let tt; $('#t').oninput = () => { $('#tl').textContent = (+$('#t').value).toFixed(1) + ' 秒'; clearTimeout(tt); tt = setTimeout(loadFrame, 120); };

  $('#addMark').onclick = () => { if (!v) return; marks.push(+$('#t').value); commitMarks(); };
  $('#delMark').onclick = () => { if (marks.length) { marks.pop(); commitMarks(); } };
  $('#clearMarks').onclick = () => { marks = []; commitMarks(); };
  $('#magT').oninput = e => { $('#magTL').textContent = e.target.value; };
  $('#cohT').oninput = e => { $('#cohTL').textContent = (+e.target.value).toFixed(2); };

  $('#autoDetect').onclick = async () => {
    if (!v || busy) return;
    busy = true; setButtons(false);
    try {
      const r = await detectWatermark(v, {
        onProgress: s => prog.start(s), times: marks,
        magThreshold: +$('#magT').value, cohThreshold: +$('#cohT').value,
        bandOnly: $('#bandOnly').checked,
      });
      applyMask(r.mask, `自动识别（${r.framesUsed} 帧，${r.elapsed.toFixed(1)} 秒）`);
      prog.done(`识别完成 · 覆盖率 ${(r.coverage * 100).toFixed(1)}%`);
    } catch (e) { console.error(e); prog.error(e); }
    busy = false; setButtons(true);
  };

  $('#openDraw').onclick = () => {
    if (!v || !frame || !mask) return;
    openDrawEditor({ frame, mask, onApply: m => applyMask(m, '绘图精修'), onCancel: () => {} });
  };
  $('#clearMask').onclick = () => applyMask(makeMask(v.info.width, v.info.height), '已清空蒙版');
  $('#undoMask').onclick = () => { if (prevMask) { const cur = mask.slice(); applyMask(prevMask, '已撤销上一步'); prevMask = cur; } };

  $('#exportFrame').onclick = async () => {
    if (!v) return;
    try {
      if (!v.sink) await ensurePreview();
      const f = await frameAt(v, +$('#t').value);
      const blob = await frameToPngBlob(f);
      prog.done(await saveBlob(blob, outName(v.info, `帧_${(+$('#t').value).toFixed(1)}s`, 'png')));
    } catch (e) { console.error(e); prog.error(e); }
  };
  $('#importMask').onclick = () => $('#maskFile').click();
  $('#maskFile').onchange = async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f || !v) return;
    try {
      const r = await decodeMaskImage(f, v.info.width, v.info.height, 'auto');
      applyMask(r.mask, r.mode === 'alpha' ? '已导入透明 PNG（有像素即全像素）' : '已导入灰度蒙版');
      prog.done('蒙版已导入');
    } catch (err) { console.error(err); prog.error(err); }
  };

  $('#saveMask').onclick = async () => {
    if (!v || !mask) return;
    const name = prompt('给这个蒙版起个名字：', v.info.name.replace(/\.[^.]+$/, '') + '_蒙版');
    if (!name || !name.trim()) return;
    try {
      const rec = await saveMask({ name, mask, W: v.info.width, H: v.info.height, sourceName: v.info.name });
      rememberId(v.info, rec.id);
      prog.done(`蒙版已保存：${rec.name}`);
    } catch (e) { console.error(e); prog.error(e); }
  };
  $('#openMasks').onclick = () => openMasksDialog({
    onApply: async rec => {
      if (!v) { alert('请先导入视频，再套用蒙版。'); return; }
      const mapped = await remapMask(rec, v.info.width, v.info.height, $('#mapMode').value);
      applyMask(mapped, `已套用蒙版「${rec.name}」`);
      rememberId(v.info, rec.id);
      prog.done(`已套用「${rec.name}」`);
    },
  });

  async function runJob(existing = null) {
    if (!v || busy) return;
    const selected = $('#mode').value;
    const mode = existing ? (existing.mode || 'ai') : selected;
    if (existing && selected !== mode) {
      alert(`该处理记录是「${MODE_NAME[mode] || mode}」模式，续跑会沿用原模式，不能切换。\n若要改用「${MODE_NAME[selected] || selected}」，请关闭记录弹窗后直接点「开始分段处理」新建任务。`);
    }
    if (existing && existing.fingerprint !== taskKey(v, maskHash(keep), mode, existing.expand || 0)) {
      alert('当前视频、蒙版或处理模式与该任务记录不一致。请重新选择原视频并恢复相同蒙版，或另建新任务。');
      return;
    }
    // 让下拉框与提示文字始终反映本次实际执行的模式
    $('#mode').value = mode;
    syncModeUi();
    toast(`本次处理模式：${MODE_NAME[mode] || mode}`, 'info', { ms: 3200 });
    busy = true; pauseCtrl = new AbortController(); setButtons(false);
    const lock = await keepAwake();
    const t0 = performance.now();
    let migan = null, phase = mode === 'inverse' ? '校准反解参数' : '模型初始化';
    try {
      if (mode !== 'inverse') migan = await LiteRtMigan.create(s => prog.start(s));
      phase = (mode === 'fusion' || mode === 'inverse') ? '校准反解参数' : '创建处理任务';
      const fusion = (mode === 'fusion' || mode === 'inverse')
        ? await createFusion(v, keep, s => prog.start(s)) : null;
      if (fusion) fusion.onlyInverse = mode === 'inverse';
      const segmentSec = existing ? existing.segmentSec : +$('#segSec').value;
      const stabilizer = mode === 'ai' && $('#stabilize').checked ? createStabilizer(keep, v.info.width, v.info.height) : null;
      const onProgress = info => {
        if (info.phase === 'merge') { prog.start(info.message); return; }
        const j = info.job, done = j.done.length, total = j.totalSegments, dur = j.source.duration;
        const processed = Math.max(0, Math.min(dur, info.processed !== undefined ? info.processed : done * j.segmentSec));
        const elapsed = (performance.now() - t0) / 1000;
        const rate = processed > 0.2 ? elapsed / processed : NaN;
        const eta = isFinite(rate) ? (dur - processed) * rate : NaN;
        prog.set(processed / dur, `已处理 ${processed.toFixed(1)} / ${dur.toFixed(1)} 秒 · 第 ${info.segment + 1}/${total} 段`);
        const t = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
        $('#stat').innerHTML = `已处理 <b>${processed.toFixed(1)} / ${dur.toFixed(1)} 秒</b>（${(100 * processed / dur).toFixed(0)}%） · 当前第 ${info.segment + 1}/${total} 段<br>`
          + `已落盘 <b>${done}/${total} 段</b>（约 ${(j.bytes / 1e6).toFixed(1)} MB）· 上次保存 ${t}`
          + (isFinite(eta) ? ` · 预计剩余 ${fmtEta(eta)}` : '')
          + `<br><span class="hint"><b>模式：${MODE_NAME[mode]}</b> · 外扩 ${expandPx} px · 后端：${mode === 'inverse' ? '无模型（纯反解）' : migan.backend === 'litert-gpu' ? '原生 GPU' : '原生 CPU'} · MI-GAN：${migan ? `${migan.frames} 帧 / ${Math.round(migan.ms)} ms` : '未加载'} · 时序稳定：${stabilizer ? '开' : '关'} · 可随时暂停，中断后可续跑</span>`;
      };
      // 处理阶段释放常驻预览解码器：安卓 WebView 上同时持有两个 Input 读同一 Blob，
      // 长视频容易触发读取失败（network error）。结束后仅在需要预览时按需恢复。
      releaseDecoder(v);
      phase = '分段处理与合并';
      const res = existing
        ? await resumeJob(existing, v, keep, { migan, stabilizer, fusion, mode, expand: expandPx, onProgress, pauseSignal: pauseCtrl.signal })
        : await createJob(v, keep, { segmentSec, migan, stabilizer, fusion, mode, expand: expandPx, onProgress, pauseSignal: pauseCtrl.signal });
      phase = '显示处理结果';
      if (res.paused) {
        const j = res.job;
        prog.done(`已暂停 · 已保存 ${j.done.length}/${j.totalSegments} 段`);
        $('#stat').innerHTML += `<br><span class="hint">进度已记录，点「处理记录」可继续。</span>`;
      } else {
        const elapsed = (performance.now() - t0) / 1000;
        result = { ...res, name: outName(v.info, 'AI去水印', res.job.ext) }; resetSave();
        prog.done(`完成 · ${(res.blob.size / 1e6).toFixed(1)} MB · 用时 ${elapsed.toFixed(0)} 秒`);
        const jf = res.job;
        const sigs = jf.tailSigs || [];
        let tailDup = 0;
        for (let i = 1; i < sigs.length; i++) if (sigs[i] === sigs[i - 1]) tailDup++;
        $('#stat').innerHTML += `<br><span class="hint">帧数核对：读入 ${jf.inFrames || '?'} → 处理 ${jf.outFrames || '?'} → 合并 ${jf.mergedFrames || '?'} 帧 · 视频轨 ${(jf.source.duration || 0).toFixed(3)} 秒（末帧 ${(jf.source.lastFrameTs ?? 0).toFixed(3)}）· ${jf.padFallback ? '尾部补帧降级（按原片末帧处理）' : '尾部补帧 +30 帧（已裁掉）'} · 解码重复 ${jf.dupFrames ?? '?'} 帧（末 8 帧中 ${tailDup}）· 分段缓存已保留在「处理记录」中，可在那里删除。</span>`;
        $('#resultCard').classList.remove('hidden');
        $('#ct').max = Math.max(0, v.info.duration - 0.05); $('#ct').value = +$('#t').value;
        await ensurePreview();
        await showCompare();
        $('#resultCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      await showPending();
    } catch (e) {
      console.error('处理失败（' + phase + '）', e);
      const msg = e && (e.message || String(e)) || '未知错误';
      prog.error(new Error(`处理失败（阶段：${phase}）：${msg}`));
      if (/network/i.test(msg)) {
        toast('视频文件句柄可能已失效：请重新选择一次原视频后再处理', 'error', { ms: 6000 });
      }
      // 失败后立即释放残留解码器，不重开预览；拖动时间轴时会按需恢复
      releaseDecoder(v);
    }
    migan && migan.dispose();
    lock && lock.release && lock.release();
    pauseCtrl = null; busy = false; setButtons(true);
  }
  function fmtEta(s) { return s < 60 ? Math.round(s) + ' 秒' : Math.floor(s / 60) + ' 分 ' + String(Math.round(s % 60)).padStart(2, '0') + ' 秒'; }

  $('#go').onclick = () => runJob(null);
  $('#pause').onclick = () => { if (pauseCtrl) { pauseCtrl.abort(); $('#pause').disabled = true; prog.start('正在保存当前进度…'); } };
  $('#openJobs').onclick = () => openJobsDialog({
    onResume: job => resumePrompt(job),
    onDelete: () => showPending(),
  });
  async function resumePrompt(job) {
    if (v && v.info.name === job.source.name && Math.abs(v.info.duration - job.source.duration) < 0.2) {
      runJob(job);
    } else {
      alert('请重新选择原视频「' + job.source.name + '」，再点「处理记录 → 继续处理」以恢复进度。');
      $('#drop').click();
    }
  }

  async function showCompare() { const t = +$('#ct').value; $('#ctl').textContent = t.toFixed(1) + ' 秒'; await compare($('#cmp'), v, result.blob, t); }
  let ct; $('#ct').oninput = () => { clearTimeout(ct); ct = setTimeout(showCompare, 150); };
  const resetSave = saveButtons($('#resultCard'), () => result && { blob: result.blob, name: result.name });
  showPending();
}
