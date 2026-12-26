// 全屏蒙版绘图界面：放大画面 + 画笔/橡皮/可移动缩放矩形 + 撤销重做。
// 绘制结果统一为二值 0/1 掩码（1=修复），与自动识别、PNG 导入共用同一份数据。

import { compose, makeMask, stats } from '../lib/mask.js';

function snapshot(st) {
  return {
    base: st.base.slice(),
    rects: st.rects.map(r => ({ ...r })),
    strokes: st.strokes.slice(),
  };
}

function restore(st, snap) {
  st.base = snap.base.slice();
  st.rects = snap.rects.map(r => ({ ...r }));
  st.strokes = snap.strokes.slice();
}

export function openDrawEditor({ frame, mask, onApply, onCancel }) {
  const W = frame.width, H = frame.height;
  const st = {
    base: mask.slice(), rects: [], strokes: makeMask(W, H),
    tool: 'brush', size: 16, zoom: 1.4, panX: 0, panY: 0, show: true,
    undo: [], redo: [],
  };
  const overlay = document.createElement('div');
  overlay.className = 'draw-overlay';
  overlay.innerHTML = `
    <div class="draw-bar">
      <button id="dCancel">取消</button>
      <b>蒙版绘图</b>
      <span class="grow"></span>
      <button id="dUndo">撤销</button><button id="dRedo">重做</button>
      <button id="dClear">清空</button><button id="dInvert">反选</button>
      <button id="dDone" class="primary">完成</button>
    </div>
    <div class="draw-tools">
      <div class="seg" id="dTool">
        <button data-v="brush" class="on">画笔</button><button data-v="eraser">橡皮</button>
        <button data-v="rect">矩形</button><button data-v="select">选择/移动</button>
      </div>
      <label class="f">笔刷 <input id="dSize" type="range" min="2" max="80" value="16"><span id="dSizeL">16 px</span></label>
      <label class="f">放大 <input id="dZoom" type="range" min="1" max="4" step="0.1" value="1.4"><span id="dZoomL">1.4×</span></label>
      <label class="check"><input id="dShow" type="checkbox" checked> 高亮蒙版</label>
      <button id="dDelRect" class="hidden">删除选中矩形</button>
    </div>
    <div class="draw-stage" id="dStage"><canvas id="dCanvas"></canvas></div>
    <div class="draw-hint" id="dHint">画笔涂抹＝加入修复区，橡皮＝恢复原画面；双指可缩放/平移，矩形可用「选择/移动」拖动和拉伸。</div>`;
  document.body.appendChild(overlay);
  const $ = s => overlay.querySelector(s);
  const stage = $('#dStage'), canvas = $('#dCanvas'), ctx = canvas.getContext('2d');
  let fit = 1, ox = 0, oy = 0, overlayCache = null, dirty = true;
  let drag = null, selected = -1, activePointers = new Map(), pinch = null;

  function pushUndo() {
    st.undo.push(snapshot(st)); if (st.undo.length > 10) st.undo.shift();
    st.redo.length = 0;
  }
  function refreshBtns() {
    $('#dUndo').disabled = !st.undo.length;
    $('#dRedo').disabled = !st.redo.length;
    $('#dDelRect').classList.toggle('hidden', selected < 0 || st.tool !== 'select');
  }
  function invalidate() { dirty = true; overlayCache = null; }

  function layout() {
    const r = stage.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(r.width * dpr));
    canvas.height = Math.max(1, Math.round(r.height * dpr));
    canvas.style.width = r.width + 'px'; canvas.style.height = r.height + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fit = Math.min(r.width / W, r.height / H) * 0.96;
    render();
  }
  function paintOverlay(m) {
    const c = new OffscreenCanvas(W, H), g = c.getContext('2d');
    const img = g.createImageData(W, H), d = img.data;
    for (let k = 0, i = 0; k < m.length; k++, i += 4) {
      if (m[k]) { d[i] = 255; d[i + 1] = 40; d[i + 2] = 40; d[i + 3] = 130; }
    }
    g.putImageData(img, 0, 0);
    return c;
  }
  function render() {
    const r = stage.getBoundingClientRect(), scale = fit * st.zoom;
    ox = (r.width - W * scale) / 2 + st.panX;
    oy = (r.height - H * scale) / 2 + st.panY;
    ctx.clearRect(0, 0, r.width, r.height);
    ctx.fillStyle = '#111318'; ctx.fillRect(0, 0, r.width, r.height);
    if (dirty) {
      overlayCache = paintOverlay(compose(st.base, st.rects, st.strokes, W, H));
      dirty = false;
    }
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(frame, ox, oy, W * scale, H * scale);
    if (st.show && overlayCache) ctx.drawImage(overlayCache, ox, oy, W * scale, H * scale);
    // 矩形边框与角点（便于移动/缩放）
    for (let i = 0; i < st.rects.length; i++) {
      const b = st.rects[i], x = ox + b.x * scale, y = oy + b.y * scale;
      const w = b.w * scale, h = b.h * scale;
      ctx.strokeStyle = i === selected ? '#ffd54a' : '#40a9ff';
      ctx.lineWidth = i === selected ? 3 : 2;
      ctx.strokeRect(x, y, w, h);
      if (st.tool === 'select') {
        ctx.fillStyle = i === selected ? '#ffd54a' : '#40a9ff';
        for (const [cx, cy] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) {
          ctx.fillRect(cx - 7, cy - 7, 14, 14);
        }
      }
    }
    // 拖动中的新矩形预览
    if (drag && drag.mode === 'newrect') {
      ctx.strokeStyle = '#40a9ff'; ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(ox + drag.x0 * scale, oy + drag.y0 * scale, (drag.x1 - drag.x0) * scale, (drag.y1 - drag.y0) * scale);
      ctx.setLineDash([]);
    }
    // 画笔光标圈
    if (drag && (drag.mode === 'brush' || drag.mode === 'eraser')) {
      ctx.strokeStyle = drag.mode === 'brush' ? '#ff5252' : '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(ox + drag.lx * scale, oy + drag.ly * scale, st.size * scale / 2, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  let raf = 0;
  const schedule = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; render(); }); };

  function toVideo(e) {
    const r = canvas.getBoundingClientRect(), scale = fit * st.zoom;
    return { x: (e.clientX - r.left - ox) / scale, y: (e.clientY - r.top - oy) / scale };
  }
  function dab(x, y, val) {
    const rad = st.size / 2, r2 = rad * rad;
    const x0 = Math.max(0, Math.floor(x - rad)), x1 = Math.min(W - 1, Math.ceil(x + rad));
    const y0 = Math.max(0, Math.floor(y - rad)), y1 = Math.min(H - 1, Math.ceil(y + rad));
    for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) {
      const dx = xx - x, dy = yy - y;
      if (dx * dx + dy * dy <= r2) st.strokes[yy * W + xx] = val;
    }
    invalidate();
  }
  function hitRect(x, y) {
    for (let i = st.rects.length - 1; i >= 0; i--) {
      const b = st.rects[i];
      if (x >= b.x - 8 && x <= b.x + b.w + 8 && y >= b.y - 8 && y <= b.y + b.h + 8) return i;
    }
    return -1;
  }
  function cornerAt(b, x, y) {
    const tol = 14 / (fit * st.zoom);
    return [['nw', b.x, b.y], ['ne', b.x + b.w, b.y], ['sw', b.x, b.y + b.h], ['se', b.x + b.w, b.y + b.h]]
      .find(([, cx, cy]) => Math.abs(x - cx) <= tol && Math.abs(y - cy) <= tol)?.[0] || null;
  }

  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId);
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.size === 2) {
      const [a, b] = [...activePointers.values()];
      pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: st.zoom, panX: st.panX, panY: st.panY };
      drag = null;
      return;
    }
    const p = toVideo(e);
    if (st.tool === 'brush' || st.tool === 'eraser') {
      pushUndo();
      drag = { mode: st.tool, lx: p.x, ly: p.y };
      dab(p.x, p.y, st.tool === 'brush' ? 1 : 2);
    } else if (st.tool === 'rect') {
      drag = { mode: 'newrect', x0: p.x, y0: p.y, x1: p.x, y1: p.y };
    } else if (st.tool === 'select') {
      selected = hitRect(p.x, p.y);
      if (selected >= 0) {
        const b = st.rects[selected], corner = cornerAt(b, p.x, p.y);
        pushUndo();
        drag = { mode: corner ? 'resize' : 'move', idx: selected, corner, sx: p.x, sy: p.y, orig: { ...b } };
      } else { drag = { mode: 'pan', px: e.clientX, py: e.clientY, panX: st.panX, panY: st.panY }; }
    } else {
      drag = { mode: 'pan', px: e.clientX, py: e.clientY, panX: st.panX, panY: st.panY };
    }
    refreshBtns(); schedule();
  });

  canvas.addEventListener('pointermove', e => {
    if (activePointers.has(e.pointerId)) activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && activePointers.size === 2) {
      const [a, b] = [...activePointers.values()];
      st.zoom = Math.max(1, Math.min(4, pinch.zoom * Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, pinch.dist)));
      $('#dZoom').value = st.zoom; $('#dZoomL').textContent = st.zoom.toFixed(1) + '×';
      schedule(); return;
    }
    if (!drag) return;
    const p = toVideo(e);
    if (drag.mode === 'brush' || drag.mode === 'eraser') {
      const val = drag.mode === 'brush' ? 1 : 2;
      const d = Math.hypot(p.x - drag.lx, p.y - drag.ly), step = Math.max(2, st.size / 4);
      for (let s = 0; s <= d; s += step) dab(drag.lx + (p.x - drag.lx) * s / Math.max(1, d), drag.ly + (p.y - drag.ly) * s / Math.max(1, d), val);
      dab(p.x, p.y, val);
      drag.lx = p.x; drag.ly = p.y;
    } else if (drag.mode === 'newrect') {
      drag.x1 = Math.max(0, Math.min(W, p.x)); drag.y1 = Math.max(0, Math.min(H, p.y));
    } else if (drag.mode === 'move') {
      const b = st.rects[drag.idx], dx = p.x - drag.sx, dy = p.y - drag.sy;
      b.x = Math.max(0, Math.min(W - b.w, drag.orig.x + dx));
      b.y = Math.max(0, Math.min(H - b.h, drag.orig.y + dy));
      invalidate();
    } else if (drag.mode === 'resize') {
      const b = st.rects[drag.idx], o = drag.orig;
      let x0 = o.x, y0 = o.y, x1 = o.x + o.w, y1 = o.y + o.h;
      if (drag.corner.includes('w')) x0 = Math.max(0, Math.min(x1 - 4, p.x));
      if (drag.corner.includes('e')) x1 = Math.min(W, Math.max(x0 + 4, p.x));
      if (drag.corner.includes('n')) y0 = Math.max(0, Math.min(y1 - 4, p.y));
      if (drag.corner.includes('s')) y1 = Math.min(H, Math.max(y0 + 4, p.y));
      b.x = x0; b.y = y0; b.w = x1 - x0; b.h = y1 - y0;
      invalidate();
    } else if (drag.mode === 'pan') {
      st.panX = drag.panX + (e.clientX - drag.px);
      st.panY = drag.panY + (e.clientY - drag.py);
    }
    schedule();
  });

  const endDrag = e => {
    activePointers.delete(e.pointerId);
    if (activePointers.size < 2) pinch = null;
    if (!drag) return;
    if (drag.mode === 'newrect') {
      const x = Math.min(drag.x0, drag.x1), y = Math.min(drag.y0, drag.y1);
      const w = Math.abs(drag.x1 - drag.x0), h = Math.abs(drag.y1 - drag.y0);
      if (w > 4 && h > 4) { pushUndo(); st.rects.push({ id: Date.now(), x, y, w, h, enabled: true }); selected = st.rects.length - 1; invalidate(); }
    }
    drag = null; refreshBtns(); schedule();
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  $('#dTool').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    st.tool = b.dataset.v;
    $('#dTool').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    $('#dHint').textContent = st.tool === 'brush' ? '画笔涂抹＝加入修复区。放大后可精细描绘细字。'
      : st.tool === 'eraser' ? '橡皮擦除＝恢复原画面像素，用于修正多涂的区域。'
      : st.tool === 'rect' ? '拖动新建矩形选区；切到「选择/移动」可拖动或拉伸。'
      : '点矩形选中；拖动内部移动，拖黄色角点缩放，或点「删除选中矩形」。';
    refreshBtns(); schedule();
  };
  $('#dSize').oninput = e => { st.size = +e.target.value; $('#dSizeL').textContent = st.size + ' px'; };
  $('#dZoom').oninput = e => { st.zoom = +e.target.value; $('#dZoomL').textContent = st.zoom.toFixed(1) + '×'; schedule(); };
  $('#dShow').onchange = e => { st.show = e.target.checked; schedule(); };
  $('#dUndo').onclick = () => { if (!st.undo.length) return; st.redo.push(snapshot(st)); restore(st, st.undo.pop()); invalidate(); refreshBtns(); schedule(); };
  $('#dRedo').onclick = () => { if (!st.redo.length) return; st.undo.push(snapshot(st)); restore(st, st.redo.pop()); invalidate(); refreshBtns(); schedule(); };
  $('#dClear').onclick = () => { pushUndo(); st.base.fill(0); st.strokes.fill(0); st.rects.length = 0; selected = -1; invalidate(); refreshBtns(); schedule(); };
  $('#dInvert').onclick = () => {
    pushUndo();
    const cur = compose(st.base, st.rects, st.strokes, W, H);
    for (let i = 0; i < cur.length; i++) st.base[i] = cur[i] ? 0 : 1;
    st.strokes.fill(0); st.rects.length = 0; selected = -1;
    invalidate(); refreshBtns(); schedule();
  };
  $('#dDelRect').onclick = () => {
    if (selected < 0 || selected >= st.rects.length) return;
    pushUndo(); st.rects.splice(selected, 1); selected = -1; invalidate(); refreshBtns(); schedule();
  };
  const close = () => { overlay.remove(); window.removeEventListener('resize', layout); };
  $('#dCancel').onclick = () => { close(); onCancel && onCancel(); };
  $('#dDone').onclick = () => {
    const result = compose(st.base, st.rects, st.strokes, W, H);
    close(); onApply(result, stats(result, W, H));
  };
  window.addEventListener('resize', layout);
  refreshBtns();
  layout();
  return close;
}
