import { CORE_VOCAB, isCoreHintWord, normalizeLemma } from './core-vocab.mjs';
import { normalizeVocabKey } from './store.mjs';

const MASTERY_PRIORITY = Object.freeze({
  new: 0,
  learning: 1,
  mastered: 2,
});

/**
 * Strip fenced code blocks, inline backtick code, URLs, and Windows file paths
 * before scanning prose for English vocabulary hits.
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
  s = s.replace(/^(?:n|v|vt|vi|adj|adv|prep|conj|pron|aux|int|art)\.\s*/i, '').trim();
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
 * Build fast lowercase lookup index + known lemma set from saved vocab items.
 */
export function buildVocabLookupIndex(items) {
  const index = {};
  const knownLemmas = new Set();
  for (const it of Array.isArray(items) ? items : []) {
    const key = normalizeVocabKey(it?.word);
    const lemma = normalizeVocabKey(it?.lemma || key);
    const record = {
      word: it.word,
      lemma,
      mastery: it.mastery || 'new',
      pos: it.pos || '',
      meaning: it.meaning || '',
      usphone: it.usphone || '',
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
 * Find saved vocabulary hits in English text with inflection normalization.
 */
export function findVocabHitsInText(
  text,
  vocabIndex,
  knownLemmas,
  { limit = Infinity, prioritizeUnmastered = false, stripCode = true } = {}
) {
  if (!vocabIndex || Object.keys(vocabIndex).length === 0) return [];
  const source = stripCode ? stripCodeForVocabScan(text) : String(text || '');
  const hits = new Map();
  const re = /\b[A-Za-z][A-Za-z'-]{1,28}\b/g;
  let order = 0;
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
 * Extract top offline CORE_VOCAB high-value words from a thinking block
 * (excluding code spans, stop words, and words already in the user's vocab book).
 */
export function extractInlineCoreHints(
  text,
  knownLemmas = null,
  { limit = 4, vocabIndex = null } = {}
) {
  const source = stripCodeForVocabScan(text);
  const found = new Map();
  const re = /\b[A-Za-z][A-Za-z'-]{2,28}\b/g;
  let order = 0;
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
export function extractCoreHintsForBlocks(blocks, knownLemmas) {
  const hints = {};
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
