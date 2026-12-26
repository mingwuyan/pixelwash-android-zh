#!/usr/bin/env python3
"""根据同一套 SVG 设计生成 Pixelwash 全部图标、安卓启动器 / 启动画面及 Google Play 宣传图。

需要 rsvg-convert（brew install librsvg）和 Pillow。在仓库根目录运行：python3 tools/make_icons.py
"""
import io, os, subprocess
from PIL import Image, ImageDraw, ImageFilter, ImageFont

GRAD = ('<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#007cf0"/>'
        '<stop offset=".5" stop-color="#7928ca"/><stop offset="1" stop-color="#ff0080"/></linearGradient>')
WAVES = ('<path d="M6 15.5c2.2-1.6 3.8-1.6 6 0s3.8 1.6 6 0M6 10.5c2.2-1.6 3.8-1.6 6 0s3.8 1.6 6 0" '
         'stroke="#fff" stroke-width="1.8" fill="none" stroke-linecap="round"/>')
def svg(shape, scale=1):
    w = WAVES if scale == 1 else f'<g transform="translate(12 12) scale({scale}) translate(-12 -12)">{WAVES}</g>'
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><defs>{GRAD}</defs>{shape}{w}</svg>'

ROUNDED = svg('<rect x="1" y="1" width="22" height="22" rx="6" fill="url(#g)"/>')   # 网页图标、旧版启动器、启动画面
FULL = svg('<rect width="24" height="24" fill="url(#g)"/>')                          # Play 商店（由商店自行圆角）
SAFE = svg('<rect width="24" height="24" fill="url(#g)"/>', 0.7)                     # 可自适应 / 可遮罩图标：波纹位于安全区内
ROUND = svg('<circle cx="12" cy="12" r="11" fill="url(#g)"/>')                       # 旧版圆形启动器

def render(src, size):
    png = subprocess.run(['rsvg-convert', '-w', str(size), '-h', str(size), '-f', 'png'],
                         input=src.encode(), capture_output=True, check=True).stdout
    return Image.open(io.BytesIO(png)).convert('RGBA')

def save(im, path):
    os.makedirs(os.path.dirname(path), exist_ok=True); im.save(path, optimize=True); print('已写出', path, im.size)

# ---- 网站
save(render(ROUNDED, 192), 'public/icons/icon-192.png')
save(render(ROUNDED, 512), 'public/icons/icon-512.png')
save(render(SAFE, 512), 'public/icons/icon-512-maskable.png')
with open('public/icons/icon.svg', 'w') as f: f.write(ROUNDED)

# ---- 安卓启动器（108dp 自适应前景；波纹位于 66dp 安全区内）
RES = 'android/app/src/main/res'
for d, s in {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}.items():
    save(render(SAFE, round(108 * s)), f'{RES}/mipmap-{d}/ic_launcher_foreground.png')
    save(render(ROUNDED, round(48 * s)), f'{RES}/mipmap-{d}/ic_launcher.png')
    save(render(ROUND, round(48 * s)), f'{RES}/mipmap-{d}/ic_launcher_round.png')

# ---- 安卓启动画面：标志为短边的 22%，居中，沿用原有浅色背景
for d, (w, h) in {'drawable': (480, 320), 'drawable-land-mdpi': (480, 320), 'drawable-land-hdpi': (800, 480),
                  'drawable-land-xhdpi': (1280, 720), 'drawable-land-xxhdpi': (1600, 960), 'drawable-land-xxxhdpi': (1920, 1280),
                  'drawable-port-mdpi': (320, 480), 'drawable-port-hdpi': (480, 800), 'drawable-port-xhdpi': (720, 1280),
                  'drawable-port-xxhdpi': (960, 1600), 'drawable-port-xxxhdpi': (1280, 1920)}.items():
    im = Image.new('RGB', (w, h), (250, 250, 250))
    n = round(min(w, h) * 0.22); logo = render(ROUNDED, n)
    im.paste(logo, ((w - n) // 2, (h - n) // 2), logo)
    save(im, f'{RES}/{d}/splash.png')

# ---- Play 商店：512 图标（满幅正方形，商店自行圆角）及 1024×500 宣传大图
save(render(FULL, 512).convert('RGB'), 'store/play/icon-512.png')
W, H = 1024, 500
fg = Image.new('RGB', (W, H), (10, 10, 10))
glow = Image.new('RGB', (W, H), (10, 10, 10)); g = ImageDraw.Draw(glow)
for (x, y, r, c) in [(760, 120, 230, (0, 124, 240)), (900, 330, 210, (121, 40, 202)), (640, 420, 190, (255, 0, 128)), (980, 60, 120, (249, 203, 40))]:
    g.ellipse((x - r, y - r, x + r, y + r), fill=c)
fg = Image.blend(fg, glow.filter(ImageFilter.GaussianBlur(110)), 0.55)
logo = render(ROUNDED, 168); fg.paste(logo, (72, (H - 168) // 2 - 70), logo)
FONT = 'node_modules/@fontsource/geist-sans/files/geist-sans-latin-{}-normal.woff'
d = ImageDraw.Draw(fg)
d.text((72, 300), 'Pixelwash', font=ImageFont.truetype(FONT.format(600), 92), fill=(255, 255, 255))
# 注：Geist Sans 拉丁字体不含中文字形，宣传图副标题需保持拉丁文本以免渲染为缺字方框；
# 如需中文宣传图，请先将 FONT 替换为支持中文的字体文件再改写下面这句文案。
d.text((76, 408), 'Remove watermarks. Upscale videos. On your device.', font=ImageFont.truetype(FONT.format(400), 30), fill=(200, 200, 200))
save(fg, 'store/play/feature-graphic-1024x500.png')
