import { CORE_VOCAB, isCoreHintWord, normalizeLemma } from './core-vocab.mjs';
import { JA_CORE_VOCAB, isJaCoreHintWord } from './ja-core-vocab.mjs';
import { segmentJapaneseOffline } from './ja-utils.mjs';
import { filterVocabItemsByLang, normalizeVocabKey, normalizeVocabLang } from './store.mjs';

const MASTERY_PRIORITY = Object.freeze({
  new: 0,
  learning: 1,
  mastered: 2,
});

/**
 * Strip fenced code blocks, inline backtick code, URLs, and Windows file paths
 * before scanning prose for vocabulary hits.
 */
export function stripCodeForVocabScan(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]+`/g, ' ')
    .replace(/\bhttps?:\/\/[^\s)>"']+/g, ' ')
    .replace(/\b[A-Za-z]:\\[^\s"'`<>|]+/g, ' ');
}

/**
 * Condense a dictionary meaning string into a short gloss suitable for
 * single-line main-chat inline pills.
 */
export function formatBriefGloss(meaning, maxLen = 16) {
  let s = String(meaning || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  s = s.replace(/^(?:n|v|vt|vi|adj|adv|prep|conj|pron|aux|int|art)\.\s+/i, '').trim();
  s = s.replace(/^(?:(?:名|动|他动|自动|形|副|サ变|五段|一段|接续|助词|连体|连词|代|叹|数|他サ|自サ)[・·/\d一二三四五他自サ动名形副]*)\s+/i, '').trim();
  const firstClause = s.split(/[；;。\n]/)[0].trim();
  if (firstClause.length <= maxLen) return firstClause;
  const noParen = firstClause.replace(/[（(][^）)]*[）)]/g, '').trim();
  if (noParen && noParen.length <= maxLen) return noParen;
  const firstSub = (noParen || firstClause).split(/[，,]/)[0].trim();
  if (firstSub && firstSub.length <= maxLen) return firstSub;
  const base = firstSub || noParen || firstClause;
  return `${base.slice(0, Math.max(4, maxLen - 1))}…`;
}

/**
 * Build fast lookup index + known lemma set from saved vocab items (optionally scoped by lang).
 */
export function buildVocabLookupIndex(items, options = {}) {
  const langFilter = options?.lang === 'en' || options?.lang === 'ja' ? options.lang : '';
  const list = langFilter ? filterVocabItemsByLang(items, langFilter) : Array.isArray(items) ? items : [];
  const index = {};
  const knownLemmas = new Set();
  for (const it of list) {
    const itemLang = normalizeVocabLang(it?.lang, it?.word);
    const key = normalizeVocabKey(it?.word);
    const lemma = normalizeVocabKey(it?.lemma || key);
    const record = {
      word: it.word,
      lang: itemLang,
      lemma,
      mastery: it.mastery || 'new',
      pos: it.pos || '',
      meaning: it.meaning || '',
      usphone: it.usphone || '',
      reading: it.reading || '',
      romaji: it.romaji || '',
      pitchAccent: it.pitchAccent || '',
    };
    if (key) {
      knownLemmas.add(key);
      index[key] = record;
    }
    if (lemma && !index[lemma]) {
      knownLemmas.add(lemma);
      index[lemma] = record;
    }
  }
  return { index, knownLemmas };
}

/**
 * Find saved vocabulary hits in English or Japanese text.
 */
