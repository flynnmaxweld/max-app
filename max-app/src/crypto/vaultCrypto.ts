import { argon2id } from 'hash-wasm';
import type { EncryptedEnvelope, VaultArgon2Params, VaultMetadata } from '../types/domain';

export const VAULT_SCHEMA_VERSION = 1 as const;

export const DEFAULT_ARGON2_PARAMS: VaultArgon2Params = {
  memorySize: 19456, // 19 MiB (OWASP minimum recommended for Argon2id)
  iterations: 2,
  parallelism: 1,
  hashLength: 32,
};

// Unambiguous Crockford-like Base32 alphabet (32 chars, excludes I, L, O, U)
const RECOVERY_ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ0123456789';
const RECOVERY_BYTES_LENGTH = 32; // 256 bits

export class VaultCryptoError extends Error {
  readonly code:
    | 'INVALID_PASSPHRASE'
    | 'INVALID_RECOVERY_KEY'
    | 'TAMPERED_OR_INVALID_ENVELOPE'
    | 'AAD_MISMATCH'
    | 'UNSUPPORTED_SCHEMA';

  constructor(
    code:
      | 'INVALID_PASSPHRASE'
      | 'INVALID_RECOVERY_KEY'
      | 'TAMPERED_OR_INVALID_ENVELOPE'
      | 'AAD_MISMATCH'
      | 'UNSUPPORTED_SCHEMA',
    message: string
  ) {
    super(message);
    this.name = 'VaultCryptoError';
    this.code = code;
  }
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...chunk));
  }
  return btoa(parts.join(''));
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function wipeBytes(bytes: Uint8Array | null | undefined): void {
  if (!bytes) return;
  bytes.fill(0);
}

export function randomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  globalThis.crypto.getRandomValues(out);
  return out;
}

export function generateDeviceId(): string {
  if (typeof globalThis.crypto.randomUUID === 'function') {
    return `dev-${globalThis.crypto.randomUUID()}`;
  }
  const bytes = randomBytes(16);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `dev-${hex}`;
}

/**
 * Generates a 256-bit random Recovery Key formatted in readable 4-character groups.
 */
export function generateRecoveryKey(): string {
  const raw = randomBytes(RECOVERY_BYTES_LENGTH);
  return encodeRecoveryKey(raw);
}

export function encodeRecoveryKey(raw: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let chars = '';
  for (let i = 0; i < raw.length; i++) {
    value = (value << 8) | raw[i];
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      chars += RECOVERY_ALPHABET[(value >>> bits) & 31];
    }
  }
  if (bits > 0) {
    chars += RECOVERY_ALPHABET[(value << (5 - bits)) & 31];
  }
  // 256 bits -> 52 chars -> 13 groups of 4
  const groups: string[] = [];
  for (let i = 0; i < chars.length; i += 4) {
    groups.push(chars.slice(i, i + 4));
  }
  return groups.join('-');
}

export function normalizeRecoveryKey(input: string): string {
  return input.replace(/[\s-]+/g, '').toUpperCase();
}

export function decodeRecoveryKey(recoveryKey: string): Uint8Array {
  const clean = normalizeRecoveryKey(recoveryKey);
  if (clean.length !== 52) {
    throw new VaultCryptoError('INVALID_RECOVERY_KEY', 'Recovery key length is invalid.');
  }
  let bits = 0;
  let value = 0;
  const out = new Uint8Array(RECOVERY_BYTES_LENGTH);
  let idx = 0;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const pos = RECOVERY_ALPHABET.indexOf(ch);
    if (pos === -1) {
      throw new VaultCryptoError('INVALID_RECOVERY_KEY', 'Recovery key contains invalid characters.');
    }
    value = (value << 5) | pos;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      if (idx < RECOVERY_BYTES_LENGTH) {
        out[idx++] = (value >>> bits) & 0xff;
      }
    }
  }
  return out;
}

/**
 * Returns 1-based group indices for partial recovery key confirmation during onboarding.
 */
export function getRecoveryKeyGroups(recoveryKey: string): string[] {
  return recoveryKey
    .trim()
    .toUpperCase()
    .split('-')
    .filter(Boolean);
}

