<div align="center">

<img src="docs/images/hero-banner.jpg" alt="Pindo — 拼豆图纸生成器" width="100%" />

<h1>Pindo — 拼豆图纸工作室</h1>

<p>
  <strong>本地优先的拼豆图纸生成、无色号图纸识别与色号高亮工具，内置 Oklab + CIEDE2000 感知色彩引擎。</strong>
</p>

<p>
  <a href="README.md">English</a> · <strong>简体中文</strong>
</p>

<p>
  <a href="https://pindo.wiki"><img src="https://img.shields.io/badge/在线体验-pindo.wiki-ec4899?style=flat-square" alt="在线体验" /></a>
  <a href="https://github.com/LunarXuan/Pindo/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/LunarXuan/Pindo/ci.yml?branch=main&style=flat-square&label=CI" alt="CI 状态" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/开源协议-GPL--3.0--only-2563eb?style=flat-square" alt="GPL-3.0-only" /></a>
  <img src="https://img.shields.io/badge/Next.js-16%20静态导出-111827?style=flat-square&logo=nextdotjs&logoColor=white" alt="Next.js 16" />
  <img src="https://img.shields.io/badge/隐私安全-100%25%20纯本地计算-10b981?style=flat-square" alt="100% 纯本地计算" />
</p>

<p>
  <a href="https://pindo.wiki"><strong>立即在线体验 (pindo.wiki)</strong></a> ·
  <a href="#效果示例">效果示例</a> ·
  <a href="#感知色彩引擎">色彩引擎</a> ·
  <a href="#支持品牌色板">支持色板</a> ·
  <a href="#快速开始">快速开始</a>
</p>

</div>

---

## 项目简介

**Pindo** 是一款本地优先（Local-First）的拼豆图纸工具，既能将照片、二次元插画和像素图一键转为可直接照拼的带色号拼豆图纸，也能识别已有图纸（无论是否带网格或色号文字），自动补全网格、色号标注与用量统计，并支持按色号交互高亮辅助拼豆。

所有图像解码与算法计算均在**浏览器本地**通过 Canvas API 与 Typed Arrays 完成，不会上传你的任何原图到服务器。

<div align="center">
  <img src="docs/images/app-workspace.png" alt="Pindo 桌面工作台实机截图" width="100%" />
  <br />
  <sub><em>Pindo 工作台实机界面：左侧原图预览、品牌与 4 档抖动参数控制，右侧实时带网格色号图纸与用量统计。</em></sub>
</div>

---

## 效果示例

### 原图 → 标准拼版带色号图纸

上传任意插画或照片即可自动生成适配标准 `29×29` 拼豆板的图纸，清晰标注品牌色号、5×5 辅助粗线与每种颜色的精准用量统计。

<div align="center">
  <img src="docs/images/showcase-pipeline.png" alt="原图到 29x29 MARD 拼豆图纸生成对比" width="100%" />
  <br />
  <sub><em>由 Pindo 真实 Oklab + CIEDE2000 引擎生成的 29×29（1 块标准拼版）MARD 图纸示例（14 色，共 841 颗）。</em></sub>
</div>

### 4 档线性光与有序网点抖动对比

针对不同画风自由切换抖动策略——从干净利落的平涂色块，到照片级的线性光平滑过渡、二次元插画专用的干净高光抖动，以及复古像素网点：

<div align="center">
  <img src="docs/images/showcase-dithering.png" alt="关闭、Floyd-Steinberg、Atkinson 与 4x4 Bayer 四档抖动对比" width="100%" />
  <br />
  <sub><em>同一张 44×44 图纸在 14 色 MARD 限色条件下，4 种抖动模式的真实输出对比。</em></sub>
</div>

---

## 核心功能

