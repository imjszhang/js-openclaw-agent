import { randomUUID } from 'node:crypto';
import { platform } from 'node:os';

import { OpenClawGatewayError } from './errors.mjs';
import {
  buildDeviceAuthPayload,
  loadDeviceIdentity,
  resolveOpenclawStateDir,
  signDevicePayload,
} from './identity.mjs';
import { extractResponseFromPayload, parseJsonFromText } from './response.mjs';

const PROTOCOL_VERSION = 3;
const GATEWAY_CLIENT_ID = 'cli';
const GATEWAY_CLIENT_MODE = 'cli';
const GATEWAY_SCOPES = [
  'operator.admin', 'operator.read', 'operator.write',
  'operator.approvals', 'operator.pairing',
];

function compactUuid() {
  return randomUUID().replace(/-/g, '');
}

function toWebSocketUrl(gatewayUrl) {
  return gatewayUrl.replace('http://', 'ws://').replace('https://', 'wss://');
}

/**
 * Call agent via Gateway WebSocket RPC, returning AI response text.
 *
 * @param {string} message
 * @param {object} [opts]
 * @param {number} [opts.timeout]
 * @param {string} [opts.agentId]
 * @param {string} [opts.thinking]
 * @param {string} [opts.sessionKey]
 * @param {string} [opts.model]
 * @param {string} [opts.extraSystemPrompt]
 * @returns {Promise<string>}
 */
export async function callAgent(message, {
  timeout = 240, agentId = 'main', thinking = 'low',
  sessionKey = null, model = null, extraSystemPrompt = null,
} = {}) {
  const gatewayUrl = (process.env.OPENCLAW_GATEWAY_URL || 'http://127.0.0.1:18789').trim();
  const wsUrl = toWebSocketUrl(gatewayUrl);
  const token = (process.env.OPENCLAW_GATEWAY_TOKEN || '').trim();
  const password = (process.env.OPENCLAW_GATEWAY_PASSWORD || '').trim();

  if (!token && !password) {
    throw new OpenClawGatewayError(
      '未配置 OPENCLAW_GATEWAY_TOKEN 或 OPENCLAW_GATEWAY_PASSWORD',
      'exception',
    );
  }

  if (typeof WebSocket !== 'function') {
    throw new OpenClawGatewayError('当前 Node 运行时缺少原生 WebSocket，请使用 Node 22+', 'exception');
  }

  const useModelOverride = !!(model && model.trim());
  const _sessionKey = sessionKey || `gateway-${compactUuid().slice(0, 12)}`;
  const idempotencyKey = compactUuid();
  const agentReqId = compactUuid();
  const patchReqId = useModelOverride ? compactUuid() : null;

  return new Promise((resolve, reject) => {
    let settled = false;
    let connectId = null;

    const ws = new WebSocket(wsUrl);

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try { ws.close(); } catch {}
        reject(new OpenClawGatewayError('Agent 调用超时', 'timeout'));
      }
    }, (timeout + 60) * 1000);

    function finish(resultOrError) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ws.close(); } catch {}
      if (resultOrError instanceof Error) reject(resultOrError);
      else resolve(resultOrError);
    }

    function sendAgentRequest() {
      const params = {
        message, agentId, sessionKey: _sessionKey,
        thinking, timeout, deliver: false, idempotencyKey,
      };
      if (extraSystemPrompt) params.extraSystemPrompt = extraSystemPrompt;
      ws.send(JSON.stringify({ type: 'req', id: agentReqId, method: 'agent', params }));
    }

    function runAgentAfterConnect() {
      if (useModelOverride && patchReqId) {
        ws.send(JSON.stringify({
          type: 'req', id: patchReqId, method: 'sessions.patch',
          params: { key: _sessionKey, model: model.trim() },
        }));
      } else {
        sendAgentRequest();
      }
    }

    ws.addEventListener('error', (ev) => {
      finish(new OpenClawGatewayError(ev.message || 'WebSocket error', 'exception'));
    });

    ws.addEventListener('message', async (ev) => {
      let msg;
      try { msg = JSON.parse(typeof ev.data === 'string' ? ev.data : ev.data.toString()); } catch { return; }

      if (msg.type === 'event') {
        if (msg.event === 'connect.challenge') {
          const nonce = (msg.payload || {}).nonce || '';
          if (!nonce) return finish(new OpenClawGatewayError('connect.challenge missing nonce'));

          let identity;
          try {
            identity = await loadDeviceIdentity(resolveOpenclawStateDir());
          } catch (e) {
            return finish(new OpenClawGatewayError(e.message, 'exception'));
          }

          const signedAtMs = Date.now();
          const payloadStr = buildDeviceAuthPayload(
            identity.deviceId, GATEWAY_CLIENT_ID, GATEWAY_CLIENT_MODE,
            'operator', GATEWAY_SCOPES, signedAtMs, token || null, nonce,
          );

          let signature;
          try { signature = await signDevicePayload(identity.privateKeyPem, payloadStr); }
          catch (e) { return finish(new OpenClawGatewayError(`签名失败: ${e.message}`, 'exception')); }

          connectId = compactUuid();
          const auth = {};
          if (token) auth.token = token;
          if (password) auth.password = password;

          ws.send(JSON.stringify({
            type: 'req', id: connectId, method: 'connect',
            params: {
              minProtocol: PROTOCOL_VERSION, maxProtocol: PROTOCOL_VERSION,
              client: { id: GATEWAY_CLIENT_ID, version: 'dev', platform: platform(), mode: GATEWAY_CLIENT_MODE },
              auth, role: 'operator', scopes: GATEWAY_SCOPES,
              device: {
                id: identity.deviceId, publicKey: identity.publicKeyRawBase64Url,
                signature, signedAt: signedAtMs, nonce,
              },
            },
          }));
        }
        return;
      }

      if (msg.type !== 'res') return;
      const rid = msg.id;

      if (rid === connectId) {
        if (!msg.ok) {
          const err = msg.error || {};
          return finish(new OpenClawGatewayError(
            typeof err === 'object' ? err.message || JSON.stringify(err) : String(err),
            'exception',
          ));
        }
        runAgentAfterConnect();
        return;
      }

      if (patchReqId && rid === patchReqId) {
        if (!msg.ok) {
          const err = msg.error || {};
          return finish(new OpenClawGatewayError(
            `sessions.patch failed: ${typeof err === 'object' ? err.message || JSON.stringify(err) : err}`,
          ));
        }
        sendAgentRequest();
        return;
      }

      if (rid === agentReqId) {
        const payload = msg.payload || {};
        if (payload.status === 'accepted') return;
        if (!msg.ok) {
          const err = msg.error || {};
          return finish(new OpenClawGatewayError(
            typeof err === 'object' ? err.message || JSON.stringify(err) : String(err),
            'exception',
          ));
        }

        const responseText = extractResponseFromPayload(payload);
        if (!responseText) {
          const summary = payload.summary || 'empty response';
          return finish(new OpenClawGatewayError(summary, 'ai_error'));
        }
        finish(responseText);
      }
    });
  });
}

/**
 * Call agent and parse JSON from response.
 * @param {string} message
 * @param {object} [opts]
 * @returns {Promise<object>}
 */
export async function callAgentJson(message, opts = {}) {
  const text = await callAgent(message, opts);
  return parseJsonFromText(text);
}
