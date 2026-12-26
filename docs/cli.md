# CLI

The `crassus` bin checks a stylesheet's cascade from the command line,
on Bun, one command per rung.

```sh
crassus dead [file.css...]        # declarations that can never win (proof)
crassus dead --fix [--dry-run]    # delete them, in the CSS or in its sources
crassus diff [--base <ref>]       # cascade flips since a git ref (heuristic)
crassus diff base.css head.css    # or between two files
crassus diff --confirm            # only the flips Chrome shows changing a value

crassus capture <dir>             # computed styles of every fixture page (rung 3)
crassus capture --base main <dir> # the same at a git ref, in a worktree
crassus capture --css new.css <dir>  # today's fixtures with another library stylesheet
crassus snapshot-diff <base> <head>  # compare two captures (ground truth)
crassus compare --base main       # today's fixtures, library CSS at main vs now, page by page
crassus bisect main..HEAD         # which commits in a range changed what users see
crassus usage                     # declarations that match but never win (rung 2, evidence)
crassus compare --report out      # the same, as change cards: report.json, index.html, report.md
crassus explain <id>              # one card, for a person or an agent
crassus repro <id>                # a standalone page that shows it
crassus verify <id>               # whether it's fixed
crassus reduce <id>               # the fewest declaration edits that make it
crassus approve <id...>           # or record it as intended: CI stops failing on it
crassus compare --tokens cds-     # also fail where a property stops following a design token
crassus tokens --tokens cds-      # which tokens drive what; unused tokens; hard-coded colors
crassus doctor                    # check Chrome, the machine and the config before a long run
crassus coverage                  # which declarations decide a value the fixtures render
```

## Options

| Option              | Description                                                                                                                                                                                                                                                                                                                              |
| :------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--base <ref>`      | Git ref to diff against (default `HEAD`). The base is built with your own build in a temporary `git worktree`, and cached by commit under `node_modules/.cache/crassus`. With the config's [`inputs`](config.md), it's built from just those paths and cached by their contents, so a commit that left them alone reuses the build. |
| `--entry <name>`    | Only this stylesheet (repeatable).                                                                                                                                                                                                                                                                                                       |
| `--format <format>` | `human` (default), `json` (stable schema), `github` (workflow annotations at the source line) or `sarif` (code scanning). `compare` and `bisect` take `human`, `json`, `markdown` (change cards for a PR) or `sarif` (one result per change card, at the changed rule's source line). `--json` is short for `--format json`.             |
| `--config <file>`   | Config file (default `crassus.config.{ts,js,mjs}`).                                                                                                                                                                                                                                                                                      |
| `--fix`             | `dead`: delete the dead declarations. See [Fixing](dead-and-diff.md#fixing).                                                                                                                                                                                                                                                                             |
| `--confirm`         | `diff`: render each cascade flip in Chrome and fail only on those whose value changes (needs the config's `browser` block).                                                                                                                                                                                                              |
| `--dry-run`         | With `--fix`: print the edits as a unified diff and write nothing.                                                                                                                                                                                                                                                                       |
| `--no-cache`        | Rebuild the base (and the head, which `inputs` caches).                                                                                                                                                                                                                                                                                  |
| `--verbose`         | List every rule in review sections.                                                                                                                                                                                                                                                                                                      |
| `--summary <file>`  | `dead`, `diff`, `snapshot-diff`, `compare`, `bisect`: also append the human report to this file, as a fenced block, whatever `--format` prints. Meant for `$GITHUB_STEP_SUMMARY`: it's cut at a line, with a note, to stay within GitHub's 1 MiB.                                                                                        |

## Browser options

`capture`, `compare`, `bisect` and `usage` load the fixture pages from
the config's [`browser`](config.md#fixture-pages) block, and take:

| Option              | Description                                                                                                                                                                                                                                                           |
| :------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--base <ref>`      | `capture`: build and capture the fixtures of a git ref, in a temporary worktree. `compare`: build the stylesheet at that ref (default `HEAD`).                                                                                                                        |
| `--css <file>`      | `capture`: serve this CSS in place of the library stylesheet (the largest fixture `.css` file containing `sheetMarker`).                                                                                                                                              |
| `--entry <name>`    | `compare`: the configured stylesheet the fixtures load, when there are several.                                                                                                                                                                                       |
| `--group-by <how>`  | `bisect`: segments of consecutive commits of one conventional-commit type (`type`, default) or one per commit (`commit`).                                                                                                                                             |
| `--no-split`        | `bisect`: report a segment with visible changes as it is, instead of halving it down to the commits that made them.                                                                                                                                                   |
| `--no-scope`        | `compare`, `bisect`: load every page and read every element, instead of only what the changed rules can reach.                                                                                                                                                        |
| `--tokens <prefix>` | `compare`, `bisect`: trace design tokens (custom properties with this prefix; `cds-` for `--cds-*`, or `browser.tokens` in the config). `tokens`: the prefix to report on.                                                                                            |
| `--report <dir>`    | `compare`, `bisect`: write change cards to this directory (with `--explain` and `--visual`). `explain`, `repro`, `verify`, `approve`: the report to read (default `.crassus/report`).                                                                                 |
| `--explain`         | `compare`, `bisect` (Chrome): for each changed property, the declaration that won on each side, at its source through the stylesheet's source map.                                                                                                                    |
| `--visual`          | `compare`, `bisect` (Chrome): screenshot every changed element someone could see on both sides, in its forced state, and count those whose pixels differ. Elements already proven invisible (clipped to nothing, `display: none`, off the page) aren't screenshotted. |
| `--only <text>`     | Only fixtures whose name contains this.                                                                                                                                                                                                                               |
| `--themes <a,b>`    | Themes to load each page in.                                                                                                                                                                                                                                          |
| `--viewport <WxH>`  | Viewport (repeatable), as `320x640`.                                                                                                                                                                                                                                  |
| `--no-states`       | Skip forced `:hover`/`:focus`/`:active` states.                                                                                                                                                                                                                       |
| `--engine <name>`   | `chrome` (default) or `webkit`.                                                                                                                                                                                                                                       |
| `--matcher <name>`  | `usage`: `dom` (default, any engine) or `cdp` (Chrome, exact per element).                                                                                                                                                                                            |
| `--concurrency <n>` | Tabs in parallel (default half the cores, at most 4).                                                                                                                                                                                                                 |
| `--url <base>`      | Use a running server instead of building and serving the fixtures.                                                                                                                                                                                                    |
| `--out <dir>`       | `usage`: output directory (default `.crassus/usage`).                                                                                                                                                                                                                 |

