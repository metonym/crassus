// Change cards from `compare` and `bisect`, rendered: a report directory
// (report.json, an offline index.html, report.md and crops), a terminal
// summary, Markdown and SARIF. The model is `src/core/cards.ts`.
import { existsSync } from "node:fs";
import { mkdir, statfs } from "node:fs/promises";
import { join, posix, resolve } from "node:path";

import { $ } from "bun";

import { version } from "../../package.json";
import type { Crops } from "../browser/compare";
import {
  type Approvals,
  blocking,
  buildReport,
  type Card,
  loc,
  type Report,
} from "../core/cards";
import { CrassusError } from "../core/util";
import { DEFAULT_DIR } from "./args";

/** Crops for `card` elements, by run (`commit`, `""` for compare) and page. */
type RunCrops = Map<string, Crops>;

/** Intended changes, at the project root. */
export const APPROVED_FILE = "crassus.approved.json";

/** The project's approvals, if it has any. */
export async function readApprovals(
  cwd: string,
): Promise<Approvals | undefined> {
  const file = Bun.file(join(cwd, APPROVED_FILE));
  return (await file.exists()) ? ((await file.json()) as Approvals) : undefined;
}

const IMAGES_PER_CARD = 3;
const CONTEXT_LINES = 2;

const label = (c: Card) =>
  c.verdict === "visible" && c.deltaE
    ? `visible (ΔE ${c.deltaE.max.toFixed(1)})`
    : c.verdict === "invisible"
      ? `invisible (${c.invisible})`
      : c.verdict === "token-detached" && c.tokens
        ? `token-detached (${c.tokens.from.join(", ")})`
        : c.verdict;

const counts = (s: Report["summary"]) =>
  `${s["token-detached"] ? `${s["token-detached"]} token-detached, ` : ""}${s.visible} visible, ${s.imperceptible} imperceptible, ${s.invisible} invisible`;

/**
 * Reads the changed rule's source lines, at the commit its side was
 * built from.
 */
export async function attachSources(
  report: Report,
  opts: {
    cwd: string;
    /** The commit each side was built from, if any. */
    shas?: (card: Card) => {
      base?: string | undefined;
      head?: string | undefined;
    };
  },
): Promise<void> {
  const [remote, prefix] = await Promise.all([
    githubUrl(opts.cwd),
    gitPrefix(opts.cwd),
  ]);
  for (const card of report.cards) {
    const rule = card.cause.rule;
    const line = rule?.line;
    if (!rule || !line || !rule.sheet || rule.sheet === "user agent") continue;
    const side = card.cause.kind === "lost" ? "base" : "head";
    const sha = opts.shas?.(card)[side];
    /* eslint-disable no-await-in-loop -- a few cards, one read each */
    const text = sha
      ? await $`git show ${`${sha}:./${rule.sheet}`}`
          .cwd(opts.cwd)
          .quiet()
          .nothrow()
          .then((r) => (r.exitCode === 0 ? r.text() : null))
      : existsSync(resolve(opts.cwd, rule.sheet))
        ? await Bun.file(resolve(opts.cwd, rule.sheet)).text()
        : null;
    /* eslint-enable no-await-in-loop */
    const lines = text?.split("\n");
    const excerpt = lines
      ?.slice(Math.max(0, line - 1 - CONTEXT_LINES), line + CONTEXT_LINES)
      .map(
        (l, i) =>
          `${String(Math.max(1, line - CONTEXT_LINES) + i).padStart(5)} | ${l}`,
      )
      .join("\n");
    card.source = {
      file: rule.sheet,
      line,
      ...(excerpt && { excerpt }),
      vscode: `vscode://file/${resolve(opts.cwd, rule.sheet)}:${line}`,
      ...(remote &&
        sha && {
          github: `${remote}/blob/${sha}/${posix.join(prefix, rule.sheet)}#L${line}`,
        }),
    };
  }
}

const SSH_RE = /^git@([^:]+):(.+?)(?:\.git)?$/;
const HTTPS_RE = /^https:\/\/(github\.com\/.+?)(?:\.git)?$/;

async function gitPrefix(cwd: string): Promise<string> {
  const r = await $`git rev-parse --show-prefix`.cwd(cwd).quiet().nothrow();
  return r.exitCode === 0 ? r.text().trim() : "";
}

