// 去水印工具：自动查找或手动框选水印、测算水印参数、重新编码并去除。
import { $, h, esc, dropzone, metaLine, progress, show, compare, saveButtons, outName, keepAwake, unsupportedNote } from './common.js';
import { frameAt, convert } from '../lib/video.js';
import { suggest, fitMark, inpaintAll } from '../lib/fit.js';
import { makeRemover } from '../lib/process.js';

const COL = { saved: 'var(--mark-known)', sug: 'var(--mark-sug)', man: 'var(--mark-man)' };
const HEX = { saved: '#0070f3', sug: '#f5a623', man: '#7928ca' };
const LS = 'pixelwash.marks';
const savedMarks = () => { try { return JSON.parse(localStorage.getItem(LS) || '[]'); } catch { return []; } };
const storeMarks = m => { try { localStorage.setItem(LS, JSON.stringify(m)); } catch { /* 存储不可用 */ } };

export function renderRemove(root) {
  root.innerHTML = `
  <section class="page-head"><div class="wrap">
    <p class="eyebrow">工具一 · 水印去除</p>
    <h1>去除视频中的水印或 Logo</h1>
    <p>框选一次即可。Pixelwash 会测算水印在整段视频中的透明度并还原被遮挡的原始画面；不透明 Logo 则根据周围内容补全。</p>
  </div></section>
  <div class="wrap app">
    <div class="stack">
      <div class="card"><div id="drop"></div>${unsupportedNote()}<div id="meta" class="meta"></div></div>
      <div class="card" id="previewCard"><h2>预览</h2>
        <div class="viewer draw" id="viewer"><canvas id="cv" width="640" height="360"></canvas></div>
        <div class="row"><span class="hint">时间</span><input id="t" type="range" min="0" max="1" step="0.01" value="0" class="grow" disabled><span id="tl" class="hint">0.0 秒</span></div>
        <div class="legend"><span><i class="dot" style="background:${COL.sug}"></i>自动建议</span><span><i class="dot" style="background:${COL.man}"></i>手动框选</span><span><i class="dot" style="background:${COL.saved}"></i>已保存水印</span><span class="hint">在画面上拖动框选水印 · 点击方框可启用/停用</span></div>
      </div>
      <div class="card hidden" id="resultCard"><h2>结果</h2>
        <div class="center" id="cmp"></div>
        <div class="row"><span class="hint">对比时间点</span><input id="ct" type="range" min="0" max="1" step="0.01" value="0.5" class="grow"><span id="ctl" class="hint"></span></div>
        <div id="report" class="meta"></div>
        <div class="result-actions"><button class="primary" id="save">保存视频</button><button id="share" class="hidden">分享…</button>
          <input id="markName" type="text" placeholder="为这个水印命名以便下次复用（可选）" style="flex:1;min-width:180px"><button id="remember">记住水印</button></div>
        <div id="saved" class="hint" style="margin-top:8px" aria-live="polite"></div>
      </div>
    </div>
    <aside class="stack">
      <div class="card"><h2>水印选区</h2>
        <div class="row" style="margin-top:0"><button id="find" disabled>查找水印</button><span id="findSt" class="hint"></span></div>
        <ul class="list" id="boxes" style="margin-top:12px"></ul>
        <p class="hint" id="noBoxes">先打开一个视频，再让 Pixelwash 自动查找水印，或手动拖出选区。</p>
      </div>
      <div class="card"><h2>开始去除</h2>
        <label class="f">处理方式<div class="seg" id="method"><button data-v="auto" class="on">自动反解</button><button data-v="fill">填充不透明 Logo</button></div></label>
        <p class="hint" id="methodHint" style="margin-top:8px">自动反解会测算半透明水印并还原底层画面；若水印为不透明，则按周围内容补全。</p>
        <button class="primary block" id="go" style="margin-top:16px" disabled>去除水印</button>
        <div class="bar"><div></div></div><div class="status"></div>
        <div class="note">请仅去除你拥有版权或已获授权视频中的水印。若平台要求保留「AI 生成」或「内容经过修改」标识，发布时请予以保留。</div>
      </div>
    </aside>
  </div>`;

  let v = null, boxes = [], drag = null, method = 'auto', result = null, busy = false;
  const cv = $('#cv'), ctx = cv.getContext('2d'), prog = progress(root);
  let frame = null;

  dropzone($('#drop'), async vid => {
    v = vid; boxes = []; result = null;
    $('#meta').textContent = metaLine(v.info);
    $('#t').disabled = false; $('#t').max = Math.max(0, v.info.duration - 0.05); $('#t').value = Math.min(1, v.info.duration / 2);
    $('#find').disabled = false; $('#go').disabled = false; $('#resultCard').classList.add('hidden');
    for (const m of savedMarks()) if (m.w === v.info.width && m.h === v.info.height) boxes.push({ box: m.box, type: 'saved', on: true, name: m.name });
    renderList(); await loadFrame(); find();
  }, e => prog.error(e));

  async function loadFrame() {
    if (!v) return;
    const t = +$('#t').value; $('#tl').textContent = t.toFixed(1) + ' 秒';
    frame = await frameAt(v, t);
    if (frame) { cv.width = frame.width; cv.height = frame.height; draw(); }
  }
  let tt; $('#t').oninput = () => { $('#tl').textContent = (+$('#t').value).toFixed(1) + ' 秒'; clearTimeout(tt); tt = setTimeout(loadFrame, 120); };

  async function find() {
    if (!v || busy) return;
    $('#find').disabled = true; $('#findSt').textContent = '正在扫描画面…';
    try {
      const c = await suggest(v, { onProgress: p => $('#findSt').textContent = `正在扫描画面… ${Math.round(p * 100)}%` });
      boxes = boxes.filter(b => b.type !== 'sug');
      for (const s of c) boxes.push({ box: s.box, type: 'sug', on: false, conf: s.confidence });
      $('#findSt').textContent = c.length ? `发现 ${c.length} 处疑似水印：请勾选正确的选区` : '未发现明显水印：请手动拖出选区';
    } catch (e) { $('#findSt').textContent = '扫描失败：' + e.message; }
    $('#find').disabled = false; renderList(); draw();
  }
  $('#find').onclick = find;

  function renderList() {
    const ul = $('#boxes'); ul.innerHTML = '';
    $('#noBoxes').classList.toggle('hidden', boxes.length > 0);
    boxes.forEach((b, i) => {
      const name = b.type === 'saved' ? '已保存：' + esc(b.name) : b.type === 'sug' ? '自动建议' : '手动框选';
      const li = h(`<li><input type="checkbox" ${b.on ? 'checked' : ''} aria-label="启用此选区"><i class="dot" style="background:${COL[b.type]}"></i>
        <span class="grow">${name}<small>${b.box.join(', ')}${b.conf != null ? ' · 置信度 ' + Math.round(b.conf * 100) + '%' : ''}</small></span>
        <button class="x" aria-label="${b.type === 'saved' ? '删除此已保存水印' : '移除选区'}" title="${b.type === 'saved' ? '删除此已保存水印' : '移除'}">✕</button></li>`);
      $('input', li).onchange = e => { b.on = e.target.checked; draw(); };
      $('.x', li).onclick = () => {
        // 已保存水印将从本地存储中彻底删除，而不仅是本视频隐藏
        if (b.type === 'saved') storeMarks(savedMarks().filter(m => !(m.name === b.name && m.w === v.info.width && m.h === v.info.height && String(m.box) === String(b.box))));
        boxes.splice(i, 1); renderList(); draw();
      };
      ul.appendChild(li);
    });
  }

  function draw() {
    if (!frame) return;
    ctx.drawImage(frame, 0, 0);
    const lw = Math.max(2, cv.width / 360);
    for (const b of boxes) {
      const [x, y, w, hh] = b.box;
      ctx.lineWidth = lw; ctx.strokeStyle = HEX[b.type]; ctx.setLineDash(b.on ? [] : [lw * 3, lw * 3]);
      ctx.strokeRect(x, y, w, hh);
      if (b.on) { ctx.fillStyle = HEX[b.type] + '33'; ctx.fillRect(x, y, w, hh); }
    }
    ctx.setLineDash([]);
    if (drag && drag.moved) { ctx.strokeStyle = HEX.man; ctx.lineWidth = lw; ctx.strokeRect(...rect(drag)); }
  }
  const toSrc = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
  const rect = d => [Math.min(d.x0, d.x1), Math.min(d.y0, d.y1), Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0)];
  cv.addEventListener('pointerdown', e => { if (!v) return; cv.setPointerCapture(e.pointerId); const [x, y] = toSrc(e); drag = { x0: x, y0: y, x1: x, y1: y, moved: false }; });
  cv.addEventListener('pointermove', e => { if (!drag) return; const [x, y] = toSrc(e); drag.x1 = x; drag.y1 = y; drag.moved = Math.hypot(drag.x1 - drag.x0, drag.y1 - drag.y0) > 6; draw(); });
  cv.addEventListener('pointerup', () => {
    if (!drag) return; const d = drag; drag = null;
    if (d.moved) { const [x, y, w, hh] = rect(d).map(Math.round); if (w >= 6 && hh >= 6) boxes.push({ box: [x, y, w, hh], type: 'man', on: true }); }
    else { const hit = boxes.slice().reverse().find(b => d.x0 >= b.box[0] && d.x0 <= b.box[0] + b.box[2] && d.y0 >= b.box[1] && d.y0 <= b.box[1] + b.box[3]); if (hit) hit.on = !hit.on; }
    renderList(); draw();
  });

  $('#method').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    method = b.dataset.v; $('#method').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    $('#methodHint').textContent = method === 'auto'
      ? '自动反解会测算半透明水印并还原底层画面；若水印为不透明，则按周围内容补全。'
      : '按周围内容填满每个选区。适合不透明实心 Logo；框选请尽量贴合水印边界。';
  };

  $('#go').onclick = async () => {
    const on = boxes.filter(b => b.on);
    if (!on.length) { prog.error(new Error('请先勾选建议选区，或在画面上拖出水印框。')); return; }
    busy = true; $('#go').disabled = true; $('#find').disabled = true;
    const lock = await keepAwake();
    try {
      const fits = [];
      for (let i = 0; i < on.length; i++) {
        if (method === 'fill') { fits.push(inpaintAll(on[i].box)); continue; }
        prog.start(`正在测算第 ${i + 1} / ${on.length} 个水印`);
        fits.push(await fitMark(v, on[i].box, { onProgress: p => prog.set(p, `正在测算第 ${i + 1} / ${on.length} 个水印`) }));
      }
      const W = v.info.width, H = v.info.height;
      const rm = makeRemover(W, H, fits);
      prog.start('正在去除并编码');
      const out = await convert(v, {
        outW: W, outH: H,
        process: s => { const img = s.toCanvasImageSource(); return rm.frame(img); },
        onProgress: p => prog.set(p, '正在去除并编码'),
      });
      result = { ...out, fits, name: outName(v.info, '去水印', out.ext) }; resetSave();
      prog.done(`完成 · ${(out.blob.size / 1e6).toFixed(1)} MB`);
      $('#resultCard').classList.remove('hidden');
      $('#report').innerHTML = fits.map((f, i) => `水印 ${i + 1}：${f.mode === 'unblend' ? `半透明，已还原（残留 ${f.after} 色阶，处理前 ${f.before}）` : f.mode === 'inpaint' ? '不透明，已按周围内容补全' : '该选区内未检测到可测算水印'}`).join('<br>')
        + `<br>${W}×${H} · ${out.codec.toUpperCase()} · ${(out.bitrate / 1e6).toFixed(1)} Mbps`;
      $('#ct').max = Math.max(0, v.info.duration - 0.05); $('#ct').value = +$('#t').value;
      await showCompare();
      $('#resultCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) { console.error(e); prog.error(e); }
    lock && lock.release && lock.release();
    busy = false; $('#go').disabled = false; $('#find').disabled = false;
  };

  async function showCompare() { const t = +$('#ct').value; $('#ctl').textContent = t.toFixed(1) + ' 秒'; await compare($('#cmp'), v, result.blob, t); }
  let ct; $('#ct').oninput = () => { clearTimeout(ct); ct = setTimeout(showCompare, 150); };
  const resetSave = saveButtons($('#resultCard'), () => result && { blob: result.blob, name: result.name });
  $('#remember').onclick = () => {
    const name = $('#markName').value.trim() || '水印 ' + (savedMarks().length + 1);
    const marks = savedMarks();
    for (const b of boxes.filter(b => b.on)) marks.push({ name, w: v.info.width, h: v.info.height, box: b.box });
    storeMarks(marks); $('#remember').textContent = '已保存 ✓';
    setTimeout(() => $('#remember').textContent = '记住水印', 1800);
  };
}
