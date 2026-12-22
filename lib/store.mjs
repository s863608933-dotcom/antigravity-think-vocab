import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { ensureDir, getStorePaths } from './paths.mjs';

export const DEFAULT_SETTINGS = Object.freeze({
  studyLang: 'en', // 'en' | 'ja'
  showFurigana: true, // Show <ruby> furigana on Japanese Kanji by default
  showJaWordGloss: false, // Show 1-to-1 Chinese gloss right after each Japanese word in reader
  inlineTranslateEnabled: true,
  inlineMode: 'bilingual', // 'original' | 'translation' | 'bilingual'
  inlineJaWordGloss: false, // Append 1-to-1 Chinese gloss after each Japanese word in main chat inline
  inlineShowVocabHints: true,
  inlineShowReviewHint: true,
  inlineMaxChars: 2400,
  readingMode: 'bilingual', // 'bilingual' | 'blur' | 'en' | 'zh'
  conversationScope: 'current', // 'current' | 'all'
  thoughtSortOrder: 'desc', // 'desc' | 'asc'
  autoCheckUpdates: true,
  skippedUpdateVersion: '',
  showCoreHints: true,
  themeMode: 'auto', // 'auto' (follow Antigravity) | 'dark' | 'light'
  uiLang: 'auto', // 'auto' | 'zh-CN' | 'zh-TW' | 'en'
  targetLang: 'zh-CN', // 'zh-CN' | 'zh-TW' | 'ja' | 'ko' | 'es' | 'fr'
  accent: 'us', // 'us' | 'uk' | 'au'
  voiceEngine: 'auto', // 'auto' | 'youdao-us' | 'youdao-uk' | 'google-us' | 'google-uk' | 'google-au' | 'system'
  systemVoiceName: '',
  jaVoiceEngine: 'auto', // 'auto' | 'youdao-ja' | 'google-ja' | 'system'
  jaSystemVoiceName: '',
  speechRate: 1.0, // 0.75 ~ 1.35
  autoSpeak: false,
  provider: 'free', // 'free' | 'llm'
  llm: {
    protocol: 'openai', // 'openai' | 'gemini'
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: '',
    model: 'deepseek-chat',
  },
  proxy: {
    mode: 'auto', // 'auto' | 'direct' | 'custom'
    url: '',
  },
});

const MAX_CACHE_ENTRIES = 4000;

export function readJsonSafe(filePath, fallback) {
  try {
    if (!existsSync(filePath)) return structuredClone(fallback);
    const raw = readFileSync(filePath, 'utf8');
    if (!raw.trim()) return structuredClone(fallback);
    return JSON.parse(raw);
  } catch {
    return structuredClone(fallback);
  }
}

export function writeJsonAtomic(filePath, data) {
  ensureDir(dirname(filePath));
  const payload = JSON.stringify(data, null, 2);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  writeFileSync(tmpPath, payload, 'utf8');
  let lastErr = null;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      renameSync(tmpPath, filePath);
      return;
    } catch (err) {
      lastErr = err;
      if (attempt === 5) break;
      const waitUntil = Date.now() + 25 * (attempt + 1);
      while (Date.now() < waitUntil) {
        // brief synchronous backoff for Windows rename contention
      }
    }
  }
  try {
    rmSync(tmpPath, { force: true });
  } catch {
    // ignore cleanup error
  }
  throw lastErr;
}

