const DAY_MS = 24 * 60 * 60 * 1000;

export const REVIEW_QUALITY = Object.freeze({
  again: 1,
  hard: 3,
  good: 4,
  easy: 5,
});

/**
 * Compute next SM-2 scheduling state and mastery bucket.
 * @param {object} prevSm2
 * @param {'again'|'hard'|'good'|'easy'|number} rating
 * @param {number} nowMs
 */
export function calculateSm2(prevSm2 = {}, rating = 'good', nowMs = Date.now()) {
  const q =
    typeof rating === 'number'
      ? Math.max(0, Math.min(5, Math.round(rating)))
      : (REVIEW_QUALITY[rating] ?? 4);

  let repetitions = Number(prevSm2.repetitions) || 0;
  let intervalDays = Number(prevSm2.intervalDays) || 0;
  let easeFactor = Number(prevSm2.easeFactor) || 2.5;

  if (q < 3) {
    repetitions = 0;
    intervalDays = 0; // re-show within 10 minutes
  } else {
    if (repetitions === 0) {
      intervalDays = q === 5 ? 3 : 1;
    } else if (repetitions === 1) {
      intervalDays = q === 3 ? 3 : q === 5 ? 7 : 6;
    } else {
      const mult = q === 3 ? Math.max(1.2, easeFactor * 0.8) : q === 5 ? easeFactor * 1.25 : easeFactor;
      intervalDays = Math.max(1, Math.round(intervalDays * mult));
    }
    repetitions += 1;
  }

  easeFactor = easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
  if (easeFactor < 1.3) easeFactor = 1.3;
  easeFactor = Math.round(easeFactor * 100) / 100;

  const nextReviewAt =
    q < 3 ? nowMs + 10 * 60 * 1000 : nowMs + intervalDays * DAY_MS;

  let mastery = 'new';
  if (repetitions >= 3 && intervalDays >= 12) {
    mastery = 'mastered';
  } else if (repetitions >= 1) {
    mastery = 'learning';
  }

  return {
    mastery,
    sm2: {
      repetitions,
      intervalDays,
      easeFactor,
      nextReviewAt,
      lastReviewAt: nowMs,
    },
  };
}

export function getDueVocabItems(items, nowMs = Date.now()) {
  if (!Array.isArray(items)) return [];
  return items
    .filter((it) => {
      if (it.mastery === 'mastered') {
        return (it.sm2?.nextReviewAt || 0) <= nowMs;
      }
      return (it.sm2?.nextReviewAt || 0) <= nowMs;
    })
    .sort((a, b) => (a.sm2?.nextReviewAt || 0) - (b.sm2?.nextReviewAt || 0));
}

