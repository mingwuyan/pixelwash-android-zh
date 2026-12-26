// 分段断点续处理：按固定时长切片，逐段原子落盘 + task.json 清单，中断后可跳过已完成段继续，
// 最终用 EncodedPacketSink / EncodedVideoPacketSource 无重编码合并，并回填原音轨。

import {
  Input, Output, Conversion, BlobSource, BufferTarget, Mp4OutputFormat, WebMOutputFormat,
  ALL_FORMATS, EncodedPacket, EncodedPacketSink, EncodedVideoPacketSource, EncodedAudioPacketSource,
} from 'mediabunny';
import { pickCodec, bitrateFor } from './video.js';
import { writeFile, readBytes, readBlob, removeFile, removeDir, writeJson, readJson, renameFile, listFiles } from './storage.js';
import { maskHash } from './masks-lib.js';
import { fuseFrame } from './fusion.js';

const DIR = 'tasks';

export function taskKey(v, hash, mode = 'ai', expand = 0) {
  return `${v.info.name}|${v.info.duration.toFixed(1)}|${v.info.width}x${v.info.height}|${hash}`
    + (mode && mode !== 'ai' ? `|${mode}` : '') + `|e${expand}`;
}

export async function listJobs() {
  const paths = await listFiles(DIR + '/');
  const jobs = [];
  for (const p of paths) {
    if (!p.endsWith('/task.json')) continue;
    const j = await readJson(p);
    if (j && j.id) jobs.push(j);
  }
  return jobs.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteJob(id) {
  await removeDir(`${DIR}/${id}`);
}

function formatFor(ext) {
  return ext === 'webm' ? new WebMOutputFormat() : new Mp4OutputFormat({ fastStart: 'in-memory' });
}

// 每次转换都新建独立 Input 并在结束后 dispose：
// Mediabunny 要求用完 Input 显式释放内部文件/读取资源，复用同一个 Input 做多次 Conversion
// 在安卓 WebView 上容易出现读取状态残留（偶发 network / 读取失败）。
function freshInput(v, file = v.file) {
  return new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
}

function errText(e) {
  return (e && (e.message || String(e))) || '未知错误';
}

function isTransient(e) {
  const m = errText(e);
  return !m || /network|fetch|ERR_|failed to|资源|加载|读取|中断|abort|timeout/i.test(m);
}

function frameSignature(ctx, W, H) {
  // 稀疏采样像素指纹，用于识别安卓解码端是否吐出重复画面
  const d = ctx.getImageData(0, 0, W, H).data;
  let s = 0;
  for (let k = 0; k < d.length; k += 4096) s = (s * 31 + d[k]) | 0;
  return s;
}

// 安卓 WebCodecs/MediaCodec 在视频流末尾 flush 时会重复吐出最后几帧，
// 导致原片末尾几帧的动态画面丢失。解决办法：在编码流末尾追加若干帧，
// 把原片末尾推离 flush 区，处理时只保留原片时间戳的帧，追加帧直接丢弃。
// 追加包直接复制源片最后一个关键帧的字节，容器级操作，零重编码、零画质损失。
const PAD_FRAMES = 30;

async function makePaddedFile(v, padFrames = PAD_FRAMES) {
  const input = freshInput(v);
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error('找不到视频轨，无法补尾帧');
    const sink = new EncodedPacketSink(track);
    const target = new BufferTarget();
    const out = new Output({ format: formatFor('mp4'), target });
    const vsrc = new EncodedVideoPacketSource(track.codec);
    const cfg = await track.getDecoderConfig();
    out.addVideoTrack(vsrc, cfg ? { decoderConfig: cfg } : undefined);
    await out.start();
    let count = 0, lastKey = null, lastPkt = null;
    let pkt = await sink.getFirstPacket();
    while (pkt) {
      // 直接复用从源轨读到的编码包，避免逐包再构造 EncodedPacket 增加内存抖动
      await vsrc.add(pkt);
      lastPkt = pkt;
      if (pkt.type === 'key') lastKey = pkt;
      count++;
      pkt = await sink.getNextPacket(pkt);
    }
    if (!lastPkt) throw new Error('源视频没有视频包');
    const padPkt = lastKey || lastPkt;
    const dur = padPkt.duration || (1 / (v.info.fps || 30));
    const base = Math.max(v.info.duration || 0, (lastPkt.timestamp || 0) + (lastPkt.duration || dur));
    for (let k = 0; k < padFrames; k++) {
      await vsrc.add(new EncodedPacket(padPkt.data, padPkt.type, base + k * dur, dur,
        count + k, padPkt.byteLength, padPkt.sideData));
    }
    await out.finalize();
    return { file: new Blob([target.buffer], { type: 'video/mp4' }), padSec: padFrames * dur };
  } finally {
    try { input.dispose(); } catch { /* 已释放 */ }
  }
}

