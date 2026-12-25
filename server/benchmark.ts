import crypto from 'node:crypto';
import { findModelById } from '../shared/modelsCatalog.ts';
import type { BenchmarkRunRecord, BenchmarkScoreRecord } from '../shared/types.ts';
import { streamModelResponse } from './ai.ts';
import { db } from './db.ts';

interface BenchmarkSampleTask {
  id: string;
  dataset: 'MMLU' | 'HumanEval' | 'GSM8K';
  prompt: string;
  verify: (response: string) => boolean;
}

const BENCHMARK_SAMPLE_TASKS: BenchmarkSampleTask[] = [
  {
    id: 'mmlu-1',
    dataset: 'MMLU',
    prompt: 'Answer with only the letter (A, B, C, or D): Which HTTP status code indicates a resource was successfully created? A) 200 B) 201 C) 204 D) 304',
    verify: (r) => /\bB\b|201/i.test(r),
  },
  {
    id: 'mmlu-2',
    dataset: 'MMLU',
    prompt: 'Answer with only the letter (A, B, C, or D): What is the average time complexity of binary search on a sorted array of n items? A) O(1) B) O(log n) C) O(n) D) O(n log n)',
    verify: (r) => /\bB\b|O\(log\s*n\)/i.test(r),
  },
  {
    id: 'gsm8k-1',
    dataset: 'GSM8K',
    prompt: 'A store sells notebooks for $3 each. Maya buys 7 notebooks and pays with a $50 bill. How much change does she receive? Give the final number clearly.',
    verify: (r) => /\b29\b/.test(r),
  },
  {
    id: 'gsm8k-2',
    dataset: 'GSM8K',
    prompt: 'What is 17 * 23? Show your final numeric answer clearly.',
    verify: (r) => /\b391\b/.test(r),
  },
  {
    id: 'humaneval-1',
    dataset: 'HumanEval',
    prompt: 'Write a short TypeScript function named `isPalindrome(s: string): boolean` that ignores case and non-alphanumeric characters.',
    verify: (r) => /function\s+isPalindrome|const\s+isPalindrome/i.test(r) && /reverse|while|for/i.test(r),
  },
];

let activeBenchmarkRunning = false;

export async function runInternalBenchmarkSuite(
  modelIds?: string[],
): Promise<BenchmarkRunRecord> {
  if (activeBenchmarkRunning) {
    throw new Error('A benchmark run is already in progress.');
  }
  activeBenchmarkRunning = true;

  const targetIds =
    modelIds && modelIds.length > 0
      ? modelIds.slice(0, 4)
      : [
          'google/gemini-3-flash-preview',
          'openai/gpt-4o',
          'anthropic/claude-opus-4.7',
        ];

  const runId = crypto.randomUUID();
  const startedAt = new Date().toISOString();

  db.prepare(
    `INSERT INTO benchmark_runs (id, dataset, status, models_tested, started_at, summary)
     VALUES (?, ?, 'running', ?, ?, ?)`,
  ).run(runId, 'MMLU + GSM8K + HumanEval (sample)', targetIds.length, startedAt, 'Running sample suite...');

  try {
    let totalPassed = 0;
    let totalTests = 0;

    for (const rawId of targetIds) {
      const model = findModelById(rawId);
      const startMs = Date.now();
      let modelPassed = 0;
      const modelTotal = BENCHMARK_SAMPLE_TASKS.length;

      for (const task of BENCHMARK_SAMPLE_TASKS) {
        try {
          const result = await streamModelResponse({
            model,
            prompt: task.prompt,
            history: [],
            responseMode: 'Fast',
            onDelta: () => {},
          });
          if (task.verify(result.text)) {
            modelPassed += 1;
          }
        } catch {
          // Task failure counted as failed
        }
      }

      const latencyMs = Date.now() - startMs;
      const score = Math.round((modelPassed / modelTotal) * 100);
      totalPassed += modelPassed;
      totalTests += modelTotal;

      db.prepare(
        `INSERT INTO benchmark_scores
          (id, run_id, model_id, model_name, dataset, score, passed, total, latency_ms, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        crypto.randomUUID(),
        runId,
        model.id,
        model.name,
        'MMLU/GSM8K/HumanEval',
        score,
        modelPassed,
        modelTotal,
        latencyMs,
        new Date().toISOString(),
      );
    }

    const completedAt = new Date().toISOString();
    const summary = `Completed ${totalTests} sample tasks across ${targetIds.length} models (${totalPassed}/${totalTests} passed).`;

    db.prepare(
      `UPDATE benchmark_runs SET status = 'completed', completed_at = ?, summary = ? WHERE id = ?`,
    ).run(completedAt, summary, runId);

    db.prepare(
      `INSERT INTO notifications (id, type, title, message, is_read, created_at)
       VALUES (?, 'benchmark', ?, ?, 0, ?)`,
    ).run(
      crypto.randomUUID(),
      'Internal Benchmark Completed',
      summary,
      completedAt,
    );

    return {
      id: runId,
      dataset: 'MMLU + GSM8K + HumanEval (sample)',
      status: 'completed',
      modelsTested: targetIds.length,
      startedAt,
      completedAt,
      summary,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Benchmark failed.';
    db.prepare(
      `UPDATE benchmark_runs SET status = 'failed', completed_at = ?, summary = ? WHERE id = ?`,
    ).run(new Date().toISOString(), message, runId);
    throw err;
  } finally {
    activeBenchmarkRunning = false;
  }
}

export function getBenchmarkOverview(): {
  runs: BenchmarkRunRecord[];
  latestScores: BenchmarkScoreRecord[];
} {
  const runsRaw = db
    .prepare('SELECT * FROM benchmark_runs ORDER BY started_at DESC LIMIT 10')
    .all() as Array<{
    id: string;
    dataset: string;
    status: string;
    models_tested: number;
    started_at: string;
    completed_at: string | null;
    summary: string | null;
  }>;

  const scoresRaw = db
    .prepare(
      `SELECT * FROM benchmark_scores ORDER BY created_at DESC LIMIT 50`,
    )
    .all() as Array<{
    id: string;
    run_id: string;
    model_id: string;
    model_name: string;
    dataset: string;
    score: number;
    passed: number;
    total: number;
    latency_ms: number;
    created_at: string;
  }>;

  return {
    runs: runsRaw.map((r) => ({
      id: r.id,
      dataset: r.dataset,
      status: r.status,
      modelsTested: r.models_tested,
      startedAt: r.started_at,
      completedAt: r.completed_at,
      summary: r.summary ?? undefined,
    })),
    latestScores: scoresRaw.map((s) => ({
      id: s.id,
      runId: s.run_id,
      modelId: s.model_id,
      modelName: s.model_name,
      dataset: s.dataset,
      score: s.score,
      passed: s.passed,
      total: s.total,
      latencyMs: s.latency_ms,
      createdAt: s.created_at,
    })),
  };
}

export function getLatestBenchmarkScoreMap(): Record<string, number> {
  const rows = db
    .prepare(
      `SELECT model_id, score FROM benchmark_scores ORDER BY created_at ASC`,
    )
    .all() as Array<{ model_id: string; score: number }>;
  const map: Record<string, number> = {};
  for (const r of rows) {
    map[r.model_id] = r.score;
  }
  return map;
}
