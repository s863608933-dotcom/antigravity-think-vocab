import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { deflateRawSync } from 'node:zlib';

const OFFLINE_MODE = process.env.THINK_VOCAB_OFFLINE_TESTS === '1';

// Isolate test storage and host RPC env so tests never depend on live Antigravity sessions
const TEMP_ROOT = mkdtempSync(join(tmpdir(), 'think-vocab-test-'));
process.env.THINK_VOCAB_DATA_DIR = join(TEMP_ROOT, 'data');
process.env.THINK_VOCAB_BRAIN_DIR = join(TEMP_ROOT, 'brain');
delete process.env.ANTIGRAVITY_CONVERSATION_ID;
delete process.env.ANTIGRAVITY_LS_ADDRESS;
delete process.env.ANTIGRAVITY_CSRF_TOKEN;

const { getOfflineGloss, isCoreHintWord, normalizeLemma } = await import('../lib/core-vocab.mjs');
const { fetchPronunciationAudio, fetchPronunciationDataUrl, lookupTerm } = await import('../lib/dictionary.mjs');
const {
  getJaOfflineGloss,
  getJaShortOfflineGloss,
  isJaCoreHintWord,
} = await import('../lib/ja-core-vocab.mjs');
const {
  annotateJapaneseParagraphs,
  detectTextLang,
  enrichJapaneseTokensWithGloss,
  formatConciseWordGloss,
  formatJapaneseTokensWithInlineGloss,
  hiraganaToKatakana,
  isJapaneseDictationMatch,
  kanaToRomaji,
  katakanaToHiragana,
  mergeJapaneseTokensForGloss,
  romajiToHiragana,
  segmentJapaneseOffline,
  shouldGlossJaToken,
  splitRubySegments,
} = await import('../lib/ja-utils.mjs');
const { PLUGIN_ROOT } = await import('../lib/paths.mjs');
const { smartFetch } = await import('../lib/proxy-fetch.mjs');
const { calculateSm2, exportVocab } = await import('../lib/sm2.mjs');
const {
  deleteVocabItem,
  filterVocabItemsByLang,
  getSettings,
  getVocabStore,
  normalizeSettings,
  updateSettings,
  upsertVocabItem,
} = await import('../lib/store.mjs');
const { pickActiveConversation, readThinkingBlocks, sortThinkingBlocks } = await import('../lib/transcript.mjs');
const {
  compareSemver,
  computeCrc32,
  extractZipBuffer,
  getInstalledVersion,
  parseSemver,
} = await import('../lib/updater.mjs');
const {
  isMostlyChinese,
  protectCodeTokens,
  restoreCodeTokens,
  splitParagraphs,
  translateParagraphs,
} = await import('../lib/translator.mjs');
const { startStandaloneServer } = await import('../sidecars/panel/main.mjs');
const { formatInlineMarkdown } = await import('../hooks/post-invocation-translate.mjs');
const {
  buildVocabLookupIndex,
  extractInlineCoreHints,
  findVocabHitsInText,
  formatBriefGloss,
  stripCodeForVocabScan,
} = await import('../lib/vocab-analyzer.mjs');

test.after(() => {
  try {
    rmSync(TEMP_ROOT, { recursive: true, force: true });
  } catch {
    // ignore
  }
});

test('core-vocab: lemma normalization and stop-word filtering', () => {
  assert.equal(normalizeLemma('evaluating'), 'evaluate');
  assert.equal(normalizeLemma('dependencies'), 'dependency');
  assert.equal(normalizeLemma('verified'), 'verify');
  assert.equal(normalizeLemma('caches'), 'cache');
  assert.equal(isCoreHintWord('the'), false);
  assert.equal(isCoreHintWord('resilient'), true);
  const gloss = getOfflineGloss('fallback');
  assert.ok(gloss && gloss.meaning.includes('回退'));
});

test('translator: code/path protection and paragraph splitting', () => {
  const sample = 'Check `transcript_full.jsonl` at C:\\Users\\demo\\file.mjs and https://example.com/a before running.';
  const { masked, tokens } = protectCodeTokens(sample);
  assert.equal(tokens.length, 3);
  assert.ok(!masked.includes('transcript_full.jsonl'));
  // Simulate translator inserting spaces inside placeholder
  const spaced = masked.replace('⟦0⟧', '⟦ 0 ⟧');
  const restored = restoreCodeTokens(spaced, tokens);
  assert.equal(restored, sample);

  const md = 'Para one line 1\nPara one line 2\n\n```js\nconst a = 1;\n\nconst b = 2;\n```\n\nPara two.';
  const paras = splitParagraphs(md);
  assert.equal(paras.length, 3);
  assert.ok(paras[1].startsWith('```js') && paras[1].endsWith('```'));

  assert.equal(isMostlyChinese('这是一段纯中文思考过程'), true);
  assert.equal(isMostlyChinese('Let us verify the plugin manifest before continuing.'), false);
});

test('translator: live paragraph translation with code preservation and cache hit', { skip: OFFLINE_MODE }, async () => {
  const paras = [
    'We should inspect `transcript_full.jsonl` to confirm the English thinking blocks are captured.',
    'Let us build a resilient fallback chain for free translation endpoints.',
  ];
  const first = await translateParagraphs(paras);
  assert.equal(first.translations.length, 2);
  assert.ok(/[\u4e00-\u9fff]/.test(first.translations[0]), `Expected Chinese in: ${first.translations[0]}`);
  assert.ok(first.translations[0].includes('`transcript_full.jsonl`'), `Code span lost in: ${first.translations[0]}`);
  assert.ok(/[\u4e00-\u9fff]/.test(first.translations[1]));

  const t0 = Date.now();
  const second = await translateParagraphs(paras);
  const elapsed = Date.now() - t0;
  assert.equal(second.engine, 'cache');
  assert.equal(second.cacheHits, 2);
  assert.deepEqual(second.translations, first.translations);
  assert.ok(elapsed < 100, `Cache hit should be instant, took ${elapsed}ms`);
});

test('dictionary & TTS: live Youdao lookup, phrase lookup, and MP3 data URL', { skip: OFFLINE_MODE }, async () => {
  const wordInfo = await lookupTerm('evaluate', {
    sentence: 'Evaluating whether to build a custom native plugin.',
  });
  assert.equal(wordInfo.word.toLowerCase(), 'evaluate');
  assert.ok(wordInfo.usphone.length > 0, 'Expected phonetic');
  assert.ok(wordInfo.definitions.length > 0, 'Expected definitions');
  assert.ok(/[\u4e00-\u9fff]/.test(wordInfo.primaryMeaning), 'Expected Chinese meaning');
  assert.ok(/[\u4e00-\u9fff]/.test(wordInfo.contextZh), 'Expected Chinese context translation');

  const phraseInfo = await lookupTerm('spaced repetition');
  assert.equal(phraseInfo.isSingleWord, false);
  assert.ok(/[\u4e00-\u9fff]/.test(phraseInfo.primaryMeaning));

  const dataUrl = await fetchPronunciationDataUrl('evaluate', 'us');
  assert.ok(dataUrl.startsWith('data:audio/mpeg;base64,'));
  assert.ok(dataUrl.length > 1000);

  // Multi-voice: UK word, US/AU full-sentence, and auto sentence routing
  const ukWord = await fetchPronunciationAudio('evaluate', { voice: 'youdao-uk', accent: 'uk' });
  assert.equal(ukWord.voiceUsed, 'youdao-uk');
  assert.ok(ukWord.dataUrl.startsWith('data:audio/mpeg;base64,'));

  const auSent = await fetchPronunciationAudio('Evaluating the bilingual thinking companion.', {
    voice: 'google-au',
    accent: 'au',
  });
  assert.equal(auSent.voiceUsed, 'google-au');
  assert.ok(auSent.dataUrl.length > 5000);

  const autoSent = await fetchPronunciationAudio('Verify multi-voice pronunciation fallback.', {
    voice: 'auto',
    accent: 'uk',
  });
  assert.equal(autoSent.voiceUsed, 'google-uk');
  assert.ok(autoSent.dataUrl.length > 5000);
});

test('translator: multi-language targetLang isolation (zh-TW / ja)', { skip: OFFLINE_MODE }, async () => {
  const jaRes = await translateParagraphs(['Verify the plugin settings.'], {
    settings: { ...getSettings(), targetLang: 'ja' },
  });
  assert.equal(jaRes.translations.length, 1);
  assert.ok(/[\u3040-\u30ff\u4e00-\u9fff]/.test(jaRes.translations[0]), `Expected Japanese, got: ${jaRes.translations[0]}`);
});

test('sm2 & exporter: spaced repetition schedule and Anki/CSV/MD export', () => {
  const now = 1_700_000_000_000;
  const r1 = calculateSm2({}, 'good', now);
  assert.equal(r1.mastery, 'learning');
  assert.equal(r1.sm2.intervalDays, 1);

  const r2 = calculateSm2(r1.sm2, 'good', now);
  assert.equal(r2.sm2.intervalDays, 6);

  const r3 = calculateSm2(r2.sm2, 'easy', now);
  assert.equal(r3.mastery, 'mastered');
  assert.ok(r3.sm2.intervalDays >= 12);

  const rAgain = calculateSm2(r3.sm2, 'again', now);
  assert.equal(rAgain.mastery, 'new');
  assert.equal(rAgain.sm2.repetitions, 0);

  const { item } = upsertVocabItem({
    word: 'idempotent',
    usphone: 'ˌaɪdəmˈpoʊtənt',
    pos: 'adj.',
    meaning: '幂等的',
    examTags: ['CS'],
    exampleEn: 'Make the PostInvocation hook strictly idempotent.',
    exampleZh: '确保 PostInvocation 钩子严格幂等。',
  });

  const anki = exportVocab([item], 'anki');
  assert.equal(anki.content.split('\t').length, 3);
  assert.ok(anki.content.includes('idempotent'));

  const csv = exportVocab([item], 'csv');
  assert.ok(csv.content.startsWith('\uFEFFWord,'));
  assert.ok(csv.content.includes('幂等的'));

  const md = exportVocab([item], 'md');
  assert.ok(md.content.includes('## idempotent'));
});