| 功能模块 | 说明 |
| --- | --- |
| **图片生成图纸** | 支持 `写实 / 主色 / 清晰` 三种创作模式、小图自动主体裁切与孤立噪点清理，兼顾插画描边清晰度与照片渐变还原。 |
| **纯色背景抠除 & 轮廓描边** | 可选四边连通 Flood-Fill 去除纯色背景（支持边缘容差微调且不占限色名额）；可选`收敛边缘杂色`或`外扩贴纸包边`勾边，支持黑、白、智能同色系深色与自选色号。 |
| **画布手动改色工作台** | 内置 `拖拽 / 画笔 / 填充（含整图替色）/ 橡皮（含区域连擦）/ 吸管` 五件套、当前用色与全品牌色板搜索抽屉，以及 40 步笔触级撤销/重做。 |
| **拼豆图纸识别** | 自动检测印刷网格（无网格时按目标颗数均分），在 Oklab 空间抗文字干扰取色并聚类映射至所选品牌色板。 |
| **图纸色号高亮 & 缺豆替色** | 上传或载入图纸后点击单个/多个色号实时高亮，支持直接在高亮页筛选排除缺货色系/单色并自动感知替换为相近可用豆色。 |
| **按颗尺寸与有效豆量统计** | 自由设定 1–200 颗宽高、支持比例锁定，实时统计色号种类、有效颗数与抠底省去的空豆数量。 |
| **高清导出与专注模式** | 一键导出带网格、色号和用量图例的高清 PNG / PDF 图纸与用量 CSV，并提供 `/focus` 专注拼豆视图。 |
| **多端本地运行** | 支持纯静态网页、PWA 离线资源、Windows 双击一键启动脚本（`启动 Pindo.cmd`）以及 Capacitor 8 Android 打包。 |

---

## 感知色彩引擎

Pindo 针对真实拼豆色板（尤其是 291 色高密度色板）专门重构了感知色彩管线，告别传统 RGB 欧氏距离偏色与硬分桶分裂问题：

1. **Oklab 粗筛 + 完整 CIEDE2000 精排**（[`color-matcher.ts`](lib/engine/color-matcher.ts)）
   - 基于 `WeakMap` 预计算色板的 Oklab / CIELAB 扁平 TypedArray 并内置 RGB 查找缓存。
   - 先在感知均匀的 **Oklab** 空间快速筛选 Top-20 候选色，再以完整的 **Sharma 2005 CIEDE2000** 公式（含零彩度中性灰 `C1'·C2'=0` 边界修正）精排锁定最优色号。
2. **线性光误差扩散 + 单遍直出**（[`dithering.ts`](lib/engine/dithering.ts)）
   - **平滑（Floyd-Steinberg）**与**清晰（Atkinson）**均在**线性光空间**配合蛇形扫描进行误差扩散，避免 sRGB 非线性伽马导致的暗部偏灰与斜向条纹。
   - **网点（4×4 Bayer）**按色板密度自适应调节抖动幅度，呈现规整复古的像素点阵质感。
3. **Oklab 最小感知误差限色**（[`palette-limit.ts`](lib/engine/palette-limit.ts)）
   - 按 `像素数 × ΔE_Oklab × 彩度显著度` 贪心合并最相近的冗余底色，同时保护画面实际使用的最暗描边色、最亮高光色与高饱和点缀色，防止大面积背景挤掉围巾、腮红等亮色细节。
4. **抗文字 / 抗压缩图纸识色**（[`pattern-recognition.ts`](lib/engine/pattern-recognition.ts)）
   - 单元格取色采用**外环加权 + Oklab 3×3×3 邻域寻峰 + 内点中位数**，自动避开格子中央印刷的黑/白色号文字与反光噪点。
   - 内置**保守白平衡保护**（干净数字截图严格零改动，仅对明显偏黄/偏冷的纸质翻拍做温和纠偏），再经 **Oklab 自适应跨格聚类** 消除 6-bit RGB 边界分裂与 JPEG 杂色。

---

## 支持品牌色板

