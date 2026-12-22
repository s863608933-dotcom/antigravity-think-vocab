import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  annotateJapaneseParagraphs,
  enrichJapaneseTokensWithGloss,
  formatJapaneseTokensWithInlineGloss,
  segmentJapaneseOffline,
} from '../lib/ja-utils.mjs';
import { getDueVocabItems } from '../lib/sm2.mjs';
import {
  filterVocabItemsByLang,
  getLastHookTranslatedStep,
  getSettings,
  getVocabStore,
  setLastHookTranslatedStep,
} from '../lib/store.mjs';
import { readThinkingBlocks } from '../lib/transcript.mjs';
import {
  detectTextLang,
  isMostlyChinese,
  resolveNativeTargetLang,
  translateParagraphs,
} from '../lib/translator.mjs';
import {
  buildVocabLookupIndex,
  extractInlineCoreHints,
  findVocabHitsInText,
  formatBriefGloss,
} from '../lib/vocab-analyzer.mjs';

function readStdin(timeoutMs = 800) {
  return new Promise((resolveStdin) => {
    const chunks = [];
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolveStdin(Buffer.concat(chunks).toString('utf8'));
    };
    const timer = setTimeout(finish, timeoutMs);
    process.stdin.on('data', (c) => chunks.push(Buffer.from(c)));
    process.stdin.on('end', finish);
    process.stdin.on('error', finish);
    process.stdin.resume();
  });
}

function pushQuotedText(lines, text, firstLinePrefix = '') {
  const clean = String(text || '').trim();
  if (!clean) return;
  const subLines = clean.split(/\r?\n/);
  for (let i = 0; i < subLines.length; i += 1) {
    const rawLine = subLines[i];
    if (!rawLine.trim()) {
      lines.push('>');
      continue;
    }
    const prefix = i === 0 ? firstLinePrefix : '';
    const hasNextTextLine = i < subLines.length - 1 && Boolean(subLines[i + 1].trim());
    lines.push(`> ${prefix}${rawLine}${hasNextTextLine ? '  ' : ''}`);
  }
}

