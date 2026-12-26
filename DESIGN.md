---
version: alpha
name: Vercel 设计分析
description: 对 Vercel 设计语言的分析——Geist 系统。这是一种极简的「近白底 + 近黑字」开发者平台美学：单一墨色承载所有标题、行动按钮与边框，页面唯一允许的色彩是被限定在首屏内的多段网格渐变（青 / 蓝 / 紫 / 洋红 / 琥珀）。Geist Sans 用于字距紧凑的大标题，Geist Mono 用于技术性小标签，圆角胶囊状黑色按钮承担营销 CTA，而 6px 直角小按钮用于应用与导航控件。

colors:
  primary: "#171717"
  on-primary: "#ffffff"
  ink: "#171717"
  body: "#4d4d4d"
  mute: "#8f8f8f"
  faint: "#a1a1a1"
  hairline: "#ebebeb"
  hairline-soft: "#f2f2f2"
  canvas: "#fafafa"
  canvas-elevated: "#ffffff"
  link: "#0070f3"
  link-deep: "#0761d1"
  link-soft: "#d3e5ff"
  error: "#ee0000"
  error-deep: "#c50000"
  warning: "#f5a623"
  warning-soft: "#ffefcf"
  warning-deep: "#ab570a"
  violet: "#7928ca"
  violet-soft: "#d8ccf1"
  cyan: "#50e3c2"
  cyan-soft: "#aaffec"
  pink: "#ff0080"
  magenta: "#eb367f"
  gradient-develop-start: "#007cf0"
  gradient-develop-end: "#00dfd8"
  gradient-preview-start: "#7928ca"
  gradient-preview-end: "#ff0080"
  gradient-ship-start: "#ff4d4d"
  gradient-ship-end: "#f9cb28"

typography:
  display-xl:
    fontFamily: Geist, Arial, sans-serif
    fontSize: 48px
    fontWeight: 600
    lineHeight: 48px
    letterSpacing: -2.4px
  heading-lg:
    fontFamily: Geist, Arial, sans-serif
    fontSize: 32px
    fontWeight: 600
    lineHeight: 40px
    letterSpacing: -1.28px
  heading-md:
    fontFamily: Geist, Arial, sans-serif
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.4px
  label-sm:
    fontFamily: Geist, Arial, sans-serif
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: -0.28px
  mono-eyebrow:
    fontFamily: Geist Mono, ui-monospace, SFMono-Regular, Menlo, monospace
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0
  body-lg:
    fontFamily: Geist, Arial, sans-serif
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0
  body-md:
    fontFamily: Geist, Arial, sans-serif
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0
  body-sm:
    fontFamily: Geist, Arial, sans-serif
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0
  button-lg:
    fontFamily: Geist, Arial, sans-serif
    fontSize: 16px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0
  button-md:
    fontFamily: Geist, Arial, sans-serif
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0
  code:
    fontFamily: Geist Mono, ui-monospace, SFMono-Regular, Menlo, monospace
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0

rounded:
  none: 0px
  sm: 6px
  md: 12px
  lg: 16px
  pill-category: 64px
  pill: 100px
  full: 9999px

spacing:
  xxs: 4px
  xs: 8px
  sm: 12px
  md: 16px
  lg: 24px
  xl: 32px
  2xl: 40px
  3xl: 64px
  4xl: 96px
  section: 128px

