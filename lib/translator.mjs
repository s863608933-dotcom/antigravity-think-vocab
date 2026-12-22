import { createHash } from 'node:crypto';
import { detectTextLang } from './ja-utils.mjs';
import { smartFetch } from './proxy-fetch.mjs';
import { getSettings, loadTranslationCache, setCachedTranslations } from './store.mjs';

export { detectTextLang };

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function hashTextKey(providerKey, text) {
  return createHash('sha256')
    .update(`${providerKey}\n${text}`)
    .digest('hex')
    .slice(0, 24);
}

/**
 * Check if text is already predominantly Chinese (never treats Japanese with Kana as Chinese).
 */
export function isMostlyChinese(text) {
  const s = String(text || '').trim();
  if (!s) return true;
  const lang = detectTextLang(s);
  if (lang === 'ja') return false;
  if (lang === 'zh') return true;
  if (lang === 'en') return false;
  return true;
}

/**
 * Resolve the user's native/reference translation language.
 * When actively studying Japanese, avoids translating Japanese into Japanese by falling back to zh-CN.
 */
export function resolveNativeTargetLang(settings) {
  const tl = settings?.targetLang || 'zh-CN';
  if (settings?.studyLang === 'ja' && tl === 'ja') return 'zh-CN';
  return tl;
}

function isAlreadyTargetLang(text, targetLang) {
  const detected = detectTextLang(text);
  const tl = String(targetLang || 'zh-CN').toLowerCase();
  if (tl.startsWith('zh')) return detected === 'zh';
  if (tl === 'ja') return detected === 'ja';
  if (tl.startsWith('en')) return detected === 'en';
  return false;
}

/**
 * Split thinking markdown into clean paragraphs while keeping fenced code blocks intact.
 */
export function splitParagraphs(rawText) {
  const text = String(rawText || '').replace(/\r\n/g, '\n').trim();
  if (!text) return [];

  const lines = text.split('\n');
  const paragraphs = [];
  let buf = [];
  let inFence = false;

  const flush = () => {
    const joined = buf.join('\n').trim();
    if (joined) paragraphs.push(joined);
    buf = [];
  };

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      if (!inFence) {
        if (buf.length) flush();
        inFence = true;
        buf.push(line);
      } else {
        buf.push(line);
        inFence = false;
        flush();
      }
      continue;
    }
    if (inFence) {
      buf.push(line);
      continue;
    }
    if (!line.trim()) {
      if (buf.length) flush();
    } else {
      buf.push(line);
    }
  }
  if (buf.length) flush();
  return paragraphs;
}

/**
 * Replace fenced code blocks, inline code, URLs, and file paths with placeholders
 * so machine translation preserves code identifiers verbatim.
 */
export function protectCodeTokens(text) {
  const tokens = [];
  const stash = (match) => {
    const idx = tokens.length;
    tokens.push(match);
    return `⟦${idx}⟧`;
  };

  let out = String(text || '');
  // Fenced code blocks
  out = out.replace(/```[\s\S]*?```/g, stash);
  // Inline backtick code
  out = out.replace(/`[^`\n]+`/g, stash);
  // URLs
  out = out.replace(/\bhttps?:\/\/[^\s)>"']+/g, stash);
  // Windows absolute paths like C:\Users\...
  out = out.replace(/\b[A-Za-z]:\\[^\s"'`<>|]+/g, stash);
  return { masked: out, tokens };
}

export function restoreCodeTokens(text, tokens) {
  if (!tokens || tokens.length === 0) return String(text || '');
  return String(text || '').replace(/⟦\s*(\d+)\s*⟧/g, (m, numStr) => {
    const idx = Number(numStr);
    return Number.isInteger(idx) && idx >= 0 && idx < tokens.length ? tokens[idx] : m;
  });
}

const TARGET_LANG_LABELS = Object.freeze({
  'zh-CN': '简体中文',
  'zh-TW': '繁體中文',
  ja: '日本語',
  ko: '한국어',
  es: 'Español',
  fr: 'Français',
});

