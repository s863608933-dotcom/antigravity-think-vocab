import {
  getLastHookTranslatedStep,
  getSettings,
  setLastHookTranslatedStep,
} from '../lib/store.mjs';
import { readThinkingBlocks } from '../lib/transcript.mjs';
import { isMostlyChinese, translateParagraphs } from '../lib/translator.mjs';

function readStdin(timeoutMs = 800) {
  return new Promise((resolve) => {
    const chunks = [];
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(Buffer.concat(chunks).toString('utf8'));
    };
    const timer = setTimeout(finish, timeoutMs);
    process.stdin.on('data', (c) => chunks.push(Buffer.from(c)));
    process.stdin.on('end', finish);
    process.stdin.on('error', finish);
    process.stdin.resume();
  });
}

function formatBlockquoteMarkdown(zhParagraphs, { stepIndex, truncated, includePanelLink }) {
  const lines = [];
  lines.push(`> **🌐 思考译文**（Step #${stepIndex}）`);
  for (const para of zhParagraphs) {
    const clean = String(para || '').trim();
    if (!clean) continue;
    lines.push('>');
    for (const subLine of clean.split(/\r?\n/)) {
      lines.push(`> ${subLine}`);
    }
  }
  if (truncated) {
    lines.push('>');
    lines.push('> *（思考较长已精简，完整逐段双语与查词请看右侧「思译伴读」面板）*');
  }
  if (includePanelLink) {
    lines.push('>');
    lines.push('> *[打开「思译伴读」面板：点击/右键查词 · 遮罩盲读 · 生词本](sidecar://think-vocab/panel/)*');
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

  // Translate the latest thinking block in this invocation so inline flow stays concise & fast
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

  // Strict overall 3.2s deadline so we NEVER stall the agent execution loop
  const timeoutBudgetMs = Number(process.env.THINK_VOCAB_HOOK_TIMEOUT_MS) || 3200;
  let timerId = null;
  const translated = await Promise.race([
    translateParagraphs(selectedParas, { settings, timeoutMs: Math.max(1500, timeoutBudgetMs - 200) }),
    new Promise((_, reject) => {
      timerId = setTimeout(() => reject(new Error('hook timeout')), timeoutBudgetMs);
    }),
  ]).finally(() => {
    if (timerId) clearTimeout(timerId);
  });

  const nonEmptyZh = (translated?.translations || []).filter((s) => s && s.trim());
  if (!nonEmptyZh.length) {
    process.stdout.write('{}');
    return;
  }

  if (conversationId) {
    setLastHookTranslatedStep(conversationId, target.stepIndex);
  }

  const markdown = formatBlockquoteMarkdown(nonEmptyZh, {
    stepIndex: target.stepIndex,
    truncated,
    includePanelLink: lastDone < 0,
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
