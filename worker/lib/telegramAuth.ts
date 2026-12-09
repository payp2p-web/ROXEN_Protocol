import { hmacSha256Bytes, hmacSha256Hex, timingSafeEqual } from './crypto';

export interface VerifiedTelegramUser {
  telegramId: string;
  username: string;
  firstName: string;
  lastName: string;
  photoUrl: string;
  authDate: number;
  startParam: string;
  referrerMemberId: number | null;
}

export function parseReferralStartParam(rawParam?: string | null): number | null {
  if (!rawParam) return null;
  const trimmed = rawParam.trim();
  const match = /^(?:ref_)?([0-9]{1,12})$/i.exec(trimmed);
  if (!match) return null;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : null;
}

/**
 * Verifies official Telegram WebApp initData per Telegram Mini Apps documentation:
 * 1. Sort all key=value pairs (excluding "hash") alphabetically by key, joined with "\n".
 * 2. secret_key = HMAC_SHA256(key="WebAppData", data=botToken)
 * 3. expected_hash = hex(HMAC_SHA256(key=secret_key, data=data_check_string))
 * 4. Validate auth_date freshness (default maxAgeSeconds = 86400s).
 */
export async function verifyTelegramInitData(
  initData: string,
  botToken: string,
  options?: { maxAgeSeconds?: number; nowSeconds?: number },
): Promise<VerifiedTelegramUser> {
  const cleanInit = initData.trim();
  if (!cleanInit) {
    throw new Error('Missing Telegram WebApp initData.');
  }
  const token = botToken.trim();
  if (!token) {
    throw new Error('TELEGRAM_BOT_TOKEN is not configured on the server.');
  }

  const params = new URLSearchParams(cleanInit);
  const hash = params.get('hash')?.trim().toLowerCase() || '';
  if (!/^[0-9a-f]{64}$/.test(hash)) {
    throw new Error('Invalid Telegram WebApp signature format.');
  }

  const pairs: Array<[string, string]> = [];
  for (const [key, value] of params.entries()) {
    if (key === 'hash') continue;
    pairs.push([key, value]);
  }
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const dataCheckString = pairs.map(([k, v]) => `${k}=${v}`).join('\n');

  const secretKey = await hmacSha256Bytes('WebAppData', token);
  const expectedHash = (await hmacSha256Hex(secretKey, dataCheckString)).toLowerCase();

  if (!timingSafeEqual(expectedHash, hash)) {
    throw new Error('Telegram WebApp signature verification failed.');
  }

  const authDateRaw = params.get('auth_date');
  const authDate = authDateRaw ? Number.parseInt(authDateRaw, 10) : 0;
  if (!Number.isFinite(authDate) || authDate <= 0) {
    throw new Error('Missing Telegram auth_date timestamp.');
  }

  const nowSeconds = options?.nowSeconds ?? Math.floor(Date.now() / 1000);
  const maxAgeSeconds = options?.maxAgeSeconds ?? 86_400;
  if (nowSeconds - authDate > maxAgeSeconds) {
    throw new Error('Telegram session data expired. Please reopen the Mini App from Telegram.');
  }
  if (authDate - nowSeconds > 300) {
    throw new Error('Invalid future Telegram auth_date.');
  }

  const userJson = params.get('user');
  if (!userJson) {
    throw new Error('Telegram initData did not include user identity.');
  }

  let parsedUser: Record<string, unknown>;
  try {
    parsedUser = JSON.parse(userJson) as Record<string, unknown>;
  } catch {
    throw new Error('Malformed Telegram user payload.');
  }

  const rawId = parsedUser.id;
  if (rawId === undefined || rawId === null || !/^[0-9]{1,20}$/.test(String(rawId))) {
    throw new Error('Invalid Telegram numeric user ID.');
  }

  const startParam = (params.get('start_param') || '').trim();
  const photoFromInit =
    typeof parsedUser.photo_url === 'string' && /^https:\/\//i.test(parsedUser.photo_url)
      ? parsedUser.photo_url.slice(0, 500)
      : '';

  return {
    telegramId: String(rawId),
    username: typeof parsedUser.username === 'string' ? parsedUser.username.slice(0, 64) : '',
    firstName: typeof parsedUser.first_name === 'string' ? parsedUser.first_name.slice(0, 80) : '',
    lastName: typeof parsedUser.last_name === 'string' ? parsedUser.last_name.slice(0, 80) : '',
    photoUrl: photoFromInit,
    authDate,
    startParam,
    referrerMemberId: parseReferralStartParam(startParam),
  };
}

export async function sendTelegramBotMessage(
  botToken: string,
  chatId: string | number,
  text: string,
  replyMarkup?: Record<string, unknown>,
): Promise<void> {
  if (!botToken.trim()) return;
  try {
    await fetch(`https://api.telegram.org/bot${botToken.trim()}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      }),
    });
  } catch {
    // Non-blocking notification failure
  }
}
