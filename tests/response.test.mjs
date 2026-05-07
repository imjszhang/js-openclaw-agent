import assert from 'node:assert/strict';
import test from 'node:test';

import { extractResponseFromPayload, parseJsonFromText } from '../src/index.mjs';

test('extractResponseFromPayload returns trimmed text payload', () => {
  const payload = {
    result: {
      payloads: [
        { text: '  hello agent  ' },
      ],
    },
  };

  assert.equal(extractResponseFromPayload(payload), 'hello agent');
});

test('extractResponseFromPayload falls back to content', () => {
  const payload = {
    result: {
      payloads: [
        { content: '  content body  ' },
      ],
    },
  };

  assert.equal(extractResponseFromPayload(payload), 'content body');
});

test('parseJsonFromText parses direct JSON', () => {
  assert.deepEqual(parseJsonFromText('{"ok":true}'), { ok: true });
});

test('parseJsonFromText parses the last fenced JSON block', () => {
  const text = [
    'draft',
    '```json',
    '{"ok":false}',
    '```',
    'final',
    '```json',
    '{"ok":true}',
    '```',
  ].join('\n');

  assert.deepEqual(parseJsonFromText(text), { ok: true });
});

test('parseJsonFromText extracts trailing object from prose', () => {
  assert.deepEqual(parseJsonFromText('agent says: {"answer":42}'), { answer: 42 });
});