export function normalizeSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const studyLang = src.studyLang === 'ja' ? 'ja' : 'en';
  const showFurigana =
    typeof src.showFurigana === 'boolean' ? src.showFurigana : DEFAULT_SETTINGS.showFurigana;
  const showJaWordGloss =
    typeof src.showJaWordGloss === 'boolean'
      ? src.showJaWordGloss
      : DEFAULT_SETTINGS.showJaWordGloss;
  const inlineJaWordGloss =
    typeof src.inlineJaWordGloss === 'boolean'
      ? src.inlineJaWordGloss
      : DEFAULT_SETTINGS.inlineJaWordGloss;
  const readingMode = ['bilingual', 'blur', 'en', 'zh'].includes(src.readingMode)
    ? src.readingMode
    : DEFAULT_SETTINGS.readingMode;
  const conversationScope = ['current', 'all'].includes(src.conversationScope)
    ? src.conversationScope
    : DEFAULT_SETTINGS.conversationScope;
  const thoughtSortOrder = ['desc', 'asc'].includes(src.thoughtSortOrder)
    ? src.thoughtSortOrder
    : DEFAULT_SETTINGS.thoughtSortOrder;
  const themeMode = ['auto', 'dark', 'light'].includes(src.themeMode) ? src.themeMode : 'auto';
  const uiLang = ['auto', 'zh-CN', 'zh-TW', 'en'].includes(src.uiLang) ? src.uiLang : 'auto';
  const targetLang = ['zh-CN', 'zh-TW', 'ja', 'ko', 'es', 'fr'].includes(src.targetLang)
    ? src.targetLang
    : 'zh-CN';
  const accent = ['us', 'uk', 'au'].includes(src.accent) ? src.accent : 'us';
  const voiceEngine = [
    'auto',
    'youdao-us',
    'youdao-uk',
    'google-us',
    'google-uk',
    'google-au',
    'system',
  ].includes(src.voiceEngine)
    ? src.voiceEngine
    : 'auto';
  const jaVoiceEngine = ['auto', 'youdao-ja', 'google-ja', 'system'].includes(src.jaVoiceEngine)
    ? src.jaVoiceEngine
    : 'auto';
  const rawRate = Number(src.speechRate);
  const speechRate =
    Number.isFinite(rawRate) && rawRate >= 0.6 && rawRate <= 1.5
      ? Math.round(rawRate * 100) / 100
      : 1.0;
  const provider = src.provider === 'llm' ? 'llm' : 'free';
  const llmSrc = src.llm && typeof src.llm === 'object' ? src.llm : {};
  const proxySrc = src.proxy && typeof src.proxy === 'object' ? src.proxy : {};
  const maxCharsNum = Number(src.inlineMaxChars);
  const inlineModeAliases = {
    original: 'original',
    en: 'original',
    ja: 'original',
    translation: 'translation',
    zh: 'translation',
    bilingual: 'bilingual',
    both: 'bilingual',
  };
  const rawInlineMode = String(src.inlineMode || '').trim().toLowerCase();
  const inlineMode = inlineModeAliases[rawInlineMode] || DEFAULT_SETTINGS.inlineMode;

  return {
    studyLang,
    showFurigana,
    showJaWordGloss,
    inlineTranslateEnabled:
      typeof src.inlineTranslateEnabled === 'boolean'
        ? src.inlineTranslateEnabled
        : DEFAULT_SETTINGS.inlineTranslateEnabled,
    inlineMode,
    inlineJaWordGloss,
    inlineShowVocabHints:
      typeof src.inlineShowVocabHints === 'boolean'
        ? src.inlineShowVocabHints
        : DEFAULT_SETTINGS.inlineShowVocabHints,
    inlineShowReviewHint:
      typeof src.inlineShowReviewHint === 'boolean'
        ? src.inlineShowReviewHint
        : DEFAULT_SETTINGS.inlineShowReviewHint,
    inlineMaxChars:
      Number.isFinite(maxCharsNum) && maxCharsNum >= 300 && maxCharsNum <= 10000
        ? Math.floor(maxCharsNum)
        : DEFAULT_SETTINGS.inlineMaxChars,
    readingMode,
    conversationScope,
    thoughtSortOrder,
    autoCheckUpdates:
      typeof src.autoCheckUpdates === 'boolean'
        ? src.autoCheckUpdates
        : DEFAULT_SETTINGS.autoCheckUpdates,
    skippedUpdateVersion: String(src.skippedUpdateVersion || '').trim().slice(0, 40),
    showCoreHints:
      typeof src.showCoreHints === 'boolean' ? src.showCoreHints : DEFAULT_SETTINGS.showCoreHints,
    themeMode,
    uiLang,
    targetLang,
    accent,
    voiceEngine,
    systemVoiceName: String(src.systemVoiceName || '').trim().slice(0, 140),
    jaVoiceEngine,
    jaSystemVoiceName: String(src.jaSystemVoiceName || '').trim().slice(0, 140),
    speechRate,
    autoSpeak: typeof src.autoSpeak === 'boolean' ? src.autoSpeak : DEFAULT_SETTINGS.autoSpeak,
    provider,
    llm: {
      protocol: llmSrc.protocol === 'gemini' ? 'gemini' : 'openai',
      baseUrl: String(llmSrc.baseUrl || DEFAULT_SETTINGS.llm.baseUrl).trim(),
      apiKey: String(llmSrc.apiKey || '').trim(),
      model: String(llmSrc.model || DEFAULT_SETTINGS.llm.model).trim(),
    },
    proxy: {
      mode: ['auto', 'direct', 'custom'].includes(proxySrc.mode) ? proxySrc.mode : 'auto',
      url: String(proxySrc.url || '').trim(),
    },
  };
}