test('transcript parser: extracts PLANNER_RESPONSE thinking blocks from transcript_full.jsonl', () => {
  const sampleCid = '11111111-2222-3333-4444-555555555555';
  const logsDir = join(process.env.THINK_VOCAB_BRAIN_DIR, sampleCid, '.system_generated', 'logs');
  mkdirSync(logsDir, { recursive: true });
  const sampleFile = join(logsDir, 'transcript_full.jsonl');
  const rows = [
    JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: '<USER_REQUEST>Build a plugin</USER_REQUEST>' }),
    JSON.stringify({
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      model: 'gemini-4-neon',
      created_at: '2026-01-01T00:00:00Z',
      thinking: 'First paragraph evaluating the plugin manifest.\n\nSecond paragraph verifying the fallback cache.',
      tool_calls: [{ name: 'read_file' }],
    }),
    JSON.stringify({ step_index: 2, type: 'GENERIC', content: 'Tool output' }),
  ];
  writeFileSync(sampleFile, rows.join('\n') + '\n', 'utf8');

  const parsed = readThinkingBlocks(sampleCid);
  assert.equal(parsed.filePath, sampleFile);
  assert.equal(parsed.blocks.length, 1);
  assert.equal(parsed.blocks[0].stepIndex, 1);
  assert.equal(parsed.blocks[0].paragraphs.length, 2);
  assert.deepEqual(parsed.blocks[0].toolNames, ['read_file']);
});

test('store & transcript: default conversationScope/thoughtSortOrder and stable block sorting', () => {
  const defaults = getSettings();
  assert.equal(defaults.conversationScope, 'current');
  assert.equal(defaults.thoughtSortOrder, 'desc');

  const invalidNormalized = normalizeSettings({
    conversationScope: 'unknown',
    thoughtSortOrder: 'random',
  });
  assert.equal(invalidNormalized.conversationScope, 'current');
  assert.equal(invalidNormalized.thoughtSortOrder, 'desc');

  const validNormalized = normalizeSettings({
    conversationScope: 'all',
    thoughtSortOrder: 'asc',
  });
  assert.equal(validNormalized.conversationScope, 'all');
  assert.equal(validNormalized.thoughtSortOrder, 'asc');

  const blocks = [
    { stepIndex: 1, createdAt: '2026-01-01T10:00:00Z', paragraphs: [{ en: 'First' }, { en: 'Second' }] },
    { stepIndex: 3, createdAt: '2026-01-01T10:00:05Z', paragraphs: [{ en: 'Third' }] },
    { stepIndex: 5, createdAt: '2026-01-01T10:00:05Z', paragraphs: [{ en: 'Fifth' }] },
  ];
  const desc = sortThinkingBlocks(blocks, 'desc');
  assert.deepEqual(
    desc.map((b) => b.stepIndex),
    [5, 3, 1]
  );
  // Paragraphs inside a block must remain in natural top-to-bottom reading order
  assert.deepEqual(
    desc[2].paragraphs.map((p) => p.en),
    ['First', 'Second']
  );

  const asc = sortThinkingBlocks(blocks, 'asc');
  assert.deepEqual(
    asc.map((b) => b.stepIndex),
    [1, 3, 5]
  );

  const noTsBlocks = [{ stepIndex: 2 }, { stepIndex: 7 }, { stepIndex: 4 }];
  assert.deepEqual(
    sortThinkingBlocks(noTsBlocks, 'desc').map((b) => b.stepIndex),
    [7, 4, 2]
  );

  const active = pickActiveConversation([
    { id: 'idle-newest', runState: 'RUN_STATE_IDLE' },
    { id: 'running-conv', runState: 'RUN_STATE_RUNNING' },
  ]);
  assert.equal(active?.id, 'running-conv');
});

test('PostInvocation hook E2E: strict protojson output, dedup, toggle, and fail-open', () => {
  const hookScript = join(PLUGIN_ROOT, 'hooks', 'post-invocation-translate.mjs');
  const mockTranscript = join(TEMP_ROOT, 'mock-transcript.jsonl');
  const lines = [
    JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: 'Hello' }),
    JSON.stringify({
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      model: 'gemini-4-neon',
      thinking: 'Evaluating whether the inline hook outputs valid Chinese markdown cleanly.',
    }),
  ];
  writeFileSync(mockTranscript, lines.join('\n') + '\n', 'utf8');

  const runHook = (stdinPayload) =>
    spawnSync(process.execPath, [hookScript], {
      input: typeof stdinPayload === 'string' ? stdinPayload : JSON.stringify(stdinPayload),
      encoding: 'utf8',
      env: { ...process.env, THINK_VOCAB_DATA_DIR: process.env.THINK_VOCAB_DATA_DIR },
      timeout: 8000,
    });

  if (!OFFLINE_MODE) {
    // 1st run: translates step 1 and emits valid injectSteps with user_markdown & empty systemMessage
    const res1 = runHook({
      conversationId: 'test-conv-hook-001',
      transcriptPath: mockTranscript,
      invocationNum: 0,
    });
    assert.equal(res1.status, 0, res1.stderr);
    const out1 = JSON.parse(res1.stdout);
    assert.ok(Array.isArray(out1.injectSteps) && out1.injectSteps.length === 1);
    assert.equal(out1.injectSteps[0].systemMessage.systemMessage, '');
    const md = out1.injectSteps[0].systemMessage.metadata.user_markdown;
    assert.ok(/[\u4e00-\u9fff]/.test(md), `Expected Chinese markdown, got: ${md}`);
    assert.ok(md.includes('sidecar://think-vocab/panel/'));

    // 2nd run with same transcript: idempotent dedup -> returns {}
    const res2 = runHook({
      conversationId: 'test-conv-hook-001',
      transcriptPath: mockTranscript,
      invocationNum: 1,
    });
    assert.equal(res2.status, 0);
    assert.deepEqual(JSON.parse(res2.stdout), {});
  }

  // 3rd run with inlineTranslateEnabled=false and a brand new step -> returns {}
  updateSettings({ inlineTranslateEnabled: false });
  lines.push(
    JSON.stringify({
      step_index: 2,
      type: 'PLANNER_RESPONSE',
      thinking: 'Checking that disabling inline translation skips output immediately.',
    })
  );
  writeFileSync(mockTranscript, lines.join('\n') + '\n', 'utf8');
  const res3 = runHook({
    conversationId: 'test-conv-hook-001',
    transcriptPath: mockTranscript,
    invocationNum: 2,
  });
  assert.equal(res3.status, 0);
  assert.deepEqual(JSON.parse(res3.stdout), {});
  updateSettings({ inlineTranslateEnabled: true });

  // 4th run with malformed stdin -> fail-open {} with exit code 0
  const res4 = runHook('{invalid-json');
  assert.equal(res4.status, 0);
  assert.deepEqual(JSON.parse(res4.stdout), {});
});

