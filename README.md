# js-openclaw-agent

OpenClaw Gateway WebSocket client for calling agents from Node.js.

## Requirements

- Node.js 22 or newer.
- An OpenClaw CLI device identity at `OPENCLAW_STATE_DIR/identity/device.json`, or the default `~/.openclaw/identity/device.json`.
- Either `OPENCLAW_GATEWAY_TOKEN` or `OPENCLAW_GATEWAY_PASSWORD`.

## Installation

For local development from a sibling repository:

```bash
npm install ../js-openclaw-agent
```

## Usage

```js
import { callAgent, callAgentJson } from 'js-openclaw-agent';

const text = await callAgent('Say hello', {
  timeout: 120,
  thinking: 'low',
});

const data = await callAgentJson('Return {"ok": true}', {
  timeout: 120,
});
```

## Environment Variables

- `OPENCLAW_GATEWAY_URL`: Gateway HTTP URL. Defaults to `http://127.0.0.1:18789`.
- `OPENCLAW_GATEWAY_TOKEN`: Gateway token auth value.
- `OPENCLAW_GATEWAY_PASSWORD`: Gateway password auth value.
- `OPENCLAW_STATE_DIR`: OpenClaw state directory. Defaults to `~/.openclaw`.
- `CLAWDBOT_STATE_DIR`: Backward-compatible fallback for the state directory.

## Public API

- `callAgent(message, options)`: calls the gateway agent RPC and returns response text.
- `callAgentJson(message, options)`: calls the gateway agent RPC and parses JSON from the response text.
- `parseJsonFromText(text)`: extracts JSON from direct JSON, fenced JSON blocks, or trailing JSON objects.
- `extractResponseFromPayload(payload)`: extracts text from an agent RPC payload.
- `loadDeviceIdentity(stateDir)`: reads and validates an OpenClaw device identity.
- `resolveOpenclawStateDir()`: resolves the state directory from environment variables.
- `OpenClawGatewayError`: gateway-specific error type with `reasonKey`.
