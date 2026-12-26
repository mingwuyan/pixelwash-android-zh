// 任务记录弹层：查看已完成分段、进度、占用空间、预览已完成段、继续处理、删除缓存。
import { esc, saveBlob, MODE_NAME } from './common.js';
import { listJobs, deleteJob, segmentBytes } from '../lib/jobs.js';
import { readBlob } from '../lib/storage.js';

function fmtDate(ts) {
  const d = new Date(ts), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function fmtSize(b) { return b > 1e9 ? (b / 1e9).toFixed(2) + ' GB' : b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.round(b / 1e3) + ' KB'; }

export function openJobsDialog({ onResume, onDelete }) {
  const el = document.createElement('div');
  el.className = 'modal-overlay';
  el.innerHTML = `<div class="modal">
    <div class="modal-head"><h2>处理记录与断点续跑</h2><button id="jClose">关闭</button></div>
    <p class="hint">每处理完一段（默认 10 秒）就立即保存并记录进度；中断后可从下一段继续，已完成段不会重算。</p>
    <div id="jList" class="modal-list"></div>
  </div>`;
  document.body.appendChild(el);
  const $ = s => el.querySelector(s);
  const close = () => el.remove();
  $('#jClose').onclick = close;
  el.onclick = e => { if (e.target === el) close(); };

  async function render() {
    const jobs = await listJobs();
    const box = $('#jList');
    if (!jobs.length) { box.innerHTML = '<p class="hint">还没有处理记录。</p>'; return; }
    let html = '';
    for (const j of jobs) {
      const pct = Math.round(j.done.length / j.totalSegments * 100);
      const doneSec = Math.min(j.source.duration, j.done.length * j.segmentSec);
      const bytes = await segmentBytes(j);
      const statusText = j.status === 'done' ? '已完成' : j.status === 'merging' ? '正在合并' : j.status === 'paused' ? '已暂停' : '进行中';
      html += `<div class="modal-item job-card" data-id="${esc(j.id)}">
        <div class="grow">
          <b>${esc(j.source.name)}</b> <span class="hint">[${statusText}]</span>
          <div class="hint">模式：${esc(MODE_NAME[j.mode] || j.mode || '纯 AI 修复')} · ${j.source.width}×${j.source.height} · 总长 ${j.source.duration.toFixed(1)} 秒 · 每段 ${j.segmentSec} 秒</div>
          <div class="bar mini"><div style="width:${pct}%"></div></div>
          <div class="hint">已处理 ${doneSec.toFixed(0)} 秒 / ${j.source.duration.toFixed(0)} 秒（${j.done.length}/${j.totalSegments} 段，${pct}%）· 已保存 ${fmtSize(bytes)} · 更新于 ${fmtDate(j.updatedAt)}</div>
        </div>
        <div class="job-actions">
          ${j.status === 'done' ? '' : `<button data-act="resume" class="primary">继续处理</button>`}
          <button data-act="detail">查看详情</button>
          <button data-act="preview">预览已完成段</button>
          <button data-act="delete">删除缓存</button>
        </div>
        <div class="job-detail hidden"></div>
      </div>`;
    }
    box.innerHTML = html;
  }

  $('#jList').onclick = async e => {
    const btn = e.target.closest('button[data-act]'); if (!btn) return;
    const card = btn.closest('.job-card'), id = card.dataset.id;
    const jobs = await listJobs(), job = jobs.find(j => j.id === id);
    if (!job) return;
    const act = btn.dataset.act;
    if (act === 'resume') {
      close(); onResume && onResume(job);
    } else if (act === 'delete') {
      if (!confirm('删除这条任务的全部分段缓存？此操作不可恢复。')) return;
      await deleteJob(id); onDelete && onDelete(id); await render();
    } else if (act === 'detail') {
      const det = card.querySelector('.job-detail');
      det.classList.toggle('hidden');
      if (!det.classList.contains('hidden')) {
        det.innerHTML = `<div class="hint">任务 ID：${esc(job.id)}<br>编码：${esc(job.codec)} · ${job.ext} · ${(job.bitrate / 1e6).toFixed(1)} Mbps<br>已保存段：${job.done.map(i => '#' + (i + 1)).join('、') || '无'}<br>指纹：${esc(job.fingerprint)}</div>`;
      }
    } else if (act === 'preview') {
      if (!job.done.length) { alert('该任务还没有已完成的段。'); return; }
      const i = Math.max(0, job.done.length - 1);
      const blob = await readBlob(`${job.dir}/${job.segFiles[i]}`);
      if (!blob) { alert('分段文件不存在。'); return; }
      const url = URL.createObjectURL(blob);
      const v = document.createElement('video');
      v.src = url; v.controls = true; v.playsInline = true;
      const win = document.createElement('div');
      win.className = 'modal-overlay';
      win.innerHTML = `<div class="modal"><div class="modal-head"><h2>预览第 ${i + 1} 段</h2><button>关闭</button></div><div id="pv"></div></div>`;
      document.body.appendChild(win);
      win.querySelector('#pv').appendChild(v);
      win.querySelector('button').onclick = () => { URL.revokeObjectURL(url); win.remove(); };
    }
  };
  render();
  return close;
}
