-- XQC AI Arcade & Swarm Studio - Initial D1 Schema
-- All application data is non-PII arcade telemetry and studio workflow sessions.

CREATE TABLE IF NOT EXISTS leaderboard_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_slug TEXT NOT NULL CHECK (game_slug IN ('western-rob-run', 'pong-master', 'hank-cctv', 'asmon-td', 'ridge-rush')),
  player_handle TEXT NOT NULL CHECK (length(player_handle) BETWEEN 2 AND 20),
  score INTEGER NOT NULL CHECK (score >= 0 AND score <= 100000),
  metadata_json TEXT NOT NULL CHECK (length(metadata_json) <= 2048),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_leaderboard_game_score
  ON leaderboard_scores (game_slug, score DESC, created_at ASC);

CREATE TABLE IF NOT EXISTS ghost_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  track_id TEXT NOT NULL CHECK (track_id IN ('ridge-hairpin', 'canyon-switchback')),
  player_handle TEXT NOT NULL CHECK (length(player_handle) BETWEEN 2 AND 20),
  lap_ms INTEGER NOT NULL CHECK (lap_ms >= 12000 AND lap_ms <= 600000),
  path_json TEXT NOT NULL CHECK (length(path_json) <= 28000),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_ghost_runs_track_lap
  ON ghost_runs (track_id, lap_ms ASC, created_at ASC);

CREATE TABLE IF NOT EXISTS swarm_sessions (
  id TEXT PRIMARY KEY CHECK (length(id) BETWEEN 8 AND 64),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 3 AND 120),
  preset TEXT NOT NULL CHECK (preset IN ('swarm', 'zerg', 'megacook')),
  lanes_json TEXT NOT NULL CHECK (length(lanes_json) <= 16384),
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'archived')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_swarm_sessions_created
  ON swarm_sessions (created_at DESC);

CREATE TABLE IF NOT EXISTS prompt_translations (
  id TEXT PRIMARY KEY CHECK (length(id) BETWEEN 8 AND 64),
  raw_input TEXT NOT NULL CHECK (length(raw_input) BETWEEN 3 AND 1200),
  translated_spec TEXT NOT NULL CHECK (length(translated_spec) <= 6000),
  tags_json TEXT NOT NULL CHECK (length(tags_json) <= 1024),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_prompt_translations_created
  ON prompt_translations (created_at DESC);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket_key TEXT PRIMARY KEY CHECK (length(bucket_key) <= 128),
  window_start INTEGER NOT NULL,
  request_count INTEGER NOT NULL CHECK (request_count >= 0)
);
