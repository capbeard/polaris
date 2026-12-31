export interface LocalAppSearchFields {
  name?: string;
  author?: string;
  bundleId?: string;
  summary?: string;
  extra?: string;
}

export interface ExpandedSearchQuery {
  query: string;
  synonyms: string[];
}

/**
 * Bidirectional intent synonym clusters for sideloading & open-source apps.
 * Zero external dependencies; strictly used for local search groups only.
 */
export const SEARCH_SYNONYM_CLUSTERS: readonly (readonly string[])[] = [
  ['漫画', '看漫画', '追漫', 'manga', 'comic', 'comics', 'aidoku', 'mihon', 'tachiyomi', 'kotatsu', 'suwayomi', 'komga', 'paperback'],
  ['番剧', '动漫', '追番', '动画', '二次元', 'anime', 'bangumi', 'kazumi', 'dartotsu', 'aniyomi', 'dantotsu', 'miru', 'sora'],
  ['音乐', '听歌', '无损', '音乐播放', 'music', 'spotify', 'audio', 'spotube', 'youtube music', 'ytmusic', 'eeveespotify', 'navidrome', 'subsonic', 'metrolist', 'innertune', 'simpmusic'],
  ['视频', '影视', '追剧', '电影', '媒体库', '播放器', 'video', 'player', 'jellyfin', 'emby', 'plex', 'bilibili', 'b站', '哔哩哔哩', 'mpv', 'vlc', 'infuse', 'vidhub', 'senplayer', 'streamyfin', 'swiftfin'],
  ['短视频', '抖音', '快手', 'tiktok', 'douyin', 'bhtiktok', 'reels'],
  ['油管', 'youtube', 'yt', 'uyou', 'uyouplus', 'uyouenhanced', 'revanced', 'newpipe', 'piped', 'smarttube', 'ytlite'],
  ['签名', '侧载', '自签', '重签', '安装包', 'sign', 'sideload', 'ipa', 'altstore', 'sidestore', 'feather', 'lcsign', 'esign', 'ksign', 'troll', 'trollstore', 'livecontainer', 'scarlet'],
  ['磁力', '种子', '下载', '下载器', 'bt', 'torrent', 'magnet', 'aria2', 'downloader', 'qbittorrent', 'transmission', 'flud', 'libretorrent', 'itorrent', 'seal', 'yt-dlp', 'cobalt'],
  ['模拟器', '掌机', '怀旧', '街机', '游戏机', 'emulator', 'retro', 'retroarch', 'delta', 'provenance', 'ppsspp', 'dolphin', 'ps2', 'ps3', 'wii', 'switch', 'gamecube', 'psp', 'gba', 'nds', '3ds', 'n64', 'xbox', 'windows', 'pc', 'melonx', 'manic', 'eden', 'citron', 'yuzu', 'ryujinx', 'utm', 'winlator', 'nethersx2'],
  ['代理', '翻墙', '科学上网', '梯子', '机场', '分流', '网络', 'proxy', 'vpn', 'clash', 'mihomo', 'sing-box', 'singbox', 'surge', 'loon', 'shadowrocket', '小火箭', 'stash', 'quantumult', 'v2ray', 'hiddify', 'flclash', 'nekobox', 'karing', 'wireguard', 'tailscale'],
  ['虚拟定位', '定位', '修改定位', '伪装定位', 'location', 'gps', 'spoof', 'locsim', 'geranium', 'fakelocation'],
  ['网盘', '云盘', '挂载', '文件同步', 'cloud', 'pikpak', 'alist', 'openlist', 'webdav', 'rclone', 'nextcloud', 'owncloud', 'syncthing'],
  ['密码', '密码管理', '验证器', '二步验证', '两步验证', '令牌', 'password', '2fa', 'totp', 'otp', 'bitwarden', 'keepass', 'vaultwarden', 'aegis', 'authenticator', 'keepassium', 'strongbox'],
  ['笔记', '文档', '阅读', '阅读器', '电子书', '小说', '订阅', 'note', 'notes', 'markdown', 'rss', 'reader', 'epub', 'obsidian', 'logseq', 'joplin', 'legado', 'freshrss', 'netnewswire', 'koreader', 'readest', 'kavita'],
  ['通话录音', '录音', '电话录音', 'recorder', 'call', 'callrecorder', 'trollrecorder'],
  ['电报', '纸飞机', '聊天', '社交', 'telegram', 'tg', 'swiftgram', 'nicegram', 'ayugram', 'nekogram', 'whatsapp', 'discord', 'bunny', 'enmity', 'revenge', 'reddit', 'apollo', 'twitter', 'bhtwitter', 'bluesky', 'mastodon'],
  ['浏览器', '去广告', '广告拦截', '屏蔽广告', 'browser', 'adblock', 'adguard', 'ublock', 'firefox', 'brave', 'cromite', 'orion'],
  ['远程', '远程桌面', '串流', '游戏串流', '终端', 'remote', 'stream', 'streaming', 'moonlight', 'sunshine', 'parsec', 'rustdesk', 'vnc', 'rdp', 'ssh', 'ish', 'termius', 'blink', 'a-shell'],
  ['ai', '人工智能', '大模型', '聊天机器人', 'llm', 'gpt', 'chatgpt', 'claude', 'gemini', 'ollama', 'deepseek', 'copilot', 'openwebui', 'pocketpal', 'chatbox'],
  ['相机', '拍照', '修图', '相册', '图片', '摄影', 'camera', 'photo', 'gallery', 'editor', 'raw', 'immich', 'ente', 'aves', 'gcam'],
  ['文件', '文件管理', '解压', '局域网传输', '快传', '传文件', 'file', 'files', 'manager', 'archive', 'zip', 'localsend', 'filza', 'santander', 'mixplorer'],
  ['剪贴板', '输入法', '键盘', 'clipboard', 'keyboard', 'ime', 'rime', 'hamster', '仓输入法', 'futo', 'heliboard'],
  ['直播', '电视', '电视直播', 'iptv', 'live', 'tv', 'm3u', 'm3u8', 'twitch', 'simple live', 'aptv', 'tivimate'],
  ['多开', '分身', '越狱', '插件', '注入', 'deb', 'tweak', 'jailbreak', 'clone', 'duplicate', 'dopamine', 'sileo', 'zebra', 'misaka', 'nugget', 'cowabunga', 'shizuku'],
  ['记账', '财务', '账单', '预算', 'finance', 'budget', 'expense', 'money', 'firefly', 'actual', 'cashew'],
  ['翻译', '词典', '背单词', '闪卡', '学习', 'translate', 'translator', 'dictionary', 'anki', 'flashcard', 'deepl'],
  ['播客', '有声书', '听书', 'podcast', 'podcasts', 'audiobook', 'audiobookshelf', 'antennapod', 'plappa', 'shelfplayer'],
  ['待办', '任务', '清单', '日程', '番茄钟', 'todo', 'tasks', 'calendar', 'pomodoro', 'habit', 'vikunja', 'ticktick'],
  ['隐私', '安全', '加密', '防火墙', 'privacy', 'security', 'encrypt', 'firewall', 'netguard', 'rethinkdns', 'dns', 'nextdns', 'proton'],
  ['商店', '应用商店', '市场', '软件源', 'store', 'market', 'repo', 'fdroid', 'f-droid', 'droid-ify', 'obtainium', 'altsource', 'polaris']
];

