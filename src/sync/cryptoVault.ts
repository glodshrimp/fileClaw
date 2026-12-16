import { SyncVaultPayload } from '../types';
import { base64ToUint8, uint8ToBase64 } from './base64Utils';

const KDF_ITERATIONS = 600000;

export interface SyncEncryptedEnvelope {
  magic: 'FILECLAW_VAULT_V1';
  schemaVersion: number;
  kdf: {
    alg: 'PBKDF2-SHA256';
    iterations: number;
    salt: string;
  };
  cipher: {
    alg: 'AES-256-GCM';
    iv: string;
  };
  meta: {
    pushedAt: string;
    deviceId: string;
    deviceName: string;
  };
  ciphertext: string;
}

async function deriveAesKey(
  masterPassword: string,
  salt: Uint8Array,
  iterations: number,
  usage: 'encrypt' | 'decrypt'
): Promise<CryptoKey> {
  const subtle = window.crypto?.subtle;
  if (!subtle) {
    throw new Error('当前运行环境不支持 Web Crypto API，无法执行端到端加密');
  }

  const keyMaterial = await subtle.importKey(
    'raw',
    new TextEncoder().encode(masterPassword),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    {
      name: 'AES-GCM',
      length: 256,
    },
    false,
    [usage]
  );
}

export async function encryptVaultPayload(
  payload: SyncVaultPayload,
  masterPassword: string,
  meta: { deviceId: string; deviceName: string; pushedAt?: string }
): Promise<SyncEncryptedEnvelope> {
  if (!masterPassword) {
    throw new Error('请先设置端到端同步主密码');
  }

  const salt = window.crypto.getRandomValues(new Uint8Array(16));
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(masterPassword, salt, KDF_ITERATIONS, 'encrypt');

  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const encryptedBuffer = await window.crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: iv as BufferSource,
    },
    key,
    plaintext
  );

  return {
    magic: 'FILECLAW_VAULT_V1',
    schemaVersion: 1,
    kdf: {
      alg: 'PBKDF2-SHA256',
      iterations: KDF_ITERATIONS,
      salt: uint8ToBase64(salt),
    },
    cipher: {
      alg: 'AES-256-GCM',
      iv: uint8ToBase64(iv),
    },
    meta: {
      pushedAt: meta.pushedAt || new Date().toISOString(),
      deviceId: meta.deviceId,
      deviceName: meta.deviceName,
    },
    ciphertext: uint8ToBase64(new Uint8Array(encryptedBuffer)),
  };
}

export function parseEnvelopeJson(rawText: string): SyncEncryptedEnvelope {
  let parsed: any;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('云端同步文件格式无效（非合法 JSON）');
  }
  if (!parsed || parsed.magic !== 'FILECLAW_VAULT_V1' || !parsed.ciphertext) {
    throw new Error('云端同步文件标识不匹配或结构不完整');
  }
  return parsed as SyncEncryptedEnvelope;
}

export async function decryptVaultEnvelope(
  envelope: SyncEncryptedEnvelope,
  masterPassword: string
): Promise<SyncVaultPayload> {
  if (!masterPassword) {
    throw new Error('请输入同步主密码以解密云端数据');
  }
  if (envelope.magic !== 'FILECLAW_VAULT_V1') {
    throw new Error('不支持的云端密文格式版本');
  }

  try {
    const salt = base64ToUint8(envelope.kdf.salt);
    const iv = base64ToUint8(envelope.cipher.iv);
    const cipherBytes = base64ToUint8(envelope.ciphertext);
    const iterations = envelope.kdf.iterations || KDF_ITERATIONS;

    const key = await deriveAesKey(masterPassword, salt, iterations, 'decrypt');
    const decryptedBuffer = await window.crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: iv as BufferSource,
      },
      key,
      cipherBytes as BufferSource
    );

    const decodedJson = new TextDecoder().decode(decryptedBuffer);
    return JSON.parse(decodedJson) as SyncVaultPayload;
  } catch {
    throw new Error('同步主密码不正确或云端加密数据损坏，无法解密');
  }
}