function escapeCsvCell(val) {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function sanitizeTsvCell(val) {
  return String(val ?? '')
    .replace(/\t/g, ' ')
    .replace(/\r?\n/g, '<br>');
}

export function exportVocab(items, format = 'anki', options = {}) {
  const list = Array.isArray(items) ? items : [];
  const lang = options?.lang === 'ja' ? 'ja' : 'en';
  const isJa = lang === 'ja';

  if (format === 'csv') {
    const header = isJa
      ? ['Word', 'Reading', 'Romaji', 'PitchAccent', 'POS', 'Meaning', 'JLPT', 'Mastery', 'ExampleJA', 'ExampleZH', 'Note']
      : ['Word', 'Phonetic', 'POS', 'Meaning', 'ExamTags', 'Mastery', 'ExampleEN', 'ExampleZH', 'Note'];
    const rows = [header.join(',')];
    for (const it of list) {
      const ex = it.examples?.[0] || {};
      const row = isJa
        ? [
            it.word,
            it.reading || '',
            it.romaji || '',
            it.pitchAccent || '',
            it.pos || '',
            it.meaning || '',
            (it.examTags || []).join(' '),
            it.mastery || 'new',
            ex.en || '',
            ex.zh || '',
            it.note || '',
          ]
        : [
            it.word,
            it.usphone ? `/${it.usphone}/` : '',
            it.pos || '',
            it.meaning || '',
            (it.examTags || []).join(' '),
            it.mastery || 'new',
            ex.en || '',
            ex.zh || '',
            it.note || '',
          ];
      rows.push(row.map(escapeCsvCell).join(','));
    }
    // UTF-8 BOM for Excel on Windows
    return {
      filename: isJa ? 'think-vocab-ja-words.csv' : 'think-vocab-words.csv',
      mimeType: 'text/csv; charset=utf-8',
      content: '\uFEFF' + rows.join('\r\n'),
    };
  }

  if (format === 'md' || format === 'markdown') {
    const lines = [
      isJa ? '# 思译伴读 · 我的日语生词本' : '# 思译伴读 · 我的生词本',
      '',
      `> 共收录 ${list.length} 个单词/短语`,
      '',
    ];
    for (const it of list) {
      const readingBits = isJa
        ? [
            it.reading ? `\`${it.reading}\`` : '',
            it.romaji ? `\`${it.romaji}\`` : '',
            it.pitchAccent || '',
          ]
            .filter(Boolean)
            .join(' ')
        : it.usphone
          ? `\`/${it.usphone}/\``
          : '';
      const phone = readingBits ? ` ${readingBits}` : '';
      const tags = it.examTags?.length ? ` [${it.examTags.join(' / ')}]` : '';
      lines.push(`## ${it.word}${phone}${tags}`);
      lines.push(`- **释义**：${it.pos ? `${it.pos} ` : ''}${it.meaning || '（暂无）'}`);
      lines.push(`- **熟练度**：${it.mastery}（查词 ${it.lookupCount || 1} 次）`);
      if (it.note) lines.push(`- **笔记**：${it.note}`);
      const ex = it.examples?.[0];
      if (ex?.en) {
        lines.push(`- **${isJa ? 'AI 日语思考原句' : 'AI 思考原句'}**：${ex.en}`);
        if (ex.zh) lines.push(`  - *译文*：${ex.zh}`);
      }
      lines.push('');
    }
    return {
      filename: isJa ? 'think-vocab-ja-words.md' : 'think-vocab-words.md',
      mimeType: 'text/markdown; charset=utf-8',
      content: lines.join('\n'),
    };
  }

  // Default: Anki TSV (Front \t Back \t Tags)
  const lines = [];
  for (const it of list) {
    const ex = it.examples?.[0] || {};
    const jaMeta = isJa
      ? [it.reading, it.romaji, it.pitchAccent].filter(Boolean).join(' · ')
      : '';
    const front = [
      `<b>${sanitizeTsvCell(it.word)}</b>`,
      isJa
        ? jaMeta
          ? `<div style="color:#666">${sanitizeTsvCell(jaMeta)}</div>`
          : ''
        : it.usphone
          ? `<div style="color:#666">/${sanitizeTsvCell(it.usphone)}/</div>`
          : '',
      ex.en ? `<div style="margin-top:8px;font-size:13px">${sanitizeTsvCell(ex.en)}</div>` : '',
    ]
      .filter(Boolean)
      .join('');
    const back = [
      `${it.pos ? `<i>${sanitizeTsvCell(it.pos)}</i> ` : ''}${sanitizeTsvCell(it.meaning)}`,
      ex.zh ? `<div style="margin-top:6px;color:#555">${sanitizeTsvCell(ex.zh)}</div>` : '',
      it.note ? `<div style="margin-top:6px;color:#0a66c2">笔记: ${sanitizeTsvCell(it.note)}</div>` : '',
    ]
      .filter(Boolean)
      .join('');
    const tags = ['think-vocab', ...(isJa ? ['ja'] : []), ...(it.examTags || [])]
      .map((t) => String(t).replace(/\s+/g, '_'))
      .join(' ');
    lines.push(`${front}\t${back}\t${tags}`);
  }
  return {
    filename: isJa ? 'think-vocab-ja-anki.tsv' : 'think-vocab-anki.tsv',
    mimeType: 'text/tab-separated-values; charset=utf-8',
    content: lines.join('\n'),
  };
}
