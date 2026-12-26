// 基于 Mediabunny（WebCodecs）的视频读写：探测信息、抽取帧，并通过逐帧处理钩子重新编码。
import {
  Input, Output, Conversion, BlobSource, BufferTarget, Mp4OutputFormat, WebMOutputFormat,
  CanvasSink,   ALL_FORMATS, canEncodeVideo, EncodedPacketSink,
} from 'mediabunny';

export function supported() {
  return typeof VideoDecoder !== 'undefined' && typeof VideoEncoder !== 'undefined' && typeof OffscreenCanvas !== 'undefined';
}

export async function openVideo(file) {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  if (!track) throw new Error('该文件中未找到视频轨道。');
  if (!(await track.canDecode())) throw new Error('当前浏览器无法解码此视频（' + (track.codec || '未知编码') + '）。');
  // 必须以视频轨为准：input.computeDuration() 取所有轨道最大值，音轨比画面长时
  // 会把处理终点推过末帧，导致安卓 WebCodecs 补出定格尾帧。
  const duration = await track.computeDuration({ skipLiveWait: true });
  const stats = await track.computePacketStats(120);
  const lastPacket = await new EncodedPacketSink(track).getPacket(Infinity, { metadataOnly: true });
  const fps = stats.averagePacketRate || 30;
  const lastFrameTs = lastPacket ? lastPacket.timestamp : Math.max(0, duration - 1 / fps);
  const audio = await input.getPrimaryAudioTrack();
  const w = track.displayWidth, h = track.displayHeight;
  const info = {
    name: file.name, size: file.size, width: w, height: h, duration,
    lastFrameTs, fps, codec: track.codec, audio: audio ? audio.codec : null,
  };
  const sink = new CanvasSink(track, { poolSize: 2 });
  return { input, track, info, sink, file };
}

// 时间 t 处的帧，以画布形式返回（显示尺寸，已应用旋转信息）。
const DECODER_HELP = '本设备的视频解码器没有响应。请换一个视频、更新 Android System WebView / Chrome，或改用电脑处理。';
export function withTimeout(p, ms, msg = DECODER_HELP) {
  let id; return Promise.race([p, new Promise((_, rej) => { id = setTimeout(() => rej(new Error(msg)), ms); })]).finally(() => clearTimeout(id));
}

export async function frameAt(v, t) {
  const first = await v.track.getFirstTimestamp();
  const r = await withTimeout(v.sink.getCanvas(Math.max(first, Math.min(t, v.info.lastFrameTs ?? v.info.duration - 0.02))), 20000);
  return r ? r.canvas : null;
}

// 在整段视频中均匀抽取 n 帧（跳过首尾极端位置），逐帧传给 cb(canvas, i)。
export async function sampleFrames(v, n, cb, size) {
  const first = await v.track.getFirstTimestamp();
  const d = v.info.duration;
  const ts = Array.from({ length: n }, (_, i) => first + d * (0.02 + 0.96 * (i + 0.5) / n));
  const sink = size ? new CanvasSink(v.track, { width: size[0], height: size[1], fit: 'fill', poolSize: 1 }) : v.sink;
  let i = 0;
  const it = sink.canvasesAtTimestamps(ts)[Symbol.asyncIterator]();
  for (;;) {
    const { value: r, done } = await withTimeout(it.next(), 20000);
    if (done) break;
    if (r) await cb(r.canvas, i);
    i++;
  }
}

// 选择浏览器实际支持的编码器（优先 H.264 MP4；回退 VP9 WebM）。
export async function pickCodec(w, h, bitrate) {
  if (await canEncodeVideo('avc', { width: w, height: h, bitrate })) return { codec: 'avc', format: new Mp4OutputFormat({ fastStart: 'in-memory' }), ext: 'mp4', mime: 'video/mp4' };
  if (await canEncodeVideo('vp9', { width: w, height: h, bitrate })) return { codec: 'vp9', format: new WebMOutputFormat(), ext: 'webm', mime: 'video/webm' };
  throw new Error('当前浏览器无法编码 ' + w + '×' + h + ' 的视频。请尝试更小的输出尺寸。');
}

// 适合直接上传的码率：每像素每帧约 0.15 bit（1080×1920 @ 30 ≈ 9 Mbps，4K ≈ 37 Mbps）。
export function bitrateFor(w, h, fps) { return Math.round(Math.min(80e6, Math.max(4e6, w * h * Math.min(fps, 60) * 0.15))); }

// 重新编码整段视频。process(sample) 必须返回 outW×outH 的画布（或 VideoSample）。
export async function convert(v, { outW, outH, process, onProgress, signal }) {
  const bitrate = bitrateFor(outW, outH, v.info.fps);
  const pick = await pickCodec(outW, outH, bitrate);
  const output = new Output({ format: pick.format, target: new BufferTarget() });
  const conv = await Conversion.init({
    input: v.input, output, tracks: 'primary', showWarnings: false,
    video: {
      codec: pick.codec, bitrate, forceTranscode: true, allowTransformationMetadata: false,
      keyFrameInterval: 2, processedWidth: outW, processedHeight: outH, process,
    },
    // 容器允许时直接原样复制音轨；否则仅重编码一次
    audio: pick.codec === 'avc' ? {} : { codec: 'opus', bitrate: 192e3 },
  });
  if (!conv.isValid) throw new Error('无法转换该文件：' + conv.discardedTracks.map(t => t.reason).join('、'));
  // 看门狗：若解码器/编码器停止产出帧，避免永久卡死
  let last = performance.now(), stalled = false;
  conv.onProgress = p => { last = performance.now(); onProgress && onProgress(p); };
  const dog = setInterval(() => { if (performance.now() - last > 60000) { stalled = true; conv.cancel(); } }, 5000);
  if (signal) signal.addEventListener('abort', () => conv.cancel(), { once: true });
  try { await conv.execute(); }
  catch (e) { throw stalled ? new Error('处理已停止响应。' + DECODER_HELP) : e; }
  finally { clearInterval(dog); }
  if (stalled) throw new Error('处理已停止响应。' + DECODER_HELP);
  const blob = new Blob([output.target.buffer], { type: pick.mime });
  return { blob, ext: pick.ext, codec: pick.codec, bitrate };
}
