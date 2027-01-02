import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { beforeEach, describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT_DIR, 'src');

// In-memory Web Storage & window mock for browser-targeted pure modules
function createMemoryStorage() {
  const store = new Map();
  return {
    getItem: (key) => (store.has(String(key)) ? store.get(String(key)) : null),
    setItem: (key, value) => {
      store.set(String(key), String(value));
    },
    removeItem: (key) => {
      store.delete(String(key));
    },
    clear: () => {
      store.clear();
    },
    key: (i) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    }
  };
}

const memLocal = createMemoryStorage();
const memSession = createMemoryStorage();
const eventTarget = new EventTarget();

globalThis.window = {
  localStorage: memLocal,
  sessionStorage: memSession,
  location: { protocol: 'https:', hostname: 'polaris.local' },
  addEventListener: eventTarget.addEventListener.bind(eventTarget),
  removeEventListener: eventTarget.removeEventListener.bind(eventTarget),
  dispatchEvent: eventTarget.dispatchEvent.bind(eventTarget)
};
globalThis.localStorage = memLocal;
globalThis.sessionStorage = memSession;

// Zero-dependency loader hooks for @/ alias, extensionless .ts imports, and Capacitor stubs
const CAPACITOR_STUBS = {
  '@capacitor/core': 'export const Capacitor = { isNativePlatform: () => false, getPlatform: () => "web", isPluginAvailable: () => false }; export const CapacitorHttp = { get: async () => ({ status: 0, data: null }) }; export const registerPlugin = () => ({});',
  '@capacitor/app': 'export const App = { addListener: async () => ({ remove: async () => {} }), getLaunchUrl: async () => null };',
  '@capacitor/app-launcher': 'export const AppLauncher = { canOpenUrl: async () => ({ value: false }), openUrl: async () => ({ completed: false }) };',
  '@capacitor/browser': 'export const Browser = { open: async () => {} };',
  '@capacitor/haptics': 'export const Haptics = { impact: async () => {}, selectionChanged: async () => {}, notification: async () => {} }; export const ImpactStyle = { Light: "LIGHT", Medium: "MEDIUM", Heavy: "HEAVY" }; export const NotificationType = { Success: "SUCCESS", Warning: "WARNING", Error: "ERROR" };',
  '@capacitor/local-notifications': 'export const LocalNotifications = { checkPermissions: async () => ({ display: "denied" }), requestPermissions: async () => ({ display: "denied" }), schedule: async () => {}, addListener: async () => ({ remove: async () => {} }) };',
  '@capacitor/status-bar': 'export const StatusBar = { setStyle: async () => {} }; export const Style = { Dark: "DARK", Light: "LIGHT", Default: "DEFAULT" };'
};

function resolveTsFile(basePath) {
  const candidates = [
    basePath,
    `${basePath}.ts`,
    `${basePath}.tsx`,
    path.join(basePath, 'index.ts')
  ];
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) {
      return pathToFileURL(c).href;
    }
  }
  return null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier in CAPACITOR_STUBS) {
      return {
        url: `data:text/javascript;base64,${Buffer.from(CAPACITOR_STUBS[specifier]).toString('base64')}`,
        shortCircuit: true
      };
    }
    if (specifier.startsWith('@/')) {
      const target = resolveTsFile(path.join(SRC_DIR, specifier.slice(2)));
      if (target) return { url: target, shortCircuit: true };
    }
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      context.parentURL?.startsWith('file://')
    ) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const target = resolveTsFile(path.resolve(parentDir, specifier));
      if (target) return { url: target, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  }
});

const {
  compareVersions,
  ensureAutoMirrorSpeedtest,
  formatVersionBadge,
  formatVersionUpgradeText,
  getCachedMirrorBenchmark,
  isMirrorRuntimeFallbackDirect,
  isPrereleaseVersion,
  isVersionUpdatePending,
  normalizeVersionTag
} = await import('@/lib/mirror');
const {
  ETAG_CACHE_KEY,
  buildRepoIndexMap,
  checkFavoritesLiveUpdates,
  cleanReleaseNotesText,
  collectFavoriteLiveTargets,
  enforceChannelVersionSafety,
  findCatalogEntryForFavorite,
  getCachedLiveReleases,
  overlayLiveReleaseOnApp,
  parseGitHubAlertMarker,
  pickBestReleaseAssetClient,
  pickPreferredReleaseNotes,
  tokenizeInlineMarkdown
} = await import('@/lib/githubReleases');
const { getAvatarInitial } = await import('@/lib/format');
const { formatRelativeTime } = await import('@/lib/time');
const {
  computeReleasesDownloads,
  dedupeCatalogByOrigin,
  extractSupportedPlatformsFromAssets,
  pickBestReleaseAsset,
  writeCatalogWithSplitNotes
} = await import('../scripts/pipeline/lib.mjs');
const {
  CUSTOM_SOURCE_CACHE_UPDATED_EVENT,
  buildCustomSourceAppMap,
  evaluateCustomSourceHealth,
  hydrateCustomSourceCache,
  pruneCustomSourceCache,
  readCustomSourceCache,
  recordCustomSourceFetchFailure,
  removeCustomSourceCacheEntry,
  resetCustomSourceCacheForTesting,
  saveCustomSourceCacheEntry
} = await import('@/lib/customSourceCache');
const {
  expandQuerySynonyms,
  getPrimaryEnglishIntentTerm,
  scoreLocalAppMatch
} = await import('@/lib/searchSynonyms');
const {
  PERSONAL_ALTSOURCE_FILENAME,
  PERSONAL_ALTSOURCE_ICON_PATH,
  PERSONAL_ALTSOURCE_MIN_COOLDOWN_MS,
  PERSONAL_ALTSOURCE_STORAGE_KEY,
  PERSONAL_ALTSOURCE_TINT_COLOR,
  buildPersonalAltSource,
  buildSourceSchemeUrl,
  buildStableGistRawUrl,
  computePersonalAltSourceFingerprint,
  getPersonalAltSourceState,
  isConflictingSyncGistId,
  maybeAutoSyncPersonalAltSource,
  publishPersonalAltSource,
  resolveAltSourceBundleId,
  savePersonalAltSourceState,
  unbindPersonalAltSource
} = await import('@/lib/personalAltSource');
const {
  buildGitHubBareSearchQualifier,
  buildGitHubSearchQualifier,
  dedupeLocalSearchGroups,
  fetchGitHubRepoRelease,
  getAppEntityDedupKey,
  getGitHubHitAuxBadge,
  isGitHubHitFolded,
  isNoiseRepo,
  pickBestLocalRepoIcon,
  searchGitHubAltSources,
  searchGitHubRepos,
  shouldSupplementBareGitHubSearch
} = await import('@/lib/githubSearch');
const {
  cleanSourceSummary,
  deriveInstallHints,
  fetchAndParseAltSource,
  getAppInstallHints,
  parseCustomSourcePayload
} = await import('@/lib/altsource');
const { classifyAppCategory } = await import('@/lib/classify');
const {
  LEGACY_WEB_HOST,
  PRIMARY_WEB_ORIGIN,
  sanitizeTelegramUrl,
  shouldShowLegacyDomainBanner
} = await import('@/lib/url');
const {
  computeDownloadsNorm,
  computeFreshnessNorm,
  computeRadarScore,
  computeStarsDelta7dFromHistory,
  evaluateCatalogRadar,
  updateStarsHistorySnapshot
} = await import('@/lib/radar');
const {
  clearDataMemoryCache,
  fetchIosApps,
  fetchJsonWithTimeout,
  getAppMaintenanceBadge,
  getLocalizedCollectionText,
  getLocalizedSummary,
  orderCollectionsForLocale,
  resolveCollectionApps,
  sortAppsByDownloads,
  sortAppsByRadar
} = await import('@/lib/data');
const {
  NETWORK_STATE_EVENT,
  getOfflineBannerState,
  isDocumentHidden,
  isTransientNetworkError,
  reportNetworkOnline,
  reportOfflineCacheHit,
  saveCachedJson
} = await import('@/lib/native/offlineCache');
const {
  LOCALE_CHANGE_EVENT,
  LOCALE_MESSAGES,
  getStoredLanguagePref,
  resolveLocale,
  t
} = await import('@/lib/i18n');
const {
  FRESH_FAVORITE_CALIBRATION_WINDOW_MS,
  STORAGE_KEYS,
  addCustomSource,
  buildAppFavoriteSnapshot,
  calibrateFreshFavorites,
  clearGitHubToken,
  disconnectGistSyncLocal,
  exportBackupJson,
  getCustomSources,
  getDefaultPrefs,
  getEffectiveGitHubToken,
  getFavoriteTrackedVersion,
  getFavorites,
  getGistSyncMeta,
  getGistSyncToken,
  getGitHubToken,
  getGitHubTokenSource,
  getLastUsedSigner,
  getPrefs,
  getSavedAppsTab,
  importBackupJson,
  recordDownloadFavorite,
  reorderCustomSources,
  savePrefs,
  setGistSyncMeta,
  setGistSyncToken,
  setGitHubToken,
  setLastUsedSigner,
  setSavedAppsTab,
  shouldCalibrateFreshFavorite,
  toggleFavorite,
  toggleFavoriteTrackingPaused
} = await import('@/lib/storage');
const {
  IOS_SIGNERS,
  buildSignerUrl,
  formatCustomSignerShortLabel,
  getAvailableSigners,
  getSignerById,
  resolvePrimarySignerId,
  sanitizeCustomSigner,
  validateCustomSignerTemplate
} = await import('@/lib/native/signers');
const {
  GIST_BACKUP_FILENAME,
  GIST_SYNC_TOKEN_URL,
  connectAndSyncGist,
  mergeSyncPayloads,
  mergeUserPrefs,
  normalizeSourceUrlKey,
  sanitizeSyncPayload,
  sanitizeSyncPrefs,
  syncNowGist
} = await import('@/lib/gistSync');
const {
  QUICK_ACTION_EVENT,
  buildWebTranslateUrl,
  clearInstalledSignersCache,
  consumePendingQuickAction,
  detectInstalledSigners,
  detectReleaseNotesTranslationTarget,
  getNativeTranslationAvailability,
  normalizeQuickActionId,
  routeQuickAction,
  shareContent,
  syncNativeQuickActions,
  translateReleaseNotes
} = await import('@/lib/native');

beforeEach(() => {
  memLocal.clear();
  memSession.clear();
  resetCustomSourceCacheForTesting();
});

describe('1. 版本号比对与预发布防误催更', () => {
  it('1.2 与 1.2.0 / v1.2.0 视为同版本', () => {
    assert.equal(compareVersions('1.2', '1.2.0'), 'current');
    assert.equal(compareVersions('v1.2.0', '1.2'), 'current');
    assert.equal(compareVersions('1.2.0', '1.2.1'), 'update');
    assert.equal(compareVersions('1.2.1', '1.2.0'), 'current');
  });

  it('清洗非标准 GitHub Tag 前缀并准确比较语义版本', () => {
    assert.equal(normalizeVersionTag('ipa-v0.5.1'), '0.5.1');
    assert.equal(normalizeVersionTag('vipa-v0.5.1'), '0.5.1');
    assert.equal(normalizeVersionTag('mobile-v0.4.21'), '0.4.21');
    assert.equal(normalizeVersionTag('vmobile-v0.4.21'), '0.4.21');

    assert.equal(formatVersionBadge('ipa-v0.5.1'), 'v0.5.1');
    assert.equal(formatVersionBadge('vipa-v0.5.1'), 'v0.5.1');
    assert.equal(formatVersionBadge('vmobile-v0.4.21'), 'v0.4.21');

    assert.equal(compareVersions('ipa-v0.5.1', '0.5.2'), 'update');
    assert.equal(compareVersions('vipa-v0.5.1', '0.5.1'), 'current');
    assert.equal(compareVersions('vmobile-v0.4.21', '0.4.22'), 'update');
    assert.equal(compareVersions('mobile-v0.4.21', '0.4.21'), 'current');
    assert.equal(compareVersions('ipa-v0.5.2', '0.5.1'), 'current');
  });

  it('准确识别预发布版特征且不误伤正式版', () => {
    for (const v of [
      'nightly',
      '1.2.0-alpha.1',
      '2.0.0-beta2',
      'v3.1.0-rc.1',
      '1.0.0-canary',
      'dev-20261225',
      '0.9.0-pre.2',
      '1.2.0rc1'
    ]) {
      assert.equal(isPrereleaseVersion(v), true, `expected prerelease: ${v}`);
    }
    for (const v of ['1.2.0', 'v1.19.1', '2026.12.25', '3.0', 'presto-1.0']) {
      assert.equal(isPrereleaseVersion(v), false, `expected stable: ${v}`);
    }
  });

  it('正式版用户不因上游预发布版误报可更新', () => {
    assert.equal(compareVersions('1.2.0', '1.3.0-beta.1'), 'current');
    assert.equal(compareVersions('1.2.0', '2.0.0-nightly'), 'current');
    assert.equal(isVersionUpdatePending('1.2.0', '1.3.0-rc.1'), false);
    // 预发布版升级到同号正式版应提示更新
    assert.equal(compareVersions('1.2.0-beta.1', '1.2.0'), 'update');
    assert.equal(isVersionUpdatePending('1.2.0-beta.1', '1.2.0'), true);
    // 跳过版本生效
    assert.equal(isVersionUpdatePending('1.2.0', '1.3.0', '1.3.0'), false);
  });
});

describe('2. 更新日志 HTML 标签与实体清洗', () => {
  it('剥离注释与 HTML 标签、解码常见实体并折叠多余空行', () => {
    const raw = [
      '<!-- auto generated note -->',
      '<details><summary>更新明细</summary>',
      '<p>修复&nbsp;Safari &amp; WebView &lt;bug&gt; &quot;flash&quot; &#39;ok&#39;</p>',
      '<br/>',
      '',
      '',
      '',
      '- **重点**：新增 `v0.4.3` 防呆闸门',
      '</details>'
    ].join('\n');

    const cleaned = cleanReleaseNotesText(raw);
    assert.equal(cleaned.includes('<!--'), false);
    assert.equal(cleaned.includes('<details>'), false);
    assert.equal(cleaned.includes('<summary>'), false);
    assert.equal(cleaned.includes('<p>'), false);
    assert.equal(cleaned.includes('&nbsp;'), false);
    assert.equal(cleaned.includes('Safari & WebView <bug> "flash" \'ok\''), true);
    assert.equal(cleaned.includes('更新明细'), true);
    assert.equal(cleaned.includes('- **重点**：新增 `v0.4.3` 防呆闸门'), true);
    assert.equal(/\n{3,}/.test(cleaned), false);
  });
});

describe('3. 自定义源解析（AltSource / Polaris JSON / APK / 容错）', () => {
  it('解析 AltSource JSON 并识别 .ipa 直链', () => {
    const res = parseCustomSourcePayload(
      {
        name: 'Test AltSource',
        apps: [
          {
            name: 'DemoIPA',
            bundleIdentifier: 'com.example.demo',
            developerName: 'capbeard',
            version: '1.2.3',
            downloadURL: 'https://github.com/capbeard/demo/releases/download/v1.2.3/Demo.ipa',
            subtitle: '测试应用'
          }
        ]
      },
      'https://example.com/apps.json',
      'ios'
    );
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.sourceName, 'Test AltSource');
      assert.equal(res.apps.length, 1);
      assert.equal(res.apps[0].platform, 'ios');
      assert.equal(res.apps[0].channels[0].action, 'ipa');
    }
  });

  it('AltSource 顶层陈旧 versionDate 被更新的 versions[].date 覆盖（取最新有效日期）', () => {
    const res = parseCustomSourcePayload(
      {
        name: 'Date Source',
        apps: [
          {
            name: 'DateApp',
            bundleIdentifier: 'com.example.dateapp',
            developerName: 'capbeard',
            versionDate: '2020-01-01T00:00:00Z',
            versions: [
              {
                version: '2.0.0',
                date: '2026-12-01T00:00:00Z',
                downloadURL: 'https://example.com/DateApp.ipa'
              }
            ]
          }
        ]
      },
      'https://example.com/date.json',
      'ios'
    );
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.apps[0].channels[0].releasedAt, '2026-12-01T00:00:00Z');
    }
  });

  it('解析 Polaris JSON items 并识别 iOS .ipa', () => {
    const res = parseCustomSourcePayload(
      {
        name: 'Polaris Feed',
        items: [
          {
            canonicalId: 'ios:org.demo.app',
            name: 'DemoIPA',
            channels: [
              {
                url: 'https://github.com/org/demo/releases/download/v2.0.0/demo-ios.ipa',
                version: '2.0.0'
              }
            ],
            summary: 'iOS 测试包'
          }
        ]
      },
      'https://example.com/polaris.json',
      'ios'
    );
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.apps.length, 1);
      assert.equal(res.apps[0].platform, 'ios');
      assert.equal(res.apps[0].channels[0].action, 'ipa');
    }
  });

  it('对非法 JSON 与未知结构安全返回 ok: false', () => {
    const badJson = parseCustomSourcePayload('{not valid json', 'https://example.com/bad.json');
    assert.equal(badJson.ok, false);
    if (!badJson.ok) assert.equal(badJson.errorType, 'format');

    const unknownObj = parseCustomSourcePayload({ hello: 'world' }, 'https://example.com/x.json');
    assert.equal(unknownObj.ok, false);
    if (!unknownObj.ok) assert.equal(unknownObj.errorType, 'format');
  });
});

describe('4. 备份导入导出（保留既有数据、trackingPaused 兼容、不含 Token）', () => {
  it('导出 v4 备份保留 trackingPaused 且绝不包含 GitHub Token', () => {
    setGitHubToken('ghp_TEST_FAKE_SECRET_123456');
    assert.equal(getGitHubToken(), 'ghp_TEST_FAKE_SECRET_123456');

    toggleFavorite({
      type: 'app',
      id: 'ios:com.example.pause',
      canonicalId: 'ios:com.example.pause',
      trackedVersion: '1.0.0',
      snapshot: {
        name: 'PauseApp',
        summary: '暂停追踪测试',
        version: '1.0.0',
        url: 'https://github.com/example/pause/releases/download/v1.0.0/Pause.ipa',
        repoUrl: 'https://github.com/example/pause'
      }
    });
    const paused = toggleFavoriteTrackingPaused('ios:com.example.pause');
    assert.equal(paused, true);

    const backup = exportBackupJson();
    const raw = JSON.stringify(backup);
    assert.equal(backup.version, 4);
    assert.equal(raw.includes('ghp_TEST_FAKE_SECRET_123456'), false);
    assert.equal(backup.favorites[0]?.trackingPaused, true);

    // 清空后导入恢复 trackingPaused
    memLocal.clear();
    const imported = importBackupJson(raw);
    assert.equal(imported.ok, true);
    assert.equal(imported.favoritesCount, 1);
    const restored = getFavorites();
    assert.equal(restored.length, 1);
    assert.equal(restored[0].trackingPaused, true);
  });

  it('导入非法 JSON、不支持版本或局部备份时不丢失既有收藏', () => {
    toggleFavorite({
      type: 'app',
      id: 'ios:com.example.keep',
      canonicalId: 'ios:com.example.keep',
      trackedVersion: '2.0.0',
      snapshot: {
        name: 'KeepApp',
        summary: '保留测试',
        version: '2.0.0',
        url: 'https://github.com/example/keep/releases/download/v2.0.0/Keep.ipa'
      }
    });

    const bad = importBackupJson('not-json');
    assert.equal(bad.ok, false);
    assert.equal(getFavorites().length, 1);

    const unsupported = importBackupJson(JSON.stringify({ version: 99, favorites: [] }));
    assert.equal(unsupported.ok, false);
    assert.equal(getFavorites().length, 1);

    // 缺少 favorites 字段的局部备份不应清空现有收藏
    const partial = importBackupJson(JSON.stringify({ version: 4, prefs: { theme: 'dark' } }));
    assert.equal(partial.ok, true);
    assert.equal(getFavorites().length, 1);
    assert.equal(getFavorites()[0].canonicalId, 'ios:com.example.keep');
  });
});

describe('5. 自定义源 Telegram 链接提取与严格白名单拦截', () => {
  it('sanitizeTelegramUrl 仅放行 https://t.me、https://telegram.me 与 tg://', () => {
    assert.equal(sanitizeTelegramUrl('https://t.me/polaris_ipa_chat'), 'https://t.me/polaris_ipa_chat');
    assert.equal(sanitizeTelegramUrl('https://telegram.me/polaris_ipa/123'), 'https://telegram.me/polaris_ipa/123');
    assert.equal(sanitizeTelegramUrl('tg://resolve?domain=polaris_ipa'), 'tg://resolve?domain=polaris_ipa');

    for (const bad of [
      'http://t.me/polaris_ipa',
      'https://t.me/',
      'https://t.me.evil.com/polaris_ipa',
      'https://evil.com/t.me/polaris_ipa',
      'javascript:alert(1)',
      'tg://',
      ''
    ]) {
      assert.equal(sanitizeTelegramUrl(bad), undefined, `expected rejected: ${bad}`);
    }
  });

  it('从自定义源显式字段与描述正文中安全提取 Telegram 链接并拦截非白名单外链', () => {
    const res = parseCustomSourcePayload(
      {
        name: 'TG Test Source',
        apps: [
          {
            name: 'ExplicitTG',
            bundleIdentifier: 'com.example.tg1',
            downloadURL: 'https://github.com/example/tg1/releases/download/v1.0.0/App.ipa',
            telegramUrl: 'https://t.me/polaris_ipa/42'
          },
          {
            name: 'InlineTG',
            bundleIdentifier: 'com.example.tg2',
            downloadURL: 'https://github.com/example/tg2/releases/download/v1.0.0/App2.ipa',
            localizedDescription: '免中转高速下载：https://telegram.me/polaris_ipa_chat/9'
          },
          {
            name: 'BlockedEvil',
            bundleIdentifier: 'com.example.tg3',
            downloadURL: 'https://github.com/example/tg3/releases/download/v1.0.0/App3.ipa',
            telegramUrl: 'https://evil.example/t.me/fake',
            description: '危险链接 javascript:alert(1) 与 http://t.me/insecure'
          }
        ]
      },
      'https://example.com/tg-source.json',
      'ios'
    );
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.apps[0].telegramUrl, 'https://t.me/polaris_ipa/42');
      assert.equal(res.apps[1].telegramUrl, 'https://telegram.me/polaris_ipa_chat/9');
      assert.equal(res.apps[2].telegramUrl, undefined);
    }
  });
});

describe('6. 反“唯星标论”热度雷达排序算法（computeRadarScore / 增速微标 / 确定性微扰）', () => {
  const NOW = '2026-12-28T12:00:00.000Z';
  const DATE_KEY = '2026-12-28';

  it('昨天发版的 300 星活跃应用综合分显著高于 2 年未更新的 5 万星停更应用', () => {
    const activeNewcomer = {
      canonicalId: 'ios:com.example.active300',
      platform: 'ios',
      name: 'ActiveNewcomer',
      summary: '活跃维护的新锐开源工具',
      category: 'tool',
      featured: false,
      stars: 300,
      versionDate: '2026-12-27T12:00:00.000Z',
      channels: []
    };
    const abandonedGiant = {
      canonicalId: 'ios:com.example.stale50k',
      platform: 'ios',
      name: 'AbandonedGiant',
      summary: '两年未发版的五万星老项目',
      category: 'tool',
      featured: false,
      stars: 50000,
      versionDate: '2024-12-20T12:00:00.000Z',
      channels: []
    };

    const activeScore = computeRadarScore(activeNewcomer, { now: NOW, dateKey: DATE_KEY });
    const staleScore = computeRadarScore(abandonedGiant, { now: NOW, dateKey: DATE_KEY });
    assert.ok(
      activeScore > staleScore,
      `expected active 300-star (${activeScore}) > abandoned 50k-star (${staleScore})`
    );

    const sorted = sortAppsByRadar([abandonedGiant, activeNewcomer], {
      now: NOW,
      dateKey: DATE_KEY
    });
    assert.equal(sorted[0].canonicalId, activeNewcomer.canonicalId);
    assert.equal(sorted[1].canonicalId, abandonedGiant.canonicalId);
  });

  it('30 天前更新的 2 万星精品不被 1 小时前更新的 50 星小工具轻易反超', () => {
    const curatedFlagship = {
      canonicalId: 'ios:com.example.flagship20k',
      platform: 'ios',
      name: 'CuratedFlagship',
      summary: '月度稳定发版的高口碑开源精品',
      category: 'tool',
      featured: true,
      stars: 20000,
      versionDate: '2026-11-28T12:00:00.000Z',
      channels: []
    };
    const tinyFreshTool = {
      canonicalId: 'ios:com.example.tiny50',
      platform: 'ios',
      name: 'TinyFreshTool',
      summary: '刚发版的小体量工具',
      category: 'tool',
      featured: false,
      stars: 50,
      versionDate: '2026-12-28T11:00:00.000Z',
      channels: []
    };

    const flagshipScore = computeRadarScore(curatedFlagship, { now: NOW, dateKey: DATE_KEY });
    const tinyScore = computeRadarScore(tinyFreshTool, { now: NOW, dateKey: DATE_KEY });
    assert.ok(
      flagshipScore > tinyScore,
      `expected 30d 20k-star flagship (${flagshipScore}) > 1h 50-star tool (${tinyScore})`
    );

    const sorted = sortAppsByRadar([tinyFreshTool, curatedFlagship], {
      now: NOW,
      dateKey: DATE_KEY
    });
    assert.equal(sorted[0].canonicalId, curatedFlagship.canonicalId);
  });

  it('7 日星标暴涨项目获得明确增速加分与稀缺 rising 判定，常规近期更新不产出冗余微标', () => {
    const baseApp = {
      canonicalId: 'ios:com.example.steady',
      stars: 350,
      versionDate: '2026-12-20T12:00:00.000Z'
    };
    const surgingApp = {
      canonicalId: 'ios:com.example.surging',
      stars: 350,
      starsDelta7d: 140,
      versionDate: '2026-12-27T12:00:00.000Z'
    };

    const steadyScore = computeRadarScore(baseApp, {
      now: NOW,
      dateKey: DATE_KEY,
      jitter: false
    });
    const surgingSameAgeScore = computeRadarScore(
      { ...baseApp, starsDelta7d: 140 },
      { now: NOW, dateKey: DATE_KEY, jitter: false }
    );
    assert.ok(
      surgingSameAgeScore - steadyScore >= 10,
      `expected strong 7d velocity bonus, got ${surgingSameAgeScore - steadyScore}`
    );

    // Build a 10-item catalog via 14-day stars history snapshot
    let history = { schemaVersion: 1, days: {} };
    const oldCatalog = Array.from({ length: 10 }, (_, idx) => ({
      canonicalId: idx === 0 ? surgingApp.canonicalId : `ios:com.example.app${idx}`,
      stars: idx === 0 ? 210 : 500 + idx * 100
    }));
    history = updateStarsHistorySnapshot(history, oldCatalog, '2026-12-21', 14);

    const currentCatalog = oldCatalog.map((item, idx) => ({
      canonicalId: item.canonicalId,
      stars: idx === 0 ? 350 : item.stars + (idx === 1 ? 12 : 2),
      versionDate:
        idx === 0
          ? '2026-12-27T12:00:00.000Z' // surging +140 -> scarce 'rising' badge
          : idx === 2
            ? '2026-12-26T18:00:00.000Z' // routine recent update -> no redundant capsule badge
            : '2026-12-10T12:00:00.000Z'
    }));
    history = updateStarsHistorySnapshot(history, currentCatalog, DATE_KEY, 14);

    assert.equal(
      computeStarsDelta7dFromHistory(surgingApp.canonicalId, 350, history, DATE_KEY),
      140
    );

    const evaluated = evaluateCatalogRadar(currentCatalog, {
      now: NOW,
      dateKey: DATE_KEY,
      history
    });
    assert.equal(evaluated[0].starsDelta7d, 140);
    assert.equal(evaluated[0].radarBadge, 'rising');
    // idx=1 only gained +12 (< 20 threshold), must NOT get 'rising'
    assert.equal(evaluated[1].radarBadge, undefined);
    // idx=2 released within 3 days without star surge, must NOT emit redundant 'fresh' badge
    assert.equal(evaluated[2].radarBadge, undefined);
  });

  it('无历史快照与缺失异常字段时不产出 NaN，且同日微扰完全确定性一致', () => {
    const edgeInputs = [
      {},
      null,
      undefined,
      { canonicalId: 'ios:missing-fields' },
      { canonicalId: 'ios:nan-stars', stars: Number.NaN, starsDelta7d: Number.NaN, versionDate: 'not-a-date' },
      { canonicalId: 'ios:negative-stars', stars: -100, starsDelta7d: -50, updatedAt: '' }
    ];

    for (const sample of edgeInputs) {
      const score = computeRadarScore(sample, { now: NOW, dateKey: DATE_KEY });
      assert.equal(typeof score, 'number');
      assert.equal(Number.isNaN(score), false, 'score must never be NaN');
      assert.equal(Number.isFinite(score), true, 'score must always be finite');
      assert.ok(score > 0, `expected positive finite score, got ${score}`);
    }

    const target = {
      canonicalId: 'ios:com.sidestore.SideStore',
      stars: 4200,
      versionDate: '2026-12-20T08:00:00.000Z'
    };
    const sameDayRun1 = computeRadarScore(target, { now: NOW, dateKey: '2026-12-28' });
    const sameDayRun2 = computeRadarScore(target, { now: NOW, dateKey: '2026-12-28' });
    assert.equal(sameDayRun1, sameDayRun2);

    const noJitter = computeRadarScore(target, { now: NOW, jitter: false });
    const nextDay = computeRadarScore(target, { now: NOW, dateKey: '2026-12-29' });
    assert.notEqual(sameDayRun1, nextDay);
    assert.ok(Math.abs(sameDayRun1 - noJitter) <= noJitter * 0.030001);
    assert.ok(Math.abs(nextDay - noJitter) <= noJitter * 0.030001);
  });
});

describe('7. 通知与提醒偏好默认值及老用户字段静默兼容', () => {
  it('默认关闭 6 天重签提醒；老备份中的 localUpdateNotifyEnabled 字段保持静默读写兼容', () => {
    const defaults = getDefaultPrefs();
    assert.equal(defaults.localUpdateNotifyEnabled, false);
    assert.equal(defaults.resignReminderEnabled, false);

    const freshPrefs = getPrefs();
    assert.equal(freshPrefs.localUpdateNotifyEnabled, false);
    assert.equal(freshPrefs.resignReminderEnabled, false);

    // 老用户已有配置与旧备份字段仍可静默保留，不破坏导入与 Gist 合并
    savePrefs({ localUpdateNotifyEnabled: true, resignReminderEnabled: true });
    const legacyPrefs = getPrefs();
    assert.equal(legacyPrefs.localUpdateNotifyEnabled, true);
    assert.equal(legacyPrefs.resignReminderEnabled, true);
  });
});

describe('8. 更新说明嵌套行内 Markdown 解析与安全防护', () => {
  it('支持粗体内含行内代码与安全链接，以及链接文本内含粗体与行内代码', () => {
    const boldWithCode = tokenizeInlineMarkdown('**手机安装：只需下载 `xxx.apk`。**');
    assert.deepEqual(boldWithCode, [
      {
        type: 'bold',
        children: [
          { type: 'text', text: '手机安装：只需下载 ' },
          { type: 'code', text: 'xxx.apk' },
          { type: 'text', text: '。' }
        ]
      }
    ]);

    const boldWithLink = tokenizeInlineMarkdown(
      '**详情见 [官方指南](https://github.com/capbeard/polaris) 说明**'
    );
    assert.deepEqual(boldWithLink, [
      {
        type: 'bold',
        children: [
          { type: 'text', text: '详情见 ' },
          {
            type: 'link',
            href: 'https://github.com/capbeard/polaris',
            children: [{ type: 'text', text: '官方指南' }]
          },
          { type: 'text', text: ' 说明' }
        ]
      }
    ]);

    const linkWithNested = tokenizeInlineMarkdown(
      '[下载 **最新版** `Polaris.ipa`](https://github.com/capbeard/polaris/releases)'
    );
    assert.deepEqual(linkWithNested, [
      {
        type: 'link',
        href: 'https://github.com/capbeard/polaris/releases',
        children: [
          { type: 'text', text: '下载 ' },
          { type: 'bold', children: [{ type: 'text', text: '最新版' }] },
          { type: 'text', text: ' ' },
          { type: 'code', text: 'Polaris.ipa' }
        ]
      }
    ]);

    // 拦截非 HTTPS 不安全链接（降级为纯文本，不生成 link 节点）
    const unsafeLink = tokenizeInlineMarkdown('**[点击](http://evil.example.com/x)**');
    assert.deepEqual(unsafeLink, [
      {
        type: 'bold',
        children: [{ type: 'text', text: '点击' }]
      }
    ]);
  });
});

