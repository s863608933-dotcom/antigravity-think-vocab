(() => {
  'use strict';

  // -------------------------------------------------------------------------
  // State
  // -------------------------------------------------------------------------
  const state = {
    activeTab: 'reader',
    settings: {
      studyLang: 'en',
      showFurigana: true,
      showJaWordGloss: false,
      inlineTranslateEnabled: true,
      inlineMode: 'bilingual',
      inlineJaWordGloss: false,
      inlineShowVocabHints: true,
      inlineShowReviewHint: true,
      inlineMaxChars: 2400,
      readingMode: 'bilingual',
      conversationScope: 'current',
      thoughtSortOrder: 'desc',
      autoCheckUpdates: true,
      skippedUpdateVersion: '',
      showCoreHints: true,
      themeMode: 'auto',
      uiLang: 'auto',
      targetLang: 'zh-CN',
      accent: 'us',
      voiceEngine: 'auto',
      systemVoiceName: '',
      jaVoiceEngine: 'auto',
      jaSystemVoiceName: '',
      speechRate: 1.0,
      autoSpeak: false,
      provider: 'free',
      llm: { protocol: 'openai', baseUrl: 'https://api.deepseek.com/v1', apiKey: '', model: 'deepseek-chat' },
      proxy: { mode: 'auto', url: '' },
    },
    conversations: [],
    currentConversation: null,
    hostBound: false,
    lastHostCid: '',
    hostMessageConversationId: '',
    conversationId: '',
    thoughts: {
      mtimeMs: 0,
      sortOrder: 'desc',
      jaWordGlossEnabled: false,
      blocks: [],
      vocabIndex: {},
      coreHints: {},
      engine: '',
      translationError: '',
    },
    vocab: {
      items: [],
      duePreview: [],
      stats: { total: 0, dueCount: 0, masteredCount: 0, totalLookups: 0 },
      filter: 'all',
      search: '',
    },
    miniReview: {
      expanded: false,
      dismissed: false,
      revealed: false,
      currentWord: '',
      clearedFlash: false,
      clearedTimer: null,
    },
    review: {
      mode: 'flashcard', // 'flashcard' | 'dictation'
      scope: 'due', // 'due' | 'all'
      queue: [],
      index: 0,
      revealed: false,
      dictationInput: '',
      dictationChecked: false,
      dictationCorrect: false,
      dictationHintLen: 0,
      sessionDone: 0,
    },
    popover: {
      open: false,
      term: '',
      sentence: '',
      sentenceZh: '',
      rawEn: '',
      data: null,
      loading: false,
      explainText: '',
      explainLoading: false,
    },
    contextTarget: {
      term: '',
      sentence: '',
      sentenceZh: '',
      rawEn: '',
      x: 0,
      y: 0,
    },
    revealedBlurKeys: new Set(),
    expandedRawEnSteps: new Set(),
    toastTimer: null,
    pollTimer: null,
    themePollTimer: null,
    isLoadingThoughts: false,
    audioEl: null,
    readingStepIndex: null,
    readingAbortToken: 0,
    hostThemeInfo: { scheme: 'dark', hasNativeHost: false, sig: '' },
    update: {
      currentVersion: '',
      latestVersion: '',
      tagName: '',
      releaseName: '',
      releaseNotes: '',
      releaseUrl: '',
      publishedAt: '',
      installMode: 'zip',
      hasUpdate: false,
      isSkipped: false,
      shouldPrompt: false,
      lastCheckedAt: 0,
      lastUpdatedAt: 0,
      lastUpdateMethod: '',
      lastError: '',
      checking: false,
      applying: false,
      restarting: false,
      progressText: '',
      reloadTimedOut: false,
      sessionDismissed: false,
      notesExpanded: false,
    },
  };

  // -------------------------------------------------------------------------
  // Lightweight UI Localization (zh-CN / zh-TW / en)
  // -------------------------------------------------------------------------
  const I18N_DICT = {
    'zh-CN': {
      tab_reader: '思考伴读',
      tab_vocab: '生词本',
      tab_review: '复习测验',
      tab_settings: '设置',
      mode_bilingual: '全量对照',
      mode_blur: '遮罩盲读',
      mode_en: '仅英文',
      mode_ja: '仅日语',
      mode_zh: '仅译文',
      btn_hints: '高频词提示',
      btn_ja_gloss: '词译',
      btn_retranslate: '重译',
      sort_desc: '↓ 最新优先',
      sort_asc: '↑ 最早优先',
      current_conv_fallback: '当前对话',
      inline_mode_bilingual: '主聊 双语',
      inline_mode_bilingual_gloss: '主聊 双语·词',
      inline_mode_translation: '主聊 译文',
      inline_mode_original: '主聊 原文',
      inline_mode_original_ja: '主聊 日语',
      inline_mode_original_ja_gloss: '主聊 日语·词',
      inline_off: '主聊 关',
      quick_lookup_btn: '查词',
      speak_block: '🔊 朗读',
      stop_block: '⏹ 停止',
    },
    'zh-TW': {
      tab_reader: '思考伴讀',
      tab_vocab: '生詞本',
      tab_review: '複習測驗',
      tab_settings: '設定',
      mode_bilingual: '全量對照',
      mode_blur: '遮罩盲讀',
      mode_en: '僅英文',
      mode_ja: '僅日語',
      mode_zh: '僅譯文',
      btn_hints: '高頻詞提示',
      btn_ja_gloss: '詞譯',
      btn_retranslate: '重譯',
      sort_desc: '↓ 最新優先',
      sort_asc: '↑ 最早優先',
      current_conv_fallback: '目前對話',
      inline_mode_bilingual: '主聊 雙語',
      inline_mode_bilingual_gloss: '主聊 雙語·詞',
      inline_mode_translation: '主聊 譯文',
      inline_mode_original: '主聊 原文',
      inline_mode_original_ja: '主聊 日語',
      inline_mode_original_ja_gloss: '主聊 日語·詞',
      inline_off: '主聊 關',
      quick_lookup_btn: '查詞',
      speak_block: '🔊 朗讀',
      stop_block: '⏹ 停止',
    },
    en: {
      tab_reader: 'Reader',
      tab_vocab: 'Vocab',
      tab_review: 'Review',
      tab_settings: 'Settings',
      mode_bilingual: 'Bilingual',
      mode_blur: 'Blur Study',
      mode_en: 'EN Only',
      mode_ja: 'JA Only',
      mode_zh: 'Trans Only',
      btn_hints: 'Key Hints',
      btn_ja_gloss: 'Gloss',
      btn_retranslate: 'Re-translate',
      sort_desc: '↓ Newest',
      sort_asc: '↑ Oldest',
      current_conv_fallback: 'Current Chat',
      inline_mode_bilingual: 'Inline Bi',
      inline_mode_bilingual_gloss: 'Inline Bi+W',
      inline_mode_translation: 'Inline Tr',
      inline_mode_original: 'Inline EN',
      inline_mode_original_ja: 'Inline JA',
      inline_mode_original_ja_gloss: 'Inline JA+W',
      inline_off: 'Inline OFF',
      quick_lookup_btn: 'Lookup',
      speak_block: '🔊 Listen',
      stop_block: '⏹ Stop',
    },
  };

  function resolveUiLang() {
    const pref = state.settings.uiLang || 'auto';
    if (pref !== 'auto' && I18N_DICT[pref]) return pref;
    const raw = String(document.documentElement.lang || navigator.language || 'zh-CN').toLowerCase();
    if (raw.startsWith('zh-tw') || raw.startsWith('zh-hk') || raw.includes('hant')) return 'zh-TW';
    if (raw.startsWith('en')) return 'en';
    return 'zh-CN';
  }

  function t(key) {
    const lang = resolveUiLang();
    return I18N_DICT[lang]?.[key] || I18N_DICT['zh-CN'][key] || key;
  }

  function applyUiI18n() {
    $$('[data-i18n]').forEach((el) => {
      const k = el.getAttribute('data-i18n');
      if (k) el.textContent = t(k);
    });
  }

  // -------------------------------------------------------------------------
  // Real-Time Antigravity Host Theme Synchronization Engine
  // -------------------------------------------------------------------------
  function probeColorLuminance(rawColor) {
    const clean = String(rawColor || '').trim();
    if (!clean || /^(?:transparent|none|inherit|initial|unset|revert)$/i.test(clean)) return null;
    const probe = document.createElement('span');
    probe.style.position = 'absolute';
    probe.style.visibility = 'hidden';
    probe.style.pointerEvents = 'none';
    probe.style.color = clean;
    document.documentElement.appendChild(probe);
    try {
      const computed = window.getComputedStyle(probe).color || '';
      const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(computed);
      if (!m) return null;
      const r = Number(m[1]) / 255;
      const g = Number(m[2]) / 255;
      const b = Number(m[3]) / 255;
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    } finally {
      probe.remove();
    }
  }

  function detectAntigravityHostTheme() {
    const root = document.documentElement;
    const body = document.body;
    const candidates = [root, body].filter(Boolean);
    const hostBgVars = ['--background', '--card', '--vscode-sideBar-background', '--vscode-editor-background'];
    let hasNativeHost = false;

    for (const el of candidates) {
      const vk = String(el.getAttribute('data-vscode-theme-kind') || '').toLowerCase();
      if (vk) {
        hasNativeHost = true;
        if (vk.includes('light')) return { scheme: 'light', hasNativeHost };
        if (vk.includes('dark') || vk.includes('high-contrast')) return { scheme: 'dark', hasNativeHost };
      }
      const dt = String(el.getAttribute('data-theme') || el.getAttribute('data-color-mode') || '').toLowerCase();
      if (dt === 'light' || dt.endsWith('-light')) return { scheme: 'light', hasNativeHost: true };
      if (dt === 'dark' || dt.endsWith('-dark')) return { scheme: 'dark', hasNativeHost: true };

      const cls = typeof el.className === 'string' ? el.className.toLowerCase().split(/\s+/) : [];
      if (cls.includes('light') || cls.includes('vscode-light') || cls.includes('theme-light')) {
        return { scheme: 'light', hasNativeHost: true };
      }
      if (cls.includes('dark') || cls.includes('vscode-dark') || cls.includes('theme-dark')) {
        return { scheme: 'dark', hasNativeHost: true };
      }
    }

    for (const el of candidates) {
      const cs = window.getComputedStyle(el);
      for (const v of hostBgVars) {
        const raw = (el.style?.getPropertyValue(v) || cs.getPropertyValue(v) || '').trim();
        if (raw) {
          hasNativeHost = true;
          const lum = probeColorLuminance(raw);
          if (lum !== null) {
            return { scheme: lum > 0.52 ? 'light' : 'dark', hasNativeHost };
          }
        }
      }
    }

    // Fallback when running standalone outside Antigravity host
    const prefersLight =
      typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: light)').matches;
    return { scheme: prefersLight ? 'light' : 'dark', hasNativeHost };
  }

  function syncHostTheme() {
    const root = document.documentElement;
    const mode = state.settings.themeMode || 'auto';
    const detected = detectAntigravityHostTheme();

    let effectiveScheme = detected.scheme;
    if (mode === 'dark' || mode === 'light') {
      effectiveScheme = mode;
      root.setAttribute('data-tv-theme-override', mode);
    } else {
      root.removeAttribute('data-tv-theme-override');
    }

    const cs = window.getComputedStyle(root);
    const sig = `${mode}|${effectiveScheme}|${cs.getPropertyValue('--background').trim()}|${cs.getPropertyValue('--primary').trim()}|${detected.hasNativeHost}`;

    if (root.getAttribute('data-tv-scheme') !== effectiveScheme) {
      root.setAttribute('data-tv-scheme', effectiveScheme);
    }
    if (root.style.colorScheme !== effectiveScheme) {
      root.style.colorScheme = effectiveScheme;
    }

    state.hostThemeInfo = {
      scheme: effectiveScheme,
      hasNativeHost: detected.hasNativeHost,
      sig,
    };

    const statusEl = $('#info-theme-status');
    if (statusEl) {
      const schemeText = effectiveScheme === 'light' ? '浅色' : '深色';
      if (mode !== 'auto') {
        statusEl.textContent = `当前主题状态：已手动固定为${schemeText}模式`;
      } else if (detected.hasNativeHost) {
        statusEl.textContent = `当前主题状态：已实时同步反重力宿主主题（${schemeText}）`;
      } else {
        statusEl.textContent = `当前主题状态：自动跟随系统/宿主（${schemeText}）`;
      }
    }
  }

  function initHostThemeSync() {
    syncHostTheme();
    let rafPending = false;
    const scheduleSync = () => {
      if (rafPending) return;
      rafPending = true;
      requestAnimationFrame(() => {
        rafPending = false;
        syncHostTheme();
      });
    };

    const obs = new MutationObserver((records) => {
      // Ignore mutations solely on our own attributes to avoid loops
      const relevant = records.some(
        (r) =>
          r.type === 'childList' ||
          (r.attributeName && r.attributeName !== 'data-tv-scheme' && r.attributeName !== 'data-tv-theme-override')
      );
      if (relevant) scheduleSync();
    });

    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['style', 'class', 'data-theme', 'data-color-mode', 'data-vscode-theme-kind'],
    });
    if (document.body) {
      obs.observe(document.body, {
        attributes: true,
        attributeFilter: ['style', 'class', 'data-theme', 'data-color-mode', 'data-vscode-theme-kind'],
      });
    }
    if (document.head) {
      obs.observe(document.head, { childList: true, subtree: true });
    }

    if (typeof window.matchMedia === 'function') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      if (typeof mq.addEventListener === 'function') mq.addEventListener('change', scheduleSync);
    }

    window.addEventListener('message', (ev) => {
      const payload = ev?.data;
      if (payload && typeof payload === 'object' && /theme|color|style|hostContext/i.test(JSON.stringify(payload))) {
        scheduleSync();
      }
    });

    // Periodic safety-net in case host mutates CSS rules inside an existing <style> stylesheet
    clearInterval(state.themePollTimer);
    state.themePollTimer = setInterval(syncHostTheme, 1500);
  }

  // -------------------------------------------------------------------------
  // Transport Helper (supports window.sidecar.fetch and standalone fetch)
  // -------------------------------------------------------------------------
  async function apiFetch(path, { method = 'GET', query = null, body = null } = {}) {
    let url = path;
    if (query) {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
      }
      const str = qs.toString();
      if (str) url += (url.includes('?') ? '&' : '?') + str;
    }

    const init = { method, cache: 'no-store', headers: {} };
    if (body !== null) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }

    const fetcher =
      typeof window !== 'undefined' && typeof window.sidecar?.fetch === 'function'
        ? (u, i) => window.sidecar.fetch(u, i)
        : (u, i) => window.fetch(u, i);

    const res = await fetcher(url, init);
    const text = await res.text();
    let json = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = { error: text || `HTTP ${res.status}` };
    }
    if (!res.ok) {
      throw new Error(json.error || `HTTP ${res.status}`);
    }
    return json;
  }

  // -------------------------------------------------------------------------
  // Utilities
  // -------------------------------------------------------------------------
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => [...document.querySelectorAll(sel)];

  function escapeHtml(raw) {
    return String(raw ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function renderMeaningHtml(pos, meaning) {
    const cleanPos = String(pos || '').trim();
    const cleanMeaning = String(meaning || '').trim();
    if (!cleanMeaning) return '（暂无释义）';
    if (!cleanPos) return escapeHtml(cleanMeaning);
    const escapedPosRe = cleanPos.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const stripped = cleanMeaning.replace(new RegExp(`^${escapedPosRe}\\s*`, 'i'), '').trim();
    return `<span class="tv-pos-tag">${escapeHtml(cleanPos)}</span> ${escapeHtml(stripped || cleanMeaning)}`;
  }

  function showToast(msg, durationMs = 2200) {
    const el = $('#tv-toast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      el.hidden = true;
    }, durationMs);
  }

  function formatShortTime(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  function shortModelName(model) {
    if (!model) return '';
    return String(model).replace(/^models\//, '').slice(0, 26);
  }

  function simpleLemmaCandidate(word) {
    const w = String(word || '').toLowerCase();
    const list = [w];
    if (w.endsWith('ies') && w.length > 4) list.push(w.slice(0, -3) + 'y');
    if (w.endsWith('ied') && w.length > 4) list.push(w.slice(0, -3) + 'y');
    if (w.endsWith('ing') && w.length > 5) {
      const s = w.slice(0, -3);
      list.push(s, s + 'e');
      if (s.length >= 2 && s[s.length - 1] === s[s.length - 2]) list.push(s.slice(0, -1));
    }
    if (w.endsWith('ed') && w.length > 4) {
      const s = w.slice(0, -2);
      list.push(s, s + 'e', w.slice(0, -1));
      if (s.length >= 2 && s[s.length - 1] === s[s.length - 2]) list.push(s.slice(0, -1));
    }
    if (w.endsWith('es') && w.length > 4) list.push(w.slice(0, -2), w.slice(0, -1));
    if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) list.push(w.slice(0, -1));
    return list;
  }

  function isJapaneseMode() {
    return state.settings.studyLang === 'ja';
  }

  function hasJapaneseKana(text) {
    return /[\u3040-\u309f\u30a0-\u30ff\uff66-\uff9f]/.test(String(text || ''));
  }

  function hasKanji(text) {
    return /[\u4e00-\u9fff\u3400-\u4dbf]/.test(String(text || ''));
  }

  function katakanaToHiragana(str) {
    return String(str || '').replace(/[\u30a1-\u30f6]/g, (ch) =>
      String.fromCharCode(ch.charCodeAt(0) - 0x60)
    );
  }

  const JA_KANA_DIGRAPHS = {
    きゃ: 'kya', きゅ: 'kyu', きょ: 'kyo', ぎゃ: 'gya', ぎゅ: 'gyu', ぎょ: 'gyo',
    しゃ: 'sha', しゅ: 'shu', しょ: 'sho', しぇ: 'she', じゃ: 'ja', じゅ: 'ju', じょ: 'jo', じぇ: 'je',
    ちゃ: 'cha', ちゅ: 'chu', ちょ: 'cho', ちぇ: 'che', ぢゃ: 'ja', ぢゅ: 'ju', ぢょ: 'jo',
    にゃ: 'nya', にゅ: 'nyu', にょ: 'nyo', ひゃ: 'hya', ひゅ: 'hyu', ひょ: 'hyo',
    びゃ: 'bya', びゅ: 'byu', びょ: 'byo', ぴゃ: 'pya', ぴゅ: 'pyu', ぴょ: 'pyo',
    みゃ: 'mya', みゅ: 'myu', みょ: 'myo', りゃ: 'rya', りゅ: 'ryu', りょ: 'ryo',
    ふぁ: 'fa', ふぃ: 'fi', ふぇ: 'fe', ふぉ: 'fo', てぃ: 'ti', でぃ: 'di',
    うぃ: 'wi', うぇ: 'we', うぉ: 'wo', ゔぁ: 'va', ゔぃ: 'vi', ゔぇ: 've', ゔぉ: 'vo',
  };

  const JA_KANA_MONO = {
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
    わ: 'wa', ゐ: 'i', ゑ: 'e', を: 'o', ん: 'n', ゔ: 'vu',
    ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o', ゃ: 'ya', ゅ: 'yu', ょ: 'yo',
  };

  const JA_ROMAJI_TO_HIRA = {
    ltsu: 'っ', xtsu: 'っ',
    kya: 'きゃ', kyu: 'きゅ', kyo: 'きょ', gya: 'ぎゃ', gyu: 'ぎゅ', gyo: 'ぎょ',
    sha: 'しゃ', shu: 'しゅ', sho: 'しょ', she: 'しぇ', sya: 'しゃ', syu: 'しゅ', syo: 'しょ',
    jya: 'じゃ', jyu: 'じゅ', jyo: 'じょ', zya: 'じゃ', zyu: 'じゅ', zyo: 'じょ',
    cha: 'ちゃ', chu: 'ちゅ', cho: 'ちょ', che: 'ちぇ', tya: 'ちゃ', tyu: 'ちゅ', tyo: 'ちょ', cya: 'ちゃ', cyu: 'ちゅ', cyo: 'ちょ',
    nya: 'にゃ', nyu: 'にゅ', nyo: 'にょ', hya: 'ひゃ', hyu: 'ひゅ', hyo: 'ひょ',
    bya: 'びゃ', byu: 'びゅ', byo: 'びょ', pya: 'ぴゃ', pyu: 'ぴゅ', pyo: 'ぴょ',
    mya: 'みゃ', myu: 'みゅ', myo: 'みょ', rya: 'りゃ', ryu: 'りゅ', ryo: 'りょ',
    shi: 'し', chi: 'ち', tsu: 'つ', dzu: 'づ', thi: 'てぃ', dhi: 'でぃ',
    ka: 'か', ki: 'き', ku: 'く', ke: 'け', ko: 'こ', ga: 'が', gi: 'ぎ', gu: 'ぐ', ge: 'げ', go: 'ご',
    sa: 'さ', si: 'し', su: 'す', se: 'せ', so: 'そ', za: 'ざ', zi: 'じ', zu: 'ず', ze: 'ぜ', zo: 'ぞ',
    ja: 'じゃ', ji: 'じ', ju: 'じゅ', je: 'じぇ', jo: 'じょ',
    ta: 'た', ti: 'ち', tu: 'つ', te: 'て', to: 'と', da: 'だ', di: 'ぢ', du: 'づ', de: 'で', do: 'ど',
    na: 'な', ni: 'に', nu: 'ぬ', ne: 'ね', no: 'の', ha: 'は', hi: 'ひ', hu: 'ふ', fu: 'ふ', he: 'へ', ho: 'ほ',
    ba: 'ば', bi: 'び', bu: 'ぶ', be: 'べ', bo: 'ぼ', pa: 'ぱ', pi: 'ぴ', pu: 'ぷ', pe: 'ぺ', po: 'ぽ',
    ma: 'ま', mi: 'み', mu: 'む', me: 'め', mo: 'も', ya: 'や', yu: 'ゆ', yo: 'よ',
    ra: 'ら', ri: 'り', ru: 'る', re: 'れ', ro: 'ろ', wa: 'わ', wi: 'うぃ', we: 'うぇ', wo: 'を',
    fa: 'ふぁ', fi: 'ふぃ', fe: 'ふぇ', fo: 'ふぉ', nn: 'ん',
    a: 'あ', i: 'い', u: 'う', e: 'え', o: 'お',
  };

  function kanaToRomaji(rawKana) {
    const hira = katakanaToHiragana(String(rawKana || '').trim());
    let out = '';
    for (let i = 0; i < hira.length; i += 1) {
      const ch = hira[i];
      if (ch === 'っ') {
        const nextRom = JA_KANA_DIGRAPHS[hira.slice(i + 1, i + 3)] || JA_KANA_MONO[hira[i + 1]] || '';
        if (nextRom) out += nextRom.startsWith('ch') ? 't' : nextRom[0];
        continue;
      }
      if (ch === 'ー') {
        const v = /[aeiou]$/.exec(out)?.[0] || '';
        if (v) out += v;
        continue;
      }
      const pair = hira.slice(i, i + 2);
      if (JA_KANA_DIGRAPHS[pair]) {
        out += JA_KANA_DIGRAPHS[pair];
        i += 1;
      } else if (JA_KANA_MONO[ch]) {
        out += JA_KANA_MONO[ch];
      } else {
        out += ch;
      }
    }
    return out;
  }

  function normalizeRomajiAscii(raw) {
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

  function romajiToHiragana(raw) {
    const s = normalizeRomajiAscii(raw);
    let out = '';
    let i = 0;
    while (i < s.length) {
      if (s.slice(i, i + 3) === 'tch') {
        out += 'っ';
        i += 1;
        continue;
      }
      if (i + 1 < s.length && s[i] === s[i + 1] && /[bcdfghjklmpqrstvwxz]/.test(s[i]) && s[i] !== 'n') {
        out += 'っ';
        i += 1;
        continue;
      }
      let matched = false;
      for (const len of [4, 3, 2, 1]) {
        const sub = s.slice(i, i + len);
        if (sub.length === len && JA_ROMAJI_TO_HIRA[sub]) {
          out += JA_ROMAJI_TO_HIRA[sub];
          i += len;
          matched = true;
          break;
        }
      }
      if (matched) continue;
      if (s[i] === 'n' && (!s[i + 1] || !/[aeiouy]/.test(s[i + 1]))) {
        out += 'ん';
        i += 1;
        continue;
      }
      out += s[i];
      i += 1;
    }
    return out;
  }

  function normalizeKanaForCompare(raw) {
    const hira = katakanaToHiragana(String(raw || '').normalize('NFKC').trim().replace(/\s+/g, ''));
    let expanded = '';
    for (let i = 0; i < hira.length; i += 1) {
      const ch = hira[i];
      if (ch === 'ー') {
        const prev = expanded[expanded.length - 1] || '';
        const prevRom = JA_KANA_MONO[prev] || '';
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

  function isJapaneseDictationMatch(userInput, item) {
    const raw = String(userInput || '').normalize('NFKC').trim();
    if (!raw || !item) return false;
    const word = String(item.word || '').normalize('NFKC').trim();
    const reading = String(item.reading || '').normalize('NFKC').trim();
    const romaji = String(item.romaji || '').normalize('NFKC').trim();
    if (word && raw.toLowerCase() === word.toLowerCase()) return true;

    const targets = new Set();
    if (reading) targets.add(normalizeKanaForCompare(reading));
    if (word && !hasKanji(word)) targets.add(normalizeKanaForCompare(word));

    const userKana = normalizeKanaForCompare(raw);
    if (userKana && targets.has(userKana)) return true;

    if (/^[A-Za-zāīūēōĀĪŪĒŌ'\-\s]+$/.test(raw)) {
      const fromRom = normalizeKanaForCompare(romajiToHiragana(raw));
      if (fromRom && targets.has(fromRom)) return true;
      const userStrict = normalizeRomajiAscii(raw);
      const userLoose = collapseRomajiLongVowels(raw);
      const romTargets = [
        romaji,
        reading ? kanaToRomaji(reading) : '',
        !hasKanji(word) ? kanaToRomaji(word) : '',
      ].filter(Boolean);
      for (const rt of romTargets) {
        if (userStrict && userStrict === normalizeRomajiAscii(rt)) return true;
        if (userLoose && userLoose.length >= 2 && userLoose === collapseRomajiLongVowels(rt)) return true;
      }
    }
    return false;
  }

  function splitRubySegments(surface, reading) {
    const s = String(surface || '');
    let r = katakanaToHiragana(String(reading || '').trim());
    if (!s) return [];
    if (!r || !hasKanji(s)) return [{ text: s }];
    if (r.includes('ー')) r = normalizeKanaForCompare(r);

    const sHira = katakanaToHiragana(s);
    const kanjiRe = /[\u4e00-\u9fff\u3400-\u4dbf]/;
    let prefixLen = 0;
    while (
      prefixLen < s.length - 1 &&
      prefixLen < r.length - 1 &&
      !kanjiRe.test(s[prefixLen]) &&
      sHira[prefixLen] === r[prefixLen]
    ) {
      prefixLen += 1;
    }
    let suffixLen = 0;
    while (
      suffixLen < s.length - prefixLen - 1 &&
      suffixLen < r.length - prefixLen - 1 &&
      !kanjiRe.test(s[s.length - 1 - suffixLen]) &&
      sHira[s.length - 1 - suffixLen] === r[r.length - 1 - suffixLen]
    ) {
      suffixLen += 1;
    }

    const prefix = s.slice(0, prefixLen);
    const stem = s.slice(prefixLen, s.length - suffixLen);
    const suffix = suffixLen > 0 ? s.slice(s.length - suffixLen) : '';
    const stemReading = r.slice(prefixLen, r.length - suffixLen);
    if (!stem || !stemReading || stem === stemReading) return [{ text: s }];

    const out = [];
    if (prefix) out.push({ text: prefix });
    out.push({ text: stem, rt: stemReading });
    if (suffix) out.push({ text: suffix });
    return out;
  }

  function resolveVocabMatch(rawWord, lang = state.settings.studyLang || 'en') {
    const idx = state.thoughts.vocabIndex || {};
    if (lang === 'ja') {
      const k = String(rawWord || '').trim().toLowerCase();
      return idx[k] || null;
    }
    for (const cand of simpleLemmaCandidate(rawWord)) {
      if (idx[cand]) return idx[cand];
    }
    return null;
  }

  function resolveCoreHint(rawWord, lang = state.settings.studyLang || 'en') {
    const hints = state.thoughts.coreHints || {};
    if (lang === 'ja') {
      return hints[String(rawWord || '').trim()] || null;
    }
    for (const cand of simpleLemmaCandidate(rawWord)) {
      if (hints[cand]) return hints[cand];
    }
    return null;
  }

  function extractSentenceAround(fullText, targetWord) {
    const text = String(fullText || '').replace(/\s+/g, ' ').trim();
    if (!text) return '';
    if (text.length <= 220) return text;
    const sentences = text.split(/(?<=[.!?。！？])\s*/);
    const lower = String(targetWord || '').toLowerCase();
    const hit = sentences.find((s) => s.toLowerCase().includes(lower));
    return (hit || sentences[0] || text).slice(0, 320);
  }

  function highlightWordInSentence(sentence, word, lang = state.settings.studyLang || 'en') {
    const safeSentence = escapeHtml(sentence || '');
    const cleanWord = String(word || '').trim();
    if (!cleanWord) return safeSentence;
    const escapedRe = cleanWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try {
      if (lang === 'ja' || hasJapaneseKana(cleanWord) || hasKanji(cleanWord)) {
        return safeSentence.replace(new RegExp(`(${escapedRe})`, 'g'), '<mark>$1</mark>');
      }
      return safeSentence.replace(new RegExp(`(${escapedRe}[a-z]*)`, 'ig'), '<mark>$1</mark>');
    } catch {
      return safeSentence;
    }
  }

  function maskWordInSentence(sentence, word, lang = state.settings.studyLang || 'en') {
    const safeSentence = escapeHtml(sentence || '');
    const cleanWord = String(word || '').trim();
    if (!cleanWord) return safeSentence;
    const escapedRe = cleanWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try {
      if (lang === 'ja' || hasJapaneseKana(cleanWord) || hasKanji(cleanWord)) {
        return safeSentence.replace(new RegExp(escapedRe, 'g'), '＿＿＿＿');
      }
      return safeSentence.replace(new RegExp(`\\b${escapedRe}[a-z]*\\b`, 'ig'), '________');
    } catch {
      return safeSentence;
    }
  }

  // -------------------------------------------------------------------------
  // Multi-Voice Pronunciation & Full-Paragraph Read-Aloud Engine
  // -------------------------------------------------------------------------
  function getAvailableEnglishSystemVoices() {
    if (typeof window.speechSynthesis === 'undefined') return [];
    const all = window.speechSynthesis.getVoices() || [];
    const en = all.filter((v) => /^en[-_]/i.test(v.lang || '') || /english/i.test(v.name || ''));
    en.sort((a, b) => {
      const aNat = /natural|online|google|aria|jenny|guy|libby|ryan/i.test(a.name) ? 0 : 1;
      const bNat = /natural|online|google|aria|jenny|guy|libby|ryan/i.test(b.name) ? 0 : 1;
      if (aNat !== bNat) return aNat - bNat;
      return a.name.localeCompare(b.name);
    });
    return en;
  }

  function populateSystemVoiceSelect() {
    const sel = $('#set-system-voice');
    if (!sel) return;
    const voices = getAvailableEnglishSystemVoices();
    const saved = state.settings.systemVoiceName || '';
    const opts = ['<option value="">自动选择推荐英文音色</option>'];
    for (const v of voices) {
      const selected = v.name === saved ? ' selected' : '';
      opts.push(`<option value="${escapeHtml(v.name)}"${selected}>${escapeHtml(v.name)} (${escapeHtml(v.lang)})</option>`);
    }
    sel.innerHTML = opts.join('');
    if (saved && voices.some((v) => v.name === saved)) sel.value = saved;
  }

  function getAvailableJapaneseSystemVoices() {
    if (typeof window.speechSynthesis === 'undefined') return [];
    const all = window.speechSynthesis.getVoices() || [];
    const ja = all.filter(
      (v) => /^ja([-_]|$)/i.test(v.lang || '') || /japanese|nanami|keita|haruka|ayumi|ichiro|kyoko|otoya/i.test(v.name || '')
    );
    ja.sort((a, b) => {
      const aNat = /natural|online|google|nanami|keita/i.test(a.name) ? 0 : 1;
      const bNat = /natural|online|google|nanami|keita/i.test(b.name) ? 0 : 1;
      if (aNat !== bNat) return aNat - bNat;
      return a.name.localeCompare(b.name);
    });
    return ja;
  }

  function populateJapaneseSystemVoiceSelect() {
    const sel = $('#set-ja-system-voice');
    if (!sel) return;
    const voices = getAvailableJapaneseSystemVoices();
    const saved = state.settings.jaSystemVoiceName || '';
    const opts = ['<option value="">自动选择推荐日语音色</option>'];
    for (const v of voices) {
      const selected = v.name === saved ? ' selected' : '';
      opts.push(`<option value="${escapeHtml(v.name)}"${selected}>${escapeHtml(v.name)} (${escapeHtml(v.lang)})</option>`);
    }
    sel.innerHTML = opts.join('');
    if (saved && voices.some((v) => v.name === saved)) sel.value = saved;
  }

  function speakWithSystemVoice(
    text,
    { lang = 'en', accent = state.settings.accent || 'us', rate = state.settings.speechRate || 1.0 } = {}
  ) {
    return new Promise((resolve, reject) => {
      if (typeof window.speechSynthesis === 'undefined') {
        reject(new Error('speechSynthesis unavailable'));
        return;
      }
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(text);
      const isJa = lang === 'ja';
      const localeMap = { us: 'en-US', uk: 'en-GB', au: 'en-AU' };
      const targetLocale = isJa ? 'ja-JP' : localeMap[accent] || 'en-US';
      utt.lang = targetLocale;
      utt.rate = Math.max(0.6, Math.min(1.5, Number(rate) || 1.0));

      const voices = isJa ? getAvailableJapaneseSystemVoices() : getAvailableEnglishSystemVoices();
      const chosenName = isJa ? state.settings.jaSystemVoiceName : state.settings.systemVoiceName;
      let picked = chosenName ? voices.find((v) => v.name === chosenName) : null;
      if (!picked) {
        picked =
          voices.find((v) => v.lang.toLowerCase() === targetLocale.toLowerCase()) ||
          voices.find((v) => v.lang.toLowerCase().startsWith(isJa ? 'ja' : 'en')) ||
          null;
      }
      if (picked) utt.voice = picked;

      utt.onend = () => resolve({ provider: 'system', voice: picked?.name || targetLocale });
      utt.onerror = (e) => reject(new Error(e?.error || 'speechSynthesis error'));
      window.speechSynthesis.speak(utt);
    });
  }

  function stopSpeaking() {
    state.readingAbortToken += 1;
    state.readingStepIndex = null;
    if (state.audioEl) {
      try {
        state.audioEl.pause();
        state.audioEl.currentTime = 0;
      } catch {
        // ignore
      }
    }
    try {
      if (typeof window.speechSynthesis !== 'undefined') window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
    $$('[data-speak-step]').forEach((btn) => {
      btn.textContent = t('speak_block');
      btn.classList.remove('is-active');
    });
  }

  async function playPronunciation(text, opts = {}) {
    const clean = String(text || '').replace(/`[^`]+`/g, ' ').replace(/\s+/g, ' ').trim();
    if (!clean) return;
    // Allow shorthand playPronunciation(word, 'uk') as well as options object
    const options = typeof opts === 'string' ? { accent: opts } : (opts || {});
    const lang =
      options.lang === 'ja' || options.lang === 'en'
        ? options.lang
        : hasJapaneseKana(clean) || (isJapaneseMode() && hasKanji(clean))
          ? 'ja'
          : state.settings.studyLang || 'en';
    const accent = options.accent || state.settings.accent || 'us';
    const voice =
      options.voice ||
      (lang === 'ja' ? state.settings.jaVoiceEngine || 'auto' : state.settings.voiceEngine || 'auto');
    const rate = Math.max(0.6, Math.min(1.5, Number(options.rate || state.settings.speechRate) || 1.0));

    if (voice === 'system') {
      try {
        await speakWithSystemVoice(clean, { lang, accent, rate });
        const sysName = lang === 'ja' ? state.settings.jaSystemVoiceName : state.settings.systemVoiceName;
        return { voiceUsed: sysName || `system:${lang === 'ja' ? 'ja' : accent}` };
      } catch {
        // fall through to online TTS
      }
    }

    try {
      const query = lang === 'ja' ? { word: clean, lang: 'ja', voice } : { word: clean, lang: 'en', accent, voice };
      const res = await apiFetch('/api/tts', { query });
      if (res.dataUrl) {
        if (state.audioEl) {
          state.audioEl.pause();
        }
        const audio = new Audio(res.dataUrl);
        audio.playbackRate = rate;
        state.audioEl = audio;
        await new Promise((resolve, reject) => {
          audio.onended = resolve;
          audio.onerror = () => reject(new Error('audio playback error'));
          audio.play().catch(reject);
        });
        return { voiceUsed: res.voiceUsed || voice };
      }
    } catch {
      // Fallback to browser Web Speech API
    }

    try {
      await speakWithSystemVoice(clean, { lang, accent, rate });
      return { voiceUsed: 'system-fallback' };
    } catch {
      showToast('当前环境暂不支持语音播放');
      return null;
    }
  }

  function splitIntoSpeakableChunks(paragraphs, lang = state.settings.studyLang || 'en') {
    const chunks = [];
    const isJa = lang === 'ja';
    for (const p of paragraphs) {
      if (p.isCode) continue;
      const raw = isJa ? (p.study || p.en || '') : (p.en || '');
      const cleaned = String(raw)
        .replace(/`[^`]+`/g, ' ')
        .replace(/https?:\/\/\S+/g, isJa ? ' リンク ' : ' link ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!cleaned) continue;
      const sentences = isJa ? cleaned.split(/(?<=[。！？!?])\s*/) : cleaned.split(/(?<=[.!?])\s+/);
      const maxLen = isJa ? 110 : 165;
      let buf = '';
      for (const s of sentences) {
        const piece = s.trim();
        if (!piece) continue;
        if (buf && buf.length + piece.length + 1 > maxLen) {
          chunks.push(buf.trim());
          buf = piece;
        } else {
          buf = buf ? (isJa ? `${buf}${piece}` : `${buf} ${piece}`) : piece;
        }
      }
      if (buf.trim()) chunks.push(buf.trim());
    }
    return chunks;
  }

  async function speakThinkingBlock(stepIndex) {
    if (state.readingStepIndex === stepIndex) {
      stopSpeaking();
      return;
    }
    stopSpeaking();
    const block = state.thoughts.blocks.find((b) => b.stepIndex === stepIndex);
    if (!block) return;
    const lang = state.settings.studyLang === 'ja' ? 'ja' : 'en';
    const chunks = splitIntoSpeakableChunks(block.paragraphs, lang);
    if (!chunks.length) {
      showToast(lang === 'ja' ? '该段无可朗读的日语内容' : '该段无可朗读的英文内容');
      return;
    }

    const myToken = state.readingAbortToken;
    state.readingStepIndex = stepIndex;
    const btn = document.querySelector(`[data-speak-step="${stepIndex}"]`);
    if (btn) {
      btn.textContent = t('stop_block');
      btn.classList.add('is-active');
    }

    for (let i = 0; i < chunks.length; i += 1) {
      if (state.readingAbortToken !== myToken) break;
      await playPronunciation(chunks[i], { lang });
    }

    if (state.readingAbortToken === myToken) {
      stopSpeaking();
    }
  }

  // -------------------------------------------------------------------------
  // Tokenized Interactive English & Japanese (<ruby>) Paragraph Renderers
  // -------------------------------------------------------------------------
  let browserJaSegmenter = null;
  function getBrowserJaSegmenter() {
    if (!browserJaSegmenter && typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
      browserJaSegmenter = new Intl.Segmenter('ja', { granularity: 'word' });
    }
    return browserJaSegmenter;
  }

  function renderRubyWordHtml(word, reading) {
    if (!reading || !hasKanji(word)) return escapeHtml(word);
    const segs = splitRubySegments(word, reading);
    return segs
      .map((seg) =>
        seg.rt
          ? `<ruby>${escapeHtml(seg.text)}<rt>${escapeHtml(seg.rt)}</rt></ruby>`
          : escapeHtml(seg.text)
      )
      .join('');
  }

  function condenseClientGloss(raw, maxLen = 8) {
    let s = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!s) return '';
    s = s.replace(/^(?:(?:名|动|他动|自动|形|副|サ变|五段|一段|接续|助词|连体|连词|代|叹|数|他サ|自サ)[・·/\d一二三四五他自サ动名形副]*)\s+/i, '').trim();
    s = s.replace(/[（(][^）)]*[）)]/g, '').trim();
    const first = s.split(/[；;。，,/\n]/)[0].trim();
    const out = first || s;
    if (!out || hasJapaneseKana(out)) return '';
    return out.length <= maxLen ? out : out.slice(0, maxLen);
  }

  function renderTokenizedJapanese(text, jaTokens) {
    let tokens = Array.isArray(jaTokens) && jaTokens.length ? jaTokens : null;
    if (!tokens) {
      // Lightweight browser fallback if server tokens were absent
      const segments = String(text || '').split(/(`[^`\n]+`)/g);
      tokens = [];
      const segm = getBrowserJaSegmenter();
      for (const seg of segments) {
        if (seg.startsWith('`') && seg.endsWith('`') && seg.length >= 2) {
          tokens.push({ w: seg, isCode: true });
        } else if (segm) {
          for (const piece of segm.segment(seg)) {
            if (!piece.segment) continue;
            tokens.push({
              w: piece.segment,
              wordLike: Boolean(
                piece.isWordLike && /[\u3040-\u309f\u30a0-\u30ff\u4e00-\u9fffー々]/.test(piece.segment)
              ),
            });
          }
        } else {
          tokens.push({ w: seg });
        }
      }
    }

    let html = '';
    for (const tok of tokens) {
      const w = String(tok?.w || '');
      if (!w) continue;
      if (tok.isCode) {
        const inner = w.startsWith('`') && w.endsWith('`') && w.length >= 2 ? w.slice(1, -1) : w;
        html += `<code>${escapeHtml(inner)}</code>`;
        continue;
      }
      if (tok.wordLike) {
        const vHit = resolveVocabMatch(w, 'ja');
        const hint = !vHit && state.settings.showCoreHints ? resolveCoreHint(w, 'ja') : null;
        const reading = tok.r || vHit?.reading || hint?.reading || '';
        const gloss =
          String(tok.g || '').trim() ||
          condenseClientGloss(vHit?.meaning || hint?.gloss || '');
        let cls = 'w-tok';
        let title = '';
        if (vHit) {
          cls += ` w-vocab-${vHit.mastery || 'new'}`;
          const rPart = vHit.reading ? ` (${vHit.reading})` : '';
          title = `[生词本] ${vHit.word}${rPart} ${vHit.meaning || ''}`.trim();
        } else if (hint) {
          cls += ' w-core-hint';
          const rPart = hint.reading ? ` (${hint.reading})` : '';
          title = `高频词: ${w}${rPart} ${hint.gloss}（点击查词收藏）`;
        } else if (gloss) {
          const rPart = reading ? ` (${reading})` : '';
          title = `${w}${rPart} · ${gloss}（点击查词收藏）`;
        }
        const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
        const readAttr = reading ? ` data-reading="${escapeHtml(reading)}"` : '';
        const glossAttr = gloss ? ` data-gloss="${escapeHtml(gloss)}"` : '';
        html += `<span class="${cls}" data-word="${escapeHtml(w)}"${readAttr}${glossAttr}${titleAttr}>${renderRubyWordHtml(w, reading)}</span>`;
      } else {
        html += escapeHtml(w).replace(/\n/g, '<br>');
      }
    }
    return html;
  }
  function renderTokenizedEnglish(text) {
    // Split out inline `code` spans first so code identifiers stay untouched
    const segments = String(text || '').split(/(`[^`\n]+`)/g);
    let html = '';
    for (const seg of segments) {
      if (seg.startsWith('`') && seg.endsWith('`') && seg.length >= 2) {
        html += `<code>${escapeHtml(seg.slice(1, -1))}</code>`;
        continue;
      }
      // Tokenize English words while preserving punctuation, spaces, and newlines
      const parts = seg.split(/([A-Za-z][A-Za-z'-]*)/g);
      for (const part of parts) {
        if (!part) continue;
        if (/^[A-Za-z][A-Za-z'-]*$/.test(part)) {
          const vHit = resolveVocabMatch(part);
          const hint = !vHit && state.settings.showCoreHints ? resolveCoreHint(part) : null;
          let cls = 'w-tok';
          let title = '';
          if (vHit) {
            cls += ` w-vocab-${vHit.mastery || 'new'}`;
            title = `[生词本] ${vHit.meaning || vHit.word}`;
          } else if (hint) {
            cls += ' w-core-hint';
            title = `高频词: ${hint.gloss}（点击查词收藏）`;
          }
          const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
          html += `<span class="${cls}" data-word="${escapeHtml(part)}"${titleAttr}>${escapeHtml(part)}</span>`;
        } else {
          html += escapeHtml(part).replace(/\n/g, '<br>');
        }
      }
    }
    return html;
  }

  // -------------------------------------------------------------------------
  // Rendering: Header & Tabs
  // -------------------------------------------------------------------------
  const INLINE_MODE_DESCS = {
    original: '零延迟内联展开英文思考原文（不调用翻译接口，纯离线可用），可附带生词与高频词提示。',
    translation: '仅内联展示目标语言译文，最简洁省空间，适合搭配宿主自带折叠英文块。',
    bilingual: '逐段上下双语对照展示，无需点开宿主折叠块即可边读原文边核对译文（默认）。',
  };
  const INLINE_MODE_DESCS_JA = {
    original: '仅内联展示日语思考与日语词汇提示；开启「日语词后附译文」可在每个日语词后一一对应显示译文。',
    translation: '仅内联展示目标语言译文，最简洁省空间，适合快速浏览思考结论。',
    bilingual: '逐段上下展示日语思考与中文译文对照；开启「日语词后附译文」可同时在每个日语词后附对应译文。',
  };

  function resolveInlineMode(mode) {
    return ['original', 'translation', 'bilingual'].includes(mode) ? mode : 'bilingual';
  }

  function renderInlineControlsState() {
    const on = Boolean(state.settings.inlineTranslateEnabled);
    const mode = resolveInlineMode(state.settings.inlineMode);
    const isJa = isJapaneseMode();
    const jaGlossOn = isJa && Boolean(state.settings.inlineJaWordGloss);
    const splitWrap = $('#inline-split-wrap');
    if (splitWrap) {
      splitWrap.classList.toggle('is-on', on);
      const labelEl = splitWrap.querySelector('.tv-pill-label');
      if (labelEl) {
        if (!on) {
          labelEl.textContent = t('inline_off');
        } else if (mode === 'original' && isJa) {
          labelEl.textContent = jaGlossOn
            ? t('inline_mode_original_ja_gloss')
            : t('inline_mode_original_ja');
        } else if (mode === 'bilingual' && jaGlossOn) {
          labelEl.textContent = t('inline_mode_bilingual_gloss');
        } else {
          labelEl.textContent = t(`inline_mode_${mode}`);
        }
      }
    }

    const activeChoice = on ? mode : 'off';
    $$('#inline-mode-menu [data-inline-choice]').forEach((btn) => {
      const selected = btn.dataset.inlineChoice === activeChoice;
      btn.classList.toggle('is-selected', selected);
      btn.setAttribute('aria-checked', String(selected));
    });

    const origChoiceStrong = $('#inline-mode-menu [data-inline-choice="original"] strong');
    const origChoiceSmall = $('#inline-mode-menu [data-inline-choice="original"] small');
    if (origChoiceStrong) origChoiceStrong.textContent = isJa ? '仅日语' : '仅原文';
    if (origChoiceSmall) {
      origChoiceSmall.textContent = isJa
        ? '仅内联展示日语思考（可叠词后译文）'
        : '零延迟展开英文 + 离线词汇提示';
    }
    const biChoiceStrong = $('#inline-mode-menu [data-inline-choice="bilingual"] strong');
    if (biChoiceStrong) biChoiceStrong.textContent = isJa ? '日语 + 译文' : '原文 + 译文';

    const menuJaGlossRow = $('#menu-inline-ja-gloss-row');
    if (menuJaGlossRow) menuJaGlossRow.hidden = !isJa;
    const menuJaGloss = $('#menu-inline-ja-word-gloss');
    if (menuJaGloss) menuJaGloss.checked = Boolean(state.settings.inlineJaWordGloss);

    const menuVocab = $('#menu-inline-vocab-hints');
    if (menuVocab) menuVocab.checked = state.settings.inlineShowVocabHints !== false;
    const menuReview = $('#menu-inline-review-hint');
    if (menuReview) menuReview.checked = state.settings.inlineShowReviewHint !== false;
  }

  function renderHeaderState() {
    applyUiI18n();
    const isJa = isJapaneseMode();

    // Study language switcher
    $$('#study-lang-seg button').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.studyLang === (isJa ? 'ja' : 'en'));
    });

    // Dynamic "EN Only" / "JA Only" label
    const onlySrcBtn = $('#mode-segmented button[data-mode="en"]');
    if (onlySrcBtn) {
      onlySrcBtn.textContent = isJa ? t('mode_ja') : t('mode_en');
      onlySrcBtn.title = isJa ? '仅显示日语思考内容（含假名注音）' : '仅显示英文思考原文';
    }
    const blurBtn = $('#mode-segmented button[data-mode="blur"]');
    if (blurBtn) {
      blurBtn.title = isJa
        ? '中文译文默认高斯模糊遮罩，先读日语、点击揭晓'
        : '译文默认高斯模糊遮罩，先读英文、点击揭晓';
    }

    // Furigana & 1-to-1 word-gloss toggle buttons (only visible in Japanese mode)
    const furiBtn = $('#btn-furigana-toggle');
    if (furiBtn) {
      furiBtn.hidden = !isJa;
      const furiOn = state.settings.showFurigana !== false;
      furiBtn.classList.toggle('is-active', furiOn);
      furiBtn.title = furiOn ? '当前已显示汉字假名注音，点击隐藏' : '当前已隐藏假名注音，点击显示';
    }

    const jaGlossBtn = $('#btn-ja-gloss-toggle');
    if (jaGlossBtn) {
      jaGlossBtn.hidden = !isJa;
      const glossOn = Boolean(state.settings.showJaWordGloss);
      jaGlossBtn.classList.toggle('is-active', glossOn);
      jaGlossBtn.title = glossOn
        ? '当前已在每个日语词后显示对应中文译文（一一对应），点击隐藏'
        : '点击在每个日语词后显示对应中文译文（一一对应）';
    }

    // Dynamic lookup & quick-add placeholders
    const homeInput = $('#home-quick-lookup-input');
    if (homeInput) {
      homeInput.placeholder = isJa
        ? '快查日语词、平假名或罗马音（回车查词）…'
        : '快查英语单词或短语（回车查词）…';
    }
    const quickAddInput = $('#quick-add-word');
    if (quickAddInput) {
      quickAddInput.placeholder = isJa
        ? '手动输入想查/收藏的日语词、假名或罗马音，回车查词收藏…'
        : '手动输入想查/收藏的英文单词或短语，回车查词收藏…';
    }
    const vocabSearch = $('#vocab-search');
    if (vocabSearch) {
      vocabSearch.placeholder = isJa
        ? '搜索日语生词、假名、罗马音或释义…'
        : '搜索生词、释义或例句…';
    }

    renderInlineControlsState();

    const vBadge = $('#badge-vocab');
    if (vBadge) vBadge.textContent = String(state.vocab.stats.total || 0);

    const dBadge = $('#badge-due');
    if (dBadge) {
      const due = state.vocab.stats.dueCount || 0;
      dBadge.textContent = String(due);
      dBadge.hidden = due <= 0;
    }

    // Reading mode buttons
    $$('#mode-segmented button').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.mode === state.settings.readingMode);
    });

    const hintsBtn = $('#btn-hints-toggle');
    if (hintsBtn) hintsBtn.classList.toggle('is-active', Boolean(state.settings.showCoreHints));

    const sortBtn = $('#btn-sort-toggle');
    if (sortBtn) {
      const isDesc = (state.settings.thoughtSortOrder || 'desc') !== 'asc';
      sortBtn.textContent = isDesc ? t('sort_desc') : t('sort_asc');
      sortBtn.classList.toggle('is-active', isDesc);
      sortBtn.title = isDesc
        ? '当前：时间倒序（最新思考在前），点击切为正序'
        : '当前：时间正序（从最早步骤开始），点击切为倒序';
    }

    renderConversationHeader();

    const stream = $('#reader-stream');
    if (stream) {
      stream.classList.remove('tv-mode-bilingual', 'tv-mode-blur', 'tv-mode-en', 'tv-mode-zh');
      stream.classList.add(`tv-mode-${state.settings.readingMode}`);
      stream.classList.toggle('tv-lang-ja', isJa);
      stream.classList.toggle('tv-hide-furigana', isJa && state.settings.showFurigana === false);
      stream.classList.toggle('tv-show-ja-gloss', isJa && Boolean(state.settings.showJaWordGloss));
    }
  }

  function detectHostConversationId() {
    if (typeof window === 'undefined') return '';
    try {
      const fromSidecar =
        (typeof window.sidecar?.conversationId === 'string' && window.sidecar.conversationId.trim()) ||
        (typeof window.sidecar?.getConversationId === 'function' &&
          String(window.sidecar.getConversationId() || '').trim()) ||
        (typeof window.sidecar?.context?.conversationId === 'string' &&
          window.sidecar.context.conversationId.trim()) ||
        '';
      if (fromSidecar) return fromSidecar;
    } catch {
      // ignore
    }
    try {
      const fromQuery = new URLSearchParams(window.location.search).get('conversationId') || '';
      if (fromQuery.trim()) return fromQuery.trim();
    } catch {
      // ignore
    }
    return state.hostMessageConversationId || '';
  }

  function sortBlocksForDisplay(blocks, order = state.settings.thoughtSortOrder || 'desc') {
    const list = Array.isArray(blocks) ? [...blocks] : [];
    const dir = order === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      const ta = Date.parse(a?.createdAt || '');
      const tb = Date.parse(b?.createdAt || '');
      if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) {
        return (ta - tb) * dir;
      }
      return ((a?.stepIndex ?? 0) - (b?.stepIndex ?? 0)) * dir;
    });
    return list;
  }

  function renderConversationHeader() {
    const sel = $('#conv-select');
    const badge = $('#conv-current-badge');
    const titleEl = $('#conv-current-title');
    const scope = state.settings.conversationScope === 'all' ? 'all' : 'current';

    if (scope === 'current') {
      if (sel) sel.hidden = true;
      if (badge) {
        badge.hidden = false;
        const meta =
          state.currentConversation ||
          state.conversations.find((c) => c.id === state.conversationId) ||
          state.conversations[0] ||
          null;
        const isRunning = meta?.runState === 'RUN_STATE_RUNNING';
        badge.classList.toggle('is-running', isRunning);
        const displayTitle =
          meta && meta.title && !meta.isFallbackTitle ? meta.title : t('current_conv_fallback');
        if (titleEl) titleEl.textContent = displayTitle;
        const tipPrefix = state.hostBound ? '跟随当前窗口对话' : '自动跟随活跃对话';
        badge.title = `${tipPrefix}：${displayTitle}${isRunning ? '（运行中）' : ''}`;
      }
      return;
    }

    if (badge) badge.hidden = true;
    if (!sel) return;
    sel.hidden = false;
    if (!state.conversations.length) {
      if (sel.dataset.sig !== 'empty') {
        sel.innerHTML = '<option value="">暂无本地对话记录</option>';
        sel.dataset.sig = 'empty';
      }
      return;
    }
    const sig =
      `${state.conversationId}|` +
      state.conversations
        .map((c) => `${c.id}:${c.runState}:${c.isFallbackTitle ? '1' : '0'}:${c.title}`)
        .join('|');
    if (sel.dataset.sig !== sig) {
      sel.innerHTML = state.conversations
        .map((c) => {
          const running = c.runState === 'RUN_STATE_RUNNING' ? '● ' : '';
          const selected = c.id === state.conversationId ? ' selected' : '';
          const label = c.isFallbackTitle ? t('current_conv_fallback') : c.title;
          return `<option value="${escapeHtml(c.id)}"${selected}>${escapeHtml(running + label)}</option>`;
        })
        .join('');
      sel.dataset.sig = sig;
    }
  }

  function renderMiniReview() {
    const host = $('#home-mini-review');
    if (!host) return;
    const queue = Array.isArray(state.vocab.duePreview) ? state.vocab.duePreview : [];
    const dueCount = Math.max(queue.length, Number(state.vocab.stats.dueCount) || 0);
    const current = queue[0] || null;
    if (current && state.miniReview.currentWord !== current.word) {
      state.miniReview.currentWord = current.word;
      state.miniReview.revealed = false;
    }

    const isJa = isJapaneseMode();
    const sig = [
      state.settings.studyLang || 'en',
      state.miniReview.clearedFlash ? '1' : '0',
      state.miniReview.dismissed ? '1' : '0',
      state.miniReview.expanded ? '1' : '0',
      state.miniReview.revealed ? '1' : '0',
      dueCount,
      current ? `${current.word}:${current.reading || ''}:${current.mastery}:${current.meaning}` : '',
    ].join('|');
    if (host.dataset.sig === sig) return;
    host.dataset.sig = sig;

    if (state.miniReview.clearedFlash && queue.length === 0) {
      host.hidden = false;
      host.classList.add('is-cleared');
      host.innerHTML = `
        <div class="tv-mini-review-strip">
          <div class="tv-mini-review-info">
            <strong style="color:var(--tv-green)">🎉 今日${isJa ? '日语' : ''}待复习已全部清空！</strong>
          </div>
          <button type="button" class="tv-mini-dismiss-btn" data-mrev-act="dismiss" title="关闭" aria-label="关闭">✕</button>
        </div>
      `;
      return;
    }

    host.classList.remove('is-cleared');
    if (dueCount <= 0 || !current || state.miniReview.dismissed) {
      host.hidden = true;
      host.innerHTML = '';
      return;
    }

    host.hidden = false;

    if (!state.miniReview.expanded) {
      host.innerHTML = `
        <div class="tv-mini-review-strip">
          <div class="tv-mini-review-info">
            <span class="tv-mini-due-badge tv-tabular">⏰ 今日${isJa ? '日语' : ''}待复习 ${dueCount} 词</span>
            <span class="tv-mini-preview-word" title="${escapeHtml(current.word)}">${escapeHtml(current.word)}</span>
          </div>
          <div class="tv-mini-review-actions">
            <button type="button" class="tv-btn-primary tv-btn-sm" data-mrev-act="expand">就地刷词</button>
            <button type="button" class="tv-btn-ghost" data-mrev-act="goto-review">完整复习</button>
            <button type="button" class="tv-mini-dismiss-btn" data-mrev-act="dismiss" title="本次会话隐藏" aria-label="隐藏">✕</button>
          </div>
        </div>
      `;
      return;
    }

    const itemLang = current.lang === 'ja' || isJa ? 'ja' : 'en';
    const phone = current.usphone || current.ukphone;
    const masteryLabel =
      current.mastery === 'mastered' ? '已掌握' : current.mastery === 'learning' ? '学习中' : '未熟';
    const phoneticMetaHtml =
      itemLang === 'ja'
        ? `${
            state.miniReview.revealed && current.reading
              ? `<span class="tv-ja-reading">${escapeHtml(current.reading)}</span>`
              : ''
          }${
            state.miniReview.revealed && current.pitchAccent
              ? `<span class="tv-pitch-tag">${escapeHtml(current.pitchAccent)}</span>`
              : ''
          }${
            state.miniReview.revealed && current.romaji
              ? `<span class="tv-ja-romaji">${escapeHtml(current.romaji)}</span>`
              : ''
          }`
        : phone
          ? `<span class="tv-phonetic">/${escapeHtml(phone)}/</span>`
          : '';

    host.innerHTML = `
      <div class="tv-mini-card">
        <div class="tv-mini-card-head">
          <span class="tv-mini-due-badge tv-tabular">⏰ 就地刷词 · 剩余 ${dueCount} 词</span>
          <div class="tv-mini-review-actions">
            <button type="button" class="tv-link-btn" data-mrev-act="goto-review">进入复习页</button>
            <button type="button" class="tv-mini-dismiss-btn" data-mrev-act="collapse" title="收起为胶囊" aria-label="收起">▴</button>
          </div>
        </div>
        <div class="tv-mini-card-word-row">
          <span class="tv-mini-card-word">${escapeHtml(current.word)}</span>
          ${phoneticMetaHtml}
          <button type="button" class="tv-icon-btn" data-mrev-act="speak" data-word="${escapeHtml(current.word)}" data-lang="${itemLang}" title="朗读发音">🔊</button>
          <span class="tv-mastery-pill tv-mastery-${escapeHtml(current.mastery || 'new')}">${masteryLabel}</span>
        </div>
        ${
          current.exampleEn
            ? `<div class="tv-mini-card-example">${highlightWordInSentence(current.exampleEn, current.word, itemLang)}</div>`
            : ''
        }
        ${
          !state.miniReview.revealed
            ? `<button type="button" class="tv-btn-primary tv-btn-sm" data-mrev-act="reveal" style="width:100%">显示${itemLang === 'ja' ? '读音与释义' : '释义'}</button>`
            : `<div class="tv-mini-card-answer">
                <div class="tv-mini-card-meaning">${renderMeaningHtml(current.pos, current.meaning)}</div>
                <div class="tv-mini-rate-row">
                  <button type="button" class="tv-mini-rate-btn tv-mini-rate-again" data-mrev-rate="again">重来</button>
                  <button type="button" class="tv-mini-rate-btn tv-mini-rate-hard" data-mrev-rate="hard">困难</button>
                  <button type="button" class="tv-mini-rate-btn tv-mini-rate-good" data-mrev-rate="good">良好</button>
                  <button type="button" class="tv-mini-rate-btn tv-mini-rate-easy" data-mrev-rate="easy">简单</button>
                </div>
              </div>`
        }
      </div>
    `;
  }

  async function submitMiniReviewRating(word, rating) {
    try {
      const lang = state.settings.studyLang || 'en';
      const res = await apiFetch('/api/vocab/review', {
        method: 'POST',
        body: { word, rating, lang },
      });
      state.vocab.stats = res.stats || state.vocab.stats;
      state.vocab.duePreview = Array.isArray(res.duePreview) ? res.duePreview : [];
      const idx = state.vocab.items.findIndex((it) => it.word.toLowerCase() === word.toLowerCase());
      if (idx >= 0 && res.item) state.vocab.items[idx] = res.item;
      state.miniReview.revealed = false;
      state.miniReview.currentWord = '';

      if (state.vocab.duePreview.length === 0) {
        state.miniReview.expanded = false;
        state.miniReview.clearedFlash = true;
        clearTimeout(state.miniReview.clearedTimer);
        state.miniReview.clearedTimer = setTimeout(() => {
          state.miniReview.clearedFlash = false;
          renderMiniReview();
        }, 2800);
      }
      renderHeaderState();
      renderMiniReview();
      if (rating === 'again') {
        showToast(`「${word}」已记为重来，10 分钟后复现`);
      }
    } catch (err) {
      showToast(`提交复习失败：${err.message}`);
    }
  }

  // -------------------------------------------------------------------------
  // Rendering: Tab 1 (Thinking Reader)
  // -------------------------------------------------------------------------
  function renderReader() {
    renderHeaderState();
    renderMiniReview();
    const container = $('#reader-stream');
    const statusEl = $('#reader-status');
    if (!container) return;

    const { blocks, engine, translationError } = state.thoughts;
    if (statusEl) {
      if (state.isLoadingThoughts) {
        statusEl.textContent = '同步翻译中…';
      } else if (translationError) {
        statusEl.textContent = '翻译受限（离线查词可用）';
      } else if (blocks.length) {
        statusEl.textContent = `${blocks.length} 段思考 · ${engine === 'cache' ? '缓存秒出' : engine || '就绪'}`;
      } else {
        statusEl.textContent = '';
      }
    }

    const isJa = isJapaneseMode();
    if (!blocks.length) {
      const langDesc = isJa ? '日语（含假名注音）与中文全量对照' : '英文思考过程与中文全量翻译';
      const hintText =
        state.settings.conversationScope === 'all'
          ? `在左侧向 Antigravity 发送消息后，这里会实时同步${langDesc}。你也可以在顶部下拉框切换查看历史会话。`
          : `在左侧向 Antigravity 发送消息后，这里会实时同步当前窗口对话的${langDesc}。如需切换查看全部历史会话，可在「设置」中调整对话显示范围。`;
      container.innerHTML = `
        <div class="tv-empty">
          <div class="tv-empty-title">当前会话还没有检测到思考过程</div>
          <div>${hintText}</div>
        </div>
      `;
      return;
    }

    const isBlur = state.settings.readingMode === 'blur';
    const orderedBlocks = sortBlocksForDisplay(blocks, state.settings.thoughtSortOrder);
    const html = orderedBlocks
      .map((block) => {
        const vocabHitHtml =
          block.vocabHits && block.vocabHits.length
            ? `<span class="tv-vocab-hit-tag" title="${escapeHtml(block.vocabHits.map((h) => h.word).join(', '))}">复现 ${block.vocabHits.length} 生词</span>`
            : '';
        const canPeekRawEn =
          isJa &&
          block.sourceLang !== 'ja' &&
          block.paragraphs.some((p) => !p.isCode && p.en && p.study && p.en !== p.study);
        const showRawEn = canPeekRawEn && state.expandedRawEnSteps.has(block.stepIndex);

        const parasHtml = block.paragraphs
          .map((p, idx) => {
            if (p.isCode) {
              const codeText = p.en.replace(/^```[^\n]*\n?/, '').replace(/\n?```$/, '');
              return `<div class="tv-para-group"><pre class="tv-para-code"><code>${escapeHtml(codeText)}</code></pre></div>`;
            }
            const blurKey = `${block.stepIndex}:${idx}`;
            const revealed = state.revealedBlurKeys.has(blurKey);
            const blurCls = isBlur ? (revealed ? ' is-blurred is-revealed' : ' is-blurred') : '';
            const zhHtml = p.zh
              ? `<div class="tv-para-zh${blurCls}" data-blur-key="${escapeHtml(blurKey)}"><span class="tv-zh-text">${escapeHtml(p.zh).replace(/\n/g, '<br>')}</span></div>`
              : '';
            const studyHtml = isJa
              ? `<div class="tv-para-en tv-para-ja">${renderTokenizedJapanese(p.study || p.en, p.jaTokens)}</div>`
              : `<div class="tv-para-en">${renderTokenizedEnglish(p.en)}</div>`;
            const rawEnHtml =
              showRawEn && p.en && p.en !== p.study
                ? `<div class="tv-raw-en-box"><span class="tv-raw-en-label">EN</span>${escapeHtml(p.en).replace(/\n/g, '<br>')}</div>`
                : '';

            return `
              <div class="tv-para-group" data-step="${block.stepIndex}" data-pidx="${idx}">
                ${studyHtml}
                ${zhHtml}
                ${rawEnHtml}
              </div>
            `;
          })
          .join('');

        const isSpeakingThis = state.readingStepIndex === block.stepIndex;
        const rawEnBtnHtml = canPeekRawEn
          ? `<button type="button" class="tv-chip${showRawEn ? ' is-active' : ''}" data-toggle-raw-en="${block.stepIndex}" title="展开或收起该步骤的原始英文思考，方便核对技术表述">EN 原文</button>`
          : '';
        return `
          <article class="tv-block-card" data-step="${block.stepIndex}">
            <div class="tv-block-head">
              <div class="tv-block-meta">
                <span class="tv-step-num">Step #${block.stepIndex}</span>
                ${block.model ? `<span class="tv-meta-tag">${escapeHtml(shortModelName(block.model))}</span>` : ''}
                <span class="tv-meta-tag tv-tabular">${block.wordCount} ${isJa ? '字' : '词'}</span>
                ${block.createdAt ? `<span class="tv-meta-tag tv-tabular">${escapeHtml(formatShortTime(block.createdAt))}</span>` : ''}
                ${vocabHitHtml}
              </div>
              <div class="tv-block-actions">
                ${rawEnBtnHtml}
                <button type="button" class="tv-chip${isSpeakingThis ? ' is-active' : ''}" data-speak-step="${block.stepIndex}" title="${isJa ? '整段朗读本步骤日语思考过程' : '整段朗读本步骤英文思考过程'}">${isSpeakingThis ? t('stop_block') : t('speak_block')}</button>
              </div>
            </div>
            <div class="tv-block-body">${parasHtml}</div>
          </article>
        `;
      })
      .join('');

    container.innerHTML = html;
  }

  // -------------------------------------------------------------------------
  // Rendering: Tab 2 (Vocabulary Book)
  // -------------------------------------------------------------------------
  function renderVocab() {
    renderHeaderState();
    const isJa = isJapaneseMode();
    const { items, stats, filter, search } = state.vocab;
    $('#stat-total').textContent = String(stats.total || 0);
    $('#stat-due').textContent = String(stats.dueCount || 0);
    $('#stat-mastered').textContent = String(stats.masteredCount || 0);
    $('#stat-lookups').textContent = String(stats.totalLookups || 0);

    $$('#vocab-filter-pills button').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.filter === filter);
    });

    const q = search.trim().toLowerCase();
    const filtered = items.filter((it) => {
      if (filter !== 'all' && it.mastery !== filter) return false;
      if (!q) return true;
      const hay = `${it.word} ${it.reading || ''} ${it.romaji || ''} ${it.meaning} ${it.note || ''} ${it.examples?.[0]?.en || ''}`.toLowerCase();
      return hay.includes(q);
    });

    const listEl = $('#vocab-list');
    if (!filtered.length) {
      listEl.innerHTML = `
        <div class="tv-empty">
          <div class="tv-empty-title">${items.length ? '没有匹配的生词' : `${isJa ? '日语' : '英语'}生词本还是空的`}</div>
          <div>在「思考伴读」中单击任意${isJa ? '日语词汇' : '英文单词'}，或右键点击选择「加入生词本」，系统会自动连同原 AI 思考例句一起收录。</div>
        </div>
      `;
      return;
    }

    const masteryLabel = { new: '未熟', learning: '学习中', mastered: '已掌握' };

    listEl.innerHTML = filtered
      .map((it) => {
        const itemLang = it.lang === 'ja' || isJa ? 'ja' : 'en';
        const phone = it.usphone || it.ukphone;
        const ex = it.examples?.[0];
        const nextBtnLabel = it.mastery === 'mastered' ? '移回学习' : '标记已熟';
        const nextMastery = it.mastery === 'mastered' ? 'learning' : 'mastered';
        const tags = (it.examTags || [])
          .slice(0, 4)
          .map((t) => `<span class="tv-exam-tag">${escapeHtml(t)}</span>`)
          .join('');

        const metaHtml =
          itemLang === 'ja'
            ? `<span class="tv-ja-meta-row">
                ${it.reading ? `<span class="tv-ja-reading">${escapeHtml(it.reading)}</span>` : ''}
                ${it.pitchAccent ? `<span class="tv-pitch-tag">${escapeHtml(it.pitchAccent)}</span>` : ''}
                ${it.romaji ? `<span class="tv-ja-romaji">${escapeHtml(it.romaji)}</span>` : ''}
              </span>`
            : phone
              ? `<span class="tv-phonetic">/${escapeHtml(phone)}/</span>`
              : '';

        return `
          <article class="tv-vocab-card" data-vword="${escapeHtml(it.word)}">
            <div class="tv-vocab-head">
              <div class="tv-vocab-word-row">
                <span class="tv-vocab-word">${escapeHtml(it.word)}</span>
                ${metaHtml}
                <button type="button" class="tv-icon-btn" data-vact="speak" data-word="${escapeHtml(it.word)}" data-lang="${itemLang}" title="朗读发音">🔊</button>
              </div>
              <span class="tv-mastery-pill tv-mastery-${escapeHtml(it.mastery || 'new')}">${masteryLabel[it.mastery] || '未熟'}</span>
            </div>
            ${tags ? `<div class="tv-exam-tags" style="margin-bottom:6px">${tags}</div>` : ''}
            <div class="tv-vocab-meaning">${renderMeaningHtml(it.pos, it.meaning)}</div>
            ${
              ex?.en
                ? `<div class="tv-vocab-example">
                    <div>${highlightWordInSentence(ex.en, it.word, itemLang)}</div>
                    ${ex.zh ? `<div class="tv-vocab-example-zh">${escapeHtml(ex.zh)}</div>` : ''}
                  </div>`
                : ''
            }
            <div class="tv-vocab-foot">
              <span class="tv-tabular">查词 ${it.lookupCount || 1} 次 · 复习 ${it.sm2?.repetitions || 0} 次</span>
              <div class="tv-vocab-foot-actions">
                <button type="button" class="tv-btn-ghost" data-vact="mastery" data-word="${escapeHtml(it.word)}" data-next="${nextMastery}">${nextBtnLabel}</button>
                <button type="button" class="tv-btn-ghost tv-btn-danger" data-vact="delete" data-word="${escapeHtml(it.word)}">删除</button>
              </div>
            </div>
          </article>
        `;
      })
      .join('');
  }

  // -------------------------------------------------------------------------
  // Rendering: Tab 3 (SM-2 Flashcards & Dictation Review)
  // -------------------------------------------------------------------------
  function rebuildReviewQueue() {
    const now = Date.now();
    const all = [...state.vocab.items];
    const list =
      state.review.scope === 'due'
        ? all.filter((it) => (it.sm2?.nextReviewAt || 0) <= now)
        : all;

    list.sort((a, b) => (a.sm2?.nextReviewAt || 0) - (b.sm2?.nextReviewAt || 0));
    state.review.queue = list;
    state.review.index = 0;
    state.review.revealed = false;
    state.review.dictationInput = '';
    state.review.dictationChecked = false;
    state.review.dictationCorrect = false;
    state.review.dictationHintLen = 0;
    state.review.sessionDone = 0;
  }

  function renderSpellingDiff(expected, actual) {
    const exp = String(expected || '').trim();
    const act = String(actual || '').trim();
    let out = '';
    for (let i = 0; i < exp.length; i += 1) {
      const ok = (act[i] || '').toLowerCase() === exp[i].toLowerCase();
      out += `<span class="${ok ? 'tv-ch-ok' : 'tv-ch-err'}">${escapeHtml(exp[i])}</span>`;
    }
    return out;
  }

  function renderReview() {
    renderHeaderState();
    $$('#review-mode-seg button').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.rmode === state.review.mode);
    });
    $('#btn-review-due').classList.toggle('is-active', state.review.scope === 'due');
    $('#btn-review-all').classList.toggle('is-active', state.review.scope === 'all');

    const stage = $('#review-stage');
    if (!stage) return;

    const isJa = isJapaneseMode();
    if (!state.vocab.items.length) {
      stage.innerHTML = `
        <div class="tv-empty">
          <div class="tv-empty-title">先去「思考伴读」收藏几个${isJa ? '日语' : '英语'}生词吧</div>
          <div>收藏的单词会连同 AI 思考里的真实${isJa ? '日语' : '英文'}例句一起进入艾宾浩斯遗忘曲线复习队列。</div>
        </div>
      `;
      return;
    }

    if (!state.review.queue.length || state.review.index >= state.review.queue.length) {
      stage.innerHTML = `
        <div class="tv-empty">
          <div class="tv-empty-title">${state.review.sessionDone > 0 ? `🎉 本轮已完成 ${state.review.sessionDone} 个${isJa ? '日语' : ''}单词复习！` : `🎉 今日${isJa ? '日语' : ''}待复习队列已清空！`}</div>
          <div style="margin-bottom:14px">遗忘曲线已自动安排下次复习时间，你也可以切换到「自由刷词」继续巩固。</div>
          <button type="button" class="tv-btn-primary" id="btn-start-free-review">进入自由刷词模式</button>
        </div>
      `;
      $('#btn-start-free-review')?.addEventListener('click', () => {
        state.review.scope = 'all';
        rebuildReviewQueue();
        renderReview();
      });
      return;
    }

    const total = state.review.queue.length;
    const current = state.review.queue[state.review.index];
    const itemLang = current.lang === 'ja' || isJa ? 'ja' : 'en';
    const pct = Math.round(((state.review.index + 1) / total) * 100);
    const ex = current.examples?.[0];
    const phone = current.usphone || current.ukphone;

    if (state.review.mode === 'flashcard') {
      const jaMetaAnswer =
        itemLang === 'ja' && (current.reading || current.romaji || current.pitchAccent)
          ? `<div class="tv-ja-answer-meta">
              ${current.reading ? `<span class="tv-ja-reading">${escapeHtml(current.reading)}</span>` : ''}
              ${current.pitchAccent ? `<span class="tv-pitch-tag">${escapeHtml(current.pitchAccent)}</span>` : ''}
              ${current.romaji ? `<span class="tv-ja-romaji">${escapeHtml(current.romaji)}</span>` : ''}
            </div>`
          : '';
      const jlptTagsHtml =
        itemLang === 'ja' && current.examTags?.length
          ? `<div class="tv-exam-tags" style="justify-content:center;margin-bottom:8px">${current.examTags.map((t) => `<span class="tv-exam-tag">${escapeHtml(t)}</span>`).join('')}</div>`
          : '';

      stage.innerHTML = `
        <div class="tv-study-card">
          <div class="tv-study-progress">
            <span class="tv-tabular">进度 ${state.review.index + 1} / ${total}</span>
            <div class="tv-progress-track"><div class="tv-progress-fill" style="width:${pct}%"></div></div>
            <span class="tv-mastery-pill tv-mastery-${escapeHtml(current.mastery || 'new')}">${current.mastery === 'mastered' ? '已掌握' : current.mastery === 'learning' ? '学习中' : '未熟'}</span>
          </div>

          <div class="tv-flash-word">${escapeHtml(current.word)}</div>
          <div class="tv-flash-phonetic">
            ${itemLang === 'en' && phone ? `<span class="tv-phonetic">/${escapeHtml(phone)}/</span>` : ''}
            <button type="button" class="tv-speak-pill" id="btn-flash-speak">🔊 朗读发音</button>
          </div>

          ${
            ex?.en
              ? `<div class="tv-flash-context">${highlightWordInSentence(ex.en, current.word, itemLang)}</div>`
              : ''
          }

          ${
            !state.review.revealed
              ? `<div style="text-align:center">
                  <button type="button" class="tv-btn-primary" id="btn-flash-reveal" style="width:100%">显示${itemLang === 'ja' ? '假名读音与中文释义' : '中文释义'}（空格键）</button>
                </div>`
              : `<div class="tv-flash-answer">
                  ${jaMetaAnswer}
                  ${jlptTagsHtml}
                  <div class="tv-flash-meaning">${renderMeaningHtml(current.pos, current.meaning)}</div>
                  ${ex?.zh ? `<div class="tv-muted" style="margin-bottom:6px">例句译文：${escapeHtml(ex.zh)}</div>` : ''}
                  ${current.note ? `<div class="tv-muted">笔记：${escapeHtml(current.note)}</div>` : ''}
                  <div class="tv-rating-grid">
                    <button type="button" class="tv-rate-btn tv-rate-again" data-rate="again"><strong>重来 (1)</strong><span>10 分钟内</span></button>
                    <button type="button" class="tv-rate-btn tv-rate-hard" data-rate="hard"><strong>困难 (2)</strong><span>较快复习</span></button>
                    <button type="button" class="tv-rate-btn tv-rate-good" data-rate="good"><strong>良好 (3)</strong><span>正常间隔</span></button>
                    <button type="button" class="tv-rate-btn tv-rate-easy" data-rate="easy"><strong>简单 (4)</strong><span>延长间隔</span></button>
                  </div>
                </div>`
          }
        </div>
      `;

      $('#btn-flash-speak')?.addEventListener('click', () => playPronunciation(current.word, { lang: itemLang }));
      $('#btn-flash-reveal')?.addEventListener('click', () => {
        state.review.revealed = true;
        renderReview();
        playPronunciation(current.word, { lang: itemLang });
      });
      $$('.tv-rate-btn').forEach((btn) => {
        btn.addEventListener('click', () => submitReviewRating(current.word, btn.dataset.rate));
      });
      return;
    }

    // Dictation / Spelling Mode (supports forgiving Kanji / Kana / Romaji for Japanese)
    const jaHintTarget = itemLang === 'ja' ? (current.reading || current.word) : current.word;
    const hintPrefix =
      state.review.dictationHintLen > 0
        ? itemLang === 'ja'
          ? (() => {
              const kanaPart =
                jaHintTarget.slice(0, state.review.dictationHintLen) +
                '・'.repeat(Math.max(0, jaHintTarget.length - state.review.dictationHintLen));
              const romBase = current.romaji || (current.reading ? kanaToRomaji(current.reading) : '');
              const romLen = Math.min(romBase.length, state.review.dictationHintLen * 2);
              const romPart = romBase ? ` / ${romBase.slice(0, romLen)}${'·'.repeat(Math.max(0, romBase.length - romLen))}` : '';
              return `${kanaPart}${romPart}`;
            })()
          : current.word.slice(0, state.review.dictationHintLen) +
            '·'.repeat(Math.max(0, current.word.length - state.review.dictationHintLen))
        : '';

    const dictationResultHtml = state.review.dictationChecked
      ? itemLang === 'ja'
        ? `<div class="tv-flash-answer">
            <div class="tv-spell-diff" style="color:${state.review.dictationCorrect ? 'var(--tv-green)' : 'var(--tv-rose)'}">
              ${state.review.dictationCorrect ? '✓ ' : '✕ '}${escapeHtml(current.word)}
            </div>
            <div class="tv-ja-answer-meta" style="margin-top:6px">
              ${current.reading ? `<span class="tv-ja-reading">${escapeHtml(current.reading)}</span>` : ''}
              ${current.pitchAccent ? `<span class="tv-pitch-tag">${escapeHtml(current.pitchAccent)}</span>` : ''}
              ${current.romaji ? `<span class="tv-ja-romaji">${escapeHtml(current.romaji)}</span>` : ''}
            </div>
            ${!state.review.dictationCorrect ? `<div class="tv-muted" style="text-align:center;margin-top:4px">你的输入：${escapeHtml(state.review.dictationInput || '（空）')}</div>` : ''}
            <div style="text-align:center;margin-top:10px">
              ${
                state.review.dictationCorrect
                  ? `<button type="button" class="tv-btn-primary" id="btn-dict-next-good">✓ 回答正确，进入下一个</button>`
                  : `<div style="display:flex;gap:8px;justify-content:center">
                      <button type="button" class="tv-btn-ghost" id="btn-dict-retry">重新输入</button>
                      <button type="button" class="tv-btn-primary" id="btn-dict-next-again">记为「重来」并继续</button>
                    </div>`
              }
            </div>
          </div>`
        : `<div class="tv-flash-answer">
            <div class="tv-spell-diff">${renderSpellingDiff(current.word, state.review.dictationInput)}</div>
            <div style="text-align:center;margin-top:10px">
              ${
                state.review.dictationCorrect
                  ? `<button type="button" class="tv-btn-primary" id="btn-dict-next-good">✓ 拼写正确，进入下一个</button>`
                  : `<div style="display:flex;gap:8px;justify-content:center">
                      <button type="button" class="tv-btn-ghost" id="btn-dict-retry">重新拼写</button>
                      <button type="button" class="tv-btn-primary" id="btn-dict-next-again">记为「重来」并继续</button>
                    </div>`
              }
            </div>
          </div>`
      : '';

    stage.innerHTML = `
      <div class="tv-study-card">
        <div class="tv-study-progress">
          <span class="tv-tabular">听写 ${state.review.index + 1} / ${total}</span>
          <div class="tv-progress-track"><div class="tv-progress-fill" style="width:${pct}%"></div></div>
          <span>${jaHintTarget.length} ${itemLang === 'ja' ? '假名/字' : '字母'}</span>
        </div>

        <div style="text-align:center;margin:10px 0 12px">
          <button type="button" class="tv-speak-pill" id="btn-dict-speak" style="font-size:13px;padding:6px 14px">🔊 播放单词读音</button>
        </div>

        <div class="tv-flash-meaning" style="text-align:center">${renderMeaningHtml(current.pos, current.meaning || '（听音拼写）')}</div>
        ${hintPrefix ? `<div class="tv-muted" style="text-align:center;font-family:var(--tv-font-mono);margin:4px 0">提示：${escapeHtml(hintPrefix)}</div>` : ''}

        ${
          ex?.en
            ? `<div class="tv-flash-context" style="margin-top:10px">
                <div>${maskWordInSentence(ex.en, current.word, itemLang)}</div>
                ${ex.zh ? `<div class="tv-vocab-example-zh">${escapeHtml(ex.zh)}</div>` : ''}
              </div>`
            : ''
        }

        <form id="dictation-form" class="tv-dictation-form">
          <input id="dictation-input" class="tv-input" type="text" value="${escapeHtml(state.review.dictationInput)}" placeholder="${itemLang === 'ja' ? '输入日语汉字、平假名、片假名或罗马音，回车核对…' : '输入你听到的英文单词，回车核对…'}" autocomplete="off" spellcheck="false">
          <button type="submit" class="tv-btn-primary">核对</button>
          <button type="button" id="btn-dict-hint" class="tv-btn-ghost">提示</button>
        </form>

        ${dictationResultHtml}
      </div>
    `;

    $('#btn-dict-speak')?.addEventListener('click', () => playPronunciation(current.word, { lang: itemLang }));
    $('#btn-dict-hint')?.addEventListener('click', () => {
      const step = itemLang === 'ja' ? 1 : 2;
      state.review.dictationHintLen = Math.min(jaHintTarget.length, state.review.dictationHintLen + step);
      renderReview();
    });
    $('#dictation-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = ($('#dictation-input')?.value || '').trim();
      state.review.dictationInput = val;
      state.review.dictationChecked = true;
      state.review.dictationCorrect =
        itemLang === 'ja'
          ? isJapaneseDictationMatch(val, current)
          : val.toLowerCase() === current.word.trim().toLowerCase();
      renderReview();
    });
    $('#btn-dict-retry')?.addEventListener('click', () => {
      state.review.dictationInput = '';
      state.review.dictationChecked = false;
      renderReview();
      $('#dictation-input')?.focus();
    });
    $('#btn-dict-next-good')?.addEventListener('click', () =>
      submitReviewRating(current.word, state.review.dictationHintLen > 0 ? 'hard' : 'good')
    );
    $('#btn-dict-next-again')?.addEventListener('click', () => submitReviewRating(current.word, 'again'));

    if (!state.review.dictationChecked) {
      $('#dictation-input')?.focus();
    }
  }

  async function submitReviewRating(word, rating) {
    try {
      const lang = state.settings.studyLang || 'en';
      const res = await apiFetch('/api/vocab/review', {
        method: 'POST',
        body: { word, rating, lang },
      });
      state.vocab.stats = res.stats;
      if (Array.isArray(res.duePreview)) state.vocab.duePreview = res.duePreview;
      const idx = state.vocab.items.findIndex((it) => it.word.toLowerCase() === word.toLowerCase());
      if (idx >= 0 && res.item) state.vocab.items[idx] = res.item;

      if (rating === 'again') {
        // Re-append to end of current review session so user sees it again
        const cur = state.review.queue[state.review.index];
        if (cur) state.review.queue.push(res.item || cur);
      } else {
        state.review.sessionDone += 1;
      }

      state.review.index += 1;
      state.review.revealed = false;
      state.review.dictationInput = '';
      state.review.dictationChecked = false;
      state.review.dictationCorrect = false;
      state.review.dictationHintLen = 0;
      renderReview();
      if (state.review.mode === 'dictation' && state.review.queue[state.review.index]) {
        const nextItem = state.review.queue[state.review.index];
        playPronunciation(nextItem.word, { lang: nextItem.lang || lang });
      }
    } catch (err) {
      showToast(`提交复习记录失败: ${err.message}`);
    }
  }

  // -------------------------------------------------------------------------
  // Rendering: Tab 4 (Settings)
  // -------------------------------------------------------------------------
  function applySettingsInlineUiState(enabled, mode) {
    const resolved = resolveInlineMode(mode);
    const isJa = ($('#set-study-lang')?.value || state.settings.studyLang) === 'ja';
    const seg = $('#set-inline-mode-seg');
    if (seg) {
      seg.dataset.selectedMode = resolved;
      seg.querySelectorAll('button[data-inline-mode]').forEach((btn) => {
        const m = btn.dataset.inlineMode;
        btn.classList.toggle('is-active', m === resolved);
        if (m === 'original') btn.textContent = isJa ? '日语' : '原文';
        else if (m === 'bilingual') btn.textContent = isJa ? '日语+译文' : '原文+译文';
      });
    }
    const descEl = $('#info-inline-mode-desc');
    const descMap = isJa ? INLINE_MODE_DESCS_JA : INLINE_MODE_DESCS;
    if (descEl) descEl.textContent = descMap[resolved] || descMap.bilingual;
    const subBox = $('#set-inline-suboptions');
    if (subBox) subBox.classList.toggle('is-disabled', !enabled);
  }

  function renderSettingsForm() {
    const s = state.settings;
    const studyLangEl = $('#set-study-lang');
    if (studyLangEl) studyLangEl.value = s.studyLang === 'ja' ? 'ja' : 'en';
    const furiEl = $('#set-show-furigana');
    if (furiEl) furiEl.checked = s.showFurigana !== false;
    const jaGlossEl = $('#set-show-ja-word-gloss');
    if (jaGlossEl) jaGlossEl.checked = Boolean(s.showJaWordGloss);
    $('#set-conversation-scope').value = s.conversationScope === 'all' ? 'all' : 'current';
    $('#set-thought-sort').value = s.thoughtSortOrder === 'asc' ? 'asc' : 'desc';
    const autoCheckEl = $('#set-auto-check-updates');
    if (autoCheckEl) autoCheckEl.checked = s.autoCheckUpdates !== false;
    $('#set-inline-enabled').checked = Boolean(s.inlineTranslateEnabled);
    const inlineJaGlossEl = $('#set-inline-ja-word-gloss');
    if (inlineJaGlossEl) inlineJaGlossEl.checked = Boolean(s.inlineJaWordGloss);
    const vocabHintEl = $('#set-inline-vocab-hints');
    if (vocabHintEl) vocabHintEl.checked = s.inlineShowVocabHints !== false;
    const reviewHintEl = $('#set-inline-review-hint');
    if (reviewHintEl) reviewHintEl.checked = s.inlineShowReviewHint !== false;
    $('#set-inline-maxchars').value = String(s.inlineMaxChars || 2400);
    applySettingsInlineUiState(Boolean(s.inlineTranslateEnabled), s.inlineMode);
    $('#set-theme-mode').value = s.themeMode || 'auto';
    $('#set-ui-lang').value = s.uiLang || 'auto';
    $('#set-target-lang').value = s.targetLang || 'zh-CN';
    $('#set-voice-engine').value = s.voiceEngine || 'auto';
    $('#set-accent').value = ['us', 'uk', 'au'].includes(s.accent) ? s.accent : 'us';
    $('#set-speech-rate').value = String(s.speechRate || 1);
    $('#system-voice-field').hidden = (s.voiceEngine || 'auto') !== 'system';
    populateSystemVoiceSelect();
    const jaVoiceEl = $('#set-ja-voice-engine');
    if (jaVoiceEl) jaVoiceEl.value = s.jaVoiceEngine || 'auto';
    const jaSysField = $('#ja-system-voice-field');
    if (jaSysField) jaSysField.hidden = (s.jaVoiceEngine || 'auto') !== 'system';
    populateJapaneseSystemVoiceSelect();
    $('#set-autospeak').checked = Boolean(s.autoSpeak);
    $('#set-core-hints').checked = Boolean(s.showCoreHints);
    $('#set-provider').value = s.provider === 'llm' ? 'llm' : 'free';

    $('#set-llm-protocol').value = s.llm?.protocol === 'gemini' ? 'gemini' : 'openai';
    $('#set-llm-base').value = s.llm?.baseUrl || '';
    $('#set-llm-model').value = s.llm?.model || '';
    $('#set-llm-key').value = s.llm?.apiKey || '';

    $('#set-proxy-mode').value = s.proxy?.mode || 'auto';
    $('#set-proxy-url').value = s.proxy?.url || '';
    $('#custom-proxy-field').hidden = (s.proxy?.mode || 'auto') !== 'custom';
    syncHostTheme();
    renderUpdateUI();
  }

  // -------------------------------------------------------------------------
  // Plugin Soft-Update UI & Auto-Restart Reconnect Loop
  // -------------------------------------------------------------------------
  function applyUpdateStatePayload(payload) {
    if (!payload || typeof payload !== 'object') return;
    const u = state.update;
    const prevLatest = u.latestVersion;
    if (payload.currentVersion) u.currentVersion = payload.currentVersion;
    if (typeof payload.latestVersion === 'string') u.latestVersion = payload.latestVersion;
    if (typeof payload.tagName === 'string') u.tagName = payload.tagName;
    if (typeof payload.releaseName === 'string') u.releaseName = payload.releaseName;
    if (typeof payload.releaseNotes === 'string') u.releaseNotes = payload.releaseNotes;
    if (typeof payload.releaseUrl === 'string') u.releaseUrl = payload.releaseUrl;
    if (typeof payload.publishedAt === 'string') u.publishedAt = payload.publishedAt;
    if (typeof payload.installMode === 'string') u.installMode = payload.installMode;
    if (typeof payload.hasUpdate === 'boolean') u.hasUpdate = payload.hasUpdate;
    if (typeof payload.isSkipped === 'boolean') u.isSkipped = payload.isSkipped;
    if (typeof payload.shouldPrompt === 'boolean') u.shouldPrompt = payload.shouldPrompt;
    if (Number.isFinite(payload.lastCheckedAt)) u.lastCheckedAt = payload.lastCheckedAt;
    if (Number.isFinite(payload.lastUpdatedAt)) u.lastUpdatedAt = payload.lastUpdatedAt;
    if (typeof payload.lastUpdateMethod === 'string') u.lastUpdateMethod = payload.lastUpdateMethod;
    if (typeof payload.lastError === 'string') u.lastError = payload.lastError;
    if (typeof payload.skippedUpdateVersion === 'string') {
      state.settings.skippedUpdateVersion = payload.skippedUpdateVersion;
    }
    if (prevLatest && u.latestVersion && prevLatest !== u.latestVersion) {
      u.sessionDismissed = false;
    }
  }

  function formatCheckTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  function renderUpdateUI() {
    const u = state.update;
    const busy = u.applying || u.restarting;

    const dot = $('#badge-update');
    if (dot) {
      dot.hidden = !(u.hasUpdate && !u.isSkipped);
    }

    const banner = $('#update-banner');
    if (banner) {
      const showBanner =
        busy || u.reloadTimedOut || (u.hasUpdate && !u.isSkipped && !u.sessionDismissed);
      banner.hidden = !showBanner;
      if (showBanner) {
        const titleEl = $('#update-banner-title');
        const verEl = $('#update-banner-ver');
        const toggleBtn = $('#btn-update-notes-toggle');
        const notesEl = $('#update-banner-notes');
        const progEl = $('#update-banner-progress');
        const actEl = $('#update-banner-actions');

        if (titleEl) {
          titleEl.textContent = u.latestVersion
            ? `发现新版本 v${u.latestVersion}`
            : '思译伴读插件更新';
        }
        if (verEl) {
          verEl.textContent = u.currentVersion ? `（当前 v${u.currentVersion}）` : '';
        }

        const hasNotes = Boolean(u.releaseNotes && u.releaseNotes.trim());
        if (toggleBtn) {
          toggleBtn.hidden = !hasNotes || busy;
          toggleBtn.textContent = u.notesExpanded ? '收起说明' : '查看说明';
        }
        if (notesEl) {
          notesEl.hidden = !(hasNotes && u.notesExpanded && !busy);
          if (hasNotes) notesEl.textContent = u.releaseNotes;
        }

        if (progEl) {
          const showProg = Boolean(u.progressText) && (busy || u.reloadTimedOut);
          progEl.hidden = !showProg;
          if (showProg) {
            progEl.innerHTML = u.reloadTimedOut
              ? `<span>${escapeHtml(u.progressText)}</span><button type="button" class="tv-btn-primary tv-btn-sm" id="btn-force-reload">立即刷新面板</button>`
              : `<span>${escapeHtml(u.progressText)}</span>`;
            $('#btn-force-reload')?.addEventListener('click', () => window.location.reload());
          }
        }
        if (actEl) {
          actEl.hidden = busy || u.reloadTimedOut;
        }
      }
    }

    // Settings card sync
    const curVerEl = $('#info-current-ver');
    if (curVerEl) curVerEl.textContent = u.currentVersion ? `v${u.currentVersion}` : 'v-';

    const modeEl = $('#info-install-mode');
    if (modeEl) modeEl.textContent = u.installMode === 'git' ? 'Git 仓库' : '独立安装包';

    const statusEl = $('#info-update-status');
    if (statusEl) {
      if (u.checking) {
        statusEl.textContent = '正在检查 GitHub 最新版本…';
      } else if (u.applying) {
        statusEl.textContent = u.progressText || '正在下载并应用更新…';
      } else if (u.restarting) {
        statusEl.textContent = u.progressText || '正在重启插件服务…';
      } else if (u.hasUpdate) {
        const skipTag = u.isSkipped ? '（已忽略横幅提醒）' : '';
        statusEl.textContent = `发现可更新版本：v${u.latestVersion}${skipTag}`;
      } else if (u.lastError) {
        statusEl.textContent = `检查失败：${u.lastError}`;
      } else if (u.lastCheckedAt) {
        statusEl.textContent = `已是最新版本（上次检查 ${formatCheckTime(u.lastCheckedAt)}）`;
      } else {
        statusEl.textContent = '尚未检查更新';
      }
    }

    const releaseLink = $('#link-release-page');
    if (releaseLink) {
      const safeUrl = /^https?:\/\//i.test(u.releaseUrl || '') ? u.releaseUrl : '';
      releaseLink.hidden = !safeUrl;
      if (safeUrl) releaseLink.href = safeUrl;
    }

    const setNotes = $('#settings-update-notes');
    if (setNotes) {
      const showSetNotes = Boolean(u.hasUpdate && u.releaseNotes && u.releaseNotes.trim());
      setNotes.hidden = !showSetNotes;
      if (showSetNotes) setNotes.textContent = u.releaseNotes;
    }

    const btnCheck = $('#btn-check-update');
    if (btnCheck) btnCheck.disabled = u.checking || busy;

    const btnSetUpdate = $('#btn-settings-update-now');
    if (btnSetUpdate) {
      btnSetUpdate.hidden = !u.hasUpdate;
      btnSetUpdate.disabled = busy;
    }

    const btnRestart = $('#btn-restart-plugin');
    if (btnRestart) btnRestart.disabled = busy;
  }

  async function checkForUpdates({ force = false, silent = false } = {}) {
    if (state.update.checking || state.update.applying || state.update.restarting) return;
    state.update.checking = true;
    renderUpdateUI();
    try {
      const data = await apiFetch('/api/update/status', {
        query: { check: '1', force: force ? '1' : '0' },
      });
      state.update.checking = false;
      applyUpdateStatePayload(data);
      if (force && state.update.hasUpdate) {
        state.update.sessionDismissed = false;
      }
      renderUpdateUI();
      if (!silent) {
        if (state.update.lastError && !state.update.latestVersion) {
          showToast(`检查更新失败：${state.update.lastError}`);
        } else if (state.update.hasUpdate) {
          showToast(`发现新版本 v${state.update.latestVersion}`);
        } else {
          showToast(`当前已是最新版本 v${state.update.currentVersion}`);
        }
      }
    } catch (err) {
      state.update.checking = false;
      state.update.lastError = err.message;
      renderUpdateUI();
      if (!silent) showToast(`检查更新失败：${err.message}`);
    }
  }

  async function waitForRestartAndReload(targetVersion = '') {
    state.update.restarting = true;
    state.update.reloadTimedOut = false;
    state.update.progressText = '插件服务正在重启，等待自动重连…';
    renderUpdateUI();
    clearInterval(state.pollTimer);

    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    await sleep(900);

    for (let attempt = 1; attempt <= 18; attempt += 1) {
      try {
        const res = await apiFetch('/api/update/status');
        if (res && res.currentVersion) {
          const versionMatched = !targetVersion || res.currentVersion === targetVersion;
          if (versionMatched || attempt >= 3) {
            state.update.progressText = targetVersion
              ? `已更新至 v${res.currentVersion}，正在刷新面板…`
              : '插件已重启就绪，正在刷新面板…';
            renderUpdateUI();
            await sleep(260);
            window.location.reload();
            return;
          }
        }
      } catch {
        // Sidecar is still restarting; keep waiting
      }
      await sleep(800);
    }

    state.update.restarting = false;
    state.update.applying = false;
    state.update.reloadTimedOut = true;
    state.update.progressText =
      '等待自动重连超时：请点击「立即刷新面板」，或在插件管理页重新启用思译伴读。';
    renderUpdateUI();
    startPolling();
  }

  async function triggerPluginUpdate() {
    if (state.update.applying || state.update.restarting) return;
    state.update.applying = true;
    state.update.sessionDismissed = false;
    state.update.reloadTimedOut = false;
    state.update.lastError = '';
    state.update.progressText = '正在下载并校验更新文件，请稍候…';
    renderUpdateUI();

    try {
      const res = await apiFetch('/api/update/apply', { method: 'POST', body: {} });
      const methodLabel = res.method === 'git' ? 'Git 快速更新' : 'Release 安装包更新';
      state.update.applying = false;
      state.update.currentVersion = res.newVersion || state.update.currentVersion;
      state.update.progressText = `更新完成（${methodLabel} → v${res.newVersion}），正在重启插件…`;
      renderUpdateUI();

      if (res.manifestChanged) {
        showToast(`已更新至 v${res.newVersion}（含清单变更，如未生效请刷新客户端）`, 3600);
      } else {
        showToast(`已更新至 v${res.newVersion}，正在自动重启插件`);
      }

      if (res.restarting) {
        await waitForRestartAndReload(res.newVersion);
      } else {
        await loadBootstrap();
        renderUpdateUI();
      }
    } catch (err) {
      state.update.applying = false;
      state.update.restarting = false;
      state.update.progressText = '';
      state.update.lastError = err.message;
      renderUpdateUI();
      showToast(`更新失败：${err.message}`, 3600);
    }
  }

  async function triggerPluginRestart() {
    if (state.update.applying || state.update.restarting) return;
    state.update.sessionDismissed = false;
    state.update.reloadTimedOut = false;
    state.update.progressText = '正在重启思译伴读插件…';
    renderUpdateUI();
    try {
      const res = await apiFetch('/api/update/restart', { method: 'POST', body: {} });
      if (res.restarting) {
        await waitForRestartAndReload('');
      } else {
        state.update.progressText = '';
        renderUpdateUI();
        showToast('当前环境未配置自动重启，请手动重启进程');
      }
    } catch (err) {
      state.update.progressText = '';
      renderUpdateUI();
      showToast(`重启失败：${err.message}`);
    }
  }

  // -------------------------------------------------------------------------
  // Lookup Popover, Selection Bar & Custom Right-Click Menu
  // -------------------------------------------------------------------------
  function positionFloatingEl(el, x, y) {
    el.hidden = false;
    const rect = el.getBoundingClientRect();
    const pad = 10;
    const left = Math.max(pad, Math.min(x, window.innerWidth - rect.width - pad));
    let top = y + 10;
    if (top + rect.height > window.innerHeight - pad) {
      top = Math.max(pad, y - rect.height - 10);
    }
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
  }

  function closeMenus({ keepPopover = false } = {}) {
    $('#context-menu').hidden = true;
    $('#selection-bar').hidden = true;
    const inlineMenu = $('#inline-mode-menu');
    if (inlineMenu) inlineMenu.hidden = true;
    $('#btn-inline-menu')?.setAttribute('aria-expanded', 'false');
    if (!keepPopover) {
      $('#lookup-popover').hidden = true;
      state.popover.open = false;
    }
  }

  function renderPopover() {
    const pop = $('#lookup-popover');
    if (!state.popover.open) {
      pop.hidden = true;
      return;
    }

    const { term, data, loading, explainText, explainLoading, sentence, sentenceZh } = state.popover;
    $('#pop-word').textContent = data?.word || term;
    $('#pop-source').textContent = data?.source ? `(${data.source})` : '';

    const saveBtn = $('#pop-save-btn');
    const inVocab = Boolean(data?.inVocab);
    saveBtn.classList.toggle('is-saved', inVocab);
    saveBtn.textContent = inVocab ? '✓ 已在生词本' : '★ 加入生词本';

    const bodyEl = $('#pop-body');
    if (loading) {
      bodyEl.innerHTML = `<div class="tv-muted">${isJapaneseMode() ? '正在查询日语释义与假名读音…' : '正在查询释义与音标…'}</div>`;
      return;
    }

    if (!data) {
      bodyEl.innerHTML = '<div class="tv-muted">暂未获取到释义，请检查网络或重试。</div>';
      return;
    }

    const isJaEntry = data.lang === 'ja';
    const phoneticsHtml = isJaEntry
      ? `<div class="tv-pop-phonetics">
          ${data.reading ? `<span class="tv-ja-reading">${escapeHtml(data.reading)}</span>` : ''}
          ${data.pitchAccent ? `<span class="tv-pitch-tag" title="日语声调核">${escapeHtml(data.pitchAccent)}</span>` : ''}
          ${data.romaji ? `<span class="tv-ja-romaji">${escapeHtml(data.romaji)}</span>` : ''}
          <button type="button" class="tv-speak-pill" data-pop-speak-ja="normal">🔊 日语朗读</button>
          <button type="button" class="tv-speak-pill" data-pop-speak-ja="slow" title="0.75x 慢速跟读">🐢 慢速</button>
        </div>`
      : data.usphone || data.ukphone || data.isSingleWord
        ? `<div class="tv-pop-phonetics">
            <button type="button" class="tv-speak-pill" data-pop-speak="us">🔊 美 ${data.usphone ? `/${escapeHtml(data.usphone)}/` : ''}</button>
            <button type="button" class="tv-speak-pill" data-pop-speak="uk">🔊 英 ${data.ukphone ? `/${escapeHtml(data.ukphone)}/` : ''}</button>
            <button type="button" class="tv-speak-pill" data-pop-speak="au">🔊 澳</button>
          </div>`
        : `<div class="tv-pop-phonetics">
            <button type="button" class="tv-speak-pill" data-pop-speak="us">🔊 美音朗读</button>
            <button type="button" class="tv-speak-pill" data-pop-speak="uk">🔊 英音朗读</button>
            <button type="button" class="tv-speak-pill" data-pop-speak="au">🔊 澳音朗读</button>
          </div>`;

    const tagsHtml = data.examTags?.length
      ? `<div class="tv-exam-tags">${data.examTags.map((t) => `<span class="tv-exam-tag">${escapeHtml(t)}</span>`).join('')}</div>`
      : '';

    const defsHtml = (data.definitions || []).length
      ? `<div class="tv-def-list">${data.definitions
          .slice(0, 5)
          .map(
            (d) =>
              `<div class="tv-def-row">${d.pos ? `<span class="tv-pos-tag">${escapeHtml(d.pos)}</span>` : ''}<span>${escapeHtml(d.meaning)}</span></div>`
          )
          .join('')}</div>`
      : `<div class="tv-def-row">${escapeHtml(data.primaryMeaning || '')}</div>`;

    const wfsHtml = data.wordForms?.length
      ? `<div class="tv-wfs">${data.wordForms.map((w) => `<span>${escapeHtml(w.name)}: <strong>${escapeHtml(w.value)}</strong></span>`).join('')}</div>`
      : '';

    const ctxEn = sentence || data.contextEn || '';
    const ctxZh = sentenceZh || data.contextZh || '';
    const ctxHtml = ctxEn
      ? `<div class="tv-pop-context">
          <div class="tv-muted" style="margin-bottom:3px">所在 AI 思考语境：</div>
          <div>${highlightWordInSentence(ctxEn, data.word || term, isJaEntry ? 'ja' : 'en')}</div>
          ${ctxZh ? `<div class="tv-vocab-example-zh">${escapeHtml(ctxZh)}</div>` : ''}
        </div>`
      : '';

    const explainBlock = explainLoading
      ? '<div class="tv-pop-explain tv-muted">正在生成语境拆解…</div>'
      : explainText
        ? `<div class="tv-pop-explain">${escapeHtml(explainText)}</div>`
        : `<div style="display:flex;justify-content:flex-end"><button type="button" class="tv-btn-ghost" id="btn-pop-explain">✨ 语境拆解 / 精翻</button></div>`;

    bodyEl.innerHTML = `${phoneticsHtml}${tagsHtml}${defsHtml}${wfsHtml}${ctxHtml}${explainBlock}`;

    bodyEl.querySelectorAll('[data-pop-speak-ja]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.popSpeakJa;
        const rate = mode === 'slow' ? 0.75 : state.settings.speechRate || 1.0;
        playPronunciation(data.word || term, { lang: 'ja', rate });
      });
    });

    bodyEl.querySelectorAll('[data-pop-speak]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const acc = btn.dataset.popSpeak;
        const explicitVoice =
          state.settings.voiceEngine === 'system'
            ? 'system'
            : acc === 'au'
              ? 'google-au'
              : acc === 'uk'
                ? (data.isSingleWord ? 'youdao-uk' : 'google-uk')
                : (data.isSingleWord ? 'youdao-us' : 'google-us');
        playPronunciation(data.word || term, { lang: 'en', accent: acc, voice: explicitVoice });
      });
    });
    $('#btn-pop-explain')?.addEventListener('click', () => runPopoverExplain());
  }

  async function openLookupPopover({ term, sentence = '', sentenceZh = '', rawEn = '', x = 160, y = 140, autoExplain = false }) {
    const clean = String(term || '').trim();
    if (!clean) return;
    closeMenus({ keepPopover: true });

    state.popover = {
      open: true,
      term: clean,
      sentence,
      sentenceZh,
      rawEn,
      data: null,
      loading: true,
      explainText: '',
      explainLoading: false,
    };

    const pop = $('#lookup-popover');
    renderPopover();
    positionFloatingEl(pop, x, y);

    const reqLang = hasJapaneseKana(clean) ? 'ja' : state.settings.studyLang || 'en';
    if (state.settings.autoSpeak) {
      playPronunciation(clean, { lang: reqLang });
    }

    try {
      const info = await apiFetch('/api/dict', {
        query: { word: clean, sentence: sentenceZh ? '' : sentence, lang: reqLang },
      });
      state.popover.data = info;
      state.popover.loading = false;
      renderPopover();
      positionFloatingEl(pop, x, y);
      if (autoExplain) {
        runPopoverExplain();
      }
    } catch (err) {
      state.popover.loading = false;
      renderPopover();
      showToast(`查词失败: ${err.message}`);
    }
  }

  async function runPopoverExplain() {
    if (!state.popover.term) return;
    state.popover.explainLoading = true;
    renderPopover();
    try {
      const lang = state.popover.data?.lang || state.settings.studyLang || 'en';
      const res = await apiFetch('/api/translate', {
        method: 'POST',
        body: {
          text: state.popover.term,
          contextSentence: state.popover.sentence,
          rawEn: state.popover.rawEn || '',
          studyLang: lang,
          explain: Boolean(state.settings.llm?.apiKey),
        },
      });
      state.popover.explainLoading = false;
      state.popover.explainText =
        res.explanation ||
        (res.zh
          ? `译文：${res.zh}\n（提示：在「设置」中填入大模型 API Key 可解锁完整语法与词根拆解）`
          : '暂无解析结果');
      renderPopover();
    } catch (err) {
      state.popover.explainLoading = false;
      state.popover.explainText = `解析失败：${err.message}`;
      renderPopover();
    }
  }

  async function saveTermToVocab({ term, sentence = '', sentenceZh = '', rawEn = '', dictData = null }) {
    const clean = String(term || '').trim();
    if (!clean) return;
    const reqLang = dictData?.lang || (hasJapaneseKana(clean) ? 'ja' : state.settings.studyLang || 'en');
    let info = dictData;
    if (!info) {
      try {
        info = await apiFetch('/api/dict', {
          query: { word: clean, sentence: sentenceZh ? '' : sentence, lang: reqLang },
        });
      } catch {
        info = { word: clean, lang: reqLang, primaryMeaning: '' };
      }
    }
    const itemLang = info.lang || reqLang;
    try {
      const res = await apiFetch('/api/vocab', {
        method: 'POST',
        body: {
          lang: itemLang,
          word: info.word || clean,
          lemma: info.lemma || clean.toLowerCase(),
          usphone: info.usphone || '',
          ukphone: info.ukphone || '',
          reading: info.reading || '',
          katakana: info.katakana || '',
          romaji: info.romaji || '',
          pitchAccent: info.pitchAccent || '',
          pos: info.primaryPos || '',
          meaning: info.primaryMeaning || '',
          examTags: info.examTags || [],
          exampleEn: sentence || info.contextEn || '',
          exampleZh: sentenceZh || info.contextZh || '',
          exampleRawEn: rawEn || '',
          conversationId: state.conversationId,
        },
      });
      if (itemLang === (state.settings.studyLang || 'en')) {
        state.vocab.stats = res.stats;
        if (Array.isArray(res.duePreview)) {
          state.vocab.duePreview = res.duePreview;
          if (res.duePreview.length > 0) state.miniReview.dismissed = false;
        }
      }
      if (state.popover.open && state.popover.data) {
        state.popover.data.inVocab = true;
        state.popover.data.vocabItem = res.item;
        renderPopover();
      }
      await loadVocab();
      // Update vocab highlight index in reader immediately without re-fetching translation
      if (res.item && itemLang === (state.settings.studyLang || 'en')) {
        const k = res.item.word.toLowerCase();
        const l = (res.item.lemma || k).toLowerCase();
        const entry = {
          word: res.item.word,
          lang: itemLang,
          lemma: l,
          mastery: res.item.mastery,
          meaning: res.item.meaning,
          usphone: res.item.usphone,
          reading: res.item.reading || '',
          romaji: res.item.romaji || '',
          pitchAccent: res.item.pitchAccent || '',
        };
        state.thoughts.vocabIndex[k] = entry;
        state.thoughts.vocabIndex[l] = entry;
        renderReader();
      }
      const spaceHint =
        itemLang !== (state.settings.studyLang || 'en')
          ? `（已存入${itemLang === 'ja' ? '日语' : '英语'}空间）`
          : '';
      showToast(
        `${res.created ? '已加入生词本' : '已更新生词本'}：${res.item.word}${spaceHint}`
      );
    } catch (err) {
      showToast(`保存失败：${err.message}`);
    }
  }

  // -------------------------------------------------------------------------
  // Data Loading & Polling
  // -------------------------------------------------------------------------
  async function loadBootstrap({ resetSelection = false } = {}) {
    const hostCid = detectHostConversationId();
    if (hostCid) state.lastHostCid = hostCid;
    const data = await apiFetch('/api/bootstrap', {
      query: { conversationId: hostCid || '' },
    });
    state.settings = data.settings;
    state.conversations = data.conversations || [];
    state.currentConversation = data.currentConversation || null;
    state.hostBound = Boolean(data.hostBound);

    const scope = state.settings.conversationScope === 'all' ? 'all' : 'current';
    if (scope === 'current') {
      state.conversationId = hostCid || data.activeConversationId || state.conversations[0]?.id || '';
    } else if (
      resetSelection ||
      !state.conversationId ||
      !state.conversations.some((c) => c.id === state.conversationId)
    ) {
      state.conversationId = data.activeConversationId || state.conversations[0]?.id || '';
    }
    state.vocab.stats = data.vocabStats || state.vocab.stats;
    if (Array.isArray(data.duePreview)) state.vocab.duePreview = data.duePreview;

    $('#info-proxy').textContent = data.detectedProxy || '未检测到（直连）';
    $('#info-cache-count').textContent = String(data.cacheStats?.count || 0);
    $('#info-data-dir').textContent = data.dataDir || '';

    if (data.currentVersion) state.update.currentVersion = data.currentVersion;
    if (data.updateSummary) applyUpdateStatePayload(data.updateSummary);

    renderConversationHeader();
    renderSettingsForm();
    renderHeaderState();
    renderUpdateUI();
  }

  async function loadThoughts({ force = false, silent = false } = {}) {
    if (state.isLoadingThoughts) return;
    const scope = state.settings.conversationScope === 'all' ? 'all' : 'current';
    const hostCid = detectHostConversationId();
    const followActive = scope === 'current' && !hostCid;

    if (!state.conversationId && !followActive) {
      renderReader();
      return;
    }

    // Avoid interrupting user while selecting text or reading a popup
    if (silent) {
      const sel = window.getSelection()?.toString().trim();
      if (sel || state.popover.open || !$('#context-menu').hidden || !$('#inline-mode-menu')?.hidden) return;
    }

    state.isLoadingThoughts = true;
    if (!silent) renderReader();

    try {
      const studyLang = state.settings.studyLang === 'ja' ? 'ja' : 'en';
      const data = await apiFetch('/api/thoughts', {
        query: {
          conversationId: followActive ? '' : state.conversationId,
          followActive: followActive ? '1' : '0',
          studyLang,
          wordGloss: studyLang === 'ja' && state.settings.showJaWordGloss ? '1' : '0',
          sort: state.settings.thoughtSortOrder === 'asc' ? 'asc' : 'desc',
          translate: state.settings.readingMode === 'en' ? '0' : '1',
          force: force ? '1' : '0',
        },
      });

      const resolvedCid = String(data.conversationId || '').trim();
      const conversationSwitched = Boolean(resolvedCid && resolvedCid !== state.conversationId);
      if (conversationSwitched) {
        state.conversationId = resolvedCid;
        state.revealedBlurKeys.clear();
        state.expandedRawEnSteps.clear();
      }
      if (data.conversationMeta) {
        state.currentConversation = data.conversationMeta;
        if (scope === 'current') {
          state.conversations = [data.conversationMeta];
        }
      }

      const prevOrder = state.thoughts.sortOrder || '';
      const nextOrder = data.sortOrder || state.settings.thoughtSortOrder || 'desc';
      const langChanged = (state.thoughts.studyLang || '') !== studyLang;
      const glossChanged = Boolean(data.jaWordGlossEnabled) !== Boolean(state.thoughts.jaWordGlossEnabled);
      const changed =
        force ||
        conversationSwitched ||
        langChanged ||
        glossChanged ||
        prevOrder !== nextOrder ||
        data.mtimeMs !== state.thoughts.mtimeMs ||
        data.blocks.length !== state.thoughts.blocks.length ||
        !silent;

      state.thoughts = {
        studyLang,
        jaWordGlossEnabled: Boolean(data.jaWordGlossEnabled),
        mtimeMs: data.mtimeMs || 0,
        sortOrder: nextOrder,
        blocks: data.blocks || [],
        vocabIndex: data.vocabIndex || {},
        coreHints: data.coreHints || {},
        engine: data.engine || '',
        translationError: data.translationError || '',
      };
      if (data.vocabStats) state.vocab.stats = data.vocabStats;
      if (Array.isArray(data.duePreview)) state.vocab.duePreview = data.duePreview;
      state.isLoadingThoughts = false;
      renderConversationHeader();
      renderMiniReview();
      if (changed) renderReader();
    } catch (err) {
      state.isLoadingThoughts = false;
      state.thoughts.translationError = err.message;
      if (!silent) {
        renderReader();
        showToast(`同步失败：${err.message}`);
      }
    }
  }

  async function loadVocab() {
    const lang = state.settings.studyLang === 'ja' ? 'ja' : 'en';
    const data = await apiFetch('/api/vocab', { query: { lang } });
    state.vocab.items = data.items || [];
    state.vocab.stats = data.stats || state.vocab.stats;
    if (Array.isArray(data.duePreview)) state.vocab.duePreview = data.duePreview;
    if (state.activeTab === 'vocab') renderVocab();
    renderMiniReview();
    renderHeaderState();
  }

  async function switchStudyLang(nextLang) {
    const target = nextLang === 'ja' ? 'ja' : 'en';
    if (state.settings.studyLang === target) return;
    stopSpeaking();
    closeMenus();
    state.settings.studyLang = target;
    state.revealedBlurKeys.clear();
    state.expandedRawEnSteps.clear();
    state.miniReview.expanded = false;
    state.miniReview.dismissed = false;
    state.miniReview.revealed = false;
    state.miniReview.currentWord = '';
    state.miniReview.clearedFlash = false;
    renderHeaderState();
    renderSettingsForm();
    try {
      const res = await apiFetch('/api/settings', {
        method: 'POST',
        body: { studyLang: target },
      });
      state.settings = res.settings;
      await loadVocab();
      if (state.activeTab === 'reader') {
        await loadThoughts({ silent: false });
      } else if (state.activeTab === 'review') {
        rebuildReviewQueue();
        renderReview();
      } else if (state.activeTab === 'vocab') {
        renderVocab();
      }
      renderHeaderState();
      renderSettingsForm();
      showToast(
        target === 'ja'
          ? '已切换至日语空间（日中伴读 · 假名注音 · 独立日语生词本）'
          : '已切换至英语空间（英中伴读 · 独立英语生词本）'
      );
    } catch (err) {
      showToast(`切换学习语种失败：${err.message}`);
    }
  }

  async function syncHostConversationIfNeeded() {
    const hostCid = detectHostConversationId();
    if (!hostCid) return false;
    const scope = state.settings.conversationScope === 'all' ? 'all' : 'current';
    const hostChanged = hostCid !== state.lastHostCid;
    const shouldFollow = scope === 'current' ? hostCid !== state.conversationId : hostChanged;

    if (hostChanged) state.lastHostCid = hostCid;
    if (!shouldFollow) return false;

    state.conversationId = hostCid;
    state.revealedBlurKeys.clear();
    await loadBootstrap();
    await loadThoughts({ silent: false });
    return true;
  }

  function initHostConversationListener() {
    window.addEventListener('message', (ev) => {
      const payload = ev?.data;
      if (!payload || typeof payload !== 'object') return;
      const incoming =
        (typeof payload.conversationId === 'string' && payload.conversationId.trim()) ||
        (typeof payload.context?.conversationId === 'string' && payload.context.conversationId.trim()) ||
        (typeof payload.params?.conversationId === 'string' && payload.params.conversationId.trim()) ||
        '';
      if (incoming && incoming !== state.hostMessageConversationId) {
        state.hostMessageConversationId = incoming;
        syncHostConversationIfNeeded();
      }
    });
  }

  function startPolling() {
    clearInterval(state.pollTimer);
    state.pollTimer = setInterval(async () => {
      if (await syncHostConversationIfNeeded()) return;
      if (state.activeTab === 'reader' && !document.hidden) {
        await loadThoughts({ silent: true });
      }
    }, 3000);
  }

  // -------------------------------------------------------------------------
  // DOM Event Bindings
  // -------------------------------------------------------------------------
  function findParaContext(node) {
    const group = node?.closest ? node.closest('.tv-para-group') : node?.parentElement?.closest('.tv-para-group');
    if (!group) return { en: '', rawEn: '', zh: '' };
    const stepIdx = Number(group.dataset.step);
    const pIdx = Number(group.dataset.pidx);
    const block = state.thoughts.blocks.find((b) => b.stepIndex === stepIdx);
    const para = block?.paragraphs?.[pIdx];
    const studyText = isJapaneseMode() ? (para?.study || para?.en || '') : (para?.en || '');
    return { en: studyText, rawEn: para?.en || '', zh: para?.zh || '' };
  }

  async function switchTab(nextTab) {
    state.activeTab = nextTab;
    closeMenus();
    $$('.tv-tab').forEach((b) => {
      const active = b.dataset.tab === nextTab;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-selected', String(active));
    });
    $$('.tv-view').forEach((v) => v.classList.toggle('is-active', v.id === `view-${nextTab}`));

    if (nextTab === 'reader') {
      await loadThoughts({ silent: false });
    } else if (nextTab === 'vocab') {
      await loadVocab();
      renderVocab();
    } else if (nextTab === 'review') {
      await loadVocab();
      rebuildReviewQueue();
      renderReview();
    } else if (nextTab === 'settings') {
      await loadBootstrap();
    }
  }

  function bindEvents() {
    // Study Language Quick Switcher (EN / JA)
    $$('#study-lang-seg button').forEach((btn) => {
      btn.addEventListener('click', () => switchStudyLang(btn.dataset.studyLang));
    });

    // Tabs
    $$('.tv-tab').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => switchTab(tabBtn.dataset.tab));
    });

    // Conversation switcher
    $('#conv-select')?.addEventListener('change', async (e) => {
      state.conversationId = e.target.value;
      state.revealedBlurKeys.clear();
      closeMenus();
      await loadThoughts({ force: false, silent: false });
    });

    // Refresh
    $('#btn-refresh')?.addEventListener('click', async () => {
      await loadBootstrap();
      await loadThoughts({ force: false, silent: false });
      showToast('已同步最新思考过程');
    });

    // Inline main-chat hook split-pill toggle & mode menu
    async function applyInlineQuickPatch(patch, toastMsg) {
      try {
        const res = await apiFetch('/api/settings', {
          method: 'POST',
          body: patch,
        });
        state.settings = res.settings;
        renderHeaderState();
        renderSettingsForm();
        if (toastMsg) showToast(toastMsg);
      } catch (err) {
        showToast(`更新主聊设置失败：${err.message}`);
      }
    }

    const formatInlineModeLabel = (modeKey) => {
      const isJa = isJapaneseMode();
      const glossSuffix =
        isJa && state.settings.inlineJaWordGloss && modeKey !== 'translation' ? ' · 逐词' : '';
      if (modeKey === 'original') return `${isJa ? '仅日语' : '仅原文'}${glossSuffix}`;
      if (modeKey === 'translation') return '仅译文';
      return `${isJa ? '日语+译文' : '原文+译文'}${glossSuffix}`;
    };

    $('#btn-inline-toggle')?.addEventListener('click', async () => {
      const next = !state.settings.inlineTranslateEnabled;
      const modeLabel = formatInlineModeLabel(resolveInlineMode(state.settings.inlineMode));
      await applyInlineQuickPatch(
        { inlineTranslateEnabled: next },
        next ? `已开启主聊内联（${modeLabel}）` : '已关闭主聊天流内联展示'
      );
    });

    $('#btn-inline-menu')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const menu = $('#inline-mode-menu');
      const btn = $('#btn-inline-menu');
      if (!menu || !btn) return;
      const wasOpen = !menu.hidden;
      closeMenus();
      if (wasOpen) return;
      renderInlineControlsState();
      const rect = btn.getBoundingClientRect();
      positionFloatingEl(menu, rect.right - 236, rect.bottom + 4);
      btn.setAttribute('aria-expanded', 'true');
    });

    $('#inline-mode-menu')?.addEventListener('click', async (e) => {
      const choiceBtn = e.target.closest('[data-inline-choice]');
      if (!choiceBtn) return;
      const choice = choiceBtn.dataset.inlineChoice;
      closeMenus();
      if (choice === 'off') {
        await applyInlineQuickPatch({ inlineTranslateEnabled: false }, '已关闭主聊天流内联展示');
      } else {
        await applyInlineQuickPatch(
          { inlineTranslateEnabled: true, inlineMode: choice },
          `主聊内联已切换为「${formatInlineModeLabel(choice)}」`
        );
      }
    });

    $('#menu-inline-ja-word-gloss')?.addEventListener('change', async (e) => {
      const next = Boolean(e.target.checked);
      const inTransOnly = resolveInlineMode(state.settings.inlineMode) === 'translation';
      const msg = next
        ? inTransOnly
          ? '主聊内联已开启日语词后附译文（切至「日语+译文」或「仅日语」即可生效）'
          : '主聊内联已开启日语词后附译文（逐词一一对应）'
        : '主聊内联已关闭日语词后附译文';
      await applyInlineQuickPatch({ inlineJaWordGloss: next }, msg);
    });

    $('#menu-inline-vocab-hints')?.addEventListener('change', async (e) => {
      const next = Boolean(e.target.checked);
      await applyInlineQuickPatch(
        { inlineShowVocabHints: next },
        next ? '主聊内联已开启生词与高频词速览' : '主聊内联已隐藏生词与高频词速览'
      );
    });

    $('#menu-inline-review-hint')?.addEventListener('change', async (e) => {
      const next = Boolean(e.target.checked);
      await applyInlineQuickPatch(
        { inlineShowReviewHint: next },
        next ? '主聊内联已开启首次待复习轻提醒' : '主聊内联已关闭待复习提醒'
      );
    });

    // Home quick lookup bar
    $('#home-quick-lookup-input')?.addEventListener('keydown', async (e) => {
      if (e.key === 'Enter' && e.shiftKey) {
        e.preventDefault();
        const input = e.target;
        const term = input.value.trim();
        if (!term) return;
        input.value = '';
        await saveTermToVocab({ term });
      }
    });

    $('#home-quick-lookup-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = $('#home-quick-lookup-input');
      const term = (input?.value || '').trim();
      if (!term) return;
      const rect = input.getBoundingClientRect();
      openLookupPopover({
        term,
        x: rect.left,
        y: rect.bottom + 4,
      });
    });

    // Home mini due-review capsule interactions
    $('#home-mini-review')?.addEventListener('click', async (e) => {
      const rateBtn = e.target.closest('[data-mrev-rate]');
      if (rateBtn) {
        const cur = state.vocab.duePreview[0];
        if (cur) await submitMiniReviewRating(cur.word, rateBtn.dataset.mrevRate);
        return;
      }
      const actBtn = e.target.closest('[data-mrev-act]');
      if (!actBtn) return;
      const act = actBtn.dataset.mrevAct;
      if (act === 'expand') {
        state.miniReview.expanded = true;
        state.miniReview.revealed = false;
        renderMiniReview();
      } else if (act === 'collapse') {
        state.miniReview.expanded = false;
        state.miniReview.revealed = false;
        renderMiniReview();
      } else if (act === 'dismiss') {
        state.miniReview.dismissed = true;
        state.miniReview.expanded = false;
        state.miniReview.clearedFlash = false;
        renderMiniReview();
      } else if (act === 'reveal') {
        state.miniReview.revealed = true;
        renderMiniReview();
        const cur = state.vocab.duePreview[0];
        if (cur && state.settings.autoSpeak) playPronunciation(cur.word, { lang: cur.lang || state.settings.studyLang });
      } else if (act === 'speak') {
        const cur = state.vocab.duePreview[0];
        playPronunciation(actBtn.dataset.word || cur?.word || '', {
          lang: actBtn.dataset.lang || cur?.lang || state.settings.studyLang,
        });
      } else if (act === 'goto-review') {
        await switchTab('review');
      }
    });

    // Reading mode segmented control
    $$('#mode-segmented button').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const mode = btn.dataset.mode;
        state.settings.readingMode = mode;
        state.revealedBlurKeys.clear();
        renderReader();
        await apiFetch('/api/settings', { method: 'POST', body: { readingMode: mode } });
        if (mode !== 'en' && state.thoughts.blocks.some((b) => b.paragraphs.some((p) => !p.isCode && !p.zh))) {
          await loadThoughts({ silent: false });
        }
      });
    });

    // Furigana toggle (Japanese mode)
    $('#btn-furigana-toggle')?.addEventListener('click', async () => {
      const next = state.settings.showFurigana === false;
      state.settings.showFurigana = next;
      renderHeaderState();
      renderSettingsForm();
      try {
        await apiFetch('/api/settings', { method: 'POST', body: { showFurigana: next } });
        showToast(next ? '已显示日语汉字假名注音' : '已隐藏假名注音（盲读挑战）');
      } catch (err) {
        showToast(`保存注音设置失败：${err.message}`);
      }
    });

    // 1-to-1 Japanese word-by-word gloss toggle (Japanese mode)
    $('#btn-ja-gloss-toggle')?.addEventListener('click', async () => {
      const next = !state.settings.showJaWordGloss;
      state.settings.showJaWordGloss = next;
      renderHeaderState();
      renderSettingsForm();
      try {
        const res = await apiFetch('/api/settings', {
          method: 'POST',
          body: { showJaWordGloss: next },
        });
        state.settings = res.settings;
        renderHeaderState();
        renderSettingsForm();
        if (next && !state.thoughts.jaWordGlossEnabled && state.thoughts.blocks.length > 0) {
          await loadThoughts({ silent: false });
        }
        if (next) {
          showToast(
            state.settings.readingMode === 'zh'
              ? '已开启日语词后附译文（切至含日语阅读模式即可查看）'
              : '已开启日语词后附译文（逐词一一对应）'
          );
        } else {
          showToast('已隐藏日语词后译文');
        }
      } catch (err) {
        showToast(`保存词译设置失败：${err.message}`);
      }
    });

    // Thought sort order quick toggle
    $('#btn-sort-toggle')?.addEventListener('click', async () => {
      const nextOrder = state.settings.thoughtSortOrder === 'asc' ? 'desc' : 'asc';
      state.settings.thoughtSortOrder = nextOrder;
      renderReader();
      renderSettingsForm();
      try {
        const res = await apiFetch('/api/settings', {
          method: 'POST',
          body: { thoughtSortOrder: nextOrder },
        });
        state.settings = res.settings;
        renderHeaderState();
        renderSettingsForm();
        showToast(nextOrder === 'desc' ? '已切换为时间倒序（最新在前）' : '已切换为时间正序（最早在前）');
      } catch (err) {
        showToast(`保存排序设置失败：${err.message}`);
      }
    });

    // High-frequency core hints toggle
    $('#btn-hints-toggle')?.addEventListener('click', async () => {
      const next = !state.settings.showCoreHints;
      state.settings.showCoreHints = next;
      renderReader();
      await apiFetch('/api/settings', { method: 'POST', body: { showCoreHints: next } });
    });

    // Force re-translate
    $('#btn-retranslate')?.addEventListener('click', async () => {
      showToast('正在重新翻译当前会话…');
      await loadThoughts({ force: true, silent: false });
      showToast('重译完成');
    });

    // Reader stream: click word, blur reveal, paragraph speak, text selection, and custom right-click menu
    const stream = $('#reader-stream');
    stream?.addEventListener('click', (e) => {
      // 0. Speak / stop full thinking block
      const speakBtn = e.target.closest('[data-speak-step]');
      if (speakBtn) {
        const stepIdx = Number(speakBtn.dataset.speakStep);
        if (Number.isFinite(stepIdx)) speakThinkingBlock(stepIdx);
        return;
      }

      // 0.5 Toggle collapsible original English reference in Japanese mode
      const rawEnBtn = e.target.closest('[data-toggle-raw-en]');
      if (rawEnBtn) {
        const stepIdx = Number(rawEnBtn.dataset.toggleRawEn);
        if (Number.isFinite(stepIdx)) {
          if (state.expandedRawEnSteps.has(stepIdx)) state.expandedRawEnSteps.delete(stepIdx);
          else state.expandedRawEnSteps.add(stepIdx);
          renderReader();
        }
        return;
      }

      // 1. Toggle blur reveal on Chinese paragraph
      const blurEl = e.target.closest('.tv-para-zh.is-blurred');
      if (blurEl) {
        const key = blurEl.dataset.blurKey;
        if (state.revealedBlurKeys.has(key)) state.revealedBlurKeys.delete(key);
        else state.revealedBlurKeys.add(key);
        blurEl.classList.toggle('is-revealed');
        return;
      }

      // 2. If user just finished dragging a text selection, let mouseup handle selection bar
      const sel = window.getSelection()?.toString().trim();
      if (sel && (sel.includes(' ') || (isJapaneseMode() && sel.length >= 2))) return;

      // 3. Single-click word lookup
      const tok = e.target.closest('.w-tok');
      if (tok) {
        const word = tok.dataset.word;
        const ctx = findParaContext(tok);
        const sentence = extractSentenceAround(ctx.en, word);
        const rect = tok.getBoundingClientRect();
        openLookupPopover({
          term: word,
          sentence,
          sentenceZh: ctx.zh,
          rawEn: ctx.rawEn,
          x: rect.left,
          y: rect.bottom,
        });
      }
    });

    // Drag selection quick toolbar
    stream?.addEventListener('mouseup', (e) => {
      if (e.button !== 0) return;
      setTimeout(() => {
        const selObj = window.getSelection();
        const selectedText = selObj ? selObj.toString().trim() : '';
        if (!selectedText || selectedText.length < 2 || selectedText.length > 400) {
          $('#selection-bar').hidden = true;
          return;
        }
        // Only trigger floating selection bar for explicit drag inside .tv-para-en
        const anchorEl = selObj.anchorNode?.parentElement;
        if (!anchorEl?.closest('.tv-para-en')) {
          $('#selection-bar').hidden = true;
          return;
        }
        if (!isJapaneseMode() && !selectedText.includes(' ') && selectedText.length < 22) {
          return; // single English word click already handled cleanly
        }
        const ctx = findParaContext(anchorEl);
        state.contextTarget = {
          term: selectedText,
          sentence: extractSentenceAround(ctx.en, selectedText),
          sentenceZh: ctx.zh,
          rawEn: ctx.rawEn,
          x: e.clientX,
          y: e.clientY,
        };
        const rangeRect = selObj.getRangeAt(0).getBoundingClientRect();
        positionFloatingEl($('#selection-bar'), rangeRect.left, Math.max(12, rangeRect.top - 42));
      }, 20);
    });

    // Custom Right-Click Context Menu inside reader stream
    stream?.addEventListener('contextmenu', (e) => {
      const enBlock = e.target.closest('.tv-para-en');
      if (!enBlock) return;
      e.preventDefault();

      const selText = window.getSelection()?.toString().trim() || '';
      const tok = e.target.closest('.w-tok');
      const term = selText || tok?.dataset.word || '';
      if (!term) return;

      const ctx = findParaContext(enBlock);
      state.contextTarget = {
        term,
        sentence: extractSentenceAround(ctx.en, term),
        sentenceZh: ctx.zh,
        rawEn: ctx.rawEn,
        x: e.clientX,
        y: e.clientY,
      };

      $('#ctx-target-preview').textContent = `选中：${term.length > 26 ? term.slice(0, 26) + '…' : term}`;
      $('#selection-bar').hidden = true;
      positionFloatingEl($('#context-menu'), e.clientX, e.clientY);
    });

    // Selection bar actions
    $('#selection-bar')?.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-sel-action]');
      if (!btn) return;
      const act = btn.dataset.selAction;
      const t = state.contextTarget;
      $('#selection-bar').hidden = true;
      if (act === 'translate') openLookupPopover(t);
      else if (act === 'explain') openLookupPopover({ ...t, autoExplain: true });
      else if (act === 'save') saveTermToVocab(t);
      else if (act === 'speak') playPronunciation(t.term);
    });

    // Context menu actions
    $('#context-menu')?.addEventListener('click', async (e) => {
      const item = e.target.closest('[data-ctx]');
      if (!item) return;
      const act = item.dataset.ctx;
      const t = state.contextTarget;
      $('#context-menu').hidden = true;
      if (act === 'lookup') openLookupPopover(t);
      else if (act === 'explain') openLookupPopover({ ...t, autoExplain: true });
      else if (act === 'save') await saveTermToVocab(t);
      else if (act === 'speak') playPronunciation(t.term);
      else if (act === 'copy') {
        try {
          await navigator.clipboard.writeText(t.term);
          showToast('已复制到剪贴板');
        } catch {
          showToast('复制失败');
        }
      }
    });

    // Popover buttons
    $('#pop-close-btn')?.addEventListener('click', () => closeMenus());
    $('#pop-save-btn')?.addEventListener('click', () => {
      if (!state.popover.term) return;
      saveTermToVocab({
        term: state.popover.data?.word || state.popover.term,
        sentence: state.popover.sentence,
        sentenceZh: state.popover.sentenceZh,
        rawEn: state.popover.rawEn,
        dictData: state.popover.data,
      });
    });

    // Dismiss popups on outside click or Escape
    document.addEventListener('mousedown', (e) => {
      if (!e.target.closest('#context-menu')) $('#context-menu').hidden = true;
      if (!e.target.closest('#inline-mode-menu') && !e.target.closest('#btn-inline-menu')) {
        const inlineMenu = $('#inline-mode-menu');
        if (inlineMenu) inlineMenu.hidden = true;
        $('#btn-inline-menu')?.setAttribute('aria-expanded', 'false');
      }
      if (!e.target.closest('#selection-bar') && !e.target.closest('.tv-para-en')) {
        $('#selection-bar').hidden = true;
      }
      if (
        state.popover.open &&
        !e.target.closest('#lookup-popover') &&
        !e.target.closest('.w-tok') &&
        !e.target.closest('#context-menu') &&
        !e.target.closest('#selection-bar') &&
        !e.target.closest('#home-quick-lookup-form')
      ) {
        closeMenus();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeMenus();
        return;
      }
      // Keyboard shortcuts for flashcard review
      if (state.activeTab === 'review' && state.review.mode === 'flashcard') {
        const current = state.review.queue[state.review.index];
        if (!current) return;
        if (e.code === 'Space' && !state.review.revealed) {
          e.preventDefault();
          state.review.revealed = true;
          renderReview();
          playPronunciation(current.word, { lang: current.lang || state.settings.studyLang });
        } else if (state.review.revealed) {
          const map = { '1': 'again', '2': 'hard', '3': 'good', '4': 'easy' };
          if (map[e.key]) {
            e.preventDefault();
            submitReviewRating(current.word, map[e.key]);
          }
        }
      }
    });

    // Vocabulary tab interactions
    $('#vocab-search')?.addEventListener('input', (e) => {
      state.vocab.search = e.target.value;
      renderVocab();
    });

    $$('#vocab-filter-pills button').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.vocab.filter = btn.dataset.filter;
        renderVocab();
      });
    });

    $('#vocab-quick-add')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = $('#quick-add-word');
      const word = input.value.trim();
      if (!word) return;
      input.value = '';
      await saveTermToVocab({ term: word });
    });

    $('#vocab-list')?.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-vact]');
      if (!btn) return;
      const act = btn.dataset.vact;
      const word = btn.dataset.word;
      const lang = btn.dataset.lang || state.settings.studyLang || 'en';
      if (act === 'speak') {
        playPronunciation(word, { lang });
      } else if (act === 'mastery') {
        const res = await apiFetch('/api/vocab/update', {
          method: 'POST',
          body: { word, mastery: btn.dataset.next, lang },
        });
        state.vocab.stats = res.stats;
        await loadVocab();
        renderVocab();
        showToast(`已更新「${word}」熟练度`);
      } else if (act === 'delete') {
        const res = await apiFetch('/api/vocab/delete', {
          method: 'POST',
          body: { word, lang },
        });
        state.vocab.stats = res.stats;
        await loadVocab();
        renderVocab();
        showToast(`已移除「${word}」`);
      }
    });

    // Export buttons
    $$('[data-export]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const lang = state.settings.studyLang === 'ja' ? 'ja' : 'en';
          const res = await apiFetch('/api/vocab/export', {
            query: { format: btn.dataset.export, lang },
          });
          const blob = new Blob([res.content], { type: res.mimeType });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = res.filename;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          showToast(`已导出 ${res.filename}`);
        } catch (err) {
          showToast(`导出失败：${err.message}`);
        }
      });
    });

    // Review tab toggles
    $$('#review-mode-seg button').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.review.mode = btn.dataset.rmode;
        state.review.revealed = false;
        state.review.dictationChecked = false;
        state.review.dictationInput = '';
        renderReview();
        if (state.review.mode === 'dictation' && state.review.queue[state.review.index]) {
          const cur = state.review.queue[state.review.index];
          playPronunciation(cur.word, { lang: cur.lang || state.settings.studyLang });
        }
      });
    });

    $('#btn-review-due')?.addEventListener('click', () => {
      state.review.scope = 'due';
      rebuildReviewQueue();
      renderReview();
    });

    $('#btn-review-all')?.addEventListener('click', () => {
      state.review.scope = 'all';
      rebuildReviewQueue();
      renderReview();
    });

    // Settings tab
    $('#set-study-lang')?.addEventListener('change', () => {
      const enabledEl = $('#set-inline-enabled');
      const seg = $('#set-inline-mode-seg');
      applySettingsInlineUiState(
        Boolean(enabledEl?.checked),
        seg?.dataset.selectedMode || state.settings.inlineMode
      );
    });

    $('#set-inline-enabled')?.addEventListener('change', (e) => {
      const seg = $('#set-inline-mode-seg');
      applySettingsInlineUiState(Boolean(e.target.checked), seg?.dataset.selectedMode || state.settings.inlineMode);
    });

    $$('#set-inline-mode-seg button[data-inline-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.inlineMode;
        const enabledEl = $('#set-inline-enabled');
        if (enabledEl && !enabledEl.checked) enabledEl.checked = true;
        applySettingsInlineUiState(true, mode);
      });
    });

    $('#set-proxy-mode')?.addEventListener('change', (e) => {
      $('#custom-proxy-field').hidden = e.target.value !== 'custom';
    });

    $('#set-voice-engine')?.addEventListener('change', (e) => {
      $('#system-voice-field').hidden = e.target.value !== 'system';
      if (e.target.value === 'system') populateSystemVoiceSelect();
    });

    $('#set-ja-voice-engine')?.addEventListener('change', (e) => {
      const f = $('#ja-system-voice-field');
      if (f) f.hidden = e.target.value !== 'system';
      if (e.target.value === 'system') populateJapaneseSystemVoiceSelect();
    });

    $('#set-theme-mode')?.addEventListener('change', (e) => {
      state.settings.themeMode = e.target.value;
      syncHostTheme();
    });

    $('#btn-test-voice')?.addEventListener('click', async () => {
      const status = $('#voice-test-status');
      const voice = $('#set-voice-engine').value;
      const accent = $('#set-accent').value;
      const rate = Number($('#set-speech-rate').value) || 1.0;
      state.settings.systemVoiceName = $('#set-system-voice')?.value || '';
      status.textContent = '正在加载试听英语语音…';
      const out = await playPronunciation(
        'Evaluating the bilingual thinking companion with multi-voice support.',
        { lang: 'en', voice, accent, rate }
      );
      status.textContent = out ? `✓ 英语播放完成 (${out.voiceUsed})` : '播放失败';
    });

    $('#btn-test-ja-voice')?.addEventListener('click', async () => {
      const status = $('#voice-test-status');
      const voice = $('#set-ja-voice-engine')?.value || 'auto';
      const rate = Number($('#set-speech-rate').value) || 1.0;
      state.settings.jaSystemVoiceName = $('#set-ja-system-voice')?.value || '';
      status.textContent = '正在加载试听日语语音…';
      const out = await playPronunciation(
        '設定ファイルの構造を確認して、テストを実行します。',
        { lang: 'ja', voice, rate }
      );
      status.textContent = out ? `✓ 日语播放完成 (${out.voiceUsed})` : '播放失败';
    });

    if (typeof window.speechSynthesis !== 'undefined' && typeof window.speechSynthesis.addEventListener === 'function') {
      window.speechSynthesis.addEventListener('voiceschanged', () => {
        populateSystemVoiceSelect();
        populateJapaneseSystemVoiceSelect();
      });
    }

    const LLM_PRESETS = {
      deepseek: { protocol: 'openai', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
      openai: { protocol: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
      gemini: { protocol: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-2.0-flash' },
      ollama: { protocol: 'openai', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:7b' },
    };

    $$('[data-llm-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = LLM_PRESETS[btn.dataset.llmPreset];
        if (!p) return;
        $('#set-provider').value = 'llm';
        $('#set-llm-protocol').value = p.protocol;
        $('#set-llm-base').value = p.baseUrl;
        $('#set-llm-model').value = p.model;
        showToast(`已填入 ${btn.textContent} 模板，请填写 API Key 后保存`);
      });
    });

    $('#btn-save-settings')?.addEventListener('click', async () => {
      try {
        const prevScope = state.settings.conversationScope;
        const prevSortOrder = state.settings.thoughtSortOrder;
        const prevTargetLang = state.settings.targetLang;
        const prevStudyLang = state.settings.studyLang;
        const prevShowJaWordGloss = Boolean(state.settings.showJaWordGloss);
        const patch = {
          studyLang: $('#set-study-lang') ? $('#set-study-lang').value : state.settings.studyLang || 'en',
          showFurigana: $('#set-show-furigana') ? $('#set-show-furigana').checked : true,
          showJaWordGloss: $('#set-show-ja-word-gloss') ? $('#set-show-ja-word-gloss').checked : false,
          conversationScope: $('#set-conversation-scope').value,
          thoughtSortOrder: $('#set-thought-sort').value,
          autoCheckUpdates: $('#set-auto-check-updates') ? $('#set-auto-check-updates').checked : true,
          inlineTranslateEnabled: $('#set-inline-enabled').checked,
          inlineMode: $('#set-inline-mode-seg')?.dataset.selectedMode || state.settings.inlineMode || 'bilingual',
          inlineJaWordGloss: $('#set-inline-ja-word-gloss') ? $('#set-inline-ja-word-gloss').checked : false,
          inlineShowVocabHints: $('#set-inline-vocab-hints') ? $('#set-inline-vocab-hints').checked : true,
          inlineShowReviewHint: $('#set-inline-review-hint') ? $('#set-inline-review-hint').checked : true,
          inlineMaxChars: Number($('#set-inline-maxchars').value) || 2400,
          themeMode: $('#set-theme-mode').value,
          uiLang: $('#set-ui-lang').value,
          targetLang: $('#set-target-lang').value,
          voiceEngine: $('#set-voice-engine').value,
          accent: $('#set-accent').value,
          systemVoiceName: $('#set-system-voice')?.value || '',
          jaVoiceEngine: $('#set-ja-voice-engine') ? $('#set-ja-voice-engine').value : 'auto',
          jaSystemVoiceName: $('#set-ja-system-voice')?.value || '',
          speechRate: Number($('#set-speech-rate').value) || 1.0,
          autoSpeak: $('#set-autospeak').checked,
          showCoreHints: $('#set-core-hints').checked,
          provider: $('#set-provider').value,
          llm: {
            protocol: $('#set-llm-protocol').value,
            baseUrl: $('#set-llm-base').value.trim(),
            model: $('#set-llm-model').value.trim(),
            apiKey: $('#set-llm-key').value.trim(),
          },
          proxy: {
            mode: $('#set-proxy-mode').value,
            url: $('#set-proxy-url').value.trim(),
          },
        };
        const res = await apiFetch('/api/settings', { method: 'POST', body: patch });
        state.settings = res.settings;
        syncHostTheme();
        renderHeaderState();
        $('#settings-save-msg').textContent = '✓ 已保存并即时生效';
        showToast('设置已保存');
        if (prevStudyLang !== state.settings.studyLang) {
          state.revealedBlurKeys.clear();
          state.expandedRawEnSteps.clear();
          await loadVocab();
          await loadThoughts({ force: false, silent: false });
        } else if (prevScope !== state.settings.conversationScope) {
          await loadBootstrap({ resetSelection: state.settings.conversationScope === 'current' });
          await loadThoughts({ force: false, silent: false });
        } else if (
          prevTargetLang !== state.settings.targetLang ||
          (state.settings.studyLang === 'ja' &&
            !prevShowJaWordGloss &&
            Boolean(state.settings.showJaWordGloss) &&
            !state.thoughts.jaWordGlossEnabled)
        ) {
          await loadThoughts({ force: false, silent: false });
        } else if (prevSortOrder !== state.settings.thoughtSortOrder) {
          renderReader();
        }
      } catch (err) {
        $('#settings-save-msg').textContent = `保存失败：${err.message}`;
      }
    });

    $('#btn-test-llm')?.addEventListener('click', async () => {
      const msgEl = $('#llm-test-result');
      msgEl.textContent = '测试连接中…';
      try {
        const res = await apiFetch('/api/settings/test-llm', {
          method: 'POST',
          body: {
            protocol: $('#set-llm-protocol').value,
            baseUrl: $('#set-llm-base').value.trim(),
            model: $('#set-llm-model').value.trim(),
            apiKey: $('#set-llm-key').value.trim(),
          },
        });
        msgEl.textContent = `✓ 成功 (${res.elapsedMs}ms): ${res.sample}`;
      } catch (err) {
        msgEl.textContent = `✕ 失败: ${err.message}`;
      }
    });

    $('#btn-clear-cache')?.addEventListener('click', async () => {
      const res = await apiFetch('/api/cache/clear', { method: 'POST' });
      $('#info-cache-count').textContent = String(res.cacheStats?.count || 0);
      showToast('翻译缓存已清空');
    });

    // Soft-update banner & settings actions
    $('#btn-update-notes-toggle')?.addEventListener('click', () => {
      state.update.notesExpanded = !state.update.notesExpanded;
      renderUpdateUI();
    });

    $('#btn-update-now')?.addEventListener('click', () => {
      triggerPluginUpdate();
    });

    $('#btn-update-later')?.addEventListener('click', () => {
      state.update.sessionDismissed = true;
      renderUpdateUI();
    });

    $('#btn-update-skip')?.addEventListener('click', async () => {
      const ver = state.update.latestVersion;
      if (!ver) return;
      try {
        const res = await apiFetch('/api/update/skip', {
          method: 'POST',
          body: { version: ver },
        });
        applyUpdateStatePayload(res);
        renderUpdateUI();
        showToast(`已跳过 v${ver} 提醒，后续有更新版本时再提示`);
      } catch (err) {
        showToast(`保存忽略设置失败：${err.message}`);
      }
    });

    $('#btn-check-update')?.addEventListener('click', async () => {
      const msgEl = $('#settings-update-msg');
      if (msgEl) msgEl.textContent = '';
      await checkForUpdates({ force: true, silent: false });
    });

    $('#btn-settings-update-now')?.addEventListener('click', () => {
      triggerPluginUpdate();
    });

    $('#btn-restart-plugin')?.addEventListener('click', () => {
      triggerPluginRestart();
    });
  }

  // -------------------------------------------------------------------------
  // Boot
  // -------------------------------------------------------------------------
  async function boot() {
    initHostThemeSync();
    initHostConversationListener();
    state.lastHostCid = detectHostConversationId();
    state.conversationId = state.lastHostCid;
    bindEvents();
    try {
      await loadBootstrap();
      syncHostTheme();
      await loadThoughts({ silent: false });
      startPolling();
      if (state.settings.autoCheckUpdates !== false) {
        checkForUpdates({ force: false, silent: true });
      }
    } catch (err) {
      showToast(`初始化异常：${err.message}`);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
