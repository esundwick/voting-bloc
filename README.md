# Voting Bloc

A one-question ballot site: visitors vote on which of ten candidate projects Evan should build next. Flip a tile, read the pitch, cast (or switch) your one vote.

Built as a Cloudflare Worker with static assets and a D1 (SQLite) database. Deploy config targets Cloudflare (D1 `voting-bloc`, custom domain `vote.evansundwick.com`); local dev stays entirely local unless a command is given `--remote`.

## Run locally

Requires Node ≥ 20 and pnpm (or npm; swap `pnpm exec` → `npx`).

```sh
pnpm install               # install wrangler + font package
pnpm build                 # parse content/ballot.md -> public/ballot.json (also copies nothing; run after editing markdown)
pnpm migrate:local         # apply migrations/0001_init.sql to the local D1 db (pnpm exec wrangler d1 migrations apply voting-bloc --local)
pnpm dev                   # wrangler dev -> http://localhost:8787
```

Open **http://localhost:8787**.

`pnpm build` regenerates `public/ballot.json` from the markdown source and asserts the worker's slug list still matches. It also copies `@fontsource-variable/space-grotesk`'s woff2 into `public/fonts/` only once (initial setup did `cp node_modules/@fontsource-variable/space-grotesk/files/space-grotesk-latin-wght-normal.woff2 public/fonts/` — re-run if you upgrade the font package).

## Content source of truth

`content/ballot.md` — the ballot blurbs, copied from Evan's Obsidian note. It opens with front matter for the page header (`title:` for the H1 and document title, `intro:` for the line under it), followed by ten `# Title` sections each with one paragraph (some with *italics*). Edit there, then `pnpm build` — the header text and tiles both come from this file.

## Closing a ballot (CLI: local by default, `--remote` for D1)

The ballot has a status (`open`/`closed`) in the `ballots` table; votes are keyed per ballot (`ballot_id` + `voter_id` unique). These scripts shell out to `wrangler d1 execute voting-bloc` — **local (`.wrangler/state`) unless you pass `--remote`**, which targets the deployed D1 database. The target (LOCAL vs REMOTE) is printed before any SQL runs; a wrong guess here is how you wipe production data, so read it.

```sh
pnpm poll:simulate 25   # seed 25 simulated votes for the current ballot (deterministic, fixed seed; clears and re-seeds first)
pnpm poll:close         # close the current ballot (sets closed_at; UI shows results, POST /api/vote -> 409)
pnpm poll:open          # reopen the current ballot (voting works again, counts hidden)
pnpm poll:new "Next question?"   # start a NEW ballot row (old ballots stay in the DB; only the newest is active)
```

### Targeting the deployed database

Add `--remote` to any of the commands (works for `poll:close`, `poll:open`, `poll:new`; put it before or after the positional args). Without it, they keep using the local D1 database.

```sh
pnpm poll:close --remote                 # close the live ballot on the deployed DB
pnpm poll:open --remote                  # reopen it
pnpm poll:new "Next question?" --remote  # add a ballot to the live DB (optional [slug] still works)
pnpm poll:simulate 25 --remote           # write 25 FAKE votes to the live DB — clears existing votes on the current ballot first
```

Convenience scripts do the same thing: `pnpm poll:close:remote`, `pnpm poll:open:remote`, `pnpm poll:new:remote "Question?"`, `pnpm poll:simulate:remote 25` (N defaults to 25 for `poll:simulate:remote`).

Remote needs wrangler logged in to the Cloudflare account that owns the D1 database (`wrangler login`, or `CLOUDFLARE_API_TOKEN` in the environment) — otherwise wrangler fails with an auth error. Remote scripts write to real user-facing data: `poll:simulate --remote` deletes the current ballot's votes before seeding, so don't run it against a live ballot you care about. `--remote` is never implied by any of these scripts; local remains the default.

## Closed state