export function getSettings() {
  const { settingsPath } = getStorePaths();
  return normalizeSettings(readJsonSafe(settingsPath, DEFAULT_SETTINGS));
}

export function updateSettings(patch) {
  const { settingsPath } = getStorePaths();
  const current = getSettings();
  const next = normalizeSettings({
    ...current,
    ...(patch && typeof patch === 'object' ? patch : {}),
    llm: {
      ...current.llm,
      ...(patch?.llm && typeof patch.llm === 'object' ? patch.llm : {}),
    },
    proxy: {
      ...current.proxy,
      ...(patch?.proxy && typeof patch.proxy === 'object' ? patch.proxy : {}),
    },
  });
  writeJsonAtomic(settingsPath, next);
  return next;
}

// ---------------------------------------------------------------------------
// Translation Cache (shared between PostInvocation Hook and Sidecar Panel)
// ---------------------------------------------------------------------------

export function loadTranslationCache() {
  const { cachePath } = getStorePaths();
  const data = readJsonSafe(cachePath, { version: 1, entries: {} });
  if (!data || typeof data !== 'object' || !data.entries || typeof data.entries !== 'object') {
    return { version: 1, entries: {} };
  }
  return data;
}

export function getCachedTranslation(key) {
  if (!key) return null;
  const cache = loadTranslationCache();
  const hit = cache.entries[key];
  if (!hit || typeof hit.zh !== 'string') return null;
  return hit.zh;
}

export function setCachedTranslations(pairs) {
  if (!pairs || pairs.length === 0) return;
  const { cachePath } = getStorePaths();
  const cache = loadTranslationCache();
  const now = Date.now();
  for (const [key, zh] of pairs) {
    if (!key || typeof zh !== 'string' || !zh.trim()) continue;
    cache.entries[key] = { zh, ts: now };
  }
  const keys = Object.keys(cache.entries);
  if (keys.length > MAX_CACHE_ENTRIES) {
    keys.sort((a, b) => (cache.entries[a]?.ts || 0) - (cache.entries[b]?.ts || 0));
    const dropCount = keys.length - Math.floor(MAX_CACHE_ENTRIES * 0.85);
    for (let i = 0; i < dropCount; i += 1) {
      delete cache.entries[keys[i]];
    }
  }
  writeJsonAtomic(cachePath, cache);
}

export function clearTranslationCache() {
  const { cachePath } = getStorePaths();
  writeJsonAtomic(cachePath, { version: 1, entries: {} });
}

export function loadFuriganaCache() {
  const { furiganaCachePath } = getStorePaths();
  const data = readJsonSafe(furiganaCachePath, { version: 1, entries: {} });
  if (!data || typeof data !== 'object' || !data.entries || typeof data.entries !== 'object') {
    return { version: 1, entries: {} };
  }
  return data;
}

export function setCachedFurigana(pairs) {
  if (!pairs || pairs.length === 0) return;
  const { furiganaCachePath } = getStorePaths();
  const cache = loadFuriganaCache();
  const now = Date.now();
  for (const [key, tokens] of pairs) {
    if (!key || !Array.isArray(tokens) || tokens.length === 0) continue;
    cache.entries[key] = { tokens, ts: now };
  }
  const keys = Object.keys(cache.entries);
  if (keys.length > MAX_CACHE_ENTRIES) {
    keys.sort((a, b) => (cache.entries[a]?.ts || 0) - (cache.entries[b]?.ts || 0));
    const dropCount = keys.length - Math.floor(MAX_CACHE_ENTRIES * 0.85);
    for (let i = 0; i < dropCount; i += 1) {
      delete cache.entries[keys[i]];
    }
  }
  writeJsonAtomic(furiganaCachePath, cache);
}