describe('9. 实时追更真实资产直链同步与同平台门禁（v0.6.0 P0）', () => {
  const baseIosApp = {
    canonicalId: 'ios:dsh-go',
    platform: 'ios',
    name: 'dsh-Go',
    repoUrl: 'https://github.com/example/dsh-Go',
    summary: 'Cross-platform client',
    category: 'tool',
    featured: false,
    latestVersion: '2.3.2',
    versionDate: '2026-12-20T08:00:00.000Z',
    updatedAt: '2026-12-20T08:00:00.000Z',
    channels: [
      {
        kind: 'official',
        action: 'ipa',
        label: 'GitHub',
        url: 'https://github.com/example/dsh-Go/releases/download/v2.3.2/dsh-Go-2.3.2.ipa',
        releaseUrl: 'https://github.com/example/dsh-Go/releases/tag/v2.3.2',
        version: '2.3.2',
        sizeBytes: 18_500_000,
        sha256: 'old-sha256',
        releasedAt: '2026-12-20T08:00:00.000Z',
        lastCheckedAt: '2026-12-20T08:00:00.000Z',
        status: 'ok'
      }
    ]
  };

  it('ETAG_CACHE_KEY 升级至 v2 且 checkFavoritesLiveUpdates 写入真实 ipaUrl / apkUrl 与体积', async () => {
    assert.equal(ETAG_CACHE_KEY, 'polaris:gh-etag-cache:v2');
    const origFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          tag_name: 'v2.4.0',
          published_at: '2026-12-28T10:00:00Z',
          html_url: 'https://github.com/example/dsh-Go/releases/tag/v2.4.0',
          body: 'Fix bugs',
          assets: [
            {
              name: 'dsh-Go-2.4.0-ios.ipa',
              browser_download_url:
                'https://github.com/example/dsh-Go/releases/download/v2.4.0/dsh-Go-2.4.0-ios.ipa',
              size: 21_200_000
            },
            {
              name: 'dsh-Go-2.4.0-arm64-v8a.apk',
              browser_download_url:
                'https://github.com/example/dsh-Go/releases/download/v2.4.0/dsh-Go-2.4.0-arm64-v8a.apk',
              size: 32_400_000
            }
          ]
        }),
        {
          status: 200,
          headers: { ETag: '"etag-240"' }
        }
      );

    try {
      const summary = await checkFavoritesLiveUpdates(
        [{ canonicalId: 'ios:dsh-go', repoKey: 'example/dsh-go' }],
        { force: true }
      );
      const cached = getCachedLiveReleases()['example/dsh-go'];
      assert.equal(summary.updatedCount, 1);
      assert.equal(cached.latestVersion, '2.4.0');
      assert.equal(
        cached.ipaUrl,
        'https://github.com/example/dsh-Go/releases/download/v2.4.0/dsh-Go-2.4.0-ios.ipa'
      );
      assert.equal(cached.ipaSize, 21_200_000);
      assert.equal(
        cached.apkUrl,
        'https://github.com/example/dsh-Go/releases/download/v2.4.0/dsh-Go-2.4.0-arm64-v8a.apk'
      );
      assert.equal(cached.apkSize, 32_400_000);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('有同平台资产时 url 与 sizeBytes 同步切换为新版', () => {
    const liveWithIpa = {
      latestVersion: '2.4.0',
      publishedAt: '2026-12-28T10:00:00.000Z',
      releaseUrl: 'https://github.com/example/dsh-Go/releases/tag/v2.4.0',
      ipaUrl: 'https://github.com/example/dsh-Go/releases/download/v2.4.0/dsh-Go-2.4.0.ipa',
      ipaSize: 22_345_678,
      apkUrl: 'https://github.com/example/dsh-Go/releases/download/v2.4.0/dsh-Go-2.4.0.apk',
      apkSize: 33_000_000,
      checkedAt: Date.now()
    };

    const resolved = overlayLiveReleaseOnApp(baseIosApp, liveWithIpa);
    assert.equal(resolved.latestVersion, '2.4.0');
    assert.equal(resolved.channels[0].version, '2.4.0');
    assert.equal(resolved.channels[0].action, 'ipa');
    assert.equal(
      resolved.channels[0].url,
      'https://github.com/example/dsh-Go/releases/download/v2.4.0/dsh-Go-2.4.0.ipa'
    );
    assert.equal(resolved.channels[0].sizeBytes, 22_345_678);
    assert.equal(resolved.channels[0].sha256, undefined);
    assert.equal(isVersionUpdatePending('2.3.2', resolved.latestVersion), true);
  });

  it('iOS 应用遇到仅含 apkUrl 无 ipaUrl 的 live Release 时不判定可更新、不覆盖原版本与下载链接', () => {
    const androidOnlyLive = {
      latestVersion: '2.3.3',
      publishedAt: '2026-12-27T10:00:00.000Z',
      releaseUrl: 'https://github.com/example/dsh-Go/releases/tag/v2.3.3',
      apkUrl: 'https://github.com/example/dsh-Go/releases/download/v2.3.3/dsh-Go-2.3.3.apk',
      apkSize: 29_000_000,
      checkedAt: Date.now()
    };

    const resolved = overlayLiveReleaseOnApp(baseIosApp, androidOnlyLive);
    assert.equal(resolved.latestVersion, '2.3.2');
    assert.equal(
      resolved.channels[0].url,
      'https://github.com/example/dsh-Go/releases/download/v2.3.2/dsh-Go-2.3.2.ipa'
    );
    assert.equal(resolved.channels[0].sizeBytes, 18_500_000);
    assert.equal(isVersionUpdatePending('2.3.2', resolved.latestVersion), false);
  });

  it('缺失真实资产 URL 时严禁静默透传旧版安装包链接（门禁拦截或安全回退至 releaseUrl）', () => {
    // 场景 A：live 缺少任何同平台资产 URL -> 门禁直接忽略，绝不显示新版配旧链
    const assetlessLive = {
      latestVersion: '2.5.0',
      releaseUrl: 'https://github.com/example/dsh-Go/releases/tag/v2.5.0',
      checkedAt: Date.now()
    };
    const gated = overlayLiveReleaseOnApp(baseIosApp, assetlessLive);
    assert.equal(gated.latestVersion, '2.3.2');
    assert.equal(
      gated.channels[0].url,
      'https://github.com/example/dsh-Go/releases/download/v2.3.2/dsh-Go-2.3.2.ipa'
    );

    // 场景 B：极端脏数据（条目 latestVersion 已被推至 2.5.0 但主通道仍残留 2.3.2 旧包直链）-> 强制剥离旧包直链并回退至 releaseUrl
    const mismatchedEntry = {
      ...baseIosApp,
      latestVersion: '2.5.0'
    };
    const sanitized = enforceChannelVersionSafety(
      mismatchedEntry,
      'https://github.com/example/dsh-Go/releases/tag/v2.5.0'
    );
    assert.equal(sanitized.latestVersion, '2.5.0');
    assert.equal(sanitized.channels[0].action, 'page');
    assert.equal(
      sanitized.channels[0].url,
      'https://github.com/example/dsh-Go/releases/tag/v2.5.0'
    );
    assert.notEqual(
      sanitized.channels[0].url,
      'https://github.com/example/dsh-Go/releases/download/v2.3.2/dsh-Go-2.3.2.ipa'
    );
    assert.equal(sanitized.channels[0].sizeBytes, undefined);
  });
});

describe('10. 新收藏 5 分钟静默基线校准与安装器本地记忆（v0.6.0）', () => {
  it('刚收藏不足 5 分钟且未下载过的应用，首次发现新版静默校准至最新基线，不误报可更新', () => {
    toggleFavorite({
      type: 'app',
      id: 'ios:fresh-app',
      canonicalId: 'ios:fresh-app',
      snapshot: {
        title: 'FreshApp',
        summary: 'Test fresh favorite calibration',
        category: 'tool',
        version: '1.0.0',
        url: 'https://github.com/example/fresh/releases/download/v1.0.0/Fresh.ipa'
      }
    });

    const before = getFavorites().find((f) => f.canonicalId === 'ios:fresh-app');
    assert.ok(before);
    assert.equal(before.trackedVersion, '1.0.0');
    assert.equal(before.downloadedVersion, undefined);

    const savedMs = Date.parse(before.savedAt);
    assert.equal(shouldCalibrateFreshFavorite(before, '1.1.0', savedMs + 30_000), true);

    const calibratedCount = calibrateFreshFavorites(
      { 'ios:fresh-app': '1.1.0' },
      savedMs + 30_000
    );
    assert.equal(calibratedCount, 1);

    const after = getFavorites().find((f) => f.canonicalId === 'ios:fresh-app');
    assert.equal(getFavoriteTrackedVersion(after), '1.1.0');
    assert.equal(isVersionUpdatePending(getFavoriteTrackedVersion(after), '1.1.0'), false);
  });

  it('已下载过、已暂停追踪或收藏超过 5 分钟的记录不静默校准，仍正常判定为可更新', () => {
    // 1. 已下载过（即使刚下载不到 1 分钟）-> 不静默吞掉新版，必须提示可更新
    const dlFav = recordDownloadFavorite({
      type: 'app',
      id: 'ios:downloaded-app',
      canonicalId: 'ios:downloaded-app',
      version: '1.0.0',
      snapshot: {
        title: 'DownloadedApp',
        summary: 'Downloaded',
        category: 'tool',
        version: '1.0.0',
        url: 'https://github.com/example/dl/releases/download/v1.0.0/DL.ipa'
      }
    });
    const dlMs = Date.parse(dlFav.savedAt);
    assert.equal(shouldCalibrateFreshFavorite(dlFav, '1.1.0', dlMs + 10_000), false);

    // 2. 收藏已满/超过 5 分钟 -> 正常触发可更新，不静默覆盖基线
    toggleFavorite({
      type: 'app',
      id: 'ios:older-fav',
      canonicalId: 'ios:older-fav',
      snapshot: {
        title: 'OlderFav',
        summary: 'Older favorite',
        category: 'tool',
        version: '1.0.0'
      }
    });
    const olderFav = getFavorites().find((f) => f.canonicalId === 'ios:older-fav');
    const olderSavedMs = Date.parse(olderFav.savedAt);
    assert.equal(
      shouldCalibrateFreshFavorite(
        olderFav,
        '1.2.0',
        olderSavedMs + FRESH_FAVORITE_CALIBRATION_WINDOW_MS + 1000
      ),
      false
    );
    assert.equal(
      calibrateFreshFavorites(
        {
          'ios:downloaded-app': '1.1.0',
          'ios:older-fav': '1.2.0'
        },
        olderSavedMs + FRESH_FAVORITE_CALIBRATION_WINDOW_MS + 1000
      ),
      0
    );
    assert.equal(
      isVersionUpdatePending(
        getFavoriteTrackedVersion(getFavorites().find((f) => f.canonicalId === 'ios:older-fav')),
        '1.2.0'
      ),
      true
    );

    // 3. 手动暂停追踪的刚收藏项 -> 不校准
    toggleFavorite({
      type: 'app',
      id: 'ios:paused-fresh',
      canonicalId: 'ios:paused-fresh',
      snapshot: {
        title: 'PausedFresh',
        summary: 'Paused',
        category: 'tool',
        version: '1.0.0'
      }
    });
    toggleFavoriteTrackingPaused('ios:paused-fresh');
    const pausedFav = getFavorites().find((f) => f.canonicalId === 'ios:paused-fresh');
    assert.equal(
      shouldCalibrateFreshFavorite(pausedFav, '1.1.0', Date.parse(pausedFav.savedAt) + 5000),
      false
    );
  });

  it('上次使用的安装器默认回退现有设置 / LCSign，仅保存在设备本地且不写入导出备份', () => {
    assert.equal(getLastUsedSigner(), 'lcsign');
    savePrefs({ defaultSigner: 'sidestore' });
    assert.equal(getLastUsedSigner(), 'sidestore');

    setLastUsedSigner('feather');
    assert.equal(getLastUsedSigner(), 'feather');
    assert.equal(memLocal.getItem(STORAGE_KEYS.lastUsedSigner), 'feather');

    const backup = exportBackupJson();
    const backupRaw = JSON.stringify(backup);
    assert.equal(backupRaw.includes('polaris:last-signer:v1'), false);
    assert.equal(backupRaw.includes('feather'), false);
    assert.equal(backup.prefs.defaultSigner, 'sidestore');
  });
});

describe('11. v0.6.1 全局搜索本地去重、更新说明中文小节直取与 -release 尾缀清洗', () => {
  it('本地搜索同实体按 repoKey / canonicalId 去重，严格遵循 收藏 > 开源库 > 软件源 优先级', () => {
    const favXmgo = {
      id: 'fav-1',
      app: {
        canonicalId: 'ios:gh:owner/xmgo',
        repoUrl: 'https://github.com/Owner/XMGO',
        channels: [{ url: 'https://github.com/Owner/XMGO/releases/download/v1.2.0/XMGO.ipa' }]
      }
    };
    const catalogXmgo = {
      canonicalId: 'com.capbeard.ipasource.owner-xmgo',
      repoUrl: 'https://github.com/owner/xmgo',
      channels: [{ url: 'https://github.com/owner/xmgo/releases/download/v1.1.0/XMGO.ipa' }]
    };
    const catalogOnlyApp = {
      canonicalId: 'ios:com.example.catalogonly',
      repoUrl: 'https://github.com/example/catalog-only',
      channels: []
    };
    const customXmgo = {
      key: 'src1:ios:com.owner.xmgo',
      app: {
        canonicalId: 'ios:com.owner.xmgo',
        channels: [{ url: 'https://github.com/owner/xmgo/releases/download/v1.2.0/XMGO.ipa' }]
      }
    };
    const customCatalogClone = {
      key: 'src1:ios:com.example.catalogonly',
      app: {
        canonicalId: 'ios:com.example.catalogonly',
        repoUrl: 'https://github.com/example/catalog-only',
        channels: []
      }
    };
    const customNoRepoA = {
      key: 'src1:ios:com.local.lanapp',
      app: {
        canonicalId: 'ios:com.local.lanapp',
        channels: [{ url: 'http://100.64.0.2:8080/lanapp.ipa' }]
      }
    };
    const customNoRepoDup = {
      key: 'src2:ios:com.local.lanapp',
      app: {
        canonicalId: 'ios:com.local.lanapp',
        channels: [{ url: 'http://100.64.0.3:8080/lanapp.ipa' }]
      }
    };

    const deduped = dedupeLocalSearchGroups(
      {
        favorites: [favXmgo],
        catalog: [catalogXmgo, catalogOnlyApp],
        customSources: [customXmgo, customCatalogClone, customNoRepoA, customNoRepoDup]
      },
      {
        favorite: (item) => getAppEntityDedupKey(item.app),
        catalog: (app) => getAppEntityDedupKey(app),
        customSource: (entry) => getAppEntityDedupKey(entry.app)
      }
    );

    // XMGO 仅保留在「收藏」，不再在「开源库」与「软件源」重复出现
    assert.equal(deduped.favorites.length, 1);
    assert.equal(deduped.favorites[0].id, 'fav-1');
    // catalogOnlyApp 保留在「开源库」，并从「软件源」剔除；无仓库应用按 canonicalId 去重保留首项
    assert.deepEqual(
      deduped.catalog.map((a) => a.canonicalId),
      ['ios:com.example.catalogonly']
    );
    assert.deepEqual(
      deduped.customSources.map((c) => c.key),
      ['src1:ios:com.local.lanapp']
    );

    // 复用本地真实图标优先于默认 GitHub 像素/作者头像，且跨平台/非安装包特征准确识别
    assert.equal(
      pickBestLocalRepoIcon([
        'https://github.com/owner.png?size=80',
        'https://avatars.githubusercontent.com/u/12345?v=4',
        'https://raw.githubusercontent.com/capbeard/ipa-source/main/icons/xmgo.png'
      ]),
      'https://raw.githubusercontent.com/capbeard/ipa-source/main/icons/xmgo.png'
    );
    assert.equal(isNoiseRepo('fighting41love/funNLP', 'funNLP', [], 'ios', '中英文敏感词、语言检测词库与语料数据集汇总'), true);
    assert.equal(
      getGitHubHitAuxBadge({ assetKind: 'none', hasIpa: false, hasApk: true, inspected: true }, 'ios'),
      '仅 APK'
    );
    assert.equal(
      getGitHubHitAuxBadge({ assetKind: 'none', hasIpa: false, hasApk: false, isLowRelevance: true }, 'ios'),
      '非安装包'
    );
  });

  it('pickPreferredReleaseNotes 检测到独立 中文 / 简体中文 / 更新内容 小节时直接截取正文并剥离前置混排与求 Star 段落', () => {
    const dshGoNotes = [
      '**手机安装：只需下载 `dsh-go-2.3.3-arm64.apk`。**',
      '',
      '`update.json`、`SHA256SUMS` 和增量包 `*.dshdelta` 供自动更新与校验使用，无需手动下载。',
      '',
      '**Install on your phone: download `dsh-go-2.3.3-arm64.apk`.**',
      '',
      '喜欢 DSH Go 的话，给仓库点个 Star 支持一下 · Like DSH Go? Star the repository — it really helps.',
      '',
      '### 中文',
      '',
      '- **Skydive 后台屏** 可以搜索并选择要打开的应用，在悬浮窗里实时查看操作。',
      '- **操控权限** 在 Skydive 首页统一管理五项权限，开关自动保存。',
      '',
      '### English',
      '',
      '- **Skydive virtual screen** Search and pick an app to open in a floating preview window.'
    ].join('\n');

    const picked = pickPreferredReleaseNotes(dshGoNotes);
    assert.equal(picked.includes('只需下载'), false);
    assert.equal(picked.includes('Star the repository'), false);
    assert.equal(picked.includes('Skydive virtual screen'), false);
    assert.equal(
      picked,
      [
        '- **Skydive 后台屏** 可以搜索并选择要打开的应用，在悬浮窗里实时查看操作。',
        '- **操控权限** 在 Skydive 首页统一管理五项权限，开关自动保存。'
      ].join('\n')
    );

    const changelogSectionNotes = [
      '> Tip: Download the matching installer for your OS. Star us on GitHub!',
      '',
      '## 更新内容',
      '- 新增离线缓存自动修复与深色模式状态栏同步支持。',
      '- 修复部分机型长列表快速滑动时的偶发闪烁问题。'
    ].join('\n');
    assert.equal(
      pickPreferredReleaseNotes(changelogSectionNotes),
      [
        '- 新增离线缓存自动修复与深色模式状态栏同步支持。',
        '- 修复部分机型长列表快速滑动时的偶发闪烁问题。'
      ].join('\n')
    );
  });

  it('版本清洗自动剥离纯 -release 尾缀且不误伤预发布版标识', () => {
    assert.equal(normalizeVersionTag('v1.0.38-release'), '1.0.38');
    assert.equal(normalizeVersionTag('1.0.38_RELEASE'), '1.0.38');
    assert.equal(formatVersionBadge('v1.0.38-release'), 'v1.0.38');
    assert.equal(compareVersions('1.0.38', 'v1.0.38-release'), 'current');
    assert.equal(isPrereleaseVersion('v1.0.38-release'), false);
    // 确保不误伤真正的预发布版
    assert.equal(isPrereleaseVersion('v1.0.38-beta.1'), true);
    assert.equal(normalizeVersionTag('v1.0.38-rc.1'), '1.0.38-rc.1');
  });

  it('无分类且简介仅含 Telegram IPA 的搬运游戏包回退为 other，不再误判为工具', () => {
    assert.equal(classifyAppCategory('Tacticool 2 20 10', 'Telegram IPA'), 'other');
    assert.equal(classifyAppCategory('SomeApp', 'Telegram APK'), 'other');
  });

  it('超长构建号紧凑展示且 8 位日期构建号识别为预发布版，不误催更正式版用户', () => {
    assert.equal(formatVersionBadge('v0.7.0-20261027.1507+cd260851'), 'v0.7.0-dev');
    assert.equal(formatVersionBadge('v0.7.0-beta.20261027.1507'), 'v0.7.0-beta');
    assert.equal(formatVersionBadge('1.2.9+126-forked-engine'), 'v1.2.9');
    assert.equal(isPrereleaseVersion('v0.7.0-20261027.1507'), true);
    assert.equal(isPrereleaseVersion('v0.7.0-20261027'), true);
    assert.equal(isPrereleaseVersion('2026.10.27'), false);
    assert.equal(compareVersions('0.7.0', 'v0.7.0-20261027.1507'), 'current');
    assert.equal(compareVersions('0.6.9', 'v0.7.0-20261027.1507'), 'current');
  });

  it('GitHub Alert 标记（[!TIP] 等）识别为克制的中文轻标签，不裸露源码', () => {
    assert.deepEqual(parseGitHubAlertMarker('[!TIP]'), { kind: 'tip', label: '提示', rest: '' });
    assert.deepEqual(parseGitHubAlertMarker('[!note] 补充说明'), {
      kind: 'note',
      label: '说明',
      rest: '补充说明'
    });
    assert.equal(parseGitHubAlertMarker('[!IMPORTANT]')?.label, '重要');
    assert.equal(parseGitHubAlertMarker('[!WARNING]')?.label, '注意');
    assert.equal(parseGitHubAlertMarker('[!caution]')?.label, '警示');
    assert.equal(parseGitHubAlertMarker('普通引用文本'), null);
  });

  it('从 Release 资产后缀按固定顺序去重提取支持平台集合', () => {
    const platforms = extractSupportedPlatformsFromAssets([
      { name: 'app-windows-x64.msi' },
      { name: 'app-windows-setup.exe' },
      { name: 'app-linux.AppImage' },
      { name: 'app-linux.deb' },
      { name: 'app-macos.dmg' },
      { name: 'app-macos.pkg' },
      { name: 'app-android-arm64.apk' },
      { name: 'app-ios-unsigned.ipa' },
      { name: 'SHA256SUMS.txt' }
    ]);
    assert.deepEqual(platforms, ['ios', 'android', 'macos', 'windows', 'linux']);
    assert.deepEqual(extractSupportedPlatformsFromAssets([{ name: 'only.ipa' }]), ['ios']);
  });
});

