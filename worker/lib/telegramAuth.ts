import { hmacSha256Bytes, hmacSha256Hex, timingSafeEqual } from './crypto';

export interface TelegramWebAppUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  language_code?: string;
}

export interface VerifiedTelegramInitData {
  user: TelegramWebAppUser;
  authDate: number;
  startParam: string;
  queryId: string;
}

export async function verifyTelegramInitData(
  initData: string,
  botToken: string,
  maxAgeSeconds = 86_400,
): Promise<VerifiedTelegramInitData> {
  const token = botToken.trim();
  if (!token) {
    throw new Error('TELEGRAM_BOT_TOKEN is not configured on the Worker.');
  }
  const raw = initData.trim();
  if (!raw) {
    throw new Error('Telegram initData payload is required.');
  }

  const params = new URLSearchParams(raw);
  const providedHash = (params.get('hash') || '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(providedHash)) {
    throw new Error('Invalid Telegram initData signature format.');
  }

  const authDate = Number.parseInt(params.get('auth_date') || '', 10);
  if (!Number.isFinite(authDate) || authDate <= 0) {
    throw new Error('Missing Telegram auth_date.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (nowSec - authDate > maxAgeSeconds || authDate > nowSec + 300) {
    throw new Error('Telegram WebApp session has expired. Please reopen from Telegram.');
  }

  const pairs: string[] = [];
  params.forEach((value, key) => {
    if (key !== 'hash') {
      pairs.push(`${key}=${value}`);
    }
  });
  pairs.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const dataCheckString = pairs.join('\n');

  const secretKey = await hmacSha256Bytes('WebAppData', token);
  const expectedHash = await hmacSha256Hex(secretKey, dataCheckString);
  if (!timingSafeEqual(expectedHash, providedHash)) {
    throw new Error('Telegram WebApp signature verification failed.');
  }

  const userJson = params.get('user');
  if (!userJson) {
    throw new Error('Missing Telegram user payload in initData.');
  }

  let parsedUser: TelegramWebAppUser;
  try {
    parsedUser = JSON.parse(userJson) as TelegramWebAppUser;
  } catch {
    throw new Error('Malformed Telegram user JSON.');
  }

  if (!parsedUser || !Number.isInteger(parsedUser.id) || parsedUser.id <= 0) {
    throw new Error('Invalid Telegram user identifier.');
  }

  return {
    user: parsedUser,
    authDate,
    startParam: (params.get('start_param') || '').trim(),
    queryId: (params.get('query_id') || '').trim(),
  };
}

export function extractReferralMemberIdFromParam(param: string): number | null {
  const clean = (param || '').trim();
  const match = /^(?:ref_)?([0-9]{1,12})$/.exec(clean);
  if (!match) return null;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export interface TelegramBotInlineKeyboardButton {
  text: string;
  url?: string;
  web_app?: { url: string };
}

export async function sendTelegramBotMessage(params: {
  botToken: string;
  chatId: number | string;
  text: string;
  inlineKeyboard?: TelegramBotInlineKeyboardButton[][];
}): Promise<boolean> {
  const token = params.botToken.trim();
  if (!token) return false;

  try {
    const payload: Record<string, unknown> = {
      chat_id: params.chatId,
      text: params.text,
      disable_web_page_preview: true,
    };
    if (params.inlineKeyboard && params.inlineKeyboard.length > 0) {
      payload.reply_markup = {
        inline_keyboard: params.inlineKeyboard,
      };
    }

    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch {
    return false;
  }
}