test('Sidecar standalone HTTP server E2E: static assets and full CRUD APIs', async () => {
  const { server, url } = await startStandaloneServer(0);
  try {
    for (const asset of ['/', '/app.js', '/styles.css', '/preload.js']) {
      const r = await fetch(`${url}${asset}`);
      assert.equal(r.status, 200, `Asset ${asset} failed`);
      const body = await r.text();
      assert.ok(body.length > 20);
    }

    const boot = await (await fetch(`${url}/api/bootstrap`)).json();
    assert.equal(boot.settings.inlineTranslateEnabled, true);
    assert.equal(boot.settings.inlineMode, 'bilingual');
    assert.equal(boot.settings.inlineShowVocabHints, true);
    assert.equal(boot.settings.inlineShowReviewHint, true);
    assert.ok(Array.isArray(boot.duePreview));
    assert.ok(boot.coreVocabCount > 500);

    let meaning = '有弹性的；健壮的';
    let usphone = 'rɪˈzɪliənt';
    let pos = 'adj.';
    if (!OFFLINE_MODE) {
      const dictRes = await (await fetch(`${url}/api/dict?word=resilient`)).json();
      assert.equal(dictRes.word.toLowerCase(), 'resilient');
      assert.ok(dictRes.primaryMeaning.length > 0);
      meaning = dictRes.primaryMeaning;
      usphone = dictRes.usphone;
      pos = dictRes.primaryPos;
    }

    const saveRes = await (
      await fetch(`${url}/api/vocab`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          word: 'resilient',
          usphone,
          pos,
          meaning,
          exampleEn: 'Build a resilient translation cache.',
          exampleZh: '构建一个健壮的翻译缓存。',
        }),
      })
    ).json();
    assert.equal(saveRes.created, true);
    assert.ok(saveRes.stats.total >= 1);
    assert.ok(Array.isArray(saveRes.duePreview));
    assert.ok(saveRes.duePreview.some((d) => d.word.toLowerCase() === 'resilient'));

    const revRes = await (
      await fetch(`${url}/api/vocab/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ word: 'resilient', rating: 'good' }),
      })
    ).json();
    assert.equal(revRes.item.mastery, 'learning');
    assert.ok(Array.isArray(revRes.duePreview));
    assert.ok(!revRes.duePreview.some((d) => d.word.toLowerCase() === 'resilient'));

    const expRes = await (await fetch(`${url}/api/vocab/export?format=anki`)).json();
    assert.ok(expRes.content.includes('resilient'));

    const delRes = await (
      await fetch(`${url}/api/vocab/delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ word: 'resilient' }),
      })
    ).json();
    assert.equal(delRes.deleted, true);

      const setRes = await (
      await fetch(`${url}/api/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inlineMode: 'original',
          inlineShowVocabHints: false,
          inlineShowReviewHint: false,
          readingMode: 'blur',
          conversationScope: 'all',
          thoughtSortOrder: 'asc',
          accent: 'au',
          voiceEngine: 'google-au',
          speechRate: 0.9,
          themeMode: 'auto',
          uiLang: 'zh-TW',
          targetLang: 'zh-TW',
        }),
      })
    ).json();
    assert.equal(setRes.settings.inlineMode, 'original');
    assert.equal(setRes.settings.inlineShowVocabHints, false);
    assert.equal(setRes.settings.inlineShowReviewHint, false);
    assert.equal(setRes.settings.readingMode, 'blur');
    assert.equal(setRes.settings.conversationScope, 'all');
    assert.equal(setRes.settings.thoughtSortOrder, 'asc');
    assert.equal(setRes.settings.accent, 'au');
    assert.equal(setRes.settings.voiceEngine, 'google-au');
    assert.equal(setRes.settings.speechRate, 0.9);
    assert.equal(setRes.settings.themeMode, 'auto');
    assert.equal(setRes.settings.targetLang, 'zh-TW');
    assert.equal(getSettings().inlineMode, 'original');
    assert.equal(getSettings().voiceEngine, 'google-au');
    assert.equal(getSettings().conversationScope, 'all');
    assert.equal(getSettings().thoughtSortOrder, 'asc');
    updateSettings({ inlineMode: 'bilingual', inlineShowVocabHints: true, inlineShowReviewHint: true });

    if (!OFFLINE_MODE) {
      const ttsMulti = await (
        await fetch(`${url}/api/tts?word=${encodeURIComponent('Testing full sentence voice.')}&voice=google-uk&accent=uk`)
      ).json();
      assert.equal(ttsMulti.voiceUsed, 'google-uk');
      assert.ok(ttsMulti.dataUrl.startsWith('data:audio/mpeg;base64,'));
    }
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('Sidecar API E2E: current-window scope isolation and reverse-chronological thoughts', async () => {
  const cidOld = 'aaaaaaaa-1111-2222-3333-444444444444';
  const cidCurr = 'bbbbbbbb-1111-2222-3333-444444444444';
  const cidBrandNew = 'cccccccc-1111-2222-3333-444444444444';

  const writeMockTranscript = (cid, rows) => {
    const logsDir = join(process.env.THINK_VOCAB_BRAIN_DIR, cid, '.system_generated', 'logs');
    mkdirSync(logsDir, { recursive: true });
    writeFileSync(
      join(logsDir, 'transcript_full.jsonl'),
      rows.map((r) => JSON.stringify(r)).join('\n') + '\n',
      'utf8'
    );
  };

  writeMockTranscript(cidOld, [
    { step_index: 0, type: 'USER_INPUT', content: '<USER_REQUEST>Older historical chat</USER_REQUEST>' },
    {
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      created_at: '2026-01-01T08:00:00Z',
      thinking: 'Old chat thinking step.',
    },
  ]);

  writeMockTranscript(cidCurr, [
    { step_index: 0, type: 'USER_INPUT', content: '<USER_REQUEST>Current active window chat</USER_REQUEST>' },
    {
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      created_at: '2026-01-01T10:00:00Z',
      thinking: 'Para A1 first paragraph.\n\nPara A2 second paragraph.',
    },
    {
      step_index: 3,
      type: 'PLANNER_RESPONSE',
      created_at: '2026-01-01T10:00:10Z',
      thinking: 'Middle thinking step.',
    },
    {
      step_index: 5,
      type: 'PLANNER_RESPONSE',
      created_at: '2026-01-01T10:00:20Z',
      thinking: 'Newest thinking step.',
    },
  ]);

  // Reset to new default preferences
  updateSettings({ conversationScope: 'current', thoughtSortOrder: 'desc' });

  const { server, url } = await startStandaloneServer(0);
  try {
    // 1. Default 'current' scope with host conversationId returns ONLY that single conversation
    const bootCurr = await (await fetch(`${url}/api/bootstrap?conversationId=${cidCurr}`)).json();
    assert.equal(bootCurr.settings.conversationScope, 'current');
    assert.equal(bootCurr.settings.thoughtSortOrder, 'desc');
    assert.equal(bootCurr.hostBound, true);
    assert.equal(bootCurr.activeConversationId, cidCurr);
    assert.equal(bootCurr.conversations.length, 1);
    assert.equal(bootCurr.conversations[0].id, cidCurr);
    assert.equal(bootCurr.currentConversation.title, 'Current active window chat');

    // 2. Brand-new host conversation with no transcript yet stays locked (does NOT jump to older chats)
    const bootNew = await (await fetch(`${url}/api/bootstrap?conversationId=${cidBrandNew}`)).json();
    assert.equal(bootNew.hostBound, true);
    assert.equal(bootNew.activeConversationId, cidBrandNew);
    assert.equal(bootNew.conversations.length, 1);
    assert.equal(bootNew.conversations[0].id, cidBrandNew);
    assert.equal(bootNew.currentConversation.isFallbackTitle, true);

    // 3. Default 'current' scope without host conversationId returns at most 1 active conversation
    const bootFallback = await (await fetch(`${url}/api/bootstrap`)).json();
    assert.equal(bootFallback.hostBound, false);
    assert.equal(bootFallback.conversations.length, 1);

    // 4. Default /api/thoughts returns blocks in reverse chronological order while preserving paragraph order
    const thoughtsDesc = await (
      await fetch(`${url}/api/thoughts?conversationId=${cidCurr}&translate=0`)
    ).json();
    assert.equal(thoughtsDesc.sortOrder, 'desc');
    assert.equal(thoughtsDesc.conversationMeta.id, cidCurr);
    assert.deepEqual(
      thoughtsDesc.blocks.map((b) => b.stepIndex),
      [5, 3, 1]
    );
    assert.deepEqual(
      thoughtsDesc.blocks[2].paragraphs.map((p) => p.en),
      ['Para A1 first paragraph.', 'Para A2 second paragraph.']
    );

    // 5. Switch settings to 'all' + 'asc' -> bootstrap exposes full history (+ current brand-new chat) and thoughts sort ascending
    await fetch(`${url}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationScope: 'all', thoughtSortOrder: 'asc' }),
    });

    const bootAll = await (await fetch(`${url}/api/bootstrap?conversationId=${cidBrandNew}`)).json();
    assert.equal(bootAll.conversations.length >= 3, true);
    assert.equal(bootAll.conversations[0].id, cidBrandNew);
    assert.ok(bootAll.conversations.some((c) => c.id === cidCurr));
    assert.ok(bootAll.conversations.some((c) => c.id === cidOld));

    const thoughtsAsc = await (
      await fetch(`${url}/api/thoughts?conversationId=${cidCurr}&translate=0`)
    ).json();
    assert.equal(thoughtsAsc.sortOrder, 'asc');
    assert.deepEqual(
      thoughtsAsc.blocks.map((b) => b.stepIndex),
      [1, 3, 5]
    );

    // 6. Standalone /preload.js reads conversationId from page URL query as fallback
    const preloadBody = await (await fetch(`${url}/preload.js`)).text();
    assert.ok(preloadBody.includes('window.location.search'));
  } finally {
    updateSettings({ conversationScope: 'current', thoughtSortOrder: 'desc' });
    await new Promise((r) => server.close(r));
  }
});

