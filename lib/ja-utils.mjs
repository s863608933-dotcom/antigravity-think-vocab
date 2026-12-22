import { createHash } from 'node:crypto';
import {
  getJaShortOfflineGloss,
  hasJaOfflineLexiconEntry,
  JA_CORE_VOCAB,
} from './ja-core-vocab.mjs';
import { smartFetch } from './proxy-fetch.mjs';
import {
  getSettings,
  loadFuriganaCache,
  loadJaGlossCache,
  setCachedFurigana,
  setCachedJaGlosses,
} from './store.mjs';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const HIRAGANA_RE = /[\u3040-\u309f]/;
const KATAKANA_RE = /[\u30a0-\u30ff\uff66-\uff9f]/;
const PURE_KATAKANA_WORD_RE = /^[\u30a1-\u30fa\u30fc\u30fd\u30fe]+$/;
const PURE_HIRAGANA_RE = /^[\u3040-\u309fー]+$/;
const KANJI_RE = /[\u4e00-\u9fff\u3400-\u4dbf]/;
const JAPANESE_WORD_CHAR_RE = /[\u3040-\u309f\u30a0-\u30ff\u4e00-\u9fff\u3400-\u4dbfー々]/;

let jaSegmenter = null;
function getJaSegmenter() {
  if (!jaSegmenter && typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    jaSegmenter = new Intl.Segmenter('ja', { granularity: 'word' });
  }
  return jaSegmenter;
}

export function hasJapaneseKana(text) {
  const s = String(text || '');
  return HIRAGANA_RE.test(s) || KATAKANA_RE.test(s);
}

export function hasKanji(text) {
  return KANJI_RE.test(String(text || ''));
}

export function isJapaneseWordChar(text) {
  return JAPANESE_WORD_CHAR_RE.test(String(text || ''));
}

/**
 * Detect predominant prose language ('ja' | 'zh' | 'en' | 'other') while ignoring code spans and URLs.
 */
export function detectTextLang(rawText) {
  const cleaned = String(rawText || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]+`/g, ' ')
    .replace(/\bhttps?:\/\/[^\s)>"']+/g, ' ')
    .replace(/\b[A-Za-z]:\\[^\s"'`<>|]+/g, ' ')
    .trim();
  if (!cleaned) return 'other';

  const hira = (cleaned.match(/[\u3040-\u309f]/g) || []).length;
  const kata = (cleaned.match(/[\u30a0-\u30ff]/g) || []).length;
  const han = (cleaned.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) || []).length;
  const latin = (cleaned.match(/[A-Za-z]/g) || []).length;
  const kana = hira + kata;

  // Japanese almost always contains Hiragana/Katakana; Chinese almost never does
  if (kana >= 2 && kana + han >= latin * 0.4) return 'ja';
  if (kana >= 1 && latin === 0) return 'ja';
  if (kana >= 1 && kana + han >= latin) return 'ja';

  if (latin === 0 && han > 0) return 'zh';
  if (han >= 6 && han * 2.5 >= latin) return 'zh';
  if (latin > 0) return 'en';
  return 'other';
}

export function katakanaToHiragana(str) {
  return String(str || '').replace(/[\u30a1-\u30f6]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x60)
  );
}

export function hiraganaToKatakana(str) {
  return String(str || '').replace(/[\u3041-\u3096]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) + 0x60)
  );
}

// ---------------------------------------------------------------------------
// Kana -> Hepburn Romaji & Tolerant Romaji -> Hiragana
// ---------------------------------------------------------------------------

const KANA_DIGRAPHS = Object.freeze({
  きゃ: 'kya', きゅ: 'kyu', きょ: 'kyo',
  ぎゃ: 'gya', ぎゅ: 'gyu', ぎょ: 'gyo',
  しゃ: 'sha', しゅ: 'shu', しょ: 'sho', しぇ: 'she',
  じゃ: 'ja', じゅ: 'ju', じょ: 'jo', じぇ: 'je',
  ちゃ: 'cha', ちゅ: 'chu', ちょ: 'cho', ちぇ: 'che',
  ぢゃ: 'ja', ぢゅ: 'ju', ぢょ: 'jo',
  にゃ: 'nya', にゅ: 'nyu', にょ: 'nyo',
  ひゃ: 'hya', ひゅ: 'hyu', ひょ: 'hyo',
  びゃ: 'bya', びゅ: 'byu', びょ: 'byo',
  ぴゃ: 'pya', ぴゅ: 'pyu', ぴょ: 'pyo',
  みゃ: 'mya', みゅ: 'myu', みょ: 'myo',
  りゃ: 'rya', りゅ: 'ryu', りょ: 'ryo',
  ふぁ: 'fa', ふぃ: 'fi', ふぇ: 'fe', ふぉ: 'fo',
  てぃ: 'ti', でぃ: 'di', とぅ: 'tu', どぅ: 'du',
  うぃ: 'wi', うぇ: 'we', うぉ: 'wo',
  ゔぁ: 'va', ゔぃ: 'vi', ゔぇ: 've', ゔぉ: 'vo',
  ちぃ: 'chi', つぁ: 'tsa', つぃ: 'tsi', つぇ: 'tse', つぉ: 'tso',
});

const KANA_MONOGRAPHS = Object.freeze({
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o',
  か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko',
  が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go',
  さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so',
  ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo',
  た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to',
  だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do',
  な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no',
  は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho',
  ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo',
  ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po',
  ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo',
  や: 'ya', ゆ: 'yu', よ: 'yo',
  ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro',
  わ: 'wa', ゐ: 'i', ゑ: 'e', を: 'o', ん: 'n',
  ゔ: 'vu',
  ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o',
  ゃ: 'ya', ゅ: 'yu', ょ: 'yo',
});

