import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashPassword,
  sanitizeGuestClientId,
  signAuthToken,
  verifyAuthToken,
  verifyPassword,
} from './auth.ts';

test('hashPassword and verifyPassword round-trip securely', () => {
  const hash = hashPassword('hunter2-arena-secret');
  assert.ok(hash.includes(':'));
  assert.equal(verifyPassword('hunter2-arena-secret', hash), true);
  assert.equal(verifyPassword('wrong-password', hash), false);
});

test('signAuthToken and verifyAuthToken validate signature and payload', () => {
  const token = signAuthToken('user_123', 'demo@example.com');
  const payload = verifyAuthToken(token);
  assert.ok(payload);
  assert.equal(payload.userId, 'user_123');
  assert.equal(payload.email, 'demo@example.com');

  const tampered = `${token.slice(0, -4)}xxxx`;
  assert.equal(verifyAuthToken(tampered), null);
});

test('sanitizeGuestClientId permits safe client IDs and rejects invalid ones', () => {
  assert.equal(sanitizeGuestClientId('client_abc12345'), 'client_abc12345');
  assert.equal(sanitizeGuestClientId('../etc/passwd'), null);
  assert.equal(sanitizeGuestClientId('short'), null);
});
