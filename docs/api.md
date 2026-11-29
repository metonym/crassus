# API

crassus has three entry points: `crassus`,
which runs anywhere JavaScript does,
and `crassus/git` and `crassus/browser`, which need Bun.

```ts
import { cascadeDiff, deadDeclarations, parseRules } from "crassus";

// Rung 0: declarations that can never win.
for (const d of deadDeclarations(css, true)) {
  console.log(
    `${d.selector} { ${d.property}: ${d.value} } <- ${d.by.property}`,
  );
}

// Rung 1: cascade flips between a base and a head build.
const diff = cascadeDiff(parseRules(baseCss, true), parseRules(headCss, true));
for (const f of diff.flips) {
  console.log(
    `${f.rule.selector} now ${f.after} '${f.prop}' vs ${f.other.selector}`,
  );
}
```

## `crassus`

| Export                                                       | Description                                                                                                                                                                                                                                                                                                                                                                          |
| :----------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `parseRules(css, positions?)`                                | One `Rule` per selector: condition context (`@media` / `@supports` / `@container`), cascade layer and its rank, `@scope`, canonical selector, specificity, subject, declarations, source order, and with `positions` the line and column.                                                                                                                                            |
| `resolvePath(path, root)`                                    | The element a snapshot path (`body>div.a.b[2]>p@hover`) names, under `root` (`document.documentElement`), in any DOM. Self-contained, so a Playwright script can evaluate it in the page: ``page.evaluate(`(${resolvePath})(${JSON.stringify(path)}, document.documentElement)?.outerHTML`)``.                                                                                       |
| `canonicalSelector(text)`, `canonicalContext(name, prelude)` | A selector, or one `@name prelude`, spelled as `Rule.selector` and `Rule.context` spell it, whatever the source's spacing. Keys a browser's matched rules (CDP's selector, media, supports and container text) to `parseRules`.                                                                                                                                                      |
| `SHORTHANDS`                                                 | Shorthand (or legacy alias) → the longhands it sets, generated from Chrome's CSSOM: 119 shorthands, including logical, grid and experimental ones. Longhands are spelled as CDP lists them beside a matched shorthand (`margin-block` sets `margin-block-start` and `margin-block-end`), so a usage driver of its own can expand a shorthand CDP sends without `longhandProperties`. |
| `deadDeclarations(css, positions?)`                          | Declarations that can never win: every selector of the rule is repeated, in the same context and scope, by a rule later in the cascade (importance, then layer, then source order) setting the same property or a covering shorthand (logical/physical twins included). Fallbacks, vendor prefixes and legacy aliases (`grid-gap` before `gap`) aren't reported.                     |
| `cascadeDiff(base, head, { componentOf? })`                  | Between two builds' rules: removed, added, rewritten (same declarations, new selector), dropped and new rules, context and layer moves, moved rules, and **cascade flips**, where the winner between two rules that may match one element changed. `moveFlips` are the order ties of rules that only moved.                                                                          |
| `defineConfig(config)`                                       | Types a `crassus.config.ts`.                                                                                                                                                                                                                                                                                                                                                         |

Types: `Rule`, `DeadDeclaration`, `CascadeDiff`, `Flip`, `Config`,
`BrowserConfig`, `Stylesheets`, `PathElement`.

## `crassus/git` (Bun)

| Export                                                | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| :---------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `compileAt(ref, { cwd?, config?, entries?, cache? })` | The project's stylesheets (`{ name: { css, map? } }`, plus `cached`) at a git `ref`, or at the working tree when `ref` is `undefined`: what `diff --base` builds, with the same cache. For a script that needs the compiled CSS of a base, a size check or a test selector, without its own checkout and cache. With the config's `inputs`, a ref is read as just those paths and cached by their contents, and so is the working tree while they match `HEAD`. |

## `crassus/browser` (Bun)

Real-browser rungs on
[`Bun.WebView`](https://bun.sh/docs/runtime/webview): Chrome
or Chromium over CDP
(Playwright's cached `chrome-headless-shell` when installed, else
auto-detected), or the system WebKit on macOS.
No Playwright and no browser download.

| Export                                           | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| :----------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `capture(options)`                               | Computed-style snapshot of every element, `::before`/`::after` and forced `:hover`/`:focus`/`:active`, per theme and viewport, one gzipped file per page. States come from CDP (exact) or from rewriting state selectors in place (any engine), on the elements that can reach them.                                                                                                                                                                                                                                                   |
| `readSnapshot(file)`                             | One `capture` file as a `Snapshot`: element path → property → computed value. Elements with the same style share one record object.                                                                                                                                                                                                                                                                                                                                                                                                    |
| `diffSnapshots(baseDir, headDir, { examples? })` | Compares two `capture` directories: changed element paths per page, and every change grouped by `(property, before -> after)` with counts and example paths. Pages and paths on one side only are listed, not diffed, and so are properties only one side recorded (`uncompared`). Changes carry the properties folded into them (`aliases`) and, when no one can see them, why (`invisible`). Throws `IncompleteCaptureError` for a directory without a manifest.                                                                     |
| `runUsage(options)`                              | Which declarations of the library stylesheet (the one containing `sheetMarker`) match and win on every element, over all themes and viewports. `matcher: "cdp"` asks Chrome per element; `matcher: "dom"` matches in the page with `Element.matches()` in one round trip per page, on Chrome or WebKit.                                                                                                                                                                                                                                |
| `compareCss(options)`                            | `capture`'s options with `dir` (the fixture directory), `sheetMarker`, `base` and `head` CSS, and optionally `explain` and `visual` (Chrome): every page captured with each swapped in for the library stylesheet, diffed page by page into a `SnapshotDiff` (plus `ms`, `notReady` and `impact`), keeping no snapshots. By default only what the changed rules can reach is read (`scope: false` reads everything); `indexDir` keeps the page index between runs, and `onImpact(impact)` hears the reach before any page is captured. |
| `serveFixtures(dir, { swap? })`                  | Static fixture server that sets a theme attribute before first paint. `swap: { marker, css }` serves `css` in place of the largest `.css` file containing `marker`.                                                                                                                                                                                                                                                                                                                                                                    |

Both browser runs take:

- `viewports: { width, height }[]`: every page at each size
  (default one, 1280 × 900; `width`/`height` still set a single one).
  Use enough to cover the stylesheet's `min-width`/`max-width`
  breakpoints, or rules outside them read as never matched.
  With several, capture files are
  named `<name>.<theme>.<W>x<H>.json.gz`.
- `readySelector` (and `readyTimeoutMs`, default 5000):
  wait after load until the selector matches,
  for content that mounts late.
  A page that never matches is still read, and returned in `notReady`.

`compareCss` also takes `tokens` (a custom-property prefix) to trace
design tokens, which fills `pages[].tokens`
(`TokenChange`: what a property followed on each side)
and `groups[].tokens`.

`IncompleteCaptureError` is exported too.
Types: `CaptureOptions`, `CompareOptions`, `Impact`, `TokenChange`,
`Report`, `Card`, `CardChange`, `CardElement`, `Cause`, `Fix`,
`Verdict` (the shape of `report.json`), `ServeOptions`, `UsageOptions`,
`UsageFile`, `Snapshot`, `Viewport`, `SnapshotDiff`, `SnapshotPageDiff`,
`SnapshotDiffOptions`, `PageDiff`, `PropertyChange`, `ChangeGroup`,
`Uncompared`, `Winner`, `Explained`.

## Related

- [Config](config.md): `defineConfig` and its keys
- [Computed-style comparison](compare.md): what `capture`,
  `diffSnapshots` and `compareCss` report
- [How it works](how-it-works.md): the parser and its accuracy
