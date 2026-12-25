import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'ai-chat-hub.db');

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS password_resets (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    mode TEXT NOT NULL,
    title TEXT NOT NULL,
    model_id TEXT NOT NULL,
    secondary_model_id TEXT,
    battle_vote TEXT,
    battle_revealed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_conversations_owner_updated
    ON conversations(owner_id, updated_at DESC);

  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL,
    role TEXT NOT NULL,
    slot TEXT NOT NULL DEFAULT 'main',
    model_id TEXT,
    model_name TEXT,
    content TEXT NOT NULL,
    thinking_summary TEXT,
    citations_json TEXT,
    attachments_json TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_messages_conv_created
    ON messages(conversation_id, created_at ASC);

  CREATE TABLE IF NOT EXISTS battle_votes (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    model_a_id TEXT NOT NULL,
    model_b_id TEXT NOT NULL,
    winner TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS user_settings (
    owner_id TEXT PRIMARY KEY,
    default_model_id TEXT NOT NULL,
    default_response_mode TEXT NOT NULL,
    default_system_prompt TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS vote_audit (
    id TEXT PRIMARY KEY,
    vote_id TEXT,
    owner_id TEXT NOT NULL,
    ip_hash TEXT NOT NULL,
    pair_key TEXT NOT NULL,
    winner TEXT NOT NULL,
    weight REAL NOT NULL DEFAULT 1.0,
    voter_tier TEXT NOT NULL DEFAULT 'guest',
    is_suspicious INTEGER NOT NULL DEFAULT 0,
    suspicious_reason TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_vote_audit_ip_created
    ON vote_audit(ip_hash, created_at DESC);

  CREATE INDEX IF NOT EXISTS idx_vote_audit_owner_pair
    ON vote_audit(owner_id, pair_key, created_at DESC);

  CREATE TABLE IF NOT EXISTS leaderboard_snapshots (
    id TEXT PRIMARY KEY,
    week_label TEXT NOT NULL,
    category TEXT NOT NULL,
    model_id TEXT NOT NULL,
    model_name TEXT NOT NULL,
    provider TEXT NOT NULL,
    elo REAL NOT NULL,
    votes INTEGER NOT NULL,
    ci REAL NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_lb_snapshots_cat_week
    ON leaderboard_snapshots(category, week_label);

  CREATE TABLE IF NOT EXISTS external_scores (
    id TEXT PRIMARY KEY,
    model_id TEXT NOT NULL,
    model_name TEXT NOT NULL,
    provider TEXT NOT NULL,
    source TEXT NOT NULL,
    category TEXT NOT NULL,
    score REAL NOT NULL,
    elo_equivalent REAL,
    source_url TEXT,
    tos_verified INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS benchmark_runs (
    id TEXT PRIMARY KEY,
    dataset TEXT NOT NULL,
    status TEXT NOT NULL,
    models_tested INTEGER NOT NULL DEFAULT 0,
    started_at TEXT NOT NULL,
    completed_at TEXT,
    summary TEXT
  );

  CREATE TABLE IF NOT EXISTS benchmark_scores (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL,
    model_id TEXT NOT NULL,
    model_name TEXT NOT NULL,
    dataset TEXT NOT NULL,
    score REAL NOT NULL,
    passed INTEGER NOT NULL,
    total INTEGER NOT NULL,
    latency_ms INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (run_id) REFERENCES benchmark_runs(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS catalog_overrides (
    model_id TEXT PRIMARY KEY,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    fallback_model_id TEXT,
    admin_note TEXT,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS catalog_models_state (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    provider TEXT NOT NULL,
    version_tag TEXT,
    description TEXT,
    slogan TEXT,
    context_k INTEGER NOT NULL DEFAULT 0,
    max_output_tokens INTEGER,
    input_price_per_m REAL NOT NULL DEFAULT 0,
    output_price_per_m REAL NOT NULL DEFAULT 0,
    capabilities_json TEXT NOT NULL,
    status TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS catalog_sync_logs (
    id TEXT PRIMARY KEY,
    trigger_type TEXT NOT NULL,
    status TEXT NOT NULL,
    added_count INTEGER NOT NULL DEFAULT 0,
    updated_count INTEGER NOT NULL DEFAULT 0,
    deprecated_count INTEGER NOT NULL DEFAULT 0,
    summary TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
`);

// Safe migration: add optional weight/category columns to battle_votes if missing
const voteCols = db
  .prepare("PRAGMA table_info('battle_votes')")
  .all() as Array<{ name: string }>;
const colNames = new Set(voteCols.map((c) => c.name));
if (!colNames.has('weight')) {
  db.exec('ALTER TABLE battle_votes ADD COLUMN weight REAL NOT NULL DEFAULT 1.0');
}
if (!colNames.has('category')) {
  db.exec("ALTER TABLE battle_votes ADD COLUMN category TEXT NOT NULL DEFAULT 'overall'");
}

const modelCols = db
  .prepare("PRAGMA table_info('catalog_models_state')")
  .all() as Array<{ name: string }>;
if (!modelCols.some((c) => c.name === 'elo')) {
  db.exec('ALTER TABLE catalog_models_state ADD COLUMN elo REAL NOT NULL DEFAULT 1000.0');
}

const msgCols = db
  .prepare("PRAGMA table_info('messages')")
  .all() as Array<{ name: string }>;
if (!msgCols.some((c) => c.name === 'media_json')) {
  db.exec('ALTER TABLE messages ADD COLUMN media_json TEXT');
}