const CLUSTER_PRIMARY_ENGLISH_TERMS: readonly string[] = [
  'manga',
  'anime',
  'music',
  'video',
  'tiktok',
  'youtube',
  'sideload',
  'torrent',
  'emulator',
  'proxy',
  'location',
  'cloud',
  'password',
  'reader',
  'recorder',
  'telegram',
  'adblock',
  'remote',
  'ai',
  'camera',
  'file',
  'keyboard',
  'iptv',
  'tweak',
  'finance',
  'translate',
  'podcast',
  'todo',
  'privacy',
  'store'
];

const CJK_RE = /[\u3400-\u9fff]/;
const ASCII_ALNUM_RE = /^[a-z0-9][a-z0-9.+-]*$/;
const ASCII_FUZZY_QUERY_RE = /^[a-z0-9][a-z0-9.+_-]*$/;

/** Zero-dependency check whether Levenshtein edit distance between two strings is <= 1. */
function isEditDistanceAtMostOne(a: string, b: string): boolean {
  if (a === b) return true;
  const lenDiff = Math.abs(a.length - b.length);
  if (lenDiff > 1) return false;
  if (lenDiff === 0) {
    let diffs = 0;
    for (let i = 0; i < a.length; i += 1) {
      if (a[i] !== b[i]) {
        diffs += 1;
        if (diffs > 1) return false;
      }
    }
    return true;
  }
  const shorter = a.length < b.length ? a : b;
  const longer = a.length < b.length ? b : a;
  let i = 0;
  let j = 0;
  let skipped = false;
  while (i < shorter.length && j < longer.length) {
    if (shorter[i] === longer[j]) {
      i += 1;
      j += 1;
    } else {
      if (skipped) return false;
      skipped = true;
      j += 1;
    }
  }
  return true;
}

