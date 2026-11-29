# Design tokens

A design token here is a custom property with a prefix you name
(`--cds-*`); crassus traces which computed values follow one.

```sh
crassus compare --base main --tokens cds-   # also fail where a property stops following a token
crassus tokens --tokens cds-                # which tokens drive what; unused tokens; hard-coded colors
```

## Tracing tokens in compare

With `--tokens cds-` (or `browser.tokens: "--cds-"`),
`compare` and `bisect` also check what drives each value.
After reading a page, they set every custom property with the prefix to
a sentinel of its type
(a hue of its own for a color, an odd length, a font family named after
it), read the same elements again, and note which properties carry
which token's sentinel.
A property that followed a token on base and follows none on head is
**token-detached**: it stopped changing with the theme,
whatever its pixels say, and it fails the run,
even when its value is the same (listed apart in the report)
or the element is hidden in head.
One that follows other tokens is re-tokened, shown but not failed on.
Each change group says how many of its elements detached and from
which tokens, and change cards get a `token-detached` verdict that comes
before `visible`.
The TooltipDefinition regression (`28e700f30..7e301af6f`) is one:
the trigger's `color` followed `--cds-text-01` and in head comes from
the user agent's `button` rule, ΔE about 4.
Tracing reads each page once more, in unforced states only,
and only finds tokens used directly (`var()`),
not through `calc()` or `color-mix()`.
On carbon-components-svelte's 124 fixture pages it took the
TooltipDefinition regression's compare from 18.6 s to 19.0 s.

## crassus tokens

`crassus tokens --tokens cds-` reports, over the fixtures as built,
which tokens drive which properties on how many elements and pages,
the traced tokens nothing follows, and colors that follow no token,
by property and value, in two lists:
hard-coded, where an author rule (or style attribute) sets a literal,
and user agent defaults, where none does
(a `<button>`'s `buttontext`; on a themed element, a missed token).
A color an element inherits counts once, where it's set.
Each list says what it leaves out, per entry and in all:
colors on elements no one can see, and inherited ones
(`omitted` in JSON).
Evidence, bounded by the fixtures.
On carbon-components-svelte (white, 1280 × 900) it traced 356 `--cds-*`
tokens over 124 pages in 23.6 s: 120 followed, 236 unused,
and among the colors that follow none, the avatars' background colors.

## Related

- [Computed-style comparison](compare.md): the run tracing adds to
- [Change cards](change-cards.md): the `token-detached` verdict
- [Config](config.md#fixture-pages): `browser.tokens`