export function kanaToRomaji(rawKana) {
  const hira = katakanaToHiragana(String(rawKana || '').trim());
  if (!hira) return '';
  let out = '';
  for (let i = 0; i < hira.length; i += 1) {
    const ch = hira[i];
    if (ch === 'っ') {
      const nextPair = hira.slice(i + 1, i + 3);
      const nextRomaji = KANA_DIGRAPHS[nextPair] || KANA_MONOGRAPHS[hira[i + 1]] || '';
      if (nextRomaji) {
        out += nextRomaji.startsWith('ch') ? 't' : nextRomaji[0];
      }
      continue;
    }
    if (ch === 'ー') {
      const lastVowel = /[aeiou]$/.exec(out)?.[0] || '';
      if (lastVowel) out += lastVowel;
      continue;
    }
    const pair = hira.slice(i, i + 2);
    if (Object.prototype.hasOwnProperty.call(KANA_DIGRAPHS, pair)) {
      out += KANA_DIGRAPHS[pair];
      i += 1;
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(KANA_MONOGRAPHS, ch)) {
      out += KANA_MONOGRAPHS[ch];
      continue;
    }
    out += ch;
  }
  return out;
}

const ROMAJI_TO_HIRA = Object.freeze({
  // 3-letter & special Hepburn/Kunrei/Wapuro variants
  ltsu: 'っ', xtsu: 'っ',
  kya: 'きゃ', kyu: 'きゅ', kyo: 'きょ',
  gya: 'ぎゃ', gyu: 'ぎゅ', gyo: 'ぎょ',
  sha: 'しゃ', shu: 'しゅ', sho: 'しょ', she: 'しぇ',
  sya: 'しゃ', syu: 'しゅ', syo: 'しょ', sye: 'しぇ',
  jya: 'じゃ', jyu: 'じゅ', jyo: 'じょ', jye: 'じぇ',
  zya: 'じゃ', zyu: 'じゅ', zyo: 'じょ', zye: 'じぇ',
  cha: 'ちゃ', chu: 'ちゅ', cho: 'ちょ', che: 'ちぇ',
  tya: 'ちゃ', tyu: 'ちゅ', tyo: 'ちょ', tye: 'ちぇ',
  cya: 'ちゃ', cyu: 'ちゅ', cyo: 'ちょ', cye: 'ちぇ',
  dya: 'ぢゃ', dyu: 'ぢゅ', dyo: 'ぢょ',
  nya: 'にゃ', nyu: 'にゅ', nyo: 'にょ',
  hya: 'ひゃ', hyu: 'ひゅ', hyo: 'ひょ',
  bya: 'びゃ', byu: 'びゅ', byo: 'びょ',
  pya: 'ぴゃ', pyu: 'ぴゅ', pyo: 'ぴょ',
  mya: 'みゃ', myu: 'みゅ', myo: 'みょ',
  rya: 'りゃ', ryu: 'りゅ', ryo: 'りょ',
  shi: 'し', chi: 'ち', tsu: 'つ', dzu: 'づ',
  thi: 'てぃ', dhi: 'でぃ',
  // 2-letter
  ka: 'か', ki: 'き', ku: 'く', ke: 'け', ko: 'こ',
  ga: 'が', gi: 'ぎ', gu: 'ぐ', ge: 'げ', go: 'ご',
  sa: 'さ', si: 'し', su: 'す', se: 'せ', so: 'そ',
  za: 'ざ', zi: 'じ', zu: 'ず', ze: 'ぜ', zo: 'ぞ',
  ja: 'じゃ', ji: 'じ', ju: 'じゅ', je: 'じぇ', jo: 'じょ',
  ta: 'た', ti: 'ち', tu: 'つ', te: 'て', to: 'と',
  da: 'だ', di: 'ぢ', du: 'づ', de: 'で', do: 'ど',
  na: 'な', ni: 'に', nu: 'ぬ', ne: 'ね', no: 'の',
  ha: 'は', hi: 'ひ', hu: 'ふ', fu: 'ふ', he: 'へ', ho: 'ほ',
  ba: 'ば', bi: 'び', bu: 'ぶ', be: 'べ', bo: 'ぼ',
  pa: 'ぱ', pi: 'ぴ', pu: 'ぷ', pe: 'ぺ', po: 'ぽ',
  ma: 'ま', mi: 'み', mu: 'む', me: 'め', mo: 'も',
  ya: 'や', yu: 'ゆ', yo: 'よ',
  ra: 'ら', ri: 'り', ru: 'る', re: 'れ', ro: 'ろ',
  wa: 'わ', wi: 'うぃ', we: 'うぇ', wo: 'を',
  fa: 'ふぁ', fi: 'ふぃ', fe: 'ふぇ', fo: 'ふぉ',
  va: 'ゔぁ', vi: 'ゔぃ', vu: 'ゔ', ve: 'ゔぇ', vo: 'ゔぉ',
  nn: 'ん', "n'": 'ん',
  // 1-letter vowels
  a: 'あ', i: 'い', u: 'う', e: 'え', o: 'お',
});

