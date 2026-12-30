export type RadarBadge = 'rising';

export interface RadarChannelLike {
  releasedAt?: string;
}

export interface RadarAppInput {
  canonicalId?: string;
  stars?: number;
  downloads?: number;
  starsDelta7d?: number;
  versionDate?: string;
  updatedAt?: string;
  radarBadge?: RadarBadge;
  channels?: RadarChannelLike[];
}

export interface RadarScoreOptions {
  /** Reference timestamp (ms, ISO string, or Date). Defaults to Date.now(). */
  now?: number | string | Date;
  /** YYYY-MM-DD key used for deterministic daily ±3% perturbation. */
  dateKey?: string;
  /** Optional explicit 7-day star delta overriding app.starsDelta7d. */
  starsDelta7d?: number;
  /** Enable deterministic ±3% daily jitter (default: true). */
  jitter?: boolean;
}

export interface StarsHistorySnapshot {
  schemaVersion: number;
  /** Map of YYYY-MM-DD -> { [canonicalId]: stars } */
  days: Record<string, Record<string, number>>;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_MISSING_DAYS = 180;
const STALE_PENALTY_DAYS = 365;
const RISING_MIN_DELTA = 20;
const RISING_TOP_RATIO = 0.1;
const DAILY_JITTER_AMPLITUDE = 0.03;

function resolveNowMs(now?: number | string | Date): number {
  if (now instanceof Date) {
    const t = now.getTime();
    return Number.isFinite(t) ? t : Date.now();
  }
  if (typeof now === 'number') {
    return Number.isFinite(now) ? now : Date.now();
  }
  if (typeof now === 'string' && now.trim()) {
    const parsed = Date.parse(now);
    return Number.isFinite(parsed) ? parsed : Date.now();
  }
  return Date.now();
}

/** Format a local calendar date key YYYY-MM-DD (or UTC date prefix if ISO date string given). */
export function formatRadarDateKey(now?: number | string | Date): string {
  if (typeof now === 'string' && /^\d{4}-\d{2}-\d{2}/.test(now.trim())) {
    return now.trim().slice(0, 10);
  }
  const d = new Date(resolveNowMs(now));
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Extract days elapsed since latest release; returns null if no valid timestamp exists. */
export function getDaysSinceRelease(app?: RadarAppInput | null, nowMs = Date.now()): number | null {
  if (!app || typeof app !== 'object') return null;
  const primaryReleasedAt = Array.isArray(app.channels) ? app.channels[0]?.releasedAt : undefined;
  const candidates = [app.versionDate, app.updatedAt, primaryReleasedAt];
  for (const raw of candidates) {
    if (typeof raw !== 'string' || !raw.trim()) continue;
    const ms = Date.parse(raw);
    if (Number.isFinite(ms)) {
      const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
      return Math.max(0, (safeNow - ms) / DAY_MS);
    }
  }
  return null;
}

/** Freshness component normalized to [0, 1] with 75-day half-life smooth gravity decay. */
export function computeFreshnessNorm(daysSinceRelease: number | null): number {
  const d =
    typeof daysSinceRelease === 'number' && Number.isFinite(daysSinceRelease) && daysSinceRelease >= 0
      ? daysSinceRelease
      : DEFAULT_MISSING_DAYS;
  return 1 / (1 + Math.pow(d / 75, 1.35));
}

/** Logarithmic star baseline normalized to [0, 1] using log10(max(stars, 0) + 10). */
export function computeStarsNorm(stars?: number): number {
  const safeStars = typeof stars === 'number' && Number.isFinite(stars) && stars > 0 ? stars : 0;
  const logVal = Math.log10(Math.max(safeStars, 0) + 10);
  // log10(10) = 1.0 (0 stars) -> 0.0; log10(100010) ≈ 5.0 (100k stars) -> 1.0
  return Math.min(1, Math.max(0, (logVal - 1) / 4));
}

/** Logarithmic package downloads normalized to [0, 1] using log10(max(downloads, 0) + 10). */
export function computeDownloadsNorm(downloads?: number): number {
  const safeDownloads =
    typeof downloads === 'number' && Number.isFinite(downloads) && downloads > 0 ? downloads : 0;
  const logVal = Math.log10(Math.max(safeDownloads, 0) + 10);
  // log10(10) = 1.0 (0 downloads) -> 0.0; log10(1000010) ≈ 6.0 (1M downloads) -> 1.0
  return Math.min(1, Math.max(0, (logVal - 1) / 5));
}

/**
 * 7-day star growth velocity normalized to [0, 1].
 * Combines 7d absolute star gain and smoothed relative growth rate to lift surging dark horses.
 * Degrades cleanly to 0 when snapshot history is absent.
 */
export function computeVelocityNorm(stars?: number, starsDelta7d?: number): number {
  if (typeof starsDelta7d !== 'number' || !Number.isFinite(starsDelta7d) || starsDelta7d <= 0) {
    return 0;
  }
  const safeStars = typeof stars === 'number' && Number.isFinite(stars) && stars > 0 ? stars : 0;
  const prevStars = Math.max(0, safeStars - starsDelta7d);

  const absNorm = Math.min(1, Math.log10(starsDelta7d + 1) / Math.log10(201));
  const growthRate = starsDelta7d / (prevStars + 50);
  const relNorm = 1 - Math.exp(-growthRate * 6);
  const noiseGate = Math.min(1, starsDelta7d / 5);

  return Math.min(1, Math.max(0, (0.5 * absNorm + 0.5 * relNorm) * noiseGate));
}

/** Deterministic daily perturbation in [-0.03, +0.03] from YYYY-MM-DD and canonicalId. */
export function dailyJitterFactor(canonicalId: string, dateKey: string): number {
  const seed = `${dateKey}::${String(canonicalId || '').trim().toLowerCase()}`;
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const unit = ((hash >>> 0) / 4294967295) * 2 - 1;
  return unit * DAILY_JITTER_AMPLITUDE;
}

/**
 * Compute anti-star-worship composite Radar Score v2:
 * - 30% Logarithmic star baseline
 * - 25% Logarithmic package downloads (90d / latest release asset downloads)
 * - 30% Release freshness (75-day half-life smooth gravity decay)
 * - 15% 7-day star growth velocity (absolute + relative growth)
 * - Abandonment penalty (>365 days without update sinks to bottom)
 * - Deterministic ±3% daily perturbation by YYYY-MM-DD + canonicalId
 */
export function computeRadarScore(app?: RadarAppInput | null, opts?: RadarScoreOptions): number {
  const safeApp: RadarAppInput = app && typeof app === 'object' ? app : {};
  const nowMs = resolveNowMs(opts?.now);
  const days = getDaysSinceRelease(safeApp, nowMs);

  const starsScore = 30 * computeStarsNorm(safeApp.stars);
  const downloadsScore = 25 * computeDownloadsNorm(safeApp.downloads);
  const freshnessScore = 30 * computeFreshnessNorm(days);
  const resolvedDelta =
    typeof opts?.starsDelta7d === 'number' && Number.isFinite(opts.starsDelta7d)
      ? opts.starsDelta7d
      : safeApp.starsDelta7d;
  const velocityScore = 15 * computeVelocityNorm(safeApp.stars, resolvedDelta);

  let score = starsScore + downloadsScore + freshnessScore + velocityScore;

  // Heavy penalty for apps unmaintained > 365 days so abandoned high-star repos sink to bottom
  if (days !== null && days > STALE_PENALTY_DAYS) {
    const yearsOver = (days - STALE_PENALTY_DAYS) / STALE_PENALTY_DAYS;
    score = score * (0.12 / (1 + yearsOver));
  }

  // Ensure a small positive baseline so even zero-field items receive deterministic daily jitter
  score = Math.max(0.05, score);

  if (opts?.jitter !== false) {
    const dateKey =
      typeof opts?.dateKey === 'string' && opts.dateKey.trim()
        ? opts.dateKey.trim()
        : formatRadarDateKey(opts?.now ?? nowMs);
    const jitter = dailyJitterFactor(safeApp.canonicalId || '', dateKey);
    score = score * (1 + jitter);
  }

  return Number.isFinite(score) ? score : 0;
}

function parseUtcDateKeyMs(dateKey: string): number | null {
  if (typeof dateKey !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return null;
  const ms = Date.parse(`${dateKey}T00:00:00.000Z`);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Compute 7-day star gain for a canonicalId against prior days (< todayDateKey) in stars-history.
 * Returns undefined when no historical baseline exists yet.
 */
export function computeStarsDelta7dFromHistory(
  canonicalId: string | undefined,
  currentStars: number | undefined,
  history: StarsHistorySnapshot | null | undefined,
  todayDateKey: string
): number | undefined {
  if (
    !canonicalId ||
    typeof currentStars !== 'number' ||
    !Number.isFinite(currentStars) ||
    currentStars < 0 ||
    !history ||
    typeof history !== 'object' ||
    !history.days ||
    typeof history.days !== 'object'
  ) {
    return undefined;
  }

  const todayMs = parseUtcDateKeyMs(todayDateKey);
  if (todayMs === null) return undefined;

  const key = canonicalId.trim();
  let bestBaseline: number | undefined;
  let bestDistance = Infinity;
  let bestDaysDiff = 0;

  for (const [dayKey, record] of Object.entries(history.days)) {
    if (dayKey >= todayDateKey || !record || typeof record !== 'object') continue;
    const dayMs = parseUtcDateKeyMs(dayKey);
    if (dayMs === null) continue;
    const daysDiff = Math.round((todayMs - dayMs) / DAY_MS);
    if (daysDiff < 1 || daysDiff > 14) continue;

    const pastStars = record[key];
    if (typeof pastStars !== 'number' || !Number.isFinite(pastStars) || pastStars < 0) continue;

    const dist = Math.abs(daysDiff - 7);
    if (dist < bestDistance || (dist === bestDistance && daysDiff > bestDaysDiff)) {
      bestDistance = dist;
      bestDaysDiff = daysDiff;
      bestBaseline = pastStars;
    }
  }

  if (bestBaseline === undefined) return undefined;
  const rawGain = Math.max(0, currentStars - bestBaseline);
  if (rawGain === 0) return 0;
  if (bestDaysDiff > 7) {
    return Math.round(rawGain * (7 / bestDaysDiff));
  }
  if (bestDaysDiff < 7) {
    // Smoothly extrapolate shorter snapshot spans (<7d) to 7d equivalent with a 3x multiplier cap
    // so 1-2 day fluctuations do not spike wildly.
    const smoothFactor = Math.min(3, 7 / bestDaysDiff);
    return Math.round(rawGain * smoothFactor);
  }
  return Math.round(rawGain);
}

/**
 * Evaluate a catalog batch to produce static heatScore, starsDelta7d, and scarce radarBadge:
 * - 'rising': top 10% by 7d velocity AND starsDelta7d >= 20
 */
export function evaluateCatalogRadar<T extends RadarAppInput>(
  items: readonly T[],
  opts?: {
    now?: number | string | Date;
    dateKey?: string;
    history?: StarsHistorySnapshot | null;
  }
): Array<{ heatScore: number; starsDelta7d?: number; radarBadge?: RadarBadge }> {
  if (!Array.isArray(items) || items.length === 0) return [];
  const nowMs = resolveNowMs(opts?.now);
  const dateKey =
    typeof opts?.dateKey === 'string' && opts.dateKey.trim()
      ? opts.dateKey.trim()
      : new Date(nowMs).toISOString().slice(0, 10);

  const deltas: Array<number | undefined> = items.map((item) => {
    if (typeof item?.starsDelta7d === 'number' && Number.isFinite(item.starsDelta7d)) {
      return Math.max(0, Math.round(item.starsDelta7d));
    }
    return computeStarsDelta7dFromHistory(item?.canonicalId, item?.stars, opts?.history, dateKey);
  });

  const velocities = items.map((item, idx) => ({
    idx,
    delta: deltas[idx] ?? 0,
    vel: computeVelocityNorm(item?.stars, deltas[idx])
  }));

  const risingCutoffCount = Math.max(1, Math.ceil(items.length * RISING_TOP_RATIO));
  const risingIndices = new Set(
    [...velocities]
      .filter((v) => v.delta >= RISING_MIN_DELTA && v.vel > 0)
      .sort((a, b) => b.vel - a.vel || b.delta - a.delta || a.idx - b.idx)
      .slice(0, risingCutoffCount)
      .map((v) => v.idx)
  );

  return items.map((item, idx) => {
    const starsDelta7d = deltas[idx];
    const rawScore = computeRadarScore(item, {
      now: nowMs,
      dateKey,
      starsDelta7d
    });
    const heatScore = Math.round(rawScore * 100) / 100;
    const radarBadge: RadarBadge | undefined = risingIndices.has(idx) ? 'rising' : undefined;

    return {
      heatScore,
      ...(typeof starsDelta7d === 'number' ? { starsDelta7d } : {}),
      ...(radarBadge ? { radarBadge } : {})
    };
  });
}

/**
 * Merge current catalog stars into a 14-day sliding snapshot object (sorted keys for clean git diffs).
 */
export function updateStarsHistorySnapshot(
  prevHistory: StarsHistorySnapshot | null | undefined,
  items: readonly RadarAppInput[],
  todayDateKey: string,
  keepDays = 14
): StarsHistorySnapshot {
  const todayMs = parseUtcDateKeyMs(todayDateKey);
  const existingDays =
    prevHistory && typeof prevHistory === 'object' && prevHistory.days && typeof prevHistory.days === 'object'
      ? prevHistory.days
      : {};

  const mergedToday: Record<string, number> = {
    ...(existingDays[todayDateKey] && typeof existingDays[todayDateKey] === 'object'
      ? existingDays[todayDateKey]
      : {})
  };

  for (const item of items) {
    const cid = typeof item?.canonicalId === 'string' ? item.canonicalId.trim() : '';
    const stars = item?.stars;
    if (!cid || typeof stars !== 'number' || !Number.isFinite(stars) || stars <= 0) continue;
    mergedToday[cid] = Math.round(stars);
  }

  const candidateDayKeys = new Set([...Object.keys(existingDays), todayDateKey]);
  const validDayKeys = [...candidateDayKeys]
    .filter((dayKey) => {
      const ms = parseUtcDateKeyMs(dayKey);
      if (ms === null) return false;
      if (todayMs === null) return true;
      const diffDays = Math.round((todayMs - ms) / DAY_MS);
      return diffDays >= 0 && diffDays < keepDays;
    })
    .sort()
    .slice(-keepDays);

  const nextDays: Record<string, Record<string, number>> = {};
  for (const dayKey of validDayKeys) {
    const rawMap = dayKey === todayDateKey ? mergedToday : existingDays[dayKey];
    if (!rawMap || typeof rawMap !== 'object') continue;
    const sortedEntries = Object.entries(rawMap)
      .filter(([, v]) => typeof v === 'number' && Number.isFinite(v) && v > 0)
      .sort(([a], [b]) => a.localeCompare(b));
    if (sortedEntries.length > 0) {
      nextDays[dayKey] = Object.fromEntries(sortedEntries);
    }
  }

  return {
    schemaVersion: 1,
    days: nextDays
  };
}