function matchesAsciiTypoTolerance(name: string, query: string): boolean {
  if (query.length < 4 || CJK_RE.test(query) || !ASCII_FUZZY_QUERY_RE.test(query)) {
    return false;
  }
  const trimmedName = name.trim();
  if (!trimmedName) return false;
  if (trimmedName.length >= 4 && isEditDistanceAtMostOne(query, trimmedName)) {
    return true;
  }
  const tokens = trimmedName.split(/[\s_-]+/);
  for (const token of tokens) {
    if (token.length >= 4 && isEditDistanceAtMostOne(query, token)) {
      return true;
    }
  }
  return false;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isAsciiWordChar(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122)
  );
}

/**
 * Match a candidate synonym term against a lowercased text field.
 * Short ASCII terms (<= 3 chars, e.g. 'ai', 'bt', 'tv', 'tg', 'pc', 'gps')
 * require ASCII word boundaries so they do not falsely hit inside longer English words.
 */
function fieldMatchesTerm(lowerField: string, term: string): boolean {
  if (!lowerField || !term) return false;
  if (!CJK_RE.test(term) && ASCII_ALNUM_RE.test(term) && term.length <= 3) {
    let idx = lowerField.indexOf(term);
    while (idx !== -1) {
      const before = idx > 0 ? lowerField[idx - 1] : '';
      const after = idx + term.length < lowerField.length ? lowerField[idx + term.length] : '';
      if ((!before || !isAsciiWordChar(before)) && (!after || !isAsciiWordChar(after))) {
        return true;
      }
      idx = lowerField.indexOf(term, idx + 1);
    }
    return false;
  }
  return lowerField.includes(term);
}

