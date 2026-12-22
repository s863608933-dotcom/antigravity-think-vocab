# 思译伴读 · ThinkVocab

**简体中文** | [English](./README.en.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Antigravity Plugin](https://img.shields.io/badge/Google%20Antigravity-Native%20Plugin-6366f1.svg)](https://antigravity.google)
[![Node.js 20+](https://img.shields.io/badge/Node.js-20%2B-339933.svg)](https://nodejs.org)
[![Zero Dependencies](https://img.shields.io/badge/npm%20dependencies-0-10b981.svg)](#)

专为 **Google Antigravity** 打造的原生插件：**实时将 AI 思考过程转为英中 / 日中双语伴读**，支持顶部一键切换 **EN 英语 / JA 日语** 独立学习空间，让你在不魔改客户端的前提下，一边顺畅看懂 AI 的每一步推理，一边通过**日语全段汉字假名注音（振り仮名）、点击 / 划词 / 右键查词、英日独立多语音朗读、高频词提示与 SM-2 遗忘曲线生词本**轻松学英语、学日语、记单词。

<p align="center">
  <img src="./docs/preview-dark.png" alt="思译伴读实机效果预览" width="440" />
</p>

---

## 核心特性

| 能力 | 说明 |
| :--- | :--- |
| **右侧双语伴读面板** | 原生 Sidecar 辅助面板，支持顶部一键切换 **EN 英语 / JA 日语**独立学习空间；默认**锁定跟随当前窗口对话**并按**时间倒序**（最新思考在前）展示 `PLANNER_RESPONSE.thinking` 英中 / 日中双语思考链，日语模式支持零依赖全段汉字假名注音（`<ruby>` 振り仮名，可一键显隐）、**可选日语逐词译文（每个日语词后一一对应附加中文词义，且不影响划词复制）**与英文原文折叠对照。 |
| **4 种阅读训练模式** | 一键切换 `全量对照`、`遮罩盲读`（译文默认高斯模糊，先读原文再点击逐段揭晓）、`仅原文（英/日）`、`仅译文`。 |
| **点击 / 划词 / 右键查词** | 单击任意单词、鼠标划选短语/句子、或 **右键点击** 弹出专属中文菜单：英语支持英/美音标、考纲标签与词态变化；日语支持**假名读音、罗马音、声调、JLPT 分级、动词辞书形还原**与罗马音直查，并附带当前句语境译文。 |
| **多语音朗读 & 整段连播** | 英/日双语独立语音引擎：支持有道与 Google 自然在线音色 + 本机系统语音包枚举 + `0.75x ~ 1.25x` 语速调节；每段思考卡片顶部支持一键 **🔊 整段朗读**。 |
| **生词本 & SM-2 背单词闭环** | EN / JA 生词本完全空间隔离，收藏生词自动绑定**真实 AI 思考原句与译文**；后续思考自动按熟练度彩色高亮；内置 **SM-2 遗忘曲线闪卡认词**、**听音拼写/宽容式日语听写**（支持汉字/假名/罗马音），支持 **Anki TSV / CSV / Markdown** 一键导出。 |
| **主聊天流三模式内联（0 token）** | 通过官方 `PostInvocation` Hook 与 `metadata.user_markdown` 在主聊天流自动内联展示（**不占用模型上下文 token**，3.2 秒超时保护）；支持独立开关与 **`原文` / `译文` / `原文+译文（默认逐段换行对照）`** 三模式切换，全面支持英中与日中双语，并可在日语模式下**自由选择开启「日语词后附译文（逐词一一对应）」**；同时自动附带本段**复现生词提示、离线高频词速览**及**每会话首次待复习轻提醒**。 |
| **主界面轻量化快捷工作流** | 侧边栏顶部「主聊」分体胶囊一键开/关并切换三模式及辅助提示；「思考伴读」首页内置**单行极简查词框**（回车查词、`Shift+回车` 直收）与**迷你待复习胶囊条**（有到期词时自动浮现，支持就地翻卡并按 SM-2 打分，清零后自动隐藏）。 |
| **主题实时跟随 Antigravity** | 原生绑定 Antigravity 宿主 CSS 变量并通过 `MutationObserver` + 亮度自动探测 + `color-mix()` 实现深色、浅色及任意自定义主题插件的实时无缝联动。 |
| **多语言 & 零配置开箱即用** | 免费多引擎自动回退 + Windows 系统代理自动检测；支持切换目标译文语言（简中/繁中/日/韩/西/法）与面板界面语言；设置页预留自备大模型 API（DeepSeek / OpenAI / Gemini / 本地 Ollama）精翻与语法拆解入口。 |
| **插件内一键软更新** | 自动检测 GitHub Releases 新版本并以轻量横幅 + 设置红点提醒，支持选择「立即更新并重启 / 稍后提醒 / 跳过此版本」；内置 Git 快速拉取 + 纯 Node 零依赖 Release ZIP 校验解压回退与失败自动回滚，更新后自动重启 Sidecar 生效，不影响生词本与本地配置。 |

---

## 快速安装

> **前置要求**：已安装 Google Antigravity 与 Node.js `v20+`（无需 `npm install`，零第三方依赖）。

### 方式一：Windows 一键安装（PowerShell）

在 PowerShell 中运行以下命令（自动检测 `git`，未装 `git` 会自动下载 Release ZIP 解压安装；已安装时再次运行即可原地更新）：

```powershell
irm https://raw.githubusercontent.com/s863608933-dotcom/antigravity-think-vocab/main/install.ps1 | iex
```

### 方式二：macOS / Linux 一键安装

```bash
curl -fsSL https://raw.githubusercontent.com/s863608933-dotcom/antigravity-think-vocab/main/install.sh | bash
```

### 方式三：手动下载 ZIP 压缩包（无需 Git）

1. 前往 [Releases 最新版本页面](https://github.com/s863608933-dotcom/antigravity-think-vocab/releases/latest)，下载 **`think-vocab-v1.3.0.zip`**。
2. 解压到 Antigravity 全局插件目录：
   - **Windows**：`%USERPROFILE%\.gemini\config\plugins\think-vocab`
   - **macOS / Linux**：`~/.gemini/config/plugins/think-vocab`
   - 确保解压后直接包含 `plugin.json`、`hooks.json` 和 `sidecars/panel/sidecar.json`（不要多套一层目录）。

### 方式四：直接 `git clone`

```bash
# Windows PowerShell
git clone https://github.com/s863608933-dotcom/antigravity-think-vocab.git "$env:USERPROFILE\.gemini\config\plugins\think-vocab"

# macOS / Linux
git clone https://github.com/s863608933-dotcom/antigravity-think-vocab.git ~/.gemini/config/plugins/think-vocab
```

---

## 安装后如何打开

1. 刷新或重启一次 **Antigravity** 桌面端（让 UI 缓存加载新建的 Sidecar 面板与 Hook）。
2. 在 Antigravity 聊天右侧辅助面板点击 **`+`** 按钮，选择 **「思译伴读」** 即可常驻伴读。
3. 也可以在聊天框直接对 AI 说：`打开思译伴读` 或 `抽查我生词本里今天待复习的单词`。

---

## 可选：接入自备大模型 API（语境精翻 & 新手语法拆解）

免费翻译引擎开箱即用；如果你手头有 DeepSeek、OpenAI、Gemini 或本机 Ollama，可在右侧面板 **「设置 -> 翻译引擎配置」** 中一键点击预设模板并填入 API Key（仅保存在你本机 `~/.gemini/config/plugin-data/think-vocab/settings.json`，绝不上传）：

- **DeepSeek**：协议 `OpenAI 兼容`，Base URL `https://api.deepseek.com/v1`，模型 `deepseek-chat`
- **Gemini**：协议 `Google Gemini REST`，Base URL `https://generativelanguage.googleapis.com/v1beta`，模型 `gemini-2.0-flash`
- **本地 Ollama**：协议 `OpenAI 兼容`，Base URL `http://127.0.0.1:11434/v1`，模型 `qwen2.5:7b`

---

## 数据存储与隐私

- 个人生词本、共享翻译缓存、设置与 Hook 状态全部存放在本机独立目录：
  - Windows：`%USERPROFILE%\.gemini\config\plugin-data\think-vocab\`
  - macOS / Linux：`~/.gemini/config/plugin-data/think-vocab/`
- 更新或重装插件代码目录**不会丢失**你的生词本与学习记录。

---

## 本地调试与测试

```bash
# 运行离线单测（不依赖外网）
THINK_VOCAB_OFFLINE_TESTS=1 node --test test/run-tests.mjs

# 运行完整测试（含实时翻译、有道词典、多语音 TTS 与 Hook 端到端测试）
node --test test/run-tests.mjs

# 在本地浏览器独立预览面板 UI
node sidecars/panel/main.mjs --standalone --port 18421
```

---

## 开源协议

基于 [MIT License](./LICENSE) 开源，欢迎自由下载、使用与二次开发。
