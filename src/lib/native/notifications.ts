import { LocalNotifications } from '@capacitor/local-notifications';
import { savePrefs } from '@/lib/storage';
import { toNativeRouteUrl } from './internalLinks';
import { getNativeCapabilities, isNativeApp } from './platform';

const RESIGN_REMINDER_MS = 6 * 24 * 60 * 60 * 1000;
const SUMMARY_NOTIFICATION_ID = 9001;
const RESIGN_NOTIFICATION_ID = 9002;

let listenerRegistered = false;

export async function requestLocalNotifyPermission(): Promise<
  'granted' | 'denied' | 'unavailable'
> {
  const caps = getNativeCapabilities();
  if (!caps.isNative || !caps.localNotifications) return 'unavailable';
  try {
    const curr = await LocalNotifications.checkPermissions();
    if (curr.display === 'granted') return 'granted';
    const next = await LocalNotifications.requestPermissions();
    return next.display === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'unavailable';
  }
}

/** 静默清理旧版残留的「本地更新通知」排队与已送达通知（id=9001），杜绝升级后延迟弹窗 */
async function clearLegacySummaryNotification(): Promise<void> {
  try {
    await LocalNotifications.cancel({
      notifications: [{ id: SUMMARY_NOTIFICATION_ID }]
    }).catch(() => {});

    const delivered = await LocalNotifications.getDeliveredNotifications().catch(() => null);
    const legacy = delivered?.notifications?.filter((n) => n.id === SUMMARY_NOTIFICATION_ID) ?? [];
    if (legacy.length > 0) {
      await LocalNotifications.removeDeliveredNotifications({ notifications: legacy }).catch(
        () => {}
      );
    }
  } catch {
    // Ignore cleanup errors silently
  }
}

export async function syncResignReminderSchedule(
  enabled: boolean,
  lastSignedAtIso?: string
): Promise<void> {
  const caps = getNativeCapabilities();
  if (!caps.isNative || !caps.localNotifications) return;
  try {
    await LocalNotifications.cancel({
      notifications: [{ id: RESIGN_NOTIFICATION_ID }]
    }).catch(() => {});
    if (!enabled) return;
    const baseMs = lastSignedAtIso ? Date.parse(lastSignedAtIso) : NaN;
    if (!Number.isFinite(baseMs) || baseMs <= 0) return;
    const targetMs = baseMs + RESIGN_REMINDER_MS;
    if (targetMs <= Date.now()) return;
    const perm = await LocalNotifications.checkPermissions().catch(() => null);
    if (perm?.display !== 'granted') return;
    await LocalNotifications.schedule({
      notifications: [
        {
          id: RESIGN_NOTIFICATION_ID,
          title: 'Polaris · 侧载续签提醒',
          body: '距离上次签名已满 6 天，记得打开 SideStore / AltStore 续签应用。',
          schedule: { at: new Date(targetMs) },
          extra: { route: '/favorites' }
        }
      ]
    });
  } catch {
    // Ignore local notification scheduling errors
  }
}

/** Silently record last signing time and reschedule 6-day reminder when enabled. */
export function recordSignerLaunchAndScheduleResignReminder(): void {
  const nowIso = new Date().toISOString();
  const nextPrefs = savePrefs({ lastSignedAt: nowIso });
  if (nextPrefs.resignReminderEnabled) {
    void syncResignReminderSchedule(true, nowIso);
  }
}

export function initLocalNotifications(): void {
  if (listenerRegistered || !isNativeApp()) return;
  const caps = getNativeCapabilities();
  if (!caps.localNotifications) return;
  listenerRegistered = true;

  void LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
    const route =
      (action.notification?.extra as { route?: unknown } | undefined)?.route ||
      '/favorites';
    if (typeof route === 'string' && route.startsWith('/')) {
      window.location.href = toNativeRouteUrl(route);
    }
  }).catch(() => {});

  void clearLegacySummaryNotification();
}
