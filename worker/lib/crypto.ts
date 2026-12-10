const encoder = new TextEncoder();

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().replace(/^0x/i, '');
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(clean)) {
    throw new Error('Invalid hex string');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function base64ToBytes(b64: string): Uint8Array {
  const normalized = b64.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function randomHex(bytesLen = 24): string {
  const buf = new Uint8Array(bytesLen);
  crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

export function randomUuid(): string {
  return crypto.randomUUID();
}

export async function sha256Bytes(data: Uint8Array | string): Promise<Uint8Array> {
  const input = typeof data === 'string' ? encoder.encode(data) : data;
  const copy = new Uint8Array(input.byteLength);
  copy.set(input);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return new Uint8Array(digest);
}

export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  return bytesToHex(await sha256Bytes(data));
}

export async function hmacSha256Bytes(
  keyBytes: Uint8Array | string,
  data: Uint8Array | string,
): Promise<Uint8Array> {
  const rawKey = typeof keyBytes === 'string' ? encoder.encode(keyBytes) : keyBytes;
  const keyCopy = new Uint8Array(rawKey.byteLength);
  keyCopy.set(rawKey);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyCopy.buffer,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const payload = typeof data === 'string' ? encoder.encode(data) : data;
  const payloadCopy = new Uint8Array(payload.byteLength);
  payloadCopy.set(payload);
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, payloadCopy.buffer);
  return new Uint8Array(sig);
}

export async function hmacSha256Hex(
  keyBytes: Uint8Array | string,
  data: Uint8Array | string,
): Promise<string> {
  return bytesToHex(await hmacSha256Bytes(keyBytes, data));
}

export function timingSafeEqual(a: Uint8Array | string, b: Uint8Array | string): boolean {
  const bufA = typeof a === 'string' ? encoder.encode(a) : a;
  const bufB = typeof b === 'string' ? encoder.encode(b) : b;
  if (bufA.length !== bufB.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < bufA.length; i++) {
    diff |= bufA[i] ^ bufB[i];
  }
  return diff === 0;
}

const ED25519_SPKI_PREFIX = new Uint8Array([
  0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00,
]);

export async function verifyEd25519Raw(
  rawPublicKey32: Uint8Array,
  signature64: Uint8Array,
  message: Uint8Array,
): Promise<boolean> {
  if (rawPublicKey32.length !== 32 || signature64.length !== 64) {
    return false;
  }
  const spki = new Uint8Array(44);
  spki.set(ED25519_SPKI_PREFIX, 0);
  spki.set(rawPublicKey32, 12);

  const key = await crypto.subtle.importKey(
    'spki',
    spki.buffer,
    { name: 'Ed25519' },
    false,
    ['verify'],
  );
  const sigCopy = new Uint8Array(signature64.byteLength);
  sigCopy.set(signature64);
  const msgCopy = new Uint8Array(message.byteLength);
  msgCopy.set(message);
  return crypto.subtle.verify('Ed25519', key, sigCopy.buffer, msgCopy.buffer);
}

const PBKDF2_ITERATIONS = 100_000;

export async function hashPasswordPbkdf2(
  password: string,
  saltHex?: string,
): Promise<{ hash: string; salt: string }> {
  const saltBytes = saltHex ? hexToBytes(saltHex) : hexToBytes(randomHex(16));
  const saltCopy = new Uint8Array(saltBytes.byteLength);
  saltCopy.set(saltBytes);

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: saltCopy.buffer,
      iterations: PBKDF2_ITERATIONS,
    },
    keyMaterial,
    256,
  );

  return {
    hash: bytesToHex(new Uint8Array(derivedBits)),
    salt: bytesToHex(saltCopy),
  };
}

export async function verifyPasswordPbkdf2(
  password: string,
  storedHashHex: string,
  saltHex: string,
): Promise<boolean> {
  if (!password || !storedHashHex || !saltHex) return false;
  try {
    const derived = await hashPasswordPbkdf2(password, saltHex);
    return timingSafeEqual(derived.hash, storedHashHex);
  } catch {
    return false;
  }
}

