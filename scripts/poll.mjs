// Close / reopen the current ballot, or start a new one, in a D1 db.
// Usage:
//   node scripts/poll.mjs close [--remote]                  -> pnpm poll:close [--remote]
//   node scripts/poll.mjs open [--remote]                   -> pnpm poll:open [--remote]
//   node scripts/poll.mjs new "Question?" [slug] [--remote]  -> pnpm poll:new "Question?" [slug] [--remote]
//
// Local is the default (wrangler --local, .wrangler/state). Pass --remote to target
// the deployed D1 database instead. --remote writes to the live/production DB, so the
// script prints the target it resolved before running.
import { writeFile, unlink } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tmp = path.join(root, ".tmp-poll.sql");

// Parse args: --remote (or --local) anywhere; everything else is positional.
const argv = process.argv.slice(2);
let remote = false;
for (const a of argv) {
  if (a === "--remote") remote = true;
  else if (a === "--local") remote = false;
  else if (a.startsWith("-")) {
    console.error(`Unknown flag: ${a}\nUsage: node scripts/poll.mjs close|open|new "Question?" [slug] [--remote]`);
    process.exit(1);
  }
}
const args = argv.filter((a) => a !== "--remote" && a !== "--local");
const cmd = args[0];
const arg = args[1];
const target = remote ? "REMOTE" : "LOCAL";

function d1() {
  console.log(`Target: ${target} D1 (wrangler d1 execute voting-bloc ${remote ? "--remote" : "--local"})${remote ? "\n  ^ this is the DEPLOYED database" : ""}`);
  return spawnSync(
    "pnpm",
    ["exec", "wrangler", "d1", "execute", "voting-bloc", remote ? "--remote" : "--local", "--file", tmp],
    { cwd: root, stdio: "inherit" }
  );
}

async function run(sql) {
  await writeFile(tmp, sql);
  const r = d1();
  await unlink(tmp).catch(() => {});
  process.exit(r.status ?? 0);
}

if (cmd === "close") {
  await run(`
UPDATE ballots SET status = 'closed', closed_at = datetime('now')
WHERE id = (SELECT MAX(id) FROM ballots);
`);
} else if (cmd === "open") {
  await run(`
UPDATE ballots SET status = 'open', closed_at = NULL
WHERE id = (SELECT MAX(id) FROM ballots);
`);
} else if (cmd === "new") {
  if (!arg) {
    console.error('Usage: pnpm poll:new "Question for the new ballot?" [slug] [--remote]');
    process.exit(1);
  }
  const slug = args[2] || "ballot-" + randomUUID().slice(0, 8);
  await run(`
INSERT INTO ballots (slug, question) VALUES ('${slug.replace(/'/g, "''")}', '${arg.replace(/'/g, "''")}');
`);
} else {
  console.error('Usage: node scripts/poll.mjs close | open | new "Question?" [slug] [--remote]');
  process.exit(1);
}