describe('12. v0.6.1 深度审计回归测试（P0 + P1 收口）', () => {
  it('SemVer +YYYYMMDD 构建元数据不误判为预发布版，且非标 Tag / 日期构建不反向覆盖新版', () => {
    assert.equal(isPrereleaseVersion('1.2.0+20261027'), false);
    assert.equal(isPrereleaseVersion('v1.2.0+dev.12'), false);
    assert.equal(compareVersions('1.1.0', '1.2.0+20261027'), 'update');
    assert.equal(compareVersions('1.2.0', '1.2.0+20261027'), 'current');

    // 下划线后缀与 YYYY-MM-DD / 8 位日期 Tag 有序比对
    assert.equal(normalizeVersionTag('v1.2.3_20261027'), '1.2.3_20261027');
    assert.equal(normalizeVersionTag('v1.2_2026.10'), '1.2_2026.10');
    assert.equal(compareVersions('2026-01-15', '2026-10-27'), 'update');
    assert.equal(compareVersions('2026-10-27', '2026-01-15'), 'current');
    assert.equal(compareVersions('dev-20261020', 'dev-20261027'), 'update');
    assert.equal(compareVersions('dev-20261027', 'dev-20261020'), 'current');

    // 无法解析数值段的非标 Tag 返回 unknown，绝不双向返回 update 反向覆盖正式版
    assert.equal(compareVersions('1.2.0', 'commit-abc123'), 'unknown');
    assert.equal(compareVersions('commit-new', 'commit-old'), 'unknown');
    assert.equal(isVersionUpdatePending('1.2.0', 'commit-abc123'), false);
  });

  it('enforceChannelVersionSafety 在 primary.version 缺失时回退按 URL Tag 拦截旧版直链', () => {
    const missingChVerEntry = {
      canonicalId: 'ios:com.example.urltag',
      platform: 'ios',
      name: 'UrlTagApp',
      repoUrl: 'https://github.com/example/urltag',
      summary: 'URL Tag safety test',
      category: 'tool',
      featured: false,
      latestVersion: '2.5.0',
      channels: [
        {
          kind: 'official',
          action: 'ipa',
          label: 'GitHub',
          url: 'https://github.com/example/urltag/releases/download/v2.3.2/UrlTagApp.ipa',
          sizeBytes: 12_345_678,
          lastCheckedAt: '2026-12-29T00:00:00.000Z',
          status: 'ok'
        }
      ]
    };

    const guarded = enforceChannelVersionSafety(
      missingChVerEntry,
      'https://github.com/example/urltag/releases/tag/v2.5.0'
    );
    assert.equal(guarded.channels[0].action, 'page');
    assert.equal(guarded.channels[0].url, 'https://github.com/example/urltag/releases/tag/v2.5.0');
    assert.equal(guarded.channels[0].sizeBytes, undefined);

    const parsedFeed = parseCustomSourcePayload(
      {
        name: 'Safety Feed',
        items: [
          {
            canonicalId: 'ios:com.example.feedapp',
            name: 'FeedApp',
            latestVersion: '3.0.0',
            repoUrl: 'https://github.com/example/feedapp',
            channels: [
              {
                url: 'https://github.com/example/feedapp/releases/download/v2.0.0/FeedApp.ipa'
              }
            ]
          }
        ]
      },
      'https://example.com/polaris.json',
      'ios'
    );
    assert.equal(parsedFeed.ok, true);
    if (parsedFeed.ok) {
      assert.equal(parsedFeed.apps[0].channels[0].action, 'page');
      assert.equal(parsedFeed.apps[0].channels[0].url, 'https://github.com/example/feedapp');
    }
  });

  it('fetchPlatformApps 校验并透传 supportedPlatforms 与 telegramUrl', async () => {
    const prevFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          version: 3,
          updatedAt: '2026-12-29T00:00:00.000Z',
          items: [
            {
              canonicalId: 'ios:com.demo.multi',
              name: 'MultiPlatformApp',
              summary: 'Cross-platform client',
              telegramUrl: 'https://t.me/polaris_ipa_chat',
              supportedPlatforms: ['ios', 'android', 'macos', 'windows', 'invalid_os'],
              latestVersion: '1.4.0',
              channels: [
                {
                  kind: 'official',
                  action: 'ipa',
                  label: 'GitHub',
                  url: 'https://github.com/demo/multi/releases/download/v1.4.0/Multi.ipa',
                  version: '1.4.0',
                  lastCheckedAt: '2026-12-29T00:00:00.000Z',
                  status: 'ok'
                }
              ]
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    try {
      const res = await fetchIosApps(true);
      assert.equal(res.items.length, 1);
      assert.deepEqual(res.items[0].supportedPlatforms, ['ios', 'android', 'macos', 'windows']);
      assert.equal(res.items[0].telegramUrl, 'https://t.me/polaris_ipa_chat');
    } finally {
      globalThis.fetch = prevFetch;
    }
  });

  it('GitHub 搜索遇 Core API 403/429 限流时不误标 inspected/非安装包且不写入缓存，正文先清洗 HTML 后截断', async () => {
    const prevFetch = globalThis.fetch;
    globalThis.fetch = async (input) => {
      const url = String(input);
      if (url.includes('/search/repositories')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 101,
                full_name: 'demo/rate-limited-ipa',
                name: 'rate-limited-ipa',
                description: 'Real iOS client',
                html_url: 'https://github.com/demo/rate-limited-ipa',
                stargazers_count: 500,
                updated_at: '2026-12-29T00:00:00Z',
                topics: ['ios']
              },
              {
                id: 102,
                full_name: 'demo/no-release-repo',
                name: 'no-release-repo',
                description: 'Source only repo',
                html_url: 'https://github.com/demo/no-release-repo',
                stargazers_count: 200,
                updated_at: '2026-12-29T00:00:00Z',
                topics: ['swift']
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/repos/demo/rate-limited-ipa/releases/latest')) {
        return new Response(JSON.stringify({ message: 'API rate limit exceeded' }), { status: 403 });
      }
      if (url.includes('/repos/demo/no-release-repo/releases/latest')) {
        return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
      }
      if (url.includes('/repos/demo/long-html-notes/releases/latest')) {
        const longComment = `<!-- ${'x'.repeat(1300)} -->\n### 更新说明\n- 修复已知问题`;
        return new Response(
          JSON.stringify({
            tag_name: 'v1.0.0',
            html_url: 'https://github.com/demo/long-html-notes/releases/tag/v1.0.0',
            body: longComment,
            assets: [
              {
                name: 'App.ipa',
                browser_download_url:
                  'https://github.com/demo/long-html-notes/releases/download/v1.0.0/App.ipa',
                size: 1024
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not Found', { status: 404 });
    };

    try {
      const searchRes = await searchGitHubRepos('rate-limited-ipa', 'ios');
      assert.equal(searchRes.ok, true);
      if (searchRes.ok) {
        const limitedHit = searchRes.items.find((i) => i.id === 101);
        const notFoundHit = searchRes.items.find((i) => i.id === 102);
        assert.equal(limitedHit?.inspected, false);
        assert.equal(getGitHubHitAuxBadge(limitedHit, 'ios'), undefined);
        assert.equal(notFoundHit?.inspected, true);
        assert.equal(getGitHubHitAuxBadge(notFoundHit, 'ios'), '非安装包');
        assert.equal(memLocal.getItem('polaris:gh-search-cache:v3'), null);
      }

      const rel = await fetchGitHubRepoRelease('demo/long-html-notes', 'ios');
      assert.equal(rel.inspected, true);
      assert.equal(rel.releaseNotes?.includes('<!--'), false);
      assert.equal(rel.releaseNotes?.includes('修复已知问题'), true);
    } finally {
      globalThis.fetch = prevFetch;
    }
  });

  it('导入备份直接过滤 t.me 链接、修剪孤儿软件源缓存，且存储满配额时诚实返回失败', () => {
    const added = addCustomSource('https://example.com/old-source.json', {
      name: 'OldSource',
      platform: 'ios'
    });
    assert.equal(added.ok, true);
    if (added.ok) {
      saveCustomSourceCacheEntry(added.source.id, {
        sourceName: 'OldSource',
        apps: [
          {
            canonicalId: 'ios:com.old.orphan',
            platform: 'ios',
            name: 'OrphanApp',
            summary: 'Orphan',
            category: 'tool',
            featured: false,
            latestVersion: '9.9.9',
            channels: []
          }
        ],
        lastRefreshedAt: Date.now()
      });
    }
    assert.ok(buildCustomSourceAppMap()['ios:com.old.orphan']);

    const imported = importBackupJson(
      JSON.stringify({
        version: 4,
        customSources: [
          {
            id: 'src-valid-1',
            name: 'ValidSource',
            url: 'https://example.com/new-source.json',
            kind: 'altsource',
            platform: 'ios'
          },
          {
            id: 'src-legacy-tg',
            name: 'LegacyTG',
            url: 'https://t.me/polaris_ipa',
            kind: 'telegram',
            platform: 'ios'
          }
        ]
      })
    );
    assert.equal(imported.ok, true);
    assert.equal(imported.sourcesCount, 1);
    assert.equal(getCustomSources().length, 1);
    assert.equal(getCustomSources()[0].id, 'src-valid-1');
    assert.equal(buildCustomSourceAppMap()['ios:com.old.orphan'], undefined);
    assert.equal(Object.keys(readCustomSourceCache()).length, 0);

    const origSetItem = memLocal.setItem;
    memLocal.setItem = () => {
      throw new Error('QuotaExceededError');
    };
    try {
      const quotaAdd = addCustomSource('https://example.com/another.json');
      assert.equal(quotaAdd.ok, false);
      const quotaImport = importBackupJson(
        JSON.stringify({ version: 4, favorites: [], customSources: [] })
      );
      assert.equal(quotaImport.ok, false);
    } finally {
      memLocal.setItem = origSetItem;
    }
  });
});

describe('13. v0.7.0 P2 技术债清仓（owner/repo 兜底、预发布递增、时间防护与 Emoji 首字）', () => {
  it('FavoritesPanel 跨 ID 通过 owner/repo 兜底命中同平台目录条目，且不跨平台误匹配', () => {
    const appCatalog = {
      'ios:com.sidestore.SideStore': {
        canonicalId: 'ios:com.sidestore.SideStore',
        platform: 'ios',
        name: 'SideStore',
        repoUrl: 'https://github.com/SideStore/SideStore',
        summary: 'iOS Sideload',
        category: 'tool',
        featured: false,
        latestVersion: '0.6.0',
        channels: [
          {
            kind: 'official',
            action: 'ipa',
            label: 'GitHub',
            url: 'https://github.com/SideStore/SideStore/releases/download/0.6.0/SideStore.ipa',
            version: '0.6.0',
            lastCheckedAt: '2026-12-29T00:00:00Z',
            status: 'ok'
          }
        ]
      },
      'android:com.sidestore.android': {
        canonicalId: 'android:com.sidestore.android',
        platform: 'android',
        name: 'SideStore Android',
        repoUrl: 'https://github.com/SideStore/SideStore',
        summary: 'Android companion',
        category: 'tool',
        featured: false,
        latestVersion: '0.9.0',
        channels: []
      }
    };
    const repoMap = buildRepoIndexMap(appCatalog);

    // 1. 仅凭 canonicalId (ios:gh:owner/repo) 兜底命中 iOS 官方目录条目，不误中 Android
    const hitByGhId = findCatalogEntryForFavorite(
      {
        canonicalId: 'ios:gh:sidestore/sidestore',
        snapshot: { title: 'SideStore', summary: '', category: 'tool' }
      },
      appCatalog,
      repoMap
    );
    assert.equal(hitByGhId?.canonicalId, 'ios:com.sidestore.SideStore');

    // 2. 通过 snapshot.url 兜底命中同平台条目
    const hitByUrl = findCatalogEntryForFavorite(
      {
        canonicalId: 'android:custom:alt:0',
        snapshot: {
          title: 'SideStore Android',
          summary: '',
          category: 'tool',
          url: 'https://github.com/SideStore/SideStore/releases/download/0.8.0/app.apk'
        }
      },
      appCatalog,
      repoMap
    );
    assert.equal(hitByUrl?.canonicalId, 'android:com.sidestore.android');
  });

  it('同主版本预发布递增比对（rc/beta/alpha/日期构建）准确，且正式版屏蔽测试版', () => {
    assert.equal(compareVersions('1.0.0-rc.1', '1.0.0-rc.2'), 'update');
    assert.equal(compareVersions('1.0.0-rc.2', '1.0.0-rc.1'), 'current');
    assert.equal(compareVersions('1.0.0-beta.2', '1.0.0-beta.10'), 'update');
    assert.equal(compareVersions('1.0.0-beta.10', '1.0.0-beta.2'), 'current');
    assert.equal(compareVersions('1.0.0-alpha.1', '1.0.0-beta.1'), 'update');
    assert.equal(compareVersions('1.0.0-beta.1', '1.0.0-rc.1'), 'update');
    assert.equal(compareVersions('1.0.0-rc.1', '1.0.0-beta.9'), 'current');
    assert.equal(compareVersions('0.7.0-20261027.1507', '0.7.0-20261027.1600'), 'update');
    assert.equal(compareVersions('0.7.0-20261027.1600', '0.7.0-20261027.1507'), 'current');
    // 正式版绝不提醒更新到测试版；测试版升同号正式版正常提醒
    assert.equal(compareVersions('1.0.0', '1.0.0-rc.1'), 'current');
    assert.equal(compareVersions('1.0.0-rc.1', '1.0.0'), 'update');
    // 不可安全判定的自定义预发布段保守返回 current
    assert.equal(compareVersions('1.0.0-alpha.foo', '1.0.0-alpha.bar'), 'current');
  });

  it('formatRelativeTime 防护 NaN/空串/跨年年份，getAvatarInitial 完整保留 Emoji 首码点', () => {
    assert.equal(formatRelativeTime(''), '');
    assert.equal(formatRelativeTime('not-a-date'), '');
    assert.equal(formatRelativeTime(undefined), '');
    assert.equal(formatRelativeTime('2024-05-12T08:00:00.000Z'), '2024-05-12');

    const now = new Date();
    const fortyDaysAgo = new Date(now.getTime() - 40 * 24 * 60 * 60 * 1000);
    const formatted = formatRelativeTime(fortyDaysAgo.toISOString());
    const mm = String(fortyDaysAgo.getMonth() + 1).padStart(2, '0');
    const dd = String(fortyDaysAgo.getDate()).padStart(2, '0');
    if (fortyDaysAgo.getFullYear() === now.getFullYear()) {
      assert.equal(formatted, `${mm}-${dd}`);
    } else {
      assert.equal(formatted, `${fortyDaysAgo.getFullYear()}-${mm}-${dd}`);
    }

    assert.equal(getAvatarInitial('🚀 Rocket'), '🚀');
    assert.equal(getAvatarInitial('  polaris'), 'P');
    assert.equal(getAvatarInitial('   '), '?');
  });
});

describe('14. v0.7.0 本地搜索同义词词典与软件源健康度归类', () => {
  it('中文意图词可命中英文应用，英文词可命中中文简介，且短词与无关联词不误命中', () => {
    const mangaExpanded = expandQuerySynonyms('漫画');
    assert.ok(mangaExpanded.synonyms.includes('manga'));
    assert.ok(mangaExpanded.synonyms.includes('aidoku'));
    assert.ok(
      scoreLocalAppMatch(
        { name: 'Aidoku', summary: 'Free and open source manga reader for iOS' },
        mangaExpanded
      ) > 0
    );
    assert.equal(
      scoreLocalAppMatch(
        { name: 'SideStore', summary: 'Community-driven iOS sideloading tool' },
        mangaExpanded
      ),
      0
    );

    const sideloadExpanded = expandQuerySynonyms('sideload');
    assert.ok(
      scoreLocalAppMatch(
        { name: 'Feather', summary: 'iOS 本地自签与侧载工具' },
        sideloadExpanded
      ) > 0
    );

    // 短 ASCII 同义词（如 ai）走词边界匹配，不误伤包含子串的普通英文词
    const aiExpanded = expandQuerySynonyms('人工智能');
    assert.equal(
      scoreLocalAppMatch(
        { name: 'MailBox', summary: 'Email detail viewer for desktop' },
        aiExpanded
      ),
      0
    );
    assert.ok(
      scoreLocalAppMatch(
        { name: 'PocketPal', summary: 'Local AI assistant on device' },
        aiExpanded
      ) > 0
    );
  });

  it('精确直接命中权重严格高于同义词扩展命中，同组排序不污染', () => {
    const expanded = expandQuerySynonyms('漫画');
    const directNameScore = scoreLocalAppMatch(
      { name: '漫画人', summary: '阅读工具' },
      expanded
    );
    const directSummaryScore = scoreLocalAppMatch(
      { name: 'Komi', summary: '开源漫画阅读器' },
      expanded
    );
    const synonymNameScore = scoreLocalAppMatch(
      { name: 'Aidoku', summary: 'Free manga reader' },
      expanded
    );
    const synonymSummaryScore = scoreLocalAppMatch(
      { name: 'Panels', summary: 'Comic reader for iPad' },
      expanded
    );

    assert.ok(directNameScore > directSummaryScore);
    assert.ok(directSummaryScore > synonymNameScore);
    assert.ok(synonymNameScore > synonymSummaryScore);
    assert.ok(synonymSummaryScore > 0);
  });

  it('evaluateCustomSourceHealth 准确归类绿/黄/红三态并向下兼容旧缓存，失败保留旧应用列表', () => {
    // 1. 旧缓存（无 lastStatus / lastLatencyMs）默认绿点且不展示耗时
    const legacy = evaluateCustomSourceHealth({ hasApps: true, lastRefreshedAt: Date.now() });
    assert.equal(legacy.level, 'healthy');
    assert.equal(legacy.latencyText, undefined);

    // 2. 正常快速拉取 -> 绿点 + 耗时
    const fastOk = evaluateCustomSourceHealth({
      hasApps: true,
      lastStatus: 'ok',
      lastLatencyMs: 420
    });
    assert.equal(fastOk.level, 'healthy');
    assert.equal(fastOk.latencyText, '420ms');

    // 3. 响应偏慢 (>= 3000ms) -> 黄点 + 偏慢提示
    const slowOk = evaluateCustomSourceHealth({
      hasApps: true,
      lastStatus: 'ok',
      lastLatencyMs: 3420
    });
    assert.equal(slowOk.level, 'degraded');
    assert.equal(slowOk.statusHint, '响应偏慢 · 3.4s');

    // 4. 刷新失败但保留旧缓存 -> 黄点 + 缓存兜底
    const cachedFallback = evaluateCustomSourceHealth({
      hasApps: true,
      lastStatus: 'error',
      lastError: '请求超时'
    });
    assert.equal(cachedFallback.level, 'degraded');
    assert.equal(cachedFallback.statusHint, '缓存兜底 · 刷新失败');

    // 5. 拉取失败且无缓存 -> 红点
    const unreachable = evaluateCustomSourceHealth({
      hasApps: false,
      lastStatus: 'error',
      lastError: 'HTTP 502'
    });
    assert.equal(unreachable.level, 'error');
    assert.equal(unreachable.statusHint, '无法访问');

    // 6. recordCustomSourceFetchFailure 保留旧 apps 且写入失败状态；无缓存返回 null
    assert.equal(recordCustomSourceFetchFailure('missing-src', 'HTTP 404'), null);
    saveCustomSourceCacheEntry('src-demo', {
      sourceName: 'Demo Source',
      apps: [
        {
          canonicalId: 'ios:com.demo.app',
          platform: 'ios',
          name: 'Demo',
          summary: 'Test',
          category: 'tool',
          featured: false,
          latestVersion: '1.0.0',
          channels: []
        }
      ],
      lastRefreshedAt: 1700000000000,
      lastStatus: 'ok',
      lastLatencyMs: 310
    });
    const failedEntry = recordCustomSourceFetchFailure('src-demo', '网络连接失败', 1700001000000);
    assert.ok(failedEntry);
    assert.equal(failedEntry.apps.length, 1);
    assert.equal(failedEntry.lastRefreshedAt, 1700000000000);
    assert.equal(failedEntry.lastStatus, 'error');
    assert.equal(failedEntry.lastError, '网络连接失败');
    assert.equal(failedEntry.lastErrorAt, 1700001000000);

    const stored = readCustomSourceCache()['src-demo'];
    assert.equal(stored.apps.length, 1);
    assert.equal(stored.lastStatus, 'error');
  });
});

describe('15. v0.7.0 LiveContainer 安装器与私有 GitHub Gist 双向无损合并', () => {
  it('LiveContainer 注册为第 6 款内置安装器并正确构造 URL Scheme 与偏好持久化', () => {
    assert.equal(IOS_SIGNERS.length, 6);
    const lc = getSignerById('livecontainer');
    assert.equal(lc.id, 'livecontainer');
    assert.equal(lc.name, 'LiveContainer');
    assert.equal(lc.scheme, 'livecontainer://');

    const ipaUrl = 'https://github.com/capbeard/polaris/releases/download/ipa-v0.7.0/polaris-v0.7.0-unsigned.ipa?token=a&b=1';
    assert.equal(
      buildSignerUrl('livecontainer', ipaUrl, 'polaris.ipa'),
      `livecontainer://install?url=${encodeURIComponent(ipaUrl)}`
    );

    savePrefs({ defaultSigner: 'livecontainer' });
    assert.equal(getPrefs().defaultSigner, 'livecontainer');
    setLastUsedSigner('livecontainer');
    assert.equal(getLastUsedSigner(), 'livecontainer');
  });

  it('mergeSyncPayloads 双向无损合并收藏并集、更高 downloadedVersion 胜出、合并置顶与暂停状态', () => {
    const localPayload = {
      app: 'polaris',
      version: 4,
      exportedAt: '2026-12-28T10:00:00.000Z',
      prefs: { ...getDefaultPrefs(), theme: 'dark', defaultSigner: 'livecontainer' },
      favorites: [
        {
          canonicalId: 'ios:com.example.shared',
          type: 'app',
          id: 'ios:com.example.shared',
          starred: true,
          savedAt: '2026-12-01T00:00:00.000Z',
          trackedVersion: '1.2.0',
          downloadedVersion: '1.2.0',
          downloadedAt: '2026-12-10T00:00:00.000Z',
          ignoredVersion: '1.3.0',
          pinned: true,
          pinnedAt: '2026-12-15T00:00:00.000Z',
          snapshot: {
            title: 'SharedApp',
            summary: '本地简介',
            category: 'tool',
            version: '1.2.0',
            url: 'https://github.com/example/shared/releases/download/v1.2.0/Shared.ipa'
          }
        },
        {
          canonicalId: 'ios:com.example.localonly',
          type: 'app',
          id: 'ios:com.example.localonly',
          starred: true,
          savedAt: '2026-12-02T00:00:00.000Z',
          trackedVersion: '1.0.0',
          snapshot: {
            title: 'LocalOnly',
            summary: '仅本机收藏',
            category: 'media',
            version: '1.0.0'
          }
        }
      ],
      customSources: [
        {
          id: 'src-local-1',
          name: 'example.com',
          url: 'https://example.com/apps.json',
          kind: 'altsource',
          platform: 'ios',
          addedAt: '2026-12-05T00:00:00.000Z'
        }
      ]
    };

    const remotePayload = {
      app: 'polaris',
      version: 4,
      exportedAt: '2026-12-28T11:00:00.000Z',
      prefs: { ...getDefaultPrefs(), theme: 'light', defaultHomeTab: 'favorites' },
      favorites: [
        {
          canonicalId: 'ios:com.example.shared',
          type: 'app',
          id: 'ios:com.example.shared',
          starred: true,
          savedAt: '2026-12-03T00:00:00.000Z',
          trackedVersion: '1.5.0',
          downloadedVersion: '1.5.0',
          downloadedAt: '2026-12-20T00:00:00.000Z',
          pinned: true,
          pinnedAt: '2026-12-22T00:00:00.000Z',
          trackingPaused: true,
          snapshot: {
            title: 'SharedApp',
            summary: '远端新版简介',
            category: 'tool',
            version: '1.5.0',
            url: 'https://github.com/example/shared/releases/download/v1.5.0/Shared.ipa'
          }
        },
        {
          canonicalId: 'ios:com.example.remoteonly',
          type: 'app',
          id: 'ios:com.example.remoteonly',
          starred: true,
          savedAt: '2026-12-04T00:00:00.000Z',
          trackedVersion: '2.0.0',
          snapshot: {
            title: 'RemoteOnly',
            summary: '仅云端收藏',
            category: 'proxy',
            version: '2.0.0'
          }
        }
      ],
      customSources: [
        {
          id: 'src-remote-1',
          name: '精美社区源',
          url: 'HTTPS://Example.COM/apps.json/',
          kind: 'altsource',
          platform: 'ios',
          addedAt: '2026-12-18T00:00:00.000Z',
          iconUrl: 'https://example.com/icon.png',
          tintColor: '#f59e0b'
        },
        {
          id: 'src-remote-2',
          name: '第二软件源',
          url: 'https://second.example.org/source.json',
          kind: 'polaris',
          platform: 'ios',
          addedAt: '2026-12-19T00:00:00.000Z'
        }
      ]
    };

    const merged = mergeSyncPayloads(localPayload, remotePayload, '2026-12-28T12:00:00.000Z');
    assert.equal(merged.favorites.length, 3);
    const shared = merged.favorites.find((f) => f.canonicalId === 'ios:com.example.shared');
    assert.ok(shared);
    // 更高 downloadedVersion 胜出（1.5.0 > 1.2.0），且旧的 ignoredVersion 1.3.0 自动清理
    assert.equal(shared.downloadedVersion, '1.5.0');
    assert.equal(shared.trackedVersion, '1.5.0');
    assert.equal(shared.ignoredVersion, undefined);
    // 保留较新的 pinnedAt 与 trackingPaused
    assert.equal(shared.pinned, true);
    assert.equal(shared.pinnedAt, '2026-12-22T00:00:00.000Z');
    assert.equal(shared.trackingPaused, true);

    // 自定义源按标准化 URL 去重取并集，并保留较新名称与图标元数据
    assert.equal(
      normalizeSourceUrlKey('HTTPS://Example.COM/apps.json/'),
      normalizeSourceUrlKey('https://example.com/apps.json')
    );
    assert.equal(merged.customSources.length, 2);
    const dedupedSrc = merged.customSources.find((s) => s.url === 'https://example.com/apps.json');
    assert.ok(dedupedSrc);
    assert.equal(dedupedSrc.name, '精美社区源');
    assert.equal(dedupedSrc.iconUrl, 'https://example.com/icon.png');
    assert.equal(dedupedSrc.tintColor, '#f59e0b');

    // 偏好合并：不破坏本机自定义设置（dark / livecontainer），吸收远端非默认项（favorites）
    assert.equal(merged.prefs.theme, 'dark');
    assert.equal(merged.prefs.defaultSigner, 'livecontainer');
    assert.equal(merged.prefs.defaultHomeTab, 'favorites');
  });

  it('严格隔离同步令牌与只读 GitHub Token，合并与备份绝不泄露任何 Token 字段', async () => {
    setGitHubToken('ghp_READONLY_PAT_SECRET');
    setGistSyncToken('ghp_GIST_SYNC_SECRET');
    assert.equal(getGitHubToken(), 'ghp_READONLY_PAT_SECRET');
    assert.equal(getGistSyncToken(), 'ghp_GIST_SYNC_SECRET');

    const localExport = exportBackupJson();
    const exportedStr = JSON.stringify(localExport);
    assert.equal(exportedStr.includes('ghp_READONLY_PAT_SECRET'), false);
    assert.equal(exportedStr.includes('ghp_GIST_SYNC_SECRET'), false);

    // 即使输入恶意/脏载荷携带 token 字段，sanitizeSyncPayload 与 mergeSyncPayloads 也必须严格剔除
    const tainted = {
      ...localExport,
      token: 'ghp_LEAK_ROOT',
      gistSyncToken: 'ghp_LEAK_SYNC',
      githubToken: 'ghp_LEAK_GH',
      prefs: {
        ...localExport.prefs,
        token: 'ghp_LEAK_PREFS',
        githubToken: 'ghp_LEAK_PREFS_2'
      }
    };
    const sanitizedStr = JSON.stringify(sanitizeSyncPayload(tainted));
    assert.equal(sanitizedStr.includes('ghp_LEAK_'), false);
    const mergedStr = JSON.stringify(mergeSyncPayloads(tainted, tainted));
    assert.equal(mergedStr.includes('ghp_LEAK_'), false);

    // 断开同步仅清除 Gist 令牌与元数据，不影响只读 GitHub Token
    disconnectGistSyncLocal();
    assert.equal(getGistSyncToken(), '');
    assert.equal(getGistSyncMeta(), null);
    assert.equal(getGitHubToken(), 'ghp_READONLY_PAT_SECRET');

    // connectAndSyncGist 遇到 401 拒绝保存无效令牌；正常创建时仅写入私有 Gist 且绝不含令牌
    const origFetch = globalThis.fetch;
    try {
      globalThis.fetch = async () => new Response(JSON.stringify({ message: 'Bad credentials' }), { status: 401 });
      const badRes = await connectAndSyncGist('ghp_INVALID_TOKEN');
      assert.equal(badRes.ok, false);
      assert.equal(getGistSyncToken(), '');

      const requests = [];
      globalThis.fetch = async (url, init) => {
        requests.push({ url: String(url), method: init?.method || 'GET', body: init?.body });
        if (String(url).includes('per_page=100')) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        return new Response(
          JSON.stringify({ id: 'gist-abc-123', public: false, html_url: 'https://gist.github.com/gist-abc-123' }),
          { status: 201 }
        );
      };
      const okRes = await connectAndSyncGist('ghp_VALID_SYNC_TOKEN');
      assert.equal(okRes.ok, true);
      assert.equal(okRes.action, 'created');
      assert.equal(getGistSyncToken(), 'ghp_VALID_SYNC_TOKEN');
      assert.equal(getGistSyncMeta()?.gistId, 'gist-abc-123');
      const postReq = requests.find((r) => r.method === 'POST');
      assert.ok(postReq);
      const postBody = JSON.parse(String(postReq.body));
      assert.equal(postBody.public, false);
      assert.ok(postBody.files[GIST_BACKUP_FILENAME]);
      assert.equal(String(postReq.body).includes('ghp_VALID_SYNC_TOKEN'), false);
      assert.equal(String(postReq.body).includes('ghp_READONLY_PAT_SECRET'), false);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe('16. GitHub 搜索防中文拆字、单英文主词扩展与浏览器插件噪音折叠', () => {
  it('听歌等命中意图的中文短词直接映射单个英文主词且全局仅保留 1 组括号 OR', () => {
    assert.equal(getPrimaryEnglishIntentTerm('听歌'), 'music');
    assert.equal(getPrimaryEnglishIntentTerm('music'), null);
    assert.equal(getPrimaryEnglishIntentTerm('冷门无匹配词'), null);

    const iosMusic = buildGitHubSearchQualifier('听歌', 'ios');
    const androidMusic = buildGitHubSearchQualifier('听歌', 'android');
    const iosManga = buildGitHubSearchQualifier('漫画', 'ios');

    assert.equal(iosMusic, 'music (ipa OR ios OR sideload)');
    assert.equal(androidMusic, 'music (apk OR android)');
    assert.equal(iosManga, 'manga (ipa OR ios OR sideload)');

    for (const q of [iosMusic, androidMusic, iosManga]) {
      assert.equal((q.match(/\(/g) || []).length, 1);
    }
  });

  it('无同义词的纯中文短词自动加双引号防拆字，纯英文及带空格或引号查询保持原样', () => {
    assert.equal(
      buildGitHubSearchQualifier('冷门测试词', 'ios'),
      '"冷门测试词" (ipa OR ios OR sideload)'
    );
    assert.equal(
      buildGitHubSearchQualifier('冷门测试词', 'android'),
      '"冷门测试词" (apk OR android)'
    );
    assert.equal(
      buildGitHubSearchQualifier('SideStore', 'ios'),
      'SideStore (ipa OR ios OR sideload)'
    );
    assert.equal(
      buildGitHubSearchQualifier('听歌 播放器', 'ios'),
      '听歌 播放器 (ipa OR ios OR sideload)'
    );
    assert.equal(
      buildGitHubSearchQualifier('"听歌"', 'ios'),
      '"听歌" (ipa OR ios OR sideload)'
    );
  });

  it('isNoiseRepo 识别并折叠浏览器扩展与谷歌插件噪音仓库', () => {
    assert.equal(
      isNoiseRepo('foo/passive-listener', 'passive-listener', [], 'ios', '一款完全被动监听的谷歌插件'),
      true
    );
    assert.equal(
      isNoiseRepo('foo/demo-ext', 'demo-ext', [], 'android', '一个好用的 Chrome 扩展'),
      true
    );
    assert.equal(
      isNoiseRepo('foo/web-helper', 'web-helper', [], 'ios', 'A lightweight browser extension for web tools'),
      true
    );
    assert.equal(
      isNoiseRepo('foo/music-player', 'music-player', ['ios', 'music'], 'ios', '开源 iOS 无损音乐播放器'),
      false
    );
  });
});

describe('17. 同步令牌自动复用与自定义 URL Scheme 安装器安全校验', () => {
  it('getEffectiveGitHubToken / getGitHubTokenSource 自动复用、独立令牌优先覆盖、断开同步即时回退且备份零泄露', () => {
    assert.equal(getGitHubTokenSource(), 'none');
    assert.equal(getEffectiveGitHubToken(), '');

    // 仅配置云端同步令牌：自动复用为公开 API 提额，同时严格隔离独立只读令牌存储
    setGistSyncToken('ghp_SYNC_REUSE_SECRET');
    assert.equal(getGitHubToken(), '');
    assert.equal(getGitHubTokenSource(), 'gist');
    assert.equal(getEffectiveGitHubToken(), 'ghp_SYNC_REUSE_SECRET');

    // 单独保存只读 GitHub Token 时优先使用独立令牌
    setGitHubToken('ghp_DEDICATED_OVERRIDE');
    assert.equal(getGitHubTokenSource(), 'dedicated');
    assert.equal(getEffectiveGitHubToken(), 'ghp_DEDICATED_OVERRIDE');

    // 清除独立令牌后立即回退复用同步令牌
    clearGitHubToken();
    assert.equal(getGitHubTokenSource(), 'gist');
    assert.equal(getEffectiveGitHubToken(), 'ghp_SYNC_REUSE_SECRET');

    // 导出备份绝不泄露任何令牌
    const exported = JSON.stringify(exportBackupJson());
    assert.equal(exported.includes('ghp_SYNC_REUSE_SECRET'), false);
    assert.equal(exported.includes('ghp_DEDICATED_OVERRIDE'), false);

    // 断开云端同步后即时回退为 none
    disconnectGistSyncLocal();
    assert.equal(getGitHubTokenSource(), 'none');
    assert.equal(getEffectiveGitHubToken(), '');
  });

  it('validateCustomSignerTemplate 放行合法自定义协议并严格拦截危险/非自定义协议与缺占位符模板', () => {
    const ok1 = validateCustomSignerTemplate('gonix://install?url={url}');
    assert.equal(ok1.valid, true);
    assert.equal(ok1.scheme, 'gonix://');

    const ok2 = validateCustomSignerTemplate('my-signer+2.0://import?raw={rawUrl}&name={name}');
    assert.equal(ok2.valid, true);
    assert.equal(ok2.scheme, 'my-signer+2.0://');

    const invalidCases = [
      '',
      '   ',
      'javascript:alert(1)',
      'javascript://evil.example/?url={url}',
      'https://evil.example/install?url={url}',
      'http://127.0.0.1/install?url={url}',
      'data://text/html,{url}',
      'vbscript://run?u={url}',
      'file:///tmp/{url}',
      'blob://origin/{url}',
      'about://blank?u={url}',
      'gonix://install?name={name}',
      'gonix://install?url={url} extra',
      '123bad://install?url={url}'
    ];
    for (const tpl of invalidCases) {
      assert.equal(validateCustomSignerTemplate(tpl).valid, false, `expected invalid: ${tpl}`);
    }
  });

  it('buildSignerUrl("custom") 正确替换 {url}/{rawUrl}/{name}、shortLabel 防折行截断且清除时默认回退 lcsign', () => {
    const ipaUrl = 'https://github.com/org/repo/releases/download/v1.0/Demo$App.ipa?a=1&b=2';
    const fileName = 'Demo$App 1.0.ipa';

    const customEncoded = { name: 'GoniX', template: 'gonix://install?url={url}&name={name}' };
    assert.equal(
      buildSignerUrl('custom', ipaUrl, fileName, customEncoded),
      `gonix://install?url=${encodeURIComponent(ipaUrl)}&name=${encodeURIComponent(fileName)}`
    );

    const customRaw = { name: 'RawSign', template: 'rawsign://open/{rawUrl}?file={name}' };
    assert.equal(
      buildSignerUrl('custom', ipaUrl, fileName, customRaw),
      `rawsign://open/${ipaUrl}?file=${encodeURIComponent(fileName)}`
    );

    // shortLabel 防折行截断：中文最多 6 字、英文最多 13 字符（完整兼容 zContainer / LiveContainer）、缺省为「自定义」
    assert.equal(formatCustomSignerShortLabel(''), '自定义');
    assert.equal(formatCustomSignerShortLabel('   '), '自定义');
    assert.equal(formatCustomSignerShortLabel('自签神器'), '自签神器');
    assert.equal(formatCustomSignerShortLabel('超级无敌自定义安装器'), '超级无敌自定');
    assert.equal(formatCustomSignerShortLabel('GoniXApp'), 'GoniXApp');
    assert.equal(formatCustomSignerShortLabel('zContainer'), 'zContainer');
    assert.equal(formatCustomSignerShortLabel('LiveContainer'), 'LiveContainer');
    assert.equal(formatCustomSignerShortLabel('SuperCustomInstaller'), 'SuperCustomIn');

    const longCustom = { name: '超级无敌自定义安装器', template: 'gonix://install?url={url}' };
    assert.equal(getAvailableSigners(longCustom).length, IOS_SIGNERS.length + 1);
    const customDef = getSignerById('custom', longCustom);
    assert.equal(customDef.id, 'custom');
    assert.equal(customDef.shortLabel, '超级无敌自定');
    assert.equal(customDef.scheme, 'gonix://');

    // 保存并设为默认后，清除自定义安装器时自动回退为 lcsign
    savePrefs({ customSigner: longCustom, defaultSigner: 'custom' });
    setLastUsedSigner('custom');
    assert.equal(getPrefs().defaultSigner, 'custom');
    assert.equal(getLastUsedSigner(), 'custom');

    savePrefs({ customSigner: null });
    assert.equal(getPrefs().customSigner, undefined);
    assert.equal(getPrefs().defaultSigner, 'lcsign');
    assert.equal(getLastUsedSigner(), 'lcsign');
    assert.equal(getAvailableSigners(getPrefs().customSigner).length, IOS_SIGNERS.length);
  });

  it('formatVersionUpgradeText 紧凑呈现元数据行版本升级变化并正确处理边界值', () => {
    assert.equal(formatVersionUpgradeText('0.4.22', '0.4.27'), 'v0.4.22 → v0.4.27');
    assert.equal(formatVersionUpgradeText('ipa-v0.8.1', 'ipa-v0.8.2'), 'v0.8.1 → v0.8.2');
    assert.equal(formatVersionUpgradeText('v1.2.0', '1.2.0'), 'v1.2.0');
    assert.equal(formatVersionUpgradeText(undefined, '1.2.0'), 'v1.2.0');
    assert.equal(formatVersionUpgradeText('1.2.0', undefined), '');
  });

  it('customSigner 在备份导入、sanitizeSyncPayload 与 mergeSyncPayloads 中强制安全校验与脏数据清洗', () => {
    const validCustom = { name: 'GoniX', template: 'gonix://install?url={url}' };
    savePrefs({ customSigner: validCustom, defaultSigner: 'custom' });
    const backup = exportBackupJson();
    assert.deepEqual(backup.prefs.customSigner, validCustom);

    // 清空后导入合法备份可完整恢复
    memLocal.clear();
    const okImport = importBackupJson(JSON.stringify(backup));
    assert.equal(okImport.ok, true);
    assert.deepEqual(getPrefs().customSigner, validCustom);
    assert.equal(getPrefs().defaultSigner, 'custom');

    // 导入恶意/非法 customSigner 时自动拒绝并回退 defaultSigner -> lcsign
    memLocal.clear();
    const taintedBackup = {
      ...backup,
      prefs: {
        ...backup.prefs,
        defaultSigner: 'custom',
        customSigner: { name: 'Evil', template: 'javascript://alert(1)?url={url}' }
      }
    };
    const badImport = importBackupJson(JSON.stringify(taintedBackup));
    assert.equal(badImport.ok, true);
    assert.ok(badImport.warnings.length >= 1);
    assert.equal(getPrefs().customSigner, undefined);
    assert.equal(getPrefs().defaultSigner, 'lcsign');

    // Gist 清洗与双向合并：非法模板被剔除并回退 lcsign，合法远端模板在本地未配置时自动合并
    assert.equal(sanitizeCustomSigner({ name: 'Http', template: 'https://a.com/?u={url}' }), null);
    const sanitizedTainted = sanitizeSyncPayload(taintedBackup);
    assert.equal(sanitizedTainted.prefs.customSigner, undefined);
    assert.equal(sanitizedTainted.prefs.defaultSigner, 'lcsign');

    const localDefault = {
      app: 'polaris',
      version: 4,
      exportedAt: '2026-12-29T10:00:00.000Z',
      prefs: getDefaultPrefs(),
      syncMeta: { provider: 'none', lastSyncedAt: null },
      favorites: [],
      customSources: []
    };
    const remoteWithCustom = {
      ...localDefault,
      prefs: {
        ...getDefaultPrefs(),
        defaultSigner: 'custom',
        customSigner: validCustom
      }
    };
    const merged = mergeSyncPayloads(localDefault, remoteWithCustom, '2026-12-29T11:00:00.000Z');
    assert.deepEqual(merged.prefs.customSigner, validCustom);
    assert.equal(merged.prefs.defaultSigner, 'custom');
  });
});

describe('fetchJsonWithTimeout 同页去重与短时内存缓存', () => {
  beforeEach(() => {
    clearDataMemoryCache();
    memLocal.clear();
  });

  it('同路径并发请求复用 in-flight Promise，命中后复用内存缓存，bypassCache 穿透并刷新缓存', async () => {
    const origFetch = globalThis.fetch;
    let callCount = 0;
    let releaseFirst;
    const firstGate = new Promise((resolve) => {
      releaseFirst = resolve;
    });

    globalThis.fetch = async () => {
      callCount += 1;
      const current = callCount;
      if (current === 1) {
        await firstGate;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ seq: current })
      };
    };

    try {
      const p1 = fetchJsonWithTimeout('apps/test-dedup.json');
      const p2 = fetchJsonWithTimeout('/apps/test-dedup.json');
      assert.equal(callCount, 1);
      releaseFirst();
      const [r1, r2] = await Promise.all([p1, p2]);
      assert.deepEqual(r1, { seq: 1 });
      assert.deepEqual(r2, { seq: 1 });

      // 命中短时内存缓存，不再触发网络请求
      const r3 = await fetchJsonWithTimeout('apps/test-dedup.json');
      assert.deepEqual(r3, { seq: 1 });
      assert.equal(callCount, 1);

      // bypassCache=true 穿透缓存并刷新内存缓存
      const r4 = await fetchJsonWithTimeout('apps/test-dedup.json', { bypassCache: true });
      assert.deepEqual(r4, { seq: 2 });
      assert.equal(callCount, 2);

      const r5 = await fetchJsonWithTimeout('apps/test-dedup.json');
      assert.deepEqual(r5, { seq: 2 });
      assert.equal(callCount, 2);
    } finally {
      globalThis.fetch = origFetch;
      clearDataMemoryCache();
    }
  });

  it('请求失败后清理 in-flight 记录，不锁死后续重试', async () => {
    const origFetch = globalThis.fetch;
    let callCount = 0;

    globalThis.fetch = async () => {
      callCount += 1;
      if (callCount === 1) {
        return { ok: false, status: 503, json: async () => ({}) };
      }
      return { ok: true, status: 200, json: async () => ({ recovered: true }) };
    };

    try {
      await assert.rejects(
        () => fetchJsonWithTimeout('apps/test-retry.json'),
        /HTTP 503/
      );
      assert.equal(callCount, 1);

      const recovered = await fetchJsonWithTimeout('apps/test-retry.json');
      assert.deepEqual(recovered, { recovered: true });
      assert.equal(callCount, 2);
    } finally {
      globalThis.fetch = origFetch;
      clearDataMemoryCache();
    }
  });
});

describe('18. v0.7.1 真机收口：简介前缀剥离、防缓存 404 纯净重试与软件源重排持久化', () => {
  it('剥离外部软件源句首【今日更新 · 实用工具】等搬运标签前缀，纯标签回退原值防空', () => {
    assert.equal(
      cleanSourceSummary('【今日更新 · 实用工具】轻量开源播放器，支持 WebDAV'),
      '轻量开源播放器，支持 WebDAV'
    );
    assert.equal(
      cleanSourceSummary('【精选】【限时】 多标签前缀清洗测试'),
      '多标签前缀清洗测试'
    );
    assert.equal(cleanSourceSummary('【仅标签无正文】'), '【仅标签无正文】');

    const parsed = parseCustomSourcePayload(
      {
        name: 'Community Mirror',
        apps: [
          {
            name: 'DemoApp',
            bundleIdentifier: 'com.example.demo',
            subtitle: '【今日更新 · 实用工具】干净的核心简介',
            version: '1.2.0',
            downloadURL: 'https://example.com/DemoApp.ipa'
          }
        ]
      },
      'https://example.com/apps.json',
      'ios'
    );
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      assert.equal(parsed.apps[0].summary, '干净的核心简介');
    }
  });

  it('fetchAndParseAltSource 在 bypassCache=true 带 _t 返回 404 时自动回退纯净 URL 重试一次', async () => {
    const origFetch = globalThis.fetch;
    const requested = [];
    const targetUrl = 'https://cdn.altstore.io/file/altstore/apps.json';

    globalThis.fetch = async (url, init) => {
      requested.push({ url: String(url), cache: init?.cache });
      if (String(url).includes('_t=')) {
        return { ok: false, status: 404, json: async () => ({}) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          name: 'AltStore',
          apps: [
            {
              name: 'Delta',
              bundleIdentifier: 'com.rileytestut.Delta',
              version: '1.6',
              downloadURL: 'https://cdn.altstore.io/file/altstore/apps/delta/1_6.ipa'
            }
          ]
        })
      };
    };

    try {
      const res = await fetchAndParseAltSource(targetUrl, 'ios', { bypassCache: true });
      assert.equal(res.ok, true);
      assert.equal(requested.length, 2);
      assert.ok(requested[0].url.includes('_t='));
      assert.equal(requested[0].cache, 'no-store');
      assert.equal(requested[1].url, targetUrl);
      assert.equal(requested[1].cache, 'no-store');
      if (res.ok) {
        assert.equal(res.sourceName, 'AltStore');
        assert.equal(res.apps.length, 1);
      }
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('reorderCustomSources 按指定顺序持久化重排，派发变更事件并保留其他平台源', () => {
    const a = addCustomSource('https://example.com/a.json', { name: 'A', platform: 'ios' });
    const d = addCustomSource('https://example.com/d.json', { name: 'D', platform: 'android' });
    const b = addCustomSource('https://example.com/b.json', { name: 'B', platform: 'ios' });
    const c = addCustomSource('https://example.com/c.json', { name: 'C', platform: 'ios' });
    assert.ok(a.ok && b.ok && c.ok && d.ok);

    // addCustomSource 头插，当前顺序为 [C, B, D, A]
    assert.deepEqual(
      getCustomSources().map((s) => s.name),
      ['C', 'B', 'D', 'A']
    );

    let changeEvents = 0;
    const onChange = () => {
      changeEvents += 1;
    };
    window.addEventListener('polaris:storage-change', onChange);
    try {
      const ok = reorderCustomSources([a.source.id, c.source.id, b.source.id]);
      assert.equal(ok, true);
      assert.equal(changeEvents, 1);

      // iOS 源按 [A, C, B] 重排，且 Android 源 D 完整保留
      const after = getCustomSources();
      assert.deepEqual(
        after.filter((s) => s.platform === 'ios').map((s) => s.name),
        ['A', 'C', 'B']
      );
      assert.deepEqual(
        after.filter((s) => s.platform === 'android').map((s) => s.name),
        ['D']
      );
    } finally {
      window.removeEventListener('polaris:storage-change', onChange);
    }
  });
});

describe('19. v0.7.2 封板收尾：旧 AltStore 源无感迁移去重与英文名 1 字符拼写容错', () => {
  it('getCustomSources 静默迁移旧 apps.altstore.io 变体并按同平台先出现优先去重回写', () => {
    const legacyRows = [
      {
        id: 'src-old-1',
        name: 'AltStore 官方公开源',
        url: 'http://APPS.ALTSTORE.IO/',
        kind: 'altsource',
        platform: 'ios',
        addedAt: '2026-12-20T00:00:00.000Z'
      },
      {
        id: 'src-new-dup',
        name: 'AltStore 新直链重复项',
        url: 'https://cdn.altstore.io/file/altstore/apps.json',
        kind: 'altsource',
        platform: 'ios',
        addedAt: '2026-12-29T00:00:00.000Z'
      },
      {
        id: 'src-other',
        name: 'SideStore 社区源',
        url: 'https://community-apps.sidestore.io/sidecommunity.json',
        kind: 'altsource',
        platform: 'ios',
        addedAt: '2026-12-21T00:00:00.000Z'
      }
    ];
    memLocal.setItem(STORAGE_KEYS.customSources, JSON.stringify(legacyRows));

    const migrated = getCustomSources();
    assert.equal(migrated.length, 2);
    assert.equal(migrated[0].id, 'src-old-1');
    assert.equal(migrated[0].url, 'https://cdn.altstore.io/file/altstore/apps.json');
    assert.equal(migrated[1].id, 'src-other');

    // 验证已静默回写 localStorage
    const persisted = JSON.parse(memLocal.getItem(STORAGE_KEYS.customSources) || '[]');
    assert.equal(persisted.length, 2);
    assert.equal(persisted[0].url, 'https://cdn.altstore.io/file/altstore/apps.json');
  });

  it('scoreLocalAppMatch 对长度>=4纯英文词提供 1 字符拼写容错，不误命差 2 字符词且分值严格低于精确与同义词匹配', () => {
    const getipa = { name: 'Getipa', summary: '开源 IPA 聚合工具' };
    const sidestore = { name: 'SideStore', summary: '免电脑自签工具' };
    const multiWord = { name: 'Live-Container Pro', summary: 'iOS 多开容器' };

    const typoGetipa = scoreLocalAppMatch(getipa, expandQuerySynonyms('gitipa'));
    const exactGetipa = scoreLocalAppMatch(getipa, expandQuerySynonyms('getipa'));
    assert.ok(typoGetipa > 0, 'gitipa should fuzzy-match Getipa');
    assert.ok(typoGetipa < 60, 'fuzzy score should stay strictly below synonym scores');
    assert.ok(typoGetipa < exactGetipa, 'fuzzy score must be strictly below exact match');

    const prefixSidestore = scoreLocalAppMatch(sidestore, expandQuerySynonyms('sidestor'));
    const typoSidestore = scoreLocalAppMatch(sidestore, expandQuerySynonyms('sidestorr'));
    const synSidestore = scoreLocalAppMatch(sidestore, expandQuerySynonyms('侧载'));
    assert.ok(prefixSidestore > 0, 'sidestor should match SideStore');
    assert.ok(typoSidestore > 0, 'sidestorr should fuzzy-match SideStore');
    assert.ok(typoSidestore < synSidestore, 'fuzzy score must be strictly below synonym match');

    // 按连字符/空格拆词的英文片段也可容错命中
    const typoToken = scoreLocalAppMatch(multiWord, expandQuerySynonyms('containar'));
    assert.ok(typoToken > 0, 'containar should fuzzy-match Container token');

    // 差 2 个字符及以上不命中
    assert.equal(scoreLocalAppMatch(getipa, expandQuerySynonyms('gotepa')), 0);
    assert.equal(scoreLocalAppMatch(sidestore, expandQuerySynonyms('sydestorr')), 0);

    // 长度不足 4 或含中文不触发英文拼写容错
    assert.equal(scoreLocalAppMatch({ name: 'VLC' }, expandQuerySynonyms('vlk')), 0);
    assert.equal(scoreLocalAppMatch(getipa, expandQuerySynonyms('极速播放器')), 0);
  });
});

describe('20. v0.8.0 第一批：Radar v2、downloads 排序、场景专题、GitHub 搜藏追更门控与长期 Token URL', () => {
  it('Radar v2 计入对数 downloads、75 天半衰期新鲜度与不足 7 天快照平滑折算防抖', () => {
    const NOW = '2026-12-30T00:00:00.000Z';
    const DATE_KEY = '2026-12-30';

    // 75 天半衰期验证：75 天时新鲜度恰好为 0.5
    assert.ok(Math.abs(computeFreshnessNorm(75) - 0.5) < 1e-6);
    assert.ok(computeDownloadsNorm(100000) > computeDownloadsNorm(1000));
    assert.equal(computeDownloadsNorm(0), 0);

    // 同星标、同日期下，高下载量应用综合分显著高于低下载量应用
    const lowDl = computeRadarScore(
      { canonicalId: 'ios:a', stars: 1000, downloads: 50, versionDate: '2026-12-20T00:00:00.000Z' },
      { now: NOW, dateKey: DATE_KEY, jitter: false }
    );
    const highDl = computeRadarScore(
      { canonicalId: 'ios:a', stars: 1000, downloads: 120000, versionDate: '2026-12-20T00:00:00.000Z' },
      { now: NOW, dateKey: DATE_KEY, jitter: false }
    );
    assert.ok(highDl - lowDl > 12, `expected strong downloads boost, got ${highDl - lowDl}`);

    // 不足 7 天历史快照按间隔平滑折算并受 3x 上限防抖
    const history1d = {
      schemaVersion: 1,
      days: { '2026-12-29': { 'ios:com.test.app': 100 } }
    };
    const delta1d = computeStarsDelta7dFromHistory('ios:com.test.app', 110, history1d, '2026-12-30');
    assert.equal(delta1d, 30, '1-day gain of 10 should be capped at 3x (30) instead of 7x (70)');

    const history3d = {
      schemaVersion: 1,
      days: { '2026-12-27': { 'ios:com.test.app': 100 } }
    };
    const delta3d = computeStarsDelta7dFromHistory('ios:com.test.app', 115, history3d, '2026-12-30');
    assert.equal(delta3d, 35, '3-day gain of 15 should scale smoothly to 35');
  });

  it('sortAppsByDownloads 按 downloads 降序，同值回退 stars 与更新时间', () => {
    const apps = [
      { canonicalId: 'ios:a', name: 'A', downloads: 500, stars: 9000, versionDate: '2026-12-28T00:00:00.000Z', channels: [] },
      { canonicalId: 'ios:b', name: 'B', downloads: 5000, stars: 100, versionDate: '2026-12-20T00:00:00.000Z', channels: [] },
      { canonicalId: 'ios:c', name: 'C', downloads: 500, stars: 9000, versionDate: '2026-12-29T00:00:00.000Z', channels: [] },
      { canonicalId: 'ios:d', name: 'D', downloads: 500, stars: 12000, versionDate: '2026-12-01T00:00:00.000Z', channels: [] }
    ];
    const sorted = sortAppsByDownloads(apps);
    assert.deepEqual(
      sorted.map((a) => a.canonicalId),
      ['ios:b', 'ios:d', 'ios:c', 'ios:a']
    );
  });

  it('computeReleasesDownloads 统计 90 天内同平台包下载量，无近期发版则回退最新含资产 Release（支持 .tipa）', () => {
    const nowMs = Date.parse('2026-12-30T00:00:00.000Z');
    const recentReleases = [
      {
        published_at: '2026-12-20T00:00:00.000Z',
        assets: [
          { name: 'App.tipa', download_count: 1200 },
          { name: 'App.apk', download_count: 9999 }
        ]
      },
      {
        published_at: '2026-11-15T00:00:00.000Z',
        assets: [{ name: 'App-old.ipa', download_count: 800 }]
      },
      {
        published_at: '2026-01-01T00:00:00.000Z',
        assets: [{ name: 'App-ancient.ipa', download_count: 50000 }]
      }
    ];
    assert.equal(computeReleasesDownloads(recentReleases, 'ipa', nowMs), 2000);
    assert.equal(computeReleasesDownloads(recentReleases, 'apk', nowMs), 9999);

    const oldOnlyReleases = [
      {
        published_at: '2025-10-01T00:00:00.000Z',
        assets: [{ name: 'Legacy.ipa', download_count: 4321 }]
      },
      {
        published_at: '2025-05-01T00:00:00.000Z',
        assets: [{ name: 'Older.ipa', download_count: 9999 }]
      }
    ];
    assert.equal(computeReleasesDownloads(oldOnlyReleases, 'ipa', nowMs), 4321);

    const pickedTipa = pickBestReleaseAsset(
      [{ name: 'TrollFools.tipa', browser_download_url: 'https://github.com/Lessica/TrollFools/releases/download/v4.4/TrollFools.tipa' }],
      'ipa'
    );
    assert.equal(pickedTipa?.name, 'TrollFools.tipa');
  });

  it('public/data/config/collections.json 数据有效且所有 appIds 均存在于 iOS 目录', () => {
    const colCfg = JSON.parse(
      fs.readFileSync(path.join(ROOT_DIR, 'public/data/config/collections.json'), 'utf8')
    );
    const iosCatalog = JSON.parse(
      fs.readFileSync(path.join(ROOT_DIR, 'public/data/apps/ios.json'), 'utf8')
    ).items;

    assert.equal(colCfg.ios.length, 6, 'iOS should have 6 curated collections');
    assert.equal(colCfg.android, undefined, 'Android collections should be removed');

    const iosIdSet = new Set(iosCatalog.map((a) => a.canonicalId));

    for (const col of colCfg.ios) {
      assert.ok(col.id && col.title && col.titleEn && col.subtitle && col.subtitleEn);
      assert.ok(col.appIds.length >= 6, `iOS collection ${col.id} should have >=6 apps`);
      for (const id of col.appIds) {
        assert.ok(iosIdSet.has(id), `iOS collection ${col.id} references missing canonicalId: ${id}`);
      }
      const normalizedApps = iosCatalog.map((a) => ({
        ...a,
        canonicalId: a.canonicalId.includes(':') ? a.canonicalId : `ios:${a.canonicalId}`
      }));
      const resolved = resolveCollectionApps(col, normalizedApps);
      assert.equal(resolved.length, col.appIds.length);
    }
  });

  it('GitHub 搜索非目录收藏项自动纳入实时查更目标，且严格执行同平台资产门控（含 .tipa）', () => {
    const favorites = [
      {
        canonicalId: 'ios:gh:lessica/trollfools',
        type: 'app',
        id: 'ios:gh:lessica/trollfools',
        starred: true,
        savedAt: '2026-12-01T00:00:00.000Z',
        trackedVersion: '4.3',
        snapshot: {
          title: 'TrollFools',
          summary: 'In-place tweak injection',
          category: 'tool',
          repoUrl: 'https://github.com/Lessica/TrollFools'
        }
      },
      {
        canonicalId: 'android:gh:example/paused-app',
        type: 'app',
        id: 'android:gh:example/paused-app',
        starred: true,
        savedAt: '2026-12-01T00:00:00.000Z',
        trackingPaused: true,
        snapshot: {
          title: 'Paused',
          summary: 'Paused repo',
          category: 'tool',
          repoUrl: 'https://github.com/example/paused-app'
        }
      }
    ];
    const targets = collectFavoriteLiveTargets(favorites, {}, {});
    assert.deepEqual(targets, [
      { canonicalId: 'ios:gh:lessica/trollfools', repoKey: 'lessica/trollfools' }
    ]);

    // iOS 客户端资产匹配支持 .tipa
    const tipaHit = pickBestReleaseAssetClient(
      [
        {
          name: 'TrollFools_4.4-257.tipa',
          browser_download_url: 'https://github.com/Lessica/TrollFools/releases/download/v4.4-257/TrollFools_4.4-257.tipa',
          size: 6213777
        }
      ],
      'ipa'
    );
    assert.ok(tipaHit?.url.endsWith('.tipa'));

    // 同平台门控：iOS 收藏遇到仅含 .apk 的新 Release 不得误报更新
    const iosGhApp = {
      canonicalId: 'ios:gh:lessica/trollfools',
      platform: 'ios',
      name: 'TrollFools',
      summary: 'tweak',
      category: 'tool',
      featured: false,
      latestVersion: '4.3',
      channels: [
        {
          kind: 'official',
          action: 'ipa',
          label: 'GitHub Releases',
          url: 'https://github.com/Lessica/TrollFools/releases/download/v4.3/TrollFools.tipa',
          version: '4.3',
          lastCheckedAt: '2026-12-01T00:00:00.000Z',
          status: 'ok'
        }
      ]
    };
    const crossPlatBlocked = overlayLiveReleaseOnApp(iosGhApp, {
      latestVersion: '4.5',
      apkUrl: 'https://github.com/Lessica/TrollFools/releases/download/v4.5/App.apk',
      checkedAt: Date.now()
    });
    assert.equal(crossPlatBlocked.latestVersion, '4.3');

    const samePlatAccepted = overlayLiveReleaseOnApp(iosGhApp, {
      latestVersion: '4.4',
      ipaUrl: 'https://github.com/Lessica/TrollFools/releases/download/v4.4/TrollFools.tipa',
      ipaSize: 6213777,
      checkedAt: Date.now()
    });
    assert.equal(samePlatAccepted.latestVersion, '4.4');
    assert.ok(samePlatAccepted.channels[0].url.endsWith('TrollFools.tipa'));
  });

  it('GitHub 同步令牌与只读令牌链接均预填长期有效参数 default_expires_at=none', () => {
    assert.ok(
      GIST_SYNC_TOKEN_URL.includes('default_expires_at=none'),
      'GIST_SYNC_TOKEN_URL must include default_expires_at=none'
    );
    const settingsSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/SettingsPanel.tsx'),
      'utf8'
    );
    assert.ok(
      settingsSrc.includes('https://github.com/settings/tokens/new?description=Polaris&default_expires_at=none'),
      'SettingsPanel read-only token URL must include default_expires_at=none'
    );
  });
});

describe('21. v0.8.0 第二批：零依赖中英双语底座、专题排序、双语日志截取与阴影裁切回归', () => {
  it('resolveLocale 自动识别 zh* 系统语言并统一回退 en，显式偏好优先级最高', () => {
    assert.equal(resolveLocale('zh-CN', 'en-US'), 'zh-CN');
    assert.equal(resolveLocale('en', 'zh-CN'), 'en');
    assert.equal(resolveLocale('auto', 'zh-CN'), 'zh-CN');
    assert.equal(resolveLocale('auto', 'zh-Hans-CN'), 'zh-CN');
    assert.equal(resolveLocale('auto', 'zh-TW'), 'zh-CN');
    assert.equal(resolveLocale('auto', 'zh-HK'), 'zh-CN');
    assert.equal(resolveLocale('auto', 'zh'), 'zh-CN');
    assert.equal(resolveLocale('auto', ['zh-SG', 'en-US']), 'zh-CN');
    assert.equal(resolveLocale('auto', 'en-US'), 'en');
    assert.equal(resolveLocale('auto', 'en-GB'), 'en');
    assert.equal(resolveLocale('auto', 'ja-JP'), 'en');
    assert.equal(resolveLocale('auto', 'fr-FR'), 'en');
    assert.equal(resolveLocale('auto', ''), 'en');
    assert.equal(resolveLocale('auto', null), 'en');
    assert.equal(resolveLocale(undefined, 'de-DE'), 'en');
  });

  it('t() 占位符插值与中英文相对时间格式准确无误', () => {
    assert.equal(t('apps.statsCount', { count: 42 }, 'zh-CN'), '共 42 款');
    assert.equal(t('apps.statsCount', { count: 42 }, 'en'), '42 apps');
    assert.equal(
      t('card.newVersionBanner', { from: 'v1.0', to: 'v1.1' }, 'zh-CN'),
      '有新版本 v1.0 → v1.1'
    );
    assert.equal(
      t('card.newVersionBanner', { from: 'v1.0', to: 'v1.1' }, 'en'),
      'Update v1.0 → v1.1'
    );
    // 未提供变量的占位符保持原样不崩溃
    assert.equal(t('apps.statsCount', {}, 'en'), '{count} apps');

    const now = Date.now();
    assert.equal(formatRelativeTime(new Date(now - 10_000).toISOString(), 'zh-CN'), '刚刚');
    assert.equal(formatRelativeTime(new Date(now - 10_000).toISOString(), 'en'), 'Just now');
    assert.equal(formatRelativeTime(new Date(now - 5 * 60_000).toISOString(), 'zh-CN'), '5 分钟前');
    assert.equal(formatRelativeTime(new Date(now - 5 * 60_000).toISOString(), 'en'), '5m ago');
    assert.equal(formatRelativeTime(new Date(now - 2 * 3600_000).toISOString(), 'zh-CN'), '2 小时前');
    assert.equal(formatRelativeTime(new Date(now - 2 * 3600_000).toISOString(), 'en'), '2h ago');
    assert.equal(formatRelativeTime(new Date(now - 26 * 3600_000).toISOString(), 'zh-CN'), '昨天');
    assert.equal(formatRelativeTime(new Date(now - 26 * 3600_000).toISOString(), 'en'), 'Yesterday');
    assert.equal(formatRelativeTime(new Date(now - 5 * 86400_000).toISOString(), 'zh-CN'), '5 天前');
    assert.equal(formatRelativeTime(new Date(now - 5 * 86400_000).toISOString(), 'en'), '5d ago');
  });

  it('zh-CN 与 en 双语字典 key 完全对齐、无缺漏且插值占位符一致', () => {
    const zhKeys = Object.keys(LOCALE_MESSAGES['zh-CN']).sort();
    const enKeys = Object.keys(LOCALE_MESSAGES.en).sort();
    assert.deepEqual(enKeys, zhKeys, 'zh-CN and en dictionaries must have identical key sets');

    const extractPlaceholders = (str) =>
      Array.from(new Set((str.match(/\{[A-Za-z0-9_]+\}/g) || []))).sort();

    for (const key of zhKeys) {
      const zhVal = LOCALE_MESSAGES['zh-CN'][key];
      const enVal = LOCALE_MESSAGES.en[key];
      assert.equal(typeof zhVal, 'string', `zh-CN.${key} must be string`);
      assert.equal(typeof enVal, 'string', `en.${key} must be string`);
      assert.ok(zhVal.length > 0, `zh-CN.${key} must not be empty`);
      if (key !== 'sources.communitySuffix') {
        assert.ok(enVal.length > 0, `en.${key} must not be empty`);
      }
      assert.deepEqual(
        extractPlaceholders(enVal),
        extractPlaceholders(zhVal),
        `placeholder mismatch for key "${key}"`
      );
    }
  });

  it('场景专题按语言自适应排序并复用 titleEn / subtitleEn', () => {
    const colsJson = JSON.parse(
      fs.readFileSync(path.join(ROOT_DIR, 'public/data/config/collections.json'), 'utf8')
    );
    const zhIos = orderCollectionsForLocale(colsJson.ios, 'zh-CN');
    assert.equal(zhIos[0].id, 'cn-popular');
    assert.equal(zhIos[1].id, 'sideload-essentials');
    assert.equal(getLocalizedCollectionText(zhIos[0], 'zh-CN').title, '中文圈热门');

    const enIos = orderCollectionsForLocale(colsJson.ios, 'en');
    assert.equal(enIos[0].id, 'sideload-essentials');
    assert.equal(enIos[enIos.length - 1].id, 'cn-popular');
    assert.equal(enIos.length, colsJson.ios.length);
    assert.equal(getLocalizedCollectionText(enIos[0], 'en').title, 'Sideload Essentials');
    assert.equal(
      getLocalizedCollectionText(enIos[enIos.length - 1], 'en').title,
      'Chinese Community Picks'
    );
    assert.ok(getLocalizedCollectionText(enIos[0], 'en').subtitle.includes('On-device signing'));
  });

  it('UserPrefs.language 持久化、派发实时切换事件、兼容旧备份且支持 Gist 合并', () => {
    assert.equal(getDefaultPrefs().language, 'auto');
    assert.equal(getPrefs().language, 'auto');

    let firedLocale = null;
    const onLocale = (ev) => {
      firedLocale = ev.detail?.locale ?? null;
    };
    window.addEventListener(LOCALE_CHANGE_EVENT, onLocale);
    try {
      savePrefs({ language: 'en' });
      assert.equal(getPrefs().language, 'en');
      assert.equal(firedLocale, 'en');

      // 导出 v4 备份保留 language 字段
      const exported = exportBackupJson();
      assert.equal(exported.prefs.language, 'en');

      // 旧备份缺失 language 字段时，导入不破坏当前偏好且不报错
      const legacyBackup = JSON.stringify({
        version: 3,
        exportedAt: '2026-01-01T00:00:00.000Z',
        prefs: { theme: 'dark', platform: 'ios' },
        favorites: [],
        customSources: []
      });
      const legacyRes = importBackupJson(legacyBackup);
      assert.equal(legacyRes.ok, true);
      assert.equal(getPrefs().language, 'en');

      // 清理后导入旧备份默认回退为 'auto'
      memLocal.clear();
      const freshLegacyRes = importBackupJson(legacyBackup);
      assert.equal(freshLegacyRes.ok, true);
      assert.equal(getPrefs().language, 'auto');

      // 导入带 language 的新备份正确恢复
      const restoreRes = importBackupJson(JSON.stringify(exported));
      assert.equal(restoreRes.ok, true);
      assert.equal(getPrefs().language, 'en');

      // Gist 同步合并：本机默认 auto 时采纳远端非默认语言，本机已自定义时保留本机
      const mergedAdoptRemote = mergeSyncPayloads(
        { version: 4, prefs: { theme: 'system', language: 'auto', platform: 'ios' }, favorites: [], customSources: [] },
        { version: 4, prefs: { theme: 'system', language: 'en', platform: 'ios' }, favorites: [], customSources: [] }
      );
      assert.equal(mergedAdoptRemote.prefs.language, 'en');

      const mergedKeepLocal = mergeSyncPayloads(
        { version: 4, prefs: { theme: 'system', language: 'zh-CN', platform: 'ios' }, favorites: [], customSources: [] },
        { version: 4, prefs: { theme: 'system', language: 'en', platform: 'ios' }, favorites: [], customSources: [] }
      );
      assert.equal(mergedKeepLocal.prefs.language, 'zh-CN');

      // 脏 language 值在 sanitizeSyncPayload 中安全回退为 'auto'
      const sanitizedBad = sanitizeSyncPayload({
        version: 4,
        prefs: { theme: 'dark', language: 'ar-SA', platform: 'ios' },
        favorites: [],
        customSources: []
      });
      assert.equal(sanitizedBad.prefs.language, 'auto');
    } finally {
      window.removeEventListener(LOCALE_CHANGE_EVENT, onLocale);
    }
  });

  it('pickPreferredReleaseNotes 与 parseGitHubAlertMarker 按中英文界面优先截取对应双语段落', () => {
    const bilingualBracketNotes = [
      '[EN]',
      '- Added native bilingual interface with instant switching.',
      '- Fixed 3D card deck bottom shadow clipping on light mode.',
      '',
      '[CN]',
      '- 新增中英双语界面并支持零刷新实时切换。',
      '- 修复浅色模式下软件源立体轮播主卡底部阴影硬裁切问题。'
    ].join('\n');

    const pickedEn = pickPreferredReleaseNotes(bilingualBracketNotes, 'en');
    assert.ok(pickedEn.includes('Added native bilingual interface'));
    assert.equal(pickedEn.includes('新增中英双语界面'), false);

    const pickedZh = pickPreferredReleaseNotes(bilingualBracketNotes, 'zh-CN');
    assert.ok(pickedZh.includes('新增中英双语界面'));
    assert.equal(pickedZh.includes('Added native bilingual interface'), false);

    const hrSplitNotes = [
      '本次更新修复了若干弱网超时问题，并优化了本地收藏缓存读取速度与稳定性。',
      '---',
      'This release fixes several network timeout edge cases and improves local cache loading speed.'
    ].join('\n');

    assert.ok(pickPreferredReleaseNotes(hrSplitNotes, 'en').includes('network timeout edge cases'));
    assert.equal(pickPreferredReleaseNotes(hrSplitNotes, 'en').includes('本次更新修复'), false);
    assert.ok(pickPreferredReleaseNotes(hrSplitNotes, 'zh-CN').includes('本次更新修复'));

    assert.equal(parseGitHubAlertMarker('[!TIP] Try this', 'en')?.label, 'Tip');
    assert.equal(parseGitHubAlertMarker('[!WARNING] Careful', 'en')?.label, 'Warning');
    assert.equal(parseGitHubAlertMarker('[!TIP] 试试看', 'zh-CN')?.label, '提示');
  });

  it('软件源 3D 轮播主卡底部阴影裁切修复与严禁卡片 backdrop-filter 红线校验', () => {
    const sourcesSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/apps/CustomSourcesPanel.tsx'),
      'utf8'
    );
    assert.ok(
      sourcesSrc.includes('relative w-full overflow-x-clip pt-1.5 pb-4 -mb-2.5'),
      '3D carousel wrapper must use overflow-x-clip instead of overflow-hidden'
    );
    assert.ok(
      sourcesSrc.includes('relative z-10 flex items-center justify-between gap-2 px-0.5'),
      'Carousel control row must have relative z-10'
    );

    const cssSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/styles/global.css'), 'utf8');
    assert.ok(
      cssSrc.includes(
        'inset 0 1px 0 rgba(255, 255, 255, 0.24), inset 0 -1px 0 rgba(0, 0, 0, 0.34), 0 18px 36px rgba(17, 19, 24, 0.28), 0 6px 14px rgba(17, 19, 24, 0.16)'
      ),
      'Light mode hero card shadow must use softened shadow value'
    );
    const heroCardRule = cssSrc.match(/\.polaris-source-hero-card\s*\{[^}]*\}/)?.[0] || '';
    const polarisCardRule = cssSrc.match(/\.polaris-card\s*\{[^}]*\}/)?.[0] || '';
    assert.equal(/backdrop-filter/i.test(heroCardRule), false);
    assert.equal(/backdrop-filter/i.test(polarisCardRule), false);
  });
});

describe('22. v0.8.0 第三批：顶栏/切源滚动修复、语言简写、summaryEn 管线与 4 项轻量 iOS 原生能力', () => {
  it('设置页语言分段文案简写为 中文 / EN / 系统（英文态 中文 / EN / System）', () => {
    assert.equal(LOCALE_MESSAGES['zh-CN']['settings.langAuto'], '系统');
    assert.equal(LOCALE_MESSAGES['zh-CN']['settings.langZh'], '中文');
    assert.equal(LOCALE_MESSAGES['zh-CN']['settings.langEn'], 'EN');
    assert.equal(LOCALE_MESSAGES.en['settings.langAuto'], 'System');
    assert.equal(LOCALE_MESSAGES.en['settings.langZh'], '中文');
    assert.equal(LOCALE_MESSAGES.en['settings.langEn'], 'EN');
  });

  it('顶栏层级提升至 z-30 且浮动小图标切源改为平滑滚回顶部 top: 0', () => {
    const appsHubSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/components/AppsHub.tsx'), 'utf8');
    assert.ok(
      appsHubSrc.includes('polaris-topbar-fade sticky top-[env(safe-area-inset-top)] z-30'),
      'AppsHub sticky topbar must use z-30 so hero source cards (z-20) never cover it'
    );

    const sourcesSrc = fs
      .readFileSync(path.join(ROOT_DIR, 'src/components/apps/CustomSourcesPanel.tsx'), 'utf8')
      .replace(/\r\n/g, '\n');
    assert.ok(
      sourcesSrc.includes(
        "if (opts?.scrollListIntoView && typeof window !== 'undefined') {\n        window.scrollTo({ top: 0, behavior: 'smooth' });"
      ),
      'MiniBar source switch must scroll smoothly to top: 0 instead of listTopRef - 108'
    );
    assert.equal(
      sourcesSrc.includes('rect.top + window.scrollY - 108'),
      false,
      'Legacy listTopRef - 108 scroll offset must be removed'
    );
  });

  it('summaryEn 数据集全量覆盖、fetchIosApps 解析与中英切换无损回退', async () => {
    const iosCatalog = JSON.parse(
      fs.readFileSync(path.join(ROOT_DIR, 'public/data/apps/ios-index.json'), 'utf8')
    );
    const siteCfg = JSON.parse(
      fs.readFileSync(path.join(ROOT_DIR, 'public/data/config/site.json'), 'utf8')
    );

    assert.ok(iosCatalog.items.length >= 150);
    for (const item of iosCatalog.items) {
      assert.equal(typeof item.summary, 'string');
      assert.ok(item.summary.length > 0);
      assert.equal(typeof item.summaryEn, 'string', `missing summaryEn for ${item.canonicalId}`);
      assert.ok(item.summaryEn.length > 0);
    }
    for (const preset of siteCfg.presetSources) {
      assert.equal(typeof preset.summaryEn, 'string', `missing preset summaryEn for ${preset.id}`);
      assert.ok(preset.summaryEn.length > 0);
    }

    // getLocalizedSummary 中英切换与缺失回退
    const bilingualItem = { summary: '中文简介', summaryEn: 'English summary' };
    const zhOnlyItem = { summary: '仅中文简介' };
    assert.equal(getLocalizedSummary(bilingualItem, 'zh-CN'), '中文简介');
    assert.equal(getLocalizedSummary(bilingualItem, 'en'), 'English summary');
    assert.equal(getLocalizedSummary(zhOnlyItem, 'en'), '仅中文简介');
    assert.equal(getLocalizedSummary(null, 'en'), '');

    // fetchIosApps 正确解析 summaryEn，缺失时保持 undefined
    const origFetch = globalThis.fetch;
    clearDataMemoryCache();
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          version: 3,
          updatedAt: '2026-12-30T00:00:00.000Z',
          items: [
            {
              canonicalId: 'ios:app.polaris.ios',
              name: 'Polaris',
              summary: '中文雷达简介',
              summaryEn: 'Open-source app & sideload radar.',
              channels: [{ kind: 'official', action: 'ipa', label: 'GitHub', url: 'https://github.com/capbeard/polaris/releases/download/v0.8.0/polaris.ipa' }]
            },
            {
              canonicalId: 'ios:com.legacy.app',
              name: 'LegacyApp',
              summary: '无英文简介的老条目',
              channels: []
            }
          ]
        }),
        { status: 200 }
      );
    try {
      const iosRes = await fetchIosApps(true);
      assert.equal(iosRes.items[0].summary, '中文雷达简介');
      assert.equal(iosRes.items[0].summaryEn, 'Open-source app & sideload radar.');
      assert.equal(iosRes.items[1].summaryEn, undefined);

      // 收藏快照与 Gist 合并同样保留 summaryEn
      const snap = buildAppFavoriteSnapshot(iosRes.items[0]);
      assert.equal(snap.summaryEn, 'Open-source app & sideload radar.');
      toggleFavorite({ type: 'app', id: 'app.polaris.ios', canonicalId: 'ios:app.polaris.ios', snapshot: snap });
      assert.equal(getFavorites()[0].snapshot.summaryEn, 'Open-source app & sideload radar.');
    } finally {
      globalThis.fetch = origFetch;
      clearDataMemoryCache();
    }
  });

  it('底层错误与校验提示（storage / gistSync / altsource / githubSearch）在中英文态下统一接入 t()', async () => {
    savePrefs({ language: 'en' });
    assert.equal(addCustomSource('').error, 'Please paste a source URL');
    assert.equal(
      addCustomSource('ftp://bad.example.com/a.json').error,
      'Only https:// or http:// source URLs are supported.'
    );
    assert.equal(
      importBackupJson('{bad').message,
      'Invalid JSON format — existing data kept intact'
    );
    assert.equal(
      importBackupJson('{"version":99}').message,
      'Unsupported backup version (supports v1–v4)'
    );
    const enRestore = importBackupJson('{"version":4,"favorites":[],"customSources":[]}');
    assert.equal(enRestore.ok, true);
    assert.equal(enRestore.message, 'Restored 0 favorites and 0 sources');

    const badAltEn = parseCustomSourcePayload('not-json', 'https://example.com/s.json');
    assert.equal(badAltEn.ok, false);
    if (!badAltEn.ok) {
      assert.match(badAltEn.message, /not valid JSON/i);
    }

    const emptyGistEn = await connectAndSyncGist('   ');
    assert.equal(emptyGistEn.ok, false);
    assert.equal(emptyGistEn.message, 'Please paste your GitHub sync token');
    const noTokenSyncEn = await syncNowGist();
    assert.equal(noTokenSyncEn.ok, false);
    assert.match(noTokenSyncEn.message, /Sync token not configured/i);

    const emptyGhEn = await searchGitHubRepos('  ', 'ios');
    assert.equal(emptyGhEn.ok, false);
    if (!emptyGhEn.ok) {
      assert.equal(emptyGhEn.message, 'Enter a keyword to search GitHub');
    }
    const emptyAltSearchEn = await searchGitHubAltSources('');
    assert.equal(emptyAltSearchEn.ok, false);
    if (!emptyAltSearchEn.ok) {
      assert.equal(emptyAltSearchEn.message, 'Please enter a keyword');
    }

    // 切回中文校验
    savePrefs({ language: 'zh-CN' });
    assert.equal(addCustomSource('').error, '请先粘贴源地址');
    assert.equal(importBackupJson('{bad').message, 'JSON 格式不正确，未修改当前数据');
    const emptyGhZh = await searchGitHubRepos('', 'ios');
    assert.equal(emptyGhZh.ok, false);
    if (!emptyGhZh.ok) {
      assert.equal(emptyGhZh.message, '请输入关键词后再搜索 GitHub');
    }
  });

  it('4 项轻量原生能力在 Web PWA 环境优雅降级不报错，且翻译目标检测与快捷动作路由准确', async () => {
    clearInstalledSignersCache();
    const avail = await getNativeTranslationAvailability();
    assert.deepEqual(avail, { supported: false, mode: 'unsupported' });

    // 翻译方向智能识别
    assert.equal(
      detectReleaseNotesTranslationTarget(
        '- Added native translation support and fixed topbar stacking order.',
        'zh-CN'
      ),
      'zh-Hans'
    );
    assert.equal(
      detectReleaseNotesTranslationTarget('- 修复软件源顶栏层级遮挡与切源滚动位置问题。', 'zh-CN'),
      null
    );
    assert.equal(
      detectReleaseNotesTranslationTarget('- 修复软件源顶栏层级遮挡与切源滚动位置问题。', 'en'),
      'en'
    );
    assert.equal(
      detectReleaseNotesTranslationTarget(
        '- Added native translation support and fixed topbar stacking order.',
        'en'
      ),
      null
    );

    const webUrl = buildWebTranslateUrl('Fixed bug', 'zh-Hans');
    assert.ok(webUrl.startsWith('https://translate.google.com/?sl=auto&tl=zh-CN&text=Fixed%20bug'));

    let openedUrl = '';
    globalThis.window.open = (u) => {
      openedUrl = String(u);
      return null;
    };
    try {
      const trRes = await translateReleaseNotes('Added offline cache support for iOS', 'zh-Hans');
      assert.equal(trRes.outcome, 'web-fallback');
      assert.ok(openedUrl.includes('translate.google.com'));
    } finally {
      delete globalThis.window.open;
    }

    // Web 环境签名器探测优雅返回空对象
    const signersMap = await detectInstalledSigners(true);
    assert.deepEqual(signersMap, {});

    // Web 环境分享优雅降级至 navigator.share 或剪贴板
    let sharedPayload = null;
    const origNav = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        ...(origNav || {}),
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        share: async (data) => {
          sharedPayload = data;
        }
      }
    });
    try {
      const linkShare = await shareContent({
        title: 'Polaris',
        text: 'Polaris v0.8.0',
        url: 'https://github.com/capbeard/polaris'
      });
      assert.equal(linkShare.outcome, 'shared');
      assert.equal(sharedPayload?.url, 'https://github.com/capbeard/polaris');
    } finally {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: origNav
      });
    }

    // 快捷菜单 ID 归一与前端事件派发
    await syncNativeQuickActions('en');
    assert.equal(normalizeQuickActionId('app.polaris.ios.shortcut.search'), 'search');
    assert.equal(normalizeQuickActionId('app.polaris.ios.shortcut.updates'), 'updates');
    assert.equal(normalizeQuickActionId('app.polaris.ios.shortcut.add-source'), 'add-source');
    assert.equal(normalizeQuickActionId('unknown'), null);

    const prevPath = globalThis.window.location.pathname;
    globalThis.window.location.pathname = '/';
    let firedAction = null;
    const onQuick = (ev) => {
      firedAction = ev.detail?.action ?? null;
    };
    globalThis.window.addEventListener(QUICK_ACTION_EVENT, onQuick);
    try {
      assert.equal(routeQuickAction('app.polaris.ios.shortcut.add-source'), true);
      assert.equal(firedAction, 'add-source');
      assert.equal(consumePendingQuickAction(), 'add-source');
      assert.equal(consumePendingQuickAction(), null);
    } finally {
      globalThis.window.removeEventListener(QUICK_ACTION_EVENT, onQuick);
      globalThis.window.location.pathname = prevPath;
    }
  });

  it('iOS 工程弱链接 Translation、iOS 16 可用性守卫、插件注册与零新增 Extension 红线校验', () => {
    const pbx = fs.readFileSync(
      path.join(ROOT_DIR, 'ios/App/App.xcodeproj/project.pbxproj'),
      'utf8'
    );
    assert.ok(pbx.includes('PolarisNativePlugin.swift in Sources'));
    const weakTranslationMatches = pbx.match(/"-weak_framework",\s*Translation,/g) || [];
    assert.equal(
      weakTranslationMatches.length,
      2,
      'Both Debug and Release configurations of App target must weak-link Translation'
    );
    // 严禁新增任何 iOS Extension（仅保留原有 App 与 ShareExtension 两个 target）
    const nativeTargets = pbx.match(/isa = PBXNativeTarget;/g) || [];
    assert.equal(nativeTargets.length, 2, 'Must not add any new iOS Extension targets');

    const swiftPlugin = fs.readFileSync(
      path.join(ROOT_DIR, 'ios/App/App/PolarisNativePlugin.swift'),
      'utf8'
    );
    assert.ok(swiftPlugin.includes('#if canImport(Translation)'));
    assert.ok(swiftPlugin.includes('if #available(iOS 18.0, *)'));
    assert.ok(swiftPlugin.includes('if #available(iOS 17.4, *)'));
    assert.ok(swiftPlugin.includes('@available(iOS 18.0, *)'));
    assert.ok(swiftPlugin.includes('@available(iOS 17.4, *)'));
    assert.ok(swiftPlugin.includes('UIActivityViewController'));

    const capView = fs.readFileSync(
      path.join(ROOT_DIR, 'ios/App/App/CapacitorView.swift'),
      'utf8'
    );
    assert.ok(capView.includes('registerPluginInstance(PolarisNativePlugin())'));
  });
});

describe('23. v0.8.0 封板补丁：同源去重、AltStore 首款应用图标回退、排序副文案', () => {
  it('dedupeCatalogByOrigin 同源（repoUrl+下载直链）保留与文件名更匹配的一条，目录无遗留撞车', () => {
    const mk = (id, name) => ({
      canonicalId: id,
      name,
      repoUrl: 'https://github.com/hseons/WQManager',
      channels: [{ url: 'https://github.com/hseons/WQManager/releases/download/v0.7.3/HDmanager-0.7.3.ipa' }]
    });
    const res = dedupeCatalogByOrigin([
      mk('ios:mumu.pduola.WQManager', 'WQManager'),
      mk('ios:mumu.pduola.HDManager', 'HDmanager'),
      { canonicalId: 'ios:other', name: 'Other', repoUrl: 'https://github.com/a/b', channels: [{ url: 'https://github.com/a/b/x.ipa' }] }
    ]);
    assert.deepEqual(res.items.map((i) => i.canonicalId), ['ios:mumu.pduola.HDManager', 'ios:other']);
    assert.equal(res.removed[0].removed, 'ios:mumu.pduola.WQManager');

    for (const f of ['ios']) {
      const items = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, `public/data/apps/${f}.json`), 'utf8')).items;
      assert.equal(dedupeCatalogByOrigin(items).removed.length, 0, `${f} catalog still has same-origin duplicates`);
    }
    for (const f of ['ios-summaries-zh.json', 'ios-summaries-en.json']) {
      const raw = fs.readFileSync(path.join(ROOT_DIR, 'scripts/pipeline', f), 'utf8');
      assert.equal(raw.includes('mumu.pduola.WQManager'), false);
    }
  });

  it('parseCustomSourcePayload 顶层缺失图标时回退为首个带 iconURL 的应用图标', () => {
    const payload = {
      name: 'AltStore',
      apps: [
        { name: 'NoIcon', bundleIdentifier: 'a.b', downloadURL: 'https://e.com/a.ipa' },
        { name: 'Delta', bundleIdentifier: 'c.d', iconURL: 'https://e.com/delta.png', downloadURL: 'https://e.com/d.ipa' }
      ]
    };
    const ok = parseCustomSourcePayload(payload, 'https://e.com/apps.json');
    assert.equal(ok.ok, true);
    assert.equal(ok.sourceIconUrl, 'https://e.com/delta.png');
    const withTop = parseCustomSourcePayload({ ...payload, iconURL: 'https://e.com/top.png' }, 'https://e.com/apps.json');
    assert.equal(withTop.sourceIconUrl, 'https://e.com/top.png');

    const panelSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/components/apps/CustomSourcesPanel.tsx'), 'utf8');
    assert.ok(panelSrc.includes('entry.apps.find((a) => Boolean(a.iconUrl))?.iconUrl'));
    assert.ok(panelSrc.includes('cached.apps.find((a) => Boolean(a.iconUrl))?.iconUrl'));
  });

  it('排序项副文案中英齐备', () => {
    for (const k of ['heat', 'updated', 'downloads', 'stars']) {
      assert.ok(LOCALE_MESSAGES['zh-CN'][`apps.sort.${k}Hint`]);
      assert.ok(LOCALE_MESSAGES.en[`apps.sort.${k}Hint`]);
    }
  });
});