export async function importAesGcmKey(rawKey: Uint8Array): Promise<CryptoKey> {
  if (rawKey.byteLength !== 32) {
    throw new Error(`Expected 32-byte AES-256 key, got ${rawKey.byteLength} bytes`);
  }
  return globalThis.crypto.subtle.importKey(
    'raw',
    rawKey as unknown as BufferSource,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function derivePassphraseKek(
  passphrase: string,
  salt: Uint8Array,
  params: VaultArgon2Params
): Promise<CryptoKey> {
  if (!passphrase) {
    throw new VaultCryptoError('INVALID_PASSPHRASE', 'Passphrase cannot be empty.');
  }
  const derived = await argon2id({
    password: passphrase,
    salt,
    iterations: params.iterations,
    parallelism: params.parallelism,
    memorySize: params.memorySize,
    hashLength: params.hashLength,
    outputType: 'binary',
  });
  try {
    return await importAesGcmKey(derived);
  } finally {
    wipeBytes(derived);
  }
}

async function deriveRecoveryKek(recoveryKey: string, salt: Uint8Array): Promise<CryptoKey> {
  const recoveryBytes = decodeRecoveryKey(recoveryKey);
  try {
    const baseKey = await globalThis.crypto.subtle.importKey(
      'raw',
      recoveryBytes as unknown as BufferSource,
      'HKDF',
      false,
      ['deriveKey']
    );
    return await globalThis.crypto.subtle.deriveKey(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: salt as unknown as BufferSource,
        info: textEncoder.encode('max-vault-recovery-kek-v1'),
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  } finally {
    wipeBytes(recoveryBytes);
  }
}

function buildAdditionalData(schemaVersion: number, keyEpoch: number, aad: string): Uint8Array {
  return textEncoder.encode(`max:v${schemaVersion}:epoch:${keyEpoch}:${aad}`);
}

export async function encryptBytes(
  key: CryptoKey,
  plaintext: Uint8Array,
  aad: string,
  keyEpoch: number
): Promise<EncryptedEnvelope> {
  const iv = randomBytes(12); // 96-bit CSPRNG IV
  const additionalData = buildAdditionalData(VAULT_SCHEMA_VERSION, keyEpoch, aad);
  const cipherBuffer = await globalThis.crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: iv as unknown as BufferSource,
      additionalData: additionalData as unknown as BufferSource,
      tagLength: 128,
    },
    key,
    plaintext as unknown as BufferSource
  );
  return {
    schemaVersion: VAULT_SCHEMA_VERSION,
    keyEpoch,
    aad,
    ivB64: bytesToBase64(iv),
    ciphertextB64: bytesToBase64(new Uint8Array(cipherBuffer)),
  };
}

export async function decryptBytes(
  key: CryptoKey,
  envelope: EncryptedEnvelope,
  expectedAad?: string
): Promise<Uint8Array> {
  if (!envelope || envelope.schemaVersion !== VAULT_SCHEMA_VERSION) {
    throw new VaultCryptoError(
      'UNSUPPORTED_SCHEMA',
      `Unsupported encrypted envelope schemaVersion: ${String(envelope?.schemaVersion)}`
    );
  }
  if (expectedAad !== undefined && envelope.aad !== expectedAad) {
    throw new VaultCryptoError(
      'AAD_MISMATCH',
      `AAD mismatch: expected "${expectedAad}", got "${envelope.aad}"`
    );
  }
  const iv = base64ToBytes(envelope.ivB64);
  if (iv.byteLength !== 12) {
    throw new VaultCryptoError('TAMPERED_OR_INVALID_ENVELOPE', 'Invalid AES-GCM IV length.');
  }
  const ciphertext = base64ToBytes(envelope.ciphertextB64);
  const additionalData = buildAdditionalData(
    envelope.schemaVersion,
    envelope.keyEpoch,
    envelope.aad
  );

  try {
    const plainBuffer = await globalThis.crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: iv as unknown as BufferSource,
        additionalData: additionalData as unknown as BufferSource,
        tagLength: 128,
      },
      key,
      ciphertext as unknown as BufferSource
    );
    return new Uint8Array(plainBuffer);
  } catch {
    throw new VaultCryptoError(
      'TAMPERED_OR_INVALID_ENVELOPE',
      'Decryption failed: wrong key or ciphertext/AAD tampered.'
    );
  }
}

export async function encryptJson<T>(
  key: CryptoKey,
  value: T,
  aad: string,
  keyEpoch: number
): Promise<EncryptedEnvelope> {
  const bytes = textEncoder.encode(JSON.stringify(value));
  return encryptBytes(key, bytes, aad, keyEpoch);
}