export function normalizeRomajiAscii(raw) {
  return String(raw || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/ā/g, 'aa')
    .replace(/ī/g, 'ii')
    .replace(/ū/g, 'uu')
    .replace(/ē/g, 'ee')
    .replace(/ō/g, 'ou')
    .replace(/['’\-_\s]/g, '');
}

export function romajiToHiragana(rawRomaji) {
  const s = normalizeRomajiAscii(rawRomaji);
  if (!s) return '';
  let out = '';
  let i = 0;
  while (i < s.length) {
    // Handle 'tch' -> っち
    if (s.slice(i, i + 3) === 'tch') {
      out += 'っ';
      i += 1;
      continue;
    }
    // Handle double consonant (except 'nn') -> っ
    if (
      i + 1 < s.length &&
      s[i] === s[i + 1] &&
      /[bcdfghjklmpqrstvwxz]/.test(s[i]) &&
      s[i] !== 'n'
    ) {
      out += 'っ';
      i += 1;
      continue;
    }
    let matched = false;
    for (const len of [4, 3, 2, 1]) {
      const sub = s.slice(i, i + len);
      if (sub.length === len && Object.prototype.hasOwnProperty.call(ROMAJI_TO_HIRA, sub)) {
        out += ROMAJI_TO_HIRA[sub];
        i += len;
        matched = true;
        break;
      }
    }
    if (matched) continue;
    // Standalone 'n' before consonant (other than y) or end of string -> ん
    if (s[i] === 'n') {
      const next = s[i + 1] || '';
      if (!next || !/[aeiouy]/.test(next)) {
        out += 'ん';
        i += 1;
        continue;
      }
    }
    out += s[i];
    i += 1;
  }
  return out;
}

/**
 * Normalize Hiragana for forgiving dictation comparison (handles chouonpu ー & o-row long vowel variants).
 */
function normalizeKanaForCompare(raw) {
  const hira = katakanaToHiragana(String(raw || '').normalize('NFKC').trim().replace(/\s+/g, ''));
  let expanded = '';
  for (let i = 0; i < hira.length; i += 1) {
    const ch = hira[i];
    if (ch === 'ー') {
      const prev = expanded[expanded.length - 1] || '';
      const prevRom = KANA_MONOGRAPHS[prev] || '';
      const v = prevRom[prevRom.length - 1] || '';
      if (v === 'a') expanded += 'あ';
      else if (v === 'i') expanded += 'い';
      else if (v === 'u') expanded += 'う';
      else if (v === 'e') expanded += 'え';
      else if (v === 'o') expanded += 'う';
      else expanded += 'ー';
    } else {
      expanded += ch;
    }
  }
  // Treat ぢ/じ and づ/ず equivalently for dictation tolerance
  return expanded.replace(/ぢ/g, 'じ').replace(/づ/g, 'ず');
}

function collapseRomajiLongVowels(raw) {
  return normalizeRomajiAscii(raw)
    .replace(/ou/g, 'o')
    .replace(/oo/g, 'o')
    .replace(/uu/g, 'u')
    .replace(/ee/g, 'e')
    .replace(/ei/g, 'e')
    .replace(/aa/g, 'a')
    .replace(/ii/g, 'i')
    .replace(/tch/g, 'ch')
    .replace(/cch/g, 'ch');
}

/**
 * Forgiving Japanese dictation check: accepts Kanji/surface word, Hiragana, Katakana, or Romaji.
 */
export function isJapaneseDictationMatch(userInput, item) {
  const raw = String(userInput || '').normalize('NFKC').trim();
  if (!raw || !item) return false;

  const word = String(item.word || '').normalize('NFKC').trim();
  const reading = String(item.reading || '').normalize('NFKC').trim();
  const romaji = String(item.romaji || '').normalize('NFKC').trim();

  // 1. Direct match against word (Kanji / Katakana / Hiragana)
  if (word && raw.toLowerCase() === word.toLowerCase()) return true;

  // 2. Kana match (Hiragana or Katakana)
  const targetKanas = new Set();
  if (reading) targetKanas.add(normalizeKanaForCompare(reading));
  if (word && !hasKanji(word)) targetKanas.add(normalizeKanaForCompare(word));

  const userKana = normalizeKanaForCompare(raw);
  if (userKana && targetKanas.has(userKana)) return true;

  // 3. Pure Latin input -> Romaji matching & Romaji->Hiragana matching
  if (/^[A-Za-zāīūēōĀĪŪĒŌ'\-\s]+$/.test(raw)) {
    const userFromRomaji = normalizeKanaForCompare(romajiToHiragana(raw));
    if (userFromRomaji && targetKanas.has(userFromRomaji)) return true;

    const userRomStrict = normalizeRomajiAscii(raw);
    const userRomLoose = collapseRomajiLongVowels(raw);
    const romajiTargets = [
      romaji,
      reading ? kanaToRomaji(reading) : '',
      !hasKanji(word) ? kanaToRomaji(word) : '',
    ].filter(Boolean);

    for (const rt of romajiTargets) {
      if (userRomStrict && userRomStrict === normalizeRomajiAscii(rt)) return true;
      if (userRomLoose && userRomLoose.length >= 2 && userRomLoose === collapseRomajiLongVowels(rt)) {
        return true;
      }
    }
  }

  return false;
}

// ---------------------------------------------------------------------------
// Okurigana-Aware Ruby Segmenter
// ---------------------------------------------------------------------------

/**
 * Split a Japanese surface token + reading into ruby segments so Hiragana okurigana
 * stays outside <ruby> tags (e.g. 調べる + しらべる -> [{text:'調', rt:'しら'}, {text:'べる'}]).
 */
export function splitRubySegments(surface, reading) {
  const s = String(surface || '');
  const rRaw = katakanaToHiragana(String(reading || '').trim());
  if (!s) return [];
  if (!rRaw || !hasKanji(s)) {
    return [{ text: s }];
  }

  // Convert any rare Youdao long-vowel dash in Hiragana readings cleanly
  let r = rRaw;
  if (r.includes('ー')) {
    r = normalizeKanaForCompare(r);
  }

  const sHira = katakanaToHiragana(s);
  let prefixLen = 0;
  while (
    prefixLen < s.length - 1 &&
    prefixLen < r.length - 1 &&
    !KANJI_RE.test(s[prefixLen]) &&
    sHira[prefixLen] === r[prefixLen]
  ) {
    prefixLen += 1;
  }

  let suffixLen = 0;
  while (
    suffixLen < s.length - prefixLen - 1 &&
    suffixLen < r.length - prefixLen - 1 &&
    !KANJI_RE.test(s[s.length - 1 - suffixLen]) &&
    sHira[s.length - 1 - suffixLen] === r[r.length - 1 - suffixLen]
  ) {
    suffixLen += 1;
  }

  const prefix = s.slice(0, prefixLen);
  const stem = s.slice(prefixLen, s.length - suffixLen);
  const suffix = suffixLen > 0 ? s.slice(s.length - suffixLen) : '';
  const stemReading = r.slice(prefixLen, r.length - suffixLen);

  if (!stem || !stemReading || stem === stemReading) {
    return [{ text: s }];
  }

  const segs = [];
  if (prefix) segs.push({ text: prefix });
  segs.push({ text: stem, rt: stemReading });
  if (suffix) segs.push({ text: suffix });
  return segs;
}

// ---------------------------------------------------------------------------
// Zero-Dependency Japanese Paragraph Furigana & Tokenization Pipeline
// ---------------------------------------------------------------------------

function hashFuriganaKey(text) {
  return createHash('sha256').update(`ja-furi-v1\n${text}`).digest('hex').slice(0, 24);
}

/**
 * Split paragraph into prose & code/URL segments so inline code stays untouched.
 */
function splitProseAndCode(text) {
  const out = [];
  const re = /(`[^`\n]+`|\bhttps?:\/\/[^\s)>"']+|\b[A-Za-z]:\\[^\s"'`<>|]+)/g;
  let last = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) {
      out.push({ isCode: false, text: text.slice(last, m.index) });
    }
    out.push({ isCode: true, text: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) {
    out.push({ isCode: false, text: text.slice(last) });
  }
  return out;
}

function mergeFragmentedKatakanaTokens(tokens) {
  const out = [];
  for (const tok of tokens) {
    if (
      out.length > 0 &&
      tok &&
      !tok.isCode &&
      PURE_KATAKANA_WORD_RE.test(tok.w)
    ) {
      const prev = out[out.length - 1];
      if (
        prev &&
        !prev.isCode &&
        PURE_KATAKANA_WORD_RE.test(prev.w) &&
        prev.w.length + tok.w.length <= 20 &&
        !(hasJaOfflineLexiconEntry(prev.w) && hasJaOfflineLexiconEntry(tok.w))
      ) {
        prev.w += tok.w;
        prev.wordLike = true;
        delete prev.r;
        continue;
      }
    }
    out.push({ ...tok });
  }
  return out;
}

export function segmentJapaneseOffline(text) {
  const segs = splitProseAndCode(String(text || ''));
  const tokens = [];
  const segmenter = getJaSegmenter();

  for (const seg of segs) {
    if (seg.isCode) {
      tokens.push({ w: seg.text, isCode: true });
      continue;
    }
    if (segmenter) {
      for (const piece of segmenter.segment(seg.text)) {
        const w = piece.segment;
        if (!w) continue;
        const offline = hasKanji(w) ? JA_CORE_VOCAB[w] : null;
        const tok = { w };
        if (offline?.reading) tok.r = offline.reading;
        if (piece.isWordLike && isJapaneseWordChar(w)) tok.wordLike = true;
        tokens.push(tok);
      }
    } else {
      // Fallback regex if Intl.Segmenter unavailable
      const parts = seg.text.split(/([\u3040-\u309f\u30a0-\u30ff\u4e00-\u9fffー々]+)/g);
      for (const w of parts) {
        if (!w) continue;
        const offline = hasKanji(w) ? JA_CORE_VOCAB[w] : null;
        const tok = { w };
        if (offline?.reading) tok.r = offline.reading;
        if (isJapaneseWordChar(w)) tok.wordLike = true;
        tokens.push(tok);
      }
    }
  }
  return mergeFragmentedKatakanaTokens(tokens);
}

function splitLongProseForYoudao(prose, maxChars = 340) {
  if (prose.length <= maxChars) return [prose];
  const sentences = prose.split(/(?<=[。！？!?\n])/);
  const chunks = [];
  let buf = '';
  for (const s of sentences) {
    if (!s) continue;
    if (buf && buf.length + s.length > maxChars) {
      chunks.push(buf);
      buf = s;
    } else if (s.length > maxChars) {
      if (buf) {
        chunks.push(buf);
        buf = '';
      }
      for (let i = 0; i < s.length; i += maxChars) {
        chunks.push(s.slice(i, i + maxChars));
      }
    } else {
      buf += s;
    }
  }
  if (buf) chunks.push(buf);
  return chunks;
}

async function fetchYoudaoJaTokens(proseChunk, { timeoutMs = 4000, proxy }) {
  const url =
    'https://dict.youdao.com/jsonapi_s?doctype=json&jsonversion=4&le=ja&q=' +
    encodeURIComponent(proseChunk);
  const res = await smartFetch(
    url,
    { method: 'GET', headers: { 'User-Agent': UA } },
    { timeoutMs, proxy }
  );
  if (!res.ok) throw new Error(`Youdao JA furigana HTTP ${res.status}`);
  const data = res.json();

  // Multi-word sentence response: fanyi.jaTransPjm
  const pjmList = data?.fanyi?.jaTransPjm;
  if (Array.isArray(pjmList) && pjmList.length > 0) {
    return pjmList
      .map((item) => {
        const w = String(item?.word || '');
        if (!w) return null;
        const tok = { w };
        const reading = String(item?.pjm || '').trim();
        if (reading && hasKanji(w)) tok.r = katakanaToHiragana(reading);
        if (isJapaneseWordChar(w)) tok.wordLike = true;
        return tok;
      })
      .filter(Boolean);
  }

  // Single-word dictionary response: newjc.word.head
  const head = data?.newjc?.word?.head;
  if (head?.pjm) {
    const reading = katakanaToHiragana(String(head.pjm).trim());
    const tok = { w: proseChunk };
    if (reading && hasKanji(proseChunk)) tok.r = reading;
    if (isJapaneseWordChar(proseChunk)) tok.wordLike = true;
    return [tok];
  }

  return null;
}

/**
 * Re-stitch masked `⟦0⟧` placeholders back into original code/URL tokens.
 */
function restoreCodeTokensInJaList(rawTokens, stashedCode) {
  if (!stashedCode.length) return rawTokens;
  const out = [];
  for (let i = 0; i < rawTokens.length; i += 1) {
    const cur = rawTokens[i];
    // Case 1: whole placeholder inside a single token (e.g. "⟦0⟧" or "foo⟦0⟧bar")
    if (cur.w.includes('⟦') && /⟦\s*\d+\s*⟧/.test(cur.w)) {
      const parts = cur.w.split(/(⟦\s*\d+\s*⟧)/g);
      for (const p of parts) {
        if (!p) continue;
        const m = /^⟦\s*(\d+)\s*⟧$/.exec(p);
        if (m) {
          const idx = Number(m[1]);
          if (idx >= 0 && idx < stashedCode.length) {
            out.push({ w: stashedCode[idx], isCode: true });
            continue;
          }
        }
        out.push({ w: p, ...(isJapaneseWordChar(p) ? { wordLike: true } : {}) });
      }
      continue;
    }

    // Case 2: Youdao split "⟦", "0", "⟧" into 3 consecutive tokens
    if (
      cur.w.trim() === '⟦' &&
      i + 2 < rawTokens.length &&
      /^\d+$/.test(rawTokens[i + 1].w.trim()) &&
      rawTokens[i + 2].w.trim() === '⟧'
    ) {
      const idx = Number(rawTokens[i + 1].w.trim());
      if (idx >= 0 && idx < stashedCode.length) {
        out.push({ w: stashedCode[idx], isCode: true });
        i += 2;
        continue;
      }
    }

    out.push(cur);
  }
  return out;
}

async function annotateSingleJapaneseParagraph(text, { timeoutMs, proxy }) {
  const segs = splitProseAndCode(text);
  const stashedCode = [];
  let masked = '';
  for (const seg of segs) {
    if (seg.isCode) {
      const idx = stashedCode.length;
      stashedCode.push(seg.text);
      masked += `⟦${idx}⟧`;
    } else {
      masked += seg.text;
    }
  }

  // If no Kanji at all, offline Intl.Segmenter is already 100% lossless & instant!
  if (!hasKanji(masked)) {
    return segmentJapaneseOffline(text);
  }

  const chunks = splitLongProseForYoudao(masked, 340);
  const combined = [];
  for (const chunk of chunks) {
    const trimmed = chunk.trim();
    if (!trimmed) {
      combined.push({ w: chunk });
      continue;
    }
    const toks = await fetchYoudaoJaTokens(chunk, { timeoutMs, proxy });
    if (!toks || toks.length === 0) {
      throw new Error('Empty furigana token list');
    }
    combined.push(...toks);
  }
  return restoreCodeTokensInJaList(combined, stashedCode);
}

/**
 * Annotate an array of Japanese paragraphs with morphological word tokens + Hiragana Furigana.
 * Uses persistent disk cache -> Youdao jaTransPjm (bounded concurrency) -> Intl.Segmenter offline fallback.
 */
export async function annotateJapaneseParagraphs(paragraphs, options = {}) {
  const settings = options.settings || getSettings();
  const timeoutMs = options.timeoutMs || 4200;
  const offlineOnly = Boolean(options.offlineOnly);
  const forceRefresh = Boolean(options.forceRefresh);

  const list = Array.isArray(paragraphs) ? paragraphs : [];
  const cache = loadFuriganaCache();
  const results = new Array(list.length).fill(null);
  const pending = [];
  let cacheHits = 0;

  for (let i = 0; i < list.length; i += 1) {
    const p = String(list[i] || '').trim();
    if (!p || /^```[\s\S]*```$/.test(p)) {
      results[i] = [];
      continue;
    }
    if (!hasKanji(p)) {
      results[i] = segmentJapaneseOffline(p);
      continue;
    }
    const key = hashFuriganaKey(p);
    const hit = !forceRefresh ? cache.entries[key]?.tokens : null;
    if (Array.isArray(hit) && hit.length > 0) {
      results[i] = hit;
      cacheHits += 1;
    } else {
      pending.push({ index: i, text: p, key });
    }
  }

  let engine = 'cache';
  let onlineOkCount = 0;

  if (pending.length === 0) {
    engine = 'cache';
  } else if (offlineOnly) {
    for (const item of pending) {
      results[item.index] = segmentJapaneseOffline(item.text);
    }
    engine = 'offline';
  } else {
    const toSave = [];
    const CONCURRENCY = 3;
    let cursor = 0;

    const worker = async () => {
      while (cursor < pending.length) {
        const item = pending[cursor];
        cursor += 1;
        try {
          const tokens = await annotateSingleJapaneseParagraph(item.text, {
            timeoutMs,
            proxy: settings.proxy,
          });
          results[item.index] = tokens;
          toSave.push([item.key, tokens]);
          onlineOkCount += 1;
        } catch {
          results[item.index] = segmentJapaneseOffline(item.text);
        }
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(CONCURRENCY, pending.length) }, () => worker())
    );

    if (toSave.length > 0) {
      setCachedFurigana(toSave);
    }
    engine = onlineOkCount > 0 ? 'youdao-pjm' : 'offline';
  }

  let finalTokenLists = results;
  let glossMeta = null;
  if (options.includeGloss) {
    glossMeta = await enrichJapaneseTokensWithGloss(results, {
      vocabIndex: options.vocabIndex || null,
      targetLang: options.targetLang || 'zh-CN',
      settings,
      timeoutMs: options.glossTimeoutMs || Math.min(2600, timeoutMs),
      offlineOnly,
      forceRefresh,
    });
    finalTokenLists = glossMeta.tokenLists;
  }

  return {
    tokenLists: finalTokenLists,
    cacheHits,
    annotatedCount: onlineOkCount,
    engine,
    ...(glossMeta
      ? {
          glossCount: glossMeta.glossCount,
          glossCacheHits: glossMeta.cacheHits,
          glossOnlineCount: glossMeta.onlineCount,
        }
      : {}),
  };
}