async function convertSegment(job, v, keep, migan, stabilizer, fusion, start, end, trimEnd, maxTs, paddedFile, onFrame) {
  const W = job.source.width, H = job.source.height;
  for (let attempt = 0; attempt < 3; attempt++) {
    let frameInSeg = 0, inFrames = 0, outFrames = 0, lastTs = -1;
    let prevSig = null, dupFrames = 0;
    const sigs = [];
    let stage = '初始化解码器';
    const segInput = freshInput(v, paddedFile || v.file);
    try {
      const target = new BufferTarget();
      const output = new Output({ format: formatFor(job.ext), target });
      const conv = await Conversion.init({
        input: segInput, output, tracks: 'primary', showWarnings: false,
        trim: { start, end: trimEnd },
        video: {
          codec: job.codec, bitrate: job.bitrate, forceTranscode: true,
          keyFrameInterval: 30,
          process: async smp => {
            inFrames++;
            // 安卓 WebView/WebCodecs 在 trim 终点附近可能补出定格尾帧：
            // 用视频轨真实末帧时间戳做硬上限，同时丢弃重复时间戳。
            const ts = smp.timestamp;
            if (ts <= lastTs + 1e-5 || ts >= maxTs + 1e-4) return null;
            lastTs = ts;
            outFrames++;
            const src = smp.toCanvasImageSource();
            const orig = new OffscreenCanvas(W, H);
            // willReadFrequently + 同步 getImageData：强制在 VideoFrame 仍有效时完成像素拷贝，
            // 避免安卓 GPU 画布惰性读取导致后续帧拿到同一块被复用的底层缓冲。
            const octx = orig.getContext('2d', { willReadFrequently: true });
            octx.drawImage(src, 0, 0, W, H);
            const sig = frameSignature(octx, W, H);
            if (sig === prevSig) dupFrames++;
            sigs.push(sig);
            prevSig = sig;
            if (onFrame) onFrame(++frameInSeg, start, end);
            if (fusion && fusion.onlyInverse) return fuseFrame(orig, null, fusion);
            const fixed = await migan.frame(orig, keep, W, H);
            if (fusion) return fuseFrame(orig, fixed, fusion);
            return stabilizer ? stabilizer(orig, fixed) : fixed;
          },
        },
        audio: { discard: true },
      });
      stage = '逐帧解码与编码';
      if (!conv.isValid) throw new Error('分段编码初始化失败：' + conv.discardedTracks.map(t => t.reason).join('、'));
      await conv.execute();
      const bytes = new Uint8Array(target.buffer);
      if (!bytes.length) throw new Error('没有产出数据');
      return { bytes, inFrames, outFrames, dupFrames, tailSigs: sigs.slice(-8) };
    } catch (e) {
      console.error(`分段处理失败（第 ${attempt + 1} 次，${stage}）`, e);
      if (attempt < 2 && isTransient(e)) {
        console.warn('分段读取临时失败，等待后重试', attempt + 1);
        await new Promise(r => setTimeout(r, 300 * (attempt + 1)));
        continue;
      }
      if (/network/i.test(errText(e))) {
        throw new Error(`${stage}时视频读取失败（${errText(e)}）。该文件句柄可能已失效，请重新选择一次原视频后重试，或将「每段时长」调为 5 秒。`);
      }
      throw e;
    } finally {
      try { segInput.dispose(); } catch { /* 已释放 */ }
    }
  }
  throw new Error('分段读取失败');
}

export async function createJob(v, keep, { segmentSec = 10, migan, stabilizer = null, fusion = null, mode = 'ai', expand = 0, onProgress, pauseSignal }) {
  const W = v.info.width, H = v.info.height;
  const bitrate = bitrateFor(W, H, v.info.fps);
  const pick = await pickCodec(W, H, bitrate);
  const total = Math.max(1, Math.ceil(v.info.duration / segmentSec));
  const id = 'j' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const job = {
    id, dir: `${DIR}/${id}`, mode, expand,
    source: { name: v.info.name, size: v.info.size, duration: v.info.duration,
      lastFrameTs: v.info.lastFrameTs ?? v.info.duration, width: W, height: H, fps: v.info.fps },
    fingerprint: taskKey(v, maskHash(keep), mode, expand),
    maskHash: maskHash(keep), segmentSec, totalSegments: total,
    done: [], segFiles: {}, codec: pick.codec, ext: pick.ext, bitrate,
    status: 'running', createdAt: Date.now(), updatedAt: Date.now(),
    bytes: 0, message: '',
  };
  await writeJson(`${job.dir}/task.json`, job);
  return runSegments(job, v, keep, { migan, stabilizer, fusion, onProgress, pauseSignal });
}

