# Pixelwash

**在你自己的设备上**去除水印并增强视频画质：可在浏览器中使用，也可安装安卓应用。不上传任何内容、无需注册账号，免费且开源（MIT 协议）。

**项目主页：** https://mehdiaasar.github.io/pixelwash/ · **安卓版：** [最新 Release 下载 APK](https://github.com/mehdiaasar/pixelwash/releases/latest)

## 两大工具

### 1. 水印去除
1. 打开视频。Pixelwash 会扫描约 40 帧查找静态叠加层并给出建议选区；你也可以手动拖框标出水印。
2. **自动反解**会在约 60 帧上测算水印参数。半透明水印建模为 `observed = (1 − a)·picture + a·W`：由周围像素推测选区下的背景（调和填充），通过三通道搜索求得水印颜色 `W`，再用最小二乘逐像素求出透明度 `a`。随后反解混合公式 `picture = (observed − a·W)/(1 − a)`，还原被遮挡的真实像素，而不是简单涂糊。若水印为不透明，则按周围内容补全（pull-push 修复）。
3. **填充不透明 Logo** 跳过测算，直接按周围内容填满选区。
4. 结果提供处理前/处理后对比滑块和「残留」评分（以 8 位色阶表示仍可测出的水印图案强度）。

已保存的水印会按视频尺寸记录在浏览器本地（`localStorage`），下次遇到同样尺寸的视频可自动识别。

### 2. 画质增强
- **经典算法**（默认，无 AI）：Lanczos-3 缩放 + 自适应对比度锐化，可选保边降噪。预设涵盖短视频 / Reels（1080×1920）、竖屏 4K、1080p、4K 和 2×。宽高比不同时等比适配并以模糊背景填充留白，不会出现黑边。
- **AI 混合**（可选）：Real-ESRGAN `realesr-animevideov3`（×4，120 万参数）通过 ONNX Runtime 在浏览器中运行（优先 WebGPU，回退 WASM），采用重叠分块推理，并与经典结果按 50/50（可调）混合，使 3D 卡通角色保留自然明暗而非变成扁平的 2D 描边。每一帧都会将其色彩对齐回经典结果。当输出与原尺寸相同时，会先将源画面缩至一半再由 AI 重建，有助于改善偏软、已被放大的视频。

两个工具均保持原始帧率、原样复制音轨，并以适合上传的码率编码为 H.264（MP4）（1080×1920 约 9 Mbps，4K 约 37 Mbps）。不支持 H.264 编码的浏览器会回退为 VP9（WebM）。

## 实现方式
| 模块 | 技术方案 |
|---|---|
| 解码 / 编码 / 封装 | [Mediabunny](https://mediabunny.dev)，基于 WebCodecs |
| 图像处理 | WebGL2 着色器（Lanczos、CAS、反混合、pull-push 修复、混合） |
| 水印参数拟合 | 纯 JavaScript，基于抽样帧 |
| AI | ONNX Runtime Web + 由官方 ncnn 版本转换的 Real-ESRGAN 模型（`tools/convert_realesrgan.py`，与原生程序对比验证达 48 dB PSNR） |
| 安卓版 | Capacitor 8：将同一套网页应用打包进 APK，在手机本地处理；结果通过小型原生 MediaStore 插件直接保存至相册（Movies/Pixelwash），另设「分享」按钮 |

需要支持 WebCodecs 与 WebGL2 的浏览器：桌面或安卓上较新版本的 Chrome、Edge、Opera；安卓应用需要 Android 10+ 与较新的 Android System WebView。Safari 与 Firefox 的支持情况视版本而定。

**处理速度（M1 Pro，720×1280 → 1080×1920）：** 经典算法约为实时 2 倍速；AI 混合在 WebGPU 下约每帧 2 秒。手机更慢，运行 AI 前建议先点「预览当前帧」。

## 开发
```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # 生成静态站点至 dist/
```
构建安卓版（需要 JDK 21 与 Android SDK）：
```bash
npm run build && npx cap sync android
cd android && ./gradlew assembleDebug     # 产物位于 app/build/outputs/apk/debug/
```
图标、启动器与启动画面以及 Google Play 宣传图均由 `python3 tools/make_icons.py` 根据同一套 SVG 设计生成。Google Play 上架文案、问卷答案与图片位于 [`store/play/`](store/play/LISTING.md)；隐私政策见 [`public/privacy.html`](https://mehdiaasar.github.io/pixelwash/privacy.html)。

发布签名读取 `android/keystore.properties`（未提交）或 `PW_KEYSTORE*` 环境变量。每次推送到 `main` 分支时，GitHub Actions 会部署网站；安卓构建流程为手动触发，需要 `.github/workflows/android.yml` 顶部列出的签名密钥，目前版本均在本地签名。

已在三星 Galaxy S25 Ultra（Android 17、WebView 156）上验证：支持 H.264 与 HEVC 输入、两项功能、4K 输出以及 AI 混合（540×960 下约每帧 2 秒）。

## 合规使用
请仅去除你拥有版权或已获授权视频中的水印。部分平台会添加可见标识以标注 AI 生成或经过编辑的内容，发布时可能需要保留该标识；Pixelwash 不内置任何公司水印的模板。

## 开源协议
MIT 协议。第三方声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
