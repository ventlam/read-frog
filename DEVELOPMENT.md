# Skim AI — 开发文档

> 从零到 Chrome Web Store 发布的完整记录

## 项目概览

**Skim AI** 是一个 AI 增强浏览器插件，核心功能是 YouTube 视频智能摘要和 Google 搜索增强。基于开源项目 [Read Frog](https://github.com/mengxi-ream/read-frog)（翻译插件）fork 而来，在其现代技术栈上叠加了 AI 摘要能力。

![Skim AI Icon](https://s.draftai.cn/vent/128.png)

### 为什么做这个项目

1. **长视频消费痛点**：经常看 Invest Like the Best、CNBC 等 1-2 小时的投资访谈，需要快速提取核心观点
2. **现有工具不足**：Glarity 等工具对长视频支持差（单次 LLM 调用、transcript 截断、分割粗糙）
3. **技术验证**：验证 Two-pass 分割算法 + 并行摘要在浏览器扩展场景的可行性

### 技术栈

| 层   | 技术                                                         |
| ---- | ------------------------------------------------------------ |
| 框架 | WXT (Web Extension Toolkit) + Manifest V3                    |
| 前端 | React 19 + TypeScript                                        |
| AI   | Vercel AI SDK (`generateObject` / `generateText`)            |
| 构建 | Vite + pnpm                                                  |
| 样式 | Shadow DOM 隔离 + 自定义 CSS 变量                            |
| 字幕 | Read Frog 的 YoutubeSubtitlesFetcher（POT token + XHR 拦截） |

---

## 开发流程

### Phase 1: 技术选型与 Fork

**目标**：找一个现代的浏览器扩展基座，避免从零搭建 MV3 + React + 消息通信等基础设施。

**评估过程**：

- 对比了 Glarity（功能全但代码老旧）、BrainyAI（不符合需求）、Read Frog（WXT + React 19 + AI SDK，架构现代）
- Read Frog 是 GPL-3.0 开源，允许 fork 修改分发
- 最终决定 fork Read Frog，在其翻译引擎上叠加摘要功能

**工具**：Claude Code（代码分析、方案对比）

### Phase 2: 品牌设计

**Skim AI 设计系统**：

- 品牌色：Deep Forest `#0B3B30` + Acid Lime `#D2F26C`
- 字体：Instrument Serif（标题）+ General Sans（正文）+ JetBrains Mono（代码/时间戳）
- 图标：深色圆角矩形底 + 三条线（骨白/酸柠绿/骨白）象征"划重点"

**完成的品牌工作**：

- 替换全部 9 个 locale 文件的名称/描述
- 生成 16/32/48/96/128 px 图标
- 设计 Shadow DOM 内的完整 CSS 变量系统

### Phase 3: YouTube 视频摘要

这是核心功能，也是开发中迭代最多的部分。

#### 3.1 Transcript 获取（最大技术挑战）

YouTube 不提供公开的字幕 API，获取 transcript 经历了多次迭代：

| 尝试 | 方法                                                   | 结果                                         |
| ---- | ------------------------------------------------------ | -------------------------------------------- |
| 1    | Fetch YouTube 页面 HTML，正则提取                      | 返回 LOGIN_REQUIRED                          |
| 2    | Content script 直接读 `window.ytInitialPlayerResponse` | 隔离世界限制，无法访问                       |
| 3    | 注入 `<script>` 标签到页面                             | 安全策略阻止                                 |
| 4    | InnerTube API 直接调用                                 | 需要 POT token，请求被拒                     |
| 5    | 创建 MAIN world bridge 脚本                            | **短视频成功**，长视频失败（POT token 缺失） |
| 6    | `Object.defineProperty` 拦截 `ytInitialPlayerResponse` | 仍然无法稳定获取                             |
| 7    | **复用 Read Frog 的 `YoutubeSubtitlesFetcher`**        | **完全解决**                                 |

**关键教训**：Read Frog 已有成熟的字幕获取系统（POT token 处理、XHR 拦截、player state 等待、自动重试），不应该自己重写。

#### 3.2 摘要生成演进

**V1 — 单次调用 + Markdown 解析**

- 把 transcript 一次性发给 LLM，要求返回 Markdown
- 问题：不同语言输出的 Markdown 格式不一致，解析频繁失败

**V2 — 单次调用 + JSON Schema (generateObject)**

- 切换到 Vercel AI SDK 的 `generateObject`，用 JSON Schema 约束输出
- 解决了格式问题，但长视频（>15min）内容被截断（transcript 限制 12000 字符）

**V3 — 时长自适应 Schema**

- 根据视频时长动态调整 Schema：短视频 4-6 chapters，中等 8-12，长视频 3-5 Acts + sections
- 问题：单次调用对长视频仍然太粗，且 transcript 截断导致只覆盖前 20 分钟

![V3 TL;DR 视图](https://s.draftai.cn/vent/6.png)

![V3 Chapters Acts 视图](https://s.draftai.cn/vent/7.png)

**V4 — Two-pass 并行架构（最终方案）**

```
Pass 1 (结构发现):
  输入: 完整 transcript (200k chars)
  输出: 8-20 个时间段边界 + 标题 + TL;DR + Highlights
  特点: 轻量，只做分割不做详细分析

Pass 2 (并行深挖):
  对每个段落:
    输入: 该段时间范围的 transcript 片段
    输出: 1-2 句摘要 + 3-6 个带时间戳的详细要点
  特点: Promise.all 并行，每段独立，质量高
```

![Two-pass Chapters 视图](https://s.draftai.cn/vent/17.png)

![展开的 Key Points](https://s.draftai.cn/vent/18.png)

#### 3.3 与 Glarity 的对比

同一个 1h22m 视频，相同的 DeepSeek v4 模型：

![Glarity 输出](https://s.draftai.cn/vent/10.png)

![Skim AI 最终输出](https://s.draftai.cn/vent/12.png)

Glarity 使用单次调用 + Claude-200k，输出更详细但无结构化 JSON。Skim AI 的 Two-pass 方案输出结构化章节，且支持点击时间戳跳转。（v0.1.3 发现 Two-pass 在长视频上只覆盖开头部分，已改为 V5 固定时间窗 map-reduce，见文末 2026-11-24 记录。）

### Phase 4: Google 搜索增强

在 Google/Bing/DuckDuckGo 搜索结果页的右侧栏插入 AI 摘要面板：

- 自动提取搜索结果的标题和摘要
- 发送给 LLM 生成综合答案（带来源引用 [1] [2]）
- 支持追问

**技术要点**：

- 匹配多个 Google 域名（.com, .co.uk, .co.jp, .com.sg 等）
- `#rhs` 侧栏不存在时 fallback 到 `#rcnt` 或 fixed 定位
- MutationObserver 等待搜索结果 DOM 加载

### Phase 5: 翻译引擎改进

在 Read Frog 基础上修复了两个问题：

1. **Shadow DOM 穿透**：Read Frog 的 DOM walker 会进入 Shadow DOM 翻译 Skim AI 面板内容 → 在 `traversal.ts` 加 `notranslate` class 检查
2. **中文重复翻译**：CJK 字符比例检测（>30% = 已是目标语言），跳过翻译

### Phase 6: Chrome Web Store 发布

![Store Listing 页面](https://s.draftai.cn/vent/20.png)

**准备材料**：

- 128px 图标（24-bit PNG, no alpha）
- 5 张 1280x800 截图（从开发过程截图裁剪）
- 440x280 小 promo tile + 1400x560 marquee

![Marquee Promo](https://s.draftai.cn/vent/promo-marquee-1400x560.png)

- 商店描述（英文，含功能列表、隐私声明、开源链接）
- 隐私政策（PRIVACY.md，托管在 GitHub）
- 每个 permission 的使用理由

**提交状态**：

![Pending Review](https://s.draftai.cn/vent/30.png)

因 `*://*/*` host permission（翻译功能需要），需要额外审核，预计 1-7 个工作日。

---

## 开发工具与方法

### AI 工具

| 工具                                    | 用途                                               |
| --------------------------------------- | -------------------------------------------------- |
| **OpenCode (QWen 3.7 Max, 1M context)** | 主力开发工具 — 代码编写、调试、架构设计            |
| **OpenCode Agent (Explore)**            | 代码库搜索，定位 Read Frog 的现有实现              |
| **OpenCode Agent (general-purpose)**    | 调研 — Chrome Web Store 发布流程、TreeSeg 算法论文 |
| **OpenCode Agent (WebSearch)**          | 搜索 YouTube transcript API、Glarity 实现细节      |

### 开发模式

整个项目在 **QWen 3.7 Max** 的一个长会话中完成（跨越多天，使用了 context compaction）：

- 用户提需求 → QWen 3.7 Max 实现 → `pnpm build` → 复制到 `frog-ai-extension/` → 用户在浏览器测试 → 反馈截图 → 迭代
- 关键决策点先讨论方案再实现（如 Beats vs Chapters 关系、分割算法选择）
- 遇到复杂问题时 spawn Agent 做深度调研（如 TreeSeg 论文、Chrome Store 要求）

### 构建流程

```bash
# 开发构建
WXT_SKIP_ENV_VALIDATION=true WXT_POSTHOG_API_KEY=dummy pnpm build

# 复制到加载目录
rm -rf frog-ai-extension && cp -r .output/chrome-mv3 frog-ai-extension

# Chrome 加载 unpacked: chrome://extensions → frog-ai-extension/

# 打包发布
cd frog-ai-extension && zip -r ../assets/skimai/skim-ai-v0.1.0.zip . -x ".*"
```

---

## 文件结构

```
src/entrypoints/
├── video-summary.content/          # YouTube 摘要（核心）
│   ├── index.tsx                   # Shadow DOM 挂载 + ResizeObserver
│   ├── app.tsx                     # React 入口
│   ├── components/
│   │   └── video-summary-panel.tsx # 主面板（Two-pass 逻辑、UI）
│   ├── transcript.ts              # YoutubeSubtitlesFetcher 封装
│   └── styles.ts                  # Skim 设计系统 CSS
├── video-summary-bridge.content/   # MAIN world bridge（保留备用）
├── search-summary.content/         # Google 搜索增强
│   ├── index.tsx                   # 挂载到 #rhs
│   ├── search-engines.ts          # Google/Bing/DDG 适配
│   └── components/
│       └── summary-panel.tsx      # Answer/Sources/Ask
├── interceptor.content/            # Read Frog 的 YouTube 拦截器
├── options/pages/youtube-summary/  # 设置页
└── background/
    └── llm-generate-object.ts     # backgroundGenerateObject handler
```

---

## 已知问题与后续计划

### 待修复

- [ ] Options 页自定义 prompt 未持久化（Save 按钮只改 state，不写 storage）
- [ ] Google 搜索面板未充分测试
- [ ] 面板高度在某些 YouTube 布局下可能不准

### 后续迭代

- [ ] **TreeSeg 语义分割**：用 embedding API 做 divisive clustering，替代 LLM 分段
- [ ] **Chain-of-Density**：对每段摘要做 3-5 轮迭代精炼
- [ ] **自定义 Prompt 生效**：Options 页 prompt 持久化 + 面板读取
- [ ] **时间戳跳转优化**：从 `document.querySelector("video").currentTime` 改为 YouTube Player API
- [ ] **缩窄 host_permissions**：翻译功能按需申请权限，减少审核延迟

---

## 许可

Skim AI 基于 [Read Frog](https://github.com/mengxi-ream/read-frog) fork，遵循 **GPL-3.0** 开源协议。

---

_文档生成日期：2026-05-28_
_开发周期：2026-05-26 ~ 2026-05-27（2天）_
_主要开发者：vent + QWen 3.7 Max_

## 2026-10-26：字幕面板修复与上游评估

Skim AI v0.1.1 的核心基于 Read Frog v1.33.9（基点 `94d84108`）。本次检查时，上游 main 与最新发布版 v1.53.0 均位于 `b06db74f`，发布时间为 2026-10-25。相对当前 main，上游新增 477 个提交；相对 fork 基点，变更涉及 1,743 个文件。

上游近期与 Skim AI 直接相关的更新：

- [v1.52.1](https://github.com/mengxi-ream/read-frog/releases/tag/v1.52.1)：修复 YouTube 有字幕却误报无字幕、空字幕响应错误提示；把多个大型内容脚本改为共享运行时和轻量加载器。
- [v1.52.0](https://github.com/mengxi-ream/read-frog/releases/tag/v1.52.0)：按 YouTube、X、Netflix 分别控制打开视频时自动翻译。
- [v1.53.0](https://github.com/mengxi-ream/read-frog/releases/tag/v1.53.0)：保留带 ♪ 的歌词字幕，修复页面重复通知，更新内置 AI 额度与 Notebase 配置。

本次先移植 [#2379](https://github.com/mengxi-ream/read-frog/pull/2379) 中兼容当前架构的字幕修复：按视频 ID 选择播放器，等待当前视频的播放器响应，使用对应播放器的字幕按钮，排除广告视频的 POT token，并为无效字幕响应提供可读错误。现有翻译适配器继续使用这些修复。后续完整升级到 v1.53.x 时，需要单独验证配置迁移、依赖升级、内容脚本加载方式，以及上游新增视频侧栏与 Skim AI 侧栏的共存；当前这批需求采用定向移植更容易验证。

v0.1.1 的行为：

- YouTube、搜索面板和 Skim AI 设置文案改为中文；继承的设置页使用简体中文消息，不再随英文浏览器显示英文。摘要输出继续读取目标语言，默认简体中文。
- 右上角关闭按钮隐藏当前视频的面板；切换视频后重新检测。关闭时中止字幕检测，并忽略迟到的摘要结果。
- 播放器确认没有字幕时，面板与宿主容器一并隐藏。播放器响应延迟或网络错误进入可重试状态。
- 字幕全文保存、显示、复制和 TXT 下载取消原先 200,000 字符的截断。全文在摘要生成期间或 AI 服务未配置时也可使用。
- 复制成功后才显示“已复制”；Clipboard API 失败时尝试兼容复制，再失败则提示下载全文。
- AI 输入保留独立的 200,000 字符预算；超长字幕跨全文取样并保留结尾。分章节分析继续读取各时间段原始字幕。视频问答取消原先只读取前 8,000 字符的处理。

全量回归还修复了 fork 原有的中日韩字符比例判断：此前默认中文目标下会跳过部分日文，现在恢复通过实际语言识别判断是否跳过翻译。

本地验证按 AGENTS.md 设置 `SKIP_FREE_API=true`，跳过依赖外部翻译服务的测试。构建使用 `WXT_SKIP_ENV_VALIDATION=true pnpm build`；生成目录为 `.output/chrome-mv3`，浏览器加载目录为 `frog-ai-extension`。

本次最终验证：150 个测试文件通过，1 个测试文件跳过；1,257 项测试通过，4 项跳过。`pnpm type-check` 和生产构建通过；所改文件的 ESLint 检查无错误。加载目录已与构建目录逐文件比对，发布包为 `assets/skimai/skim-ai-v0.1.1.zip`。

## 2026-10-26：v0.1.2 统一商店元数据

Chrome Web Store 提示英文商店描述与默认中文元数据不一致。包内检查还发现其他 7 个语言版本保留了 Read Frog 的“翻译与语言学习”旧文案。本次统一全部 9 个 locale 的名称和简介，均介绍 YouTube 视频摘要、搜索结果摘要、网页与字幕翻译，并说明摘要使用用户自己的 AI API 密钥。名称和简介分别符合 75 与 132 字符限制。

`STORE_LISTING.md` 提供功能逐项对应的简体中文和英文详细描述。商店后台按语言单独保存详细描述，因此上传新包后还需分别更新默认中文与 English 的详细描述。版本号提高到 0.1.2，发布包为 `assets/skimai/skim-ai-v0.1.2.zip`。

## 2026-11-24：v0.1.3 长视频摘要覆盖全片

### 长视频摘要

V4 Two-pass 在长视频上只总结了开头部分，原因有三条：

1. Pass 1 的输入只有字幕文本，没有时间戳，却要求模型输出每段的 start/end。模型按总时长估计时间，长输入下分段常在中途结束；Pass 2 按这些时间切片，后半段字幕没有进入任何段落。
2. 「核心要点」取所有 keyPoints 的前 10 条，只来自前 2–3 段。
3. TL;DR 和精彩观点在一次最多 200k 字符的调用里生成，内容偏向开头。

V5 对超过 15 分钟的视频改为固定时间窗 map-reduce：

```
切分: chunkTranscript 按 3-5 分钟切成首尾相接的窗口（最多 24 个，优先在句末切），每条字幕只属于一个窗口
Map:  每个窗口带 [mm:ss] 时间戳（每 30 秒一个）单独总结，输出标题、摘要、3-6 个要点、0-2 句原话；最多 6 个请求并行
Reduce: 只用各窗口的标题、摘要和要点生成 TL;DR、核心要点和精彩观点；失败时从全部窗口均匀抽取
```

15 分钟以内的视频仍为单次调用，输入改为带时间戳的字幕。

### 发布 Skim AI

在发布用的 Mac 上安装 Node.js 24、pnpm、Chrome、GitHub CLI 和 `unzip`，用 `ventlam` 登录 GitHub CLI。首次运行 `pnpm release:login` 时，在专用 Chrome 窗口中登录能管理 DraftAI 的 Google 账号。看到 Skim AI 的商店详情页后，在该窗口按 `⌘Q` 退出专用 Chrome。脚本会重新启动专用配置，自动预览中英文更新并验证登录状态。以后可用 `pnpm release:check` 单独预检。两条命令都不会修改商店草稿或提审。登录状态只保存在本机的 `~/.skim-ai/release-chrome`。

先在 `main` 提交功能改动。下面的版本号和说明是示例，每条说明写一个用户可见的变化。

```sh
pnpm release:prepare 0.1.5 "安装后可直接配置模型。" "更新帮助和反馈链接。" --en "Set up a model after installation." "Updated help and feedback links."
```

省略 `--en` 时，脚本尝试用 Chrome 内置翻译在本机生成英文。也可以先写好 `releases/0.1.5.md` 和 `releases/0.1.5.en.md`，每行按 `- 内容` 写一条，两种语言条数相同，再运行 `pnpm release:prepare 0.1.5`。

1. 脚本先预览两种语言的描述，再检查类型、运行测试、打包，同步 `frog-ai-extension/`，把 ZIP 备份到 `assets/skimai/`。它会提交版本、说明和解压目录，原子推送 `main` 和版本标签。保持终端运行。
2. [Release Skim AI](https://github.com/ventlam/skimai/actions/workflows/release.yml) 核对仓库 ID、提交、标签、包版本和 ZIP，运行测试，向 DraftAI 上传 Skim AI 草稿。
3. 本机脚本按本次提交读取中英文说明，核对草稿版本，在[商店后台](https://chrome.google.com/webstore/devconsole/35ab238d-9584-4536-854d-bea0e41d8ceb/peiomhlldhfamdimabodlicfaegkldmh/edit/listing)分别保存两种语言的「最近更新」。它会刷新页面，逐字核对两份完整描述，再次验证版本，并回复本次工作流的提交状态。其他文案和截图保留原样。
4. 工作流最多等 20 分钟，核对本次运行、尝试次数、提交和回复账号，再检查商店状态并提审。Google 审核通过后自动发布。标签任务还会把 ZIP 和中文说明发布到 GitHub Release。

如果推送标签后关闭了终端，在同一提交上运行 `pnpm release:resume`。直接推标签也要运行这条命令。手动触发 `publish` 或需要指定运行时，用 `pnpm release:resume <运行编号>`。如需重新登录，先执行 `pnpm release:login`，等中英文预检成功后继续。语言缺失、回读不一致或超时都会阻止提审，已写入的草稿会保留。超时后先确认开发者后台的版本与描述，再重跑任务。

手动运行时，在 `main` 或对应版本标签上选择模式。

| 模式             | 操作                                                              |
| ---------------- | ----------------------------------------------------------------- |
| `dryRun`（默认） | 构建并读取商店状态                                                |
| `buildOnly`      | 只构建并保存 ZIP                                                  |
| `uploadOnly`     | 上传草稿，方便编辑商店文案后在后台提审                            |
| `publish`        | 上传草稿，等本机核对两种语言后提审。标签任务会创建 GitHub Release |

相同版本正在审核或已发布时，脚本跳过商店写入。如果有其他版本正在审核，默认保留审核。仅在明确要撤回旧版时，手动选择 `publish`，在 `cancelPending` 填写审核中的旧版本号，例如 `0.1.3`。已批准待发布的版本需要在后台处理。上传成功后遇到警告或提审失败，先查看后台草稿，处理提示后再提交。

GitHub 环境 `chrome-web-store` 只允许 `main` 分支和 `v*` 标签，保存 `CWS_PUBLISHER_ID`、`CWS_EXTENSION_ID` 和 `CWS_SERVICE_ACCOUNT_JSON`。构建任务无法读取这些凭据。[Google 服务账号](https://developer.chrome.com/docs/webstore/service-accounts)能管理 DraftAI 名下的全部条目，发布脚本固定校验 Skim AI 的两个 ID。轮换时从仓库外把新密钥通过标准输入交给 `gh secret set CWS_SERVICE_ACCOUNT_JSON --env chrome-web-store`，验证 `dryRun` 成功后再停用旧密钥。

## 2026-12-29：v0.1.4 中文误译修复、概要排版升级与长字幕提速

- **中文短文本跳过翻译**：修复目标语言预检对 `< 50` 码元短文本直接放行的问题，新增中文短段本地判定与简繁字形区分，显式源语言与日韩文不受影响；同步修复 `cmn-Hant` 小写解析、`translationOnly` 检测文本分离与预检前置。
- **概要排版与高信息密度结构**：短片与长片统一输出「2–3 句核心导语 + 带加粗小标题的完整要点」，补充三阶段原始结果严格校验、多语言安全分段与纯文本复制格式化。
- **长字幕提速与稳定性**：默认分块窗口扩大至 5–10 分钟（上限 12 段并带 18,000 字符上限与超大单段拆分），放宽单次直出阈值并支持超限自动转分段；新增渐进式章节预览、后台错误解包与单次超时中止、按 `providerId::baseURL::modelId` 隔离的 Structured Output 能力探测，以及按条存储的本地概要缓存（重访秒开）。
