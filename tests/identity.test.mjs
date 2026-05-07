import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { buildDeviceAuthPayload, loadDeviceIdentity } from '../src/index.mjs';

function createDeviceIdentity() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' });
  const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const rawPublicKey = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32);
  const deviceId = createHash('sha256').update(rawPublicKey).digest('hex');

  return { deviceId, publicKeyPem, privateKeyPem };
}

test('loadDeviceIdentity reads and validates openclaw device identity', async () => {
  const stateDir = mkdtempSync(join(tmpdir(), 'openclaw-agent-test-'));

  try {
    const identityDir = join(stateDir, 'identity');
    mkdirSync(identityDir);

    const fixture = createDeviceIdentity();
    writeFileSync(join(identityDir, 'device.json'), JSON.stringify({
      version: 1,
      deviceId: fixture.deviceId,
      publicKeyPem: fixture.publicKeyPem,
      privateKeyPem: fixture.privateKeyPem,
    }));

    const identity = await loadDeviceIdentity(stateDir);

    assert.equal(identity.deviceId, fixture.deviceId);
    assert.equal(identity.privateKeyPem, fixture.privateKeyPem);
    assert.equal(typeof identity.publicKeyRawBase64Url, 'string');
    assert.ok(identity.publicKeyRawBase64Url.length > 0);
  } finally {
    rmSync(stateDir, { recursive: true, force: true });
  }
});

test('loadDeviceIdentity rejects mismatched deviceId', async () => {
  const stateDir = mkdtempSync(join(tmpdir(), 'openclaw-agent-test-'));

  try {
    const identityDir = join(stateDir, 'identity');
    mkdirSync(identityDir);

    const fixture = createDeviceIdentity();
    writeFileSync(join(identityDir, 'device.json'), JSON.stringify({
      version: 1,
      deviceId: 'not-the-derived-device-id',
      publicKeyPem: fixture.publicKeyPem,
      privateKeyPem: fixture.privateKeyPem,
    }));

    await assert.rejects(() => loadDeviceIdentity(stateDir), /deviceId 与公钥不一致/);
  } finally {
    rmSync(stateDir, { recursive: true, force: true });
  }
});

test('buildDeviceAuthPayload preserves gateway auth field order', () => {
  assert.equal(
    buildDeviceAuthPayload('device', 'cli', 'cli', 'operator', ['a', 'b'], 123, 'token', 'nonce'),
    'v2|device|cli|cli|operator|a,b|123|token|nonce',
  );
});
