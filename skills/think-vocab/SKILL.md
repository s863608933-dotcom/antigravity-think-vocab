---
name: think-vocab
description: >-
  打开「思译伴读」右侧双语思考翻译与背单词面板，或基于用户本地生词本进行英文单词抽查、例句讲解与复习总结。
  当用户提到“打开思译伴读”“查看中文思考”“翻译思考过程”“抽查生词本”“复习今天背的单词”时使用本技能。
---

# 思译伴读（ThinkVocab）使用指南

当用户想查看英文思考过程的中文对照、查词或背单词时：

1. **打开右侧伴读面板**：直接输出可点击的胶囊链接：
   `[思译伴读](sidecar://think-vocab/panel/)`
2. **生词本抽查 / 总结**：
   - 本地生词本位于 `%USERPROFILE%\.gemini\config\plugin-data\think-vocab\vocab.json`（Unix 为 `~/.gemini/config/plugin-data/think-vocab/vocab.json`）。
   - 读取该 JSON 文件中的 `items` 列表，优先挑选 `sm2.nextReviewAt <= 当前时间` 或 `mastery !== "mastered"` 的生词，结合其保存的真实 AI 思考原句（`examples[0].en`）用中文通俗易懂地帮用户互动复习。
3. **主聊天流内联伴读与显示模式**：
   - 配置文件位于同目录下的 `settings.json`，核心字段包括：
     - `inlineTranslateEnabled`（总开关，关闭则不注入）
     - `inlineMode`：`'bilingual'`（原文+译文逐段对照，默认）、`'translation'`（仅译文）、`'original'`（零延迟仅原文展开）
     - `inlineShowVocabHints`（附带复现生词与离线高频词速览，默认 `true`）
     - `inlineShowReviewHint`（每会话首次附带今日待复习轻提醒，默认 `true`）
   - 用户可在右侧伴读面板顶部「主聊」分体胶囊一键开关或切换模式，无需进入设置页。