describe('24. v0.8.0 发版收口：默认跟随系统语言、已归档微标透传与旧域迁移判断', () => {
  it('新用户无本地偏好时默认 language=auto（zh* -> zh-CN，其余 -> en），老用户偏好不受影响', () => {
    memLocal.clear();
    assert.equal(getDefaultPrefs().language, 'auto');
    assert.equal(getPrefs().language, 'auto');
    assert.equal(getStoredLanguagePref(), 'auto');
    assert.equal(resolveLocale('auto', 'zh-CN'), 'zh-CN');
    assert.equal(resolveLocale('auto', 'zh-Hant-TW'), 'zh-CN');
    assert.equal(resolveLocale('auto', 'en-US'), 'en');
    assert.equal(resolveLocale('auto', 'ja-JP'), 'en');

    savePrefs({ language: 'zh-CN' });
    assert.equal(getPrefs().language, 'zh-CN');
    assert.equal(getStoredLanguagePref(), 'zh-CN');
    assert.equal(resolveLocale(getStoredLanguagePref(), 'en-US'), 'zh-CN');

    savePrefs({ language: 'en' });
    assert.equal(getPrefs().language, 'en');
    assert.equal(resolveLocale(getStoredLanguagePref(), 'zh-CN'), 'en');
  });

  it('archived 字段仅 true 时透传并在卡片状态微标中优先于超 1 年未更新', async () => {
    // 1. 索引构建器仅保留 archived: true，不写入 archived: false
    const tmpDir = fs.mkdtempSync(path.join(ROOT_DIR, '.tmp-archived-test-'));
    try {
      const fullPath = path.join(tmpDir, 'ios.json');
      await writeCatalogWithSplitNotes(fullPath, {
        version: 3,
        updatedAt: '2026-12-31T00:00:00.000Z',
        items: [
          { canonicalId: 'ios:a', name: 'ArchivedApp', archived: true, releaseNotes: 'notes' },
          { canonicalId: 'ios:b', name: 'ActiveApp', archived: false }
        ]
      });
      const indexJson = JSON.parse(fs.readFileSync(path.join(tmpDir, 'ios-index.json'), 'utf8'));
      assert.equal(indexJson.items[0].archived, true);
      assert.equal('archived' in indexJson.items[1], false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }

    // 2. fetchIosApps 仅在 item.archived === true 时透传
    clearDataMemoryCache();
    const prevFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          version: 3,
          updatedAt: '2026-12-31T00:00:00.000Z',
          items: [
            {
              canonicalId: 'ios:com.demo.archived',
              platform: 'ios',
              name: 'DemoArchived',
              summary: 'Demo',
              category: 'tool',
              featured: false,
              archived: true,
              channels: []
            },
            {
              canonicalId: 'ios:com.demo.active',
              platform: 'ios',
              name: 'DemoActive',
              summary: 'Demo',
              category: 'tool',
              featured: false,
              archived: false,
              channels: []
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    try {
      const res = await fetchIosApps(true);
      assert.equal(res.items[0].archived, true);
      assert.equal(res.items[1].archived, undefined);
    } finally {
      globalThis.fetch = prevFetch;
      clearDataMemoryCache();
    }

    // 3. 卡片状态微标优先展示「已归档 / Archived」，其次保留「超 1 年未更新 / Inactive >1y」
    const nowMs = Date.parse('2026-12-31T00:00:00Z');
    const oldDate = '2024-01-01T00:00:00Z';
    assert.deepEqual(
      getAppMaintenanceBadge({ archived: true }, oldDate, true, 'zh-CN', nowMs),
      { kind: 'archived', label: '已归档' }
    );
    assert.deepEqual(
      getAppMaintenanceBadge({ archived: true }, oldDate, false, 'en', nowMs),
      { kind: 'archived', label: 'Archived' }
    );
    assert.deepEqual(
      getAppMaintenanceBadge({ archived: undefined }, oldDate, true, 'zh-CN', nowMs),
      { kind: 'stale', label: '超 1 年未更新' }
    );
    assert.deepEqual(
      getAppMaintenanceBadge({ archived: undefined }, oldDate, true, 'en', nowMs),
      { kind: 'stale', label: 'Inactive >1y' }
    );
    assert.equal(
      getAppMaintenanceBadge({ archived: undefined }, '2026-12-01T00:00:00Z', true, 'zh-CN', nowMs),
      null
    );
  });

  it('旧域迁移横幅仅在非原生壳访问 polaris.finn199502.workers.dev 时触发，新域名与配置已切换至 polarishub.app', () => {
    assert.equal(PRIMARY_WEB_ORIGIN, 'https://polarishub.app');
    assert.equal(LEGACY_WEB_HOST, 'polaris.finn199502.workers.dev');
    assert.equal(shouldShowLegacyDomainBanner('polaris.finn199502.workers.dev', false), true);
    assert.equal(shouldShowLegacyDomainBanner('POLARIS.FINN199502.WORKERS.DEV', false), true);
    assert.equal(shouldShowLegacyDomainBanner('polaris.finn199502.workers.dev', true), false);
    assert.equal(shouldShowLegacyDomainBanner('polarishub.app', false), false);
    assert.equal(shouldShowLegacyDomainBanner('polarishub.app', true), false);
    assert.equal(shouldShowLegacyDomainBanner('localhost', false), false);

    const astroCfg = fs.readFileSync(path.join(ROOT_DIR, 'astro.config.mjs'), 'utf8');
    assert.ok(astroCfg.includes('https://polarishub.app'));
    assert.equal(astroCfg.includes('polaris.finn199502.workers.dev'), false);

    const siteJson = JSON.parse(
      fs.readFileSync(path.join(ROOT_DIR, 'public/data/config/site.json'), 'utf8')
    );
    assert.equal(siteJson.siteUrl, 'https://polarishub.app');

    const fundingYml = fs.readFileSync(path.join(ROOT_DIR, '.github/FUNDING.yml'), 'utf8');
    assert.equal(fundingYml.trim(), 'github: [capbeard]');
  });

  it('TeleStore 条目将 https://t.me/... 写在 repoUrl 时归入 telegramUrl 且不残留为 repoUrl', () => {
    const raw = {
      name: 'TeleStore Mock',
      apps: [
        {
          name: 'MockTGApp',
          bundleIdentifier: 'com.example.mocktg',
          version: '1.0.0',
          downloadURL: 'https://cdn.example.com/mocktg.ipa',
          repoUrl: 'https://t.me/mockchannel/1234'
        }
      ]
    };
    const res = parseCustomSourcePayload(raw, 'https://example.com/telestore.json', 'ios');
    assert.equal(res.ok, true);
    assert.equal(res.apps.length, 1);
    assert.equal(res.apps[0].telegramUrl, 'https://t.me/mockchannel/1234');
    assert.equal(res.apps[0].repoUrl, undefined);
  });

  it('GitHub 搜索对跨端仓库（如 itv）自动补充裸关键词检索，含 .ipa 置顶、仅 APK/无包折叠', async () => {
    // 1. 裸关键词构造与触发判定
    assert.equal(buildGitHubBareSearchQualifier('itv'), 'itv');
    assert.equal(buildGitHubBareSearchQualifier('听歌'), 'music');
    assert.equal(buildGitHubBareSearchQualifier('冷门词'), '"冷门词"');
    assert.equal(shouldSupplementBareGitHubSearch('itv', [], 'ios'), true);
    assert.equal(shouldSupplementBareGitHubSearch('itv ios', [], 'ios'), false);
    assert.equal(
      shouldSupplementBareGitHubSearch(
        'itv',
        [
          { id: 1, fullName: 'a/itv-fork', name: 'itv-fork', description: '', htmlUrl: 'https://github.com/a/itv-fork', stars: 10, updatedAt: '', topics: [], assetKind: 'ipa', isLowRelevance: false },
          { id: 2, fullName: 'b/itv-1', name: 'itv-1', description: '', htmlUrl: 'https://github.com/b/itv-1', stars: 9, updatedAt: '', topics: [], assetKind: 'none', isLowRelevance: false },
          { id: 3, fullName: 'c/itv-2', name: 'itv-2', description: '', htmlUrl: 'https://github.com/c/itv-2', stars: 8, updatedAt: '', topics: [], assetKind: 'none', isLowRelevance: false },
          { id: 4, fullName: 'd/itv-3', name: 'itv-3', description: '', htmlUrl: 'https://github.com/d/itv-3', stars: 7, updatedAt: '', topics: [], assetKind: 'none', isLowRelevance: false }
        ],
        'ios'
      ),
      true,
      'specific project query without exact-name .ipa match should trigger bare supplement'
    );
    assert.equal(
      shouldSupplementBareGitHubSearch(
        'itv',
        [
          { id: 1, fullName: 'crossdev/itv', name: 'itv', description: '', htmlUrl: 'https://github.com/crossdev/itv', stars: 500, updatedAt: '', topics: [], assetKind: 'ipa', isLowRelevance: false },
          { id: 2, fullName: 'b/itv-1', name: 'itv-1', description: '', htmlUrl: 'https://github.com/b/itv-1', stars: 9, updatedAt: '', topics: [], assetKind: 'none', isLowRelevance: false },
          { id: 3, fullName: 'c/itv-2', name: 'itv-2', description: '', htmlUrl: 'https://github.com/c/itv-2', stars: 8, updatedAt: '', topics: [], assetKind: 'none', isLowRelevance: false },
          { id: 4, fullName: 'd/itv-3', name: 'itv-3', description: '', htmlUrl: 'https://github.com/d/itv-3', stars: 7, updatedAt: '', topics: [], assetKind: 'none', isLowRelevance: false }
        ],
        'ios'
      ),
      false,
      'exact-name .ipa hit with >=4 non-noise results should skip extra bare request'
    );

    // 2. 端到端模拟：带平台限定词未命中 crossdev/itv，裸关键词搜索召回并通过 Release 探测置顶
    window.localStorage.removeItem('polaris:gh-search-cache:v6');
    const prevFetch = globalThis.fetch;
    const requestedUrls = [];
    globalThis.fetch = async (url) => {
      const u = String(url);
      requestedUrls.push(u);
      if (u.includes('/search/repositories?') && u.includes(encodeURIComponent('(ipa OR ios OR sideload)'))) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 101,
                full_name: 'demo/itv-ios-wrapper',
                name: 'itv-ios-wrapper',
                description: 'iOS wrapper without releases',
                html_url: 'https://github.com/demo/itv-ios-wrapper',
                stargazers_count: 15,
                updated_at: '2026-12-01T00:00:00Z',
                topics: ['ios']
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u.includes('/search/repositories?')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 101,
                full_name: 'demo/itv-ios-wrapper',
                name: 'itv-ios-wrapper',
                description: 'Duplicate from qualified search',
                html_url: 'https://github.com/demo/itv-ios-wrapper',
                stargazers_count: 15,
                updated_at: '2026-12-01T00:00:00Z',
                topics: ['ios']
              },
              {
                id: 202,
                full_name: 'crossdev/itv',
                name: 'itv',
                description: 'Cross-platform open-source TV player',
                html_url: 'https://github.com/crossdev/itv',
                stargazers_count: 1200,
                updated_at: '2026-12-20T00:00:00Z',
                topics: ['flutter', 'tv']
              },
              {
                id: 303,
                full_name: 'other/itv-tvbox',
                name: 'itv-tvbox',
                description: 'TV box player',
                html_url: 'https://github.com/other/itv-tvbox',
                stargazers_count: 800,
                updated_at: '2026-12-18T00:00:00Z',
                topics: ['tv']
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u.includes('/repos/crossdev/itv/releases/latest')) {
        return new Response(
          JSON.stringify({
            tag_name: 'v2.1.0',
            html_url: 'https://github.com/crossdev/itv/releases/tag/v2.1.0',
            published_at: '2026-12-20T00:00:00Z',
            assets: [
              {
                name: 'itv-2.1.0-ios.ipa',
                browser_download_url: 'https://github.com/crossdev/itv/releases/download/v2.1.0/itv-2.1.0-ios.ipa',
                size: 12345678
              },
              {
                name: 'itv-2.1.0-android.apk',
                browser_download_url: 'https://github.com/crossdev/itv/releases/download/v2.1.0/itv-2.1.0-android.apk',
                size: 23456789
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u.includes('/repos/other/itv-tvbox/releases/latest')) {
        return new Response(
          JSON.stringify({
            tag_name: 'v1.0.0',
            html_url: 'https://github.com/other/itv-tvbox/releases/tag/v1.0.0',
            published_at: '2026-12-18T00:00:00Z',
            assets: [
              {
                name: 'itv-tvbox.apk',
                browser_download_url: 'https://github.com/other/itv-tvbox/releases/download/v1.0.0/itv-tvbox.apk',
                size: 9999999
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('', { status: 404 });
    };
    try {
      const res = await searchGitHubRepos('itv', 'ios');
      assert.equal(res.ok, true);
      if (res.ok) {
        assert.equal(res.items.length, 3, 'duplicate repo across qualified & bare searches must be deduped');
        assert.equal(res.items[0].fullName, 'crossdev/itv', 'cross-platform .ipa repo must be pinned to #1');
        assert.equal(res.items[0].assetKind, 'ipa');
        assert.equal(res.items[0].hasIpa, true);
        assert.equal(res.items[0].isLowRelevance, false);

        const apkOnlyHit = res.items.find((h) => h.fullName === 'other/itv-tvbox');
        assert.ok(apkOnlyHit);
        assert.equal(apkOnlyHit.isLowRelevance, true);
        assert.equal(getGitHubHitAuxBadge(apkOnlyHit, 'ios', 'zh-CN'), '仅 APK');
        assert.equal(getGitHubHitAuxBadge(apkOnlyHit, 'ios', 'en'), 'APK only');
      }
      assert.equal(
        requestedUrls.filter((u) => u.includes('/search/repositories?')).length,
        2,
        'should perform exactly 1 qualified + 1 bare search request'
      );
    } finally {
      globalThis.fetch = prevFetch;
      window.localStorage.removeItem('polaris:gh-search-cache:v6');
    }
  });

  it('老用户 platform: android 偏好、Gist 同步与备份导入静默平滑回退至 ios，SW 不再预缓存 android-index.json', () => {
    // 1. 本地 localStorage 历史存有 platform: 'android'
    window.localStorage.setItem(
      STORAGE_KEYS.prefs,
      JSON.stringify({ platform: 'android', theme: 'light', language: 'en' })
    );
    const loaded = getPrefs();
    assert.equal(loaded.platform, 'ios');
    assert.equal(loaded.theme, 'light');
    assert.equal(loaded.language, 'en');

    // 2. savePrefs 强制锁定 ios
    const saved = savePrefs({ platform: 'android' });
    assert.equal(saved.platform, 'ios');
    assert.equal(getPrefs().platform, 'ios');

    // 3. 导入旧版包含 platform: 'android' 的 JSON 备份静默平滑回退为 ios
    const imp = importBackupJson(
      JSON.stringify({
        version: 4,
        prefs: { platform: 'android', theme: 'dark', language: 'zh-CN' },
        favorites: [],
        customSources: []
      })
    );
    assert.equal(imp.ok, true);
    assert.equal(getPrefs().platform, 'ios');
    assert.equal(getPrefs().theme, 'dark');

    // 4. Gist 云同步清洗与合并同样强制回退为 ios
    assert.equal(sanitizeSyncPrefs({ platform: 'android', theme: 'light' }).platform, 'ios');
    assert.equal(
      mergeUserPrefs({ platform: 'android' }, { platform: 'android', theme: 'light' }).platform,
      'ios'
    );

    // 5. public/sw.js 不再预缓存已删除的 android-index.json 且缓存版本已递增
    const swSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
    assert.equal(swSrc.includes('android-index.json'), false);
    assert.ok(swSrc.includes("CACHE_NAME = 'polaris-cache-v4'"));
  });

  it('P0：eso (2022-03-04) 与 archived 仓库在开源库与全局搜索卡片中均正确输出中英文维护状态微标', () => {
    const nowMs = Date.parse('2026-12-31T00:00:00Z');
    // 1. 兼容 YYYY-MM-DD 与完整 ISO 字符串
    assert.deepEqual(
      getAppMaintenanceBadge({ archived: undefined }, '2022-03-04', true, 'zh-CN', nowMs),
      { kind: 'stale', label: '超 1 年未更新' }
    );
    assert.deepEqual(
      getAppMaintenanceBadge({ archived: undefined }, '2022-03-04T11:39:33Z', true, 'en', nowMs),
      { kind: 'stale', label: 'Inactive >1y' }
    );
    // 2. archived 优先级高于超 1 年未更新
    assert.deepEqual(
      getAppMaintenanceBadge({ archived: true }, '2022-03-04', true, 'zh-CN', nowMs),
      { kind: 'archived', label: '已归档' }
    );
    assert.deepEqual(
      getAppMaintenanceBadge({ archived: true }, '2022-03-04', true, 'en', nowMs),
      { kind: 'archived', label: 'Archived' }
    );
    // 3. 验证 ios-index.json 中 eso 保留发布日期，且 AppCard 不再以 showDownloadedBanner 门控停更微标
    const indexData = JSON.parse(
      fs.readFileSync(path.join(ROOT_DIR, 'public/data/apps/ios-index.json'), 'utf8')
    );
    const eso = indexData.items.find((x) => x.name === 'eso');
    assert.ok(eso);
    assert.equal(eso.versionDate, '2022-03-04T11:39:33Z');
    const cardSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/components/apps/AppCard.tsx'), 'utf8');
    assert.match(cardSrc, /getAppMaintenanceBadge\(\s*app,\s*releaseDateSource,\s*showStaleWarning,\s*locale\s*\)/);
  });

  it('P1：本地 3 字母短词防跨词误命中（itv 命中 iTV / MyITV，不误命中 GitVault）', () => {
    const qItv = expandQuerySynonyms('itv');
    assert.equal(
      scoreLocalAppMatch(
        { name: 'GitVault', author: 'example', bundleId: 'com.example.gitvault', summary: 'GitVault client' },
        qItv
      ),
      0
    );
    assert.equal(scoreLocalAppMatch({ name: 'iTV' }, qItv), 1000);
    assert.equal(scoreLocalAppMatch({ name: 'iTV Pro' }, qItv), 800);
    assert.equal(scoreLocalAppMatch({ name: 'My iTV' }, qItv), 600);
    assert.equal(scoreLocalAppMatch({ name: 'MyITV' }, qItv), 600);
    assert.equal(scoreLocalAppMatch({ name: 'Player', bundleId: 'com.itv.player' }, qItv), 450);
  });

  it('P1：GitHub 直搜探测确认无 .ipa 的桌面端/无资产仓库（hakuneko/kcc 等）统一折叠到底部非安装包区', async () => {
    assert.equal(
      isGitHubHitFolded({ isLowRelevance: false, inspected: true, hasIpa: false, hasApk: false }, 'ios'),
      true
    );
    assert.equal(
      isGitHubHitFolded({ isLowRelevance: false, inspected: true, hasIpa: true, hasApk: false }, 'ios'),
      false
    );
    assert.equal(
      isGitHubHitFolded({ isLowRelevance: false, inspected: false, hasIpa: false, hasApk: false }, 'ios'),
      false
    );

    const prevFetch = globalThis.fetch;
    window.localStorage.removeItem('polaris:gh-search-cache:v6');
    globalThis.fetch = async (input) => {
      const url = String(input);
      if (url.includes('/search/repositories')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: [
              {
                id: 901,
                full_name: 'manga-download/hakuneko',
                name: 'hakuneko',
                description: 'Manga & Anime Downloader for Linux, Windows & macOS',
                html_url: 'https://github.com/manga-download/hakuneko',
                stargazers_count: 5200,
                updated_at: '2026-12-01T00:00:00Z',
                topics: ['manga']
              },
              {
                id: 902,
                full_name: 'ciromattia/kcc',
                name: 'kcc',
                description: 'Kindle Comic Converter',
                html_url: 'https://github.com/ciromattia/kcc',
                stargazers_count: 3400,
                updated_at: '2026-12-01T00:00:00Z',
                topics: ['manga']
              },
              {
                id: 903,
                full_name: 'Aidoku/Aidoku',
                name: 'Aidoku',
                description: 'Free and open source manga reader for iOS',
                html_url: 'https://github.com/Aidoku/Aidoku',
                stargazers_count: 2800,
                updated_at: '2026-12-01T00:00:00Z',
                topics: ['ios', 'manga']
              }
            ]
          })
        };
      }
      if (url.includes('/repos/manga-download/hakuneko/releases/latest')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            tag_name: 'v6.1.7',
            html_url: 'https://github.com/manga-download/hakuneko/releases/tag/v6.1.7',
            assets: [{ name: 'hakuneko-desktop.exe', browser_download_url: 'https://example.com/hakuneko.exe', size: 1000 }]
          })
        };
      }
      if (url.includes('/repos/ciromattia/kcc/releases/latest')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            tag_name: 'v7.0.0',
            html_url: 'https://github.com/ciromattia/kcc/releases/tag/v7.0.0',
            assets: [{ name: 'kcc-macos.dmg', browser_download_url: 'https://example.com/kcc.dmg', size: 1000 }]
          })
        };
      }
      if (url.includes('/repos/Aidoku/Aidoku/releases/latest')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            tag_name: 'v0.6.10',
            html_url: 'https://github.com/Aidoku/Aidoku/releases/tag/v0.6.10',
            assets: [{ name: 'Aidoku.ipa', browser_download_url: 'https://example.com/Aidoku.ipa', size: 5000 }]
          })
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };

    try {
      const res = await searchGitHubRepos('漫画', 'ios');
      assert.equal(res.ok, true);
      if (res.ok) {
        const aidoku = res.items.find((x) => x.fullName === 'Aidoku/Aidoku');
        const hakuneko = res.items.find((x) => x.fullName === 'manga-download/hakuneko');
        const kcc = res.items.find((x) => x.fullName === 'ciromattia/kcc');
        assert.ok(aidoku && hakuneko && kcc);
        assert.equal(aidoku.isLowRelevance, false);
        assert.equal(isGitHubHitFolded(aidoku, 'ios'), false);
        assert.equal(hakuneko.isLowRelevance, true);
        assert.equal(isGitHubHitFolded(hakuneko, 'ios'), true);
        assert.equal(getGitHubHitAuxBadge(hakuneko, 'ios', 'zh-CN'), '非安装包');
        assert.equal(kcc.isLowRelevance, true);
        assert.equal(isGitHubHitFolded(kcc, 'ios'), true);
        assert.equal(getGitHubHitAuxBadge(kcc, 'ios', 'en'), 'No package');
      }
    } finally {
      globalThis.fetch = prevFetch;
      window.localStorage.removeItem('polaris:gh-search-cache:v6');
    }
  });
});

describe('离线/网络异常提示条误弹收敛（静默重试、后台抑制与恢复自动隐藏）', () => {
  beforeEach(() => {
    clearDataMemoryCache();
    reportNetworkOnline();
    delete globalThis.document;
  });

  it('准确识别瞬时网络抖动/取消错误，排除明确 HTTP 状态码与离线状态', () => {
    assert.equal(isTransientNetworkError(new DOMException('Aborted', 'AbortError'), false), true);
    assert.equal(isTransientNetworkError(new TypeError('Load failed'), false), true);
    assert.equal(
      isTransientNetworkError(new Error('The network connection was lost. (NSURLErrorDomain -1005)'), false),
      true
    );
    assert.equal(isTransientNetworkError(new Error('The request timed out'), false), true);
    assert.equal(isTransientNetworkError(new Error('数据请求失败（HTTP 503）'), false), false);
    assert.equal(isTransientNetworkError(new Error('HTTP 404'), false), false);
    assert.equal(isTransientNetworkError(new TypeError('Failed to fetch'), true), false);

    assert.equal(isDocumentHidden({ hidden: true, visibilityState: 'hidden' }), true);
    assert.equal(isDocumentHidden({ hidden: false, visibilityState: 'hidden' }), true);
    assert.equal(isDocumentHidden({ hidden: false, visibilityState: 'visible' }), false);
    assert.equal(isDocumentHidden(null), false);
  });

  it('document.hidden 切后台期间失败不触发警告条，前台失败后拉取成功自动隐藏', async () => {
    const origFetch = globalThis.fetch;
    const key = 'apps/test-offline-banner.json';
    await saveCachedJson(key, { version: 3, updatedAt: '2026-12-31T12:55:00Z', items: [{ id: 1 }] });

    let events = [];
    const onState = (e) => events.push(e.detail);
    window.addEventListener(NETWORK_STATE_EVENT, onState);

    try {
      // 1) 切后台期间请求被系统取消 -> 回退缓存但不弹警告条
      globalThis.document = { hidden: true, visibilityState: 'hidden' };
      globalThis.fetch = async () => {
        throw new DOMException('Cancelled', 'AbortError');
      };
      const bgData = await fetchJsonWithTimeout(key, { retryDelayMs: 0 });
      assert.deepEqual(bgData.items, [{ id: 1 }]);
      assert.equal(getOfflineBannerState().isUsingCache, false);
      assert.equal(events.length, 0);

      // 2) 切回前台，首次 AbortError 瞬时失败、静默重试第 2 次成功 -> 不弹警告条
      globalThis.document = { hidden: false, visibilityState: 'visible' };
      let attempt = 0;
      globalThis.fetch = async () => {
        attempt += 1;
        if (attempt === 1) {
          throw new DOMException('Aborted on wake', 'AbortError');
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ version: 3, updatedAt: '2026-12-31T13:00:00Z', items: [{ id: 2 }] })
        };
      };
      const retriedData = await fetchJsonWithTimeout(key, { bypassCache: true, retryDelayMs: 0 });
      assert.equal(attempt, 2);
      assert.deepEqual(retriedData.items, [{ id: 2 }]);
      assert.equal(getOfflineBannerState().isUsingCache, false);

      // 3) 连续 2 次均失败 -> 回退缓存并触发 network-error 提示条，且不锁死短时内存缓存
      clearDataMemoryCache();
      let failCount = 0;
      globalThis.fetch = async () => {
        failCount += 1;
        throw new TypeError('Load failed');
      };
      const fallbackData = await fetchJsonWithTimeout(key, { retryDelayMs: 0 });
      assert.equal(failCount, 2);
      assert.deepEqual(fallbackData.items, [{ id: 2 }]);
      assert.equal(getOfflineBannerState().isUsingCache, true);
      assert.equal(getOfflineBannerState().reason, 'network-error');

      // 4) 后续任意一次拉取成功 -> 立即自动隐藏提示条（不因内存缓存卡死）
      globalThis.fetch = async () => ({
        ok: true,
        status: 200,
        json: async () => ({ version: 3, updatedAt: '2026-12-31T13:05:00Z', items: [{ id: 3 }] })
      });
      const recoveredData = await fetchJsonWithTimeout(key, { retryDelayMs: 0 });
      assert.deepEqual(recoveredData.items, [{ id: 3 }]);
      assert.equal(getOfflineBannerState().isUsingCache, false);
      assert.equal(getOfflineBannerState().reason, null);
    } finally {
      window.removeEventListener(NETWORK_STATE_EVENT, onState);
      globalThis.fetch = origFetch;
      delete globalThis.document;
      reportNetworkOnline();
      clearDataMemoryCache();
    }
  });

  it('reportOfflineCacheHit 在后台态直接抑制，前台态正常上报并可被 reportNetworkOnline 清空', () => {
    globalThis.document = { hidden: true, visibilityState: 'hidden' };
    reportOfflineCacheHit('2026-12-31T12:55:00Z', 'network-error');
    assert.equal(getOfflineBannerState().isUsingCache, false);

    globalThis.document = { hidden: false, visibilityState: 'visible' };
    reportOfflineCacheHit('2026-12-31T12:55:00Z', 'network-error');
    assert.equal(getOfflineBannerState().isUsingCache, true);
    assert.equal(getOfflineBannerState().reason, 'network-error');

    reportNetworkOnline();
    assert.equal(getOfflineBannerState().isUsingCache, false);
    assert.equal(getOfflineBannerState().cachedAt, null);
  });
});

describe('v0.8.0 Batch 1 审计修复回归测试', () => {
  beforeEach(() => {
    memLocal.clear();
    memSession.clear();
  });

  it('[P0-1] AppsHub hydrated effect 不递增 ghReqIdRef 也不清空 ghState，避免打断冷启动 importRepo', () => {
    const src = fs.readFileSync(path.join(SRC_DIR, 'components/AppsHub.tsx'), 'utf8');
    const hydratedEffect = src.match(
      /useEffect\(\(\)\s*=>\s*\{\s*if\s*\(!hydrated\)\s*return;([\s\S]*?)\},\s*\[hydrated,\s*loadData\]\);/
    );
    assert.ok(hydratedEffect, '应存在 hydrated loadData effect');
    assert.equal(hydratedEffect[1].includes('ghReqIdRef'), false);
    assert.equal(hydratedEffect[1].includes('setGhState(null)'), false);
    assert.equal(hydratedEffect[1].includes('loadData(false)'), true);
  });

  it('[P1-1] .tipa 直链在 AltStore/Polaris 源解析与组件正则中均按 ipa 处理并保留 .tipa 文件名', () => {
    const altPayload = {
      name: 'Troll Repo',
      apps: [
        {
          name: 'TrollFools',
          bundleIdentifier: 'wiki.qaq.TrollFools',
          version: '2.5',
          downloadURL: 'https://example.com/releases/TrollFools_2.5.tipa?dl=1'
        }
      ]
    };
    const altParsed = parseCustomSourcePayload(altPayload, 'https://example.com/repo.json', 'ios');
    assert.equal(altParsed.ok, true);
    assert.equal(altParsed.apps.length, 1);
    assert.equal(altParsed.apps[0].channels[0].action, 'ipa');

    const polarisPayload = {
      version: 3,
      items: [
        {
          name: 'TrollRecorder',
          channels: [
            {
              url: 'https://example.com/TrollRecorder.tipa#asset',
              version: '1.9.0'
            }
          ]
        }
      ]
    };
    const polarisParsed = parseCustomSourcePayload(
      polarisPayload,
      'https://example.com/polaris.json',
      'ios'
    );
    assert.equal(polarisParsed.ok, true);
    assert.equal(polarisParsed.apps.length, 1);
    assert.equal(polarisParsed.apps[0].channels[0].action, 'ipa');

    for (const rel of [
      'components/apps/AppCard.tsx',
      'components/apps/UpdatableAppRow.tsx',
      'components/FavoritesPanel.tsx',
      'components/GlobalSearchModal.tsx'
    ]) {
      const content = fs.readFileSync(path.join(SRC_DIR, rel), 'utf8');
      assert.ok(
        content.includes('/\\.t?ipa(?:$|\\?|#)/i'),
        `${rel} 应使用 /\\.t?ipa(?:$|\\?|#)/i 匹配 .ipa 与 .tipa`
      );
    }

    const appCardSrc = fs.readFileSync(path.join(SRC_DIR, 'components/apps/AppCard.tsx'), 'utf8');
    assert.ok(
      appCardSrc.includes("lower.endsWith('.ipa') || lower.endsWith('.tipa')"),
      'extractFileNameFromUrl 应兼容保留 .tipa 后缀'
    );
  });

  it('[P1-13] sync-ios 在 evaluateCatalogRadar 前清理旧 starsDelta7d/radarBadge，解除 7 日增速冻结', () => {
    const syncSrc = fs.readFileSync(path.join(ROOT_DIR, 'scripts/pipeline/sync-ios.mjs'), 'utf8');
    const clearIdx = syncSrc.indexOf('delete item.starsDelta7d;');
    const evalIdx = syncSrc.indexOf('evaluateCatalogRadar(finalItems');
    assert.ok(clearIdx > 0 && evalIdx > 0 && clearIdx < evalIdx, '清理旧字段必须在 evaluateCatalogRadar 之前');

    const history = {
      schemaVersion: 1,
      days: {
        '2026-12-24': { 'ios:app-a': 100, 'ios:app-b': 500 }
      }
    };
    const items = [
      {
        canonicalId: 'ios:app-a',
        stars: 260,
        starsDelta7d: 5,
        radarBadge: 'rising',
        versionDate: '2026-12-30T00:00:00Z'
      },
      {
        canonicalId: 'ios:app-b',
        stars: 502,
        starsDelta7d: 99,
        radarBadge: 'rising',
        versionDate: '2026-12-30T00:00:00Z'
      }
    ];
    for (const item of items) {
      delete item.starsDelta7d;
      delete item.radarBadge;
    }
    const metrics = evaluateCatalogRadar(items, {
      now: '2026-12-31T00:00:00Z',
      dateKey: '2026-12-31',
      history
    });
    assert.equal(metrics[0].starsDelta7d, 160);
    assert.equal(metrics[0].radarBadge, 'rising');
    assert.equal(metrics[1].starsDelta7d, 2);
    assert.equal(metrics[1].radarBadge, undefined);
  });

  it('[P1-4] GlobalSearchModal 仅在 iosRes.items.length > 0 时将 catalogLoaded 置为 true', () => {
    const src = fs.readFileSync(path.join(SRC_DIR, 'components/GlobalSearchModal.tsx'), 'utf8');
    assert.ok(
      /if\s*\(iosRes\s*&&\s*iosRes\.items\.length\s*>\s*0\)\s*\{\s*setCatalogLoaded\(true\);/.test(src),
      'GlobalSearchModal 应在目录非空时才标记 catalogLoaded'
    );
  });

  it('[P1-6] ensureAutoMirrorSpeedtest 离线或后台态跳过测速，且全败时不写入 30 分钟长缓存', async () => {
    const origFetch = globalThis.fetch;
    const origDoc = globalThis.document;
    const origNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const setMockNavigator = (onLine) => {
      Object.defineProperty(globalThis, 'navigator', {
        value: { onLine },
        configurable: true,
        writable: true
      });
    };

    const makeMockDoc = (hidden) => ({
      hidden,
      visibilityState: hidden ? 'hidden' : 'visible',
      documentElement: { setAttribute: () => {}, style: {} },
      querySelector: () => null
    });
    globalThis.document = makeMockDoc(false);

    const config = {
      mirrors: [
        { id: 'm1', name: 'M1', prefix: 'https://m1.example.com/' },
        { id: 'm2', name: 'M2', prefix: 'https://m2.example.com/' }
      ]
    };
    savePrefs({
      mirror: {
        enabled: true,
        mode: 'auto',
        activeMirrorId: 'm1',
        customPrefix: ''
      }
    });

    try {
      let fetchCalls = 0;
      globalThis.fetch = async () => {
        fetchCalls += 1;
        throw new TypeError('network down');
      };

      // 1) 离线时直接跳过
      setMockNavigator(false);
      globalThis.document = makeMockDoc(false);
      const offlineRes = await ensureAutoMirrorSpeedtest(config, true);
      assert.equal(offlineRes, null);
      assert.equal(fetchCalls, 0);

      // 2) document.hidden 时直接跳过
      setMockNavigator(true);
      globalThis.document = makeMockDoc(true);
      const hiddenRes = await ensureAutoMirrorSpeedtest(config, true);
      assert.equal(hiddenRes, null);
      assert.equal(fetchCalls, 0);

      // 3) 在线且前台全败：设置运行时回退，但不写入 30 分钟 sessionStorage 缓存
      globalThis.document = makeMockDoc(false);
      const failedReport = await ensureAutoMirrorSpeedtest(config, true);
      assert.ok(failedReport);
      assert.equal(failedReport.fastestId, null);
      assert.equal(isMirrorRuntimeFallbackDirect(), true);
      assert.equal(memSession.getItem('polaris:mirror-bench:v1'), null);
      assert.equal(getCachedMirrorBenchmark().fresh, false);

      // 4) 网络恢复后可立即重试成功并写入缓存
      globalThis.fetch = async () => ({
        ok: true,
        status: 200,
        text: async () => '{"appVersion":"0.8.0"}'
      });
      const recovered = await ensureAutoMirrorSpeedtest(config, false);
      assert.ok(recovered?.fastestId);
      assert.equal(isMirrorRuntimeFallbackDirect(), false);
      assert.equal(getCachedMirrorBenchmark().fresh, true);
    } finally {
      globalThis.fetch = origFetch;
      if (origDoc === undefined) delete globalThis.document;
      else globalThis.document = origDoc;
      if (origNavDesc) Object.defineProperty(globalThis, 'navigator', origNavDesc);
      else delete globalThis.navigator;
    }
  });

  it('[P1-12] 消费端过滤非 iOS 自定义源，且保留 android: 前缀避免给旧安卓收藏误叠 iOS .ipa 更新', () => {
    const legacyAndroidApp = {
      canonicalId: 'android:gh:org/cross-app',
      platform: 'android',
      name: 'CrossApp',
      latestVersion: '1.0.0',
      summary: 'legacy android favorite',
      category: 'tool',
      featured: false,
      isOfficial: true,
      channels: [
        {
          kind: 'official',
          action: 'page',
          label: 'GitHub',
          url: 'https://github.com/org/cross-app/releases/tag/v1.0.0',
          version: '1.0.0',
          lastCheckedAt: '2026-12-01T00:00:00Z',
          status: 'ok'
        }
      ]
    };
    const iosOnlyLive = {
      repoKey: 'org/cross-app',
      latestVersion: '2.0.0',
      ipaUrl: 'https://github.com/org/cross-app/releases/download/v2.0.0/CrossApp.ipa',
      releaseUrl: 'https://github.com/org/cross-app/releases/tag/v2.0.0',
      checkedAt: Date.now()
    };
    const overlaid = overlayLiveReleaseOnApp(legacyAndroidApp, iosOnlyLive);
    assert.equal(overlaid.latestVersion, '1.0.0');
    assert.equal(overlaid.channels[0].url, 'https://github.com/org/cross-app/releases/tag/v1.0.0');

    for (const rel of [
      'components/AppsHub.tsx',
      'components/FavoritesPanel.tsx',
      'components/GlobalSearchModal.tsx'
    ]) {
      const content = fs.readFileSync(path.join(SRC_DIR, rel), 'utf8');
      assert.ok(
        content.includes("getCustomSources().filter((s) => (s.platform || 'ios') === 'ios')"),
        `${rel} 应过滤非 ios 自定义源`
      );
    }

    for (const rel of ['components/FavoritesPanel.tsx', 'components/GlobalSearchModal.tsx']) {
      const content = fs.readFileSync(path.join(SRC_DIR, rel), 'utf8');
      assert.ok(
        content.includes("fav.canonicalId.startsWith('android:') ? 'android' : 'ios'"),
        `${rel} 应保留 android: 平台前缀判定`
      );
    }

    const layoutSrc = fs.readFileSync(path.join(SRC_DIR, 'layouts/AppLayout.astro'), 'utf8');
    assert.ok(
      layoutSrc.includes("fav.canonicalId.startsWith('android:')") &&
        layoutSrc.includes('isLegacyAndroidFav ? liveEntry.apkUrl : liveEntry.ipaUrl'),
      'AppLayout.astro 角标计算应区分旧 android: 收藏与 iOS 收藏'
    );
  });

  it('SEO 域名忽略遗留 *.workers.dev 环境变量，且新访客无 localStorage 时默认落在开源库（trending）', () => {
    const astroCfg = fs.readFileSync(path.join(ROOT_DIR, 'astro.config.mjs'), 'utf8');
    assert.ok(astroCfg.includes('https://polarishub.app'));
    assert.ok(astroCfg.includes('workers\\.dev'));

    const prevTab = window.localStorage.getItem(STORAGE_KEYS.appsTab);
    const prevSources = window.localStorage.getItem(STORAGE_KEYS.customSources);
    try {
      window.localStorage.removeItem(STORAGE_KEYS.appsTab);
      window.localStorage.removeItem(STORAGE_KEYS.customSources);
      assert.equal(getSavedAppsTab('ios'), 'trending');

      // Existing user with saved 'sources' preference and an iOS source stays on 'sources'
      window.localStorage.setItem(
        STORAGE_KEYS.customSources,
        JSON.stringify([
          {
            id: 'src-test-1',
            name: 'Test Source',
            url: 'https://example.com/source.json',
            platform: 'ios',
            kind: 'altsource',
            addedAt: '2027-01-01T00:00:00.000Z'
          }
        ])
      );
      setSavedAppsTab('sources');
      assert.equal(getSavedAppsTab('ios'), 'sources');

      setSavedAppsTab('trending');
      assert.equal(getSavedAppsTab('ios'), 'trending');
    } finally {
      if (prevTab === null) window.localStorage.removeItem(STORAGE_KEYS.appsTab);
      else window.localStorage.setItem(STORAGE_KEYS.appsTab, prevTab);
      if (prevSources === null) window.localStorage.removeItem(STORAGE_KEYS.customSources);
      else window.localStorage.setItem(STORAGE_KEYS.customSources, prevSources);
    }
  });
});

describe('外部软件源内存主层缓存、IndexedDB 持久化与旧缓存迁移', () => {
  function createMockIndexedDB(initialRecords = []) {
    const storeMap = new Map();
    for (const rec of initialRecords) {
      storeMap.set(rec.sourceId, structuredClone(rec));
    }
    const makeReq = (value) => {
      const req = { result: value, onsuccess: null, onerror: null };
      queueMicrotask(() => req.onsuccess?.({ target: req }));
      return req;
    };
    const db = {
      objectStoreNames: { contains: () => true },
      createObjectStore: () => ({}),
      close: () => {},
      onversionchange: null,
      transaction: () => {
        const tx = {
          oncomplete: null,
          onerror: null,
          onabort: null,
          objectStore: () => ({
            getAll: () => makeReq(Array.from(storeMap.values()).map((v) => structuredClone(v))),
            getAllKeys: () => makeReq(Array.from(storeMap.keys())),
            put: (record) => {
              storeMap.set(record.sourceId, structuredClone(record));
              return makeReq(record.sourceId);
            },
            delete: (key) => {
              storeMap.delete(key);
              return makeReq(undefined);
            },
            clear: () => {
              storeMap.clear();
              return makeReq(undefined);
            }
          })
        };
        queueMicrotask(() => {
          queueMicrotask(() => tx.oncomplete?.({ target: tx }));
        });
        return tx;
      }
    };
    const factory = {
      open: () => {
        const req = {
          result: db,
          onupgradeneeded: null,
          onsuccess: null,
          onerror: null,
          onblocked: null
        };
        queueMicrotask(() => {
          req.onupgradeneeded?.({ target: req });
          req.onsuccess?.({ target: req });
        });
        return req;
      }
    };
    return { factory, storeMap };
  }

  function makeDummyApp(id, name, noteLen = 0) {
    return {
      canonicalId: id,
      platform: 'ios',
      name,
      summary: `${name} summary`,
      category: 'tool',
      featured: false,
      latestVersion: '1.0.0',
      ...(noteLen > 0 ? { releaseNotes: 'x'.repeat(noteLen) } : {}),
      channels: []
    };
  }

  it('内存主层支持多大型源并存不互相驱逐，不写入 localStorage 且派发更新事件', () => {
    let eventCount = 0;
    const onUpdated = () => {
      eventCount += 1;
    };
    window.addEventListener(CUSTOM_SOURCE_CACHE_UPDATED_EVENT, onUpdated);

    const origSetItem = memLocal.setItem;
    memLocal.setItem = () => {
      throw new Error('QuotaExceededError');
    };
    try {
      const largeAppsA = Array.from({ length: 120 }, (_, i) =>
        makeDummyApp(`ios:com.alpha.app${i}`, `AlphaApp${i}`, 4000)
      );
      const largeAppsB = Array.from({ length: 120 }, (_, i) =>
        makeDummyApp(`ios:com.beta.app${i}`, `BetaApp${i}`, 4000)
      );

      saveCustomSourceCacheEntry('src-alpha', {
        sourceName: 'Alpha Mega Source',
        apps: largeAppsA,
        lastRefreshedAt: 1700000001000,
        lastStatus: 'ok'
      });
      saveCustomSourceCacheEntry('src-beta', {
        sourceName: 'Beta Mega Source',
        apps: largeAppsB,
        lastRefreshedAt: 1700000002000,
        lastStatus: 'ok'
      });

      const cache = readCustomSourceCache();
      assert.equal(Object.keys(cache).length, 2);
      assert.equal(cache['src-alpha'].apps.length, 120);
      assert.equal(cache['src-beta'].apps.length, 120);
      assert.equal(eventCount, 2);
      assert.equal(memLocal.getItem('polaris:custom-source-cache:v1'), null);

      const appMap = buildCustomSourceAppMap(new Set(['src-alpha', 'src-beta']));
      assert.equal(Object.keys(appMap).length, 240);
      assert.equal(appMap['ios:com.alpha.app0'].name, 'AlphaApp0');
      assert.equal(appMap['ios:com.beta.app119'].name, 'BetaApp119');
    } finally {
      memLocal.setItem = origSetItem;
      window.removeEventListener(CUSTOM_SOURCE_CACHE_UPDATED_EVENT, onUpdated);
    }
  });

  it('removeCustomSourceCacheEntry 与 pruneCustomSourceCache 精准清理内存并触发事件', () => {
    let eventCount = 0;
    const onUpdated = () => {
      eventCount += 1;
    };
    window.addEventListener(CUSTOM_SOURCE_CACHE_UPDATED_EVENT, onUpdated);
    try {
      saveCustomSourceCacheEntry('src-1', {
        sourceName: 'S1',
        apps: [makeDummyApp('ios:com.s1.a', 'S1A')],
        lastRefreshedAt: 1700000001000
      });
      saveCustomSourceCacheEntry('src-2', {
        sourceName: 'S2',
        apps: [makeDummyApp('ios:com.s2.a', 'S2A')],
        lastRefreshedAt: 1700000002000
      });
      saveCustomSourceCacheEntry('src-3', {
        sourceName: 'S3',
        apps: [makeDummyApp('ios:com.s3.a', 'S3A')],
        lastRefreshedAt: 1700000003000
      });
      assert.equal(eventCount, 3);

      removeCustomSourceCacheEntry('src-2');
      assert.equal(readCustomSourceCache()['src-2'], undefined);
      assert.equal(Object.keys(readCustomSourceCache()).length, 2);
      assert.equal(eventCount, 4);

      // Removing a non-existent entry does not emit redundant event
      removeCustomSourceCacheEntry('src-missing');
      assert.equal(eventCount, 4);

      pruneCustomSourceCache(new Set(['src-1']));
      assert.deepEqual(Object.keys(readCustomSourceCache()), ['src-1']);
      assert.equal(eventCount, 5);

      pruneCustomSourceCache(new Set());
      assert.equal(Object.keys(readCustomSourceCache()).length, 0);
      assert.equal(eventCount, 6);
    } finally {
      window.removeEventListener(CUSTOM_SOURCE_CACHE_UPDATED_EVENT, onUpdated);
    }
  });

  it('hydrateCustomSourceCache 一次性迁移旧 localStorage 缓存至 IndexedDB、移除旧键且支持冷启动恢复', async () => {
    const { factory, storeMap } = createMockIndexedDB();
    const prevIdb = window.indexedDB;
    window.indexedDB = factory;

    let eventCount = 0;
    const onUpdated = () => {
      eventCount += 1;
    };
    window.addEventListener(CUSTOM_SOURCE_CACHE_UPDATED_EVENT, onUpdated);

    try {
      memLocal.setItem(
        'polaris:custom-source-cache:v1',
        JSON.stringify({
          'src-legacy': {
            sourceName: 'Legacy Source',
            apps: [makeDummyApp('ios:com.legacy.app', 'LegacyApp')],
            lastRefreshedAt: 1700000010000,
            lastStatus: 'ok'
          }
        })
      );

      const first = await hydrateCustomSourceCache();
      assert.ok(first['src-legacy']);
      assert.equal(first['src-legacy'].apps[0].name, 'LegacyApp');
      assert.equal(memLocal.getItem('polaris:custom-source-cache:v1'), null);
      assert.ok(storeMap.has('src-legacy'));
      assert.equal(eventCount, 1);

      // Idempotent second call does not re-emit
      const second = await hydrateCustomSourceCache();
      assert.equal(second['src-legacy'].apps.length, 1);
      assert.equal(eventCount, 1);

      // Simulate cold start: wipe memory cache, recover from IndexedDB
      resetCustomSourceCacheForTesting();
      assert.equal(Object.keys(readCustomSourceCache()).length, 0);

      const recovered = await hydrateCustomSourceCache();
      assert.ok(recovered['src-legacy']);
      assert.equal(recovered['src-legacy'].sourceName, 'Legacy Source');
      assert.equal(readCustomSourceCache()['src-legacy'].apps[0].canonicalId, 'ios:com.legacy.app');
      assert.equal(eventCount, 2);
    } finally {
      window.indexedDB = prevIdb;
      window.removeEventListener(CUSTOM_SOURCE_CACHE_UPDATED_EVENT, onUpdated);
    }
  });

  it('IndexedDB 不可用或拒绝访问时静默降级为纯内存缓存且绝不抛错', async () => {
    const prevIdb = window.indexedDB;
    window.indexedDB = {
      open: () => {
        throw new Error('SecurityError: IndexedDB denied');
      }
    };

    try {
      memLocal.setItem(
        'polaris:custom-source-cache:v1',
        JSON.stringify({
          'src-fallback': {
            sourceName: 'Fallback Source',
            apps: [makeDummyApp('ios:com.fallback.app', 'FallbackApp')],
            lastRefreshedAt: 1700000020000
          }
        })
      );

      const hydrated = await hydrateCustomSourceCache();
      assert.ok(hydrated['src-fallback']);
      assert.equal(memLocal.getItem('polaris:custom-source-cache:v1'), null);

      saveCustomSourceCacheEntry('src-mem-only', {
        sourceName: 'MemOnly',
        apps: [makeDummyApp('ios:com.mem.only', 'MemOnlyApp')],
        lastRefreshedAt: 1700000030000
      });
      const cache = readCustomSourceCache();
      assert.equal(cache['src-mem-only'].apps[0].name, 'MemOnlyApp');
      assert.equal(cache['src-fallback'].apps[0].name, 'FallbackApp');
    } finally {
      window.indexedDB = prevIdb;
    }
  });
});

describe('外部软件源应用按最新更新时间降序排序与 24h 高亮判定', () => {
  it('按有效发布时间降序排列，缺失/非法/未来异常日期沉底且保持原相对顺序稳定', async () => {
    const { sortExternalSourceApps } = await import('@/lib/altsource');
    const nowMs = Date.parse('2027-01-02T12:00:00Z');
    const apps = [
      { id: 'old-2022', updatedAt: '2022-05-01T00:00:00Z' },
      { id: 'missing-1' },
      { id: 'future-bogus', versionDate: '2099-01-01T00:00:00Z' },
      { id: 'same-day-a', updatedAt: '2027-01-01T08:00:00Z' },
      { id: 'invalid-date', versionDate: 'not-a-date' },
      { id: 'today-fresh', versionDate: '2027-01-02T06:00:00Z' },
      { id: 'same-day-b', versionDate: '2027-01-01T08:00:00Z' },
      { id: 'missing-2', versionDate: '   ' },
      { id: 'fallback-channel', versionDate: 'invalid', channels: [{ releasedAt: '2026-12-20T00:00:00Z' }] }
    ];

    const sorted = sortExternalSourceApps(apps, nowMs);
    assert.deepEqual(
      sorted.map((a) => a.id),
      [
        'today-fresh',
        'same-day-a',
        'same-day-b',
        'fallback-channel',
        'old-2022',
        'missing-1',
        'future-bogus',
        'invalid-date',
        'missing-2'
      ]
    );
    // 原数组不被原地篡改
    assert.equal(apps[0].id, 'old-2022');
  });

  it('仅在当日或最近 24 小时内返回高亮，未来异常/陈旧/非法日期不高亮', async () => {
    const { isRecentUpdateTimestamp, parseValidReleaseTimestamp } = await import('@/lib/time');
    const nowLocal = new Date(2027, 0, 2, 15, 0, 0).getTime();

    // 2 小时前 -> 高亮
    const twoHoursAgo = new Date(nowLocal - 2 * 60 * 60 * 1000).toISOString();
    assert.equal(isRecentUpdateTimestamp(twoHoursAgo, nowLocal), true);

    // 23 小时前（跨自然日但在 24h 内）-> 高亮
    const twentyThreeHoursAgo = new Date(nowLocal - 23 * 60 * 60 * 1000).toISOString();
    assert.equal(isRecentUpdateTimestamp(twentyThreeHoursAgo, nowLocal), true);

    // 当日凌晨 00:05（同自然日）-> 高亮
    const sameDayMidnight = new Date(2027, 0, 2, 0, 5, 0).toISOString();
    assert.equal(isRecentUpdateTimestamp(sameDayMidnight, nowLocal), true);

    // 26 小时前且非当日 -> 不高亮
    const twentySixHoursAgo = new Date(nowLocal - 26 * 60 * 60 * 1000).toISOString();
    assert.equal(isRecentUpdateTimestamp(twentySixHoursAgo, nowLocal), false);

    // 未来异常日期（+48h）-> 解析返回 null 且不高亮
    const bogusFuture = new Date(nowLocal + 48 * 60 * 60 * 1000).toISOString();
    assert.equal(parseValidReleaseTimestamp(bogusFuture, nowLocal), null);
    assert.equal(isRecentUpdateTimestamp(bogusFuture, nowLocal), false);

    // 缺失或非法日期 -> 不高亮
    assert.equal(isRecentUpdateTimestamp(undefined, nowLocal), false);
    assert.equal(isRecentUpdateTimestamp('bad-date', nowLocal), false);
  });
});

describe('自定义安装器快速预设清单与 URL Scheme 构建', () => {
  it('首批预设 KSign / zContainer / BariStore 全部通过校验且按协议生成正确链接', async () => {
    const {
      CUSTOM_SIGNER_PRESETS,
      IOS_SIGNERS,
      buildSignerUrl,
      sanitizeCustomSigner,
      validateCustomSignerTemplate
    } = await import('@/lib/native/signers');

    // 主列表维持 6 款核心内置签名器不变
    assert.equal(IOS_SIGNERS.length, 6);
    assert.deepEqual(
      CUSTOM_SIGNER_PRESETS.map((p) => p.id),
      ['ksign', 'zcontainer', 'baristore']
    );

    const sampleIpa = 'https://example.org/releases/Demo App.ipa?v=1&t=2';
    const encodedIpa = encodeURIComponent(sampleIpa);

    for (const preset of CUSTOM_SIGNER_PRESETS) {
      const check = validateCustomSignerTemplate(preset.template);
      assert.equal(check.valid, true, `preset ${preset.id} should pass validation`);
      assert.ok(sanitizeCustomSigner({ name: preset.name, template: preset.template }));
    }

    const byId = Object.fromEntries(CUSTOM_SIGNER_PRESETS.map((p) => [p.id, p]));
    // KSign: 必须明文 {rawUrl}
    assert.equal(
      buildSignerUrl('custom', sampleIpa, 'Demo.ipa', byId.ksign),
      `ksign://install/${sampleIpa}`
    );
    // zContainer: 必须编码 {url}
    assert.equal(
      buildSignerUrl('custom', sampleIpa, 'Demo.ipa', byId.zcontainer),
      `zcontainer://install?url=${encodedIpa}`
    );
    // BariStore: 必须编码 {url} 且前缀无空格
    assert.equal(
      buildSignerUrl('custom', sampleIpa, 'Demo.ipa', byId.baristore),
      `ashell://baristore%20open%20ipa%20${encodedIpa}`
    );
  });
});

describe('收藏页批量粘贴 GitHub 仓库解析（parseBatchGitHubRepos）', () => {
  it('支持多行 URL、.git/子路径归一化、纯 owner/repo、大小写去重并保留原序', async () => {
    const { parseBatchGitHubRepos } = await import('@/lib/githubSearch');
    const raw = [
      'https://github.com/SideStore/SideStore.git',
      '  https://www.github.com/khcrysalis/Feather/releases/latest  ',
      'sidestore/sidestore, LiveContainer/LiveContainer',
      'https://github.com/LiveContainer/LiveContainer/tree/main/docs',
      '[Polaris](https://github.com/capbeard/polaris/issues/1)',
      'https://github.com/capbeard/polaris?tab=readme-ov-file'
    ].join('\n');

    const res = parseBatchGitHubRepos(raw);
    assert.deepEqual(res.repos, [
      'sidestore/sidestore',
      'khcrysalis/feather',
      'livecontainer/livecontainer',
      'capbeard/polaris'
    ]);
    assert.equal(res.totalMatched, 4);
    assert.equal(res.truncated, false);
  });

  it('过滤 GitHub 保留路径、非 GitHub 域名与脏文本', async () => {
    const { parseBatchGitHubRepos } = await import('@/lib/githubSearch');
    const raw = [
      'https://github.com/topics/ios',
      'https://github.com/orgs/apple/repositories',
      'https://github.com/settings/tokens',
      'https://github.com/features/actions',
      'https://github.com/explore/trending',
      'https://github.com/marketplace/actions',
      'https://github.com/sponsors/capbeard',
      'https://gitlab.com/foo/bar',
      'https://t.me/polaris_ipa',
      'example.com/not-github',
      'just-some-random-text',
      '-badowner/repo',
      'validOwner/valid-repo.app'
    ].join('\n');

    const res = parseBatchGitHubRepos(raw);
    assert.deepEqual(res.repos, ['validowner/valid-repo.app']);
    assert.equal(res.totalMatched, 1);
    assert.equal(res.truncated, false);
  });

  it('超过 20 个仓库时截断至前 20 个并标记 truncated', async () => {
    const { parseBatchGitHubRepos } = await import('@/lib/githubSearch');
    const lines = Array.from({ length: 25 }, (_, i) => `https://github.com/owner${i}/repo${i}`);
    // 插入重复项验证先去重再截断
    lines.splice(2, 0, 'owner0/repo0', 'OWNER1/REPO1');
    const res = parseBatchGitHubRepos(lines.join('\n'));

    assert.equal(res.repos.length, 20);
    assert.equal(res.totalMatched, 25);
    assert.equal(res.truncated, true);
    assert.equal(res.repos[0], 'owner0/repo0');
    assert.equal(res.repos[19], 'owner19/repo19');
  });

  it('清洗 Netscape HTML 书签源码、混排中文标点聊天记录并与纯 owner/repo 保序去重', async () => {
    const { parseBatchGitHubRepos } = await import('@/lib/githubSearch');
    const raw = [
      '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
      '<DL><p>',
      '<DT><A HREF="https://space.bilibili.com/123456" ADD_DATE="1700000000">B站合集</A>',
      '<DT><A HREF="https://www.google.com/search?q=ios" ADD_DATE="1700000001">Google</A>',
      '<DT><A HREF="https://linux.do/t/topic/123" ADD_DATE="1700000002">Linux.do</A>',
      '<DT><A HREF="https://github.com/SideStore/SideStore/releases/" ICON="data:image/png;base64,iVBORw0KGgo">SideStore</A>',
      '<DT><A HREF="https://example.com/blog/ios-tips" TYPE="text/html">个人博客</A>',
      '<DT><A HREF="https://notgithub.com/fake/repo">仿冒域名</A><A HREF="https://example.com/github.com/path/spoof">路径伪装</A><A HREF="https://github.com/khcrysalis/Feather?tab=readme#top">Feather</A>',
      '群友推荐https://github.com/LiveContainer/LiveContainer/issues/42，还有这个也不错：sidestore/sidestore。',
      '补一个纯仓库名（capbeard/polaris）以及重复的https://www.github.com/KHCRYSALIS/Feather.git！',
      '<DT><A HREF="https://github.com/topics/ios">保留路径</A>',
      '<DT><A HREF="https://github.com/settings/tokens">系统设置</A>',
      '<DT><A HREF="https://github.com/notifications">系统通知</A>',
      '<DT><A HREF="https://github.com/my-org/tool.app/">Tool</A>',
      '</DL><p>'
    ].join('\n');

    const res = parseBatchGitHubRepos(raw);
    assert.deepEqual(res.repos, [
      'sidestore/sidestore',
      'khcrysalis/feather',
      'livecontainer/livecontainer',
      'capbeard/polaris',
      'my-org/tool.app'
    ]);
    assert.equal(res.totalMatched, 5);
    assert.equal(res.truncated, false);
  });
});

describe('v0.8.2 原生 IPA 下载多镜像故障转移候选链（buildMirrorDownloadCandidates）', () => {
  const sampleIpaUrl = 'https://github.com/SideStore/SideStore/releases/download/0.5.8/SideStore.ipa';
  const sampleConfig = {
    appVersion: '0.8.1',
    mirrors: [
      { id: 'm1', name: '镜像 1', prefix: 'https://mirror1.example.com/' },
      { id: 'm2', name: '镜像 2', prefix: 'https://mirror2.example.com' },
      { id: 'm3', name: '镜像 3', prefix: 'https://mirror3.example.com/' },
      { id: 'm-dup', name: '重复镜像', prefix: 'https://mirror2.example.com/' },
      { id: 'm-bad', name: '非法镜像', prefix: 'http://insecure.example.com/' }
    ]
  };

  it('未开启镜像加速时直接返回官方直连单元素数组', async () => {
    const { buildMirrorDownloadCandidates } = await import('@/lib/mirror');
    const { getDefaultPrefs } = await import('@/lib/storage');
    const prefs = getDefaultPrefs();
    prefs.mirror.enabled = false;
    prefs.mirror.activeMirrorId = 'm2';

    assert.deepEqual(
      buildMirrorDownloadCandidates(sampleIpaUrl, prefs, sampleConfig),
      [sampleIpaUrl]
    );
  });

  it('非 GitHub 二进制直链（第三方源或发布页 HTML）不改写', async () => {
    const { buildMirrorDownloadCandidates } = await import('@/lib/mirror');
    const { getDefaultPrefs } = await import('@/lib/storage');
    const prefs = getDefaultPrefs();
    prefs.mirror.enabled = true;
    prefs.mirror.activeMirrorId = 'm2';

    const thirdPartyUrl = 'https://cdn.example.org/files/App.ipa';
    const releasePageUrl = 'https://github.com/SideStore/SideStore/releases/tag/0.5.8';
    assert.deepEqual(
      buildMirrorDownloadCandidates(thirdPartyUrl, prefs, sampleConfig),
      [thirdPartyUrl]
    );
    assert.deepEqual(
      buildMirrorDownloadCandidates(releasePageUrl, prefs, sampleConfig),
      [releasePageUrl]
    );
  });

  it('开启镜像且填写合法自定义镜像时返回 [自定义镜像, 官方直连] 并自动补斜杠', async () => {
    const { buildMirrorDownloadCandidates } = await import('@/lib/mirror');
    const { getDefaultPrefs } = await import('@/lib/storage');
    const prefs = getDefaultPrefs();
    prefs.mirror.enabled = true;
    prefs.mirror.customPrefix = 'https://my-proxy.example.com';

    assert.deepEqual(buildMirrorDownloadCandidates(sampleIpaUrl, prefs, sampleConfig), [
      `https://my-proxy.example.com/${sampleIpaUrl}`,
      sampleIpaUrl
    ]);
  });

  it('开启镜像且使用内置镜像时按「当前选中 → 其余有效镜像 → 官方直连」有序去重', async () => {
    const { buildMirrorDownloadCandidates } = await import('@/lib/mirror');
    const { getDefaultPrefs } = await import('@/lib/storage');
    const prefs = getDefaultPrefs();
    prefs.mirror.enabled = true;
    prefs.mirror.customPrefix = '';
    prefs.mirror.activeMirrorId = 'm2';

    assert.deepEqual(buildMirrorDownloadCandidates(sampleIpaUrl, prefs, sampleConfig), [
      `https://mirror2.example.com/${sampleIpaUrl}`,
      `https://mirror1.example.com/${sampleIpaUrl}`,
      `https://mirror3.example.com/${sampleIpaUrl}`,
      sampleIpaUrl
    ]);
  });
});

describe('v0.8.2 全局搜索 6 条本地历史（getSearchHistory / addSearchHistory / clearSearchHistory）', () => {
  beforeEach(() => {
    globalThis.localStorage.clear();
  });

  it('支持大小写不敏感去重、置顶排序、上限 6 条截断与空串忽略', async () => {
    const {
      SEARCH_HISTORY_MAX_ITEMS,
      addSearchHistory,
      clearSearchHistory,
      exportBackupJson,
      getSearchHistory
    } = await import('@/lib/storage');

    assert.equal(SEARCH_HISTORY_MAX_ITEMS, 6);
    assert.deepEqual(getSearchHistory(), []);

    // 空串与纯空白忽略
    assert.deepEqual(addSearchHistory(''), []);
    assert.deepEqual(addSearchHistory('   '), []);

    addSearchHistory('  SideStore  ');
    addSearchHistory('Feather');
    addSearchHistory('LiveContainer');
    addSearchHistory('EeveeSpotify');
    addSearchHistory('uYouEnhanced');
    addSearchHistory('Delta');
    assert.deepEqual(getSearchHistory(), [
      'Delta',
      'uYouEnhanced',
      'EeveeSpotify',
      'LiveContainer',
      'Feather',
      'SideStore'
    ]);

    // 插入第 7 条截断最旧的 SideStore
    addSearchHistory('Apollo');
    assert.deepEqual(getSearchHistory(), [
      'Apollo',
      'Delta',
      'uYouEnhanced',
      'EeveeSpotify',
      'LiveContainer',
      'Feather'
    ]);

    // 大小写不敏感去重并置顶
    addSearchHistory('feather');
    assert.deepEqual(getSearchHistory(), [
      'feather',
      'Apollo',
      'Delta',
      'uYouEnhanced',
      'EeveeSpotify',
      'LiveContainer'
    ]);

    // 严禁写入 JSON 备份
    const backupText = JSON.stringify(exportBackupJson());
    assert.equal(backupText.includes('uYouEnhanced'), false);
    assert.equal(backupText.includes('searchHistory'), false);

    // 清空
    clearSearchHistory();
    assert.deepEqual(getSearchHistory(), []);
  });
});

describe('v0.8.2 公益镜像池清洗扩容 + 原生下载器加固 + 下载胶囊液态进度填充', () => {
  it('镜像池均为 HTTPS、无重复前缀、已剔除 ghproxy.net 且测速默认超时为 6000ms', async () => {
    const siteCfg = JSON.parse(
      fs.readFileSync(path.join(ROOT_DIR, 'public/data/config/site.json'), 'utf8')
    );
    const dataSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/lib/data.ts'), 'utf8');
    const { DEFAULT_MIRROR_BENCHMARK_TIMEOUT_MS } = await import('@/lib/mirror');

    assert.equal(DEFAULT_MIRROR_BENCHMARK_TIMEOUT_MS, 6000);
    const mirrors = siteCfg.mirrors;
    assert.ok(Array.isArray(mirrors) && mirrors.length >= 3 && mirrors.length <= 4);
    const seenPrefix = new Set();
    const seenId = new Set();
    for (const m of mirrors) {
      assert.ok(typeof m.id === 'string' && m.id.length > 0);
      assert.ok(!seenId.has(m.id), `duplicate mirror id: ${m.id}`);
      seenId.add(m.id);
      assert.ok(typeof m.prefix === 'string' && m.prefix.startsWith('https://'), `non-https mirror: ${m.prefix}`);
      assert.ok(!m.prefix.includes('ghproxy.net'), `should exclude 302-redirecting ghproxy.net: ${m.prefix}`);
      const norm = m.prefix.replace(/\/+$/, '');
      assert.ok(!seenPrefix.has(norm), `duplicate mirror prefix: ${m.prefix}`);
      seenPrefix.add(norm);
      assert.ok(dataSrc.includes(m.prefix), `DEFAULT_SITE_CONFIG should stay in sync with ${m.prefix}`);
    }
    assert.equal(dataSrc.includes('ghproxy.net'), false);

    const mirrorSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/lib/mirror.ts'), 'utf8');
    assert.ok(mirrorSrc.includes('timeoutMs = DEFAULT_MIRROR_BENCHMARK_TIMEOUT_MS'));
    assert.ok(mirrorSrc.includes('benchmarkMirrors(mirrors, DEFAULT_MIRROR_BENCHMARK_TIMEOUT_MS)'));
  });

  it('PolarisNativePlugin.swift 原生下载器静态守卫：25s 超时、非 2xx/text/html 拦截、后台保活成对释放与单次断点续传', () => {
    const swift = fs.readFileSync(
      path.join(ROOT_DIR, 'ios/App/App/PolarisNativePlugin.swift'),
      'utf8'
    );
    const downloaderStart = swift.indexOf('final class PolarisIPADownloader');
    assert.ok(downloaderStart > 0, 'PolarisIPADownloader class should exist');
    const downloaderSrc = swift.slice(downloaderStart);

    // 25s timeout + no waitsForConnectivity
    assert.ok(downloaderSrc.includes('config.timeoutIntervalForRequest = 25'));
    assert.ok(downloaderSrc.includes('config.waitsForConnectivity = false'));

    // Non-2xx and text/html rejection in both didWriteData and didFinishDownloadingTo
    assert.ok(downloaderSrc.includes('!(200...299).contains(http.statusCode)'));
    assert.ok(downloaderSrc.includes('text/html'));
    assert.ok(downloaderSrc.includes('didWriteData'));
    assert.ok(downloaderSrc.includes('didFinishDownloadingTo'));
    assert.ok(downloaderSrc.includes('downloadTask.cancel()'));

    // Redirect callback must NOT intercept githubusercontent.com
    assert.equal(downloaderSrc.includes('willPerformHTTPRedirection'), false);
    assert.equal(downloaderSrc.includes('githubusercontent.com'), false);

    // Paired beginBackgroundTask / endBackgroundTask keep-alive
    assert.ok(downloaderSrc.includes('UIApplication.shared.beginBackgroundTask'));
    assert.ok(downloaderSrc.includes('UIApplication.shared.endBackgroundTask'));
    assert.ok(downloaderSrc.includes('startBackgroundKeepAlive()'));
    assert.ok(downloaderSrc.includes('endBackgroundKeepAlive()'));

    // Single automatic resume via NSURLSessionDownloadTaskResumeData when not user-cancelled
    assert.ok(downloaderSrc.includes('NSURLSessionDownloadTaskResumeData'));
    assert.ok(downloaderSrc.includes('downloadTask(withResumeData:'));
    assert.ok(downloaderSrc.includes('didAttemptResume'));
    assert.ok(downloaderSrc.includes('userCancelled'));
  });

  it('下载胶囊液态进度填充零 backdrop-filter 且使用 polaris-num 防抖动', () => {
    const css = fs.readFileSync(path.join(ROOT_DIR, 'src/styles/global.css'), 'utf8');
    const pillBlockStart = css.indexOf('.polaris-dl-pill');
    assert.ok(pillBlockStart > 0, '.polaris-dl-pill should be defined in global.css');
    const pillBlock = css.slice(pillBlockStart, pillBlockStart + 900);
    assert.ok(pillBlock.includes('.polaris-dl-fill'));
    assert.ok(pillBlock.includes('.polaris-dl-fill-indeterminate'));
    assert.equal(pillBlock.includes('backdrop-filter'), false);

    const appCardSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/apps/AppCard.tsx'),
      'utf8'
    );
    const updatableRowSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/apps/UpdatableAppRow.tsx'),
      'utf8'
    );
    for (const [name, src] of [
      ['AppCard.tsx', appCardSrc],
      ['UpdatableAppRow.tsx', updatableRowSrc]
    ]) {
      assert.ok(src.includes('polaris-dl-pill'), `${name} should use polaris-dl-pill`);
      assert.ok(src.includes('polaris-dl-fill'), `${name} should render polaris-dl-fill`);
      assert.ok(src.includes('polaris-dl-fill-indeterminate'), `${name} should support indeterminate fill`);
      assert.ok(src.includes('polaris-num'), `${name} should apply polaris-num to progress text`);
    }
  });
});

