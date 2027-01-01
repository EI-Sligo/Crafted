import { Capacitor } from '@capacitor/core';

/**
 * Native (Capacitor) helpers with web fallbacks. Every function is safe to
 * call in a plain browser: native plugins are only touched when running
 * inside the iOS/Android shell.
 */

export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

export function nativePlatform(): string {
  return Capacitor.getPlatform(); // 'ios' | 'android' | 'web'
}

/** Status bar + splash screen setup. No-op on web. */
export async function initNativeShell(isDark = true): Promise<void> {
  if (!isNativeApp()) return;
  try {
    const [{ StatusBar, Style }, { SplashScreen }] = await Promise.all([
      import('@capacitor/status-bar'),
      import('@capacitor/splash-screen'),
    ]);
    await StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light });
    if (nativePlatform() === 'android') {
      await StatusBar.setBackgroundColor({ color: isDark ? '#0f172a' : '#ffffff' });
    }
    await SplashScreen.hide();
  } catch (err) {
    console.warn('[native] shell init failed:', err);
  }
}

export interface ShareContent {
  title?: string;
  text?: string;
  url?: string;
}

/** Share via the native sheet, Web Share API, or clipboard as a last resort. */
export async function shareContent(content: ShareContent): Promise<'shared' | 'copied' | 'cancelled'> {
  if (isNativeApp()) {
    try {
      const { Share } = await import('@capacitor/share');
      await Share.share(content);
      return 'shared';
    } catch {
      return 'cancelled';
    }
  }
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  if (nav && typeof nav.share === 'function') {
    try {
      await nav.share(content);
      return 'shared';
    } catch {
      return 'cancelled';
    }
  }
  const text = [content.title, content.text, content.url].filter(Boolean).join('\n');
  if (nav?.clipboard) {
    await nav.clipboard.writeText(text);
    return 'copied';
  }
  return 'cancelled';
}

/**
 * Take/pick a photo with the native camera and upload it via the media
 * upload service. Returns the stored URL (a local data URL only in the
 * offline demo edition), or null on web / cancellation — callers should
 * fall back to an <input type="file">. Upload failures throw so callers
 * can surface them instead of silently saving base64.
 */
export async function takePhoto(): Promise<string | null> {
  if (!isNativeApp()) return null;
  let dataUrl: string | undefined;
  try {
    const { Camera, CameraResultType, CameraSource } = await import('@capacitor/camera');
    const photo = await Camera.getPhoto({
      quality: 80,
      allowEditing: false,
      resultType: CameraResultType.DataUrl,
      source: CameraSource.Prompt, // camera or photo library
    });
    dataUrl = photo.dataUrl;
  } catch {
    return null; // user cancelled or permission denied
  }
  if (!dataUrl) return null;
  const blob = await (await fetch(dataUrl)).blob();
  const file = new File([blob], `photo-${Date.now()}.jpg`, { type: blob.type || 'image/jpeg' });
  const { uploadImageFile } = await import('./mediaUpload');
  const uploaded = await uploadImageFile(file);
  return uploaded.url;
}
