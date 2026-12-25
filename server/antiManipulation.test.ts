import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCanonicalPairKey,
  checkRateLimitCount,
  detectSuspiciousVotePattern,
  determineVoterWeight,
  hashIpAddress,
} from './antiManipulation.ts';

test('buildCanonicalPairKey is order independent', () => {
  assert.equal(
    buildCanonicalPairKey('openai/gpt-4o', 'google/gemini-3-flash-preview'),
    buildCanonicalPairKey('google/gemini-3-flash-preview', 'openai/gpt-4o'),
  );
});

test('determineVoterWeight applies smaller weight to guest and new accounts', () => {
  const now = Date.parse('2026-12-21T12:00:00Z');
  assert.equal(
    determineVoterWeight({ isAuthenticated: false, nowMs: now }).weight,
    0.35,
  );
  assert.equal(
    determineVoterWeight({
      isAuthenticated: true,
      accountCreatedAt: '2026-12-21T08:00:00Z',
      nowMs: now,
    }).weight,
    0.6,
  );
  assert.equal(
    determineVoterWeight({
      isAuthenticated: true,
      accountCreatedAt: '2026-12-10T00:00:00Z',
      nowMs: now,
    }).weight,
    1.0,
  );
});

test('detectSuspiciousVotePattern flags repetitive slot or single-model bias', () => {
  const slotBias = detectSuspiciousVotePattern({
    recentWinners: ['A', 'A', 'A', 'A', 'A', 'A'],
    recentWinnerModelIds: ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'],
  });
  assert.equal(slotBias.isSuspicious, true);

  const modelBias = detectSuspiciousVotePattern({
    recentWinners: ['A', 'B', 'A', 'B', 'A', 'B'],
    recentWinnerModelIds: ['m1', 'm1', 'm1', 'm1', 'm1', 'm1'],
  });
  assert.equal(modelBias.isSuspicious, true);

  const normal = detectSuspiciousVotePattern({
    recentWinners: ['A', 'B', 'tie', 'A', 'B', 'A'],
    recentWinnerModelIds: ['m1', 'm2', 'm3', 'm4', 'm5', 'm1'],
  });
  assert.equal(normal.isSuspicious, false);
});

test('hashIpAddress returns deterministic short hex digest and checkRateLimitCount enforces max', () => {
  const h1 = hashIpAddress('127.0.0.1');
  const h2 = hashIpAddress('127.0.0.1');
  assert.equal(h1, h2);
  assert.equal(h1.length, 16);
  assert.equal(checkRateLimitCount({ countInWindow: 19, maxAllowed: 20 }).allowed, true);
  assert.equal(checkRateLimitCount({ countInWindow: 20, maxAllowed: 20 }).allowed, false);
});