// ---------------------------------------------------------------------------
// 1-to-1 Japanese Word-by-Word Gloss Pipeline (Lexicon + Disk Cache + Batch)
// ---------------------------------------------------------------------------

const JA_GLOSS_SKIP_WORDS = new Set([
  // Particles & conjunction glue
  'の', 'を', 'に', 'は', 'が', 'で', 'と', 'も', 'へ', 'から', 'まで', 'より', 'や', 'か',
  'ね', 'よ', 'な', 'わ', 'ぞ', 'さ', 'ば', 'て', 'し', 'た', 'だ', 'ノ',
  // Auxiliaries, copula & basic inflection fragments
  'です', 'ます', 'まし', 'ました', 'ません', 'でした', 'でしょう', 'である', 'でし',
  'ない', 'なく', 'なかっ', 'ず', 'ぬ',
  'する', 'して', 'した', 'され', 'される', 'さ', 'れ', 'れる', 'られる', 'せ', 'せる', 'させる', 'しっ',
  'ある', 'あり', 'あっ', 'いる', 'い', 'いっ', 'おり', 'おる',
  'なる', 'なり', 'なっ', 'おく', 'おけ', 'くる', 'き', 'みる', 'み',
  // Ultra-common functional words that clutter word-by-word reading
  'こと', 'もの', 'よう', 'とき', 'ところ', 'ほど', 'だけ', 'しか', 'ばかり', 'など',
  'ので', 'のに', 'けれど', 'けれども', 'ながら', 'つつ', 'まま', 'わけ', 'つもり',
  'これ', 'それ', 'あれ', 'どれ', 'ここ', 'そこ', 'あそこ', 'どこ',
  'この', 'その', 'あの', 'どの', 'こう', 'そう', 'ああ', 'どう',
]);