describe('v0.8.2 移除卡片标题行冗余展开箭头与原生启动清扫残留 IPA 临时目录', () => {
  it('AppCard.tsx 标题行不再在 {app.name} 后渲染装饰性展开 ChevronDown，且保留 article 的 aria-expanded={expanded}', () => {
    const appCardSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/apps/AppCard.tsx'),
      'utf8'
    );
    const titleMarker = '<h2 className="text-sm font-semibold leading-snug">{app.name}</h2>';
    const titleIdx = appCardSrc.indexOf(titleMarker);
    assert.ok(titleIdx > 0, 'AppCard title element should exist');
    const afterTitle = appCardSrc.slice(titleIdx + titleMarker.length, titleIdx + titleMarker.length + 300);
    assert.equal(afterTitle.includes('<ChevronDown'), false, 'title row should not render decorative ChevronDown');
    assert.ok(appCardSrc.includes('aria-expanded={expanded}'), 'article should keep aria-expanded={expanded}');
  });

  it('PolarisNativePlugin.swift 在 load() 中异步静默清扫 polaris-ipa- 残留临时目录', () => {
    const swift = fs.readFileSync(
      path.join(ROOT_DIR, 'ios/App/App/PolarisNativePlugin.swift'),
      'utf8'
    );
    const loadStart = swift.indexOf('override public func load()');
    assert.ok(loadStart > 0, 'load() should exist in PolarisNativePlugin');
    const deinitStart = swift.indexOf('deinit {', loadStart);
    assert.ok(deinitStart > loadStart, 'deinit should follow load()');
    const loadBody = swift.slice(loadStart, deinitStart);
    assert.ok(loadBody.includes('DispatchQueue.global(qos: .utility).async'), 'cleanup should run on utility background queue');
    assert.ok(loadBody.includes('temporaryDirectory'), 'cleanup should scan temporaryDirectory');
    assert.ok(loadBody.includes('polaris-ipa-'), 'cleanup should target polaris-ipa- prefix only');
    assert.ok(loadBody.includes('removeItem(at:'), 'cleanup should remove stale directories');
  });
});