components:
  nav-bar:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.body}"
    typography: "{typography.body-md}"
    borderColor: "{colors.hairline}"
    padding: "{spacing.sm} {spacing.lg}"
  nav-link:
    textColor: "{colors.body}"
    typography: "{typography.body-md}"
    rounded: "{rounded.full}"
    padding: "{spacing.xs} {spacing.sm}"
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.button-lg}"
    rounded: "{rounded.pill}"
    padding: "0px 14px"
  button-secondary:
    backgroundColor: "{colors.canvas-elevated}"
    textColor: "{colors.ink}"
    typography: "{typography.button-lg}"
    rounded: "{rounded.pill}"
    padding: "0px 14px"
  button-primary-sm:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.button-md}"
    rounded: "{rounded.sm}"
    padding: "0px 6px"
  button-ghost-sm:
    backgroundColor: "{colors.canvas-elevated}"
    textColor: "{colors.ink}"
    borderColor: "{colors.hairline}"
    typography: "{typography.button-md}"
    rounded: "{rounded.sm}"
    padding: "0px 6px"
  button-category-pill:
    backgroundColor: "{colors.canvas-elevated}"
    textColor: "{colors.ink}"
    typography: "{typography.button-md}"
    rounded: "{rounded.pill-category}"
    padding: "0px 16px"
  button-icon-circular:
    backgroundColor: "{colors.canvas-elevated}"
    textColor: "{colors.ink}"
    borderColor: "{colors.hairline}"
    typography: "{typography.body-lg}"
    rounded: "{rounded.full}"
    padding: "0px"
  text-input:
    backgroundColor: "{colors.canvas-elevated}"
    textColor: "{colors.ink}"
    borderColor: "{colors.hairline}"
    typography: "{typography.body-md}"
    rounded: "{rounded.sm}"
    padding: "{spacing.xs} {spacing.sm}"
  feature-card:
    backgroundColor: "{colors.canvas-elevated}"
    textColor: "{colors.ink}"
    borderColor: "{colors.hairline}"
    typography: "{typography.body-md}"
    rounded: "{rounded.md}"
    padding: "{spacing.lg}"
  feature-card-elevated:
    backgroundColor: "{colors.canvas-elevated}"
    textColor: "{colors.ink}"
    borderColor: "{colors.hairline}"
    typography: "{typography.body-md}"
    rounded: "{rounded.md}"
    padding: "{spacing.lg}"
  pricing-card:
    backgroundColor: "{colors.canvas-elevated}"
    textColor: "{colors.ink}"
    borderColor: "{colors.hairline}"
    typography: "{typography.body-md}"
    rounded: "{rounded.lg}"
    padding: "{spacing.xl}"
  code-block:
    backgroundColor: "{colors.canvas-elevated}"
    textColor: "{colors.ink}"
    borderColor: "{colors.hairline}"
    typography: "{typography.code}"
    rounded: "{rounded.md}"
    padding: "{spacing.md}"
  logo-strip:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.mute}"
    typography: "{typography.body-md}"
    padding: "{spacing.xl} {spacing.lg}"
  hero-band:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    typography: "{typography.display-xl}"
    padding: "{spacing.section} {spacing.lg}"
  cta-band:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    typography: "{typography.display-xl}"
    padding: "{spacing.4xl} {spacing.lg}"
  footer:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.body}"
    typography: "{typography.body-md}"
    borderColor: "{colors.hairline}"
    padding: "{spacing.3xl} {spacing.lg}"

---


## 概述

Vercel 的 Geist 系统是一套「做减法」的练习。页面像一张近白色的纸（`{colors.canvas}` — #fafafa），承载近黑色的墨字（`{colors.ink}` — #171717），几乎没有任何其他元素与之竞争。标题、正文、主按钮以及界定每张卡片的 1px 细边框，全部取自同一套墨色与灰色阶梯。唯一允许出现色彩的地方是首屏：一抹柔和的多段**网格渐变**（青、蓝、紫、洋红、琥珀）在标题后方或旁边晕开，构成品牌全部装饰语言。除此以外，处处克制。

排版承担了主要表现力。**Geist Sans** 以紧凑负字距的 600 字重设置大标题（首屏 h1 字距为 -2.4px），**Geist Mono** 则以小号大写「眉标」标注各个分区，宛如技术规格表。按钮按使用场景分为两种形态：营销 CTA 为全圆角的黑色**胶囊形**（`{rounded.pill}` — 100px，如「开始部署」/「预约演示」），而导航与应用内控件采用紧致的 6px 直角（`{rounded.sm}`，如「注册」/「登录」）。圆润的营销胶囊与方正的应用按钮之间的对比，本身就在明确提示你正处于哪种界面层级。

