-- Multi-ballot schema: a `ballots` table holds each ballot's question and
-- open/closed state; votes are keyed per ballot (ballot_id + voter_id unique,
-- so a device still gets exactly one vote per ballot).
CREATE TABLE IF NOT EXISTS ballots (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  slug       TEXT NOT NULL UNIQUE,
  question   TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  opened_at  TEXT NOT NULL DEFAULT (datetime('now')),
  closed_at  TEXT
);

-- Seed the current ballot (the ten-project "what should Evan build next" one).
INSERT OR IGNORE INTO ballots (id, slug, question)
VALUES (1, 'what-should-evan-build-next', 'What should Evan build next?');

-- Re-key votes per ballot. The pre-0002 local DB was empty; if any rows did
-- exist, they belonged to the seeded ballot above.
CREATE TABLE votes_new (
  ballot_id  INTEGER NOT NULL REFERENCES ballots(id),
  voter_id   TEXT NOT NULL,
  project_id TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (ballot_id, voter_id)
);
INSERT INTO votes_new (ballot_id, voter_id, project_id, updated_at)
  SELECT 1, voter_id, project_id, updated_at FROM votes;
DROP TABLE votes;
ALTER TABLE votes_new RENAME TO votes;
CREATE INDEX IF NOT EXISTS idx_votes_project ON votes(ballot_id, project_id);