describe('公益镜像池定时自动测活与故障摘除 (check-mirrors.mjs)', async () => {
  const {
    buildMirrorProbeUrl,
    evaluateMirrorPool,
    formatStepSummary,
    hasZipMagicBytes,
    isRawGitHubHost,
    probeMirrorOnce,
    probeMirrorWithRetry
  } = await import('../scripts/pipeline/check-mirrors.mjs');

  function makeStreamResponse(status, chunks, headers = {}) {
    let cancelled = false;
    let index = 0;
    const body = new ReadableStream(
      {
        pull(controller) {
          if (index < chunks.length) {
            controller.enqueue(chunks[index]);
            index += 1;
          } else {
            controller.close();
          }
        },
        cancel() {
          cancelled = true;
        }
      },
      { highWaterMark: 0 }
    );
    const res = new Response(body, { status, headers });
    return { res, wasCancelled: () => cancelled, chunksRead: () => index };
  }

  it('isRawGitHubHost 精准识别 github.com 与 *.githubusercontent.com 裸跳域名', () => {
    assert.equal(isRawGitHubHost('github.com'), true);
    assert.equal(isRawGitHubHost('GITHUB.COM.'), true);
    assert.equal(isRawGitHubHost('githubusercontent.com'), true);
    assert.equal(isRawGitHubHost('objects.githubusercontent.com'), true);
    assert.equal(isRawGitHubHost('release-assets.githubusercontent.com'), true);

    assert.equal(isRawGitHubHost('gh-proxy.com'), false);
    assert.equal(isRawGitHubHost('hk.gh-proxy.org'), false);
    assert.equal(isRawGitHubHost('edgeone.gh-proxy.org'), false);
    assert.equal(isRawGitHubHost('mygithub.com'), false);
    assert.equal(isRawGitHubHost('fakegithubusercontent.com'), false);
    assert.equal(isRawGitHubHost(''), false);
  });

  it('hasZipMagicBytes 严格校验 PK\\x03\\x04 魔数并拦截 HTML 页与空字节', () => {
    assert.equal(hasZipMagicBytes(new Uint8Array([0x50, 0x4b, 0x03, 0x04])), true);
    assert.equal(hasZipMagicBytes(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00])), true);
    assert.equal(hasZipMagicBytes(new TextEncoder().encode('<!DOCTYPE html>')), false);
    assert.equal(hasZipMagicBytes(new TextEncoder().encode('<html>403</html>')), false);
    assert.equal(hasZipMagicBytes(new Uint8Array([0x50, 0x4b, 0x03])), false);
    assert.equal(hasZipMagicBytes(new Uint8Array([])), false);
    assert.equal(hasZipMagicBytes(null), false);
  });

  it('probeMirrorOnce 验证 206 真 ZIP 魔数、立即取消响应流，并放行同镜像合法跳转', async () => {
    const mirror = { id: 'ghproxy', name: 'GHProxy', prefix: 'https://gh-proxy.com/' };
    const target = 'https://github.com/capbeard/polaris/releases/download/ipa-v0.8.2/Polaris.ipa';
    assert.equal(
      buildMirrorProbeUrl('https://gh-proxy.com', target),
      `https://gh-proxy.com/${target}`
    );

    const { res: okRes, wasCancelled, chunksRead } = makeStreamResponse(206, [
      new Uint8Array([0x50, 0x4b]),
      new Uint8Array([0x03, 0x04]),
      new Uint8Array([0x99, 0x99, 0x99, 0x99])
    ]);
    let seenInit = null;
    const calls = [];
    const fetchMock = async (url, init) => {
      calls.push(url);
      seenInit = init;
      if (calls.length === 1) {
        return new Response(null, {
          status: 302,
          headers: { location: 'https://cdn.gh-proxy.com/edge/Polaris.ipa' }
        });
      }
      return okRes;
    };

    const result = await probeMirrorOnce(mirror, target, { fetchImpl: fetchMock });
    assert.equal(result.ok, true);
    assert.equal(result.status, 206);
    assert.equal(seenInit.redirect, 'manual');
    assert.equal(seenInit.headers.Range, 'bytes=0-3');
    assert.equal(wasCancelled(), true, 'should cancel stream immediately after reading 4 bytes');
    assert.equal(chunksRead(), 2, 'should not pull remaining chunks after first 4 bytes');
  });

  it('probeMirrorOnce 拦截 302 裸跳 GitHub、200 HTML 假活页、错误状态码与超 3 跳重定向', async () => {
    const mirror = { id: 'ghproxy', name: 'GHProxy', prefix: 'https://gh-proxy.com/' };
    const target = 'https://github.com/capbeard/polaris/releases/download/ipa-v0.8.2/Polaris.ipa';

    // 1. 302 raw redirect to github.com / objects.githubusercontent.com
    const rawRedirect = await probeMirrorOnce(mirror, target, {
      fetchImpl: async () =>
        new Response(null, {
          status: 302,
          headers: { location: 'https://objects.githubusercontent.com/github-production-release-asset/123' }
        })
    });
    assert.equal(rawRedirect.ok, false);
    assert.equal(rawRedirect.reason, 'raw-github-redirect:objects.githubusercontent.com');

    // 2. 200 HTML error page (fake alive)
    const htmlFakeAlive = await probeMirrorOnce(mirror, target, {
      fetchImpl: async () =>
        new Response('<!DOCTYPE html><html><body>Rate limited</body></html>', { status: 200 })
    });
    assert.equal(htmlFakeAlive.ok, false);
    assert.ok(htmlFakeAlive.reason.startsWith('invalid-magic:'));

    // 3. 403 error status
    const forbidden = await probeMirrorOnce(mirror, target, {
      fetchImpl: async () => new Response('forbidden', { status: 403 })
    });
    assert.equal(forbidden.ok, false);
    assert.equal(forbidden.reason, 'http-403');

    // 4. Too many redirects (> 3 hops)
    let hopCount = 0;
    const tooMany = await probeMirrorOnce(mirror, target, {
      fetchImpl: async () => {
        hopCount += 1;
        return new Response(null, {
          status: 302,
          headers: { location: `https://cdn${hopCount}.gh-proxy.com/hop` }
        });
      }
    });
    assert.equal(tooMany.ok, false);
    assert.equal(tooMany.reason, 'too-many-redirects');
    assert.equal(hopCount, 4);
  });

  it('probeMirrorWithRetry 单次失败自动退避 1.5s 重试 1 次，重试通过则判定健康', async () => {
    const mirror = { id: 'ghproxy', name: 'GHProxy', prefix: 'https://gh-proxy.com/' };
    const target = 'https://github.com/capbeard/polaris/releases/download/ipa-v0.8.2/Polaris.ipa';
    let attempt = 0;
    const slept = [];
    const res = await probeMirrorWithRetry(mirror, target, {
      sleepImpl: async (ms) => {
        slept.push(ms);
      },
      fetchImpl: async () => {
        attempt += 1;
        if (attempt === 1) {
          return new Response('bad gateway', { status: 502 });
        }
        return new Response(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), { status: 206 });
      }
    });
    assert.equal(res.ok, true);
    assert.equal(res.attempts, 2);
    assert.deepEqual(slept, [1500]);
  });

  it('evaluateMirrorPool 状态机：零噪音全绿、连续 2 次失败摘除、按原序恢复上架、全灭熔断保底', () => {
    const candidates = [
      { id: 'ghproxy', name: 'GHProxy 镜像', prefix: 'https://gh-proxy.com/' },
      { id: 'ghproxy-hk', name: 'GHProxy 香港', prefix: 'https://hk.gh-proxy.org/' },
      { id: 'ghproxy-edgeone', name: 'GHProxy EdgeOne', prefix: 'https://edgeone.gh-proxy.org/' }
    ];
    const initialHealth = {
      nodes: {
        ghproxy: { consecutiveFailures: 0, lastError: null },
        'ghproxy-hk': { consecutiveFailures: 0, lastError: null },
        'ghproxy-edgeone': { consecutiveFailures: 0, lastError: null }
      }
    };

    // 1. All healthy & no state change -> zero diff
    const allGreen = evaluateMirrorPool({
      candidates,
      previousHealth: initialHealth,
      currentSiteMirrors: candidates,
      probeResults: [
        { id: 'ghproxy', ok: true, reason: null },
        { id: 'ghproxy-hk', ok: true, reason: null },
        { id: 'ghproxy-edgeone', ok: true, reason: null }
      ]
    });
    assert.equal(allGreen.healthChanged, false);
    assert.equal(allGreen.mirrorsChanged, false);
    assert.equal(allGreen.circuitBreakerTripped, false);
    assert.equal(allGreen.nextHealth, initialHealth);

    // 2. First failure on ghproxy-hk -> consecutiveFailures=1, NOT removed yet
    const failOnce = evaluateMirrorPool({
      candidates,
      previousHealth: initialHealth,
      currentSiteMirrors: candidates,
      probeResults: [
        { id: 'ghproxy', ok: true, reason: null },
        { id: 'ghproxy-hk', ok: false, reason: 'http-502' },
        { id: 'ghproxy-edgeone', ok: true, reason: null }
      ]
    });
    assert.equal(failOnce.healthChanged, true);
    assert.equal(failOnce.mirrorsChanged, false);
    assert.equal(failOnce.nextHealth.nodes['ghproxy-hk'].consecutiveFailures, 1);
    assert.deepEqual(
      failOnce.nextMirrors.map((m) => m.id),
      ['ghproxy', 'ghproxy-hk', 'ghproxy-edgeone']
    );

    // 3. Second consecutive failure on ghproxy-hk -> removed from site.json mirrors
    const failTwice = evaluateMirrorPool({
      candidates,
      previousHealth: failOnce.nextHealth,
      currentSiteMirrors: candidates,
      probeResults: [
        { id: 'ghproxy', ok: true, reason: null },
        { id: 'ghproxy-hk', ok: false, reason: 'raw-github-redirect:github.com' },
        { id: 'ghproxy-edgeone', ok: true, reason: null }
      ]
    });
    assert.equal(failTwice.healthChanged, true);
    assert.equal(failTwice.mirrorsChanged, true);
    assert.equal(failTwice.nextHealth.nodes['ghproxy-hk'].consecutiveFailures, 2);
    assert.deepEqual(
      failTwice.nextMirrors.map((m) => m.id),
      ['ghproxy', 'ghproxy-edgeone']
    );
    for (const m of failTwice.nextMirrors) {
      assert.deepEqual(Object.keys(m).sort(), ['id', 'name', 'prefix']);
    }

    // 4. Recovery -> consecutiveFailures resets to 0 and restores original config order (NOT reordered)
    const recovered = evaluateMirrorPool({
      candidates,
      previousHealth: failTwice.nextHealth,
      currentSiteMirrors: failTwice.nextMirrors,
      probeResults: [
        { id: 'ghproxy-edgeone', ok: true, reason: null },
        { id: 'ghproxy-hk', ok: true, reason: null },
        { id: 'ghproxy', ok: true, reason: null }
      ]
    });
    assert.equal(recovered.healthChanged, true);
    assert.equal(recovered.mirrorsChanged, true);
    assert.equal(recovered.nextHealth.nodes['ghproxy-hk'].consecutiveFailures, 0);
    assert.equal(recovered.nextHealth.nodes['ghproxy-hk'].lastError, null);
    assert.deepEqual(
      recovered.nextMirrors.map((m) => m.id),
      ['ghproxy', 'ghproxy-hk', 'ghproxy-edgeone']
    );

    // 5. All-down circuit breaker -> NEVER empties site.json mirrors
    const prevAllOneFailure = {
      nodes: {
        ghproxy: { consecutiveFailures: 1, lastError: 'timeout' },
        'ghproxy-hk': { consecutiveFailures: 1, lastError: 'timeout' },
        'ghproxy-edgeone': { consecutiveFailures: 1, lastError: 'timeout' }
      }
    };
    const lastKnownGood = [candidates[0], candidates[2]];
    const allDown = evaluateMirrorPool({
      candidates,
      previousHealth: prevAllOneFailure,
      currentSiteMirrors: lastKnownGood,
      probeResults: [
        { id: 'ghproxy', ok: false, reason: 'timeout' },
        { id: 'ghproxy-hk', ok: false, reason: 'http-503' },
        { id: 'ghproxy-edgeone', ok: false, reason: 'invalid-magic:3c21444f' }
      ]
    });
    assert.equal(allDown.circuitBreakerTripped, true);
    assert.equal(allDown.mirrorsChanged, false);
    assert.deepEqual(allDown.nextMirrors, lastKnownGood, 'must preserve previous site.json mirrors on all-down');
    assert.ok(allDown.nextMirrors.length > 0);

    const summaryMd = formatStepSummary({
      targetUrl: 'https://github.com/capbeard/polaris/releases/download/ipa-v0.8.2/Polaris.ipa',
      targetSource: 'capbeard/polaris@latest',
      rows: allDown.summaryRows,
      circuitBreakerTripped: allDown.circuitBreakerTripped,
      dryRun: false
    });
    assert.ok(summaryMd.includes('CIRCUIT BREAKER TRIPPED'));
    assert.ok(summaryMd.includes('| ghproxy | removed | 2 | timeout |'));
  });

  it('mirrors.config.json、mirror-health.json 与 site.json 初始镜像池保持一致且无额外字段', () => {
    const config = JSON.parse(
      fs.readFileSync(path.join(ROOT_DIR, 'scripts/pipeline/mirrors.config.json'), 'utf8')
    );
    const health = JSON.parse(
      fs.readFileSync(path.join(ROOT_DIR, 'scripts/pipeline/mirror-health.json'), 'utf8')
    );
    const site = JSON.parse(
      fs.readFileSync(path.join(ROOT_DIR, 'public/data/config/site.json'), 'utf8')
    );
    assert.equal(config.mirrors.length, 4);
    assert.deepEqual(
      config.mirrors.map((m) => m.id),
      ['ghproxy', 'ghproxy-hk', 'ghproxy-edgeone', 'gh-nxnow']
    );
    assert.deepEqual(site.mirrors, config.mirrors);
    for (const m of config.mirrors) {
      assert.deepEqual(Object.keys(m).sort(), ['id', 'name', 'prefix']);
      assert.equal(health.nodes[m.id]?.consecutiveFailures, 0);
      assert.equal(health.nodes[m.id]?.lastError, null);
    }
  });
});

