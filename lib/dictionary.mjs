import { getOfflineGloss, normalizeLemma } from './core-vocab.mjs';
import { getJaOfflineGloss } from './ja-core-vocab.mjs';
import { hasJapaneseKana, hasKanji, kanaToRomaji, katakanaToHiragana } from './ja-utils.mjs';
import { smartFetch } from './proxy-fetch.mjs';
import { getSettings } from './store.mjs';
import { resolveNativeTargetLang, translateSelection } from './translator.mjs';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const dictMemoryCache = new Map();
const ttsMemoryCache = new Map();
const MAX_DICT_CACHE = 500;
const MAX_TTS_CACHE = 200;

function trimMap(map, max) {
  while (map.size > max) {
    const first = map.keys().next().value;
    map.delete(first);
  }
}

function stripHtml(raw) {
  return String(raw || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseYoudaoResponse(word, data) {
  const ecWord = Array.isArray(data?.ec?.word) ? data.ec.word[0] : data?.ec?.word;
  const simpleWord = Array.isArray(data?.simple?.word) ? data.simple.word[0] : data?.simple?.word;

  const usphone = String(ecWord?.usphone || simpleWord?.usphone || '').trim();
  const ukphone = String(ecWord?.ukphone || simpleWord?.ukphone || '').trim();

  const definitions = [];
  const rawTrs = Array.isArray(ecWord?.trs) ? ecWord.trs : [];
  for (const item of rawTrs) {
    if (typeof item?.tran === 'string' && item.tran.trim()) {
      definitions.push({
        pos: String(item.pos || '').trim(),
        meaning: item.tran.trim(),
      });
    } else if (Array.isArray(item?.tr)) {
      for (const inner of item.tr) {
        const line = inner?.l?.i?.[0];
        if (line) {
          const m = /^([a-z]+\.)\s*(.+)$/i.exec(String(line).trim());
          definitions.push(m ? { pos: m[1], meaning: m[2] } : { pos: '', meaning: String(line).trim() });
        }
      }
    }
  }

  // Fallback to web_trans if ec.word had nothing
  if (definitions.length === 0 && Array.isArray(data?.web_trans?.['web-translation'])) {
    const first = data.web_trans['web-translation'][0];
    const transList = Array.isArray(first?.trans)
      ? first.trans.map((t) => t.value).filter(Boolean).slice(0, 4)
      : [];
    if (transList.length) {
      definitions.push({ pos: '网络', meaning: transList.join('；') });
    }
  }

  const wordForms = [];
  if (Array.isArray(ecWord?.wfs)) {
    for (const wfItem of ecWord.wfs) {
      const wf = wfItem?.wf;
      if (wf?.name && wf?.value) {
        wordForms.push({ name: String(wf.name), value: String(wf.value) });
      }
    }
  }

  const examTags = Array.isArray(data?.ec?.exam_type)
    ? data.ec.exam_type.map((t) => String(t).trim()).filter(Boolean)
    : [];

  const examples = [];
  const pairs = data?.blng_sents_part?.['sentence-pair'];
  if (Array.isArray(pairs)) {
    for (const pair of pairs.slice(0, 2)) {
      const en = stripHtml(pair?.sentence || pair?.['sentence-eng']);
      const zh = stripHtml(pair?.['sentence-translation']);
      if (en && zh) examples.push({ en, zh });
    }
  }

  const returnPhrase = String(ecWord?.['return-phrase'] || simpleWord?.['return-phrase'] || word).trim();

  if (definitions.length === 0 && !usphone && !ukphone) {
    return null;
  }

  return {
    lang: 'en',
    word: returnPhrase || word,
    query: word,
    lemma: normalizeLemma(returnPhrase || word),
    usphone,
    ukphone,
    reading: '',
    katakana: '',
    romaji: '',
    pitchAccent: '',
    definitions,
    primaryPos: definitions[0]?.pos || '',
    primaryMeaning: definitions.map((d) => (d.pos ? `${d.pos} ${d.meaning}` : d.meaning)).slice(0, 3).join('；'),
    wordForms,
    examTags,
    examples,
    source: 'youdao',
  };
}

async function lookupYoudao(word, settings) {
  const url = `https://dict.youdao.com/jsonapi_s?doctype=json&jsonversion=4&le=en&q=${encodeURIComponent(word)}`;
  const res = await smartFetch(
    url,
    { method: 'GET', headers: { 'User-Agent': UA } },
    { timeoutMs: 3500, proxy: settings.proxy }
  );
  if (!res.ok) throw new Error(`Youdao HTTP ${res.status}`);
  return parseYoudaoResponse(word, res.json());
}

async function lookupFreeDict(word, settings) {
  const url = `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`;
  const res = await smartFetch(
    url,
    { method: 'GET', headers: { 'User-Agent': UA } },
    { timeoutMs: 3500, proxy: settings.proxy }
  );
  if (!res.ok) throw new Error(`FreeDict HTTP ${res.status}`);
  const arr = res.json();
  const entry = Array.isArray(arr) ? arr[0] : null;
  if (!entry) return null;

  const phonetic =
    String(entry.phonetic || '').replace(/^\/|\/$/g, '') ||
    String(entry.phonetics?.find((p) => p.text)?.text || '').replace(/^\/|\/$/g, '');

  const meanings = [];
  for (const m of (entry.meanings || []).slice(0, 3)) {
    const def = m.definitions?.[0]?.definition;
    if (def) meanings.push({ pos: m.partOfSpeech || '', meaning: def });
  }

  let zhMeaning = '';
  try {
    const tr = await translateSelection(word, { settings });
    zhMeaning = tr.zh;
  } catch {
    // ignore
  }

  return {
    lang: 'en',
    word: entry.word || word,
    query: word,
    lemma: normalizeLemma(entry.word || word),
    usphone: phonetic,
    ukphone: phonetic,
    reading: '',
    katakana: '',
    romaji: '',
    pitchAccent: '',
    definitions: zhMeaning
      ? [{ pos: meanings[0]?.pos || '', meaning: zhMeaning }, ...meanings]
      : meanings,
    primaryPos: meanings[0]?.pos || '',
    primaryMeaning: zhMeaning || meanings[0]?.meaning || '',
    wordForms: [],
    examTags: [],
    examples: [],
    source: 'freedict',
  };
}

// ---------------------------------------------------------------------------
// Japanese-Chinese Dictionary Chain (Youdao newjc -> Jisho.org -> Offline -> Translator)
// ---------------------------------------------------------------------------

function parseYoudaoJapaneseResponse(term, data) {
  const newjc = data?.newjc;
  const head = newjc?.word?.head;
  const definitions = [];
  const examples = [];

  if (Array.isArray(newjc?.word?.sense)) {
    for (const s of newjc.word.sense) {
      const pos = String(s?.cx || '').trim();
      const phrList = Array.isArray(s?.phrList) ? s.phrList : [];
      for (const phr of phrList) {
        const zh = stripHtml(phr?.jmsy || phr?.sy || '');
        if (zh && definitions.length < 6) {
          definitions.push({ pos, meaning: zh });
        }
        if (examples.length < 2 && Array.isArray(phr?.lj) && Array.isArray(phr?.ljT)) {
          const jaSent = stripHtml(phr.lj[0]);
          const zhSent = stripHtml(phr.ljT[0]);
          if (jaSent && zhSent) examples.push({ en: jaSent, zh: zhSent });
        }
      }
    }
  }

  // Fallback examples from JLPT exam sentences or bilingual sentences
  if (examples.length === 0 && Array.isArray(newjc?.ja_exam_sents?.sents)) {
    for (const s of newjc.ja_exam_sents.sents.slice(0, 2)) {
      const jaSent = stripHtml(s?.sent);
      const zhSent = stripHtml(s?.sentTrans);
      if (jaSent && zhSent) examples.push({ en: jaSent, zh: zhSent });
    }
  }
  if (examples.length === 0 && Array.isArray(data?.blng_sents_part?.['sentence-pair'])) {
    for (const pair of data.blng_sents_part['sentence-pair'].slice(0, 2)) {
      const jaSent = stripHtml(pair?.sentence || pair?.['sentence-eng']);
      const zhSent = stripHtml(pair?.['sentence-translation']);
      if (jaSent && zhSent) examples.push({ en: jaSent, zh: zhSent });
    }
  }

  // Phrase translation fallback from fanyi
  let fanyiReading = '';
  if (Array.isArray(data?.fanyi?.jaTransPjm)) {
    fanyiReading = data.fanyi.jaTransPjm
      .map((tok) => String(tok?.pjm || tok?.word || '').trim())
      .join('');
  }
  if (definitions.length === 0 && typeof data?.fanyi?.tran === 'string' && data.fanyi.tran.trim()) {
    definitions.push({ pos: '短语/句', meaning: data.fanyi.tran.trim() });
  }
  if (definitions.length === 0 && Array.isArray(data?.web_trans?.['web-translation'])) {
    const first = data.web_trans['web-translation'][0];
    const vals = Array.isArray(first?.trans)
      ? first.trans.map((t) => stripHtml(t?.value)).filter(Boolean).slice(0, 4)
      : [];
    if (vals.length) definitions.push({ pos: '网络', meaning: vals.join('；') });
  }

  const word = String(head?.hw || term).trim();
  const simplePjm = Array.isArray(data?.simple?.word) ? data.simple.word[0]?.['return-phrase'] : '';
  const rawReading = String(head?.pjm || simplePjm || fanyiReading || '').trim();
  const reading = rawReading ? katakanaToHiragana(rawReading) : '';
  const katakana = String(head?.ppjm || '').trim();
  const romaji = String(head?.rs || '').trim() || (reading ? kanaToRomaji(reading) : '');
  const pitchAccent = String(head?.tone || '').trim();
  const examTags = Array.isArray(newjc?.exam_type)
    ? newjc.exam_type.map((t) => String(t).trim()).filter(Boolean)
    : [];

  if (definitions.length === 0 && !reading) return null;

  return {
    lang: 'ja',
    word: word || term,
    query: term,
    lemma: word || term,
    usphone: '',
    ukphone: '',
    reading,
    katakana,
    romaji,
    pitchAccent,
    definitions,
    primaryPos: definitions[0]?.pos || '',
    primaryMeaning: definitions
      .map((d) => (d.pos ? `${d.pos} ${d.meaning}` : d.meaning))
      .slice(0, 3)
      .join('；'),
    wordForms: [],
    examTags,
    examples,
    source: 'youdao-ja',
  };
}

async function lookupYoudaoJapanese(term, settings) {
  const url = `https://dict.youdao.com/jsonapi_s?doctype=json&jsonversion=4&le=ja&q=${encodeURIComponent(term)}`;
  const res = await smartFetch(
    url,
    { method: 'GET', headers: { 'User-Agent': UA } },
    { timeoutMs: 3800, proxy: settings.proxy }
  );
  if (!res.ok) throw new Error(`Youdao JA HTTP ${res.status}`);
  return parseYoudaoJapaneseResponse(term, res.json());
}

async function lookupJisho(term, settings) {
  const url = `https://jisho.org/api/v1/search/words?keyword=${encodeURIComponent(term)}`;
  const res = await smartFetch(
    url,
    { method: 'GET', headers: { 'User-Agent': UA } },
    { timeoutMs: 3800, proxy: settings.proxy }
  );
  if (!res.ok) throw new Error(`Jisho HTTP ${res.status}`);
  const data = res.json();
  const entry = Array.isArray(data?.data) ? data.data[0] : null;
  if (!entry) return null;

  const jp = Array.isArray(entry.japanese) ? entry.japanese[0] : null;
  const word = String(jp?.word || jp?.reading || term).trim();
  const reading = katakanaToHiragana(String(jp?.reading || '').trim());
  const romaji = reading ? kanaToRomaji(reading) : '';
  const examTags = Array.isArray(entry.jlpt)
    ? entry.jlpt.map((t) => String(t).replace(/^jlpt-/i, '').toUpperCase()).filter(Boolean)
    : [];
  if (entry.is_common && !examTags.includes('常用')) {
    examTags.push('常用');
  }

  const enDefs = [];
  for (const s of (entry.senses || []).slice(0, 3)) {
    const pos = Array.isArray(s.parts_of_speech) ? s.parts_of_speech[0] || '' : '';
    const eng = Array.isArray(s.english_definitions) ? s.english_definitions.slice(0, 4).join('; ') : '';
    if (eng) enDefs.push({ pos, meaning: eng });
  }

  let zhMeaning = '';
  const nativeTarget = resolveNativeTargetLang({ ...settings, studyLang: 'ja' });
  try {
    const tr = await translateSelection(word, {
      sourceLang: 'ja',
      targetLang: nativeTarget,
      settings,
    });
    zhMeaning = tr.zh || '';
  } catch {
    // ignore
  }

  const definitions = zhMeaning
    ? [{ pos: enDefs[0]?.pos || '', meaning: zhMeaning }, ...enDefs]
    : enDefs;

  return {
    lang: 'ja',
    word,
    query: term,
    lemma: word,
    usphone: '',
    ukphone: '',
    reading,
    katakana: '',
    romaji,
    pitchAccent: '',
    definitions,
    primaryPos: definitions[0]?.pos || '',
    primaryMeaning: zhMeaning || enDefs[0]?.meaning || '',
    wordForms: [],
    examTags,
    examples: [],
    source: 'jisho',
  };
}

/**
 * Look up an English or Japanese word/phrase, optionally with its source sentence.
 */
export async function lookupTerm(rawTerm, { sentence = '', lang = '', settings: overrideSettings } = {}) {
  const settings = overrideSettings || getSettings();
  const term = String(rawTerm || '').trim();
  if (!term) throw new Error('Empty lookup term');

  const effectiveLang = hasJapaneseKana(term)
    ? 'ja'
    : lang === 'ja' || lang === 'en'
      ? lang
      : settings.studyLang === 'ja' && hasKanji(term)
        ? 'ja'
        : 'en';

  const isSingleWord =
    effectiveLang === 'ja'
      ? term.length <= 14 && !/[\s。！？!?]/.test(term)
      : /^[A-Za-z][A-Za-z'-]{0,38}$/.test(term);
  const cacheKey = `${effectiveLang}:${isSingleWord ? 'w' : 'p'}:${term.toLowerCase()}`;

  let result = dictMemoryCache.get(cacheKey) || null;

  if (!result) {
    if (effectiveLang === 'ja') {
      try {
        result = await lookupYoudaoJapanese(term, settings);
      } catch {
        result = null;
      }
      if (!result && isSingleWord) {
        try {
          result = await lookupJisho(term, settings);
        } catch {
          result = null;
        }
      }
      if (!result) {
        const offlineJa = getJaOfflineGloss(term);
        if (offlineJa) {
          result = {
            lang: 'ja',
            word: offlineJa.word,
            query: term,
            lemma: offlineJa.word,
            usphone: '',
            ukphone: '',
            reading: offlineJa.reading,
            katakana: '',
            romaji: offlineJa.romaji || kanaToRomaji(offlineJa.reading),
            pitchAccent: '',
            definitions: [{ pos: '', meaning: offlineJa.meaning }],
            primaryPos: '',
            primaryMeaning: offlineJa.meaning,
            wordForms: [],
            examTags: offlineJa.jlpt ? [offlineJa.jlpt] : [],
            examples: [],
            source: 'offline-ja',
          };
        }
      }
      if (!result) {
        const nativeTarget = resolveNativeTargetLang({ ...settings, studyLang: 'ja' });
        const tr = await translateSelection(term, {
          contextSentence: sentence,
          sourceLang: 'ja',
          targetLang: nativeTarget,
          settings,
        });
        const reading = hasJapaneseKana(term) && !hasKanji(term) ? katakanaToHiragana(term) : '';
        result = {
          lang: 'ja',
          word: term,
          query: term,
          lemma: term,
          usphone: '',
          ukphone: '',
          reading,
          katakana: '',
          romaji: reading ? kanaToRomaji(reading) : '',
          pitchAccent: '',
          definitions: tr.zh ? [{ pos: isSingleWord ? '' : '短语/句', meaning: tr.zh }] : [],
          primaryPos: isSingleWord ? '' : '短语',
          primaryMeaning: tr.zh || '（暂未找到释义）',
          wordForms: [],
          examTags: [],
          examples: [],
          source: tr.engine || 'translator',
        };
      }
    } else {
      if (isSingleWord) {
        try {
          result = await lookupYoudao(term, settings);
        } catch {
          result = null;
        }
        if (!result) {
          try {
            result = await lookupFreeDict(term, settings);
          } catch {
            result = null;
          }
        }
        if (!result) {
          const offline = getOfflineGloss(term);
          if (offline) {
            result = {
              lang: 'en',
              word: offline.word,
              query: term,
              lemma: offline.word,
              usphone: '',
              ukphone: '',
              reading: '',
              katakana: '',
              romaji: '',
              pitchAccent: '',
              definitions: [{ pos: '', meaning: offline.meaning }],
              primaryPos: '',
              primaryMeaning: offline.meaning,
              wordForms: [],
              examTags: [],
              examples: [],
              source: 'offline',
            };
          }
        }
      }

      // Phrase or word fallback via translator
      if (!result) {
        const tr = await translateSelection(term, {
          contextSentence: sentence,
          sourceLang: 'en',
          settings,
        });
        result = {
          lang: 'en',
          word: term,
          query: term,
          lemma: isSingleWord ? normalizeLemma(term) : term.toLowerCase(),
          usphone: '',
          ukphone: '',
          reading: '',
          katakana: '',
          romaji: '',
          pitchAccent: '',
          definitions: tr.zh ? [{ pos: isSingleWord ? '' : '短语/句', meaning: tr.zh }] : [],
          primaryPos: isSingleWord ? '' : '短语',
          primaryMeaning: tr.zh || '（暂未找到释义）',
          wordForms: [],
          examTags: [],
          examples: [],
          source: tr.engine || 'translator',
        };
      }
    }

    dictMemoryCache.set(cacheKey, result);
    trimMap(dictMemoryCache, MAX_DICT_CACHE);
  }

  // Translate source context sentence if supplied (uses shared cache -> instant when already translated)
  let contextZh = '';
  if (sentence && sentence.trim() && sentence.trim().toLowerCase() !== term.toLowerCase()) {
    try {
      const sTr = await translateSelection(sentence.trim(), {
        sourceLang: effectiveLang,
        targetLang:
          effectiveLang === 'ja'
            ? resolveNativeTargetLang({ ...settings, studyLang: 'ja' })
            : settings.targetLang || 'zh-CN',
        settings,
      });
      contextZh = sTr.zh || '';
    } catch {
      contextZh = '';
    }
  }

  return {
    ...result,
    lang: effectiveLang,
    isSingleWord,
    contextEn: sentence.trim(),
    contextZh,
  };
}

/**
 * Fetch English pronunciation MP3 supporting multiple online voices & accents:
 * - youdao-us / youdao-uk (crisp single-word & short-phrase pronunciation)
 * - google-us (en-US) / google-uk (en-GB) / google-au (en-AU) (words AND full sentences!)
 * - auto (smart routing: single word -> Youdao -> Google; sentence -> Google directly)
 * Returns { dataUrl, voiceUsed, provider } as a Base64 data URL so Sidecar CSP never blocks audio.
 */
async function fetchYoudaoAudioBuffer(text, accent, proxy) {
  const type = accent === 'uk' ? 1 : 2;
  const url = `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(text)}&type=${type}`;
  const res = await smartFetch(
    url,
    { method: 'GET', headers: { 'User-Agent': UA } },
    { timeoutMs: 4000, proxy }
  );
  const ct = String(res.headers?.['content-type'] || '').toLowerCase();
  if (!res.ok || !res.buffer || res.buffer.length < 250 || ct.includes('json') || ct.includes('html')) {
    throw new Error(`Youdao TTS failed (HTTP ${res.status})`);
  }
  return res.buffer;
}

async function fetchYoudaoJaAudioBuffer(text, proxy) {
  const url = `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(text)}&le=jap`;
  const res = await smartFetch(
    url,
    { method: 'GET', headers: { 'User-Agent': UA } },
    { timeoutMs: 4200, proxy }
  );
  const ct = String(res.headers?.['content-type'] || '').toLowerCase();
  if (!res.ok || !res.buffer || res.buffer.length < 250 || ct.includes('json') || ct.includes('html')) {
    throw new Error(`Youdao JA TTS failed (HTTP ${res.status})`);
  }
  return res.buffer;
}

async function fetchGoogleAudioBuffer(text, locale, proxy) {
  const url =
    `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=gtx&tl=${encodeURIComponent(locale)}&q=` +
    encodeURIComponent(text);
  const res = await smartFetch(
    url,
    { method: 'GET', headers: { 'User-Agent': UA } },
    { timeoutMs: 5000, proxy }
  );
  const ct = String(res.headers?.['content-type'] || '').toLowerCase();
  if (!res.ok || !res.buffer || res.buffer.length < 250 || ct.includes('html')) {
    throw new Error(`Google TTS failed (HTTP ${res.status})`);
  }
  return res.buffer;
}

export async function fetchPronunciationAudio(rawText, options = {}) {
  const settings = options.settings || getSettings();
  const text = String(rawText || '').replace(/`[^`]+`/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 190);
  if (!text) throw new Error('word/text is required');

  const lang =
    options.lang === 'ja' || options.lang === 'en'
      ? options.lang
      : hasJapaneseKana(text) || (settings.studyLang === 'ja' && hasKanji(text))
        ? 'ja'
        : 'en';

  if (lang === 'ja') {
    const jaVoice = options.voice || settings.jaVoiceEngine || 'auto';
    const isShortJa = text.length <= 16 && !/[。！？!?]/.test(text);
    const cacheKey = `ja:${jaVoice}:${text}`;
    const cached = ttsMemoryCache.get(cacheKey);
    if (cached) return cached;

    const attempts = [];
    if (jaVoice === 'google-ja') {
      attempts.push({ name: 'google-ja', fn: () => fetchGoogleAudioBuffer(text, 'ja', settings.proxy) });
      attempts.push({ name: 'youdao-ja', fn: () => fetchYoudaoJaAudioBuffer(text, settings.proxy) });
    } else if (jaVoice === 'youdao-ja') {
      attempts.push({ name: 'youdao-ja', fn: () => fetchYoudaoJaAudioBuffer(text, settings.proxy) });
      attempts.push({ name: 'google-ja', fn: () => fetchGoogleAudioBuffer(text, 'ja', settings.proxy) });
    } else {
      // auto: crisp Youdao JA for short words, Google JA directly for full sentences
      if (isShortJa) {
        attempts.push({ name: 'youdao-ja', fn: () => fetchYoudaoJaAudioBuffer(text, settings.proxy) });
        attempts.push({ name: 'google-ja', fn: () => fetchGoogleAudioBuffer(text, 'ja', settings.proxy) });
      } else {
        attempts.push({ name: 'google-ja', fn: () => fetchGoogleAudioBuffer(text, 'ja', settings.proxy) });
        attempts.push({ name: 'youdao-ja', fn: () => fetchYoudaoJaAudioBuffer(text, settings.proxy) });
      }
    }

    let lastErr = null;
    for (const step of attempts) {
      try {
        const buf = await step.fn();
        const result = {
          dataUrl: `data:audio/mpeg;base64,${buf.toString('base64')}`,
          voiceUsed: step.name,
          accent: 'ja',
          lang: 'ja',
        };
        ttsMemoryCache.set(cacheKey, result);
        trimMap(ttsMemoryCache, MAX_TTS_CACHE);
        return result;
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error('All Japanese TTS engines failed');
  }

  const accent = ['us', 'uk', 'au'].includes(options.accent)
    ? options.accent
    : (settings.accent || 'us');
  const voiceEngine = options.voice || settings.voiceEngine || 'auto';
  const isShortWord = /^[A-Za-z][A-Za-z'-]{0,36}$/.test(text);

  const cacheKey = `en:${voiceEngine}:${accent}:${text.toLowerCase()}`;
  const cached = ttsMemoryCache.get(cacheKey);
  if (cached) return cached;

  const googleLocaleMap = { us: 'en-US', uk: 'en-GB', au: 'en-AU' };
  const attempts = [];

  if (voiceEngine === 'google-us') {
    attempts.push({ name: 'google-us', fn: () => fetchGoogleAudioBuffer(text, 'en-US', settings.proxy) });
    if (isShortWord) attempts.push({ name: 'youdao-us', fn: () => fetchYoudaoAudioBuffer(text, 'us', settings.proxy) });
  } else if (voiceEngine === 'google-uk') {
    attempts.push({ name: 'google-uk', fn: () => fetchGoogleAudioBuffer(text, 'en-GB', settings.proxy) });
    if (isShortWord) attempts.push({ name: 'youdao-uk', fn: () => fetchYoudaoAudioBuffer(text, 'uk', settings.proxy) });
  } else if (voiceEngine === 'google-au') {
    attempts.push({ name: 'google-au', fn: () => fetchGoogleAudioBuffer(text, 'en-AU', settings.proxy) });
    attempts.push({ name: 'google-uk', fn: () => fetchGoogleAudioBuffer(text, 'en-GB', settings.proxy) });
  } else if (voiceEngine === 'youdao-uk') {
    if (isShortWord) attempts.push({ name: 'youdao-uk', fn: () => fetchYoudaoAudioBuffer(text, 'uk', settings.proxy) });
    attempts.push({ name: 'google-uk', fn: () => fetchGoogleAudioBuffer(text, 'en-GB', settings.proxy) });
  } else if (voiceEngine === 'youdao-us') {
    if (isShortWord) attempts.push({ name: 'youdao-us', fn: () => fetchYoudaoAudioBuffer(text, 'us', settings.proxy) });
    attempts.push({ name: 'google-us', fn: () => fetchGoogleAudioBuffer(text, 'en-US', settings.proxy) });
  } else {
    // auto: Youdao first for crisp single words (US/UK), Google TTS directly for sentences or AU accent
    if (isShortWord && accent !== 'au') {
      attempts.push({ name: `youdao-${accent}`, fn: () => fetchYoudaoAudioBuffer(text, accent, settings.proxy) });
    }
    const gLoc = googleLocaleMap[accent] || 'en-US';
    attempts.push({ name: `google-${accent}`, fn: () => fetchGoogleAudioBuffer(text, gLoc, settings.proxy) });
    if (isShortWord) {
      attempts.push({ name: 'youdao-us', fn: () => fetchYoudaoAudioBuffer(text, 'us', settings.proxy) });
    }
  }

  let lastErr = null;
  for (const step of attempts) {
    try {
      const buf = await step.fn();
      const result = {
        dataUrl: `data:audio/mpeg;base64,${buf.toString('base64')}`,
        voiceUsed: step.name,
        accent,
        lang: 'en',
      };
      ttsMemoryCache.set(cacheKey, result);
      trimMap(ttsMemoryCache, MAX_TTS_CACHE);
      return result;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('All TTS engines failed');
}

export async function fetchPronunciationDataUrl(rawWord, accent = 'us', overrideSettings) {
  const res = await fetchPronunciationAudio(rawWord, { accent, settings: overrideSettings });
  return res.dataUrl;
}
