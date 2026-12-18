// Build step: parse content/ballot.md into public/ballot.json.
// Source of truth stays the markdown file; this script just converts it.
// Usage: node scripts/build.mjs
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const md = await readFile(path.join(root, "content/ballot.md"), "utf8");

// Front matter at the top of ballot.md carries the page header:
// ---
// title: Voting Bloc
// intro: One-line description...
// ---
const fm = md.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
let pageTitle = null;
let intro = null;
let body = md;
if (fm) {
  body = md.slice(fm[0].length);
  for (const line of fm[1].split(/\r?\n/)) {
    const m = line.match(/^(title|intro):\s*(.*)$/);
    if (!m) continue;
    if (m[1] === "title") pageTitle = m[2].trim();
    else intro = m[2].trim();
  }
}
if (!pageTitle || !intro) {
  throw new Error("content/ballot.md needs front matter with title: and intro:");
}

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
for (const raw of body.split(/\r?\n/)) {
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
  JSON.stringify({ title: pageTitle, intro, projects }, null, 2) + "\n"
);
console.log(`Wrote public/ballot.json (${projects.length} projects, header: ${pageTitle})`);
