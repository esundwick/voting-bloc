// Close / reopen the current ballot, or start a new one, in the LOCAL D1 db.
// Usage:
//   node scripts/poll.mjs close            -> pnpm poll:close
//   node scripts/poll.mjs open             -> pnpm poll:open
//   node scripts/poll.mjs new "Question?" [slug]  -> pnpm poll:new "Question?"
// Local-only: this always targets wrangler's --local D1 state; nothing remote.
import { writeFile, unlink } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tmp = path.join(root, ".tmp-poll.sql");

const cmd = process.argv[2];
const arg = process.argv[3];

function d1(sql) {
  return spawnSync("pnpm", ["exec", "wrangler", "d1", "execute", "voting-bloc", "--local", "--file", tmp], {
    cwd: root,
    stdio: "inherit",
  });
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
    console.error('Usage: pnpm poll:new "Question for the new ballot?" [slug]');
    process.exit(1);
  }
  const slug = process.argv[4] || "ballot-" + randomUUID().slice(0, 8);
  await run(`
INSERT INTO ballots (slug, question) VALUES ('${slug.replace(/'/g, "''")}', '${arg.replace(/'/g, "''")}');
`);
} else {
  console.error("Usage: node scripts/poll.mjs close | open | new \"Question?\" [slug]");
  process.exit(1);
}