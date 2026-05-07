import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { homedir } from 'node:os';

export function resolveOpenclawStateDir() {
  const override = (process.env.OPENCLAW_STATE_DIR || process.env.CLAWDBOT_STATE_DIR || '').trim();
  if (override) return override.startsWith('~') ? join(homedir(), override.slice(1)) : override;
  return join(homedir(), '.openclaw');
}

export function base64urlEncode(buf) {
  return Buffer.from(buf).toString('base64url');
}

/**
 * @param {string} stateDir
 * @returns {Promise<{ deviceId: string, publicKeyRawBase64Url: string, privateKeyPem: string }>}
 */
export async function loadDeviceIdentity(stateDir) {
  const path = join(stateDir, 'identity', 'device.json');
  if (!existsSync(path)) {
    throw new Error(`未找到 device 身份文件: ${path}\n请先配对 openclaw CLI。`);
  }

  const data = JSON.parse(readFileSync(path, 'utf-8'));
  if (!data || data.version !== 1) throw new Error('device.json 格式无效（需要 version: 1）');

  const deviceId = data.deviceId || data.device_id;
  const publicKeyPem = data.publicKeyPem || data.public_key_pem;
  const privateKeyPem = data.privateKeyPem || data.private_key_pem;
  if (!deviceId || !publicKeyPem || !privateKeyPem) {
    throw new Error('device.json 缺少 deviceId / publicKeyPem / privateKeyPem');
  }

  const { createPublicKey } = await import('node:crypto');
  const key = createPublicKey(publicKeyPem);
  const der = key.export({ type: 'spki', format: 'der' });
  const rawBytes = der.subarray(-32);
  if (rawBytes.length !== 32) throw new Error('Ed25519 公钥应为 32 字节');

  const derivedId = createHash('sha256').update(rawBytes).digest('hex');
  if (derivedId !== deviceId) {
    throw new Error(`deviceId 与公钥不一致: 文件 ${deviceId} vs 推导 ${derivedId}`);
  }

  return { deviceId, publicKeyRawBase64Url: base64urlEncode(rawBytes), privateKeyPem };
}

export function buildDeviceAuthPayload(deviceId, clientId, clientMode, role, scopes, signedAtMs, token, nonce) {
  const scopeStr = scopes.join(',');
  return ['v2', deviceId, clientId, clientMode, role, scopeStr, String(signedAtMs), token || '', nonce].join('|');
}

export async function signDevicePayload(privateKeyPem, payload) {
  const { createPrivateKey, sign } = await import('node:crypto');
  const key = createPrivateKey(privateKeyPem);
  const sig = sign(null, Buffer.from(payload, 'utf-8'), key);
  return base64urlEncode(sig);
}