describe('Personal AltSource JSON & Secret Gist isolation', () => {
  beforeEach(() => {
    memLocal.clear();
    memSession.clear();
  });

  const sampleCatalog = {
    'ios:com.example.reader': {
      canonicalId: 'ios:com.example.reader',
      platform: 'ios',
      name: 'ReaderPro',
      author: 'capbeard',
      repoUrl: 'https://github.com/capbeard/reader-pro',
      bundleId: 'com.example.reader',
      iconUrl: 'https://polarishub.app/icons/icon-192.png',
      summary: '开源阅读器',
      summaryEn: 'Open-source reader',
      releaseNotes: 'Bug fixes and speedups',
      category: 'media',
      featured: false,
      latestVersion: 'v2.1.0',
      versionDate: '2027-01-01T10:00:00.000Z',
      channels: [
        {
          kind: 'official',
          action: 'ipa',
          label: 'GitHub',
          url: 'https://github.com/capbeard/reader-pro/releases/download/v2.1.0/ReaderPro.ipa',
          version: 'v2.1.0',
          releasedAt: '2027-01-01T10:00:00.000Z',
          sizeBytes: 12345678,
          lastCheckedAt: '2027-01-01T10:00:00.000Z',
          status: 'ok'
        }
      ]
    },
    'ios:gh-no-bundle': {
      canonicalId: 'ios:gh-no-bundle',
      platform: 'ios',
      name: 'TipaTool',
      author: 'Dev_Team',
      repoUrl: 'https://github.com/Dev_Team/Tipa_Tool',
      summary: 'TrollStore 实用工具',
      category: 'tool',
      featured: false,
      latestVersion: 'ipa-v1.4.2',
      channels: [
        {
          kind: 'official',
          action: 'ipa',
          label: 'GitHub',
          url: 'https://github.com/Dev_Team/Tipa_Tool/releases/download/ipa-v1.4.2/TipaTool.tipa',
          version: 'ipa-v1.4.2',
          sizeBytes: 4096000,
          lastCheckedAt: '2027-01-01T12:00:00.000Z',
          status: 'ok'
        }
      ]
    },
    'ios:source-only': {
      canonicalId: 'ios:source-only',
      platform: 'ios',
      name: 'SourceOnlyRepo',
      author: 'someone',
      repoUrl: 'https://github.com/someone/source-only',
      summary: '纯源码项目',
      category: 'other',
      featured: false,
      channels: [
        {
          kind: 'official',
          action: 'page',
          label: 'GitHub',
          url: 'https://github.com/someone/source-only/releases/tag/v1.0.0',
          lastCheckedAt: '2027-01-01T12:00:00.000Z',
          status: 'ok'
        }
      ]
    }
  };

  const sampleFavorites = [
    {
      canonicalId: 'ios:com.example.reader',
      type: 'app',
      id: 'ios:com.example.reader',
      starred: true,
      savedAt: '2027-01-01T10:00:00.000Z',
      snapshot: { title: 'ReaderPro', summary: '开源阅读器', category: 'media' }
    },
    {
      canonicalId: 'ios:gh-no-bundle',
      type: 'app',
      id: 'ios:gh-no-bundle',
      starred: true,
      savedAt: '2027-01-01T11:00:00.000Z',
      snapshot: { title: 'TipaTool', summary: 'TrollStore 工具', category: 'tool' }
    },
    {
      canonicalId: 'ios:source-only',
      type: 'app',
      id: 'ios:source-only',
      starred: true,
      savedAt: '2027-01-01T12:00:00.000Z',
      snapshot: { title: 'SourceOnlyRepo', summary: '纯源码', category: 'other' }
    },
    {
      canonicalId: 'ios:http-insecure',
      type: 'app',
      id: 'ios:http-insecure',
      starred: true,
      savedAt: '2027-01-01T12:30:00.000Z',
      snapshot: {
        title: 'LocalHttpApp',
        summary: 'HTTP only',
        category: 'tool',
        url: 'http://192.168.1.2/app.ipa'
      }
    }
  ];

  it('构建标准 AltSource JSON、过滤无有效 HTTPS .ipa 条目、生成合法兜底 bundleIdentifier 且图标文件真实存在', () => {
    const iconDiskPath = path.join(ROOT_DIR, 'public', PERSONAL_ALTSOURCE_ICON_PATH.replace(/^\/+/, ''));
    assert.equal(fs.existsSync(iconDiskPath), true, `icon must exist at ${iconDiskPath}`);

    const built = buildPersonalAltSource({
      favorites: sampleFavorites,
      appCatalog: sampleCatalog,
      siteConfig: { siteUrl: 'https://polarishub.app' },
      ownerLogin: 'capbeard',
      locale: 'zh-CN'
    });

    assert.equal(built.includedCount, 2);
    assert.equal(built.skippedCount, 2);
    assert.equal(built.document.name, '@capbeard 的 Polaris 源');
    assert.equal(built.document.identifier, 'app.polarishub.personal.capbeard');
    assert.equal(built.document.iconURL, `https://polarishub.app${PERSONAL_ALTSOURCE_ICON_PATH}`);
    assert.equal(built.document.tintColor, PERSONAL_ALTSOURCE_TINT_COLOR);
    assert.ok(built.document.subtitle.includes('polarishub.app'));
    assert.equal(built.document.apps.length, 2);

    const reader = built.document.apps.find((a) => a.name === 'ReaderPro');
    assert.ok(reader);
    assert.equal(reader.bundleIdentifier, 'com.example.reader');
    assert.equal(reader.versions[0].version, '2.1.0');
    assert.equal(reader.versions[0].size, 12345678);
    assert.equal(
      reader.versions[0].downloadURL,
      'https://github.com/capbeard/reader-pro/releases/download/v2.1.0/ReaderPro.ipa'
    );

    const tipa = built.document.apps.find((a) => a.name === 'TipaTool');
    assert.ok(tipa);
    assert.equal(tipa.bundleIdentifier, 'app.polarishub.github.dev-team.tipa-tool');
    assert.match(tipa.bundleIdentifier, /^[A-Za-z][A-Za-z0-9-]*(?:\.[A-Za-z0-9][A-Za-z0-9-]*)+$/);
    assert.equal(tipa.versions[0].version, '1.4.2');

    // Verify scheme URL helper
    assert.equal(
      buildSourceSchemeUrl('sidestore', 'https://gist.githubusercontent.com/u/id/raw/polaris-favorites-source.json'),
      'sidestore://source?url=https%3A%2F%2Fgist.githubusercontent.com%2Fu%2Fid%2Fraw%2Fpolaris-favorites-source.json'
    );
    assert.equal(
      buildSourceSchemeUrl('altstore', 'https://gist.githubusercontent.com/u/id/raw/polaris-favorites-source.json'),
      'altstore://source?url=https%3A%2F%2Fgist.githubusercontent.com%2Fu%2Fid%2Fraw%2Fpolaris-favorites-source.json'
    );
    assert.equal(
      buildSourceSchemeUrl('feather', 'https://gist.githubusercontent.com/u/id/raw/polaris-favorites-source.json'),
      'feather://source/https://gist.githubusercontent.com/u/id/raw/polaris-favorites-source.json'
    );

    // Fallback bundleId helper for non-GitHub apps
    const customBundle = resolveAltSourceBundleId({
      canonicalId: 'ios:custom-source:My App! 123',
      platform: 'ios',
      name: 'My App',
      summary: '',
      category: 'other',
      featured: false,
      channels: []
    });
    assert.match(customBundle, /^app\.polarishub\.app\.[a-z][a-z0-9-]*\.[a-f0-9]{8}$/);
  });

  it('拼接永久稳定 Gist Raw 直链并自动剥离 commit SHA', () => {
    assert.equal(
      buildStableGistRawUrl({
        ownerLogin: 'capbeard',
        gistId: 'abc123def456',
        filename: PERSONAL_ALTSOURCE_FILENAME
      }),
      'https://gist.githubusercontent.com/capbeard/abc123def456/raw/polaris-favorites-source.json'
    );

    // Strip 40-char commit hash when ownerLogin is absent
    assert.equal(
      buildStableGistRawUrl({
        rawUrlFromApi:
          'https://gist.githubusercontent.com/capbeard/abc123def456/raw/0123456789abcdef0123456789abcdef01234567/polaris-favorites-source.json'
      }),
      'https://gist.githubusercontent.com/capbeard/abc123def456/raw/polaris-favorites-source.json'
    );
  });

  it('内容指纹对收藏顺序幂等，且源名/版本/直链变更时触发新指纹', () => {
    const fp1 = computePersonalAltSourceFingerprint('我的 Polaris 源', [
      { canonicalId: 'ios:b', version: '1.0.0', downloadURL: 'https://a.com/b.ipa' },
      { canonicalId: 'ios:a', version: '2.0.0', downloadURL: 'https://a.com/a.ipa' }
    ]);
    const fp2 = computePersonalAltSourceFingerprint('我的 Polaris 源', [
      { canonicalId: 'ios:a', version: '2.0.0', downloadURL: 'https://a.com/a.ipa' },
      { canonicalId: 'ios:b', version: '1.0.0', downloadURL: 'https://a.com/b.ipa' }
    ]);
    assert.equal(fp1, fp2);

    const fpNameChanged = computePersonalAltSourceFingerprint('我的精选源', [
      { canonicalId: 'ios:a', version: '2.0.0', downloadURL: 'https://a.com/a.ipa' },
      { canonicalId: 'ios:b', version: '1.0.0', downloadURL: 'https://a.com/b.ipa' }
    ]);
    assert.notEqual(fp1, fpNameChanged);

    const fpVerChanged = computePersonalAltSourceFingerprint('我的 Polaris 源', [
      { canonicalId: 'ios:a', version: '2.0.1', downloadURL: 'https://a.com/a.ipa' },
      { canonicalId: 'ios:b', version: '1.0.0', downloadURL: 'https://a.com/b.ipa' }
    ]);
    assert.notEqual(fp1, fpVerChanged);
  });

  it('严格遵守独立 Secret Gist 与云同步 Gist 隔离红线，并验证自动同步 2 分钟冷却与指纹跳过', async () => {
    // Seed cloud sync Gist meta
    setGistSyncMeta({
      gistId: 'sync_backup_gist_001',
      lastSyncedAt: '2027-01-01T00:00:00.000Z',
      htmlUrl: 'https://gist.github.com/capbeard/sync_backup_gist_001'
    });
    assert.equal(isConflictingSyncGistId('sync_backup_gist_001', 'sync_backup_gist_001'), true);
    assert.equal(isConflictingSyncGistId('personal_gist_999', 'sync_backup_gist_001'), false);

    // Even if local state was somehow corrupted with sync_backup_gist_001, publish MUST refuse PATCH and POST a new Secret Gist
    savePersonalAltSourceState({
      gistId: 'sync_backup_gist_001',
      autoSync: true
    });

    const requests = [];
    const mockFetch = async (url, init) => {
      const body = init?.body ? JSON.parse(init.body) : undefined;
      requests.push({ url: String(url), method: init?.method, body });
      return {
        ok: true,
        status: init?.method === 'POST' ? 201 : 200,
        json: async () => ({
          id: 'personal_secret_gist_777',
          public: false,
          html_url: 'https://gist.github.com/capbeard/personal_secret_gist_777',
          owner: { login: 'capbeard' },
          files: {
            [PERSONAL_ALTSOURCE_FILENAME]: {
              raw_url:
                'https://gist.githubusercontent.com/capbeard/personal_secret_gist_777/raw/deadbeefdeadbeefdeadbeefdeadbeefdeadbeef/polaris-favorites-source.json'
            }
          }
        })
      };
    };

    const t0 = 1_800_000_000_000;
    const pub = await publishPersonalAltSource({
      favorites: sampleFavorites,
      appCatalog: sampleCatalog,
      token: 'ghp_test_token',
      fetchImpl: mockFetch,
      nowMs: t0
    });

    assert.equal(pub.ok, true);
    assert.equal(pub.created, true);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].method, 'POST');
    assert.equal(requests[0].body.public, false);
    assert.ok(Object.prototype.hasOwnProperty.call(requests[0].body.files, PERSONAL_ALTSOURCE_FILENAME));
    assert.equal(pub.state.gistId, 'personal_secret_gist_777');
    assert.equal(
      pub.state.rawUrl,
      'https://gist.githubusercontent.com/capbeard/personal_secret_gist_777/raw/polaris-favorites-source.json'
    );
    assert.equal(pub.state.autoSync, true);
    // Stored under dedicated key, cloud sync meta untouched
    assert.ok(memLocal.getItem(PERSONAL_ALTSOURCE_STORAGE_KEY));
    assert.equal(getGistSyncMeta()?.gistId, 'sync_backup_gist_001');

    // Auto-sync within 2-min cooldown -> 0 network requests
    const withinCooldown = await maybeAutoSyncPersonalAltSource({
      favorites: [sampleFavorites[0]],
      appCatalog: sampleCatalog,
      token: 'ghp_test_token',
      fetchImpl: mockFetch,
      nowMs: t0 + PERSONAL_ALTSOURCE_MIN_COOLDOWN_MS - 10_000
    });
    assert.equal(withinCooldown.ok, true);
    assert.equal(withinCooldown.skipped, true);
    assert.equal(withinCooldown.reason, 'cooldown');
    assert.equal(requests.length, 1);

    // Auto-sync after cooldown with UNCHANGED fingerprint -> 0 network requests
    const unchanged = await maybeAutoSyncPersonalAltSource({
      favorites: sampleFavorites,
      appCatalog: sampleCatalog,
      token: 'ghp_test_token',
      fetchImpl: mockFetch,
      nowMs: t0 + PERSONAL_ALTSOURCE_MIN_COOLDOWN_MS + 5_000
    });
    assert.equal(unchanged.ok, true);
    assert.equal(unchanged.skipped, true);
    assert.equal(unchanged.reason, 'unchanged');
    assert.equal(requests.length, 1);

    // Auto-sync after cooldown with CHANGED favorites -> PATCH personal_secret_gist_777
    const changed = await maybeAutoSyncPersonalAltSource({
      favorites: [sampleFavorites[0]],
      appCatalog: sampleCatalog,
      token: 'ghp_test_token',
      fetchImpl: mockFetch,
      nowMs: t0 + PERSONAL_ALTSOURCE_MIN_COOLDOWN_MS + 10_000
    });
    assert.equal(changed.ok, true);
    assert.equal(changed.skipped, undefined);
    assert.equal(requests.length, 2);
    assert.equal(requests[1].method, 'PATCH');
    assert.ok(requests[1].url.endsWith('/personal_secret_gist_777'));

    // Unbind clears only personal source Gist, never cloud sync Gist
    unbindPersonalAltSource();
    assert.equal(getPersonalAltSourceState().gistId, undefined);
    assert.equal(getGistSyncMeta()?.gistId, 'sync_backup_gist_001');
  });
});

