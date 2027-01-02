export type Platform = 'ios' | 'android' | 'windows' | 'macos';
export type SupportedPlatform = 'ios' | 'android' | 'macos' | 'windows' | 'linux';
export const SUPPORTED_PLATFORM_LABELS: Record<SupportedPlatform, string> = {
  ios: 'iOS',
  android: 'Android',
  macos: 'macOS',
  windows: 'Windows',
  linux: 'Linux'
};
export type AppCategory = 'media' | 'tool' | 'proxy' | 'game' | 'other';
export type RadarBadge = 'rising';
export type InstallHint = 'trollstore' | 'jit';
export type EnhancementKind = 'checkin' | 'adblock' | 'network';

export interface MirrorSource {
  id: string;
  name: string;
  prefix: string;
}

export interface OnboardingRecItem {
  id: string;
  title: string;
  badge: string;
  priceHint: string;
  riskNote: string;
  summary: string;
  guideSlug?: string;
  url?: string;
}

export interface PresetSourceItem {
  id: string;
  name: string;
  url: string;
  platform: 'ios' | 'android';
  summary: string;
  summaryEn?: string;
}

export interface SiteConfig {
  schemaVersion?: number;
  generatedAt?: string;
  minAppVersion?: string;
  version: number;
  brandLeft: string;
  brandRight: string;
  slogan: string;
  curatorName: string;
  appVersion: string;
  siteUrl?: string;
  repoUrl: string;
  telegramChannelUrl?: string;
  telegramFeedbackUrl?: string;
  telegramGroupUrl?: string;
  telegramNote?: string;
  telegramBotUsername?: string;
  telegramBotNote?: string;
  mirrors: MirrorSource[];
  onboardingRecs?: {
    iosCert: OnboardingRecItem[];
  };
  presetSources?: PresetSourceItem[];
  cfBeaconToken?: string;
  analytics?: {
    cfBeaconToken?: string;
  };
  aboutText: string;
  termsSummary: string;
  privacySummary: string;
}

export interface Channel {
  kind: 'official' | 'altsource' | 'post';
  action: 'ipa' | 'apk' | 'repo' | 'page';
  label: string;
  url: string;
  releaseUrl?: string;
  version?: string;
  releasedAt?: string;
  sizeBytes?: number;
  sha256?: string;
  lastCheckedAt: string;
  status: 'ok' | 'broken' | 'unknown';
}

export interface AppEntry {
  canonicalId: string;
  platform: Platform;
  name: string;
  author?: string;
  repoUrl?: string;
  telegramUrl?: string;
  bundleId?: string;
  iconUrl?: string;
  summary: string;
  summaryEn?: string;
  releaseNotes?: string;
  hasReleaseNotes?: boolean;
  category: AppCategory;
  featured: boolean;
  isOfficial?: boolean;
  archived?: boolean;
  stars?: number;
  downloads?: number;
  starsDelta7d?: number;
  heatScore?: number;
  radarBadge?: RadarBadge;
  versionDate?: string;
  updatedAt?: string;
  latestVersion?: string;
  minOsVersion?: string;
  installHints?: InstallHint[];
  requiresComputer?: boolean;
  guideSlug?: string;
  supportedPlatforms?: SupportedPlatform[];
  channels: Channel[];
}

export interface AppsResponse {
  schemaVersion?: number;
  generatedAt?: string;
  minAppVersion?: string;
  version: number;
  updatedAt: string;
  items: AppEntry[];
}

export interface AppCollection {
  id: string;
  title: string;
  titleEn: string;
  subtitle: string;
  subtitleEn: string;
  appIds: string[];
}

export interface CollectionsConfig {
  schemaVersion: number;
  updatedAt: string;
  ios: AppCollection[];
}

export type EnhancementGroup = 'script-repo' | 'net-aggregate';

export interface EnhancementEntry {
  canonicalId: string;
  name: string;
  author?: string;
  kind: EnhancementKind;
  group?: EnhancementGroup;
  summary: string;
  tools: Array<'Surge' | 'Loon' | 'Quantumult X'>;
  moduleUrl: string;
  repoUrl: string;
  updatedAt: string;
}

export interface EnhancementsResponse {
  schemaVersion?: number;
  generatedAt?: string;
  minAppVersion?: string;
  version: number;
  updatedAt: string;
  items: EnhancementEntry[];
}

export type FavoriteType = 'feed' | 'app' | 'guide' | 'docker' | 'enhancement';

export interface FavoriteSnapshot {
  title: string;
  summary: string;
  summaryEn?: string;
  category: string;
  url?: string;
  iconUrl?: string;
  version?: string;
  stars?: number;
  sizeBytes?: number;
  updatedAt?: string;
  author?: string;
  repoUrl?: string;
  telegramUrl?: string;
  isOfficial?: boolean;
  archiveMonth?: string;
  keyPoints?: string[];
  background?: string;
  sourceName?: string;
  publishedAt?: string;
  feedId?: string;
  targetId?: string;
}