function buildTestZipBuffer(entries) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const rawBuf = Buffer.isBuffer(entry.content)
      ? entry.content
      : Buffer.from(String(entry.content || ''), 'utf8');
    const compress = entry.compress !== false;
    const method = compress ? 8 : 0;
    const compBuf = compress ? deflateRawSync(rawBuf) : rawBuf;
    const crc = entry.corruptCrc ? (computeCrc32(rawBuf) ^ 0x12345678) >>> 0 : computeCrc32(rawBuf);

    const lf = Buffer.alloc(30);
    lf.writeUInt32LE(0x04034b50, 0);
    lf.writeUInt16LE(20, 4);
    lf.writeUInt16LE(0, 6);
    lf.writeUInt16LE(method, 8);
    lf.writeUInt16LE(0, 10);
    lf.writeUInt16LE(0, 12);
    lf.writeUInt32LE(crc, 14);
    lf.writeUInt32LE(compBuf.length, 18);
    lf.writeUInt32LE(rawBuf.length, 22);
    lf.writeUInt16LE(nameBuf.length, 26);
    lf.writeUInt16LE(0, 28);
    localParts.push(lf, nameBuf, compBuf);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt16LE(0, 12);
    cd.writeUInt16LE(0, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(compBuf.length, 20);
    cd.writeUInt32LE(rawBuf.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt16LE(0, 34);
    cd.writeUInt16LE(0, 36);
    cd.writeUInt32LE(0, 38);
    cd.writeUInt32LE(offset, 42);
    cdParts.push(cd, nameBuf);

    offset += lf.length + nameBuf.length + compBuf.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

test('updater: SemVer comparison and zero-dependency ZIP extraction + security guards', () => {
  assert.equal(parseSemver('v1.1.0')?.normalized, '1.1.0');
  assert.equal(compareSemver('v1.10.0', 'v1.2.0'), 1);
  assert.equal(compareSemver('1.1.0', '1.1.0-rc.1'), 1);
  assert.equal(compareSemver('1.0.0', '1.1.0'), -1);

  const validZip = buildTestZipBuffer([
    { name: 'think-vocab-v9.0.0/plugin.json', content: '{"name":"think-vocab","version":"9.0.0"}', compress: true },
    { name: 'think-vocab-v9.0.0/README.txt', content: 'Hello stored entry', compress: false },
  ]);
  const outDir = join(TEMP_ROOT, 'zip-extract-ok');
  const extracted = extractZipBuffer(validZip, outDir);
  assert.equal(extracted.fileCount, 2);
  assert.equal(getInstalledVersion(extracted.contentRoot), '9.0.0');
  assert.equal(readFileSync(join(extracted.contentRoot, 'README.txt'), 'utf8'), 'Hello stored entry');

  // Zip-Slip path traversal must be rejected
  const traversalZip = buildTestZipBuffer([
    { name: '../escaped.txt', content: 'malicious' },
  ]);
  assert.throws(
    () => extractZipBuffer(traversalZip, join(TEMP_ROOT, 'zip-extract-evil')),
    /Path traversal/i
  );

  // CRC-32 mismatch must be rejected
  const badCrcZip = buildTestZipBuffer([
    { name: 'plugin.json', content: '{"version":"1.0.0"}', corruptCrc: true },
  ]);
  assert.throws(
    () => extractZipBuffer(badCrcZip, join(TEMP_ROOT, 'zip-extract-badcrc')),
    /CRC-32/i
  );
});

test('proxy-fetch: follows HTTP 302 redirects cleanly through HTTP proxy mode', async () => {
  const targetServer = http.createServer((req, res) => {
    if (req.url === '/start') {
      res.writeHead(302, { Location: '/final' });
      res.end();
      return;
    }
    if (req.url === '/final') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('redirect-ok');
      return;
    }
    res.writeHead(404);
    res.end();
  });

  const proxyServer = http.createServer((req, res) => {
    const dest = new URL(req.url);
    const fwd = http.request(
      {
        hostname: dest.hostname,
        port: dest.port,
        path: `${dest.pathname}${dest.search}`,
        method: req.method,
        headers: req.headers,
      },
      (up) => {
        res.writeHead(up.statusCode || 502, up.headers);
        up.pipe(res);
      }
    );
    fwd.on('error', () => {
      res.writeHead(502);
      res.end();
    });
    req.pipe(fwd);
  });

  await new Promise((r) => targetServer.listen(0, '127.0.0.1', r));
  await new Promise((r) => proxyServer.listen(0, '127.0.0.1', r));
  try {
    const targetPort = targetServer.address().port;
    const proxyPort = proxyServer.address().port;
    const res = await smartFetch(
      `http://127.0.0.1:${targetPort}/start`,
      { method: 'GET' },
      { timeoutMs: 4000, proxy: { mode: 'custom', url: `http://127.0.0.1:${proxyPort}` } }
    );
    assert.equal(res.status, 200);
    assert.equal(res.text(), 'redirect-ok');
  } finally {
    await new Promise((r) => proxyServer.close(r));
    await new Promise((r) => targetServer.close(r));
  }
});

test('Soft-update E2E: check, skip, SHA-256 verified 302 ZIP apply, restart callback, and corrupt bundle protection', async () => {
  const fakePluginRoot = join(TEMP_ROOT, 'fake-plugin-root');
  mkdirSync(join(fakePluginRoot, 'sidecars', 'panel'), { recursive: true });
  mkdirSync(join(fakePluginRoot, 'lib'), { recursive: true });
  const writeFakePluginFiles = (root, version, marker) => {
    writeFileSync(
      join(root, 'plugin.json'),
      JSON.stringify({ name: 'think-vocab', version, repository: 'https://github.com/demo/think-vocab.git' }),
      'utf8'
    );
    writeFileSync(join(root, 'hooks.json'), '{}', 'utf8');
    writeFileSync(join(root, 'sidecars', 'panel', 'sidecar.json'), '{"has_web_ui":true}', 'utf8');
    writeFileSync(join(root, 'sidecars', 'panel', 'main.mjs'), `// ${marker}\n`, 'utf8');
    writeFileSync(join(root, 'sidecars', 'panel', 'api-router.mjs'), `// ${marker}\n`, 'utf8');
    writeFileSync(join(root, 'sidecars', 'panel', 'app.js'), `// ${marker}\n`, 'utf8');
    writeFileSync(join(root, 'sidecars', 'panel', 'index.html'), `<!-- ${marker} -->`, 'utf8');
    writeFileSync(join(root, 'lib', 'store.mjs'), `// ${marker}\n`, 'utf8');
  };
  writeFakePluginFiles(fakePluginRoot, '1.1.0', 'old-v1.1.0');

  const validReleaseZip = buildTestZipBuffer([
    { name: 'plugin.json', content: JSON.stringify({ name: 'think-vocab', version: '9.9.9' }) },
    { name: 'hooks.json', content: '{}' },
    { name: 'sidecars/panel/sidecar.json', content: '{"has_web_ui":true}' },
    { name: 'sidecars/panel/main.mjs', content: '// upgraded-v9.9.9\n' },
    { name: 'sidecars/panel/api-router.mjs', content: '// upgraded-v9.9.9\n' },
    { name: 'sidecars/panel/app.js', content: '// upgraded-v9.9.9\n' },
    { name: 'sidecars/panel/index.html', content: '<!-- upgraded-v9.9.9 -->' },
    { name: 'lib/store.mjs', content: '// upgraded-v9.9.9\n' },
  ]);
  const validSha256 = createHash('sha256').update(validReleaseZip).digest('hex');

  const brokenReleaseZip = buildTestZipBuffer([
    { name: 'plugin.json', content: '{invalid-json' },
  ]);
  let serveBroken = false;

  const mockGh = http.createServer((req, res) => {
    const port = mockGh.address().port;
    if (req.url === '/repos/demo/think-vocab/releases/latest') {
      const buf = serveBroken ? brokenReleaseZip : validReleaseZip;
      const sha = createHash('sha256').update(buf).digest('hex');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          tag_name: 'v9.9.9',
          name: 'v9.9.9 — Test Release',
          body: '- New soft update engine',
          html_url: 'https://github.com/demo/think-vocab/releases/tag/v9.9.9',
          published_at: '2026-12-21T06:00:00Z',
          assets: [
            {
              name: 'think-vocab-v9.9.9.zip',
              size: buf.length,
              digest: `sha256:${serveBroken ? sha : validSha256}`,
              browser_download_url: `http://127.0.0.1:${port}/download/v9.9.9`,
            },
          ],
        })
      );
      return;
    }
    if (req.url === '/download/v9.9.9') {
      res.writeHead(302, { Location: `http://127.0.0.1:${port}/cdn/think-vocab-v9.9.9.zip` });
      res.end();
      return;
    }
    if (req.url === '/cdn/think-vocab-v9.9.9.zip') {
      const buf = serveBroken ? brokenReleaseZip : validReleaseZip;
      res.writeHead(200, { 'Content-Type': 'application/zip' });
      res.end(buf);
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((r) => mockGh.listen(0, '127.0.0.1', r));
  const mockPort = mockGh.address().port;

  const prevRoot = process.env.THINK_VOCAB_PLUGIN_ROOT;
  const prevApiBase = process.env.THINK_VOCAB_UPDATE_API_BASE;
  const prevForceZip = process.env.THINK_VOCAB_FORCE_ZIP_UPDATE;
  process.env.THINK_VOCAB_PLUGIN_ROOT = fakePluginRoot;
  process.env.THINK_VOCAB_UPDATE_API_BASE = `http://127.0.0.1:${mockPort}`;
  process.env.THINK_VOCAB_FORCE_ZIP_UPDATE = '1';

  const restartEvents = [];
  const { server, url } = await startStandaloneServer(0, {
    onRestart: (info) => restartEvents.push(info),
  });

  try {
    // 1. Check detects new version 9.9.9
    const st1 = await (await fetch(`${url}/api/update/status?check=1&force=1`)).json();
    assert.equal(st1.currentVersion, '1.1.0');
    assert.equal(st1.latestVersion, '9.9.9');
    assert.equal(st1.hasUpdate, true);
    assert.equal(st1.shouldPrompt, true);
    assert.equal(st1.assetSha256, validSha256);

    // 2. Skip persists and suppresses prompt
    const skipped = await (
      await fetch(`${url}/api/update/skip`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: '9.9.9' }),
      })
    ).json();
    assert.equal(skipped.isSkipped, true);
    assert.equal(skipped.shouldPrompt, false);

    // 3. Broken bundle is rejected cleanly and leaves original files completely untouched
    serveBroken = true;
    const badApplyRes = await fetch(`${url}/api/update/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ preferZip: true }),
    });
    assert.equal(badApplyRes.status, 500);
    assert.equal(getInstalledVersion(fakePluginRoot), '1.1.0');
    assert.equal(readFileSync(join(fakePluginRoot, 'sidecars', 'panel', 'app.js'), 'utf8'), '// old-v1.1.0\n');
    assert.equal(restartEvents.length, 0);

    // 4. Valid bundle downloads through 302 redirect, passes SHA-256 & manifest check, overwrites files, and triggers restart
    serveBroken = false;
    const goodApply = await (
      await fetch(`${url}/api/update/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preferZip: true }),
      })
    ).json();
    assert.equal(goodApply.ok, true);
    assert.equal(goodApply.method, 'zip');
    assert.equal(goodApply.previousVersion, '1.1.0');
    assert.equal(goodApply.newVersion, '9.9.9');
    assert.equal(goodApply.restarting, true);
    assert.equal(getInstalledVersion(fakePluginRoot), '9.9.9');
    assert.equal(readFileSync(join(fakePluginRoot, 'sidecars', 'panel', 'app.js'), 'utf8'), '// upgraded-v9.9.9\n');
    assert.equal(restartEvents.length, 1);
    assert.equal(restartEvents[0].newVersion, '9.9.9');

    // 5. Manual restart route invokes onRestart
    const restartRes = await (
      await fetch(`${url}/api/update/restart`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    ).json();
    assert.equal(restartRes.ok, true);
    assert.equal(restartRes.restarting, true);
    assert.equal(restartEvents.length, 2);
  } finally {
    if (prevRoot === undefined) delete process.env.THINK_VOCAB_PLUGIN_ROOT;
    else process.env.THINK_VOCAB_PLUGIN_ROOT = prevRoot;
    if (prevApiBase === undefined) delete process.env.THINK_VOCAB_UPDATE_API_BASE;
    else process.env.THINK_VOCAB_UPDATE_API_BASE = prevApiBase;
    if (prevForceZip === undefined) delete process.env.THINK_VOCAB_FORCE_ZIP_UPDATE;
    else process.env.THINK_VOCAB_FORCE_ZIP_UPDATE = prevForceZip;
    updateSettings({ skippedUpdateVersion: '' });
    await new Promise((r) => server.close(r));
    await new Promise((r) => mockGh.close(r));
  }
});