describe('转签前避坑信息自动推导（minOSVersion / entitlements / .tipa）', () => {
  it('AltSource 优先从最新有效 versions[].minOSVersion 提取并回退顶层 minOSVersion', () => {
    const payload = {
      name: 'Hint Test Source',
      apps: [
        {
          name: 'VersionedApp',
          bundleIdentifier: 'com.test.versioned',
          minOSVersion: '14.0',
          versions: [
            {
              version: '1.0.0',
              date: '2025-01-01T00:00:00Z',
              downloadURL: 'https://example.com/app-1.0.ipa',
              minOSVersion: '15.0'
            },
            {
              version: '2.0.0',
              date: '2026-06-01T00:00:00Z',
              downloadURL: 'https://example.com/app-2.0.ipa',
              minOSVersion: '16.4'
            }
          ]
        },
        {
          name: 'FallbackTopMinOsApp',
          bundleIdentifier: 'com.test.fallback',
          minOSVersion: '15.2',
          versions: [
            {
              version: '1.0.0',
              date: '2026-01-01T00:00:00Z',
              downloadURL: 'https://example.com/fallback.ipa',
              minOSVersion: '0.0'
            }
          ]
        }
      ]
    };

    const res = parseCustomSourcePayload(payload, 'https://example.com/source.json', 'ios');
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.apps[0].minOsVersion, '16.4');
    assert.equal(res.apps[0].installHints, undefined);
    assert.equal(res.apps[1].minOsVersion, '15.2');
    assert.equal(res.apps[1].installHints, undefined);
  });

  it('从 appPermissions.entitlements（数组与对象键）准确推导 jit 与 trollstore，且忽略 false 值', () => {
    const payload = {
      name: 'Entitlements Source',
      apps: [
        {
          name: 'DolphiniOS',
          bundleIdentifier: 'me.oatmealdome.dolphinios',
          downloadURL: 'https://example.com/dolphin.ipa',
          appPermissions: {
            entitlements: ['com.apple.security.cs.allow-jit', 'com.apple.developer.networking.wifi-info']
          }
        },
        {
          name: 'FilzaTS',
          bundleIdentifier: 'com.tigisoftware.Filza',
          downloadURL: 'https://example.com/filza.ipa',
          appPermissions: {
            entitlements: {
              'com.apple.private.security.no-sandbox': true,
              'dynamic-codesigning': false
            }
          }
        },
        {
          name: 'DualHintApp',
          bundleIdentifier: 'com.test.dual',
          downloadURL: 'https://example.com/dual.ipa',
          appPermissions: {
            entitlements: ['dynamic-codesigning', 'platform-application']
          }
        },
        {
          name: 'NormalApp',
          bundleIdentifier: 'com.test.normal',
          downloadURL: 'https://example.com/normal.ipa',
          appPermissions: {
            entitlements: ['get-task-allow', 'aps-environment']
          }
        }
      ]
    };

    const res = parseCustomSourcePayload(payload, 'https://example.com/ent.json', 'ios');
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.deepEqual(res.apps[0].installHints, ['jit']);
    assert.deepEqual(res.apps[1].installHints, ['trollstore']);
    assert.deepEqual(res.apps[2].installHints, ['trollstore', 'jit']);
    assert.equal(res.apps[3].installHints, undefined);
  });

  it('.tipa 链接自动识别为直装包并推导 trollstore 提示，普通 .ipa 不生成多余提示', () => {
    const payload = {
      name: 'Tipa Source',
      apps: [
        {
          name: 'TrollFools',
          bundleIdentifier: 'wiki.qaq.TrollFools',
          downloadURL: 'https://github.com/Lessica/TrollFools/releases/download/v2.0/TrollFools.tipa?ref=1'
        },
        {
          name: 'PlainApp',
          bundleIdentifier: 'com.test.plain',
          downloadURL: 'https://example.com/plain.ipa#v1'
        }
      ]
    };

    const res = parseCustomSourcePayload(payload, 'https://example.com/tipa.json', 'ios');
    assert.equal(res.ok, true);
    if (!res.ok) return;

    assert.equal(res.apps[0].channels[0].action, 'ipa');
    assert.deepEqual(res.apps[0].installHints, ['trollstore']);
    assert.equal(res.apps[1].channels[0].action, 'ipa');
    assert.equal(res.apps[1].installHints, undefined);

    // Direct helper check for catalog/GitHub .tipa apps without pre-populated installHints
    assert.deepEqual(
      getAppInstallHints(
        {
          channels: [
            {
              kind: 'official',
              action: 'ipa',
              label: 'GitHub',
              url: 'https://github.com/foo/bar/releases/download/v1.0/Bar.tipa',
              lastCheckedAt: '2026-01-01T00:00:00Z',
              status: 'ok'
            }
          ]
        }
      ),
      ['trollstore']
    );
    assert.deepEqual(
      deriveInstallHints({
        downloadUrl: 'https://example.com/app.ipa',
        entitlements: ['com.apple.private.skip-library-validation']
      }),
      ['trollstore']
    );
    assert.equal(
      deriveInstallHints({ downloadUrl: 'https://example.com/app.ipa' }),
      undefined
    );
  });

  it('trollstore 提示条目主按钮自动路由至 trollstore，普通 .ipa 与仅 jit 保持用户默认签名器', () => {
    // Plain .ipa or undefined hints keep user preference
    assert.equal(resolvePrimarySignerId('lcsign', undefined), 'lcsign');
    assert.equal(resolvePrimarySignerId('sidestore', []), 'sidestore');
    assert.equal(resolvePrimarySignerId('feather', ['jit']), 'feather');

    // Direct trollstore hint or combined hints auto-route to trollstore
    assert.equal(resolvePrimarySignerId('lcsign', ['trollstore']), 'trollstore');
    assert.equal(resolvePrimarySignerId('sidestore', ['trollstore', 'jit']), 'trollstore');
    assert.equal(resolvePrimarySignerId('custom', ['trollstore']), 'trollstore');

    // End-to-end with .tipa and private entitlement derivation
    const tipaHints = getAppInstallHints({
      channels: [
        {
          kind: 'official',
          action: 'ipa',
          label: 'GitHub',
          url: 'https://github.com/foo/bar/releases/download/v1.0/Bar.tipa',
          lastCheckedAt: '2026-01-01T00:00:00Z',
          status: 'ok'
        }
      ]
    });
    assert.equal(resolvePrimarySignerId('lcsign', tipaHints), 'trollstore');

    const entitlementHints = deriveInstallHints({
      downloadUrl: 'https://example.com/app.ipa',
      entitlements: ['com.apple.private.skip-library-validation']
    });
    assert.equal(resolvePrimarySignerId('altstore', entitlementHints), 'trollstore');

    const plainIpaHints = getAppInstallHints({
      channels: [
        {
          kind: 'official',
          action: 'ipa',
          label: 'GitHub',
          url: 'https://github.com/foo/bar/releases/download/v1.0/Bar.ipa',
          lastCheckedAt: '2026-01-01T00:00:00Z',
          status: 'ok'
        }
      ]
    });
    assert.equal(resolvePrimarySignerId('sidestore', plainIpaHints), 'sidestore');
  });
});