async function translateViaGoogleDictEx(
  endpoint,
  text,
  { sourceLang = 'en', targetLang = 'zh-CN', timeoutMs, proxy }
) {
  const body = new URLSearchParams({ q: text }).toString();
  const res = await smartFetch(
    `${endpoint}?client=dict-chrome-ex&sl=${encodeURIComponent(sourceLang)}&tl=${encodeURIComponent(targetLang)}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'User-Agent': UA,
      },
      body,
    },
    { timeoutMs, proxy }
  );
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const data = res.json();
  if (Array.isArray(data)) {
    if (typeof data[0] === 'string') return data[0];
    if (Array.isArray(data[0]) && typeof data[0][0] === 'string') {
      return data.map((row) => (Array.isArray(row) ? row[0] : String(row))).join('');
    }
  }
  throw new Error('Unexpected Google dict-chrome-ex response');
}

async function translateViaGoogleGtx(
  text,
  { sourceLang = 'en', targetLang = 'zh-CN', timeoutMs, proxy }
) {
  const url =
    `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sourceLang)}&tl=${encodeURIComponent(targetLang)}&dt=t&q=` +
    encodeURIComponent(text);
  const res = await smartFetch(
    url,
    {
      method: 'GET',
      headers: { 'User-Agent': UA },
    },
    { timeoutMs, proxy }
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = res.json();
  if (Array.isArray(data?.[0])) {
    return data[0].map((seg) => (Array.isArray(seg) ? seg[0] : '')).join('');
  }
  throw new Error('Unexpected Google gtx response');
}

async function translateViaLlm(
  text,
  settings,
  { sourceLang = 'en', targetLang = '', timeoutMs, mode = 'translate', contextSentence = '', rawEn = '' }
) {
  const { protocol, baseUrl, apiKey, model } = settings.llm || {};
  if (!apiKey) throw new Error('LLM API Key is empty');
  const effectiveTarget = targetLang || settings.targetLang || 'zh-CN';
  const langLabel = TARGET_LANG_LABELS[effectiveTarget] || '简体中文';

  let systemPrompt;
  if (mode === 'explain') {
    systemPrompt =
      sourceLang === 'ja'
        ? `你是耐心的日语与编程助教。请针对日语初学者，用${langLabel}将用户选中的日语词句翻译自然，并用简洁要点拆解其中的关键汉字读音（平假名）、助词用法、动词原型（辞书形）或句型结构（保持在 180 字以内，不要套话）。`
        : `你是耐心的英语编程助教。请针对英文基础较薄弱的学习者，用${langLabel}把用户选中的英文句子或短语翻译自然，并用简洁要点拆解其中的关键英文词汇和句式结构（保持在 150 字以内，不要套话）。`;
  } else if (effectiveTarget === 'ja') {
    systemPrompt =
      '你是精准的英译日技术翻译助手。请将 AI 编程助手的英文思考过程翻译为自然、地道、易读的日语（以丁寧体 です・ます 为主，常见技术词使用规范片假名或准确汉字）。严格保留所有 ⟦数字⟧ 占位符、代码标识符和段落换行，只输出日语译文，不要附加解释。';
  } else if (sourceLang === 'ja') {
    systemPrompt = `你是精准的日译多语技术翻译助手。请将 AI 编程助手的日语思考过程翻译为自然、清晰、易读的${langLabel}。严格保留所有 ⟦数字⟧ 占位符、代码标识符和段落换行，只输出译文，不要附加解释。`;
  } else {
    systemPrompt = `你是精准的英译多语技术翻译助手。请将 AI 编程助手的英文思考过程翻译为自然、清晰、易读的${langLabel}。严格保留所有 ⟦数字⟧ 占位符、代码标识符和段落换行，只输出译文，不要附加解释。`;
  }

  let userContent = text;
  if (mode === 'explain') {
    const parts = [`选中内容：${text}`];
    if (contextSentence) parts.push(`所在原句：${contextSentence}`);
    if (rawEn) parts.push(`原始英文参考：${rawEn}`);
    userContent = parts.join('\n');
  }

  if (protocol === 'gemini') {
    const cleanBase = (baseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
    const modelName = model || 'gemini-2.0-flash';
    const url = `${cleanBase}/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await smartFetch(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userContent }] }],
          generationConfig: { temperature: 0.2 },
        }),
      },
      { timeoutMs, proxy: settings.proxy }
    );
    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}: ${res.text().slice(0, 140)}`);
    const data = res.json();
    const out = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
    if (!out) throw new Error('Gemini returned empty text');
    return out;
  }

  // Default: OpenAI-compatible protocol (DeepSeek / OpenAI / SiliconFlow / Ollama etc.)
  const cleanBase = (baseUrl || 'https://api.deepseek.com/v1').replace(/\/+$/, '');
  const url = cleanBase.endsWith('/chat/completions') ? cleanBase : `${cleanBase}/chat/completions`;
  const res = await smartFetch(
    url,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: model || 'deepseek-chat',
        temperature: 0.2,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userContent },
        ],
      }),
    },
    { timeoutMs, proxy: settings.proxy }
  );
  if (!res.ok) throw new Error(`LLM HTTP ${res.status}: ${res.text().slice(0, 140)}`);
  const data = res.json();
  const out = String(data?.choices?.[0]?.message?.content || '').trim();
  if (!out) throw new Error('LLM returned empty content');
  return out;
}

export async function translateSingleRaw(
  text,
  settings,
  { sourceLang = 'en', targetLang = '', timeoutMs = 4500, forceProvider = '' } = {}
) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return { zh: '', engine: 'skip' };
  if (/^```[\s\S]*```$/.test(trimmed)) return { zh: '', engine: 'code' };

  const effectiveTarget = targetLang || settings.targetLang || 'zh-CN';
  const effectiveSource = sourceLang || 'en';
  if (isAlreadyTargetLang(trimmed, effectiveTarget)) {
    return { zh: trimmed, engine: 'passthrough' };
  }

  const { masked, tokens } = protectCodeTokens(trimmed);
  const useProvider = forceProvider || settings.provider || 'free';
  const errors = [];

  if (useProvider === 'llm' && settings.llm?.apiKey) {
    try {
      const zhMasked = await translateViaLlm(masked, settings, {
        sourceLang: effectiveSource,
        targetLang: effectiveTarget,
        timeoutMs,
      });
      return { zh: restoreCodeTokens(zhMasked, tokens), engine: `llm:${settings.llm.model || 'custom'}` };
    } catch (err) {
      errors.push(`llm(${err.message})`);
      if (forceProvider === 'llm') throw err;
    }
  }

  const freeChain = [
    {
      name: 'google-clients5',
      fn: () =>
        translateViaGoogleDictEx('https://clients5.google.com/translate_a/t', masked, {
          sourceLang: effectiveSource,
          targetLang: effectiveTarget,
          timeoutMs,
          proxy: settings.proxy,
        }),
    },
    {
      name: 'google-apis-t',
      fn: () =>
        translateViaGoogleDictEx('https://translate.googleapis.com/translate_a/t', masked, {
          sourceLang: effectiveSource,
          targetLang: effectiveTarget,
          timeoutMs,
          proxy: settings.proxy,
        }),
    },
    {
      name: 'google-gtx',
      fn: () =>
        translateViaGoogleGtx(masked, {
          sourceLang: effectiveSource,
          targetLang: effectiveTarget,
          timeoutMs,
          proxy: settings.proxy,
        }),
    },
  ];

  for (const step of freeChain) {
    try {
      const zhMasked = await step.fn();
      if (zhMasked && zhMasked.trim()) {
        return { zh: restoreCodeTokens(zhMasked.trim(), tokens), engine: step.name };
      }
    } catch (err) {
      errors.push(`${step.name}(${err.message})`);
    }
  }

  throw new Error(`All translation engines failed: ${errors.join('; ')}`);
}

function getProviderCacheKey(settings, { forceProvider = '', sourceLang = 'en', targetLang = '' } = {}) {
  const p = forceProvider || settings.provider || 'free';
  const sl = sourceLang || 'en';
  const tl = targetLang || settings.targetLang || 'zh-CN';
  const dirPart = sl === 'en' ? tl : `${sl}->${tl}`;
  if (p === 'llm' && settings.llm?.apiKey) {
    return `llm:${settings.llm.protocol}:${settings.llm.model}:${dirPart}`;
  }
  return `free:${dirPart}`;
}

/**
 * Translate an array of paragraphs with shared persistent cache and batching.
 * Returns { translations: string[], engine: string, cacheHits: number, translatedCount: number }
 */
export async function translateParagraphs(paragraphs, options = {}) {
  const settings = options.settings || getSettings();
  const timeoutMs = options.timeoutMs || 4500;
  const forceRefresh = Boolean(options.forceRefresh);
  const forceProvider = options.forceProvider || '';
  const sourceLang = options.sourceLang || 'en';
  const targetLang = options.targetLang || settings.targetLang || 'zh-CN';
  const providerKey = getProviderCacheKey(settings, { forceProvider, sourceLang, targetLang });

  const cache = loadTranslationCache();
  const results = new Array(paragraphs.length).fill('');
  const pendingIndices = [];
  let cacheHits = 0;

  for (let i = 0; i < paragraphs.length; i += 1) {
    const p = String(paragraphs[i] || '').trim();
    if (!p || /^```[\s\S]*```$/.test(p)) {
      results[i] = '';
      continue;
    }
    if (isAlreadyTargetLang(p, targetLang)) {
      results[i] = p;
      continue;
    }
    const key = hashTextKey(providerKey, p);
    const cached = !forceRefresh ? cache.entries[key]?.zh : null;
    if (cached) {
      results[i] = cached;
      cacheHits += 1;
    } else {
      pendingIndices.push({ index: i, text: p, key });
    }
  }

  if (pendingIndices.length === 0) {
    return { translations: results, engine: 'cache', cacheHits, translatedCount: 0 };
  }

  // Batch pending paragraphs into chunks <= 1400 chars with unique separator for fast round-trips
  const SEP = '\n\n⟦TVSEP⟧\n\n';
  const chunks = [];
  let currentChunk = [];
  let currentLen = 0;

  for (const item of pendingIndices) {
    const addLen = item.text.length + SEP.length;
    if (currentChunk.length > 0 && (currentLen + addLen > 1400 || currentChunk.length >= 6)) {
      chunks.push(currentChunk);
      currentChunk = [];
      currentLen = 0;
    }
    currentChunk.push(item);
    currentLen += addLen;
  }
  if (currentChunk.length > 0) chunks.push(currentChunk);

  const toSave = [];
  let lastEngine = 'free';

  for (const chunk of chunks) {
    if (chunk.length === 1) {
      const item = chunk[0];
      const out = await translateSingleRaw(item.text, settings, {
        sourceLang,
        targetLang,
        timeoutMs,
        forceProvider,
      });
      results[item.index] = out.zh;
      lastEngine = out.engine;
      if (out.zh) toSave.push([item.key, out.zh]);
      continue;
    }

    const joined = chunk.map((it) => it.text).join(SEP);
    const out = await translateSingleRaw(joined, settings, {
      sourceLang,
      targetLang,
      timeoutMs,
      forceProvider,
    });
    lastEngine = out.engine;
    const parts = out.zh.split(/\s*⟦\s*TVSEP\s*⟧\s*/);
    if (parts.length === chunk.length) {
      for (let j = 0; j < chunk.length; j += 1) {
        const piece = parts[j].trim();
        results[chunk[j].index] = piece;
        if (piece) toSave.push([chunk[j].key, piece]);
      }
    } else {
      // Fallback: translate individually if separator count drifted
      for (const item of chunk) {
        const single = await translateSingleRaw(item.text, settings, {
          sourceLang,
          targetLang,
          timeoutMs,
          forceProvider,
        });
        results[item.index] = single.zh;
        lastEngine = single.engine;
        if (single.zh) toSave.push([item.key, single.zh]);
      }
    }
  }

  if (toSave.length > 0) {
    setCachedTranslations(toSave);
  }

  return {
    translations: results,
    engine: lastEngine,
    cacheHits,
    translatedCount: pendingIndices.length,
  };
}

/**
 * Translate or beginner-explain a selected phrase/sentence (supports EN and JA).
 */
export async function translateSelection(
  text,
  {
    contextSentence = '',
    rawEn = '',
    studyLang = '',
    sourceLang = '',
    targetLang = '',
    explain = false,
    settings: overrideSettings,
  } = {}
) {
  const settings = overrideSettings || getSettings();
  const clean = String(text || '').trim();
  if (!clean) return { zh: '', explanation: '', engine: 'skip' };

  const detected = detectTextLang(clean);
  const effectiveSource =
    sourceLang || (studyLang === 'ja' || detected === 'ja' ? 'ja' : 'en');
  const effectiveTarget =
    targetLang ||
    (effectiveSource === 'ja'
      ? resolveNativeTargetLang({ ...settings, studyLang: 'ja' })
      : settings.targetLang || 'zh-CN');

  if (explain && settings.llm?.apiKey) {
    const explanation = await translateViaLlm(clean, settings, {
      sourceLang: effectiveSource,
      targetLang: effectiveTarget,
      timeoutMs: 12000,
      mode: 'explain',
      contextSentence,
      rawEn,
    });
    return { zh: explanation, explanation, engine: `llm:${settings.llm.model || 'custom'}` };
  }

  const res = await translateParagraphs([clean], {
    settings,
    sourceLang: effectiveSource,
    targetLang: effectiveTarget,
    timeoutMs: 5000,
  });
  return {
    zh: res.translations[0] || '',
    explanation: '',
    engine: res.engine,
  };
}

export async function testLlmConnection(llmPatch) {
  const current = getSettings();
  const testSettings = {
    ...current,
    provider: 'llm',
    llm: {
      ...current.llm,
      ...(llmPatch || {}),
    },
  };
  const t0 = Date.now();
  const out = await translateViaLlm('Verify the translation connection.', testSettings, {
    timeoutMs: 10000,
  });
  return { ok: true, sample: out, elapsedMs: Date.now() - t0 };
}
