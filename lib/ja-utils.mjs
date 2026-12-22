import { createHash } from 'node:crypto';
import { JA_CORE_VOCAB } from './ja-core-vocab.mjs';
import { smartFetch } from './proxy-fetch.mjs';
import { getSettings, loadFuriganaCache, setCachedFurigana } from './store.mjs';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const HIRAGANA_RE = /[\u3040-\u309f]/;
const KATAKANA_RE = /[\u30a0-\u30ff\uff66-\uff9f]/;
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
  return tokens;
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

  if (pending.length === 0) {
    return { tokenLists: results, cacheHits, annotatedCount: 0, engine: 'cache' };
  }

  if (offlineOnly) {
    for (const item of pending) {
      results[item.index] = segmentJapaneseOffline(item.text);
    }
    return { tokenLists: results, cacheHits, annotatedCount: 0, engine: 'offline' };
  }

  const toSave = [];
  let onlineOkCount = 0;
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

  return {
    tokenLists: results,
    cacheHits,
    annotatedCount: onlineOkCount,
    engine: onlineOkCount > 0 ? 'youdao-pjm' : 'offline',
  };
}
