# crassus

Zero-dependency CSS cascade regression testing.

crassus finds the CSS declarations that can never win,
the rules whose winner flipped between two builds, and,
in a real browser, what a change does to every element of your
fixture pages.
Each finding says how far to trust it: proof, heuristic,
evidence or ground truth.

A change that moves `.button-primary` above `.button`,
compared in Chrome on four fixture pages:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/metonym/crassus/master/.github/assets/compare-dark.png">
  <img alt="crassus compare base.css head.css --explain: the changed rule reaches 3 of 4 pages; 2 distinct changes, 16 in all, on 2 pages: the primary button's background-color goes from rgb(15, 98, 254) to rgb(224, 224, 224) and its color from white to rgb(22, 22, 22), at rest and with hover, focus and active forced, each won by .button-primary (base.css:2) in the base and by .button (head.css:2) in the head; 1 visible change card: .button now sets background-color, color over .button-primary, on 8 elements across 2 pages" src="https://raw.githubusercontent.com/metonym/crassus/master/.github/assets/compare-light.png">
</picture>

Each changed value names the rule that won it on each side,
at its source line.
When crassus can't tell which pages a change reaches, it reads them all,
and says why.

| Rung | Command   | Cost                  | Claim                                                       |
| :--- | :-------- | :-------------------- | :---------------------------------------------------------- |
| 0    | `dead`    | ms, no browser        | **proof**: a later rule with the same selectors always wins |
| 1    | `diff`    | ~100 ms, no browser   | **heuristic**: winners that flipped between two builds      |
| 2    | `usage`   | seconds, real browser | **evidence**: declarations that match but never win         |
| 3    | `compare` | seconds, real browser | **ground truth**: computed styles per element and state     |

The library runs anywhere JavaScript does: Bun, Node, Deno,
browsers and workers.
The CLI and `crassus/browser` need Bun.

## Quick start

```sh
bun add -d crassus
```

```ts
// crassus.config.ts
import { defineConfig } from "crassus";

export default defineConfig({
  css: { app: "dist/app.css" }, // built CSS; a source map beside it is read
  build: "bun run build:css", // runs here, and in the base's checkout
  browser: { fixtures: ".crassus/fixtures", sheetMarker: ".button" }, // pages to load
});
```

```sh
bunx crassus dead                  # declarations that can never win
bunx crassus compare --base main   # what the change does on the fixture pages
```

Exit status: 0 clean, 1 findings, 2 a usage or build error;
130 on Ctrl-C.

## Common tasks

```sh
# Cascade flips since main, no browser
crassus diff --base main

# Delete dead declarations, in the CSS or its Sass sources; preview first
crassus dead --fix --dry-run

# Only the flips Chrome shows changing a value
crassus diff --base main --confirm

# The changes as cards, one per cause, with crops of each side
crassus compare --base main --report .crassus/report --explain --visual

# Record a card as intended, so CI stops failing on it
crassus approve <id>

# Which commits in a range changed what users see
crassus bisect main..HEAD

# Fail where a property stops following a design token
crassus compare --base main --tokens cds-

# Check Chrome, the machine and the config before a long run
crassus doctor
```

With `--json`, every command that reports prints one JSON document with
a `schemaVersion`
(`doctor`, `verify`, `approve` and `repro` print text, and refuse it),
and an error
prints
`{ "schemaVersion": 1, "ok": false, "error": { "kind", "code", "message" } }`.
In GitHub Actions, `--format github` puts each finding on the PR diff at
its source line.
These docs ship in the package, at `node_modules/crassus/docs/`.

## From code

```ts
import { readFileSync } from "node:fs";
import { deadDeclarations } from "crassus";

const css = readFileSync("dist/app.css", "utf8");
for (const d of deadDeclarations(css, true)) {
  console.log(`${d.loc?.line}: ${d.selector} { ${d.property}: ${d.value} }`);
}
```

## Docs

- [CLI](https://github.com/metonym/crassus/blob/master/docs/cli.md):
  every command and option, exit codes, JSON, source maps and CI
- [Config](https://github.com/metonym/crassus/blob/master/docs/config.md):
  the stylesheets, the build, `compile`, `inputs` and the fixture pages
- [Dead declarations and cascade flips](https://github.com/metonym/crassus/blob/master/docs/dead-and-diff.md):
  `dead --fix`, what `diff` prints, and confirming flips in Chrome
- [Computed-style comparison](https://github.com/metonym/crassus/blob/master/docs/compare.md):
  `capture`, `snapshot-diff`, `compare`, `bisect` and forced states
- [Change cards](https://github.com/metonym/crassus/blob/master/docs/change-cards.md):
  `explain`, `repro`, `reduce`, `verify` and `approve`
- [Design tokens](https://github.com/metonym/crassus/blob/master/docs/tokens.md):
  token tracing in `compare`, and `crassus tokens`
- [Usage and coverage](https://github.com/metonym/crassus/blob/master/docs/coverage.md):
  declarations that never win, and mutation coverage
- [API](https://github.com/metonym/crassus/blob/master/docs/api.md):
  `crassus`, `crassus/git` and `crassus/browser`
- [How it works](https://github.com/metonym/crassus/blob/master/docs/how-it-works.md):
  the rungs, accuracy, benchmarks and what's not supported
- [Migrating from css-tree-based cascade tools](https://github.com/metonym/crassus/blob/master/docs/migrating-from-css-tree-tools.md)
