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
3. **主聊天流内联翻译开关**：
   - 配置文件位于同目录下的 `settings.json` 中的 `inlineTranslateEnabled` 字段，用户也可在右侧伴读面板顶部一键开关。