export function findVocabHitsInText(
  text,
  vocabIndex,
  knownLemmas,
  { lang = 'en', tokens = null, limit = Infinity, prioritizeUnmastered = false, stripCode = true } = {}
) {
  if (!vocabIndex || Object.keys(vocabIndex).length === 0) return [];
  const source = stripCode ? stripCodeForVocabScan(text) : String(text || '');
  const hits = new Map();
  let order = 0;

  if (lang === 'ja') {
    const segTokens = Array.isArray(tokens) && tokens.length ? tokens : segmentJapaneseOffline(source);
    for (const tok of segTokens) {
      if (!tok || tok.isCode) continue;
      const w = String(tok.w || '').trim();
      if (!w) continue;
      const key = normalizeVocabKey(w);
      const hit = vocabIndex[key];
      if (hit && !hits.has(hit.word)) {
        hits.set(hit.word, { hit, order });
        order += 1;
      }
    }
    // Also catch multi-token saved Japanese words/phrases via direct substring match
    const uniqueRecords = new Set(Object.values(vocabIndex));
    for (const rec of uniqueRecords) {
      if (!rec?.word || rec.word.length < 2 || hits.has(rec.word)) continue;
      if (source.includes(rec.word)) {
        hits.set(rec.word, { hit: rec, order });
        order += 1;
      }
    }
  } else {
    const re = /\b[A-Za-z][A-Za-z'-]{1,28}\b/g;
    let m;
    while ((m = re.exec(source)) !== null) {
      const raw = m[0].toLowerCase();
      const lemma = normalizeLemma(raw, knownLemmas);
      const hit = vocabIndex[raw] || vocabIndex[lemma];
      if (hit && !hits.has(hit.word)) {
        hits.set(hit.word, { hit, order });
        order += 1;
      }
    }
  }

  const list = [...hits.values()];
  if (prioritizeUnmastered) {
    list.sort((a, b) => {
      const pa = MASTERY_PRIORITY[a.hit.mastery] ?? 0;
      const pb = MASTERY_PRIORITY[b.hit.mastery] ?? 0;
      if (pa !== pb) return pa - pb;
      return a.order - b.order;
    });
  }

  const mapped = list.map((entry) => entry.hit);
  return Number.isFinite(limit) ? mapped.slice(0, Math.max(0, limit)) : mapped;
}

/**
 * Extract top offline CORE_VOCAB / JA_CORE_VOCAB high-value words from a thinking block
 * (excluding code spans, stop words, and words already in the user's vocab book).
 */
export function extractInlineCoreHints(
  text,
  knownLemmas = null,
  { lang = 'en', tokens = null, limit = 4, vocabIndex = null } = {}
) {
  const source = stripCodeForVocabScan(text);
  const found = new Map();
  let order = 0;

  if (lang === 'ja') {
    const segTokens = Array.isArray(tokens) && tokens.length ? tokens : segmentJapaneseOffline(source);
    for (const tok of segTokens) {
      if (!tok || tok.isCode) continue;
      const w = String(tok.w || '').trim();
      if (!w || found.has(w)) continue;
      const key = normalizeVocabKey(w);
      if (vocabIndex && vocabIndex[key]) continue;
      if (isJaCoreHintWord(w)) {
        const entry = JA_CORE_VOCAB[w];
        found.set(w, {
          word: w,
          lemma: w,
          reading: entry.reading || '',
          romaji: entry.romaji || '',
          gloss: entry.gloss || '',
          jlpt: entry.jlpt || '',
          order,
        });
        order += 1;
      }
    }
    const list = [...found.values()];
    const sliced = Number.isFinite(limit) ? list.slice(0, Math.max(0, limit)) : list;
    return sliced.map(({ word, lemma, reading, romaji, gloss, jlpt }) => ({
      word,
      lemma,
      reading,
      romaji,
      gloss,
      jlpt,
    }));
  }

  const re = /\b[A-Za-z][A-Za-z'-]{2,28}\b/g;
  let m;
  while ((m = re.exec(source)) !== null) {
    const raw = m[0].toLowerCase();
    const lemma = normalizeLemma(raw, knownLemmas);
    if (vocabIndex && (vocabIndex[raw] || vocabIndex[lemma])) continue;
    if (found.has(lemma)) continue;
    if (Object.prototype.hasOwnProperty.call(CORE_VOCAB, lemma) && isCoreHintWord(raw)) {
      found.set(lemma, {
        word: lemma,
        lemma,
        gloss: CORE_VOCAB[lemma],
        order,
      });
      order += 1;
    }
  }

  const list = [...found.values()];
  // Prefer substantive words (>= 5 letters) over tiny 3-4 letter words while preserving appearance order
  list.sort((a, b) => {
    const aSubstantive = a.lemma.length >= 5 ? 0 : 1;
    const bSubstantive = b.lemma.length >= 5 ? 0 : 1;
    if (aSubstantive !== bSubstantive) return aSubstantive - bSubstantive;
    return a.order - b.order;
  });

  const sliced = Number.isFinite(limit) ? list.slice(0, Math.max(0, limit)) : list;
  return sliced.map(({ word, lemma, gloss }) => ({ word, lemma, gloss }));
}

/**
 * Extract core-vocab hint lookup map across all thinking blocks (used by Sidecar panel).
 */
export function extractCoreHintsForBlocks(blocks, knownLemmas, options = {}) {
  const lang = options?.lang === 'ja' ? 'ja' : 'en';
  const hints = {};

  if (lang === 'ja') {
    for (const block of Array.isArray(blocks) ? blocks : []) {
      const tokenLists = Array.isArray(block?.jaTokenLists) ? block.jaTokenLists : null;
      if (tokenLists) {
        for (const list of tokenLists) {
          for (const tok of Array.isArray(list) ? list : []) {
            if (!tok || tok.isCode) continue;
            const w = String(tok.w || '').trim();
            if (isJaCoreHintWord(w)) {
              const entry = JA_CORE_VOCAB[w];
              hints[w] = {
                lemma: w,
                reading: entry.reading || '',
                romaji: entry.romaji || '',
                gloss: entry.gloss || '',
                jlpt: entry.jlpt || '',
              };
            }
          }
        }
      } else {
        const source = stripCodeForVocabScan(block?.studyText || block?.thinking || '');
        for (const tok of segmentJapaneseOffline(source)) {
          if (!tok || tok.isCode) continue;
          const w = String(tok.w || '').trim();
          if (isJaCoreHintWord(w)) {
            const entry = JA_CORE_VOCAB[w];
            hints[w] = {
              lemma: w,
              reading: entry.reading || '',
              romaji: entry.romaji || '',
              gloss: entry.gloss || '',
              jlpt: entry.jlpt || '',
            };
          }
        }
      }
    }
    return hints;
  }

  const re = /\b[A-Za-z][A-Za-z'-]{2,28}\b/g;
  for (const block of Array.isArray(blocks) ? blocks : []) {
    const source = stripCodeForVocabScan(block?.thinking || '');
    let m;
    while ((m = re.exec(source)) !== null) {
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