export async function decryptJson<T>(
  key: CryptoKey,
  envelope: EncryptedEnvelope,
  expectedAad?: string
): Promise<T> {
  const plainBytes = await decryptBytes(key, envelope, expectedAad);
  const text = textDecoder.decode(plainBytes);
  return JSON.parse(text) as T;
}

export async function computeChecksumB64(input: Uint8Array | string): Promise<string> {
  const bytes = typeof input === 'string' ? textEncoder.encode(input) : input;
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes as unknown as BufferSource);
  return bytesToBase64(new Uint8Array(digest));
}

export interface VaultSessionMaterial {
  metadata: VaultMetadata;
  dek: CryptoKey;
  dekRaw: Uint8Array;
  recoveryKey: string;
}

export interface UnlockedVaultMaterial {
  dek: CryptoKey;
  dekRaw: Uint8Array;
}

const AAD_WRAP_PASSPHRASE = 'vault:dek:passphrase';
const AAD_WRAP_RECOVERY = 'vault:dek:recovery';

export async function createVault(
  passphrase: string,
  options?: {
    deviceId?: string;
    argon2?: VaultArgon2Params;
    recoveryKey?: string;
  }
): Promise<VaultSessionMaterial> {
  const argon2 = options?.argon2 ?? DEFAULT_ARGON2_PARAMS;
  const deviceId = options?.deviceId ?? generateDeviceId();
  const keyEpoch = 1;
  const salt = randomBytes(16);
  const dekRaw = randomBytes(32);
  const recoveryKey = options?.recoveryKey ?? generateRecoveryKey();

  const passphraseKek = await derivePassphraseKek(passphrase, salt, argon2);
  const recoveryKek = await deriveRecoveryKek(recoveryKey, salt);

  const wrappedDekByPassphrase = await encryptBytes(
    passphraseKek,
    dekRaw,
    AAD_WRAP_PASSPHRASE,
    keyEpoch
  );
  const wrappedDekByRecovery = await encryptBytes(
    recoveryKek,
    dekRaw,
    AAD_WRAP_RECOVERY,
    keyEpoch
  );

  const dek = await importAesGcmKey(dekRaw);
  const metadata: VaultMetadata = {
    schemaVersion: VAULT_SCHEMA_VERSION,
    keyEpoch,
    deviceId,
    createdAt: new Date().toISOString(),
    saltB64: bytesToBase64(salt),
    argon2: { ...argon2 },
    wrappedDekByPassphrase,
    wrappedDekByRecovery,
  };

  return { metadata, dek, dekRaw, recoveryKey };
}

export async function unlockWithPassphrase(
  metadata: VaultMetadata,
  passphrase: string
): Promise<UnlockedVaultMaterial> {
  if (metadata.schemaVersion !== VAULT_SCHEMA_VERSION) {
    throw new VaultCryptoError(
      'UNSUPPORTED_SCHEMA',
      `Unsupported vault schemaVersion: ${String(metadata.schemaVersion)}`
    );
  }
  const salt = base64ToBytes(metadata.saltB64);
  const kek = await derivePassphraseKek(passphrase, salt, metadata.argon2);
  let dekRaw: Uint8Array;
  try {
    dekRaw = await decryptBytes(kek, metadata.wrappedDekByPassphrase, AAD_WRAP_PASSPHRASE);
  } catch {
    throw new VaultCryptoError('INVALID_PASSPHRASE', 'Incorrect passphrase.');
  }
  if (metadata.wrappedDekByPassphrase.keyEpoch !== metadata.keyEpoch) {
    wipeBytes(dekRaw);
    throw new VaultCryptoError('TAMPERED_OR_INVALID_ENVELOPE', 'Key epoch mismatch in wrapped DEK.');
  }
  const dek = await importAesGcmKey(dekRaw);
  return { dek, dekRaw };
}

