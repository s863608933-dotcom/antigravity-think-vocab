# ThinkVocab · Bilingual AI Thinking Companion for Antigravity

[简体中文](./README.md) | **English**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Antigravity Plugin](https://img.shields.io/badge/Google%20Antigravity-Native%20Plugin-6366f1.svg)](https://antigravity.google)
[![Node.js 20+](https://img.shields.io/badge/Node.js-20%2B-339933.svg)](https://nodejs.org)
[![Zero Dependencies](https://img.shields.io/badge/npm%20dependencies-0-10b981.svg)](#)

A native, zero-dependency **Google Antigravity** plugin that turns AI thinking chains (`PLANNER_RESPONSE.thinking`) into real-time **English–Chinese / Japanese–Chinese** bilingual study companions — with one-click **EN / JA** isolated learning spaces, zero-dependency Kanji Furigana (`<ruby>`), click/select/right-click dictionary lookup, multi-voice EN & JA TTS read-aloud, SM-2 spaced-repetition flashcards & forgiving Japanese dictation, and live Antigravity theme synchronization.

<p align="center">
  <img src="./docs/preview-dark.png" alt="ThinkVocab Sidecar Preview" width="440" />
</p>

---

## Features

- **EN / JA Dual-Language Learning Spaces (`AUX_PANE`)**: Switch seamlessly between isolated **English** and **Japanese** study spaces from the header. Follows the active window's conversation by default in reverse chronological order, renders zero-dependency Japanese Kanji Furigana (`<ruby>` with toggle), optional **1-to-1 inline Japanese word glosses** (`単語(译文)` right after each Japanese word without polluting text selection/copy), optional raw English peek, and preserves inline/fenced code, URLs, and file paths verbatim.
- **4 Reading Modes**: `Bilingual` (full translation below each paragraph), `Blur Study` (blurred translations — click to reveal paragraph-by-paragraph), `Original Only`, and `Translation Only`.
- **Click, Drag-Select & Custom Right-Click Lookup**: Left-click any word, highlight any phrase, or right-click for an instant context menu — English phonetics (US/UK), exam tags & inflections; Japanese kana readings, romaji, pitch accent, JLPT level, verb lemmatization & romaji search, plus contextual sentence translation.
- **Independent EN & JA Multi-Voice TTS**: Online natural voices (Youdao & Google EN/JA) + OS/browser system voices, adjustable playback speed (`0.75x–1.25x`), and one-click full-block read-aloud.
- **Isolated Vocabulary Book & SM-2 Spaced Repetition**: Keeps EN and JA vocabularies strictly isolated, captures the exact AI thinking sentence as context, highlights saved words in future thinking chains, and provides **Flashcard Review**, **Audio Dictation/Spelling Quiz** (with forgiving Kanji/Hiragana/Katakana/Romaji matching for JA), plus **Anki TSV / CSV / Markdown** export.
- **3-Mode Main-Chat Inline Companion Hook (0 Tokens)**: Official `PostInvocation` hook renders via `metadata.user_markdown` with empty `systemMessage` (0 model tokens, 3.2s fail-open timeout, shared cache). Supports both **EN–ZH** and **JA–ZH** across **`Original`**, **`Translation`**, and **`Original + Translation`** (default line-broken paragraph-by-paragraph bilingual view), with an optional **Japanese 1-to-1 word-by-word gloss** toggle (`単語(译文)`), enriched with offline reappearing-vocab hits, core vocabulary glosses, and a once-per-session due-review reminder.
- **Lightweight Main-Panel Shortcuts**: Header split-pill toggles inline mode on/off and switches between all 3 modes without leaving the reader; the Reader home tab adds a slim single-row quick-lookup input (`Enter` to look up, `Shift+Enter` to save) and an auto-hiding mini due-review flashcard bar for in-place SM-2 review.
- **Dynamic Host Theme Sync**: Automatically mirrors Antigravity's Dark, Light, and custom color theme plugins in real time via host CSS variables, `MutationObserver`, luminance probing, and `color-mix()`.
- **Multi-Language & Optional LLM Upgrade**: Works out-of-the-box with free multi-engine fallback and auto proxy detection; supports translating into Simplified Chinese, Traditional Chinese, Japanese, Korean, Spanish, or French, plus optional DeepSeek / OpenAI / Gemini / local Ollama API keys.
- **In-Plugin Soft Auto-Update**: Automatically checks GitHub Releases with a dismissible update banner & Settings indicator (`Update & Restart`, `Remind Later`, or `Skip Version`); supports clean Git fast-path + zero-dependency pure-Node ZIP verification/rollback fallback and automatic Sidecar restart without touching your vocabulary data.

---

## Quick Install

> **Requirements**: Google Antigravity and Node.js `v20+` (zero npm packages required).

### Windows (PowerShell)
```powershell
irm https://raw.githubusercontent.com/s863608933-dotcom/antigravity-think-vocab/main/install.ps1 | iex
```

### macOS / Linux
```bash
curl -fsSL https://raw.githubusercontent.com/s863608933-dotcom/antigravity-think-vocab/main/install.sh | bash
```

### Manual ZIP Download (No Git Needed)
1. Download **`think-vocab-v1.3.0.zip`** from the [Latest Release](https://github.com/s863608933-dotcom/antigravity-think-vocab/releases/latest).
2. Extract it directly into:
   - Windows: `%USERPROFILE%\.gemini\config\plugins\think-vocab`
   - macOS / Linux: `~/.gemini/config/plugins/think-vocab`
3. Refresh or restart Antigravity, then click **`+`** in the right-hand auxiliary pane and open **思译伴读**.

---

## Local Development & Tests

```bash
# Offline unit & integration tests
THINK_VOCAB_OFFLINE_TESTS=1 node --test test/run-tests.mjs

# Full live test suite
node --test test/run-tests.mjs

# Standalone local browser preview
node sidecars/panel/main.mjs --standalone --port 18421
```

## License

[MIT](./LICENSE)
