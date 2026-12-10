export interface TelegramWebAppUnsafeUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  language_code?: string;
}

export interface TelegramWebAppInstance {
  initData?: string;
  initDataUnsafe?: {
    user?: TelegramWebAppUnsafeUser;
    start_param?: string;
  };
  platform?: string;
  colorScheme?: 'light' | 'dark';
  ready?: () => void;
  expand?: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  openTelegramLink?: (url: string) => void;
  openLink?: (url: string) => void;
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebAppInstance;
    };
  }
}

export function getTelegramWebApp(): TelegramWebAppInstance | null {
  if (typeof window === 'undefined') return null;
  return window.Telegram?.WebApp ?? null;
}

export function getTelegramInitData(): string {
  const tg = getTelegramWebApp();
  return (tg?.initData || '').trim();
}

export function getTelegramStartParam(): string {
  const tg = getTelegramWebApp();
  return (tg?.initDataUnsafe?.start_param || '').trim();
}

export function isTelegramMiniApp(): boolean {
  return Boolean(getTelegramInitData());
}

export function initTelegramMiniApp(): void {
  const tg = getTelegramWebApp();
  if (!tg) return;
  try {
    tg.ready?.();
    tg.expand?.();
    tg.setHeaderColor?.('#04061E');
    tg.setBackgroundColor?.('#04061E');
  } catch {
    // Ignore SDK styling call errors in unsupported Telegram clients
  }
}

function triggerAnchorNavigation(url: string): void {
  if (typeof document === 'undefined') return;
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

export function openTelegramLink(url: string): void {
  const clean = url.trim();
  if (!/^https:\/\/(t\.me|telegram\.me)\//i.test(clean) && !/^https:\/\//i.test(clean)) {
    return;
  }
  const tg = getTelegramWebApp();
  if (tg?.openTelegramLink && /^https:\/\/(t\.me|telegram\.me)\//i.test(clean)) {
    tg.openTelegramLink(clean);
    return;
  }
  triggerAnchorNavigation(clean);
}

export function openExternalLink(url: string): void {
  const clean = url.trim();
  if (!/^https:\/\//i.test(clean)) {
    return;
  }
  if (/^https:\/\/(t\.me|telegram\.me)\//i.test(clean)) {
    openTelegramLink(clean);
    return;
  }
  const tg = getTelegramWebApp();
  if (tg?.openLink) {
    tg.openLink(clean);
    return;
  }
  triggerAnchorNavigation(clean);
}