表面层次极轻。卡片为近白底上的纯白（`{colors.canvas-elevated}`），以 1px 细线（`{colors.hairline}` — #ebebeb）分隔，至多叠加一层若有若无的柔和阴影。功能区由这些细线卡片按精确网格排布，常配以同样墨白配色的细线节点图或代码编辑器插图。整页读起来像一份恰好在售卖产品的文档——克制、精准，且自信到只让一段渐变成为唯一点缀。

**核心特征：**
- 单一近黑墨色（`{colors.ink}`）在近白画布（`{colors.canvas}`）上承载标题、正文、主 CTA 与边框——几乎没有彩色装饰。
- 多段网格渐变（青 → 蓝 → 紫 → 洋红 → 琥珀）是唯一的装饰系统，且仅限于首屏。
- 按场景区分两种按钮形态：营销 CTA 用全圆角黑色**胶囊**（`{rounded.pill}`），导航 / 应用控件用 6px 直角（`{rounded.sm}`）。
- Geist Sans 用于紧字距展示字体（`{typography.display-xl}` 字距 -2.4px），Geist Mono 用于大写技术眉标（`{typography.mono-eyebrow}`）。
- 精确网格中的细线白卡（`{colors.hairline}` 配 `{colors.canvas-elevated}`）；层次靠 1px 边框加极浅阴影，绝不靠厚重投影。
- 经典的 Vercel 渐变三件套（develop / preview / ship）保留为具名强调色系统：`{colors.gradient-develop-start}`→end、preview、ship。
- 色块化页面节奏：带网格渐变的白色首屏 → 标志条 → 细线功能卡网格 → 代码编辑器区 → 模板卡片 → 黑字 CTA 区 → 灰色页脚。

## 色彩

> 分析来源页面：首页、AI Gateway 页、客户案例页与定价页。墨色 / 画布 / 细线三件套在每个页面反复出现；强调蓝（`{colors.link}`）出现在定价页，网格渐变色标集中于首屏。

### 品牌与强调色
- **墨色**（`{colors.primary}` / `{colors.ink}` — #171717）：定义品牌的近黑色。用于标题、主 CTA 填充、标志与最深一档文字。与 `{colors.on-primary}`（白色）搭配。
- **Vercel 蓝**（`{colors.link}` — #0070f3）：链接与强调蓝——行内链接、定价高亮、焦点提示。按下态加深为 `{colors.link-deep}`（#0761d1），浅色底为 `{colors.link-soft}`（#d3e5ff）。
- **紫**（`{colors.violet}` — #7928ca）、**青**（`{colors.cyan}` — #50e3c2）、**粉**（`{colors.pink}` — #ff0080）、**洋红**（`{colors.magenta}` — #eb367f）：彩色强调系，仅少量用于插图点缀和网格渐变色标，绝不作为界面底色。

### 表面色
- **画布**（`{colors.canvas}` — #fafafa）：默认页面背景，一切内容所依附的近白纸面。
- **抬升面**（`{colors.canvas-elevated}` — #ffffff）：纯白，用于从画布上抬起的卡片、按钮、输入框和代码块。
- **柔和细线表面**（`{colors.hairline-soft}` — #f2f2f2）：最浅的灰色填充，用于微弱交替面板与内嵌凹槽。

### 文字色
- **墨色**（`{colors.ink}` — #171717）：主标题与高强调文字。
- **正文**（`{colors.body}` — #4d4d4d）：标准段落与次级文案、导航链接。
- **弱化**（`{colors.mute}` — #8f8f8f）：较低强调的说明文字、标志条标签、元数据。
- **极淡**（`{colors.faint}` — #a1a1a1）：最低一档——占位符、禁用态标签。