test('vocab-analyzer & store: inlineMode defaults, aliases, brief glosses, and code-safe scanning', () => {
  const defaults = normalizeSettings({});
  assert.equal(defaults.inlineMode, 'bilingual');
  assert.equal(defaults.inlineShowVocabHints, true);
  assert.equal(defaults.inlineShowReviewHint, true);

  assert.equal(normalizeSettings({ inlineMode: 'original' }).inlineMode, 'original');
  assert.equal(normalizeSettings({ inlineMode: 'translation' }).inlineMode, 'translation');
  assert.equal(normalizeSettings({ inlineMode: 'en' }).inlineMode, 'original');
  assert.equal(normalizeSettings({ inlineMode: 'zh' }).inlineMode, 'translation');
  assert.equal(normalizeSettings({ inlineMode: 'both' }).inlineMode, 'bilingual');
  assert.equal(normalizeSettings({ inlineMode: 'invalid-mode' }).inlineMode, 'bilingual');

  assert.equal(formatBriefGloss('adj. 幂等的（多次执行结果完全一致的性质）；其他含义', 12), '幂等的');
  assert.equal(formatBriefGloss('v. 评估，评定；估算', 12), '评估，评定');

  const sampleWithCode =
    'Check `resilient_fn` and ```js\nconst ephemeral = 1;\n``` while evaluating fallback architecture cleanly.';
  assert.ok(!stripCodeForVocabScan(sampleWithCode).includes('resilient_fn'));
  assert.ok(!stripCodeForVocabScan(sampleWithCode).includes('ephemeral'));

  const { index, knownLemmas } = buildVocabLookupIndex([
    { word: 'architecture', lemma: 'architecture', mastery: 'mastered', meaning: '架构' },
    { word: 'evaluate', lemma: 'evaluate', mastery: 'new', meaning: '评估，评定' },
  ]);
  const hits = findVocabHitsInText(sampleWithCode, index, knownLemmas, {
    limit: 4,
    prioritizeUnmastered: true,
  });
  assert.deepEqual(
    hits.map((h) => h.word),
    ['evaluate', 'architecture']
  );

  const core = extractInlineCoreHints(sampleWithCode, knownLemmas, { limit: 4, vocabIndex: index });
  assert.ok(core.some((c) => c.word === 'fallback'));
  assert.ok(!core.some((c) => c.word === 'evaluate'));
  assert.ok(!core.some((c) => c.word === 'ephemeral'));

  const formattedBi = formatInlineMarkdown({
    mode: 'bilingual',
    originalParagraphs: ['First sentence.', 'Second sentence.'],
    translatedParagraphs: ['第一句。', '第二句。'],
    stepIndex: 5,
    vocabHits: [{ word: 'evaluate', meaning: 'v. 评估，评定' }],
    coreHints: [{ word: 'fallback', gloss: '回退，兜底方案' }],
    dueCount: 3,
    showReviewHint: true,
    includePanelLink: true,
  });
  assert.ok(formattedBi.includes('🌐 思考双语'));
  assert.ok(formattedBi.includes('> First sentence.\n>\n> ↳ 第一句。'));
  assert.ok(formattedBi.includes('> Second sentence.\n>\n> ↳ 第二句。'));
  assert.ok(formattedBi.includes('⭐ **复现生词**：`evaluate`（评估，评定）\n>\n> 💡 **高频词**：`fallback`（回退，兜底方案）'));
  assert.ok(formattedBi.includes('⏰ 今日待复习 **3** 词'));
});

test('PostInvocation hook E2E (deterministic offline): original, translation, bilingual modes & lightweight hints', async () => {
  const hookScript = join(PLUGIN_ROOT, 'hooks', 'post-invocation-translate.mjs');
  const mockTranscript = join(TEMP_ROOT, 'mock-modes-transcript.jsonl');

  // Seed one due vocab word so recall + due-review reminder trigger deterministically
  upsertVocabItem({
    word: 'orchestrate',
    lemma: 'orchestrate',
    pos: 'v.',
    meaning: '编排，协同调度',
    exampleEn: 'Orchestrate multiple agents reliably.',
  });

  // Tiny local OpenAI-compatible mock server for deterministic translation/bilingual E2E even offline
  const mockLlm = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const userMsg = String(body?.messages?.[1]?.content || '');
    const translated = userMsg
      .split(/\s*⟦\s*TVSEP\s*⟧\s*/)
      .map((part, idx) => `译文段${idx + 1}：${part.slice(0, 12)}`)
      .join('\n\n⟦TVSEP⟧\n\n');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: translated } }] }));
  });
  await new Promise((r) => mockLlm.listen(0, '127.0.0.1', r));
  const llmPort = mockLlm.address().port;

  const runHook = (stdinPayload) =>
    new Promise((resolveProc, rejectProc) => {
      const child = spawn(process.execPath, [hookScript], {
        env: { ...process.env, THINK_VOCAB_DATA_DIR: process.env.THINK_VOCAB_DATA_DIR },
        windowsHide: true,
      });
      const outChunks = [];
      const errChunks = [];
      const timer = setTimeout(() => {
        child.kill();
        rejectProc(new Error('hook child timeout'));
      }, 8000);
      child.stdout.on('data', (c) => outChunks.push(c));
      child.stderr.on('data', (c) => errChunks.push(c));
      child.on('error', (err) => {
        clearTimeout(timer);
        rejectProc(err);
      });
      child.on('close', (status) => {
        clearTimeout(timer);
        resolveProc({
          status,
          stdout: Buffer.concat(outChunks).toString('utf8'),
          stderr: Buffer.concat(errChunks).toString('utf8'),
        });
      });
      child.stdin.end(JSON.stringify(stdinPayload));
    });

  const rows = [
    { step_index: 0, type: 'USER_INPUT', content: 'Test modes' },
    {
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      thinking:
        'We need to orchestrate the fallback architecture cleanly.\n\nEnsure resilient caching works offline.',
    },
  ];
  writeFileSync(mockTranscript, rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

  const prevSettings = getSettings();
  try {
    // 1. Original mode: works completely offline with zero LLM/network call + vocab/core/due hints
    updateSettings({
      inlineTranslateEnabled: true,
      inlineMode: 'original',
      inlineShowVocabHints: true,
      inlineShowReviewHint: true,
      provider: 'free',
    });
    const orig1 = await runHook({ conversationId: 'conv-mode-orig', transcriptPath: mockTranscript });
    assert.equal(orig1.status, 0, orig1.stderr);
    const mdOrig1 = JSON.parse(orig1.stdout).injectSteps[0].systemMessage.metadata.user_markdown;
    assert.ok(mdOrig1.includes('🌐 思考原文'));
    assert.ok(mdOrig1.includes('We need to orchestrate the fallback architecture cleanly.'));
    assert.ok(!mdOrig1.includes('↳'));
    assert.ok(mdOrig1.includes('⭐ **复现生词**：`orchestrate`'));
    assert.ok(mdOrig1.includes('💡 **高频词**：'));
    assert.ok(mdOrig1.includes('⏰ 今日待复习'));

    // Second step in same conversation: does NOT repeat due reminder or panel link
    rows.push({
      step_index: 2,
      type: 'PLANNER_RESPONSE',
      thinking: 'Verifying a second concise thinking block without spam.',
    });
    writeFileSync(mockTranscript, rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
    const orig2 = await runHook({ conversationId: 'conv-mode-orig', transcriptPath: mockTranscript });
    assert.equal(orig2.status, 0, orig2.stderr);
    const mdOrig2 = JSON.parse(orig2.stdout).injectSteps[0].systemMessage.metadata.user_markdown;
    assert.ok(mdOrig2.includes('Step #2'));
    assert.ok(!mdOrig2.includes('⏰ 今日待复习'));
    assert.ok(!mdOrig2.includes('sidecar://think-vocab/panel/'));

    // 2. Bilingual mode (default): interleaved paragraph-by-paragraph Original + ↳ Translation
    updateSettings({
      inlineTranslateEnabled: true,
      inlineMode: 'bilingual',
      inlineShowVocabHints: true,
      inlineShowReviewHint: true,
      provider: 'llm',
      proxy: { mode: 'direct', url: '' },
      llm: {
        protocol: 'openai',
        baseUrl: `http://127.0.0.1:${llmPort}/v1`,
        apiKey: 'mock-key',
        model: 'mock-model',
      },
    });
    const rowsBi = [
      { step_index: 0, type: 'USER_INPUT', content: 'Test bilingual' },
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        thinking:
          'We need to orchestrate the fallback architecture cleanly.\n\nEnsure resilient caching works offline.',
      },
    ];
    writeFileSync(mockTranscript, rowsBi.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
    const biRes = await runHook({ conversationId: 'conv-mode-bi', transcriptPath: mockTranscript });
    assert.equal(biRes.status, 0, biRes.stderr);
    const mdBi = JSON.parse(biRes.stdout).injectSteps[0].systemMessage.metadata.user_markdown;
    assert.ok(mdBi.includes('🌐 思考双语'));
    assert.ok(mdBi.includes('We need to orchestrate the fallback architecture cleanly.\n>\n> ↳ 译文段1：'));
    assert.ok(mdBi.includes('Ensure resilient caching works offline.\n>\n> ↳ 译文段2：'));
    assert.ok(mdBi.includes('⭐ **复现生词**：`orchestrate`'));

    // 3. Translation-only mode with vocab/review sub-toggles disabled
    updateSettings({
      inlineTranslateEnabled: true,
      inlineMode: 'translation',
      inlineShowVocabHints: false,
      inlineShowReviewHint: false,
    });
    const trRes = await runHook({ conversationId: 'conv-mode-tr', transcriptPath: mockTranscript });
    assert.equal(trRes.status, 0, trRes.stderr);
    const mdTr = JSON.parse(trRes.stdout).injectSteps[0].systemMessage.metadata.user_markdown;
    assert.ok(mdTr.includes('🌐 思考译文'));
    assert.ok(mdTr.includes('译文段1：'));
    assert.ok(!mdTr.includes('We need to orchestrate'));
    assert.ok(!mdTr.includes('↳'));
    assert.ok(!mdTr.includes('⭐ **复现生词**'));
    assert.ok(!mdTr.includes('💡 **高频词**'));
    assert.ok(!mdTr.includes('⏰ 今日待复习'));
    assert.ok(mdTr.includes('sidecar://think-vocab/panel/'));
  } finally {
    updateSettings(prevSettings);
    await new Promise((r) => mockLlm.close(r));
  }
});