## Browser runs

Browser runs open one tab (a renderer process) per `--concurrency`,
by default half the cores and at most 4,
in Playwright's `chrome-headless-shell`
when it's installed (`bunx playwright install chromium-headless-shell`)
and otherwise the Chrome Bun finds, which may be your own.
Raise it on a dedicated machine, lower it beside other work.
While the 1-minute load average is above the core count,
every tab but one waits for it to settle,
so a run beside other work slows down instead of piling on;
it says so once on stderr when it starts waiting,
and the summary line ends with the time spent on one tab.
`loadAverage` on the visit options replaces the
reader (`os.loadavg()[0]`).
`crassus doctor` checks the Chrome it would use (and starts it),
the tabs against the cores, the load,
free disk for the project and the temp directory, the fixture pages,
what `sheetMarker` finds and the tokens `browser.tokens` names,
and says how to fix each problem; it exits 1 on an error.

## Exit codes and JSON

Exit codes: `0` clean, `1` findings
(dead declarations, cascade flips; for `snapshot-diff`, any difference;
for `compare` and `bisect`, a visible change, or with
`crassus.approved.json` one it doesn't approve; for `capture`, `compare`
and `bisect`, a page that never matched `readySelector`, unless
`browser.allowNotReady` lists its fixture), `2` usage or build error,
`130` stopped by Ctrl-C (`143` by `SIGTERM`).
With `--json`, `dead`, `diff`, `snapshot-diff`, `compare`, `bisect`,
`tokens` and `coverage` print one JSON document on stdout,
with `schemaVersion: 1`, the field every metonym CLI's JSON shares.
`schema: 1` stays beside it, with the same value,
for scripts that read it.
The version goes up when a field is dropped or retyped,
not when one is added.
`explain` prints the card as `report.json` holds it,
and `reduce` its edits; `doctor`, `verify`,
`approve` and `repro` print text, and refuse it.
An error prints as JSON on stdout
too:
`{ "schema": 1, "schemaVersion": 1, "ok": false, "error": { "kind": "usage", "code": "CR_UNKNOWN_OPTION", "message": "…" } }`.
The `code` is one of `CrassusErrorCode`, stable across releases;
a system error (`ENOSPC`) has none.
Review sections, like order-tie flips from moved rules,
never fail a run, and `usage` always exits `0`:
its findings are evidence, bounded by the fixtures.

## Source maps

Findings point at the authoring source (`css/_button.scss:42`)
when the stylesheet has a source map: a sibling `.map`,
a `sourceMappingURL` comment, or the map a `compile` hook returns.
Without one they point at the CSS.

## In GitHub Actions

In GitHub Actions, `--format github` puts each finding on the PR diff at
its source line:

```yaml
- run: bunx crassus diff --base origin/${{ github.base_ref }} --format github --summary "$GITHUB_STEP_SUMMARY"
```

`--summary` puts the full human report in the job summary from the
same run.

## Related

- [Config](config.md): the stylesheets, the build and the fixture pages
- [Dead declarations and cascade flips](dead-and-diff.md): `dead`,
  `dead --fix`, `diff` and `diff --confirm`
- [Computed-style comparison](compare.md): `capture`, `snapshot-diff`,
  `compare` and `bisect`
- [Change cards](change-cards.md): `explain`, `repro`, `reduce`,
  `verify` and `approve`
