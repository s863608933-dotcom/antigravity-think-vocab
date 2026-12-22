import { CORE_VOCAB } from '../../lib/core-vocab.mjs';
import { fetchPronunciationAudio, lookupTerm } from '../../lib/dictionary.mjs';
import { JA_CORE_VOCAB } from '../../lib/ja-core-vocab.mjs';
import { annotateJapaneseParagraphs, detectTextLang } from '../../lib/ja-utils.mjs';
import { getDataDir } from '../../lib/paths.mjs';
import { detectSystemProxyUrl } from '../../lib/proxy-fetch.mjs';
import { calculateSm2, exportVocab, getDueVocabItems } from '../../lib/sm2.mjs';
import {
  clearFuriganaCache,
  clearJaGlossCache,
  clearTranslationCache,
  deleteVocabItem,
  filterVocabItemsByLang,
  getCacheStats,
  getSettings,
  getVocabStore,
  normalizeVocabKey,
  normalizeVocabLang,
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
  resolveNativeTargetLang,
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
import {
  buildVocabLookupIndex,
  extractCoreHintsForBlocks,
  findVocabHitsInText,
} from '../../lib/vocab-analyzer.mjs';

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

function resolveRequestLang(params, settings) {
  if (params?.lang === 'ja' || params?.lang === 'en') return params.lang;
  if (params?.studyLang === 'ja' || params?.studyLang === 'en') return params.studyLang;
  return settings?.studyLang === 'ja' ? 'ja' : 'en';
}

function buildDuePreview(items, limit = 20) {
  return getDueVocabItems(items)
    .slice(0, limit)
    .map((it) => ({
      word: it.word,
      lang: normalizeVocabLang(it.lang, it.word),
      usphone: it.usphone || '',
      ukphone: it.ukphone || '',
      reading: it.reading || '',
      romaji: it.romaji || '',
      pitchAccent: it.pitchAccent || '',
      examTags: Array.isArray(it.examTags) ? it.examTags : [],
      pos: it.pos || '',
      meaning: it.meaning || '',
      mastery: it.mastery || 'new',
      exampleEn: it.examples?.[0]?.en || '',
      exampleZh: it.examples?.[0]?.zh || '',
      repetitions: it.sm2?.repetitions || 0,
    }));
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

      const activeLang = resolveRequestLang(params, settings);
      const scopedVocabItems = filterVocabItemsByLang(vocab.items, activeLang);

      return jsonResponse(200, {
        settings,
        studyLang: activeLang,
        conversations,
        currentConversation,
        activeConversationId,
        hostBound,
        vocabStats: computeVocabStats(scopedVocabItems),
        duePreview: buildDuePreview(scopedVocabItems),
        cacheStats: getCacheStats(),
        detectedProxy: detectSystemProxyUrl(),
        coreVocabCount: Object.keys(CORE_VOCAB).length,
        jaCoreVocabCount: Object.keys(JA_CORE_VOCAB).length,
        dataDir: getDataDir(),
        currentVersion: getInstalledVersion(),
        updateSummary: getCachedUpdateStatus({ settings }),
      });
    }

    if (pathname === '/api/thoughts' && upper === 'GET') {
      const settings = getSettings();
      const studyLang = resolveRequestLang(params, settings);
      const nativeTarget = resolveNativeTargetLang({ ...settings, studyLang });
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
      const scopedVocabItems = filterVocabItemsByLang(vocab.items, studyLang);
      const { index: vocabIndex, knownLemmas } = buildVocabLookupIndex(scopedVocabItems, {
        lang: studyLang,
      });

      // Collect all paragraphs across blocks for batched cached translation
      const allParas = [];
      const paraMap = [];
      for (let bIdx = 0; bIdx < blocks.length; bIdx += 1) {
        const block = blocks[bIdx];
        for (let pIdx = 0; pIdx < block.paragraphs.length; pIdx += 1) {
          const text = block.paragraphs[pIdx];
          const isCode = /^```[\s\S]*```$/.test(text.trim());
          const pLang = isCode ? 'other' : detectTextLang(text);
          paraMap.push({ bIdx, pIdx, isCode, text, sourceLang: pLang });
          allParas.push(text);
        }
      }

      let studyTexts = [...allParas];
      let translations = new Array(allParas.length).fill('');
      let jaTokenLists = new Array(allParas.length).fill(null);
      let engine = 'none';
      let translationError = '';

      if (studyLang === 'ja' && allParas.length > 0) {
        const enIndices = [];
        const enTexts = [];
        const jaIndices = [];
        const jaTexts = [];

        for (let i = 0; i < paraMap.length; i += 1) {
          const entry = paraMap[i];
          if (entry.isCode) continue;
          if (entry.sourceLang === 'ja') {
            jaIndices.push(i);
            jaTexts.push(entry.text);
          } else {
            enIndices.push(i);
            enTexts.push(entry.text);
          }
        }

        const tasks = [];
        // 1. EN -> JA (learning study text)
        if (enTexts.length > 0) {
          tasks.push(
            translateParagraphs(enTexts, {
              settings,
              sourceLang: 'en',
              targetLang: 'ja',
              forceRefresh,
              timeoutMs: 6500,
            }).then((res) => ({ kind: 'en2ja', res }))
          );
        }
        // 2. EN -> Native (Chinese reference)
        if (shouldTranslate && enTexts.length > 0) {
          tasks.push(
            translateParagraphs(enTexts, {
              settings,
              sourceLang: 'en',
              targetLang: nativeTarget,
              forceRefresh,
              timeoutMs: 6500,
            }).then((res) => ({ kind: 'en2zh', res }))
          );
        }
        // 3. Native JA -> Native (Chinese reference)
        if (shouldTranslate && jaTexts.length > 0) {
          tasks.push(
            translateParagraphs(jaTexts, {
              settings,
              sourceLang: 'ja',
              targetLang: nativeTarget,
              forceRefresh,
              timeoutMs: 6500,
            }).then((res) => ({ kind: 'ja2zh', res }))
          );
        }

        const settled = await Promise.allSettled(tasks);
        const errs = [];
        for (const out of settled) {
          if (out.status === 'rejected') {
            errs.push(out.reason?.message || 'translation failed');
            continue;
          }
          const { kind, res } = out.value;
          if (res?.engine) engine = res.engine;
          if (kind === 'en2ja') {
            for (let k = 0; k < enIndices.length; k += 1) {
              studyTexts[enIndices[k]] = res.translations[k] || enTexts[k];
            }
          } else if (kind === 'en2zh') {
            for (let k = 0; k < enIndices.length; k += 1) {
              translations[enIndices[k]] = res.translations[k] || '';
            }
          } else if (kind === 'ja2zh') {
            for (let k = 0; k < jaIndices.length; k += 1) {
              translations[jaIndices[k]] = res.translations[k] || '';
            }
          }
        }
        if (errs.length) translationError = errs.join('; ');

        // Annotate Japanese paragraphs with morphological tokens + Furigana (+ optional 1-to-1 word glosses)
        const wantWordGloss =
          params.wordGloss === '1'
            ? true
            : params.wordGloss === '0'
              ? false
              : Boolean(settings.showJaWordGloss);
        try {
          const furiRes = await annotateJapaneseParagraphs(studyTexts, {
            settings,
            forceRefresh,
            timeoutMs: 5200,
            includeGloss: wantWordGloss,
            vocabIndex,
            targetLang: nativeTarget,
            glossTimeoutMs: 3200,
            offlineOnly: process.env.THINK_VOCAB_OFFLINE_TESTS === '1',
          });
          jaTokenLists = furiRes.tokenLists;
        } catch {
          // annotateJapaneseParagraphs falls back internally, keep safe
        }
      } else if (shouldTranslate && allParas.length > 0) {
        try {
          const jaIndices = [];
          const jaTexts = [];
          const enIndices = [];
          const enTexts = [];
          for (let i = 0; i < paraMap.length; i += 1) {
            if (paraMap[i].isCode) continue;
            if (paraMap[i].sourceLang === 'ja') {
              jaIndices.push(i);
              jaTexts.push(paraMap[i].text);
            } else {
              enIndices.push(i);
              enTexts.push(paraMap[i].text);
            }
          }
          if (enTexts.length > 0) {
            const trRes = await translateParagraphs(enTexts, {
              settings,
              sourceLang: 'en',
              targetLang: nativeTarget,
              forceRefresh,
              timeoutMs: 6500,
            });
            for (let k = 0; k < enIndices.length; k += 1) {
              translations[enIndices[k]] = trRes.translations[k] || '';
            }
            engine = trRes.engine;
          }
          if (jaTexts.length > 0) {
            const trJa = await translateParagraphs(jaTexts, {
              settings,
              sourceLang: 'ja',
              targetLang: nativeTarget,
              forceRefresh,
              timeoutMs: 6500,
            });
            for (let k = 0; k < jaIndices.length; k += 1) {
              translations[jaIndices[k]] = trJa.translations[k] || '';
            }
            if (engine === 'none') engine = trJa.engine;
          }
        } catch (err) {
          translationError = err.message;
        }
      }

      const enrichedBlocks = blocks.map((block) => ({
        stepIndex: block.stepIndex,
        createdAt: block.createdAt,
        model: block.model,
        sourceLang: block.sourceLang || detectTextLang(block.thinking),
        wordCount: block.wordCount,
        toolNames: block.toolNames,
        isMostlyChinese: isMostlyChinese(block.thinking),
        vocabHits: [],
        paragraphs: [],
        _studyParts: [],
        _jaTokenLists: [],
      }));

      for (let i = 0; i < paraMap.length; i += 1) {
        const entry = paraMap[i];
        const study = entry.isCode ? entry.text : studyTexts[i] || entry.text;
        const jaTokens = studyLang === 'ja' && !entry.isCode ? jaTokenLists[i] || [] : undefined;
        enrichedBlocks[entry.bIdx].paragraphs.push({
          en: entry.text,
          study,
          ...(jaTokens ? { jaTokens } : {}),
          zh: translations[i] || '',
          sourceLang: entry.sourceLang,
          isCode: entry.isCode,
        });
        if (!entry.isCode) {
          enrichedBlocks[entry.bIdx]._studyParts.push(study);
          if (jaTokens) enrichedBlocks[entry.bIdx]._jaTokenLists.push(jaTokens);
        }
      }

      const hintInputBlocks = [];
      for (const blk of enrichedBlocks) {
        const studyJoined = blk._studyParts.join('\n');
        const flatTokens =
          studyLang === 'ja' ? blk._jaTokenLists.flat() : null;
        blk.vocabHits = findVocabHitsInText(studyJoined, vocabIndex, knownLemmas, {
          lang: studyLang,
          tokens: flatTokens,
        });
        if (studyLang === 'ja') {
          blk.wordCount = (
            studyJoined.match(/[\u3040-\u30ff\u4e00-\u9fff]|[A-Za-z][A-Za-z'-]*/g) || []
          ).length;
        }
        hintInputBlocks.push({
          thinking: studyJoined,
          studyText: studyJoined,
          jaTokenLists: blk._jaTokenLists,
        });
        delete blk._studyParts;
        delete blk._jaTokenLists;
      }

      const coreHints = extractCoreHintsForBlocks(hintInputBlocks, knownLemmas, {
        lang: studyLang,
      });
      const sortedBlocks = sortThinkingBlocks(enrichedBlocks, sortOrder);

      const jaWordGlossEnabled =
        studyLang === 'ja' &&
        (params.wordGloss === '1'
          ? true
          : params.wordGloss === '0'
            ? false
            : Boolean(settings.showJaWordGloss));

      return jsonResponse(200, {
        conversationId: cid,
        conversationMeta,
        studyLang,
        jaWordGlossEnabled,
        sortOrder,
        transcriptFound: Boolean(filePath),
        mtimeMs,
        engine,
        translationError,
        blocks: sortedBlocks,
        vocabIndex,
        coreHints,
        vocabStats: computeVocabStats(scopedVocabItems),
        duePreview: buildDuePreview(scopedVocabItems),
      });
    }

    if (pathname === '/api/translate' && upper === 'POST') {
      const text = String(params.text || '').trim();
      if (!text) return jsonResponse(400, { error: 'text is required' });
      const settings = getSettings();
      const studyLang = resolveRequestLang(params, settings);
      const res = await translateSelection(text, {
        contextSentence: String(params.contextSentence || ''),
        rawEn: String(params.rawEn || ''),
        studyLang,
        sourceLang: String(params.sourceLang || ''),
        explain: Boolean(params.explain),
        settings,
      });
      return jsonResponse(200, res);
    }

    if (pathname === '/api/dict' && upper === 'GET') {
      const word = String(params.word || '').trim();
      const sentence = String(params.sentence || '').trim();
      if (!word) return jsonResponse(400, { error: 'word is required' });
      const settings = getSettings();
      const reqLang = params.lang === 'ja' || params.lang === 'en' ? params.lang : settings.studyLang;
      const info = await lookupTerm(word, { sentence, lang: reqLang, settings });
      const vocab = getVocabStore();
      const scoped = filterVocabItemsByLang(vocab.items, info.lang);
      const key = normalizeVocabKey(info.word);
      const qKey = normalizeVocabKey(word);
      const existing = scoped.find((it) => {
        const k = normalizeVocabKey(it.word);
        const l = normalizeVocabKey(it.lemma);
        return k === key || k === qKey || (info.lemma && l === normalizeVocabKey(info.lemma));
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
      const lang = params.lang === 'ja' || params.lang === 'en' ? params.lang : '';
      if (!word) return jsonResponse(400, { error: 'word is required' });
      const audio = await fetchPronunciationAudio(word, { accent, voice, lang });
      return jsonResponse(200, {
        word,
        lang: audio.lang,
        accent: audio.accent,
        voiceUsed: audio.voiceUsed,
        dataUrl: audio.dataUrl,
      });
    }

    if (pathname === '/api/vocab' && upper === 'GET') {
      const settings = getSettings();
      const lang = params.lang === 'all' ? 'all' : resolveRequestLang(params, settings);
      const vocab = getVocabStore();
      const items = lang === 'all' ? vocab.items : filterVocabItemsByLang(vocab.items, lang);
      return jsonResponse(200, {
        lang,
        items,
        stats: computeVocabStats(items),
        dueWords: getDueVocabItems(items).map((it) => it.word),
        duePreview: buildDuePreview(items),
      });
    }

    if (pathname === '/api/vocab' && upper === 'POST') {
      const settings = getSettings();
      const input = {
        ...params,
        lang:
          params.lang === 'ja' || params.lang === 'en'
            ? params.lang
            : settings.studyLang === 'ja' || /[\u3040-\u30ff]/.test(String(params.word || ''))
              ? 'ja'
              : 'en',
      };
      const { item, created } = upsertVocabItem(input);
      const vocab = getVocabStore();
      const scoped = filterVocabItemsByLang(vocab.items, item.lang);
      return jsonResponse(200, {
        item,
        created,
        stats: computeVocabStats(scoped),
        duePreview: buildDuePreview(scoped),
      });
    }

    if (pathname === '/api/vocab/update' && upper === 'POST') {
      const word = String(params.word || '').trim();
      if (!word) return jsonResponse(400, { error: 'word is required' });
      const settings = getSettings();
      const lang = resolveRequestLang(params, settings);
      const item = updateVocabItem(word, params, lang) || updateVocabItem(word, params);
      if (!item) return jsonResponse(404, { error: 'word not found' });
      const vocab = getVocabStore();
      const scoped = filterVocabItemsByLang(vocab.items, item.lang || lang);
      return jsonResponse(200, {
        item,
        stats: computeVocabStats(scoped),
        duePreview: buildDuePreview(scoped),
      });
    }

    if (pathname === '/api/vocab/delete' && upper === 'POST') {
      const word = String(params.word || '').trim();
      if (!word) return jsonResponse(400, { error: 'word is required' });
      const settings = getSettings();
      const lang = resolveRequestLang(params, settings);
      const deleted = deleteVocabItem(word, lang);
      const vocab = getVocabStore();
      const scoped = filterVocabItemsByLang(vocab.items, lang);
      return jsonResponse(200, {
        deleted,
        stats: computeVocabStats(scoped),
        duePreview: buildDuePreview(scoped),
      });
    }

    if (pathname === '/api/vocab/review' && upper === 'POST') {
      const word = String(params.word || '').trim();
      const rating = String(params.rating || 'good').trim();
      if (!word) return jsonResponse(400, { error: 'word is required' });
      const settings = getSettings();
      const lang = resolveRequestLang(params, settings);
      const vocab = getVocabStore();
      const scoped = filterVocabItemsByLang(vocab.items, lang);
      const existing =
        scoped.find((it) => normalizeVocabKey(it.word) === normalizeVocabKey(word)) ||
        vocab.items.find((it) => normalizeVocabKey(it.word) === normalizeVocabKey(word));
      if (!existing) return jsonResponse(404, { error: 'word not found' });
      const targetLang = normalizeVocabLang(existing.lang, existing.word);
      const next = calculateSm2(existing.sm2, rating);
      const updated = updateVocabItem(word, next, targetLang);
      const refreshed = filterVocabItemsByLang(getVocabStore().items, targetLang);
      return jsonResponse(200, {
        item: updated,
        stats: computeVocabStats(refreshed),
        duePreview: buildDuePreview(refreshed),
      });
    }

    if (pathname === '/api/vocab/export' && upper === 'GET') {
      const format = String(params.format || 'anki').toLowerCase();
      const settings = getSettings();
      const lang = resolveRequestLang(params, settings);
      const vocab = getVocabStore();
      const scoped = filterVocabItemsByLang(vocab.items, lang);
      const exported = exportVocab(scoped, format, { lang });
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
      clearFuriganaCache();
      clearJaGlossCache();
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