export function formatInlineMarkdown({
  studyLang = 'en',
  mode = 'bilingual',
  wordGlossEnabled = false,
  jaTokenLists = null,
  originalParagraphs = [],
  translatedParagraphs = [],
  stepIndex = 0,
  truncated = false,
  vocabHits = [],
  coreHints = [],
  dueCount = 0,
  showReviewHint = true,
  includePanelLink = false,
}) {
  const isJa = studyLang === 'ja';
  const useWordGloss = isJa && Boolean(wordGlossEnabled);
  const modeTitleMap = isJa
    ? {
        original: useWordGloss ? '思考日语逐词' : '思考日语',
        translation: '思考译文',
        bilingual: useWordGloss ? '思考日中双语 · 逐词' : '思考日中双语',
      }
    : {
        original: '思考原文',
        translation: '思考译文',
        bilingual: '思考双语',
      };
  const title = modeTitleMap[mode] || modeTitleMap.bilingual;
  const lines = [];
  lines.push(`> **🌐 ${title}**（Step #${stepIndex}）`);

  const resolveStudyPara = (idx) => {
    const raw = String(originalParagraphs[idx] || '').trim();
    if (!useWordGloss) return raw;
    const toks = Array.isArray(jaTokenLists?.[idx]) ? jaTokenLists[idx] : null;
    if (toks && toks.length > 0) {
      const formatted = formatJapaneseTokensWithInlineGloss(toks).trim();
      if (formatted) return formatted;
    }
    return raw;
  };

  if (mode === 'original') {
    for (let i = 0; i < originalParagraphs.length; i += 1) {
      const clean = resolveStudyPara(i);
      if (!clean) continue;
      lines.push('>');
      pushQuotedText(lines, clean);
    }
  } else if (mode === 'translation') {
    for (const para of translatedParagraphs) {
      const clean = String(para || '').trim();
      if (!clean) continue;
      lines.push('>');
      pushQuotedText(lines, clean);
    }
  } else {
    // Interleaved paragraph-by-paragraph bilingual layout
    const count = Math.max(originalParagraphs.length, translatedParagraphs.length);
    for (let i = 0; i < count; i += 1) {
      const en = resolveStudyPara(i);
      const zh = String(translatedParagraphs[i] || '').trim();
      if (!en && !zh) continue;
      lines.push('>');
      if (en) pushQuotedText(lines, en);
      if (zh && zh !== en) {
        if (en) lines.push('>');
        pushQuotedText(lines, zh, '↳ ');
      }
    }
  }

  // Lightweight offline vocabulary recall & high-frequency word glosses
  const formatInlineChip = (word, reading, glossRaw) => {
    const gloss = formatBriefGloss(glossRaw, 14);
    const showReading = isJa && reading && reading !== word;
    const detail = [showReading ? reading : '', gloss].filter(Boolean).join(' · ');
    return detail ? `\`${word}\`（${detail}）` : `\`${word}\``;
  };

  const vocabLineParts = (Array.isArray(vocabHits) ? vocabHits : [])
    .slice(0, 4)
    .map((hit) => formatInlineChip(hit.word, hit.reading, hit.meaning));
  const coreLineParts = (Array.isArray(coreHints) ? coreHints : [])
    .slice(0, 4)
    .map((hint) => formatInlineChip(hint.word, hint.reading, hint.gloss));

  if (vocabLineParts.length || coreLineParts.length) {
    lines.push('>');
    if (vocabLineParts.length) {
      lines.push(`> ⭐ **复现生词**：${vocabLineParts.join(' · ')}`);
    }
    if (vocabLineParts.length && coreLineParts.length) {
      lines.push('>');
    }
    if (coreLineParts.length) {
      lines.push(`> 💡 **高频词**：${coreLineParts.join(' · ')}`);
    }
  }

  if (truncated) {
    lines.push('>');
    lines.push('> *（思考较长已精简，完整逐段双语与查词请看右侧「思译伴读」面板）*');
  }

  if (includePanelLink) {
    lines.push('>');
    if (showReviewHint && dueCount > 0) {
      const dueLabel = isJa ? `今日待复习日语 **${dueCount}** 词` : `今日待复习 **${dueCount}** 词`;
      lines.push(
        `> ⏰ ${dueLabel} · [打开「思译伴读」复习 / 查词](sidecar://think-vocab/panel/)`
      );
    } else {
      lines.push(
        '> *[打开「思译伴读」面板：点击/右键查词 · 遮罩盲读 · 生词本](sidecar://think-vocab/panel/)*'
      );
    }
  }

  return lines.join('\n');
}

