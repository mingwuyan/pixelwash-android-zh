// 蒙版库弹层：查看、套用、重命名、导出、删除已保存的蒙版，并支持从文件导入入库。
import { saveBlob, esc } from './common.js';
import { listMasks, loadMask, deleteMask, renameMask, saveMask } from '../lib/masks-lib.js';
import { decodeMaskImage, stats } from '../lib/mask.js';

function fmtDate(ts) {
  const d = new Date(ts), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function openMasksDialog({ onApply, onImported }) {
  const el = document.createElement('div');
  el.className = 'modal-overlay';
  el.innerHTML = `<div class="modal">
    <div class="modal-head"><h2>蒙版库</h2><button id="mClose">关闭</button></div>
    <p class="hint">保存调好的蒙版，导入同款视频时一键套用；透明 PNG（有像素即修复区）可互通。</p>
    <div class="row tools-row">
      <button id="mImport">从文件导入并入库</button>
      <input id="mFile" type="file" accept="image/*" class="hidden">
    </div>
    <div id="mList" class="modal-list"></div>
  </div>`;
  document.body.appendChild(el);
  const $ = s => el.querySelector(s);
  const close = () => el.remove();

  async function render() {
    const list = await listMasks();
    const box = $('#mList');
    if (!list.length) { box.innerHTML = '<p class="hint">还没有保存的蒙版。调好后点「保存蒙版」即可加入。</p>'; return; }
    box.innerHTML = list.map(m => `<div class="modal-item" data-id="${esc(m.id)}">
      <div class="grow"><b>${esc(m.name)}</b>
        <div class="hint">${m.baseW}×${m.baseH} · ${fmtDate(m.createdAt)}${m.sourceName ? ' · 来自 ' + esc(m.sourceName) : ''}</div>
      </div>
      <button data-act="apply" class="primary">套用</button>
      <button data-act="export">导出 PNG</button>
      <button data-act="rename">重命名</button>
      <button data-act="del">删除</button>
    </div>`).join('');
  }
  $('#mClose').onclick = close;
  el.onclick = e => { if (e.target === el) close(); };
  $('#mImport').onclick = () => $('#mFile').click();
  $('#mFile').onchange = async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try {
      const bmp = await createImageBitmap(f);
      const W = bmp.width, H = bmp.height; bmp.close && bmp.close();
      const r = await decodeMaskImage(f, W, H, 'auto');
      const rec = await saveMask({ name: f.name.replace(/\.[^.]+$/, ''), mask: r.mask, W, H, sourceName: '文件导入' });
      await render(); onImported && onImported(rec);
    } catch (err) { alert('导入蒙版失败：' + err.message); }
  };
  $('#mList').onclick = async e => {
    const btn = e.target.closest('button[data-act]'); if (!btn) return;
    const id = btn.closest('.modal-item').dataset.id;
    const list = await listMasks(), rec = list.find(m => m.id === id);
    if (!rec) return;
    const act = btn.dataset.act;
    if (act === 'apply') {
      try {
        const mask = await loadMask(rec);
        const s = stats(mask, rec.baseW, rec.baseH);
        close(); onApply(rec, mask, s);
      } catch (err) { alert(err.message); }
    } else if (act === 'export') {
      const blob = await (await import('../lib/masks-lib.js')).maskToPngBlob(await loadMask(rec), rec.baseW, rec.baseH);
      await saveBlob(blob, rec.name + '_蒙版.png');
    } else if (act === 'rename') {
      const name = prompt('新的蒙版名称：', rec.name);
      if (name && name.trim()) { await renameMask(id, name); await render(); }
    } else if (act === 'del') {
      if (confirm(`删除蒙版「${rec.name}」？`)) { await deleteMask(id); await render(); }
    }
  };
  render();
  return close;
}
