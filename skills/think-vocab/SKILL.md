---
name: think-vocab
description: >-
  打开「思译伴读」右侧双语思考翻译与背单词面板（支持英语与日语双语种独立学习空间），或基于用户本地生词本进行英语/日语单词抽查、假名读音与例句讲解、复习总结。
  当用户提到“打开思译伴读”“查看中文思考”“翻译思考过程”“学日语”“抽查生词本”“复习今天背的单词”“抽查日语单词”时使用本技能。
---

# 思译伴读（ThinkVocab）使用指南

当用户想查看 AI 思考过程的英中 / 日中双语对照、查词或背英语/日语单词时：

1. **打开右侧伴读面板**：直接输出可点击的胶囊链接：
   `[思译伴读](sidecar://think-vocab/panel/)`
2. **英语 / 日语生词本抽查与总结**：
   - 本地生词本位于 `%USERPROFILE%\.gemini\config\plugin-data\think-vocab\vocab.json`（Unix 为 `~/.gemini/config/plugin-data/think-vocab/vocab.json`）。
   - 每条记录通过 `lang` 字段区分语种：`"en"`（英语，未标 `lang` 的历史条目默认归为 `"en"`）与 `"ja"`（日语，含 `reading` 平假名、`romaji` 罗马音、`pitchAccent` 声调核与 `examTags` JLPT 等级）。
   - 根据用户要求抽查对应语种（若未指定则参考 `settings.json` 的 `studyLang`），优先挑选 `sm2.nextReviewAt <= 当前时间` 或 `mastery !== "mastered"` 的生词，结合其保存的真实 AI 思考原句（`examples[0].en`）用中文通俗易懂地互动复习。
3. **双语种切换与主聊天流内联配置**：
   - 配置文件位于同目录下的 `settings.json`，核心字段包括：
     - `studyLang`：`'en'`（英语空间）或 `'ja'`（日语空间，自动将英文思考转译为带假名注音的日语 + 中文对照，生词与复习严格按语种隔离）
     - `showFurigana`：日语正文默认显示汉字上方假名注音（`true`）
     - `inlineTranslateEnabled`（主聊内联总开关）
     - `inlineMode`：`'bilingual'`（原文/日语+译文逐段对照，默认）、`'translation'`（仅译文）、`'original'`（仅英文/仅日语）
     - `inlineShowVocabHints`（附带当前语种复现生词与离线高频词速览，默认 `true`）
     - `inlineShowReviewHint`（每会话首次附带当前语种待复习轻提醒，默认 `true`）
   - 用户可在右侧伴读面板顶部 `EN / JA` 胶囊一键切换英语/日语学习空间，在「主聊」分体胶囊一键开关或切换内联模式。