// ---------------------------------------------------------------------------
// Dual-Language (English + Japanese) Unit, Integration & Live E2E Tests
// ---------------------------------------------------------------------------

test('ja-utils & ja-core-vocab: script detection, kana/romaji, okurigana ruby, and forgiving dictation', () => {
  assert.equal(detectTextLang('Let us inspect the database configuration.'), 'en');
  assert.equal(detectTextLang('データベースの接続を確認して修正します。'), 'ja');
  assert.equal(detectTextLang('这是一段纯中文思考过程'), 'zh');
  assert.equal(isMostlyChinese('データベースの接続を確認します。'), false);

  assert.equal(katakanaToHiragana('データベース'), 'でーたべーす');
  assert.equal(hiraganaToKatakana('かくにん'), 'カクニン');
  assert.equal(kanaToRomaji('かくにん'), 'kakunin');
  assert.equal(kanaToRomaji('しゅうせい'), 'shuusei');
  assert.equal(kanaToRomaji('じっそう'), 'jissou');
  assert.equal(romajiToHiragana('kakunin'), 'かくにん');
  assert.equal(romajiToHiragana('si'), 'し');
  assert.equal(romajiToHiragana('shi'), 'し');
  assert.equal(romajiToHiragana('jissou'), 'じっそう');

  // Okurigana splitting keeps furigana strictly over Kanji stems
  assert.deepEqual(splitRubySegments('確認', 'かくにん'), [{ text: '確認', rt: 'かくにん' }]);
  assert.deepEqual(splitRubySegments('調べる', 'しらべる'), [
    { text: '調', rt: 'しら' },
    { text: 'べる' },
  ]);
  assert.deepEqual(splitRubySegments('お願い', 'おねがい'), [
    { text: 'お' },
    { text: '願', rt: 'ねが' },
    { text: 'い' },
  ]);
  assert.deepEqual(splitRubySegments('データベース', 'でーたべーす'), [{ text: 'データベース' }]);

  // Forgiving Japanese dictation matches Kanji, Hiragana, Katakana, Hepburn & Kunrei Romaji
  const item = { word: '確認', reading: 'かくにん', romaji: 'kakunin' };
  assert.equal(isJapaneseDictationMatch('確認', item), true);
  assert.equal(isJapaneseDictationMatch('かくにん', item), true);
  assert.equal(isJapaneseDictationMatch('カクニン', item), true);
  assert.equal(isJapaneseDictationMatch('kakunin', item), true);
  assert.equal(isJapaneseDictationMatch('KAKUNIN', item), true);
  assert.equal(isJapaneseDictationMatch('しゅうせい', item), false);
  assert.equal(isJapaneseDictationMatch('wrong', item), false);

  const longVowelItem = { word: '修正', reading: 'しゅうせい', romaji: 'shūsei' };
  assert.equal(isJapaneseDictationMatch('修正', longVowelItem), true);
  assert.equal(isJapaneseDictationMatch('しゅうせい', longVowelItem), true);
  assert.equal(isJapaneseDictationMatch('shuusei', longVowelItem), true);
  assert.equal(isJapaneseDictationMatch('syuusei', longVowelItem), true);
  assert.equal(isJapaneseDictationMatch('shusei', longVowelItem), true);

  // Offline Japanese core lexicon & stop-word filtering
  assert.equal(isJaCoreHintWord('の'), false);
  assert.equal(isJaCoreHintWord('確認'), true);
  const gloss = getJaOfflineGloss('検証');
  assert.ok(gloss && gloss.reading === 'けんしょう' && gloss.meaning.includes('验证'));

  // Offline segmentation protects inline code spans
  const segs = segmentJapaneseOffline('まず `config.json` を確認します。');
  assert.ok(segs.some((t) => t.isCode && t.w === '`config.json`'));
  assert.ok(segs.some((t) => t.w === '確認' && t.r === 'かくにん'));
});

test('dual-language store isolation, Japanese vocab analyzer, SM-2 export, and inline markdown', () => {
  const norm = normalizeSettings({ studyLang: 'ja', showFurigana: false, jaVoiceEngine: 'google-ja' });
  assert.equal(norm.studyLang, 'ja');
  assert.equal(norm.showFurigana, false);
  assert.equal(norm.jaVoiceEngine, 'google-ja');

  // Strict EN / JA vocabulary space isolation
  upsertVocabItem({
    lang: 'en',
    word: 'idempotent',
    meaning: '幂等的',
    usphone: 'aɪˈdempətənt',
  });
  upsertVocabItem({
    lang: 'ja',
    word: '確認',
    reading: 'かくにん',
    romaji: 'kakunin',
    pitchAccent: '⓪',
    pos: '名・他サ',
    meaning: '确认，核实',
    examTags: ['N3'],
    exampleEn: '設定ファイルを確認してエラーを修正します。',
    exampleZh: '确认配置文件并修复错误。',
  });

  const allItems = getVocabStore().items;
  const enItems = filterVocabItemsByLang(allItems, 'en');
  const jaItems = filterVocabItemsByLang(allItems, 'ja');
  assert.ok(enItems.some((it) => it.word === 'idempotent'));
  assert.ok(!enItems.some((it) => it.word === '確認'));
  assert.ok(jaItems.some((it) => it.word === '確認'));
  assert.ok(!jaItems.some((it) => it.word === 'idempotent'));

  // Japanese vocab analyzer hits & core hints
  const { index: jaIndex, knownLemmas: jaLemmas } = buildVocabLookupIndex(allItems, { lang: 'ja' });
  const jaSample = '設定ファイルの構造を確認して、単体テストを検証します。';
  const hits = findVocabHitsInText(jaSample, jaIndex, jaLemmas, { lang: 'ja' });
  assert.ok(hits.some((h) => h.word === '確認'));
  const hints = extractInlineCoreHints(jaSample, jaLemmas, { lang: 'ja', vocabIndex: jaIndex });
  assert.ok(hints.some((h) => h.word === '検証' && h.reading === 'けんしょう'));
  assert.ok(!hints.some((h) => h.word === '確認'));

  // Japanese exports (Anki TSV / CSV / Markdown)
  const jaOnly = jaItems.filter((it) => it.word === '確認');
  const anki = exportVocab(jaOnly, 'anki', { lang: 'ja' });
  assert.equal(anki.filename, 'think-vocab-ja-anki.tsv');
  assert.ok(anki.content.includes('確認') && anki.content.includes('かくにん') && anki.content.includes('ja N3'));

  const csv = exportVocab(jaOnly, 'csv', { lang: 'ja' });
  assert.equal(csv.filename, 'think-vocab-ja-words.csv');
  assert.ok(csv.content.includes('Reading,Romaji,PitchAccent'));
  assert.ok(csv.content.includes('かくにん,kakunin,⓪'));

  const md = exportVocab(jaOnly, 'md', { lang: 'ja' });
  assert.equal(md.filename, 'think-vocab-ja-words.md');
  assert.ok(md.content.includes('## 確認 `かくにん` `kakunin` ⓪ [N3]'));

  // Japanese inline markdown formatting
  const inlineMd = formatInlineMarkdown({
    studyLang: 'ja',
    mode: 'bilingual',
    originalParagraphs: ['設定ファイルを確認します。'],
    translatedParagraphs: ['确认配置文件。'],
    stepIndex: 5,
    vocabHits: [{ word: '確認', reading: 'かくにん', meaning: '确认，核实' }],
    coreHints: [{ word: '設定', reading: 'せってい', gloss: '设置，配置' }],
    dueCount: 2,
    showReviewHint: true,
    includePanelLink: true,
  });
  assert.ok(inlineMd.includes('🌐 思考日中双语'));
  assert.ok(inlineMd.includes('> 設定ファイルを確認します。\n>\n> ↳ 确认配置文件。'));
  assert.ok(
    inlineMd.includes(
      '⭐ **复现生词**：`確認`（かくにん · 确认，核实）\n>\n> 💡 **高频词**：`設定`（せってい · 设置，配置）'
    )
  );
  assert.ok(inlineMd.includes('今日待复习日语 **2** 词'));

  // Cleanup test item
  assert.equal(deleteVocabItem('確認', 'ja'), true);
  assert.equal(deleteVocabItem('idempotent', 'en'), true);
});

