import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDueVocabItems } from '../lib/sm2.mjs';
import {
  getLastHookTranslatedStep,
  getSettings,
  getVocabStore,
  setLastHookTranslatedStep,
} from '../lib/store.mjs';
import { readThinkingBlocks } from '../lib/transcript.mjs';
import { isMostlyChinese, translateParagraphs } from '../lib/translator.mjs';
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
    const prefix = i === 0 ? firstLinePrefix : '';
    lines.push(`> ${prefix}${subLines[i]}`);
  }
}

export function formatInlineMarkdown({
  mode = 'bilingual',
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
  const modeTitleMap = {
    original: '思考原文',
    translation: '思考译文',
    bilingual: '思考双语',
  };
  const title = modeTitleMap[mode] || modeTitleMap.bilingual;
  const lines = [];
  lines.push(`> **🌐 ${title}**（Step #${stepIndex}）`);

  if (mode === 'original') {
    for (const para of originalParagraphs) {
      const clean = String(para || '').trim();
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
      const en = String(originalParagraphs[i] || '').trim();
      const zh = String(translatedParagraphs[i] || '').trim();
      if (!en && !zh) continue;
      lines.push('>');
      if (en) pushQuotedText(lines, en);
      if (zh && zh !== en) {
        pushQuotedText(lines, zh, '↳ ');
      }
    }
  }

  // Lightweight offline vocabulary recall & high-frequency word glosses
  const vocabLineParts = (Array.isArray(vocabHits) ? vocabHits : [])
    .slice(0, 4)
    .map((hit) => {
      const gloss = formatBriefGloss(hit.meaning, 14);
      return gloss ? `\`${hit.word}\`（${gloss}）` : `\`${hit.word}\``;
    });
  const coreLineParts = (Array.isArray(coreHints) ? coreHints : [])
    .slice(0, 4)
    .map((hint) => {
      const gloss = formatBriefGloss(hint.gloss, 14);
      return gloss ? `\`${hint.word}\`（${gloss}）` : `\`${hint.word}\``;
    });

  if (vocabLineParts.length || coreLineParts.length) {
    lines.push('>');
    if (vocabLineParts.length) {
      lines.push(`> ⭐ **复现生词**：${vocabLineParts.join(' · ')}`);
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
      lines.push(
        `> ⏰ 今日待复习 **${dueCount}** 词 · [打开「思译伴读」复习 / 查词](sidecar://think-vocab/panel/)`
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

  let translatedParas = [];
  if (mode !== 'original') {
    // Strict overall 3.2s deadline so we NEVER stall the agent execution loop
    const timeoutBudgetMs = Number(process.env.THINK_VOCAB_HOOK_TIMEOUT_MS) || 3200;
    let timerId = null;
    const translated = await Promise.race([
      translateParagraphs(selectedParas, {
        settings,
        timeoutMs: Math.max(1500, timeoutBudgetMs - 200),
      }),
      new Promise((_, reject) => {
        timerId = setTimeout(() => reject(new Error('hook timeout')), timeoutBudgetMs);
      }),
    ]).finally(() => {
      if (timerId) clearTimeout(timerId);
    });

    translatedParas = Array.isArray(translated?.translations) ? translated.translations : [];
    const nonEmptyZh = translatedParas.filter((s) => s && s.trim());
    if (!nonEmptyZh.length) {
      process.stdout.write('{}');
      return;
    }
  }

  // Zero-token offline vocabulary recall, high-frequency hints, and first-step due reminder
  const isFirstInConversation = lastDone < 0;
  const needVocabData =
    Boolean(settings.inlineShowVocabHints) ||
    (Boolean(settings.inlineShowReviewHint) && isFirstInConversation);
  const vocabItems = needVocabData ? getVocabStore().items : [];

  let vocabHits = [];
  let coreHints = [];
  if (settings.inlineShowVocabHints) {
    const joinedText = selectedParas.join('\n');
    const { index: vocabIndex, knownLemmas } = buildVocabLookupIndex(vocabItems);
    vocabHits = findVocabHitsInText(joinedText, vocabIndex, knownLemmas, {
      limit: 4,
      prioritizeUnmastered: true,
    });
    coreHints = extractInlineCoreHints(joinedText, knownLemmas, {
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
    mode,
    originalParagraphs: selectedParas,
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