function queryMatchesClusterTerm(q: string, qTokens: string[], term: string): boolean {
  if (q === term) return true;
  if (qTokens.includes(term)) return true;
  if (CJK_RE.test(term)) {
    if (term.length >= 2 && q.includes(term)) return true;
    if (q.length >= 2 && CJK_RE.test(q) && term.includes(q)) return true;
    return false;
  }
  if (term.length >= 3 && q.length >= 3) {
    if (q.includes(term)) {
      if (term.length <= 3) {
        return new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(term)}(?:$|[^a-z0-9])`).test(q);
      }
      return true;
    }
    if (q.length >= 4 && term.includes(q)) return true;
  }
  return false;
}

/**
 * Return the single canonical English keyword for a matched CJK intent cluster.
 * Returns null when the query contains no CJK characters or matches no cluster.
 */
export function getPrimaryEnglishIntentTerm(rawQuery: string): string | null {
  const query = rawQuery.trim().toLowerCase();
  if (!query || !CJK_RE.test(query)) return null;
  const qTokens = query.split(/\s+/).filter(Boolean);

  for (let i = 0; i < SEARCH_SYNONYM_CLUSTERS.length; i += 1) {
    const cluster = SEARCH_SYNONYM_CLUSTERS[i];
    const primary = CLUSTER_PRIMARY_ENGLISH_TERMS[i];
    if (!primary) continue;
    for (const term of cluster) {
      if (queryMatchesClusterTerm(query, qTokens, term)) {
        return primary;
      }
    }
  }
  return null;
}

/**
 * Expand a user query with bidirectional intent synonyms from matched clusters.
 * Returns normalized original query and deduplicated expanded synonym terms.
 */
export function expandQuerySynonyms(rawQuery: string): ExpandedSearchQuery {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return { query: '', synonyms: [] };
  const qTokens = query.split(/\s+/).filter(Boolean);
  const synSet = new Set<string>();

  for (const cluster of SEARCH_SYNONYM_CLUSTERS) {
    let matched = false;
    for (const term of cluster) {
      if (queryMatchesClusterTerm(query, qTokens, term)) {
        matched = true;
        break;
      }
    }
    if (matched) {
      for (const term of cluster) {
        if (term !== query) synSet.add(term);
      }
    }
  }

  return { query, synonyms: Array.from(synSet) };
}

function directFieldMatchesQuery(rawField: string, q: string): boolean {
  if (!rawField) return false;
  const lower = rawField.toLowerCase();
  if (!/^[a-z0-9]{1,3}$/.test(q)) {
    return lower.includes(q);
  }
  let idx = lower.indexOf(q);
  while (idx !== -1) {
    const before = idx > 0 ? lower[idx - 1] : '';
    const isWordStart = !before || !isAsciiWordChar(before);
    const isCamelStart =
      idx > 0 && /[a-z]/.test(rawField[idx - 1]) && /[A-Z]/.test(rawField[idx]);
    if (isWordStart || isCamelStart) {
      return true;
    }
    idx = lower.indexOf(q, idx + 1);
  }
  return false;
}

/**
 * Score how well a local app entry matches an expanded search query.
 * - Returns 0 when unmatched.
 * - Direct hits score >= 300 (name exact 1000, name prefix 800, name contains 600,
 *   author/bundleId 450, summary/extra 300).
 * - Synonym-only hits score <= 120 (name 120, author/bundleId 90, summary/extra 60),
 *   guaranteeing direct hits always rank strictly above synonym-expanded hits.
 */
export function scoreLocalAppMatch(
  fields: LocalAppSearchFields,
  expanded: ExpandedSearchQuery
): number {
  const q = expanded.query;
  if (!q) return 0;

  const rawName = fields.name || '';
  const rawAuthor = fields.author || '';
  const rawBundleId = fields.bundleId || '';
  const rawSummary = fields.summary || '';
  const rawExtra = fields.extra || '';

  const name = rawName.toLowerCase();
  const author = rawAuthor.toLowerCase();
  const bundleId = rawBundleId.toLowerCase();
  const summary = rawSummary.toLowerCase();
  const extra = rawExtra.toLowerCase();

  // Direct hits (always >= 300)
  if (name === q) return 1000;
  if (name.startsWith(q)) return 800;
  if (directFieldMatchesQuery(rawName, q)) return 600;
  if (directFieldMatchesQuery(rawAuthor, q) || directFieldMatchesQuery(rawBundleId, q)) return 450;
  if (directFieldMatchesQuery(rawSummary, q) || directFieldMatchesQuery(rawExtra, q)) return 300;

  // Synonym-expanded hits (strictly <= 120)
  if (expanded.synonyms.length > 0) {
    let bestSynonymScore = 0;
    for (const syn of expanded.synonyms) {
      if (fieldMatchesTerm(name, syn)) {
        return 120;
      }
      if (bestSynonymScore < 90 && (fieldMatchesTerm(author, syn) || fieldMatchesTerm(bundleId, syn))) {
        bestSynonymScore = 90;
      } else if (
        bestSynonymScore < 60 &&
        (fieldMatchesTerm(summary, syn) || fieldMatchesTerm(extra, syn))
      ) {
        bestSynonymScore = 60;
      }
    }
    if (bestSynonymScore > 0) return bestSynonymScore;
  }

  // Low-weight fallback: 1-character typo tolerance on English app name (strictly < synonym scores)
  if (matchesAsciiTypoTolerance(name, q)) {
    return 30;
  }

  return 0;
}