### 边框
- **细线**（`{colors.hairline}` — #ebebeb）：每张卡片、输入框和分隔线上的 1px 边框——整个系统的结构性主力。

### 语义色
- **错误**（`{colors.error}` — #ee0000）：校验失败 / 破坏性操作，按下态加深为 `{colors.error-deep}`（#c50000）。
- **警告**（`{colors.warning}` — #f5a623）：提醒状态，配有柔和档 `{colors.warning-soft}` 与加深档 `{colors.warning-deep}`。
- **成功**复用 `{colors.link}`（#0070f3）——蓝色同时承担肯定 / 激活信号。

### 品牌渐变
三组具名的双色渐变构成 Vercel 传统渐变标识，作为插图与强调色晕保留：
- **Develop**：`{colors.gradient-develop-start}`（#007cf0）→ `{colors.gradient-develop-end}`（#00dfd8）——蓝到青。
- **Preview**：`{colors.gradient-preview-start}`（#7928ca）→ `{colors.gradient-preview-end}`（#ff0080）——紫到粉。
- **Ship**：`{colors.gradient-ship-start}`（#ff4d4d）→ `{colors.gradient-ship-end}`（#f9cb28）——红到琥珀。
三者融合后构成首屏的多段网格渐变。

## 排版

### 字体族
整套系统只使用 **Geist**——Vercel 自有字族。**Geist Sans**（回退 `Arial`）承担全部界面与正文；**Geist Mono** 用于代码、行内技术标记以及小号大写分区眉标。不引入第三种字体。Geist Sans 是干净的几何—人文无衬线体；若不可用，可用 **Inter** 替代，等宽体可用 **JetBrains Mono** 或 **IBM Plex Mono** 替代。

### 层级

| 令牌 | 字号 | 字重 | 行高 | 字距 | 用途 |
|---|---|---|---|---|---|
| `{typography.display-xl}` | 48px | 600 | 48px | -2.4px | 首屏大标题 |
| `{typography.heading-lg}` | 32px | 600 | 40px | -1.28px | 主要分区标题 |
| `{typography.heading-md}` | 20px | 600 | 28px | -0.4px | 子分区 / 卡片标题 |
| `{typography.label-sm}` | 14px | 500 | 20px | -0.28px | 强调标签、导航重点 |
| `{typography.mono-eyebrow}` | 12px | 500 | 16px | 0 | 大写 Geist Mono 分区眉标 |
| `{typography.body-lg}` | 16px | 400 | 24px | 0 | 引导段落、大号正文 |
| `{typography.body-md}` | 14px | 400 | 20px | 0 | 默认正文、导航链接、表格单元格 |
| `{typography.body-sm}` | 12px | 400 | 16px | 0 | 说明文字、脚注、元数据 |
| `{typography.button-lg}` | 16px | 500 | 20px | 0 | 营销胶囊按钮文字 |
| `{typography.button-md}` | 14px | 500 | 20px | 0 | 导航 / 应用按钮文字 |
| `{typography.code}` | 14px | 400 | 20px | 0 | 代码块、行内代码（Geist Mono） |

### 原则
- 展示型标题以紧凑负字距为标志——标题越大字距越紧（首屏 -2.4px，分区 -1.28px）。正文字距保持中性。
- 字重二元化：标题 600，按钮 / 标签 500，其余全部 400。没有细体或特粗体，也没有斜体。
- Geist Mono 只承担两种角色——代码，以及像规格表表头那样引出分区的小号大写眉标。

### 关于替代字体
Geist Sans 与 Geist Mono 均可免费获取（开源，由 Vercel / Google Fonts 提供）。若不可用，**Inter**（无衬线）与 **JetBrains Mono**（等宽）是最接近的开源替代；保持标题字重 600 与展示标题的负字距。

