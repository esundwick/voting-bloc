# Voting Bloc

A one-question ballot site: visitors vote on which of ten candidate projects Evan should build next. Flip a tile, read the pitch, cast (or switch) your one vote.

Built as a Cloudflare Worker with static assets and a D1 (SQLite) database. **Local only for now** — nothing has been deployed.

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

`content/ballot.md` — the ballot blurbs, copied from Evan's Obsidian note. Ten `# Title` sections, each followed by one paragraph (some with *italics*). Edit there, then `pnpm build`.

## API

| Route | Method | Behavior |
|---|---|---|
| `/api/vote` | `GET` | Returns `{projectId}` for the current voter's cookie, or `null`. |
| `/api/vote` | `POST` | Body `{projectId}`. Validates against the 10 known slugs (400 otherwise). Upserts the vote and returns `{ok:true, message:"Vote logged", projectId}`. |

## Vote rules

- **One vote per device.** Identity is a server-minted opaque UUID in an HttpOnly, SameSite=Lax cookie (`voter_id`, 1-year max-age). The server never trusts a client-supplied id — no `POST /api/vote` body field can change who you are.
- **Switchable.** Voting for a different project updates the existing row (upsert on the unique `voter_id`). Re-voting the same project is idempotent.
- **No counts anywhere.** The UI only ever shows *your* current choice ("Voted ✓" on that tile). No tallies are exposed.
- **No accounts, no PII.** IPs are not logged; the DB stores only the opaque voter id and project id.

## Schema (D1)

```sql
CREATE TABLE votes (
  voter_id   TEXT PRIMARY KEY,      -- opaque cookie uuid
  project_id TEXT NOT NULL,          -- one of the 10 ballot slugs
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_votes_project ON votes(project_id);
```

Migration lives in `migrations/0001_init.sql`; local D1 state is in `.wrangler/state` (gitignored).

## Front-end

Hand-written HTML/CSS/JS — no framework, no build bundle. Ten flip tiles in a 2-column × 5-row CSS grid (14px gap), one column on narrow screens, fixed 4:3 aspect. Each project has its own muted deep color (indigo, teal, rust, plum, olive, navy, ochre, moss, wine, slate — all ≥ 4.5:1 contrast with white text, WCAG AA). Tiles flip with a 3D `rotateY` transform on click / Enter / Space (tiles are `role="button"` with `tabindex="0"`; the vote button is a real `<button>` and so is not nested inside one). With `prefers-reduced-motion`, the flip becomes a crossfade. Tile order is shuffled per visitor on load. Headings are Space Grotesk (self-hosted variable woff2); body is a regular system sans.

## Future Cloudflare deploy (not done)

When it's time to ship:

1. `wrangler d1 create voting-bloc` and put the real `database_id` into `wrangler.jsonc` (the current value is a local-only placeholder).
2. `pnpm migrate:remote` to apply the migration to the real D1 database.
3. `wrangler deploy` (assets ship alongside the worker). Add a custom domain route (e.g. `vote.evansundwick.com`) in the Cloudflare dashboard.

No deploy, remote, or push has been done — this repo is local-only by design.
## Future (not built): close a vote, keep an archive, new ballots

Evan wants to be able to **close a vote** when he's satisfied with it, keep that ballot as an
**archive page with the result at the top**, and then put up new ballots. Deferred to a future
deploy.

The current schema is single-ballot: `votes` has no ballot id, no closed/open state and no history.
A multi-ballot version will need something like: a `ballots` table (id/slug, question/intro,
status `open`/`closed`, opened_at/closed_at) and a `votes` keyed by `(ballot_id, voter_id)` so a
voter's one vote applies per ballot, plus an archive view that aggregates counts for closed
ballots. Keep the existing rule that tallies are only shown once a ballot is closed.
