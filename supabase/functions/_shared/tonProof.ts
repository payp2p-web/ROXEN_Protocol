import nacl from 'https://esm.sh/tweetnacl@1.0.3';

export interface TonProofPayload {
  timestamp: number;
  domain: {
    lengthBytes: number;
    value: string;
  };
  signature: string;
  payload: string;
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().replace(/^0x/i, '');
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) {
    throw new Error('Invalid hex string.');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function base64ToBytes(b64: string): Uint8Array {
  const normalized = b64.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  const buf = await crypto.subtle.digest('SHA-256', bytes);
  return new Uint8Array(buf);
}

/**
 * Verifies a TON Connect 2.0 `ton-proof-item-v2` Ed25519 signature against
 * the wallet's raw address (<workchain>:<64-hex-hash>) and Ed25519 public key.
 */
export async function verifyTonProofSignature(params: {
  rawAddress: string;
  publicKeyHex: string;
  proof: TonProofPayload;
  expectedNonce: string;
}): Promise<void> {
  const { rawAddress, publicKeyHex, proof, expectedNonce } = params;

  if (!proof || typeof proof !== 'object') {
    throw new Error('Missing TON proof signature payload.');
  }
  if (proof.payload !== expectedNonce) {
    throw new Error('Signed nonce payload mismatch.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (
    !Number.isFinite(proof.timestamp) ||
    Math.abs(nowSec - proof.timestamp) > 900
  ) {
    throw new Error('TON proof signature timestamp has expired.');
  }

  const addrMatch = /^(-?[0-9]+):([0-9a-fA-F]{64})$/.exec(rawAddress.trim());
  if (!addrMatch) {
    throw new Error('Invalid TON raw address format.');
  }
  const workchain = Number.parseInt(addrMatch[1], 10);
  const addrHashBytes = hexToBytes(addrMatch[2]);
  if (addrHashBytes.length !== 32) {
    throw new Error('Invalid TON address hash length.');
  }

  const publicKeyBytes = hexToBytes(publicKeyHex);
  if (publicKeyBytes.length !== 32) {
    throw new Error('Invalid TON Ed25519 public key.');
  }

  const signatureBytes = base64ToBytes(proof.signature);
  if (signatureBytes.length !== 64) {
    throw new Error('Invalid TON proof Ed25519 signature length.');
  }

  const encoder = new TextEncoder();
  const domainBytes = encoder.encode(proof.domain?.value || '');
  if (domainBytes.length !== proof.domain?.lengthBytes || domainBytes.length === 0) {
    throw new Error('Invalid TON proof domain metadata.');
  }

  const wcBuf = new ArrayBuffer(4);
  new DataView(wcBuf).setInt32(0, workchain, false);

  const domainLenBuf = new ArrayBuffer(4);
  new DataView(domainLenBuf).setUint32(0, domainBytes.length, true);

  const tsBuf = new ArrayBuffer(8);
  new DataView(tsBuf).setBigUint64(0, BigInt(proof.timestamp), true);

  const tonProofMsg = concatBytes([
    encoder.encode('ton-proof-item-v2/'),
    new Uint8Array(wcBuf),
    addrHashBytes,
    new Uint8Array(domainLenBuf),
    domainBytes,
    new Uint8Array(tsBuf),
    encoder.encode(proof.payload),
  ]);

  const msgHash = await sha256(tonProofMsg);
  const fullMsg = concatBytes([
    new Uint8Array([0xff, 0xff]),
    encoder.encode('ton-connect'),
    msgHash,
  ]);
  const finalHash = await sha256(fullMsg);

  const ok = nacl.sign.detached.verify(finalHash, signatureBytes, publicKeyBytes);
  if (!ok) {
    throw new Error('Invalid TON wallet ownership signature.');
  }
}

export async function normalizeWalletKey(rawAddress: string): Promise<string> {
  const clean = rawAddress.trim().toLowerCase();
  if (!/^-?[0-9]+:[0-9a-f]{64}$/.test(clean)) {
    throw new Error('Invalid TON raw wallet address.');
  }
  return clean;
}

export async function deriveWalletAuthEmail(rawAddressNormalized: string): Promise<string> {
  const digest = await sha256(new TextEncoder().encode(rawAddressNormalized));
  const hex = Array.from(digest.slice(0, 16))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `ton_${hex}@wallet.roxen.local`;
}