const PRODUCTIVE_KANJI_SUFFIXES = new Set(['的', '化', '性', '用', '済', '済み', '向け']);
const TE_IDIOM_STEMS = new Set(['介し', '対し', '関し', 'つい', 'よっ', '伴っ', '基づい', '従っ']);

const TARGET_LANG_NAMES = Object.freeze({
  'zh-CN': '简体中文',
  'zh-TW': '繁體中文',
  ko: '한국어',
  es: 'Español',
  fr: 'Français',
  en: 'English',
});

/**
 * Cleanly merge known compounds (e.g. 一時+停止 -> 一時停止, 出版+用 -> 出版用, 介し+て -> 介して)
 * while preserving combined Furigana readings so word-by-word glosses match natural lexical units.
 */
export function mergeJapaneseTokensForGloss(tokens, vocabIndex = null) {
  const list = Array.isArray(tokens) ? tokens : [];
  const out = [];
  let i = 0;

  const combineReading = (a, b) => {
    const ra = a.r || (!hasKanji(a.w) && hasJapaneseKana(a.w) ? katakanaToHiragana(a.w) : '');
    const rb = b.r || (!hasKanji(b.w) && hasJapaneseKana(b.w) ? katakanaToHiragana(b.w) : '');
    return ra && rb ? `${ra}${rb}` : '';
  };

  while (i < list.length) {
    const cur = list[i];
    if (!cur || !cur.w) {
      i += 1;
      continue;
    }
    if (cur.isCode) {
      out.push({ ...cur });
      i += 1;
      continue;
    }

    const next = i + 1 < list.length ? list[i + 1] : null;
    if (next && next.w && !next.isCode && !/^\s+$/.test(cur.w) && !/^\s+$/.test(next.w)) {
      const pair = `${cur.w}${next.w}`;
      const pairLower = pair.toLowerCase();
      const inVocab = Boolean(vocabIndex && vocabIndex[pairLower]);
      const inLexicon = hasJaOfflineLexiconEntry(pair);
      const isProductiveSuffix =
        hasKanji(cur.w) &&
        cur.w.length <= 6 &&
        PRODUCTIVE_KANJI_SUFFIXES.has(next.w);
      const isTeIdiom = next.w === 'て' && TE_IDIOM_STEMS.has(cur.w);

      if (inVocab || inLexicon || isProductiveSuffix || isTeIdiom) {
        const merged = {
          w: pair,
          wordLike: true,
        };
        const r =
          (inLexicon && JA_CORE_VOCAB[pair]?.reading) ||
          combineReading(cur, next);
        if (r && hasKanji(pair)) merged.r = r;
        out.push(merged);
        i += 2;
        continue;
      }
    }

    out.push({ ...cur });
    i += 1;
  }

  return out;
}

