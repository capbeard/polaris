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
  '@capacitor/core': 'export const Capacitor = { isNativePlatform: () => false, getPlatform: () => "web" }; export const CapacitorHttp = { get: async () => ({ status: 0, data: null }) };',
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
  formatVersionBadge,
  isPrereleaseVersion,
  isVersionUpdatePending,
  normalizeVersionTag
} = await import('@/lib/mirror');
const { cleanReleaseNotesText, tokenizeInlineMarkdown } = await import('@/lib/githubReleases');
const { parseCustomSourcePayload } = await import('@/lib/altsource');
const { sanitizeTelegramUrl } = await import('@/lib/url');
const {
  computeRadarScore,
  computeStarsDelta7dFromHistory,
  evaluateCatalogRadar,
  updateStarsHistorySnapshot
} = await import('@/lib/radar');
const { sortAppsByRadar } = await import('@/lib/data');
const {
  exportBackupJson,
  getDefaultPrefs,
  getFavorites,
  getGitHubToken,
  getPrefs,
  importBackupJson,
  savePrefs,
  setGitHubToken,
  toggleFavorite,
  toggleFavoriteTrackingPaused
} = await import('@/lib/storage');

beforeEach(() => {
  memLocal.clear();
  memSession.clear();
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

  it('解析 Polaris JSON items 并识别 Android .apk', () => {
    const res = parseCustomSourcePayload(
      {
        name: 'Polaris Feed',
        items: [
          {
            canonicalId: 'android:org.demo.app',
            name: 'DemoAPK',
            channels: [
              {
                url: 'https://github.com/org/demo/releases/download/v2.0.0/demo-arm64-v8a.apk',
                version: '2.0.0'
              }
            ],
            summary: '安卓测试包'
          }
        ]
      },
      'https://example.com/polaris.json',
      'ios'
    );
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.apps.length, 1);
      assert.equal(res.apps[0].platform, 'android');
      assert.equal(res.apps[0].channels[0].action, 'apk');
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
      surgingSameAgeScore - steadyScore >= 15,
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

describe('7. 通知与提醒偏好默认值及老用户配置兼容', () => {
  it('新用户默认关闭应用更新提醒与 6 天重签提醒，老用户已开启配置保持兼容', () => {
    const defaults = getDefaultPrefs();
    assert.equal(defaults.localUpdateNotifyEnabled, false);
    assert.equal(defaults.resignReminderEnabled, false);

    const freshPrefs = getPrefs();
    assert.equal(freshPrefs.localUpdateNotifyEnabled, false);
    assert.equal(freshPrefs.resignReminderEnabled, false);

    // 模拟老用户此前已开启两项提醒，确认读写与重新读取不会丢失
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