## 布局

### 间距系统
- **基础单位**：4px。刻度依次为 4 → 8 → 12 → 16 → 24 → 32 → 40 → 64 → 96 → 128px。
- **令牌**：`{spacing.xxs}` 4px · `{spacing.xs}` 8px · `{spacing.sm}` 12px · `{spacing.md}` 16px · `{spacing.lg}` 24px · `{spacing.xl}` 32px · `{spacing.2xl}` 40px · `{spacing.3xl}` 64px · `{spacing.4xl}` 96px · `{spacing.section}` 128px。
- **卡片内边距**为 `{spacing.lg}`–`{spacing.xl}`（24–32px）；**分区色带**纵向节奏为 `{spacing.4xl}`–`{spacing.section}`（96–128px）。
- **按钮内边距**仅设水平方向——营销胶囊 `0px 14px`，导航按钮 `0px 6px`——高度由行高而非上下内边距决定。

### 网格与容器
- 居中最大宽度容器（约 1200px），左右留白舒适；首屏与 CTA 色带内容居中。
- 功能区采用 2 列、3 列、4 列的细线卡片网格，窄屏时逐步收拢为单列。
- 定价页采用多列套餐网格；客户案例页采用标志 / 案例网格。

### 留白理念
留白本身即结构。近白画布与充裕的分区内边距承担分隔工作；卡片靠细线成组，而非厚重背景。页面呼吸感强——色带之间纵向间距大而卡片内部节奏紧凑。

### 响应式策略

#### 断点
| 名称 | 宽度 | 主要变化 |
|---|---|---|
| 手机 | ≤ 640px | 单列堆叠；导航 → 菜单触发按钮；首屏字号缩小；胶囊 CTA 占满整行 |
| 平板 | 768px | 2 列卡片网格；导航精简 |
| 笔记本 | 1024px | 3–4 列网格；完整导航行 |
| 桌面 | 1200px+ | 居中最大宽度容器，完整多列网格 |

#### 触控目标
营销胶囊 CTA（`{components.button-primary}`）与导航按钮依靠行高撑起的高度达到 44px 的 WCAG-AAA 目标。圆形图标按钮（`{components.button-icon-circular}`）保持足够点击面积。

#### 收拢策略
导航行收拢至菜单触发按钮之后；多列细线卡片网格重排为单列；代码编辑器与节点图插图采用缩放或横向滚动，而非缩至难以辨认；定价套餐网格改为纵向堆叠。

#### 图片行为
首屏网格渐变为可流畅缩放的 CSS/SVG 合成。功能插图（节点图、代码编辑器）为矢量 / HTML，墨白配色，缩放依然清晰。客户标志置于灰度条中。不使用厚重位图摄影。

## 层次与景深

| 层级 | 处理方式 | 用途 |
|---|---|---|
| 0 — 扁平 | 1px 细线（`{colors.hairline}`），无阴影 | 默认功能卡、输入框、分隔线、画布 |
| 1 — 轻语 | 边框 + `0px 1px 1px rgba(0,0,0,0.04)` 微阴影 | 略微抬起的卡片 |
| 2 — 悬浮 | 分层柔和阴影（`0px 2px 2px` + `0px 8px 16px -4px` 低透明度黑）+ 内嵌细线 | 菜单、弹窗、提示气泡 |

景深刻意极简。系统更偏好利落的 1px 细线加近白叠白的表面层级，而非阴影；表面确实需要悬浮时，采用精细分层、极低透明度的阴影叠加，而非单层厚重投影。

### 装饰性景深
首屏**网格渐变**是唯一的大气元素——品牌强调色在白色画布上柔和晕开。功能插图（墨色节点图、代码编辑器）在不引入色彩的前提下增添产品纵深感。其他地方不加光晕、不叠厚重渐变。

## 形状

### 圆角刻度