export function clearFuriganaCache() {
  const { furiganaCachePath } = getStorePaths();
  writeJsonAtomic(furiganaCachePath, { version: 1, entries: {} });
}

const MAX_JA_GLOSS_CACHE_ENTRIES = 6000;

export function loadJaGlossCache() {
  const { jaGlossCachePath } = getStorePaths();
  const data = readJsonSafe(jaGlossCachePath, { version: 1, entries: {} });
  if (!data || typeof data !== 'object' || !data.entries || typeof data.entries !== 'object') {
    return { version: 1, entries: {} };
  }
  return data;
}

export function setCachedJaGlosses(pairs) {
  if (!pairs || pairs.length === 0) return;
  const { jaGlossCachePath } = getStorePaths();
  const cache = loadJaGlossCache();
  const now = Date.now();
  for (const [key, gloss] of pairs) {
    if (!key || typeof gloss !== 'string' || !gloss.trim()) continue;
    cache.entries[key] = { g: gloss.trim(), ts: now };
  }
  const keys = Object.keys(cache.entries);
  if (keys.length > MAX_JA_GLOSS_CACHE_ENTRIES) {
    keys.sort((a, b) => (cache.entries[a]?.ts || 0) - (cache.entries[b]?.ts || 0));
    const dropCount = keys.length - Math.floor(MAX_JA_GLOSS_CACHE_ENTRIES * 0.85);
    for (let i = 0; i < dropCount; i += 1) {
      delete cache.entries[keys[i]];
    }
  }
  writeJsonAtomic(jaGlossCachePath, cache);
}

export function clearJaGlossCache() {
  const { jaGlossCachePath } = getStorePaths();
  writeJsonAtomic(jaGlossCachePath, { version: 1, entries: {} });
}

export function getCacheStats() {
  const cache = loadTranslationCache();
  const furi = loadFuriganaCache();
  const jaGloss = loadJaGlossCache();
  const translationCount = Object.keys(cache.entries).length;
  const furiganaCount = Object.keys(furi.entries).length;
  const jaGlossCount = Object.keys(jaGloss.entries).length;
  return {
    count: translationCount + furiganaCount + jaGlossCount,
    translationCount,
    furiganaCount,
    jaGlossCount,
  };
}

// ---------------------------------------------------------------------------
// Vocabulary Book Store (Dual-Language Isolated: 'en' | 'ja')
// ---------------------------------------------------------------------------

export function normalizeVocabLang(lang, fallbackWord = '') {
  if (lang === 'ja' || lang === 'en') return lang;
  if (fallbackWord && /[\u3040-\u30ff]/.test(String(fallbackWord))) return 'ja';
  return 'en';
}

export function normalizeVocabItem(it) {
  if (!it || typeof it !== 'object') return it;
  const lang = normalizeVocabLang(it.lang, it.word);
  return {
    ...it,
    lang,
    reading: String(it.reading || '').trim(),
    katakana: String(it.katakana || '').trim(),
    romaji: String(it.romaji || '').trim(),
    pitchAccent: String(it.pitchAccent || '').trim(),
  };
}

export function filterVocabItemsByLang(items, lang = '') {
  const list = Array.isArray(items) ? items : [];
  if (lang !== 'en' && lang !== 'ja') return list;
  return list.filter((it) => normalizeVocabLang(it?.lang, it?.word) === lang);
}

export function getVocabStore() {
  const { vocabPath } = getStorePaths();
  const data = readJsonSafe(vocabPath, { version: 1, items: [] });
  if (!Array.isArray(data.items)) {
    return { version: 1, items: [] };
  }
  return {
    version: data.version || 1,
    items: data.items.map(normalizeVocabItem),
  };
}

export function saveVocabStore(store) {
  const { vocabPath } = getStorePaths();
  writeJsonAtomic(vocabPath, {
    version: 1,
    items: Array.isArray(store.items) ? store.items : [],
  });
}