export async function resumeJob(job, v, keep, { migan, stabilizer = null, fusion = null, onProgress, pauseSignal }) {
  if (job.fingerprint !== taskKey(v, maskHash(keep), job.mode || 'ai', job.expand || 0)) {
    throw new Error('源视频或蒙版已变化，无法直接续跑，请重新开始任务。');
  }
  job.status = 'running'; job.message = ''; job.updatedAt = Date.now();
  await writeJson(`${job.dir}/task.json`, job);
  return runSegments(job, v, keep, { migan, stabilizer, fusion, onProgress, pauseSignal });
}

async function runSegments(job, v, keep, { migan, stabilizer, fusion, onProgress, pauseSignal }) {
  const W = job.source.width, H = job.source.height;
  const doneSet = new Set(job.done);
  job.bytes = await segmentBytes(job);
  let padded = null, padAttempted = false, padFallback = '';
  for (let i = 0; i < job.totalSegments; i++) {
    if (doneSet.has(i) && job.segFiles[i] && (await readBytes(`${job.dir}/${job.segFiles[i]}`))) continue;
    if (pauseSignal && pauseSignal.aborted) {
      job.status = 'paused'; job.updatedAt = Date.now();
      await writeJson(`${job.dir}/task.json`, job);
      return { job, paused: true };
    }
    const start = i * job.segmentSec;
    const end = Math.min(job.source.duration, (i + 1) * job.segmentSec);
    const fps = job.source.fps || 25;
    // 段内允许的最后一帧相对时间戳：最后一段以真实末帧为界，其余段不含段界帧（交给下一段输出）
    const lastFrameTs = job.source.lastFrameTs ?? job.source.duration;
    const segEndTs = i === job.totalSegments - 1
      ? Math.min(end, lastFrameTs + 0.5 / fps)
      : end - 0.5 / fps;
    const maxTs = Math.max(0, segEndTs - start);
    const isLast = i === job.totalSegments - 1;
    // 只在最后一段追加补尾帧，避免安卓解码器末尾 flush 吞掉原片末尾动态帧
    if (isLast && !padAttempted) {
      padAttempted = true;
      try { padded = await makePaddedFile(v); }
      catch (e) {
        // 补帧需要额外复制整段视频的编码包，内存吃紧时可能失败。
        // 此时安全降级回原片，绝不能带着 padded=null 去读 padded.file。
        padFallback = errText(e);
        console.warn('尾部补帧不可用，回退原片：', e);
      }
    }
    const trimEnd = isLast && padded ? end + padded.padSec : end;
    onProgress && onProgress({ job, segment: i, phase: 'segment', start, end, processed: start });
    let seg;
    try {
      seg = await convertSegment(job, v, keep, migan, stabilizer, fusion,
        start, end, trimEnd, maxTs, isLast && padded ? padded.file : null,
        frameIdx => {
          const processed = Math.min(job.source.duration, start + frameIdx / fps);
          onProgress && onProgress({ job, segment: i, phase: 'segment', start, end, processed });
        });
    } catch (e) {
      throw new Error(`第 ${i + 1}/${job.totalSegments} 段处理失败：${errText(e)}（若反复出现，请重启应用后重试）`);
    }
    const bytes = seg.bytes;
    job.inFrames = (job.inFrames || 0) + seg.inFrames;
    job.outFrames = (job.outFrames || 0) + seg.outFrames;
    job.dupFrames = (job.dupFrames || 0) + seg.dupFrames;
    job.tailSigs = seg.tailSigs;
    const name = `seg_${String(i).padStart(4, '0')}.${job.ext}`;
    const tmp = `${job.dir}/${name}.tmp`;
    await writeFile(tmp, bytes);
    await renameFile(tmp, `${job.dir}/${name}`);
    // 校验落盘文件可读
    if (!(await readBytes(`${job.dir}/${name}`))) throw new Error(`第 ${i + 1} 段落盘校验失败`);
    doneSet.add(i);
    job.done = [...doneSet].sort((a, b) => a - b);
    job.segFiles[i] = name;
    job.bytes = (job.bytes || 0) + bytes.length;
    job.updatedAt = Date.now();
    await writeJson(`${job.dir}/task.json`, job);
  }
  if (padFallback) job.padFallback = padFallback;
  job.status = 'merging';
  job.updatedAt = Date.now();
  await writeJson(`${job.dir}/task.json`, job);
  const merged = await mergeJob(job, v, s => onProgress && onProgress({ job, phase: 'merge', message: s }));
  job.mergedFrames = merged.mergedFrames;
  job.status = 'done'; job.updatedAt = Date.now();
  await writeJson(`${job.dir}/task.json`, job);
  return { job, blob: merged.blob };
}