| 令牌 | 数值 | 用途 |
|---|---|---|
| `{rounded.none}` | 0px | 通栏色带、分隔线 |
| `{rounded.sm}` | 6px | 导航 / 应用按钮、输入框 |
| `{rounded.md}` | 12px | 功能卡、代码块 |
| `{rounded.lg}` | 16px | 定价卡、较大面板 |
| `{rounded.pill-category}` | 64px | 分类标签胶囊（AI 应用 / Web 应用） |
| `{rounded.pill}` | 100px | 营销 CTA 胶囊 |
| `{rounded.full}` | 9999px | 圆形图标按钮、头像、导航幽灵链接 |

圆角语言呈双峰分布：功能性控件为紧致 6px 直角，营销 CTA 与分类标签为全胶囊，内容卡片居中取 12–16px。

### 几何形态
卡片为 12–16px 圆角矩形；营销按钮与分类标签为全胶囊；图标按钮与头像为圆形。插图采用白底墨线的线性矢量图形。

## 组件

> 未记录悬停态。每项规格覆盖默认态以及（如已提取的）按下 / 激活态。变体以独立的 `components:` 条目存在。

### 导航

**`nav-bar`** — 顶部导航
- 背景 `{colors.canvas}`，底部细线 `{colors.hairline}`，文字 `{colors.body}`，字体 `{typography.body-md}`，内边距 `{spacing.sm} {spacing.lg}`。承载黑色字标、幽灵导航链接，以及右侧的「注册 / 登录」按钮。

**`nav-link`** — 单个导航项
- 正文灰文字 `{colors.body}`，字体 `{typography.body-md}`，全圆角点击区域 `{rounded.full}`，内边距 `{spacing.xs} {spacing.sm}`。未交互时透明。

### 按钮

**`button-primary`** — 黑色营销胶囊（「开始部署」「部署」）
- 背景 `{colors.primary}`，文字 `{colors.on-primary}`，字体 `{typography.button-lg}`，全圆角 `{rounded.pill}`（100px），内边距 `0px 14px`。

**`button-secondary`** — 白色营销胶囊（「预约演示」）
- 背景 `{colors.canvas-elevated}`，文字 `{colors.ink}`，字体 `{typography.button-lg}`，圆角 `{rounded.pill}`，内边距 `0px 14px`。与主按钮同为胶囊形，填充反色。

**`button-primary-sm`** — 紧凑黑色导航 CTA（「注册」）
- 背景 `{colors.primary}`，文字 `{colors.on-primary}`，字体 `{typography.button-md}`，紧致直角 `{rounded.sm}`（6px），内边距 `0px 6px`。

**`button-ghost-sm`** — 白色导航 / 应用按钮（「登录」「询问 AI」）
- 背景 `{colors.canvas-elevated}`，文字 `{colors.ink}`，1px 细线 `{colors.hairline}`，字体 `{typography.button-md}`，圆角 `{rounded.sm}`，内边距 `0px 6px`。

**`button-category-pill`** — 分类标签胶囊（「AI 应用」「Web 应用」「电商」）
- 背景 `{colors.canvas-elevated}`，文字 `{colors.ink}`，字体 `{typography.button-md}`，圆角 `{rounded.pill-category}`（64px），内边距 `0px 16px`。

**`button-icon-circular`** — 圆形图标 / 轮播控制
- 背景 `{colors.canvas-elevated}`，文字 `{colors.ink}`，1px 细线 `{colors.hairline}`，字体 `{typography.body-lg}`，圆角 `{rounded.full}`，无内边距。

### 输入框与表单

**`text-input`** — 默认表单字段
- 背景 `{colors.canvas-elevated}`，墨色文字 `{colors.ink}`，1px 细线 `{colors.hairline}`，字体 `{typography.body-md}`，圆角 `{rounded.sm}`，内边距 `{spacing.xs} {spacing.sm}`。

### 卡片与容器