async function githubUrl(cwd: string): Promise<string | null> {
  const r = await $`git remote get-url origin`.cwd(cwd).quiet().nothrow();
  if (r.exitCode !== 0) return null;
  const url = r.text().trim();
  const ssh = SSH_RE.exec(url);
  if (ssh?.[1] === "github.com") return `https://github.com/${ssh[2]}`;
  const https = HTTPS_RE.exec(url);
  return https ? `https://${https[1]}` : null;
}

/** Disk space the report keeps free. */
const RESERVE = 512 * 1024 * 1024;

/**
 * Writes `report` to `dir`: report.json, index.html, report.md, base.css
 * and head.css (for `repro` and `verify`), and up to three elements' crops
 * per card (base, head, and a heatmap of what differs).
 */
export async function writeReport(
  dir: string,
  report: Report,
  extra: {
    crops: RunCrops;
    base: string;
    head: string;
    inputs: object;
    /** `dir` as the project names it, for the approve command. */
    label?: string;
  },
): Promise<void> {
  const { encodePng, heatmap } = await import("../browser/png");
  await mkdir(join(dir, "img"), { recursive: true });
  const { bavail, bsize } = await statfs(dir);
  // Crops are small; the sheets dominate. Stop well short of a full disk.
  const needed = extra.base.length + extra.head.length;
  if (bavail * bsize < needed * 4 + RESERVE)
    throw Object.assign(
      new Error(`not enough disk space for the report in ${dir}`),
      { code: "ENOSPC" },
    );
  for (const card of report.cards) {
    let written = 0;
    // Elements whose pixels differ first: they show the change.
    const order = [
      ...card.elements.entries().filter(([, e]) => e.pixels),
      ...card.elements.entries().filter(([, e]) => !e.pixels),
    ];
    for (const [i, el] of order) {
      if (written >= IMAGES_PER_CARD) break;
      const crop = extra.crops.get(el.commit ?? "")?.[el.page]?.[el.path];
      if (!crop) continue;
      const name = `${card.id}-${i}`;
      el.images = {
        base: `img/${name}-base.png`,
        head: `img/${name}-head.png`,
        diff: `img/${name}-diff.png`,
      };
      // eslint-disable-next-line no-await-in-loop -- a few small files
      await Promise.all([
        Bun.write(join(dir, el.images.base), encodePng(crop.base)),
        Bun.write(join(dir, el.images.head), encodePng(crop.head)),
        Bun.write(
          join(dir, el.images.diff),
          encodePng(heatmap(crop.base, crop.head)),
        ),
      ]);
      written++;
    }
  }
  const json = JSON.stringify(
    { ...report, inputs: extra.inputs, crassus: version },
    null,
    2,
  );
  await Promise.all([
    Bun.write(join(dir, "report.json"), json),
    Bun.write(join(dir, "report.md"), formatCardsMarkdown(report)),
    Bun.write(join(dir, "index.html"), reportHtml(report, extra.label)),
    Bun.write(join(dir, "base.css"), extra.base),
    Bun.write(join(dir, "head.css"), extra.head),
  ]);
}

/**
 * One line per verdict, then one per card: what CI logs and agents
 * read first.
 */
export function formatCardsSummary(report: Report, dir?: string): string {
  const { approved } = report.summary;
  const open = blocking(report.cards);
  const lines = [
    `${counts(report.summary)} change card(s)${approved ? `; ${approved} approved, ${open.length} visible card(s) not` : ""}${dir ? ` (report: ${dir})` : ""}`,
  ];
  for (const c of report.cards)
    lines.push(
      `  ${c.id}  ${(c.approved ? `approved ${c.verdict}` : label(c)).padEnd(12)}  ${c.title}  [${c.elements.length} element(s), ${c.pages.length} page(s)]`,
    );
  if (open.length)
    lines.push(`Intended? crassus approve ${open.map((c) => c.id).join(" ")}`);
  return lines.join("\n");
}

/**
 * The cards of a run without `--report`, built from the values alone (no
 * winners): their counts, then the visible and token-detached ones. Only a
 * token card's id is shown: the others' come from their causes, which
 * `--report` finds.
 */