test('standalone panel API: strict EN/JA space isolation & Japanese thinking pipeline (offline deterministic)', async () => {
  const prevSettings = getSettings();
  const convId = '77777777-8888-4999-aaaa-bbbbbbbbbbbb';
  const logsDir = join(process.env.THINK_VOCAB_BRAIN_DIR, convId, '.system_generated', 'logs');
  mkdirSync(logsDir, { recursive: true });
  writeFileSync(
    join(logsDir, 'transcript_full.jsonl'),
    [
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: 'Check Japanese mode' }),
      JSON.stringify({
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        thinking: 'Let us verify `settings.json` before modifying the configuration.',
      }),
    ].join('\n') + '\n',
    'utf8'
  );

  // Mock LLM that distinguishes EN->JA vs EN->ZH prompts deterministically
  const mockLlm = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const sys = String(body?.messages?.[0]?.content || '');
    const user = String(body?.messages?.[1]?.content || '');
    const out = sys.includes('英译日')
      ? `設定を変更する前に ${user.includes('⟦0⟧') ? '⟦0⟧' : '`settings.json`'} を確認します。`
      : `在修改配置之前先确认 ${user.includes('⟦0⟧') ? '⟦0⟧' : '`settings.json`'}。`;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: out } }] }));
  });
  await new Promise((r) => mockLlm.listen(0, '127.0.0.1', r));
  const llmPort = mockLlm.address().port;

  const { server, url } = await startStandaloneServer(0);
  try {
    // Configure mock LLM & switch to Japanese mode
    const setRes = await fetch(`${url}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        studyLang: 'ja',
        showFurigana: true,
        provider: 'llm',
        proxy: { mode: 'direct', url: '' },
        llm: {
          protocol: 'openai',
          baseUrl: `http://127.0.0.1:${llmPort}/v1`,
          apiKey: 'mock-key',
          model: 'mock-ja-model',
        },
      }),
    }).then((r) => r.json());
    assert.equal(setRes.settings.studyLang, 'ja');

    // Add 1 JA vocab and 1 EN vocab via API and verify strict isolation
    await fetch(`${url}/api/vocab`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lang: 'ja',
        word: '設定',
        reading: 'せってい',
        romaji: 'settei',
        pitchAccent: '⓪',
        meaning: '设置，配置',
      }),
    });
    await fetch(`${url}/api/vocab`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lang: 'en',
        word: 'resilience',
        meaning: '弹性，恢复力',
      }),
    });

    const jaList = await fetch(`${url}/api/vocab?lang=ja`).then((r) => r.json());
    const enList = await fetch(`${url}/api/vocab?lang=en`).then((r) => r.json());
    assert.ok(jaList.items.some((it) => it.word === '設定'));
    assert.ok(!jaList.items.some((it) => it.word === 'resilience'));
    assert.ok(enList.items.some((it) => it.word === 'resilience'));
    assert.ok(!enList.items.some((it) => it.word === '設定'));

    // Fetch /api/thoughts in JA mode: expects study (JA), jaTokens (with code preserved & furigana), zh (ZH), raw en preserved
    const thoughts = await fetch(
      `${url}/api/thoughts?conversationId=${convId}&studyLang=ja`
    ).then((r) => r.json());
    assert.equal(thoughts.studyLang, 'ja');
    assert.equal(thoughts.blocks.length, 1);
    const p0 = thoughts.blocks[0].paragraphs[0];
    assert.ok(p0.en.includes('settings.json'), 'Original EN should be preserved for collapsible peek');
    assert.ok(p0.study.includes('確認') && p0.study.includes('`settings.json`'));
    assert.ok(p0.zh.includes('确认') && p0.zh.includes('`settings.json`'));
    assert.ok(Array.isArray(p0.jaTokens) && p0.jaTokens.some((t) => t.isCode && t.w === '`settings.json`'));
    assert.ok(thoughts.blocks[0].vocabHits.some((h) => h.word === '設定'));
  } finally {
    updateSettings(prevSettings);
    await new Promise((r) => server.close(r));
    await new Promise((r) => mockLlm.close(r));
  }
});

test('live Japanese E2E: Youdao JA dict, verb lemmatization, romaji lookup, furigana cache & JA TTS', { skip: OFFLINE_MODE }, async () => {
  // 1. Kanji word lookup
  const jaWord = await lookupTerm('確認', {
    lang: 'ja',
    sentence: '設定ファイルを確認します。',
  });
  assert.equal(jaWord.lang, 'ja');
  assert.equal(jaWord.word, '確認');
  assert.equal(jaWord.reading, 'かくにん');
  assert.ok(jaWord.romaji.toLowerCase().includes('kakunin'));
  assert.ok(/[\u4e00-\u9fff]/.test(jaWord.primaryMeaning));
  assert.ok(/[\u4e00-\u9fff]/.test(jaWord.contextZh));

  // 2. Inflected verb lookup -> dictionary form
  const verbInfo = await lookupTerm('書いて', { lang: 'ja' });
  assert.equal(verbInfo.lang, 'ja');
  assert.equal(verbInfo.word, '書く');
  assert.equal(verbInfo.reading, 'かく');

  // 3. Romaji lookup in Japanese mode
  const romInfo = await lookupTerm('kakunin', { lang: 'ja' });
  assert.equal(romInfo.lang, 'ja');
  assert.equal(romInfo.word, '確認');

  // 4. Paragraph Furigana annotation + disk cache hit
  const jaParas = ['まず `settings.json` の設定と構造を確認して修正します。'];
  const f1 = await annotateJapaneseParagraphs(jaParas, { forceRefresh: true });
  assert.equal(f1.tokenLists.length, 1);
  assert.ok(f1.tokenLists[0].some((t) => t.isCode && t.w === '`settings.json`'));
  assert.ok(f1.tokenLists[0].some((t) => t.w === '確認' && t.r === 'かくにん'));
  assert.ok(f1.tokenLists[0].some((t) => t.w === '修正' && t.r === 'しゅうせい'));

  const f2 = await annotateJapaneseParagraphs(jaParas);
  assert.equal(f2.engine, 'cache');
  assert.equal(f2.cacheHits, 1);

  // 5. Japanese TTS MP3 data URL
  const jaAudio = await fetchPronunciationAudio('確認します', { lang: 'ja' });
  assert.equal(jaAudio.lang, 'ja');
  assert.ok(jaAudio.dataUrl.startsWith('data:audio/mpeg;base64,'));
  assert.ok(jaAudio.dataUrl.length > 500);
});

// ---------------------------------------------------------------------------
// Selectable 1-to-1 Japanese Word-by-Word Gloss Tests (Unit, Hook, API & Live)
// ---------------------------------------------------------------------------

test('ja word-gloss engine: settings, Katakana/compound merging, POS safety, stem recovery & markdown', async () => {
  const defaults = normalizeSettings({});
  assert.equal(defaults.showJaWordGloss, false);
  assert.equal(defaults.inlineJaWordGloss, false);

  const enabled = normalizeSettings({ showJaWordGloss: true, inlineJaWordGloss: true });
  assert.equal(enabled.showJaWordGloss, true);
  assert.equal(enabled.inlineJaWordGloss, true);

  // Offline segmentation merges fragmented Katakana loanwords while preserving inline code
  const segs = segmentJapaneseOffline('リポジトリのインターフェイスと `updater.mjs` を確認します。');
  assert.ok(segs.some((t) => t.w === 'リポジトリ' && t.wordLike));
  assert.ok(segs.some((t) => t.w === 'インターフェイス' && t.wordLike));
  assert.ok(segs.some((t) => t.w === '`updater.mjs`' && t.isCode));

  // Compound merging preserves Furigana and combines productive suffixes & te-idioms
  const merged = mergeJapaneseTokensForGloss([
    { w: '出版', r: 'しゅっぱん', wordLike: true },
    { w: '用', r: 'よう', wordLike: true },
    { w: 'に', wordLike: true },
    { w: '介し', r: 'かいし', wordLike: true },
    { w: 'て', wordLike: true },
    { w: '一時', r: 'いちじ', wordLike: true },
    { w: '停止', r: 'ていし', wordLike: true },
  ]);
  assert.deepEqual(
    merged.map((t) => t.w),
    ['出版用', 'に', '介して', '一時停止']
  );
  assert.equal(merged[0].r, 'しゅっぱんよう');
  assert.equal(merged[3].r, 'いちじていし');

  // POS prefix stripping must NEVER eat valid Chinese words starting with 接/名/动/形
  assert.equal(getJaShortOfflineGloss('受信'), '接收');
  assert.equal(getJaShortOfflineGloss('動作'), '运行');
  assert.equal(getJaShortOfflineGloss('形式'), '格式');
  assert.equal(formatConciseWordGloss('名・他サ 确认，核实'), '确认');
  assert.equal(formatConciseWordGloss('接收'), '接收');
  assert.equal(formatConciseWordGloss('ターゲット'), ''); // reject untranslated Kana echo

  // Inflected verb & adjective stem recovery
  assert.equal(getJaShortOfflineGloss('調べ'), '调查');
  assert.equal(getJaShortOfflineGloss('書き'), '写');
  assert.equal(getJaShortOfflineGloss('大きく'), '大的');

  // Particle/auxiliary filtering vs meaningful words
  assert.equal(shouldGlossJaToken({ w: 'の', wordLike: true }), false);
  assert.equal(shouldGlossJaToken({ w: 'ます', wordLike: true }), false);
  assert.equal(shouldGlossJaToken({ w: '`code`', isCode: true }), false);
  assert.equal(shouldGlossJaToken({ w: '受信', wordLike: true }), true);
  assert.equal(shouldGlossJaToken({ w: 'トリガー', wordLike: true }), true);
  assert.equal(shouldGlossJaToken({ w: 'しかし', wordLike: true }), true);

  // Offline 1-to-1 gloss enrichment: user vocab book overrides built-in lexicon
  const sample = '出版用に受信したトリガー フレーズを確認し、`updater.mjs` を一時停止します。';
  const rawTokens = [segmentJapaneseOffline(sample)];
  const customVocabIndex = {
    受信: { word: '受信', meaning: '收到信号' },
  };
  const enriched = await enrichJapaneseTokensWithGloss(rawTokens, {
    vocabIndex: customVocabIndex,
    offlineOnly: true,
  });
  const formatted = formatJapaneseTokensWithInlineGloss(enriched.tokenLists[0]);
  assert.ok(formatted.includes('出版用(供出版)'), `Expected 出版用 gloss in: ${formatted}`);
  assert.ok(formatted.includes('受信(收到信号)'), `Expected custom vocab override in: ${formatted}`);
  assert.ok(formatted.includes('トリガー(触发器)'), `Expected Katakana gloss in: ${formatted}`);
  assert.ok(formatted.includes('確認(确认)'), `Expected Kanji gloss in: ${formatted}`);
  assert.ok(formatted.includes('一時停止(暂停)'), `Expected merged compound gloss in: ${formatted}`);
  assert.ok(formatted.includes('`updater.mjs`') && !formatted.includes('`updater.mjs`('));

  // Inline markdown formatting with wordGlossEnabled=true vs false
  const mdBiGloss = formatInlineMarkdown({
    studyLang: 'ja',
    mode: 'bilingual',
    wordGlossEnabled: true,
    jaTokenLists: enriched.tokenLists,
    originalParagraphs: [sample],
    translatedParagraphs: ['确认已收到的触发短语，并暂停 updater.mjs。'],
    stepIndex: 78,
  });
  assert.ok(mdBiGloss.includes('🌐 思考日中双语 · 逐词'));
  assert.ok(mdBiGloss.includes('出版用(供出版)'));
  assert.ok(mdBiGloss.includes('↳ 确认已收到的触发短语'));

  const mdOrigGloss = formatInlineMarkdown({
    studyLang: 'ja',
    mode: 'original',
    wordGlossEnabled: true,
    jaTokenLists: enriched.tokenLists,
    originalParagraphs: [sample],
    translatedParagraphs: [],
    stepIndex: 79,
  });
  assert.ok(mdOrigGloss.includes('🌐 思考日语逐词'));
  assert.ok(mdOrigGloss.includes('トリガー(触发器)'));
  assert.ok(!mdOrigGloss.includes('↳'));

  const mdOff = formatInlineMarkdown({
    studyLang: 'ja',
    mode: 'bilingual',
    wordGlossEnabled: false,
    jaTokenLists: enriched.tokenLists,
    originalParagraphs: [sample],
    translatedParagraphs: ['确认已收到的触发短语。'],
    stepIndex: 80,
  });
  assert.ok(mdOff.includes('🌐 思考日中双语'));
  assert.ok(!mdOff.includes('トリガー(触发器)'));
});