**`feature-card`** — 扁平细线内容卡
- 背景 `{colors.canvas-elevated}`，1px 细线 `{colors.hairline}`，墨色文字 `{colors.ink}`，字体 `{typography.body-md}`，圆角 `{rounded.md}`，内边距 `{spacing.lg}`。主力网格单元，常含节点图或代码插图。

**`feature-card-elevated`** — 抬升卡片变体
- 与 `feature-card` 外观相同，增加用于菜单 / 精选卡片的 2 级悬浮阴影。

**`pricing-card`** — 定价套餐卡
- 背景 `{colors.canvas-elevated}`，1px 细线 `{colors.hairline}`，墨色文字 `{colors.ink}`，字体 `{typography.body-md}`，圆角 `{rounded.lg}`，内边距 `{spacing.xl}`。

**`code-block`** — 代码 / 终端表面
- 背景 `{colors.canvas-elevated}`，墨色文字 `{colors.ink}`，1px 细线 `{colors.hairline}`，等宽字体 `{typography.code}`，圆角 `{rounded.md}`，内边距 `{spacing.md}`。语法着色使用墨色与强调色系。

### 色带

**`logo-strip`** — 客户标志带
- 背景 `{colors.canvas}`，弱化文字 `{colors.mute}`，字体 `{typography.body-md}`，内边距 `{spacing.xl} {spacing.lg}`。一排灰度客户字标。

**`hero-band`** — 通栏首屏区
- 背景 `{colors.canvas}` 并叠加网格渐变，墨色文字 `{colors.ink}`，展示字体 `{typography.display-xl}`，内边距 `{spacing.section} {spacing.lg}`。

**`cta-band`** — 页尾行动号召带（「开始部署」）
- 背景 `{colors.canvas}`，墨色文字 `{colors.ink}`，展示字体 `{typography.display-xl}`，内边距 `{spacing.4xl} {spacing.lg}`，配 `{components.button-primary}` 胶囊按钮。

### 页脚

**`footer`** — 站点页脚
- 背景 `{colors.canvas}`，顶部细线 `{colors.hairline}`，正文灰文字 `{colors.body}`，字体 `{typography.body-md}`，内边距 `{spacing.3xl} {spacing.lg}`。字标下方为多列链接组。

## 该做与不该做

### 该做
- 保持画布近白（`{colors.canvas}`），让近黑墨色（`{colors.ink}`）承载标题、CTA 与边框——整套系统是黑白二重奏。
- 把色彩限定在首屏网格渐变与少量插图点缀；`{colors.link}` 仅用于链接与焦点。
- 按场景使用两种按钮形态：营销 CTA 用黑色胶囊（`{components.button-primary}`），导航 / 应用用 6px 直角（`{components.button-primary-sm}`）。
- 在考虑阴影之前先用 1px 细线（`{colors.hairline}`）界定卡片与输入框——扁平是默认态。
- 展示标题采用 Geist Sans 600 与紧凑负字距；分区用大写 Geist Mono 眉标（`{typography.mono-eyebrow}`）。
- 有意识地逐级使用灰色阶梯：`{colors.ink}` → `{colors.body}` → `{colors.mute}` → `{colors.faint}`。

### 不该做
- 不要用强调色填充大块表面——紫 / 青 / 粉 / 蓝只存在于渐变与插图中，不作为界面底色。
- 不要在同一场景混用按钮形态——营销 CTA 保持胶囊，应用 / 导航控件保持 6px 直角。
- 不要堆叠阴影——层次是 1px 细线，至多叠加精细的低透明度阴影组合。
- 不要用纯黑（`#000000`）排正文——品牌墨色是 #171717，正文递进至 `{colors.body}`。
- 不要加入第二套装饰系统——网格渐变是唯一点缀，其余皆为白底墨字。
- 不要放开展示字距——大号 Geist 标题天生需要紧凑负字距。