// 无重编码合并：逐段读取已编码视频包，按累积时间偏移写入最终文件，原音轨原样复制
async function mergeJob(job, v, onStatus) {
  const target = new BufferTarget();
  const output = new Output({ format: formatFor(job.ext), target });
  const vsrc = new EncodedVideoPacketSource(job.codec);

  // 从第一段读取解码器配置，供最终 MP4 的 avcC 等描述信息使用
  const firstBytes = await readBytes(`${job.dir}/${job.segFiles[0]}`);
  if (!firstBytes) throw new Error('找不到第 1 段文件，无法合并');
  const inputs = [];
  const firstInput = new Input({ source: new BlobSource(new Blob([firstBytes])), formats: ALL_FORMATS });
  inputs.push(firstInput);
  const firstTrack = await firstInput.getPrimaryVideoTrack();
  const vDecoderConfig = firstTrack ? await firstTrack.getDecoderConfig() : null;
  output.addVideoTrack(vsrc, vDecoderConfig ? { decoderConfig: vDecoderConfig } : undefined);

  const ainput = new Input({ source: new BlobSource(v.file), formats: ALL_FORMATS });
  inputs.push(ainput);
  const atrack = await ainput.getPrimaryAudioTrack();
  let asrc = null;
  if (atrack) {
    asrc = new EncodedAudioPacketSource(atrack.codec);
    const aDecoderConfig = await atrack.getDecoderConfig();
    output.addAudioTrack(asrc, aDecoderConfig ? { decoderConfig: aDecoderConfig } : undefined);
  }
  await output.start();

  let lastOutTs = -1, mergedFrames = 0;
  const hardEnd = (job.source.lastFrameTs ?? job.source.duration) + 1e-4;
  try {
    for (let i = 0; i < job.totalSegments; i++) {
      onStatus && onStatus(`正在合并第 ${i + 1}/${job.totalSegments} 段…`);
      const bytes = i === 0 ? firstBytes : await readBytes(`${job.dir}/${job.segFiles[i]}`);
      if (!bytes) throw new Error(`找不到第 ${i + 1} 段文件，无法合并`);
      const segInput = i === 0 ? firstInput : new Input({ source: new BlobSource(new Blob([bytes])), formats: ALL_FORMATS });
      if (i > 0) inputs.push(segInput);
      const track = await segInput.getPrimaryVideoTrack();
      if (!track) throw new Error(`第 ${i + 1} 段无视频轨`);
      const sink = new EncodedPacketSink(track);
      const offset = i * job.segmentSec;
      let pkt = await sink.getFirstPacket();
      while (pkt) {
        const ts = pkt.timestamp + offset;
        // 与转换阶段双重保险：丢弃重复时间戳或超出视频轨真实末帧的补帧
        if (ts <= lastOutTs + 1e-5 || ts >= hardEnd) {
          pkt = await sink.getNextPacket(pkt);
          continue;
        }
        lastOutTs = ts;
        const shifted = new EncodedPacket(pkt.data, pkt.type, ts, pkt.duration,
          pkt.sequenceNumber, pkt.byteLength, pkt.sideData);
        await vsrc.add(shifted);
        mergedFrames++;
        pkt = await sink.getNextPacket(pkt);
      }
    }
    if (asrc) {
      onStatus && onStatus('正在回填原音轨…');
      const asink = new EncodedPacketSink(atrack);
      let ap = await asink.getFirstPacket();
      while (ap) {
        if (ap.timestamp >= job.source.duration + 1e-4) break;
        await asrc.add(ap); ap = await asink.getNextPacket(ap);
      }
    }
    await output.finalize();
    onStatus && onStatus('合并完成');
  } finally {
    // 合并阶段每个分段都会新建 Input，异常路径也必须全部释放，避免安卓 WebView 句柄泄漏
    for (const inp of inputs) { try { inp.dispose(); } catch { /* 已释放 */ } }
  }
  return { blob: new Blob([target.buffer], { type: job.ext === 'webm' ? 'video/webm' : 'video/mp4' }), mergedFrames };
}

export async function segmentBytes(job) {
  let total = 0;
  for (const f of Object.values(job.segFiles || {})) {
    const b = await readBlob(`${job.dir}/${f}`);
    if (b) total += b.size;
  }
  return total;
}