export function formatCardsBrief(cards: Card[]): string {
  const { summary } = buildReport("compare", "", "", cards);
  const lines = [
    `${counts(summary)} change card(s) (--report for their causes, images and ids to approve)`,
  ];
  const shown = cards.filter(
    (c) => c.verdict === "visible" || c.verdict === "token-detached",
  );
  // The id column only when a card has one to show, so a run with none
  // starts each line at its verdict.
  const ids = shown.some((c) => c.cause.kind === "token");
  for (const c of shown)
    lines.push(
      `  ${ids ? `${(c.cause.kind === "token" ? c.id : "").padEnd(10)}  ` : ""}${label(c).padEnd(12)}  ${c.title}  [${c.elements.length} element(s), ${c.pages.length} page(s)]`,
    );
  return lines.join("\n");
}

const fence = (text: string, lang = "") => {
  const ticks = text.includes("```") ? "~~~~" : "```";
  return `${ticks}${lang}\n${text}\n${ticks}`;
};

const trim = (html: string, max = 400) =>
  html.length > max ? `${html.slice(0, max)}…` : html;

/** The element a card shows: one with crops, else one whose pixels differ. */
const shownElement = (card: Card) =>
  card.elements.find((e) => e.images) ??
  card.elements.find((e) => e.pixels) ??
  card.elements[0];

/** One card as Markdown: what `crassus explain <id>` prints. */
export function formatCard(card: Card): string {
  const lines = [
    `### ${label(card)}: ${card.title}`,
    "",
    `\`${card.id}\` · ${card.elements.length} element(s) on ${card.pages.length} page(s): ${card.pages.slice(0, 6).join(", ")}${card.pages.length > 6 ? ", …" : ""}`,
    "",
    card.alt,
  ];
  if (card.tokens)
    lines.push(
      "",
      card.tokens.to.length
        ? `Follows ${card.tokens.to.join(", ")} where it followed ${card.tokens.from.join(", ")} (${card.tokens.retokened} element(s)).`
        : `Stopped following ${card.tokens.from.join(", ")} on ${card.tokens.detached} element(s): it no longer changes with the theme.`,
    );
  if (card.approved)
    lines.push("", `Approved in ${APPROVED_FILE}: an intended change.`);
  if (card.commits?.length)
    lines.push(
      "",
      `Came in with ${card.commits.map((c) => `\`${c.sha.slice(0, 9)}\` ${c.subject}`).join("; ")}.`,
    );
  const el = shownElement(card);
  // Cards are built from their elements, so one without any is a bug.
  if (!el)
    throw new CrassusError("CR_INTERNAL", `card ${card.id} has no elements`);
  if (el.images)
    lines.push(
      "",
      `| base | head | differs |\n|:--|:--|:--|\n| ![base](${el.images.base}) | ![head](${el.images.head}) | ![diff](${el.images.diff}) |`,
    );
  lines.push(
    "",
    "**What**",
    "",
    ...card.changes
      .slice(0, 12)
      .map(
        (c) =>
          `- \`${c.property}: ${c.before} -> ${c.after}\` on ${c.count}${c.aliases ? ` (also ${c.aliases.join(", ")})` : ""}`,
      ),
  );
  if (card.changes.length > 12)
    lines.push(`- and ${card.changes.length - 12} more`);
  lines.push(
    "",
    "**Where**",
    "",
    `- ${el.page}: \`${el.selector ?? el.path}\``,
    `- path: \`${el.path}\``,
  );
  if (el.html) lines.push("", fence(trim(el.html), "html"));
  lines.push("", "**Why**", "");
  const rule = card.cause.rule;
  if (rule)
    lines.push(
      `${card.cause.kind === "lost" ? "Lost on head" : card.cause.kind === "edited" ? "Edited on head" : "Won on head"}: \`${rule.list ?? rule.selector}\` at ${loc(rule)}${card.source?.github ? ` ([source](${card.source.github}))` : ""}`,
      ...(card.selectors
        ? [
            `Elements by selector: ${Object.entries(card.selectors)
              .map(([s, n]) => `\`${s}\` ${n}`)
              .join(", ")}`,
          ]
        : []),
    );
  else if (card.cause.kind === "shifted")
    lines.push(
      `The winner moved: ${card.cause.base?.selector ?? "no declaration"} -> ${card.cause.head?.selector ?? "no declaration"}.`,
    );
  else lines.push("Winners unknown: run with --explain.");
  if (card.source?.excerpt) lines.push("", fence(card.source.excerpt));
  if (card.fix) lines.push("", "**Suggested fix**", "", card.fix.text);
  lines.push(
    "",
    "**Act**",
    "",
    fence(
      [
        `crassus explain ${card.id}`,
        `crassus repro ${card.id}`,
        `crassus verify ${card.id}`,
      ].join("\n"),
      "sh",
    ),
  );
  return lines.join("\n");
}

/** The report for a PR: counts, then the cards most worth a look. */
export function formatCardsMarkdown(report: Report, max = 10): string {
  const lines = [
    `## crassus: ${report.base} -> ${report.head}`,
    "",
    `${counts(report.summary)} change card(s).`,
  ];
  for (const card of report.cards.slice(0, max))
    lines.push(
      "",
      "<details" +
        (card.verdict === "visible" || card.verdict === "token-detached"
          ? " open"
          : "") +
        `><summary><b>${label(card)}</b>: ${escapeHtml(card.title)} (<code>${card.id}</code>)</summary>\n`,
      formatCard(card),
      "",
      "</details>",
    );
  if (report.cards.length > max)
    lines.push(
      "",
      `And ${report.cards.length - max} more card(s) in report.json.`,
    );
  return `${lines.join("\n")}\n`;
}

