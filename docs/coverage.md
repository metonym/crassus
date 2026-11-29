# Usage and coverage

`usage` and `coverage` are the evidence rungs:
what the fixture pages show about each declaration,
bounded by the pages, themes, viewports and states the run covers.

```sh
crassus usage                     # declarations that match but never win
crassus coverage                  # which declarations decide a value the fixtures render
```

## usage

`usage` writes `usage.json`
(every matched declaration with its counts, never-matched rules, dead
declarations and fold candidates) and `report.md`:
declarations that matched and never won, with what they lost to,
by size
(losses only to `prefers-reduced-motion`, `prefers-contrast` or
`forced-colors` rules are left out, as alternatives for a user
preference); fold candidates, which always lose to the same single rule;
and rules that never matched.
All of it is bounded by the fixtures, themes,
viewports and states the run covered.

## coverage

`coverage` is mutation testing for the library stylesheet.
On each fixture page, with the configured stylesheet swapped in,
it takes every rule that styles an element
(its selector relaxed to find them, with its states set as attributes on
the elements they name), removes each of its declarations in turn from
the page's CSSOM, and reads the elements again.
A declaration is **covered** when removing it changes a value somewhere;
it **decides nothing** when its rule styles elements
but no value depends on it
(always overridden, or the same as what wins without it);
it's **unmatched** when its rule styles no element in any page, theme,
viewport and state run; and **condition never holds** when its `@media`
or `@supports` never held there.
The report gives the percentage, the least covered files and components,
and the uncovered declarations at their source line,
with an element an unmatched rule would style (built for its selector).
`--format json` lists every declaration.
All of it is evidence bounded by the fixtures:
a theme or viewport not run reads as uncovered.
On carbon-components-svelte's 124 fixture pages (white, 1280 × 900)
4,363 of its 13,023 declarations are covered (33.5%):
6,447 are unmatched, 1,731 decide nothing and 482 sit under a condition
that never held, in 184–391 s depending on load.
Against `crassus usage` on the same pages,
3,696 covered declarations won somewhere and 6,446 of the unmatched ones
never matched; the least covered are `css/_box.scss`
(0 of 368: no fixture renders `.bx--box`)
and the grid's `row` (0 of 292).

## Related

- [Config](config.md#fixture-pages): `sheetMarker`, themes and viewports
- [CLI](cli.md#browser-options): `--matcher`
  and the other browser options
- [API](api.md#crassusbrowser-bun): `runUsage`
