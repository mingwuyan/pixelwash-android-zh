package io.github.mehdiaasar.pixelwash;

import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.ai.edge.litert.Accelerator;
import com.google.ai.edge.litert.CompiledModel;
import com.google.ai.edge.litert.Environment;
import com.google.ai.edge.litert.TensorBuffer;

import java.util.List;

/**
 * MI-GAN 512 LiteRT 原生 GPU 推理（migan_fp16.tflite，16.3 MB，MIT）。
 * 输入 [1,4,512,512] = concat(mask-0.5, rgb*mask)，rgb in [-1,1]，mask 1=保留 / 0=修复；
 * 输出 [1,3,512,512] in [-1,1]，由 JS 侧合成回原帧。
 * 不依赖 WebView 的 WebGPU，直接调用安卓 GPU（ML Drift / OpenCL）。
 */
@CapacitorPlugin(name = "MiganLiteRt")
public class MiganLiteRtPlugin extends Plugin {
    private static final int S = 512;
    private static final int N = S * S;

    private CompiledModel model = null;
    private Environment env = null;
    private String backend = "unknown";
    private final Object lock = new Object();

    @PluginMethod
    public void init(PluginCall call) {
        new Thread(() -> {
            try {
                ensureModel();
                JSObject ret = new JSObject();
                ret.put("backend", backend);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("LiteRT 模型初始化失败：" + e.getMessage());
            }
        }).start();
    }

    private void ensureModel() throws Exception {
        synchronized (lock) {
            if (model != null) return;
            env = Environment.create(getContext());
            // GPU 优先，失败回退 CPU（部分设备不支持 ML Drift）
            try {
                model = CompiledModel.create(
                    getContext().getAssets(), "migan_fp16.tflite",
                    new CompiledModel.Options(Accelerator.GPU, Accelerator.CPU), env);
                backend = "gpu";
            } catch (Exception gpuErr) {
                model = CompiledModel.create(
                    getContext().getAssets(), "migan_fp16.tflite",
                    new CompiledModel.Options(Accelerator.CPU), env);
                backend = "cpu-fallback";
            }
        }
    }

    @PluginMethod
    public void inpaint(PluginCall call) {
        final String rgbB64 = call.getString("rgb");
        final String maskB64 = call.getString("mask");
        if (rgbB64 == null || maskB64 == null) {
            call.reject("rgb and mask are required");
            return;
        }
        new Thread(() -> {
            try {
                ensureModel();
                byte[] rgbBytes = Base64.decode(rgbB64, Base64.DEFAULT);
                byte[] maskBytes = Base64.decode(maskB64, Base64.DEFAULT);
                if (rgbBytes.length != 3 * N || maskBytes.length != N) {
                    throw new IllegalArgumentException("invalid tensor size");
                }
                // rgbBytes 为平面 CHW 布局：[0..N) = R, [N..2N) = G, [2N..3N) = B
                float[] input = new float[4 * N];
                for (int i = 0; i < N; i++) {
                    float m = (maskBytes[i] & 0xFF) / 255.0f;       // 1 keep, 0 erase
                    float r = (rgbBytes[i] & 0xFF) / 127.5f - 1.0f;
                    float g = (rgbBytes[N + i] & 0xFF) / 127.5f - 1.0f;
                    float b = (rgbBytes[2 * N + i] & 0xFF) / 127.5f - 1.0f;
                    input[i] = m - 0.5f;
                    input[N + i] = r * m;
                    input[2 * N + i] = g * m;
                    input[3 * N + i] = b * m;
                }
                // TensorBuffer 持有 native 句柄，每帧必须显式 close，
                // 否则长视频连续推理会在安卓上累积 native 内存并诱发读取/解码失败。
                List<TensorBuffer> inBuf = model.createInputBuffers();
                List<TensorBuffer> outBuf = model.createOutputBuffers();
                byte[] res;
                try {
                    inBuf.get(0).writeFloat(input);
                    model.run(inBuf, outBuf);
                    float[] out = outBuf.get(0).readFloat();
                    if (out.length < 3 * N) throw new IllegalStateException("unexpected output size");

                    // 输出同样按平面 CHW 返回，与 JS 侧读取一致
                    res = new byte[3 * N];
                    for (int i = 0; i < N; i++) {
                        float m = (maskBytes[i] & 0xFF) / 255.0f;
                        float rIn = (rgbBytes[i] & 0xFF) / 127.5f - 1.0f;
                        float gIn = (rgbBytes[N + i] & 0xFF) / 127.5f - 1.0f;
                        float bIn = (rgbBytes[2 * N + i] & 0xFF) / 127.5f - 1.0f;
                        float r = rIn * m + out[i] * (1.0f - m);
                        float g = gIn * m + out[N + i] * (1.0f - m);
                        float b = bIn * m + out[2 * N + i] * (1.0f - m);
                        res[i] = clampByte((r + 1.0f) * 127.5f);
                        res[N + i] = clampByte((g + 1.0f) * 127.5f);
                        res[2 * N + i] = clampByte((b + 1.0f) * 127.5f);
                    }
                } finally {
                    for (TensorBuffer b : inBuf) b.close();
                    for (TensorBuffer b : outBuf) b.close();
                }
                JSObject ret = new JSObject();
                ret.put("rgb", Base64.encodeToString(res, Base64.NO_WRAP));
                ret.put("backend", backend);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("LiteRT 推理失败：" + e.getMessage());
            }
        }).start();
    }

    private static byte clampByte(float v) {
        return (byte) Math.max(0, Math.min(255, Math.round(v)));
    }
}