/**
 * Decide whether a Japanese token should receive a 1-to-1 inline translation gloss.
 */
export function shouldGlossJaToken(tok) {
  if (!tok || tok.isCode || !tok.wordLike) return false;
  const w = String(tok.w || '').trim();
  if (!w) return false;
  if (!isJapaneseWordChar(w)) return false;
  if (JA_GLOSS_SKIP_WORDS.has(w)) return false;
  // Never gloss single Hiragana characters (particles/inflection fragments)
  if (w.length === 1 && PURE_HIRAGANA_RE.test(w)) return false;
  // Never gloss 1-char pure Katakana fragment
  if (w.length === 1 && KATAKANA_RE.test(w)) return false;
  return true;
}

/**
 * Sanitize and shorten a dictionary or MT word gloss into a crisp 1-sense inline tag.
 */
export function formatConciseWordGloss(rawGloss, { maxLen = 8, targetLang = 'zh-CN' } = {}) {
  let s = String(rawGloss || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  s = s.replace(/^(?:n|v|vt|vi|adj|adv|prep|conj|pron|aux|int|art)\.\s+/i, '').trim();
  s = s.replace(/^(?:(?:名|动|他动|自动|形|副|サ变|五段|一段|接续|助词|连体|连词|代|叹|数|他サ|自サ)[・·/\d一二三四五他自サ动名形副]*)\s+/i, '').trim();
  s = s.replace(/^[「『"“'‘（(\[]+|[」』"”'’）)\]。．.!！?？]+$/g, '').trim();
  s = s.replace(/[（(][^）)]*[）)]/g, '').trim();
  const first = s.split(/[；;。，,/\n]/)[0].trim();
  const out = first || s;
  if (!out) return '';
  // Reject untranslated echo containing Japanese Kana when translating to a non-Japanese language
  if (targetLang !== 'ja' && hasJapaneseKana(out)) return '';
  return out.length <= maxLen ? out : out.slice(0, maxLen);
}

async function fetchGoogleMultiQGlosses(endpoint, words, { targetLang = 'zh-CN', timeoutMs = 2200, proxy }) {
  const params = new URLSearchParams();
  for (const w of words) params.append('q', w);
  const res = await smartFetch(
    `${endpoint}?client=dict-chrome-ex&sl=ja&tl=${encodeURIComponent(targetLang)}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'User-Agent': UA,
      },
      body: params.toString(),
    },
    { timeoutMs, proxy }
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = res.json();
  if (words.length === 1) {
    if (typeof data === 'string') return [data];
    if (Array.isArray(data) && typeof data[0] === 'string') return [data[0]];
    if (Array.isArray(data?.[0]) && typeof data[0][0] === 'string') return [data[0][0]];
  }
  if (Array.isArray(data) && data.length === words.length) {
    return data.map((row) =>
      typeof row === 'string' ? row : Array.isArray(row) ? String(row[0] || '') : String(row || '')
    );
  }
  throw new Error('Google multi-q gloss count mismatch');
}

async function fetchGoogleGtxBatchGlosses(words, { targetLang = 'zh-CN', timeoutMs = 2200, proxy }) {
  const url =
    `https://translate.googleapis.com/translate_a/single?client=gtx&sl=ja&tl=${encodeURIComponent(targetLang)}&dt=t&q=` +
    encodeURIComponent(words.join('\n'));
  const res = await smartFetch(
    url,
    { method: 'GET', headers: { 'User-Agent': UA } },
    { timeoutMs, proxy }
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = res.json();
  if (!Array.isArray(data?.[0])) throw new Error('Unexpected gtx response');
  const joined = data[0].map((seg) => (Array.isArray(seg) ? seg[0] : '')).join('');
  const lines = joined.split(/\r?\n/);
  if (lines.length !== words.length) {
    throw new Error(`gtx batch count mismatch (${lines.length} vs ${words.length})`);
  }
  return lines;
}

async function fetchLlmBatchJaWordGlosses(words, { targetLang = 'zh-CN', settings, timeoutMs = 3500 }) {
  const { protocol, baseUrl, apiKey, model } = settings?.llm || {};
  if (!apiKey) throw new Error('LLM API Key is empty');
  const langLabel = TARGET_LANG_NAMES[targetLang] || '简体中文';
  const systemPrompt = `你是精准的日语技术词典助手。请将用户每行给出的日语词汇翻译为最简短准确的${langLabel}词义（每词 1-6 字，不要解释、不要编号、不要标点）。严格保持与输入完全相同的行数和一一对应顺序。`;
  const userContent = words.join('\n');

  let rawOut = '';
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
          generationConfig: { temperature: 0.1 },
        }),
      },
      { timeoutMs, proxy: settings.proxy }
    );
    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
    const data = res.json();
    rawOut = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim() || '';
  } else {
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
          temperature: 0.1,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userContent },
          ],
        }),
      },
      { timeoutMs, proxy: settings.proxy }
    );
    if (!res.ok) throw new Error(`LLM HTTP ${res.status}`);
    const data = res.json();
    rawOut = String(data?.choices?.[0]?.message?.content || '').trim();
  }

  const cleanOut = rawOut.replace(/^```[^\n]*\n?/, '').replace(/\n?```$/, '').trim();
  const lines = cleanOut
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*\d+[.、)\]]\s*/, '').trim())
    .filter((l, idx, arr) => l || arr.length === words.length);
  if (lines.length !== words.length) {
    throw new Error(`LLM batch gloss count mismatch (${lines.length} vs ${words.length})`);
  }
  return lines;
}