export async function unlockWithRecoveryKey(
  metadata: VaultMetadata,
  recoveryKey: string
): Promise<UnlockedVaultMaterial> {
  if (metadata.schemaVersion !== VAULT_SCHEMA_VERSION) {
    throw new VaultCryptoError(
      'UNSUPPORTED_SCHEMA',
      `Unsupported vault schemaVersion: ${String(metadata.schemaVersion)}`
    );
  }
  const salt = base64ToBytes(metadata.saltB64);
  const kek = await deriveRecoveryKek(recoveryKey, salt);
  let dekRaw: Uint8Array;
  try {
    dekRaw = await decryptBytes(kek, metadata.wrappedDekByRecovery, AAD_WRAP_RECOVERY);
  } catch {
    throw new VaultCryptoError('INVALID_RECOVERY_KEY', 'Incorrect recovery key.');
  }
  if (metadata.wrappedDekByRecovery.keyEpoch !== metadata.keyEpoch) {
    wipeBytes(dekRaw);
    throw new VaultCryptoError('TAMPERED_OR_INVALID_ENVELOPE', 'Key epoch mismatch in recovery DEK.');
  }
  const dek = await importAesGcmKey(dekRaw);
  return { dek, dekRaw };
}

/**
 * Re-wraps the existing DEK under a new passphrase (keeps the same keyEpoch and recovery wrap).
 * Note: to also keep recovery wrap valid when salt changes, recoveryKey must be supplied if rotating salt;
 * otherwise rewrapPassphrase re-uses metadata.saltB64 for recovery compatibility or updates both if recoveryKey is provided.
 */
export async function rewrapPassphrase(
  metadata: VaultMetadata,
  dekRaw: Uint8Array,
  newPassphrase: string,
  existingRecoveryKey?: string
): Promise<VaultMetadata> {
  if (existingRecoveryKey) {
    const newSalt = randomBytes(16);
    const passphraseKek = await derivePassphraseKek(newPassphrase, newSalt, metadata.argon2);
    const recoveryKek = await deriveRecoveryKek(existingRecoveryKey, newSalt);
    const wrappedDekByPassphrase = await encryptBytes(
      passphraseKek,
      dekRaw,
      AAD_WRAP_PASSPHRASE,
      metadata.keyEpoch
    );
    const wrappedDekByRecovery = await encryptBytes(
      recoveryKek,
      dekRaw,
      AAD_WRAP_RECOVERY,
      metadata.keyEpoch
    );
    return {
      ...metadata,
      saltB64: bytesToBase64(newSalt),
      wrappedDekByPassphrase,
      wrappedDekByRecovery,
    };
  }

  // Keep existing salt so wrappedDekByRecovery remains valid without requiring the recovery key again.
  const salt = base64ToBytes(metadata.saltB64);
  const passphraseKek = await derivePassphraseKek(newPassphrase, salt, metadata.argon2);
  const wrappedDekByPassphrase = await encryptBytes(
    passphraseKek,
    dekRaw,
    AAD_WRAP_PASSPHRASE,
    metadata.keyEpoch
  );
  return {
    ...metadata,
    wrappedDekByPassphrase,
  };
}

/**
 * Generates a fresh 256-bit DEK and advances keyEpoch + 1.
 * Callers must re-encrypt all stored records, settings, and sync state under the new DEK and keyEpoch.
 */
export async function rotateDataKey(
  metadata: VaultMetadata,
  passphrase: string,
  recoveryKey?: string
): Promise<VaultSessionMaterial> {
  const nextEpoch = metadata.keyEpoch + 1;
  const newSalt = randomBytes(16);
  const newDekRaw = randomBytes(32);
  const effectiveRecoveryKey = recoveryKey ?? generateRecoveryKey();

  const passphraseKek = await derivePassphraseKek(passphrase, newSalt, metadata.argon2);
  const recoveryKek = await deriveRecoveryKek(effectiveRecoveryKey, newSalt);

  const wrappedDekByPassphrase = await encryptBytes(
    passphraseKek,
    newDekRaw,
    AAD_WRAP_PASSPHRASE,
    nextEpoch
  );
  const wrappedDekByRecovery = await encryptBytes(
    recoveryKek,
    newDekRaw,
    AAD_WRAP_RECOVERY,
    nextEpoch
  );

  const dek = await importAesGcmKey(newDekRaw);
  const updatedMetadata: VaultMetadata = {
    ...metadata,
    keyEpoch: nextEpoch,
    saltB64: bytesToBase64(newSalt),
    wrappedDekByPassphrase,
    wrappedDekByRecovery,
  };

  return {
    metadata: updatedMetadata,
    dek,
    dekRaw: newDekRaw,
    recoveryKey: effectiveRecoveryKey,
  };
}