async function main() {
  const rawStdin = await readStdin();
  if (!rawStdin.trim()) {
    process.stdout.write('{}');
    return;
  }

  let payload;
  try {
    payload = JSON.parse(rawStdin);
  } catch {
    process.stdout.write('{}');
    return;
  }

  const settings = getSettings();
  if (!settings.inlineTranslateEnabled) {
    process.stdout.write('{}');
    return;
  }

  const mode = ['original', 'translation', 'bilingual'].includes(settings.inlineMode)
    ? settings.inlineMode
    : 'bilingual';

  const conversationId = String(payload.conversationId || '').trim();
  const transcriptPath = String(payload.transcriptPath || '').trim();
  if (!conversationId && !transcriptPath) {
    process.stdout.write('{}');
    return;
  }

  const { blocks } = readThinkingBlocks(conversationId, { transcriptPath });
  if (!blocks.length) {
    process.stdout.write('{}');
    return;
  }

  const lastDone = getLastHookTranslatedStep(conversationId);
  const untranslated = blocks.filter(
    (b) => b.stepIndex > lastDone && b.thinking && !isMostlyChinese(b.thinking)
  );
  if (!untranslated.length) {
    process.stdout.write('{}');
    return;
  }

  // Process the latest thinking block in this invocation so inline flow stays concise & fast
  const target = untranslated[untranslated.length - 1];
  const maxChars = settings.inlineMaxChars || 2400;
  const selectedParas = [];
  let charSum = 0;
  let truncated = false;

  for (const p of target.paragraphs) {
    if (/^```[\s\S]*```$/.test(p.trim())) continue;
    if (selectedParas.length > 0 && charSum + p.length > maxChars) {
      truncated = true;
      break;
    }
    if (p.length > maxChars) {
      selectedParas.push(p.slice(0, maxChars));
      truncated = true;
      break;
    }
    selectedParas.push(p);
    charSum += p.length;
  }

  if (!selectedParas.length) {
    if (conversationId) setLastHookTranslatedStep(conversationId, target.stepIndex);
    process.stdout.write('{}');
    return;
  }

  const studyLang = settings.studyLang === 'ja' ? 'ja' : 'en';
  const sourceLang = target.sourceLang || detectTextLang(target.thinking);
  const nativeTarget = resolveNativeTargetLang({ ...settings, studyLang });

  const timeoutBudgetMs = Number(process.env.THINK_VOCAB_HOOK_TIMEOUT_MS) || 3200;
  const hookStartMs = Date.now();
  const runWithDeadline = async (workPromise, budgetMs = timeoutBudgetMs) => {
    let timerId = null;
    return Promise.race([
      workPromise,
      new Promise((_, reject) => {
        timerId = setTimeout(() => reject(new Error('hook timeout')), Math.max(150, budgetMs));
      }),
    ]).finally(() => {
      if (timerId) clearTimeout(timerId);
    });
  };

  let studyParas = selectedParas;
  let translatedParas = [];

  if (studyLang === 'ja') {
    const needJaTranslate = sourceLang !== 'ja';
    const needNativeTranslate = mode !== 'original';
    const perCallTimeout = Math.max(1500, timeoutBudgetMs - 200);

    const [jaOut, nativeOut] = await runWithDeadline(
      Promise.all([
        needJaTranslate
          ? translateParagraphs(selectedParas, {
              settings,
              sourceLang: sourceLang === 'en' ? 'en' : 'auto',
              targetLang: 'ja',
              timeoutMs: perCallTimeout,
            })
          : Promise.resolve({ translations: selectedParas }),
        needNativeTranslate
          ? translateParagraphs(selectedParas, {
              settings,
              sourceLang: sourceLang === 'ja' ? 'ja' : 'en',
              targetLang: nativeTarget,
              timeoutMs: perCallTimeout,
            })
          : Promise.resolve({ translations: [] }),
      ])
    );

    studyParas = Array.isArray(jaOut?.translations) ? jaOut.translations : [];
    translatedParas = Array.isArray(nativeOut?.translations) ? nativeOut.translations : [];

    const hasStudy = studyParas.some((s) => s && s.trim());
    const hasNative = translatedParas.some((s) => s && s.trim());
    if (mode === 'original' && !hasStudy) {
      process.stdout.write('{}');
      return;
    }
    if (mode === 'translation' && !hasNative) {
      process.stdout.write('{}');
      return;
    }
    if (mode === 'bilingual' && !hasStudy && !hasNative) {
      process.stdout.write('{}');
      return;
    }
  } else if (mode !== 'original') {
    const translated = await runWithDeadline(
      translateParagraphs(selectedParas, {
        settings,
        sourceLang: sourceLang === 'ja' ? 'ja' : 'en',
        targetLang: nativeTarget,
        timeoutMs: Math.max(1500, timeoutBudgetMs - 200),
      })
    );

    translatedParas = Array.isArray(translated?.translations) ? translated.translations : [];
    const nonEmptyZh = translatedParas.filter((s) => s && s.trim());
    if (!nonEmptyZh.length) {
      process.stdout.write('{}');
      return;
    }
  }

  // Zero-token offline vocabulary recall, high-frequency hints, and first-step due reminder (strictly isolated by studyLang)
  const isFirstInConversation = lastDone < 0;
  const wantJaWordGloss =
    studyLang === 'ja' && Boolean(settings.inlineJaWordGloss) && mode !== 'translation';
  const needVocabData =
    Boolean(settings.inlineShowVocabHints) ||
    wantJaWordGloss ||
    (Boolean(settings.inlineShowReviewHint) && isFirstInConversation);
  const vocabItems = needVocabData
    ? filterVocabItemsByLang(getVocabStore().items, studyLang)
    : [];
  const { index: vocabIndex, knownLemmas } =
    settings.inlineShowVocabHints || wantJaWordGloss
      ? buildVocabLookupIndex(vocabItems, { lang: studyLang })
      : { index: {}, knownLemmas: new Set() };

  // Optional 1-to-1 Japanese word-by-word glossing (bounded within remaining hook budget, fail-open to offline lexicon)
  let jaTokenLists = null;
  if (wantJaWordGloss && studyParas.some((s) => s && s.trim())) {
    const offlineOnly = process.env.THINK_VOCAB_OFFLINE_TESTS === '1';
    const remainingMs = Math.max(0, timeoutBudgetMs - (Date.now() - hookStartMs) - 120);
    if (!offlineOnly && remainingMs >= 450) {
      try {
        const ann = await runWithDeadline(
          annotateJapaneseParagraphs(studyParas, {
            settings,
            includeGloss: true,
            vocabIndex,
            targetLang: nativeTarget,
            timeoutMs: Math.min(900, Math.floor(remainingMs * 0.45)),
            glossTimeoutMs: Math.min(1200, Math.floor(remainingMs * 0.55)),
          }),
          remainingMs
        );
        jaTokenLists = ann?.tokenLists || null;
      } catch {
        jaTokenLists = null;
      }
    }
    if (!jaTokenLists) {
      try {
        const offlineTokens = studyParas.map((p) => segmentJapaneseOffline(p));
        const enriched = await enrichJapaneseTokensWithGloss(offlineTokens, {
          vocabIndex,
          targetLang: nativeTarget,
          settings,
          offlineOnly: true,
        });
        jaTokenLists = enriched.tokenLists;
      } catch {
        jaTokenLists = null;
      }
    }
  }

  let vocabHits = [];
  let coreHints = [];
  if (settings.inlineShowVocabHints) {
    const joinedText = studyParas.join('\n');
    const flatTokens = Array.isArray(jaTokenLists) ? jaTokenLists.flat() : null;
    vocabHits = findVocabHitsInText(joinedText, vocabIndex, knownLemmas, {
      lang: studyLang,
      tokens: flatTokens,
      limit: 4,
      prioritizeUnmastered: true,
    });
    coreHints = extractInlineCoreHints(joinedText, knownLemmas, {
      lang: studyLang,
      tokens: flatTokens,
      limit: 4,
      vocabIndex,
    });
  }

  const dueCount =
    settings.inlineShowReviewHint && isFirstInConversation
      ? getDueVocabItems(vocabItems).length
      : 0;

  if (conversationId) {
    setLastHookTranslatedStep(conversationId, target.stepIndex);
  }

  const markdown = formatInlineMarkdown({
    studyLang,
    mode,
    wordGlossEnabled: wantJaWordGloss,
    jaTokenLists,
    originalParagraphs: studyParas,
    translatedParagraphs: translatedParas,
    stepIndex: target.stepIndex,
    truncated,
    vocabHits,
    coreHints,
    dueCount,
    showReviewHint: Boolean(settings.inlineShowReviewHint),
    includePanelLink: isFirstInConversation,
  });

  const result = {
    injectSteps: [
      {
        systemMessage: {
          systemMessage: '',
          metadata: {
            user_markdown: markdown,
          },
        },
      },
    ],
  };

  process.stdout.write(JSON.stringify(result));
}

const isEntrypoint =
  process.argv[1] &&
  resolve(process.argv[1]).toLowerCase() === resolve(fileURLToPath(import.meta.url)).toLowerCase();

if (isEntrypoint) {
  main()
    .then(() => process.exit(0))
    .catch(() => {
      try {
        process.stdout.write('{}');
      } catch {
        // ignore
      }
      process.exit(0);
    });
}
