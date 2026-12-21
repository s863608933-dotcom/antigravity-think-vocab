import { CORE_VOCAB, isCoreHintWord, normalizeLemma } from '../../lib/core-vocab.mjs';
import { fetchPronunciationAudio, lookupTerm } from '../../lib/dictionary.mjs';
import { getDataDir } from '../../lib/paths.mjs';
import { detectSystemProxyUrl } from '../../lib/proxy-fetch.mjs';
import { calculateSm2, exportVocab, getDueVocabItems } from '../../lib/sm2.mjs';
import {
  clearTranslationCache,
  deleteVocabItem,
  getCacheStats,
  getSettings,
  getVocabStore,
  normalizeVocabKey,
  updateSettings,
  updateVocabItem,
  upsertVocabItem,
} from '../../lib/store.mjs';
import {
  getConversationInfo,
  listRecentConversations,
  pickActiveConversation,
  readThinkingBlocks,
  sortThinkingBlocks,
} from '../../lib/transcript.mjs';
import {
  isMostlyChinese,
  testLlmConnection,
  translateParagraphs,
  translateSelection,
} from '../../lib/translator.mjs';
import {
  applyPluginUpdate,
  checkForUpdates,
  getCachedUpdateStatus,
  getInstalledVersion,
} from '../../lib/updater.mjs';

export const API_ROUTES = Object.freeze([
  { path: '/api/bootstrap', method: 'GET' },
  { path: '/api/thoughts', method: 'GET' },
  { path: '/api/translate', method: 'POST' },
  { path: '/api/dict', method: 'GET' },
  { path: '/api/tts', method: 'GET' },
  { path: '/api/vocab', method: 'GET' },
  { path: '/api/vocab', method: 'POST' },
  { path: '/api/vocab/update', method: 'POST' },
  { path: '/api/vocab/delete', method: 'POST' },
  { path: '/api/vocab/review', method: 'POST' },
  { path: '/api/vocab/export', method: 'GET' },
  { path: '/api/settings', method: 'GET' },
  { path: '/api/settings', method: 'POST' },
  { path: '/api/settings/test-llm', method: 'POST' },
  { path: '/api/cache/clear', method: 'POST' },
  { path: '/api/update/status', method: 'GET' },
  { path: '/api/update/apply', method: 'POST' },
  { path: '/api/update/skip', method: 'POST' },
  { path: '/api/update/restart', method: 'POST' },
]);

function jsonResponse(status, obj) {
  return {
    status,
    contentType: 'application/json; charset=utf-8',
    headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' },
    body: JSON.stringify(obj),
  };
}

function computeVocabStats(items) {
  const now = Date.now();
  let newCount = 0;
  let learningCount = 0;
  let masteredCount = 0;
  let totalLookups = 0;

  for (const it of items) {
    if (it.mastery === 'mastered') masteredCount += 1;
    else if (it.mastery === 'learning') learningCount += 1;
    else newCount += 1;
    totalLookups += Number(it.lookupCount) || 1;
  }

  const dueItems = getDueVocabItems(items, now);
  return {
    total: items.length,
    newCount,
    learningCount,
    masteredCount,
    dueCount: dueItems.length,
    totalLookups,
  };
}

function buildVocabLookupIndex(items) {
  const index = {};
  const knownLemmas = new Set();
  for (const it of items) {
    const key = normalizeVocabKey(it.word);
    const lemma = normalizeVocabKey(it.lemma || key);
    if (key) {
      knownLemmas.add(key);
      index[key] = {
        word: it.word,
        lemma,
        mastery: it.mastery || 'new',
        meaning: it.meaning || '',
        usphone: it.usphone || '',
      };
    }
    if (lemma && !index[lemma]) {
      knownLemmas.add(lemma);
      index[lemma] = {
        word: it.word,
        lemma,
        mastery: it.mastery || 'new',
        meaning: it.meaning || '',
        usphone: it.usphone || '',
      };
    }
  }
  return { index, knownLemmas };
}

