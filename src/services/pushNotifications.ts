import { Capacitor } from '@capacitor/core';
import { supabase, isSupabaseConfigured } from './supabaseClient';

/**
 * Push notifications (native only for now).
 *
 * Flow: request permission -> register with APNs/FCM -> send the device
 * token to our server (POST /api/push/register, authenticated) so the
 * backend can target stolen-gear alerts and message notifications.
 *
 * Still required before this delivers anything (Declan's accounts):
 * - Android: Firebase project + google-services.json in android/app/
 * - iOS: APNs key/certificate in the Apple Developer account + Push
 *   capability in Xcode, and a server-side sender (FCM/APNs) that reads
 *   the registered tokens.
 * Web push is intentionally not enabled yet: it needs VAPID keys and a
 * push subscription endpoint; the PWA service worker is ready for it.
 */

export interface PushPayload {
  type?: 'stolen' | 'message' | string;
  [key: string]: unknown;
}

const TOKEN_STORAGE_KEY = 'crafted_push_token';

async function sendTokenToServer(token: string): Promise<void> {
  try {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    /* storage unavailable */
  }
  if (!isSupabaseConfigured()) return;
  try {
    const { data } = await supabase.auth.getSession();
    const accessToken = data.session?.access_token;
    if (!accessToken) return; // will be sent again on next login/init
    await fetch('/api/push/register', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ token, platform: Capacitor.getPlatform() }),
    });
  } catch (err) {
    console.warn('[push] token registration with server failed:', err);
  }
}

let initialised = false;

/**
 * Initialise push on native. `onNotification` receives the data payload
 * when a notification arrives in the foreground or is tapped.
 * Safe no-op on web and when permission is denied.
 */
export async function initPushNotifications(
  onNotification: (payload: PushPayload) => void
): Promise<'registered' | 'denied' | 'unsupported'> {
  if (!Capacitor.isNativePlatform() || initialised) {
    return Capacitor.isNativePlatform() ? 'registered' : 'unsupported';
  }
  initialised = true;

  try {
    const { PushNotifications } = await import('@capacitor/push-notifications');

    let permission = await PushNotifications.checkPermissions();
    if (permission.receive === 'prompt' || permission.receive === 'prompt-with-rationale') {
      permission = await PushNotifications.requestPermissions();
    }
    if (permission.receive !== 'granted') return 'denied';

    await PushNotifications.addListener('registration', (token) => {
      void sendTokenToServer(token.value);
    });
    await PushNotifications.addListener('registrationError', (err) => {
      console.warn('[push] registration error:', err);
    });
    await PushNotifications.addListener('pushNotificationReceived', (notification) => {
      onNotification((notification.data || {}) as PushPayload);
    });
    await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
      onNotification((action.notification.data || {}) as PushPayload);
    });

    await PushNotifications.register();
    return 'registered';
  } catch (err) {
    console.warn('[push] init failed:', err);
    return 'unsupported';
  }
}