export interface FavoriteRecord {
  canonicalId: string;
  type: FavoriteType;
  id: string;
  starred: boolean;
  savedAt: string;
  trackedVersion?: string;
  downloadedVersion?: string;
  downloadedAt?: string;
  ignoredVersion?: string;
  pinned?: boolean;
  pinnedAt?: string;
  trackingPaused?: boolean;
  snapshot: FavoriteSnapshot;
}

export type CustomSourceKind = 'altsource' | 'fdroid' | 'polaris' | 'newworld';

export interface CustomSource {
  id: string;
  name: string;
  url: string;
  kind: CustomSourceKind;
  platform: Platform;
  addedAt: string;
  iconUrl?: string;
  tintColor?: string;
}

export type ThemeMode = 'dark' | 'light' | 'system';
export type LanguagePref = 'auto' | 'zh-CN' | 'en';
export type ResolvedLocale = 'zh-CN' | 'en';
export type OnboardingStatus = 'pending' | 'done' | 'skipped';
export type AppIconTheme = 'pro' | 'piggy';
export type IosSignerId =
  | 'lcsign'
  | 'feather'
  | 'sidestore'
  | 'altstore'
  | 'trollstore'
  | 'livecontainer'
  | 'custom';

export interface CustomSignerConfig {
  name: string;
  template: string;
}

export interface UserPrefs {
  theme: ThemeMode;
  language?: LanguagePref;
  defaultHomeTab?: 'apps' | 'favorites';
  appIcon?: AppIconTheme;
  defaultSigner?: IosSignerId;
  customSigner?: CustomSignerConfig | null;
  platform: Platform;
  onboarding: {
    appsIos: OnboardingStatus;
    appsAndroid: OnboardingStatus;
    selfhost: OnboardingStatus;
  };
  mirror: {
    enabled: boolean;
    mode?: 'auto' | 'manual';
    activeMirrorId: string;
    customPrefix: string;
  };
  telegramOverride?: {
    channelUrl: string;
    feedbackUrl: string;
  };
  /** 历史兼容字段（Polaris 已移除 Bot 假绑定入口） */
  botRemindersEnabled?: boolean;
  /** 原生壳本地更新通知开关（仅具备 LocalNotifications 能力时展示） */
  localUpdateNotifyEnabled?: boolean;
  /** 面向 SideStore / AltStore 用户的 6 天重签提醒开关 */
  resignReminderEnabled?: boolean;
  /** 最近一次在 Polaris 内点击转签唤起签名工具的时间（ISO 字符串） */
  lastSignedAt?: string;
}

export interface ExportPayloadV3 {
  version: 3;
  exportedAt: string;
  prefs: UserPrefs;
  syncMeta: {
    provider: 'none' | 'gist' | 'webdav';
    lastSyncedAt: string | null;
  };
  favorites: FavoriteRecord[];
  customSources: CustomSource[];
}

export interface ExportPayloadV4 {
  app: 'polaris';
  version: 4;
  exportedAt: string;
  prefs: UserPrefs;
  syncMeta: {
    provider: 'none' | 'gist' | 'webdav';
    lastSyncedAt: string | null;
  };
  favorites: FavoriteRecord[];
  customSources: CustomSource[];
}

export interface GuideSummary {
  slug: string;
  title: string;
  summary: string;
  category: 'media' | 'selfhost' | 'proxy' | 'sideload' | 'game';
  difficulty: 1 | 2 | 3;
  minutes: number;
  updatedAt: string;
  cover: string;
  aiPrompt?: string;
  tags?: string[];
  featured?: boolean;
}

export const APP_CATEGORY_META: Record<
  AppCategory,
  { label: string; bg: string; fg: string; border: string }
> = {
  media: {
    label: '媒体',
    bg: 'rgba(168, 85, 247, 0.16)',
    fg: '#c084fc',
    border: 'rgba(168, 85, 247, 0.34)'
  },
  tool: {
    label: '工具',
    bg: 'rgba(59, 130, 246, 0.16)',
    fg: '#60a5fa',
    border: 'rgba(59, 130, 246, 0.34)'
  },
  proxy: {
    label: '网络',
    bg: 'rgba(6, 182, 212, 0.16)',
    fg: '#22d3ee',
    border: 'rgba(6, 182, 212, 0.34)'
  },
  game: {
    label: '游戏',
    bg: 'rgba(34, 197, 94, 0.16)',
    fg: '#4ade80',
    border: 'rgba(34, 197, 94, 0.34)'
  },
  other: {
    label: '其他',
    bg: 'rgba(100, 116, 139, 0.16)',
    fg: '#94a3b8',
    border: 'rgba(100, 116, 139, 0.34)'
  }
};

export const ENHANCEMENT_KIND_LABELS: Record<EnhancementKind, string> = {
  checkin: '签到自动化',
  adblock: '去广告规则',
  network: '网络优化'
};

export const ENHANCEMENT_GROUP_LABELS: Record<EnhancementGroup, string> = {
  'script-repo': '脚本仓库',
  'net-aggregate': '网络聚合脚本'
};

export const DIFFICULTY_LABELS: Record<1 | 2 | 3, string> = {
  1: '入门',
  2: '进阶',
  3: '硬核'
};