function extractCoreHintsForBlocks(blocks, knownLemmas) {
  const hints = {};
  const re = /\b[A-Za-z][A-Za-z'-]{2,28}\b/g;
  for (const block of blocks) {
    let m;
    while ((m = re.exec(block.thinking)) !== null) {
      const raw = m[0].toLowerCase();
      const lemma = normalizeLemma(raw, knownLemmas);
      if (Object.prototype.hasOwnProperty.call(CORE_VOCAB, lemma) && isCoreHintWord(raw)) {
        hints[raw] = { lemma, gloss: CORE_VOCAB[lemma] };
        hints[lemma] = { lemma, gloss: CORE_VOCAB[lemma] };
      }
    }
  }
  return hints;
}

function findVocabHitsInBlock(text, vocabIndex, knownLemmas) {
  const hits = new Map();
  const re = /\b[A-Za-z][A-Za-z'-]{1,28}\b/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const raw = m[0].toLowerCase();
    const lemma = normalizeLemma(raw, knownLemmas);
    const hit = vocabIndex[raw] || vocabIndex[lemma];
    if (hit && !hits.has(hit.word)) {
      hits.set(hit.word, hit);
    }
  }
  return [...hits.values()];
}

export async function dispatchApiRequest(pathname, method, params = {}, runtime = {}) {
  const upper = String(method || 'GET').toUpperCase();
  try {
    if (pathname === '/api/bootstrap' && upper === 'GET') {
      const settings = getSettings();
      const scope =
        params.scope === 'all' || params.scope === 'current'
          ? params.scope
          : settings.conversationScope;
      const vocab = getVocabStore();
      const requestedCid = String(params.conversationId || '').trim();
      const envCid = String(process.env.ANTIGRAVITY_CONVERSATION_ID || '').trim();
      const hostCid = requestedCid || envCid;
      const hostBound = Boolean(hostCid);

      let conversations = [];
      let currentConversation = null;
      let activeConversationId = '';

      if (scope === 'current') {
        if (hostCid) {
          currentConversation = await getConversationInfo(hostCid);
          activeConversationId = hostCid;
          conversations = currentConversation ? [currentConversation] : [];
        } else {
          const recent = await listRecentConversations(10);
          currentConversation = pickActiveConversation(recent);
          activeConversationId = currentConversation?.id || '';
          conversations = currentConversation ? [currentConversation] : [];
        }
      } else {
        conversations = await listRecentConversations(30);
        if (hostCid) {
          const existing = conversations.find((c) => c.id === hostCid);
          if (existing) {
            currentConversation = existing;
          } else {
            currentConversation = await getConversationInfo(hostCid);
            if (currentConversation) {
              conversations = [currentConversation, ...conversations];
            }
          }
          activeConversationId = hostCid;
        } else {
          currentConversation = pickActiveConversation(conversations);
          activeConversationId = currentConversation?.id || '';
        }
      }

      return jsonResponse(200, {
        settings,
        conversations,
        currentConversation,
        activeConversationId,
        hostBound,
        vocabStats: computeVocabStats(vocab.items),
        cacheStats: getCacheStats(),
        detectedProxy: detectSystemProxyUrl(),
        coreVocabCount: Object.keys(CORE_VOCAB).length,
        dataDir: getDataDir(),
        currentVersion: getInstalledVersion(),
        updateSummary: getCachedUpdateStatus({ settings }),
      });
    }

    if (pathname === '/api/thoughts' && upper === 'GET') {
      const settings = getSettings();
      const followActive = String(params.followActive ?? '0') === '1';
      let cid = followActive ? '' : String(params.conversationId || '').trim();
      let conversationMeta = null;

      if (!cid) {
        cid = String(process.env.ANTIGRAVITY_CONVERSATION_ID || '').trim();
      }
      if (!cid) {
        const recent = await listRecentConversations(10);
        conversationMeta = pickActiveConversation(recent);
        cid = conversationMeta?.id || '';
      }
      if (cid && !conversationMeta) {
        conversationMeta = await getConversationInfo(cid);
      }

      const sortOrder =
        params.sort === 'asc' || params.sort === 'desc'
          ? params.sort
          : settings.thoughtSortOrder;

      const { filePath, mtimeMs, blocks } = readThinkingBlocks(cid);
      const shouldTranslate = String(params.translate ?? '1') !== '0';
      const forceRefresh = String(params.force ?? '0') === '1';

      const vocab = getVocabStore();
      const { index: vocabIndex, knownLemmas } = buildVocabLookupIndex(vocab.items);
      const coreHints = extractCoreHintsForBlocks(blocks, knownLemmas);

      // Collect all paragraphs across blocks for batched cached translation
      const allParas = [];
      const paraMap = [];
      for (let bIdx = 0; bIdx < blocks.length; bIdx += 1) {
        const block = blocks[bIdx];
        for (let pIdx = 0; pIdx < block.paragraphs.length; pIdx += 1) {
          const text = block.paragraphs[pIdx];
          const isCode = /^```[\s\S]*```$/.test(text.trim());
          paraMap.push({ bIdx, pIdx, isCode, text });
          allParas.push(text);
        }
      }

      let translations = new Array(allParas.length).fill('');
      let engine = 'none';
      let translationError = '';

      if (shouldTranslate && allParas.length > 0) {
        try {
          const trRes = await translateParagraphs(allParas, {
            settings,
            forceRefresh,
            timeoutMs: 6500,
          });
          translations = trRes.translations;
          engine = trRes.engine;
        } catch (err) {
          translationError = err.message;
        }
      }

      const enrichedBlocks = blocks.map((block) => ({
        stepIndex: block.stepIndex,
        createdAt: block.createdAt,
        model: block.model,
        wordCount: block.wordCount,
        toolNames: block.toolNames,
        isMostlyChinese: isMostlyChinese(block.thinking),
        vocabHits: findVocabHitsInBlock(block.thinking, vocabIndex, knownLemmas),
        paragraphs: [],
      }));

      for (let i = 0; i < paraMap.length; i += 1) {
        const entry = paraMap[i];
        enrichedBlocks[entry.bIdx].paragraphs.push({
          en: entry.text,
          zh: translations[i] || '',
          isCode: entry.isCode,
        });
      }

      const sortedBlocks = sortThinkingBlocks(enrichedBlocks, sortOrder);

      return jsonResponse(200, {
        conversationId: cid,
        conversationMeta,
        sortOrder,
        transcriptFound: Boolean(filePath),
        mtimeMs,
        engine,
        translationError,
        blocks: sortedBlocks,
        vocabIndex,
        coreHints,
        vocabStats: computeVocabStats(vocab.items),
      });
    }

    if (pathname === '/api/translate' && upper === 'POST') {
      const text = String(params.text || '').trim();
      if (!text) return jsonResponse(400, { error: 'text is required' });
      const res = await translateSelection(text, {
        contextSentence: String(params.contextSentence || ''),
        explain: Boolean(params.explain),
      });
      return jsonResponse(200, res);
    }

    if (pathname === '/api/dict' && upper === 'GET') {
      const word = String(params.word || '').trim();
      const sentence = String(params.sentence || '').trim();
      if (!word) return jsonResponse(400, { error: 'word is required' });
      const info = await lookupTerm(word, { sentence });
      const vocab = getVocabStore();
      const key = normalizeVocabKey(info.word);
      const qKey = normalizeVocabKey(word);
      const existing = vocab.items.find((it) => {
        const k = normalizeVocabKey(it.word);
        const l = normalizeVocabKey(it.lemma);
        return k === key || k === qKey || l === info.lemma;
      });
      return jsonResponse(200, {
        ...info,
        inVocab: Boolean(existing),
        vocabItem: existing || null,
      });
    }

    if (pathname === '/api/tts' && upper === 'GET') {
      const word = String(params.word || params.text || '').trim();
      const accent = ['us', 'uk', 'au'].includes(params.accent) ? params.accent : '';
      const voice = String(params.voice || '').trim();
      if (!word) return jsonResponse(400, { error: 'word is required' });
      const audio = await fetchPronunciationAudio(word, { accent, voice });
      return jsonResponse(200, {
        word,
        accent: audio.accent,
        voiceUsed: audio.voiceUsed,
        dataUrl: audio.dataUrl,
      });
    }

    if (pathname === '/api/vocab' && upper === 'GET') {
      const vocab = getVocabStore();
      return jsonResponse(200, {
        items: vocab.items,
        stats: computeVocabStats(vocab.items),
        dueWords: getDueVocabItems(vocab.items).map((it) => it.word),
      });
    }

    if (pathname === '/api/vocab' && upper === 'POST') {
      const { item, created } = upsertVocabItem(params);
      const vocab = getVocabStore();
      return jsonResponse(200, {
        item,
        created,
        stats: computeVocabStats(vocab.items),
      });
    }

    if (pathname === '/api/vocab/update' && upper === 'POST') {
      const word = String(params.word || '').trim();
      if (!word) return jsonResponse(400, { error: 'word is required' });
      const item = updateVocabItem(word, params);
      if (!item) return jsonResponse(404, { error: 'word not found' });
      const vocab = getVocabStore();
      return jsonResponse(200, { item, stats: computeVocabStats(vocab.items) });
    }

    if (pathname === '/api/vocab/delete' && upper === 'POST') {
      const word = String(params.word || '').trim();
      if (!word) return jsonResponse(400, { error: 'word is required' });
      const deleted = deleteVocabItem(word);
      const vocab = getVocabStore();
      return jsonResponse(200, { deleted, stats: computeVocabStats(vocab.items) });
    }

    if (pathname === '/api/vocab/review' && upper === 'POST') {
      const word = String(params.word || '').trim();
      const rating = String(params.rating || 'good').trim();
      if (!word) return jsonResponse(400, { error: 'word is required' });
      const vocab = getVocabStore();
      const existing = vocab.items.find(
        (it) => normalizeVocabKey(it.word) === normalizeVocabKey(word)
      );
      if (!existing) return jsonResponse(404, { error: 'word not found' });
      const next = calculateSm2(existing.sm2, rating);
      const updated = updateVocabItem(word, next);
      const refreshed = getVocabStore();
      return jsonResponse(200, {
        item: updated,
        stats: computeVocabStats(refreshed.items),
      });
    }

    if (pathname === '/api/vocab/export' && upper === 'GET') {
      const format = String(params.format || 'anki').toLowerCase();
      const vocab = getVocabStore();
      const exported = exportVocab(vocab.items, format);
      return jsonResponse(200, exported);
    }

    if (pathname === '/api/settings' && upper === 'GET') {
      return jsonResponse(200, {
        settings: getSettings(),
        detectedProxy: detectSystemProxyUrl(),
        cacheStats: getCacheStats(),
      });
    }

    if (pathname === '/api/settings' && upper === 'POST') {
      const settings = updateSettings(params);
      return jsonResponse(200, {
        settings,
        detectedProxy: detectSystemProxyUrl(),
        cacheStats: getCacheStats(),
      });
    }

    if (pathname === '/api/settings/test-llm' && upper === 'POST') {
      const result = await testLlmConnection(params);
      return jsonResponse(200, result);
    }

    if (pathname === '/api/cache/clear' && upper === 'POST') {
      clearTranslationCache();
      return jsonResponse(200, { ok: true, cacheStats: getCacheStats() });
    }

    if (pathname === '/api/update/status' && upper === 'GET') {
      const settings = getSettings();
      const shouldCheck = String(params.check ?? '0') === '1';
      const force = String(params.force ?? '0') === '1';
      const status =
        shouldCheck || force
          ? await checkForUpdates({ force, settings })
          : getCachedUpdateStatus({ settings });
      return jsonResponse(200, status);
    }

    if (pathname === '/api/update/skip' && upper === 'POST') {
      const version = String(params.version ?? '').trim();
      const settings = updateSettings({ skippedUpdateVersion: version });
      return jsonResponse(200, getCachedUpdateStatus({ settings }));
    }

    if (pathname === '/api/update/apply' && upper === 'POST') {
      const settings = getSettings();
      const preferZip = Boolean(params.preferZip);
      const result = await applyPluginUpdate({ settings, preferZip });
      const canRestart = typeof runtime?.onRestart === 'function';
      if (canRestart) {
        runtime.onRestart({ reason: 'update', ...result });
      }
      return jsonResponse(200, { ...result, restarting: canRestart });
    }

    if (pathname === '/api/update/restart' && upper === 'POST') {
      const canRestart = typeof runtime?.onRestart === 'function';
      if (canRestart) {
        runtime.onRestart({ reason: 'manual' });
      }
      return jsonResponse(200, {
        ok: true,
        currentVersion: getInstalledVersion(),
        restarting: canRestart,
      });
    }

    return jsonResponse(404, { error: `Unknown route: ${upper} ${pathname}` });
  } catch (err) {
    return jsonResponse(500, { error: err?.message || 'Internal Server Error' });
  }
}
