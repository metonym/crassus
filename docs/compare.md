# Computed-style comparison

A computed-style comparison loads the fixture pages in a real browser on
both sides of a change and diffs what every element resolves:
the ground-truth rung.

```sh
crassus compare --base main       # today's fixtures, library CSS at main vs now
crassus capture <dir>             # or keep snapshots, and compare two later
crassus snapshot-diff <base> <head>
crassus bisect main..HEAD         # which commits in a range changed what users see
```

## capture and snapshot-diff

`capture` writes one gzipped JSON file per page
(`<fixture>.<theme>.json.gz`, or `<fixture>.<theme>.<W>x<H>.json.gz`
with several viewports), storing each distinct computed style once:
most elements share theirs, so a page is a few kilobytes
(Carbon's data-table pages: 154 kB for 12, against 48.6 MB as
plain JSON).
Read one with `readSnapshot`.
Once every page is written, it adds a `.crassus-capture` manifest
listing them.
It stops with an error before a capture would leave less than 512 MB
free, projecting the pages written so far over the rest.
`snapshot-diff` compares two such directories,
reading only the files their manifests list,
and refuses a directory without one
(a capture that failed or is still running).
Pages on one side only and elements on one side only
(DOM or state changes) are listed, and computed-style changes are
grouped by `property: before -> after`,
so a systematic change reads as one line with its pages
and example elements.
Each example's path comes with a CSS selector to paste into DevTools
(`body > div:nth-child(2) > button:nth-child(1)`), built from each
element's index among its parent's children,
which `capture` keeps beside its record
(captures made before 0.3 have none).
One cause reads as one change on each element:
logical twins fold into the physical property
(`padding-block-start` into `padding-top`, assuming a horizontal writing
mode), a full set of longhands that changed the same way into its
shorthand (`border-color`, `padding-block`),
and properties that follow `color`
(currentColor: caret, outline, border, text-decoration colors) into
`color`, each listed under `also:`.
Changes no one can see on either side are listed apart as invisible,
with the reason, and don't fail the run: anything under `display: none`;
anything in an absolutely positioned box clipped to nothing
(`clip: rect(0 0 0 0)`, `clip-path: inset(50%)`, or a 1px box with
`overflow: hidden`: screen-reader-only text), or in one off the page;
painted properties (colors, backgrounds, shadows) under
`visibility: hidden` or `opacity: 0` (on it or an ancestor),
in an in-flow box clipped that way, off the page or clipped away by an
`overflow` ancestor
(`capture` records those two from the box's geometry),
and text drawn in the color of the background behind it;
a 0 × 0 box's own background and border;
the color of a border with width 0 or of an outline with style none.
Each capture records only the properties its stylesheets declare,
so a property only one side declares has no value on the other:
it's listed under "Not compared" for review, not reported as a change,
and doesn't fail the run.
`--format json` gives the full diff.

## compare

`compare` answers "did this CSS change regress today's markup":
it builds the library stylesheet at `--base` (default `HEAD`)
and in the working tree, through the config's `css`/`build`
or `compile` (or takes two CSS files),
serves today's fixtures twice with each one swapped in for the
stylesheet that contains `sheetMarker`,
and captures both sides of every page in the same tab,
diffing as it goes.
It keeps no snapshots, and both sides record every property either
stylesheet declares, so nothing is left uncompared.
The report, JSON and exit codes are `snapshot-diff`'s.
`capture --base` instead rebuilds the ref's fixtures,
so its DOM changes too.
On Carbon's 218 pages (2 themes, forced states) a `compare` takes about
as long as two captures (85 s at 4 tabs) and writes nothing.

## What a compare reads

`compare` and `bisect` read only what the change can reach.
The rules that differ between the two stylesheets
(removed, added, moved against the others, or edited in place, for the
declarations that changed) have their selectors relaxed to every element
they could style in any state: `:hover`,
`:checked` and other states a static DOM can't decide are dropped,
a pseudo-element becomes its element,
and a `:not()` or `:has()` that held one goes whole.
A page none of them match isn't loaded,
as no rule that styles it changed.
On the others, only the matched elements,
their descendants (inheritance) and their ancestors are read,
and only forced states that can record them,
for the properties those rules declare plus what follows from them
(logical twins, currentColor users after a `color` change, every
property after a font or custom property change).
When the change can move a box, every element of the page is read again
for the values `getComputedStyle` resolves against layout
(`width`, `top`, `margin`, `transform`, …).
Which elements each page has comes from a page index:
every page's element tree (tags, attributes, structure),
recorded once by loading the fixtures as they are
and cached under `node_modules/.cache/crassus` by the fixture files'
contents, stylesheets aside and with bundlers' asset hashes
(`mount-CYiQnMsr.css`) dropped, so editing the CSS
and rebuilding the fixtures keeps it.
When it's rebuilt, the reach line says
why (`fixture files changed: page.html`).
Before capturing, `compare` prints the
reach
(`the changed rules (12 selectors) reach 3 of 124 pages (41 elements, with their descendants)`).
Changes it can't scope read everything, and say why:
an at-rule outside style rules (`@font-face`, `@property`, `@import`),
the cascade layer order, or `@container` rules with a change that can
move a box.
The results are the same as reading everything;
the report's element-entry count is the entries read.
On carbon-components-svelte's 124 fixture pages
(white, 1280 × 900, forced states, 4 tabs),
a one-declaration color change took 2.1 s instead of 48.2 s,
a padding change on `.bx--btn` 12.6 s instead of 47.2 s
(35 pages reached, each read whole for layout),
and 25 runs of CSS refactor commits (82 commits, `2d710c03e..97164eeec`)
288 s instead of 1,218 s, with identical results on every one.
Building the page index is one load of each page, 20 s there,
once per fixture build.
`--no-scope` reads everything.
When no rule differs between the stylesheets
(a comment or whitespace aside), nothing is built or loaded:
`compare` says so and exits 0, `--tokens` included,
as no value nor what drives it can change.
As no page is loaded, none is checked against `readySelector` either,
so a not-ready page (one `allowNotReady` would otherwise need) doesn't
fail that run.
Without `--report`, `compare` still prints the cards' counts
and a line per visible or token-detached card,
built from the values alone: a token card's id is the one `--report`
gives, the others' ids come with their causes under `--report`.

## --explain and --visual

`compare --explain` reopens each changed page on both sides
and asks Chrome which declaration each changed property's value comes
from: the selector and its source line
(through the stylesheet's source map, as `dead` and `diff` report),
following `inherit` and inheritance up to the ancestor that set it.
Each example in the report says
`won by .bx--btn (css/_button.scss:42) on both sides` or
`base: … -> head: …`; `--format json` has it for every changed element.
`compare --visual` screenshots each changed element on both sides
(its box padded to at least 24 × 16, plus 8 px for outlines and shadows;
nothing for an element that renders no box),
taking one screenshot of the elements a forced state shows
(or of those shown without one) and cropping each from it in memory,
and compares the pixels.
Where they differ at the same size, it scores how far apart they look
with CIEDE2000 (ΔE, over the pixels that differ):
below 1, the least difference a person notices,
the element counts as imperceptible.
The report counts how many changed elements' pixels differ,
in all and per change, with the largest and mean ΔE
and how many were imperceptible
(`#161616 -> #000` text is about 4: visible, but subtle).
Pixels are per element, so a change on an element
where another change shows counts as differing.
Neither changes the exit code.
One screenshot per state on a page, not per element:
on Carbon's 124 fixture pages, recoloring the primary blue changed 1,388
elements, and `--visual` added 23 s to the compare (50 s before);
pixels differed on 1,120, of which 1,114 imperceptibly
(a one-step recolor).

## bisect

`bisect <from>..<to>` runs `compare` along a range of first-parent
commits: it cuts the range into segments
(consecutive commits of one conventional-commit type, or one per
commit), builds the library stylesheet at each boundary
(in a worktree, cached by commit, as `diff --base` does),
skips a segment whose stylesheet is byte-identical at both ends,
and compares the rest on today's fixtures.
A segment with visible changes is halved, and the halves compared,
down to the commits that made them.
The report lists every segment and half with its result,
then the changes each responsible commit
(or segment, when its halves cancel out) made, as `compare` prints them.
It exits 1 when a commit changed what users see.
On carbon-components-svelte, 7 commits (`430e4fe6b~1..ee4dcf506`) took 4
minutes: a `refactor(css)` that built identical CSS,
two `feat` commits with no visible change on the fixtures,
and 4 `docs` commits.

## Forced states

States are forced on at most 80 interactive elements a page:
one of each kind (tag, classes, role) first,
so a run of alike cells doesn't crowd out the rest,
then the others in document order; `compare` picks among the elements
the change reaches.
Forcing a state takes CDP calls per element, so `capture`,
`compare` and `bisect` force one only where some rule uses it:
a `:hover` state is forced on an element when a rule's selector,
up to the compound holding `:hover`,
matches it
(`:focus-within` on it or an ancestor; inside `:has()`, anywhere),
and focus always (the user agent's focus ring),
as are `:active` on links, buttons and form controls
and `:hover` on options (the user agent styles them).
Elsewhere the state's records are the plain ones,
taken from the plain read with transitions and animations stopped as the
state phase stops them (elements with animations are still read).
On carbon-components-svelte's 124 fixture pages
(white, 1280 × 900, 4 tabs) that forces 2,749 of 5,478 reachable states,
makes 6,201 CDP calls instead of 10,698,
and takes the state phase from 20.1 s to 13.7 s
(summed over tabs; the capture from 25.4 s to 23.1 s),
with every one of the 26,191 records the same as forcing every state.
Rewriting state selectors in place
(`--engine webkit`, or `states: "rewrite"`) is cheaper still,
but not the same: 166 records differ there,
mostly the user agent's styles for focused links and hovered options,
so Chrome keeps CDP.

Before reading styles, `capture` pauses infinite animations at their
start and finishes the others, so a spinner doesn't differ between two
runs of the same CSS.
It forces only states a user can reach:
no `:focus` or `:active` on a disabled element,
no `:focus` on one that can't take focus
(a `<li>`, a link without `href`, a hidden element),
and none inside `inert`.

## Related

- [Config](config.md#fixture-pages): the fixture pages,
  themes and viewports
- [Change cards](change-cards.md): the changes as root causes,
  to explain, reproduce, reduce, verify or approve
- [Design tokens](tokens.md): what drives each value
- [CLI](cli.md#browser-options): every browser option
