import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const OFFLINE_MODE = process.env.THINK_VOCAB_OFFLINE_TESTS === '1';

// Isolate test storage so tests never pollute the user's real vocab or settings
const TEMP_ROOT = mkdtempSync(join(tmpdir(), 'think-vocab-test-'));
process.env.THINK_VOCAB_DATA_DIR = join(TEMP_ROOT, 'data');
process.env.THINK_VOCAB_BRAIN_DIR = join(TEMP_ROOT, 'brain');

const { getOfflineGloss, isCoreHintWord, normalizeLemma } = await import('../lib/core-vocab.mjs');
const { fetchPronunciationAudio, fetchPronunciationDataUrl, lookupTerm } = await import('../lib/dictionary.mjs');
const { PLUGIN_ROOT } = await import('../lib/paths.mjs');
const { calculateSm2, exportVocab } = await import('../lib/sm2.mjs');
const { getSettings, updateSettings, upsertVocabItem } = await import('../lib/store.mjs');
const { readThinkingBlocks } = await import('../lib/transcript.mjs');
const {
  isMostlyChinese,
  protectCodeTokens,
  restoreCodeTokens,
  splitParagraphs,
  translateParagraphs,
} = await import('../lib/translator.mjs');
const { startStandaloneServer } = await import('../sidecars/panel/main.mjs');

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

    const revRes = await (
      await fetch(`${url}/api/vocab/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ word: 'resilient', rating: 'good' }),
      })
    ).json();
    assert.equal(revRes.item.mastery, 'learning');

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
          readingMode: 'blur',
          accent: 'au',
          voiceEngine: 'google-au',
          speechRate: 0.9,
          themeMode: 'auto',
          uiLang: 'zh-TW',
          targetLang: 'zh-TW',
        }),
      })
    ).json();
    assert.equal(setRes.settings.readingMode, 'blur');
    assert.equal(setRes.settings.accent, 'au');
    assert.equal(setRes.settings.voiceEngine, 'google-au');
    assert.equal(setRes.settings.speechRate, 0.9);
    assert.equal(setRes.settings.themeMode, 'auto');
    assert.equal(setRes.settings.targetLang, 'zh-TW');
    assert.equal(getSettings().voiceEngine, 'google-au');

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