test('ja word-gloss E2E (deterministic offline): PostInvocation hook & Sidecar panel API', async () => {
  const prevSettings = getSettings();
  const hookScript = join(PLUGIN_ROOT, 'hooks', 'post-invocation-translate.mjs');
  const convId = '88888888-9999-4aaa-bbbb-cccccccccccc';
  const logsDir = join(process.env.THINK_VOCAB_BRAIN_DIR, convId, '.system_generated', 'logs');
  mkdirSync(logsDir, { recursive: true });
  const transcriptFile = join(logsDir, 'transcript_full.jsonl');
  writeFileSync(
    transcriptFile,
    [
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: 'Test JA word gloss' }),
      JSON.stringify({
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        thinking:
          '出版用に受信したトリガー フレーズ。リポジトリ リリース プロトコルを確認し、`updater.mjs` を一時停止します。',
      }),
    ].join('\n') + '\n',
    'utf8'
  );

  // Mock LLM handles JA->ZH sentence translation cleanly offline
  const mockLlm = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content: '已收到供出版用的触发短语。确认仓库发布协议并暂停 `updater.mjs`。',
            },
          },
        ],
      })
    );
  });
  await new Promise((r) => mockLlm.listen(0, '127.0.0.1', r));
  const llmPort = mockLlm.address().port;

  const runHookOffline = (stdinPayload) =>
    new Promise((resolveProc, rejectProc) => {
      const child = spawn(process.execPath, [hookScript], {
        env: {
          ...process.env,
          THINK_VOCAB_DATA_DIR: process.env.THINK_VOCAB_DATA_DIR,
          THINK_VOCAB_OFFLINE_TESTS: '1',
        },
        windowsHide: true,
      });
      const outChunks = [];
      const errChunks = [];
      child.stdout.on('data', (c) => outChunks.push(c));
      child.stderr.on('data', (c) => errChunks.push(c));
      child.on('error', rejectProc);
      child.on('close', (status) =>
        resolveProc({
          status,
          stdout: Buffer.concat(outChunks).toString('utf8'),
          stderr: Buffer.concat(errChunks).toString('utf8'),
        })
      );
      child.stdin.end(JSON.stringify(stdinPayload));
    });

  const { server, url } = await startStandaloneServer(0);
  try {
    // 1. Hook in JA bilingual mode with inlineJaWordGloss=true
    updateSettings({
      studyLang: 'ja',
      targetLang: 'zh-CN',
      inlineTranslateEnabled: true,
      inlineMode: 'bilingual',
      inlineJaWordGloss: true,
      provider: 'llm',
      proxy: { mode: 'direct', url: '' },
      llm: {
        protocol: 'openai',
        baseUrl: `http://127.0.0.1:${llmPort}/v1`,
        apiKey: 'mock-key',
        model: 'mock-ja-gloss',
      },
    });

    const hookBi = await runHookOffline({
      conversationId: 'conv-ja-gloss-bi',
      transcriptPath: transcriptFile,
    });
    assert.equal(hookBi.status, 0, hookBi.stderr);
    const mdBi = JSON.parse(hookBi.stdout).injectSteps[0].systemMessage.metadata.user_markdown;
    assert.ok(mdBi.includes('🌐 思考日中双语 · 逐词'));
    assert.ok(mdBi.includes('出版用(供出版)'));
    assert.ok(mdBi.includes('受信(接收)'));
    assert.ok(mdBi.includes('リポジトリ(仓库)'));
    assert.ok(mdBi.includes('一時停止(暂停)'));
    assert.ok(mdBi.includes('↳ 已收到供出版用的触发短语'));

    // 2. Hook in JA original-only mode with inlineJaWordGloss=true (compact 1-to-1 without ↳ line)
    updateSettings({ inlineMode: 'original', inlineJaWordGloss: true });
    const hookOrig = await runHookOffline({
      conversationId: 'conv-ja-gloss-orig',
      transcriptPath: transcriptFile,
    });
    assert.equal(hookOrig.status, 0, hookOrig.stderr);
    const mdOrig = JSON.parse(hookOrig.stdout).injectSteps[0].systemMessage.metadata.user_markdown;
    assert.ok(mdOrig.includes('🌐 思考日语逐词'));
    assert.ok(mdOrig.includes('プロトコル(协议)'));
    assert.ok(!mdOrig.includes('↳'));

    // 3. Hook with inlineJaWordGloss=false stays clean without inline (译文)
    updateSettings({ inlineMode: 'original', inlineJaWordGloss: false });
    const hookPlain = await runHookOffline({
      conversationId: 'conv-ja-gloss-plain',
      transcriptPath: transcriptFile,
    });
    assert.equal(hookPlain.status, 0, hookPlain.stderr);
    const mdPlain = JSON.parse(hookPlain.stdout).injectSteps[0].systemMessage.metadata.user_markdown;
    assert.ok(mdPlain.includes('🌐 思考日语'));
    assert.ok(!mdPlain.includes('プロトコル(协议)'));

    // 4. Sidecar panel API settings persistence + /api/thoughts wordGloss toggle
    const setOff = await fetch(`${url}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ studyLang: 'ja', showJaWordGloss: false, inlineJaWordGloss: true }),
    }).then((r) => r.json());
    assert.equal(setOff.settings.showJaWordGloss, false);
    assert.equal(setOff.settings.inlineJaWordGloss, true);

    const prevOfflineEnv = process.env.THINK_VOCAB_OFFLINE_TESTS;
    process.env.THINK_VOCAB_OFFLINE_TESTS = '1';
    try {
      const thOff = await fetch(`${url}/api/thoughts?conversationId=${convId}&studyLang=ja&wordGloss=0`).then((r) =>
        r.json()
      );
      assert.equal(thOff.jaWordGlossEnabled, false);
      assert.ok(!thOff.blocks[0].paragraphs[0].jaTokens.some((t) => Boolean(t.g)));

      await fetch(`${url}/api/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ showJaWordGloss: true }),
      });

      const thOn = await fetch(`${url}/api/thoughts?conversationId=${convId}&studyLang=ja&wordGloss=1`).then((r) =>
        r.json()
      );
      assert.equal(thOn.jaWordGlossEnabled, true);
      const toks = thOn.blocks[0].paragraphs[0].jaTokens;
      assert.ok(toks.some((t) => t.w === '出版用' && t.g === '供出版'));
      assert.ok(toks.some((t) => t.w === '受信' && t.g === '接收'));
      assert.ok(toks.some((t) => t.w === 'リポジトリ' && t.g === '仓库'));
      assert.ok(toks.some((t) => t.w === '`updater.mjs`' && t.isCode && !t.g));
    } finally {
      if (prevOfflineEnv === undefined) delete process.env.THINK_VOCAB_OFFLINE_TESTS;
      else process.env.THINK_VOCAB_OFFLINE_TESTS = prevOfflineEnv;
    }

    // 5. UI assets expose all selectable controls & CSS pseudo-element gloss rendering
    const html = await (await fetch(`${url}/`)).text();
    const css = await (await fetch(`${url}/styles.css`)).text();
    const js = await (await fetch(`${url}/app.js`)).text();
    assert.ok(html.includes('id="btn-ja-gloss-toggle"'));
    assert.ok(html.includes('id="menu-inline-ja-word-gloss"'));
    assert.ok(html.includes('id="set-show-ja-word-gloss"'));
    assert.ok(html.includes('id="set-inline-ja-word-gloss"'));
    assert.ok(css.includes('.tv-show-ja-gloss .tv-para-ja .w-tok[data-gloss]::after'));
    assert.ok(js.includes('btn-ja-gloss-toggle') && js.includes('menu-inline-ja-word-gloss'));
  } finally {
    updateSettings(prevSettings);
    await new Promise((r) => server.close(r));
    await new Promise((r) => mockLlm.close(r));
  }
});

test('live Japanese 1-to-1 word gloss E2E: online batch translation + persistent disk cache hit', { skip: OFFLINE_MODE }, async () => {
  const paras = [
    '出版用に受信したトリガー フレーズ。桜並木の夜景を鑑賞しながら、`config.json` の暗号化を監査します。',
  ];
  const r1 = await annotateJapaneseParagraphs(paras, { includeGloss: true, forceRefresh: true });
  assert.equal(r1.tokenLists.length, 1);
  const formatted = formatJapaneseTokensWithInlineGloss(r1.tokenLists[0]);
  assert.ok(formatted.includes('出版用(供出版)'), formatted);
  assert.ok(formatted.includes('受信(接收)'), formatted);
  assert.ok(formatted.includes('トリガー(触发器)'), formatted);
  assert.ok(formatted.includes('`config.json`') && !formatted.includes('`config.json`('), formatted);
  assert.ok(r1.glossOnlineCount >= 2, `Expected online glosses for unseen words, got ${r1.glossOnlineCount}`);

  // 2nd run must hit both Furigana cache and word-gloss disk cache with 0 online gloss calls
  const r2 = await annotateJapaneseParagraphs(paras, { includeGloss: true });
  assert.equal(r2.engine, 'cache');
  assert.equal(r2.glossOnlineCount, 0);
  assert.ok(r2.glossCacheHits >= 2);
});
