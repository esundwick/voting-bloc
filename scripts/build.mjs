// Build step: parse content/ballot.md into public/ballot.json.
// Source of truth stays the markdown file; this script just converts it.
// Usage: node scripts/build.mjs
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const md = await readFile(path.join(root, "content/ballot.md"), "utf8");

const slugify = (s) =>
  s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

// inline markdown -> HTML (italics only, per source)
const inline = (s) =>
  s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]))
   .replace(/\*([^*\n]+)\*/g, "<em>$1</em>");

const colors = {
  "block-smarty": "#3B3B6D",
  "boss-fight-club": "#8A3B24",
  "brickfair-2-0": "#8A5A14",
  "museum-of-extremely-specific-interests": "#5C3457",
  "once-upon-a-place": "#1D5C5A",
  "postcards-from-azeroth": "#44505A",
  "the-daily-sniff": "#6E2434",
  "thinking-in-4d": "#1F2E4A",
  "this-house-has-patch-notes": "#555C2A",
  "who-fixed-this": "#3C5230",
};

const projects = [];
let title = null;
for (const raw of md.split(/\r?\n/)) {
  const line = raw.trim();
  if (!line) continue;
  const h = line.match(/^#\s+(.*)$/);
  if (h) {
    title = h[1];
    continue;
  }
  if (title) {
    const slug = slugify(title);
    if (!(slug in colors)) throw new Error(`No color assigned for slug "${slug}" (${title})`);
    projects.push({ slug, title, description: inline(line), color: colors[slug] });
    title = null;
  }
}

if (projects.length !== 10) throw new Error(`Expected 10 projects, parsed ${projects.length}`);

// Keep worker.js literal set in sync with the ballot.
const worker = await readFile(path.join(root, "src/worker.js"), "utf8");
const workerSlugs = [...worker.matchAll(/"([a-z0-9-]+)"/g)].map((m) => m[1]);
const missing = projects.map((p) => p.slug).filter((s) => !workerSlugs.includes(s));
if (missing.length) throw new Error(`worker.js VALID_PROJECT_IDS missing slugs: ${missing.join(", ")}`);

await writeFile(
  path.join(root, "public/ballot.json"),
  JSON.stringify({ projects }, null, 2) + "\n"
);
console.log(`Wrote public/ballot.json (${projects.length} projects)`);