When the ballot is closed, `GET /api/ballot` returns `{status:"closed", results:[{projectId, votes}, …]}` and the page shows the results **above the grid, below the intro**: a bordered winner panel (title, full description, vote count, accent dot/left border in the winner's tile color) plus a compact 2nd/3rd-place list (ties share a place, ordered by count then ballot order). All 10 tiles still flip on click, but every vote button is disabled ("Voting closed"; a device's existing vote still shows "Voted ✓"). While open, `GET /api/ballot` returns no counts — tallies stay hidden until close.

## API

| Route | Method | Behavior |
|---|---|---|
| `/api/ballot` | `GET` | Current ballot's `{id, slug, question, status}`; adds `closedAt` + `results` (per-project counts) **only when closed**. |
| `/api/vote` | `GET` | Returns `{projectId}` for the current voter's cookie on the current ballot, or `null`. |
| `/api/vote` | `POST` | Body `{projectId}`. Validates against the 10 known slugs (400 otherwise). **409 `{"error":"Voting is closed for this ballot"}` when closed.** Upserts the vote and returns `{ok:true, message:"Vote logged", projectId}`. |

## Vote rules

- **One vote per device, per ballot.** Identity is a server-minted opaque UUID in an HttpOnly, SameSite=Lax cookie (`voter_id`, 1-year max-age). The server never trusts a client-supplied id — no `POST /api/vote` body field can change who you are.
- **Switchable.** Voting for a different project updates the existing row (upsert on the unique `(ballot_id, voter_id)`). Re-voting the same project is idempotent.
- **No counts while open.** The UI only ever shows *your* current choice ("Voted ✓" on that tile). Tallies are exposed only once the ballot is closed.
- **No accounts, no PII.** IPs are not logged; the DB stores only the opaque voter id and project id.

## Schema (D1)

```sql
CREATE TABLE ballots (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  slug       TEXT NOT NULL UNIQUE,
  question   TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  opened_at  TEXT NOT NULL DEFAULT (datetime('now')),
  closed_at  TEXT
);
CREATE TABLE votes (
  ballot_id  INTEGER NOT NULL REFERENCES ballots(id),
  voter_id   TEXT NOT NULL,
  project_id TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (ballot_id, voter_id)
);
CREATE INDEX idx_votes_project ON votes(ballot_id, project_id);
```

Migration lives in `migrations/0001_init.sql`; local D1 state is in `.wrangler/state` (gitignored).

## Front-end

Hand-written HTML/CSS/JS — no framework, no build bundle. Ten flip tiles in a 2-column × 5-row CSS grid (14px gap), one column on narrow screens, fixed 4:3 aspect. Each project has its own muted deep color (indigo, teal, rust, plum, olive, navy, ochre, moss, wine, slate — all ≥ 4.5:1 contrast with white text, WCAG AA). Tiles flip with a 3D `rotateY` transform on click / Enter / Space (tiles are `role="button"` with `tabindex="0"`; the vote button is a real `<button>` and so is not nested inside one). With `prefers-reduced-motion`, the flip becomes a crossfade. Tile order is shuffled per visitor on load. Headings are Space Grotesk (self-hosted variable woff2); body is a regular system sans.

## Cloudflare deploy

`wrangler.jsonc` now points at the real D1 database (`voting-bloc`, binding `DB`) and route (`vote.evansundwick.com`, custom domain); migrations `0001` + `0002` have been applied to the remote D1. To ship a code change:

1. `pnpm build` (regenerates `public/ballot.json`; wrangler also runs this as `build.command`).
2. `wrangler deploy` — assets ship alongside the worker.
3. `pnpm migrate:remote` whenever a new migration lands in `migrations/`.

Operating the live ballot after deploy uses the same poll CLI with `--remote` (see “Closing a ballot” above): e.g. `pnpm poll:close --remote` to reveal results on the live site. Requires `wrangler login` / a `CLOUDFLARE_API_TOKEN` with D1 + Workers edit access.

## Future (not built): archive pages for past ballots

The multi-ballot schema is now **in place** (`ballots` table with open/closed status, votes keyed per ballot). What's still to build: when a new ballot opens, the previous closed ballot becomes a **static archive page** mirroring this closed experience (frozen results at the top, tiles still flippable, no voting). Until then the site stays single-active-ballot; closed ballots and their votes stay in the DB untouched.