| 品牌 | 色号数 | 说明 |
| --- | :---: | --- |
| **MARD** | 291 | 全系列色板（`A`–`ZG`） |
| **COCO** | 291 | 全套对应色板 |
| **盼盼（Panpan）** | 291 | 全套对应色板 |
| **咪小窝（Mixiaowo）** | 291 | 全套对应色板 |
| **漫漫（Manman）** | 290 | 全套对应色板 |
| **Perler** | 70 | 标准 Perler 拼豆色板 |
| **Hama** | 50 | 标准 Hama Midi 色板 |
| **Artkal S** | 35 | Artkal 5mm S 系列色板 |

---

## 隐私与安全模型

- **零后端、零上传**：图片解码、裁切、色彩匹配、图纸识别与 PNG/PDF 导出均在本地浏览器完成。
- **仅监听本机回环**：内置本地静态服务器 `server.mjs` 默认仅绑定 `127.0.0.1`。
- **无追踪统计**：无登录账号、无埋点上报，静态资源加载后可离线运行。

---

## 快速开始

### 方式一：直接在线使用

打开 **[pindo.wiki](https://pindo.wiki)** 即可直连使用，无需安装（海外备用地址：[pindo-eight.vercel.app](https://pindo-eight.vercel.app)）。

### 方式二：Windows 一键启动

克隆或下载仓库后，直接双击 **`启动 Pindo.cmd`**。首次运行会自动安装锁定版本依赖、构建静态页面并在浏览器打开本地地址。

### 方式三：本地开发运行

需要 **Node.js 20+**（推荐 Node 24）。

```bash
git clone https://github.com/LunarXuan/Pindo.git
cd Pindo
npm ci
npm run dev
```

浏览器访问 <http://localhost:3000>。

### 方式四：本地生产构建

```bash
npm ci
npm run build
node server.mjs --open
```

静态文件将生成至 `out/` 目录。

### 方式五：Android 打包（Capacitor 8）

```bash
npm run android:add   # 首次生成 Android 工程
npm run android:sync
npm run android:open
```

详细步骤见 [ANDROID.md](ANDROID.md)。Android 签名密钥（`*.jks`）属于敏感文件，请仅保存在本地，切勿提交到仓库。

---

## 开发命令与项目结构

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 启动 Next.js 16 开发服务器 |
| `npm run build` | 类型检查并静态导出至 `out/` |
| `npm test -- --run` | 运行 Vitest 算法单元测试（7 组共 26 项测试） |
| `npm run lint` | 运行 ESLint 代码规范检查 |
| `npm run android:sync` | 构建并同步网页资源至 Capacitor Android 工程 |

```text
├── app/                      # 主工作台（/）与专注模式（/focus）页面
├── components/               # 上传、参数面板、图纸预览、用量统计、色号高亮与导出组件
├── docs/images/              # README 横幅、工作台实机截图与算法效果对比图
├── lib/
│   ├── engine/               # 缩放、Oklab+CIEDE2000 匹配、线性光抖动、限色、识色与单元测试
│   ├── export/               # PNG 与 PDF 图纸导出模块
│   ├── data/palettes/        # 8 大品牌编译后的 JSON 色板数据
│   ├── i18n/                 # 中英文界面文案
│   └── native/               # Capacitor 相册保存桥接
├── public/                   # PWA 清单、Service Worker 与应用图标
├── scripts/                  # 色板编译与图标生成脚本
└── server.mjs                # 零外部依赖的本机静态服务器（127.0.0.1）
```

---

## 参与贡献与社区

欢迎提交 Issue 与 Pull Request。涉及色彩引擎或识色算法的改动，请同步补充 `lib/engine/*.spec.ts` 单元测试，并确保 `npm run lint`、`npm test -- --run` 与 `npm run build` 全部通过。

- **社区友链**：[LINUX DO](https://linux.do/) — 欢迎加入社区，共同探讨 IT 技术与开源项目。

## 许可证

版权所有 © 2026 LunarXuan。  
本项目依据 [GNU 通用公共许可证第 3 版（GPL-3.0-only）](LICENSE) 开源授权。
