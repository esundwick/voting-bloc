// Seed N simulated votes for the current (open) ballot in a D1 db,
// from N distinct deterministic voter UUIDs, with a fixed distribution so
// there is a clear winner. Deterministic: same N -> same votes (fixed seed).
// Clears the current ballot's existing votes first.
// Usage: node scripts/simulate.mjs [N] [--remote]   -> pnpm poll:simulate 25 [--remote]
//
// Local is the default (wrangler --local, .wrangler/state). Pass --remote to target
// the deployed D1 database — that writes fake votes to production, so the target is
// printed loudly before anything is written.
import { writeFile, unlink, readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tmp = path.join(root, ".tmp-simulate.sql");

// Parse args: --remote (or --local) anywhere; the remaining positional is N.
const argv = process.argv.slice(2);
let remote = false;
for (const a of argv) {
  if (a === "--remote") remote = true;
  else if (a === "--local") remote = false;
  else if (a.startsWith("-")) {
    console.error(`Unknown flag: ${a}\nUsage: node scripts/simulate.mjs [N] [--remote]`);
    process.exit(1);
  }
}
const pos = argv.filter((a) => a !== "--remote" && a !== "--local");
const N = Number(pos[0] ?? 25);
if (!Number.isInteger(N) || N < 3) {
  console.error("Usage: node scripts/simulate.mjs [N] [--remote] (N >= 3, default 25)");
  process.exit(1);
}

// Ballot slugs in stable order (source: content/ballot.md via ballot.json).
const { projects } = JSON.parse(await readFile(path.join(root, "public/ballot.json"), "utf8"));
const slugs = projects.map((p) => p.slug);

// Deterministic PRNG (mulberry32) with a fixed seed.
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const SEED = 20261217;
const rand = mulberry32(SEED);

// Deterministic v4-shaped UUIDs (not cryptographically random — simulation only).
function simUUID(i) {
  const hex = (n) => {
    let s = "";
    for (let j = 0; j < n; j++) s += "0123456789abcdef"[Math.floor(rand() * 16)];
    return s;
  };
  const variant = "89ab"[Math.floor(rand() * 4)];
  return `${hex(8)}-${hex(4)}-4${hex(3)}-${variant}${hex(3)}-${hex(12)}`;
}

// Distribution plan for the default 25 (scaled proportionally for other N):
// winner 10, 2nd 6, 3rd 4, three also-rans 1-2 each.
const plan = [
  ["once-upon-a-place", 10],
  ["the-daily-sniff", 6],
  ["thinking-in-4d", 4],
  ["block-smarty", 2],
  ["boss-fight-club", 2],
  ["postcards-from-azeroth", 1],
];
const total = plan.reduce((s, [, n]) => s + n, 0);

// Scale the plan to N, then hand out any remainder to the also-rans in order.
const counts = new Map(plan.map(([slug]) => [slug, 0]));
let assigned = 0;
for (const [slug, n] of plan) {
  const q = Math.floor((n / total) * N);
  counts.set(slug, q);
  assigned += q;
}
let i = 0;
const extras = [...counts.keys()].slice(3); // spread remainder over also-rans
while (assigned < N) {
  counts.set(extras[i % extras.length], counts.get(extras[i % extras.length]) + 1);
  assigned++;
  i++;
}

// Build voter list per project.
const voters = [];
for (const [slug, n] of counts) {
  if (!slugs.includes(slug)) throw new Error(`Unknown slug in plan: ${slug}`);
  for (let v = 0; v < n; v++) voters.push([simUUID(v), slug]);
}

const sql =
  `DELETE FROM votes WHERE ballot_id = (SELECT MAX(id) FROM ballots);\n` +
  voters
    .map(
      ([uuid, slug]) =>
        `INSERT INTO votes (ballot_id, voter_id, project_id) VALUES ((SELECT MAX(id) FROM ballots), '${uuid}', '${slug}');`
    )
    .join("\n") +
  "\n";

const target = remote ? "REMOTE" : "LOCAL";
console.log(`Seeding ${voters.length} simulated votes (seed ${SEED}) into ${target} D1…`);
if (remote) {
  console.log("  !! TARGETING THE REMOTE (DEPLOYED) DATABASE — this clears and re-seeds real votes on it !!");
}
await writeFile(tmp, sql);
const r = spawnSync(
  "pnpm",
  ["exec", "wrangler", "d1", "execute", "voting-bloc", remote ? "--remote" : "--local", "--file", tmp],
  { cwd: root, stdio: "inherit" }
);
await unlink(tmp).catch(() => {});
process.exit(r.status ?? 0);