async function fetchBatchJaWordGlosses(words, { targetLang = 'zh-CN', settings, timeoutMs = 2200 }) {
  const result = new Map();
  if (!Array.isArray(words) || words.length === 0) return result;
  const CHUNK_SIZE = 40;
  const deadline = Date.now() + timeoutMs;

  for (let i = 0; i < words.length; i += CHUNK_SIZE) {
    const remaining = deadline - Date.now();
    if (remaining < 180) break;
    const chunk = words.slice(i, i + CHUNK_SIZE);
    let rawList = null;

    if (settings?.provider === 'llm' && settings?.llm?.apiKey) {
      try {
        rawList = await fetchLlmBatchJaWordGlosses(chunk, {
          targetLang,
          settings,
          timeoutMs: remaining,
        });
      } catch {
        rawList = null;
      }
    }

    if (!rawList) {
      const chain = [
        () =>
          fetchGoogleMultiQGlosses('https://clients5.google.com/translate_a/t', chunk, {
            targetLang,
            timeoutMs: Math.max(200, deadline - Date.now()),
            proxy: settings?.proxy,
          }),
        () =>
          fetchGoogleMultiQGlosses('https://translate.googleapis.com/translate_a/t', chunk, {
            targetLang,
            timeoutMs: Math.max(200, deadline - Date.now()),
            proxy: settings?.proxy,
          }),
        () =>
          fetchGoogleGtxBatchGlosses(chunk, {
            targetLang,
            timeoutMs: Math.max(200, deadline - Date.now()),
            proxy: settings?.proxy,
          }),
      ];
      for (const fn of chain) {
        if (deadline - Date.now() < 150) break;
        try {
          rawList = await fn();
          if (rawList && rawList.length === chunk.length) break;
        } catch {
          rawList = null;
        }
      }
    }

    if (rawList && rawList.length === chunk.length) {
      for (let j = 0; j < chunk.length; j += 1) {
        const clean = formatConciseWordGloss(rawList[j], { targetLang });
        if (clean) result.set(chunk[j], clean);
      }
    }
  }
  return result;
}