/** Cards with a source line, as SARIF results anchored on the changed rule. */
export function formatCardsSarif(report: Report): string {
  const levels = {
    "token-detached": "error",
    visible: "error",
    imperceptible: "note",
    invisible: "none",
  };
  return JSON.stringify(
    {
      $schema: "https://json.schemastore.org/sarif-2.1.0.json",
      version: "2.1.0",
      runs: [
        {
          tool: {
            driver: {
              name: "crassus",
              version,
              informationUri: "https://github.com/metonym/crassus",
              rules: [
                "token-detached",
                "visible",
                "imperceptible",
                "invisible",
              ].map((id) => ({
                id: `change-${id}`,
                name: `Computed-style change (${id})`,
                shortDescription: {
                  text: `A stylesheet change that is ${id} on the fixtures`,
                },
                properties: { claim: "ground truth" },
              })),
            },
          },
          results: report.cards.map((c) => ({
            ruleId: `change-${c.verdict}`,
            level: levels[c.verdict],
            message: { text: `${c.title}. ${c.alt}` },
            partialFingerprints: { crassusCard: c.id },
            locations: c.source
              ? [
                  {
                    physicalLocation: {
                      artifactLocation: { uri: c.source.file },
                      region: { startLine: c.source.line },
                    },
                  },
                ]
              : [],
            properties: { card: c.id, pages: c.pages },
          })),
        },
      ],
    },
    null,
    2,
  );
}

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ] ?? c,
  );

/**
 * An offline page: cards by root cause, filters, before/after
 * slider, code.
 */