export function normalizeVocabKey(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function upsertVocabItem(input) {
  const key = normalizeVocabKey(input?.word);
  if (!key) throw new Error('word is required');
  const lang =
    input?.lang === 'ja' || input?.lang === 'en'
      ? input.lang
      : input?.reading || /[\u3040-\u30ff]/.test(String(input?.word || ''))
        ? 'ja'
        : 'en';
  const store = getVocabStore();
  const now = Date.now();
  const idx = store.items.findIndex(
    (it) => normalizeVocabLang(it.lang, it.word) === lang && normalizeVocabKey(it.word) === key
  );

  const rawExampleSource = String(input?.exampleEn || input?.exampleText || '').trim();
  const incomingExample = rawExampleSource
    ? {
        en: rawExampleSource.slice(0, 600),
        zh: String(input.exampleZh || '').trim().slice(0, 600),
        ...(input?.exampleRawEn ? { rawEn: String(input.exampleRawEn).trim().slice(0, 600) } : {}),
        conversationId: String(input.conversationId || '').trim(),
        createdAt: now,
      }
    : null;

  if (idx >= 0) {
    const existing = store.items[idx];
    const examples = Array.isArray(existing.examples) ? [...existing.examples] : [];
    if (
      incomingExample &&
      !examples.some((ex) => String(ex.en || '').toLowerCase() === incomingExample.en.toLowerCase())
    ) {
      examples.unshift(incomingExample);
      if (examples.length > 6) examples.length = 6;
    }
    const updated = {
      ...existing,
      lang,
      lemma: String(input.lemma || existing.lemma || key).trim().toLowerCase(),
      usphone: String(input.usphone || existing.usphone || '').trim(),
      ukphone: String(input.ukphone || existing.ukphone || '').trim(),
      reading: String(input.reading || existing.reading || '').trim(),
      katakana: String(input.katakana || existing.katakana || '').trim(),
      romaji: String(input.romaji || existing.romaji || '').trim(),
      pitchAccent: String(input.pitchAccent || existing.pitchAccent || '').trim(),
      pos: String(input.pos || existing.pos || '').trim(),
      meaning: String(input.meaning || existing.meaning || '').trim(),
      examTags:
        Array.isArray(input.examTags) && input.examTags.length
          ? [...new Set(input.examTags.map((t) => String(t).trim()).filter(Boolean))]
          : existing.examTags || [],
      note: typeof input.note === 'string' ? input.note.trim() : existing.note || '',
      examples,
      lookupCount: (existing.lookupCount || 1) + 1,
      updatedAt: now,
    };
    store.items[idx] = updated;
    saveVocabStore(store);
    return { item: updated, created: false };
  }

  const createdItem = {
    word: String(input.word).trim(),
    lang,
    lemma: String(input.lemma || key).trim().toLowerCase(),
    usphone: String(input.usphone || '').trim(),
    ukphone: String(input.ukphone || '').trim(),
    reading: String(input.reading || '').trim(),
    katakana: String(input.katakana || '').trim(),
    romaji: String(input.romaji || '').trim(),
    pitchAccent: String(input.pitchAccent || '').trim(),
    pos: String(input.pos || '').trim(),
    meaning: String(input.meaning || '').trim(),
    examTags: Array.isArray(input.examTags)
      ? [...new Set(input.examTags.map((t) => String(t).trim()).filter(Boolean))]
      : [],
    examples: incomingExample ? [incomingExample] : [],
    note: String(input.note || '').trim(),
    lookupCount: 1,
    encounterCount: 1,
    mastery: 'new', // 'new' | 'learning' | 'mastered'
    sm2: {
      repetitions: 0,
      intervalDays: 0,
      easeFactor: 2.5,
      nextReviewAt: now,
      lastReviewAt: 0,
    },
    createdAt: now,
    updatedAt: now,
  };
  store.items.unshift(createdItem);
  saveVocabStore(store);
  return { item: createdItem, created: true };
}

export function updateVocabItem(word, patch, lang = '') {
  const key = normalizeVocabKey(word);
  const targetLang = lang === 'en' || lang === 'ja' ? lang : patch?.lang === 'en' || patch?.lang === 'ja' ? patch.lang : '';
  const store = getVocabStore();
  const idx = store.items.findIndex((it) => {
    if (normalizeVocabKey(it.word) !== key) return false;
    return !targetLang || normalizeVocabLang(it.lang, it.word) === targetLang;
  });
  if (idx < 0) return null;
  const existing = store.items[idx];
  const updated = {
    ...existing,
    ...(typeof patch.meaning === 'string' ? { meaning: patch.meaning.trim() } : {}),
    ...(typeof patch.note === 'string' ? { note: patch.note.trim() } : {}),
    ...(typeof patch.pos === 'string' ? { pos: patch.pos.trim() } : {}),
    ...(typeof patch.reading === 'string' ? { reading: patch.reading.trim() } : {}),
    ...(typeof patch.romaji === 'string' ? { romaji: patch.romaji.trim() } : {}),
    ...(typeof patch.pitchAccent === 'string' ? { pitchAccent: patch.pitchAccent.trim() } : {}),
    ...(['new', 'learning', 'mastered'].includes(patch.mastery)
      ? { mastery: patch.mastery }
      : {}),
    ...(patch.sm2 && typeof patch.sm2 === 'object' ? { sm2: { ...existing.sm2, ...patch.sm2 } } : {}),
    ...(Number.isFinite(patch.encounterCount) ? { encounterCount: patch.encounterCount } : {}),
    updatedAt: Date.now(),
  };
  store.items[idx] = updated;
  saveVocabStore(store);
  return updated;
}

export function deleteVocabItem(word, lang = '') {
  const key = normalizeVocabKey(word);
  const targetLang = lang === 'en' || lang === 'ja' ? lang : '';
  const store = getVocabStore();
  const before = store.items.length;
  store.items = store.items.filter((it) => {
    if (normalizeVocabKey(it.word) !== key) return true;
    return Boolean(targetLang && normalizeVocabLang(it.lang, it.word) !== targetLang);
  });
  if (store.items.length === before) return false;
  saveVocabStore(store);
  return true;
}

// ---------------------------------------------------------------------------
// Hook Idempotency State (prevents duplicate inline translations per step)
// ---------------------------------------------------------------------------

export function getHookState() {
  const { hookStatePath } = getStorePaths();
  const state = readJsonSafe(hookStatePath, { conversations: {} });
  if (!state || typeof state !== 'object' || !state.conversations) {
    return { conversations: {} };
  }
  return state;
}

export function getLastHookTranslatedStep(conversationId) {
  if (!conversationId) return -1;
  const state = getHookState();
  const rec = state.conversations[conversationId];
  return Number.isInteger(rec?.lastStepIndex) ? rec.lastStepIndex : -1;
}

export function setLastHookTranslatedStep(conversationId, stepIndex) {
  if (!conversationId || !Number.isInteger(stepIndex)) return;
  const { hookStatePath } = getStorePaths();
  const state = getHookState();
  state.conversations[conversationId] = {
    lastStepIndex: stepIndex,
    updatedAt: Date.now(),
  };
  // Keep only latest 200 conversations to keep file tiny
  const ids = Object.keys(state.conversations);
  if (ids.length > 200) {
    ids.sort((a, b) => (state.conversations[a]?.updatedAt || 0) - (state.conversations[b]?.updatedAt || 0));
    for (let i = 0; i < ids.length - 160; i += 1) {
      delete state.conversations[ids[i]];
    }
  }
  writeJsonAtomic(hookStatePath, state);
}

// ---------------------------------------------------------------------------
// Plugin Soft-Update State Cache
// ---------------------------------------------------------------------------

const DEFAULT_UPDATE_STATE = Object.freeze({
  lastCheckedAt: 0,
  latestVersion: '',
  tagName: '',
  releaseName: '',
  releaseNotes: '',
  releaseUrl: '',
  publishedAt: '',
  assetName: '',
  assetUrl: '',
  assetSize: 0,
  assetSha256: '',
  source: '',
  lastError: '',
  lastUpdatedAt: 0,
  lastUpdateMethod: '',
});

export function getUpdateState() {
  const { updateStatePath } = getStorePaths();
  const data = readJsonSafe(updateStatePath, DEFAULT_UPDATE_STATE);
  if (!data || typeof data !== 'object') {
    return { ...DEFAULT_UPDATE_STATE };
  }
  return { ...DEFAULT_UPDATE_STATE, ...data };
}

export function saveUpdateState(patch) {
  const { updateStatePath } = getStorePaths();
  const current = getUpdateState();
  const next = {
    ...current,
    ...(patch && typeof patch === 'object' ? patch : {}),
  };
  writeJsonAtomic(updateStatePath, next);
  return next;
}
