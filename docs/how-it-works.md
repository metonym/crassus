# How it works

crassus checks a stylesheet's resolved cascade in four rungs,
each costing more than the last and claiming more.

CSS refactors are risky because the cascade is global
and order-dependent: a regression throws nothing,
a button is the wrong color in one theme on hover.
So crassus treats **the resolved cascade as the thing under test**,
at increasing cost and certainty:

| Rung | Check              | Cost                  | Claim                                                                                        |
| :--- | :----------------- | :-------------------- | :------------------------------------------------------------------------------------------- |
| 0    | `deadDeclarations` | ms, no browser        | **proof**: a later rule with the same selectors always wins                                  |
| 1    | `cascadeDiff`      | ~100 ms, no browser   | **heuristic**: winner relationships that flipped between two builds (over-reports by design) |
| 2    | `runUsage`         | seconds, real browser | **evidence**: declarations that match but never win, bounded by your fixture pages           |
| 3    | `capture`          | seconds, real browser | **ground truth**: computed styles per element, theme and forced state                        |

Every rung says how far its findings can be trusted,
and cheaper rungs point at the ones that can confirm them.

## Features

- **Zero dependencies.**
  The parser, selector engine and specificity are original code.
- **Accurate.**
  Reads the same selectors as css-tree on Carbon, Bootstrap, Bulma,
  Primer, Tailwind 2 and Open Props.
  On carbon-components-svelte's history it reproduces the original
  css-tree-based tools exactly: identical dead declarations,
  and identical cascade flips on six real refs including a
  3,666-rule refactor.
- **Spec-correct where the original tools weren't.**
  One-colon pseudo-elements (`.a:after` is `(0,1,1)`),
  `:nth-child(An+B of S)` and `:host(X)` specificity,
  raw custom-property values.
- **Cascade layers and `@scope`.**
  Layers order by first declaration (including `@import … layer()`),
  nested layers sort before their parent's own rules,
  unlayered rules win, and `!important` reverses it all.
  Scoped rules beat unscoped ones at equal specificity.
  Checked against Chrome.
- **Class- and attribute-styled components.**
  Subjects carry their attribute constraints,
  so `[data-part=item]` rules pair with each other,
  `[data-state=open]` and `[data-state=closed]` never do,
  and `:not([disabled])` excludes `[disabled]`.
- **CSS nesting.**
  Nested rules are flattened with `&` resolved as `:is(<parent>)`
  (spliced in when that's equivalent),
  and declarations after a nested rule or inside a nested `@media`
  become rules of their own at that position, as browsers do.
- **Fast real-browser checks.**
  The `dom` usage engine resolves 218 pages in 22 s,
  against ~20 minutes for a Playwright + CDP driver,
  and expands shorthands, `var()` and vendor aliases through the
  engine's own CSSOM.
- **Cross-engine.**
  The same checks run on WebKit, so Safari-only cascade differences show
  up (for example, WebKit rejects unprefixed `user-select`).

## Benchmarks

Measured against carbon-components-svelte's original tooling
(css-tree, source-map-js, Playwright) on Apple Silicon,
same Chromium build for browser comparisons.

| Job                                          | Before    | crassus                                      |
| :------------------------------------------- | :-------- | :------------------------------------------- |
| `parseRules`, Carbon `all.css` 638 kB        | 34.5 ms   | **12.7 ms** (2.7×)                           |
| `parseRules` + positions, Tailwind 2, 3.5 MB | 242.0 ms  | **97.9 ms** (2.5×)                           |
| `deadDeclarations`, Primer 1 MB              | 1,773 ms  | **25.2 ms** (70×)                            |
| Source-map lookups, 6,594 rules              | 16.1 ms   | **2.7 ms** (6×)                              |
| Computed-style snapshot, 218 pages           | 471.7 s   | **43.9 s** (CDP, 8 tabs, identical output\*) |
| Cascade usage, 218 pages                     | 1,171.7 s | **22.3 s** (`dom` engine, 8 tabs)            |

\* Identical to the Playwright tool when every state is forced.
By default `capture` skips states no user can reach
(on 228 pages: 6,144 of the old tool's 55,222 entries, mostly inside a
closed, `inert` modal), so those entries are missing,
and an element under several forced ones keeps the state of the last one
that can reach it (770 values differ).

Coming from scripts of your own built on css-tree and Playwright?
See
[Migrating from css-tree-based cascade tools](migrating-from-css-tree-tools.md).

## What's next

[The state and data matrix](design/state-matrix.md) is a design,
not built, for checking invariants such as focus visible, contrast,
target size and layout stability across component variants, real data,
environments and JS-driven states, with covering arrays and shrinking.

## Not supported

- **`dead` assumes the later declaration applies.**
  If a browser rejects its value or its selector,
  the earlier declaration still wins there.
  Known fallback patterns
  (vendor prefixes, `fit-content`, `dvh`, legacy aliases)
  aren't reported.
- **Logical properties assume a horizontal writing mode.**
  `inset-block-start` and `top` share a slot;
  the inline axis is left alone.
- **Two different `@scope` roots are compared by source order.**
  Which is closer depends on the DOM.
  A scoped rule does beat an unscoped one at equal specificity.
- **Scoped compares assume the stylesheet doesn't change the DOM.**
  The page index is recorded with the fixtures' own stylesheet,
  so a page whose script renders different elements under another one
  (measuring, virtualizing) can be skipped when an element only that
  stylesheet renders would match.
  Run with `--no-scope` when your fixtures do that.
- **Selector performance is out of scope.**
  How long Chrome spends matching selectors
  (DevTools' selector stats, `RecalcStyleDuration`) is a measurement,
  not a claim about the cascade, so it has no rung.
  Keep a perf harness of your own for it.

## Related

- [Dead declarations and cascade flips](dead-and-diff.md): rungs 0 and 1
- [Computed-style comparison](compare.md): rung 3
- [Usage and coverage](coverage.md): rung 2
- [Migrating from css-tree-based cascade tools](migrating-from-css-tree-tools.md)
