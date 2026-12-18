-- One vote per voter (device cookie). Unique on voter_id so a re-vote
-- updates the existing row instead of duplicating it.
CREATE TABLE IF NOT EXISTS votes (
  voter_id  TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_votes_project ON votes(project_id);