function reportHtml(report: Report, dir?: string): string {
  const data = JSON.stringify({
    ...report,
    ...(dir && dir !== DEFAULT_DIR && { dir }),
  }).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>crassus: ${escapeHtml(report.base)} -> ${escapeHtml(report.head)}</title>
<style>
:root { color-scheme: light dark; --line: #8884; --mute: #888; --visible: #d6336c; --imperceptible: #c08a00; --invisible: #6c757d; }
body { margin: 0; font: 14px/1.45 system-ui, sans-serif; display: grid; grid-template-columns: 22rem 1fr; height: 100vh; }
aside { border-right: 1px solid var(--line); overflow: auto; padding: .75rem; }
main { overflow: auto; padding: 1rem 1.5rem; }
h1 { font-size: 1rem; margin: 0 0 .5rem; } h2 { font-size: 1.15rem; margin: .25rem 0 .5rem; } h3 { font-size: .8rem; text-transform: uppercase; letter-spacing: .05em; color: var(--mute); margin: 1.25rem 0 .35rem; }
.filters label { margin-right: .6rem; white-space: nowrap; } input[type=search] { width: 100%; margin: .5rem 0; box-sizing: border-box; }
.card { display: block; width: 100%; text-align: left; border: 0; background: none; color: inherit; padding: .45rem .5rem; border-radius: 6px; cursor: pointer; font: inherit; }
.card:hover, .card[aria-current] { background: #8882; }
.badge { display: inline-block; font-size: .7rem; padding: 0 .4rem; border-radius: 1rem; color: #fff; margin-right: .3rem; }
.visible, .token-detached { background: var(--visible); } .imperceptible { background: var(--imperceptible); } .invisible { background: var(--invisible); }
.mute { color: var(--mute); font-size: .85em; }
pre { background: #8881; padding: .6rem; border-radius: 6px; overflow: auto; font-size: 12px; }
code { font-size: .92em; }
table { border-collapse: collapse; } td, th { border-bottom: 1px solid var(--line); padding: .2rem .6rem .2rem 0; text-align: left; vertical-align: top; }
.shots { display: flex; gap: 1rem; flex-wrap: wrap; align-items: flex-start; }
.shots figure { margin: 0; } .shots img { image-rendering: pixelated; border: 1px solid var(--line); zoom: 2; }
.slider { position: relative; display: inline-block; } .slider img { display: block; } .slider .over { position: absolute; inset: 0; overflow: hidden; }
</style></head>
<body>
<aside>
<h1>crassus ${escapeHtml(version)}</h1>
<div class="mute">${escapeHtml(report.base)} → ${escapeHtml(report.head)}</div>
<div class="filters" id="filters"></div>
<input type="search" id="q" placeholder="Filter by page, selector or property">
<nav id="list"></nav>
<div id="approve" hidden><h3>Approve</h3><p class="mute">Run in the project to record the ticked cards as intended:</p><pre></pre></div>
</aside>
<main id="card"><p class="mute">Pick a card.</p></main>
<script type="application/json" id="data">${data}</script>
<script>
const report = JSON.parse(document.getElementById("data").textContent);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const md = (s) => esc(s).replace(/\`([^\`]+)\`/g, "<code>$1</code>");
const verdicts = ["token-detached", "visible", "imperceptible", "invisible"];
const shown = new Set(["token-detached", "visible", "imperceptible"]);
document.getElementById("filters").innerHTML = verdicts.map((v) =>
  '<label><input type="checkbox" value="' + v + '"' + (shown.has(v) ? " checked" : "") + '> ' + v + " (" + report.summary[v] + ")</label>").join("");
document.getElementById("filters").addEventListener("change", (e) => {
  e.target.checked ? shown.add(e.target.value) : shown.delete(e.target.value); list();
});
document.getElementById("q").addEventListener("input", list);
let current = location.hash.slice(1);
const ticked = new Set();
function approval() {
  const box = document.getElementById("approve");
  box.hidden = ticked.size === 0;
  box.querySelector("pre").textContent = "crassus approve " + [...ticked].join(" ") + (report.dir ? " --report " + report.dir : "");
}
function list() {
  const q = document.getElementById("q").value.toLowerCase();
  const nav = document.getElementById("list");
  nav.innerHTML = "";
  for (const c of report.cards) {
    if (!shown.has(c.verdict)) continue;
    const text = (c.title + " " + c.pages.join(" ") + " " + c.changes.map((x) => x.property).join(" ")).toLowerCase();
    if (q && !text.includes(q)) continue;
    const b = document.createElement("button");
    b.className = "card";
    if (c.id === current) b.setAttribute("aria-current", "true");
    b.innerHTML = '<span class="badge ' + c.verdict + '">' + (c.approved ? "approved " : "") + c.verdict + "</span>" + md(c.title) +
      '<div class="mute">' + c.elements.length + " element(s), " + c.pages.length + " page(s) · " + c.id + "</div>" +
      (c.approved ? "" : '<label class="mute"><input type="checkbox" data-id="' + c.id + '"' + (ticked.has(c.id) ? " checked" : "") + "> approve</label>");
    b.onclick = (e) => {
      const box = e.target.closest("input, label");
      if (!box) { location.hash = c.id; return; }
      if (e.target.matches("input")) {
        e.target.checked ? ticked.add(c.id) : ticked.delete(c.id);
        approval();
      }
    };
    nav.append(b);
  }
}
function show() {
  current = location.hash.slice(1);
  const c = report.cards.find((x) => x.id === current);
  list();
  if (!c) return;
  const el = c.elements.find((e) => e.images) || c.elements.find((e) => e.pixels) || c.elements[0];
  const rule = c.cause.rule;
  let html = '<span class="badge ' + c.verdict + '">' + c.verdict + (c.invisible ? ": " + esc(c.invisible) : "") +
    (c.deltaE ? " · ΔE " + c.deltaE.max.toFixed(1) : "") + "</span><h2>" + md(c.title) + '</h2><p class="mute">' + esc(c.alt) + "</p>";
  if (c.tokens) html += "<p>" + (c.tokens.to.length ? "Follows <code>" + esc(c.tokens.to.join(", ")) + "</code> where it followed <code>" + esc(c.tokens.from.join(", ")) + "</code>" :
    "Stopped following <code>" + esc(c.tokens.from.join(", ")) + "</code> on " + c.tokens.detached + " element(s): it no longer changes with the theme") + ".</p>";
  if (c.commits) html += "<p>Came in with " + c.commits.map((x) => "<code>" + x.sha.slice(0, 9) + "</code> " + esc(x.subject)).join("; ") + "</p>";
  if (el.images) html += '<div class="shots"><figure><figcaption>base / head (drag)</figcaption><div class="slider"><img src="' + el.images.base +
    '" alt="base"><div class="over" style="width:50%"><img src="' + el.images.head + '" alt="head"></div></div><br><input type="range" min="0" max="100" value="50" oninput="this.previousElementSibling.previousElementSibling.querySelector(\\'.over\\').style.width=this.value+\\'%\\'"></figure>' +
    '<figure><figcaption>base</figcaption><img src="' + el.images.base + '" alt="base"></figure><figure><figcaption>head</figcaption><img src="' + el.images.head +
    '" alt="head"></figure><figure><figcaption>what differs</figcaption><img src="' + el.images.diff + '" alt="' + esc(c.alt) + '"></figure></div>';
  html += "<h3>What</h3><table>" + c.changes.map((x) => "<tr><td><code>" + esc(x.property) + "</code></td><td><code>" + esc(x.before) + "</code> → <code>" + esc(x.after) +
    "</code>" + (x.aliases ? ' <span class="mute">also ' + esc(x.aliases.join(", ")) + "</span>" : "") + "</td><td>" + x.count + "×</td></tr>").join("") + "</table>";
  html += "<h3>Where</h3><p><code>" + esc(el.selector || el.path) + '</code> on ' + esc(el.page) + '</p><p class="mute">' + esc(el.path) + "</p>";
  if (el.html) html += "<pre>" + esc(el.html.length > 1200 ? el.html.slice(0, 1200) + "…" : el.html) + "</pre>";
  html += "<h3>Why</h3>";
  if (rule) html += "<p>" + (c.cause.kind === "lost" ? "No longer applies on head: " : c.cause.kind === "edited" ? "Edited on head: " : "Now wins on head: ") + "<code>" + esc(rule.list || rule.selector) + "</code> at " +
    (c.source && c.source.vscode ? '<a href="' + esc(c.source.vscode) + '">' : "") + esc(rule.sheet + (rule.line ? ":" + rule.line : "")) + (c.source && c.source.vscode ? "</a>" : "") +
    (c.source && c.source.github ? ' · <a href="' + esc(c.source.github) + '">GitHub</a>' : "") + "</p>";
  else if (c.cause.kind === "shifted") html += "<p>The winner moved: <code>" + esc(c.cause.base ? c.cause.base.selector : "no declaration") + "</code> → <code>" + esc(c.cause.head ? c.cause.head.selector : "no declaration") + "</code></p>";
  if (c.source && c.source.excerpt) html += "<pre>" + esc(c.source.excerpt) + "</pre>";
  html += "<h3>Blast radius</h3><p>" + c.elements.length + " element(s) on " + c.pages.length + " page(s): " + c.pages.map(esc).join(", ") + "</p>";
  if (c.fix) html += "<h3>Suggested fix</h3><p>" + esc(c.fix.text) + "</p>";
  html += "<h3>Act</h3><pre>crassus explain " + c.id + "\\ncrassus repro " + c.id + "\\ncrassus verify " + c.id + "</pre>";
  document.getElementById("card").innerHTML = html;
}
addEventListener("hashchange", show);
list();
if (!current && report.cards[0]) location.hash = report.cards[0].id; else show();
</script>
</body></html>
`;
}
