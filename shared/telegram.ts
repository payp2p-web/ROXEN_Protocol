export interface TelegramWebAppApi {
  initData: string;
  initDataUnsafe?: {
    start_param?: string;
    user?: {
      id?: number;
      first_name?: string;
      last_name?: string;
      username?: string;
      photo_url?: string;
    };
  };
  ready: () => void;
  expand: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  openLink?: (url: string) => void;
  openTelegramLink?: (url: string) => void;
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebAppApi;
    };
  }
}

export function getTelegramWebApp(): TelegramWebAppApi | null {
  if (typeof window === 'undefined') return null;
  return window.Telegram?.WebApp ?? null;
}

export function initTelegramMiniApp(): void {
  const tg = getTelegramWebApp();
  if (!tg) return;
  try {
    tg.ready();
    tg.expand();
    tg.setHeaderColor?.('#04061E');
    tg.setBackgroundColor?.('#04061E');
  } catch {
    // Ignore unsupported WebApp styling methods
  }
}

export function getTelegramInitData(): string {
  return getTelegramWebApp()?.initData?.trim() || '';
}

export function getTelegramStartParam(): string {
  const fromUnsafe = getTelegramWebApp()?.initDataUnsafe?.start_param?.trim() || '';
  if (fromUnsafe) return fromUnsafe;
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    return (params.get('tgWebAppStartParam') || params.get('startapp') || '').trim();
  }
  return '';
}

export function openExternalSafe(url: string): void {
  const clean = url.trim();
  if (!clean) return;
  const tg = getTelegramWebApp();
  if (/^https:\/\/t\.me\//i.test(clean) && tg?.openTelegramLink) {
    tg.openTelegramLink(clean);
    return;
  }
  if (tg?.openLink) {
    tg.openLink(clean);
    return;
  }
  if (typeof window !== 'undefined') {
    window.location.assign(clean);
  }
}
