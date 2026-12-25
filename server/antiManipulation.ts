import crypto from 'node:crypto';

export type VoterTier = 'guest' | 'new_account' | 'established';

export interface VoteWeightResult {
  voterTier: VoterTier;
  weight: number;
}

export interface SuspiciousPatternResult {
  isSuspicious: boolean;
  reason: string | null;
}

export function hashIpAddress(rawIp: string): string {
  const normalized = (rawIp || 'unknown').trim().toLowerCase();
  return crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 16);
}

export function buildCanonicalPairKey(modelAId: string, modelBId: string): string {
  return [modelAId, modelBId].sort().join('::');
}

export function determineVoterWeight(params: {
  isAuthenticated: boolean;
  accountCreatedAt?: string | null;
  nowMs?: number;
}): VoteWeightResult {
  if (!params.isAuthenticated) {
    return { voterTier: 'guest', weight: 0.35 };
  }
  const now = params.nowMs ?? Date.now();
  const createdMs = params.accountCreatedAt ? Date.parse(params.accountCreatedAt) : NaN;
  const ageHours = Number.isFinite(createdMs) ? (now - createdMs) / 3_600_000 : 0;

  if (ageHours < 24) {
    return { voterTier: 'new_account', weight: 0.6 };
  }
  return { voterTier: 'established', weight: 1.0 };
}

export function detectSuspiciousVotePattern(params: {
  recentWinners: Array<'A' | 'B' | 'tie' | 'both_bad'>;
  recentWinnerModelIds: string[];
}): SuspiciousPatternResult {
  const { recentWinners, recentWinnerModelIds } = params;

  if (recentWinners.length >= 6) {
    const countA = recentWinners.filter((w) => w === 'A').length;
    const countB = recentWinners.filter((w) => w === 'B').length;
    const maxSlotRatio = Math.max(countA, countB) / recentWinners.length;
    if (maxSlotRatio >= 0.9) {
      return {
        isSuspicious: true,
        reason: `Repetitive slot bias detected (${Math.round(maxSlotRatio * 100)}% identical slot choice).`,
      };
    }
  }

  if (recentWinnerModelIds.length >= 6) {
    const counts = new Map<string, number>();
    for (const id of recentWinnerModelIds) {
      if (!id) continue;
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    let topCount = 0;
    let topModel = '';
    for (const [id, count] of counts.entries()) {
      if (count > topCount) {
        topCount = count;
        topModel = id;
      }
    }
    if (topCount / recentWinnerModelIds.length >= 0.85) {
      return {
        isSuspicious: true,
        reason: `Concentrated model bias detected (${topCount}/${recentWinnerModelIds.length} votes for ${topModel}).`,
      };
    }
  }

  return { isSuspicious: false, reason: null };
}

export function checkRateLimitCount(params: {
  countInWindow: number;
  maxAllowed: number;
}): { allowed: boolean; remaining: number } {
  const allowed = params.countInWindow < params.maxAllowed;
  return {
    allowed,
    remaining: Math.max(0, params.maxAllowed - params.countInWindow),
  };
}
