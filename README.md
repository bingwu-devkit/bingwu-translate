# Bingwu Translate

极简、极速、零摩擦的 AI 流式翻译与图片 OCR 工作台，基于 **Astro + Tailwind CSS v4 + DeepSeek API** 构建，面向高频效率用户，支持一键部署至 Vercel。

- GitHub: https://github.com/bingwu-devkit/bingwu-translate

## 核心特性

- **极速文本流式翻译**
  - 打开即聚焦、粘贴即时触发、手动输入 400ms 防抖且兼容中文输入法（IME）
  - 支持自动中英互译及简体中文、英文、日语、韩语、法语、德语、西班牙语
  - 提供 4 种翻译风格：标准、学术/技术、口语化、精炼润色
  - 实时 SSE 流式吐字，展示首字延迟（TTFT）与总耗时
- **图片流式翻译（DeepSeek Vision）**
  - 支持全局 `Ctrl/Cmd + V` 粘贴截图、拖入工作区或点击「传图」选择图片
  - 直接调用 `deepseek-flash` 多模态能力按自然阅读顺序流式直出译文，零废话、保留段落与代码结构
  - 切换目标语种或翻译风格后立即对当前图片重新翻译
- **专用图片 OCR（DeepSeek OCR）**
  - 图片态下可在右栏一键切换 **图片翻译 / 仅 OCR**（自动记忆偏好）
  - 对接 DeepSeek 官方 `/v1/tools/ocr`，支持「纯文本」与「保留排版（Markdown）」两种识别模式
  - 识别完成后支持一键 **送入翻译**，将提取文字填入左侧输入框微调并立即翻译
- **前端智能图片预处理**
  - 支持 PNG、JPEG、WebP、GIF（单张原图最大 15 MB）
  - 小图（≤ 2.5 MB 且长边 ≤ 2400px）无损直传以保障小字识别清晰度；大图在浏览器端自动等比缩放并压缩，稳控在 Vercel Serverless 请求体限制内
- **极简 Vercel Geist 双栏界面**
  - 零前端框架重依赖、三态主题切换（跟随系统 / 浅色 / 深色）、离线状态提示与完整键盘流体验

## 快捷键

| 快捷键 | 说明 |
| :--- | :--- |
| `/` 或 `Ctrl/Cmd + K` | 文本模式下快速聚焦并全选原文框 |
| `Ctrl/Cmd + V` | 粘贴文本即时翻译；粘贴截图自动进入或替换图片识别/翻译（图片态下粘贴文本自动切回文本翻译） |
| `Ctrl/Cmd + Enter` | 立即重新翻译当前文本，或重新执行当前图片翻译 / OCR |
| `Ctrl/Cmd + Shift + C` | 一键复制当前译文或 OCR 识别结果 |
| `Esc` | 清空当前内容并重置回到空白文本输入 |

## 快速开始

### 环境要求

- Node.js `>= 22.23.4`
- `pnpm`
- [DeepSeek API Key](https://platform.deepseek.com/)

### 本地运行

```bash
# 1. 克隆项目并安装依赖
git clone https://github.com/bingwu-devkit/bingwu-translate.git
cd bingwu-translate
pnpm install

# 2. 配置环境变量
cp .env.example .env
# 编辑 .env，填入你的 DEEPSEEK_API_KEY

# 3. 启动开发服务器（默认 http://localhost:4321）
pnpm dev
```

### 环境变量

| 变量名 | 必填 | 默认值 | 说明 |
| :--- | :---: | :--- | :--- |
| `DEEPSEEK_API_KEY` | 是 | - | DeepSeek API 密钥（仅服务端读取，不会暴露到前端） |
| `DEEPSEEK_BASE_URL` | 否 | `https://api.deepseek.com` | DeepSeek API 基础地址（OCR 接口要求支持 `/v1/tools/ocr`） |
| `DEEPSEEK_MODEL` | 否 | `deepseek-flash` | 翻译与图片视觉翻译使用的模型（图片翻译需模型支持多模态视觉输入） |

### 常用命令

| 命令 | 说明 |
| :--- | :--- |
| `pnpm dev` | 启动本地开发服务器 |
| `pnpm build` | 构建生产产物（`./dist/` 与 `.vercel/output/`） |
| `pnpm preview` | 本地预览构建结果 |

## API 路由

- **`POST /api/translate`**（SSE 流式输出）
  - 纯文本翻译：`{ text, targetLang, style }`（上限 5,000 字符）
  - 图片翻译：`{ imageDataUrl, targetLang, style }`（Base64 Data URL，调用 `deepseek-flash` 多模态）
- **`POST /api/ocr`**（JSON 输出）
  - 请求格式：`multipart/form-data`，包含 `file`（图片文件）与 `purpose`（`text_recognition` 或 `rich_layout_recognition`）
  - 转发至 `${DEEPSEEK_BASE_URL}/v1/tools/ocr`，自动清洗版面坐标标记后返回 `{ text, purpose, pageCount, empty }`

## 部署到 Vercel

项目已内置 `@astrojs/vercel` 适配器与 `vercel.json`：

1. 在 [Vercel](https://vercel.com/) 导入本 GitHub 仓库（自动识别为 Astro 项目）。
2. 在 Project Settings → Environment Variables 中添加 `DEEPSEEK_API_KEY`（可选配置 `DEEPSEEK_BASE_URL`、`DEEPSEEK_MODEL`）。
3. 触发部署即可上线。

## 项目结构

```text
.
├── public/
│   ├── favicon.svg
│   └── manifest.webmanifest
├── src/
│   ├── layouts/
│   │   └── Layout.astro          # 页面基础布局与防闪烁主题初始化
│   ├── lib/
│   │   ├── deepseek-server.ts    # 服务端环境变量与 JSON 响应辅助
│   │   ├── image-utils.ts        # 前端图片格式校验与 Canvas 智能压缩
│   │   └── translate-config.ts   # 语种、风格、图片/OCR 常量与提示词
│   ├── pages/
│   │   ├── index.astro           # 双栏翻译与 OCR 主界面
│   │   └── api/
│   │       ├── translate.ts      # 文本 & 图片流式翻译接口
│   │       └── ocr.ts            # DeepSeek 专用图片 OCR 接口
│   ├── scripts/
│   │   └── translator.ts         # 客户端状态机、粘贴/拖拽/快捷键交互
│   └── styles/
│       └── global.css            # Vercel Geist 主题令牌与组件样式
├── .env.example
├── astro.config.mjs
└── vercel.json
```
