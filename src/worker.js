// voting-bloc Worker: API routes only. Static assets (public/) are served
// by the assets binding; everything that doesn't match an asset lands here.

// Valid slugs, generated from content/ballot.md (scripts/build.mjs asserts these match).
const VALID_PROJECT_IDS = new Set([
  "block-smarty",
  "boss-fight-club",
  "brickfair-2-0",
  "museum-of-extremely-specific-interests",
  "once-upon-a-place",
  "postcards-from-azeroth",
  "the-daily-sniff",
  "thinking-in-4d",
  "this-house-has-patch-notes",
  "who-fixed-this",
]);

const VOTER_COOKIE = "voter_id";
const YEAR = 60 * 60 * 24 * 365;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/ballot") return getBallot(request, env);
    if (url.pathname === "/api/vote") {
      if (request.method === "GET") return getCurrentVote(request, env);
      if (request.method === "POST") return castVote(request, env);
      return json({ error: "Method not allowed" }, 405);
    }
    return json({ error: "Not found" }, 404);
  },
};

function json(obj, status = 200, headers = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function readVoterCookie(request) {
  const raw = request.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === VOTER_COOKIE) return rest.join("=");
  }
  return null;
}

// The single active ballot: the newest one. (Single-ballot site for now;
// the schema already supports a sequence of ballots over time.)
async function currentBallot(env) {
  return await env.DB
    .prepare(
      "SELECT id, slug, question, status, opened_at, closed_at FROM ballots ORDER BY id DESC LIMIT 1"
    )
    .first();
}

// GET /api/ballot — status always; per-project counts ONLY when closed.
async function getBallot(request, env) {
  const ballot = await currentBallot(env);
  if (!ballot) return json({ error: "No ballot exists" }, 404);
  const out = {
    id: ballot.id,
    slug: ballot.slug,
    question: ballot.question,
    status: ballot.status,
  };
  if (ballot.status === "closed") {
    out.closedAt = ballot.closed_at;
    // Order: votes desc, then stable ballot order (slug A-Z) for ties.
    const counts = await env.DB
      .prepare(
        `SELECT project_id AS projectId, COUNT(*) AS votes
         FROM votes WHERE ballot_id = ?
         GROUP BY project_id
         ORDER BY votes DESC, project_id ASC`
      )
      .bind(ballot.id)
      .all();
    out.results = counts.results;
  }
  return json(out);
}

// end of routes

async function getCurrentVote(request, env) {
  const voterId = readVoterCookie(request);
  if (!voterId) return json({ projectId: null });
  const ballot = await currentBallot(env);
  if (!ballot) return json({ projectId: null });
  const row = await env.DB
    .prepare("SELECT project_id FROM votes WHERE ballot_id = ? AND voter_id = ?")
    .bind(ballot.id, voterId)
    .first();
  return json({ projectId: row ? row.project_id : null });
}

async function castVote(request, env) {
  const ballot = await currentBallot(env);
  if (!ballot) return json({ error: "No ballot exists" }, 404);
  if (ballot.status === "closed") {
    return json({ error: "Voting is closed for this ballot" }, 409);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }
  const projectId = typeof body.projectId === "string" ? body.projectId : null;
  if (!projectId || !VALID_PROJECT_IDS.has(projectId)) {
    return json({ error: "Unknown projectId" }, 400);
  }

  // Server-side identity: reuse the cookie if present, otherwise mint a new
  // opaque id. Never trust a client-supplied id.
  let voterId = readVoterCookie(request);
  let setCookie = null;
  if (!voterId || !/^[a-f0-9-]{36}$/i.test(voterId)) {
    voterId = crypto.randomUUID();
    setCookie = `${VOTER_COOKIE}=${voterId}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${YEAR}`;
  }

  await env.DB
    .prepare(
      `INSERT INTO votes (ballot_id, voter_id, project_id, updated_at)
       VALUES (?1, ?2, ?3, datetime('now'))
       ON CONFLICT(ballot_id, voter_id) DO UPDATE SET
         project_id = excluded.project_id,
         updated_at = excluded.updated_at`
    )
    .bind(ballot.id, voterId, projectId)
    .run();

  return json(
    { ok: true, message: "Vote logged", projectId },
    200,
    setCookie ? { "set-cookie": setCookie } : {}
  );
}