/**
 * Enrich Japanese token lists with 1-to-1 concise target-language word glosses (`tok.g`).
 * Priority: User vocab book -> Built-in curated IT/JLPT lexicon -> Disk cache -> Single-request online batch.
 */
export async function enrichJapaneseTokensWithGloss(tokenLists, options = {}) {
  const settings = options.settings || getSettings();
  const targetLang = options.targetLang || 'zh-CN';
  const vocabIndex = options.vocabIndex || null;
  const offlineOnly = Boolean(options.offlineOnly);
  const forceRefresh = Boolean(options.forceRefresh);
  const timeoutMs = options.timeoutMs || 2200;
  const useZhOfflineDict = targetLang === 'zh-CN';

  const mergedLists = (Array.isArray(tokenLists) ? tokenLists : []).map((list) =>
    mergeJapaneseTokensForGloss(list, vocabIndex)
  );
  const cache = loadJaGlossCache();
  const resolved = new Map();
  const unknownSet = new Set();
  let cacheHits = 0;

  for (const list of mergedLists) {
    for (const tok of list) {
      if (!shouldGlossJaToken(tok)) continue;
      const w = tok.w.trim();
      if (resolved.has(w) || unknownSet.has(w)) continue;

      // Layer 1: User's own saved Japanese vocab book
      const vHit = vocabIndex ? vocabIndex[w.toLowerCase()] : null;
      if (vHit?.meaning) {
        const g = formatConciseWordGloss(vHit.meaning, { targetLang });
        if (g) {
          resolved.set(w, g);
          continue;
        }
      }

      // Layer 2: Built-in curated offline IT/AI/JLPT Japanese-Chinese dictionary
      if (useZhOfflineDict) {
        const offline = getJaShortOfflineGloss(w);
        if (offline) {
          resolved.set(w, offline);
          continue;
        }
      }

      // Layer 3: Persistent disk word-gloss cache
      const cacheKey = `${targetLang}:${w}`;
      const cached = !forceRefresh ? cache.entries[cacheKey]?.g : null;
      if (cached) {
        const g = formatConciseWordGloss(cached, { targetLang });
        if (g) {
          resolved.set(w, g);
          cacheHits += 1;
          continue;
        }
      }

      unknownSet.add(w);
    }
  }

  let onlineCount = 0;
  const unknownWords = [...unknownSet];
  if (!offlineOnly && unknownWords.length > 0) {
    try {
      const fetched = await fetchBatchJaWordGlosses(unknownWords, {
        targetLang,
        settings,
        timeoutMs,
      });
      const toSave = [];
      for (const [w, g] of fetched.entries()) {
        resolved.set(w, g);
        toSave.push([`${targetLang}:${w}`, g]);
        onlineCount += 1;
      }
      if (toSave.length > 0) {
        setCachedJaGlosses(toSave);
      }
    } catch {
      // Fail-open cleanly with offline + cached glosses
    }
  }

  let glossCount = 0;
  const allowZhFallback = String(targetLang || '').toLowerCase().startsWith('zh');
  const enrichedLists = mergedLists.map((list) =>
    list.map((tok) => {
      if (!shouldGlossJaToken(tok)) return tok;
      const w = tok.w.trim();
      const g = resolved.get(w) || (allowZhFallback ? getJaShortOfflineGloss(w) : '');
      if (!g) return tok;
      glossCount += 1;
      return { ...tok, g };
    })
  );

  return {
    tokenLists: enrichedLists,
    glossCount,
    cacheHits,
    onlineCount,
  };
}

/**
 * Format a Japanese token list into crisp 1-to-1 inline text: `単語(译文)` for each glossed word.
 */
export function formatJapaneseTokensWithInlineGloss(tokens) {
  if (!Array.isArray(tokens) || tokens.length === 0) return '';
  let out = '';
  for (const tok of tokens) {
    if (!tok || !tok.w) continue;
    if (tok.isCode) {
      out += tok.w;
      continue;
    }
    if (tok.g) {
      out += `${tok.w}(${tok.g})`;
    } else {
      out += tok.w;
    }
  }
  return out;
}
