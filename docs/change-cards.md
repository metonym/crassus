# Change cards

A change card is one root cause of the changes a `compare`
or `bisect` found, with its verdict,
its elements and the rule behind it.

```sh
crassus compare --base main --report .crassus/report
crassus explain <id>              # one card, for a person or an agent
crassus approve <id...>           # or record it as intended: CI stops failing on it
```

## What a card holds

`compare --report <dir>` and `bisect --report <dir>` turn the changes
into **change cards**, one per root cause:
the rule that differs between the stylesheets among each change's
winners, the one that stopped winning first
(`.bx--tooltip--definition .bx--tooltip__trigger`, which sets `color` in
base and not in head), else the one that started,
or the rule edited in place when it wins on both sides
(`.bx--tag` changes `background-color` from one value to another).
A change no changed rule explains goes to its element's card
(an `inset` that follows a `position`),
and one with neither falls back to its winners, then to its value.
What no one can see gets a card of its own, apart: one per cause,
with every reason that hides its elements.
A rule is one cause whichever selector of its list matched:
`.bx--assistive-text, .bx--visually-hidden` is one card,
with its elements counted per selector (`selectors`).
So the 6 nested-table cells #3839 changed in 3 properties read as one
card, and the TooltipDefinition regression as one:
77 elements on 4 pages.
Each card has a stable id
(the cause and its properties, not line numbers),
a verdict
(`visible`, `imperceptible` when every element's pixels differ by less
than ΔE 1, or `invisible` with its reason),
what changed (folded, with counts), where
(a CSS selector, the snapshot path and the element's markup),
why (the rule at its source line, with a few lines of it, `vscode://`
and GitHub links, and with `bisect` the commit),
the blast radius (elements and pages),
a suggested fix from the provenance (the values a lost rule set),
crops of an element on each side with a heatmap of what differs,
and a one-sentence text alternative.
The directory holds `report.json` (`crassus/report@1`),
an offline `index.html`
(filters by verdict and text, the cards by root cause, a before/after
slider, code panes), `report.md` for a PR, the crops,
and both stylesheets.
The terminal gets one line per verdict and per card.

## One card

Then, for one card:

- `crassus explain <id>` prints it as Markdown
  (`--format json` for the card), any unique prefix of the id will do;
- `crassus repro <id>` writes `repro/<id>.html`:
  the element in its ancestors, each side's stylesheet cut down to the
  rules that can style it
  (states and pseudo-elements relaxed as `compare` does), and a toggle;
- `crassus reduce <id>` finds the fewest declaration edits of the change
  that still give the card's element its head value
  (`--property` picks one; the card's most frequent change by default).
  The two stylesheets become one unit per declaration and selector,
  in order; the edits are the units on one side only (a Myers diff);
  and delta debugging (ddmin) tries subsets in one loaded page,
  the library stylesheet replaced in place by base with those edits
  applied, until removing any edit left stops reproducing it.
  It prints the edits and writes them to `reduce/<id>.json`.
  The TooltipDefinition regression's card (`28e700f30..7e301af6f`)
  reduces to the one dropped declaration,
  `.bx--tooltip--definition .bx--tooltip__trigger { color: var(--cds-text-01, #161616) }`,
  out of the commit's 4,224 declaration edits, in 19 tries and 2.6 s;
  #3839's nested-cell border color takes 3 interacting edits
  (161 tries, 5.8 s).
- `crassus verify <id>` compares the report's base stylesheet with the
  project's current one on the card's pages,
  says per property whether its elements match base again
  (with `--tokens`, whether they follow the same tokens too),
  and exits 0 once they all do.

## Approving a change

`crassus approve <id...>` records cards as intended changes in
`crassus.approved.json` at the project root,
with the changes each made (`property: before -> after`):
the Jest-snapshot workflow for computed styles.
Once the file exists, `compare` and `bisect` build cards on every run
(turning on `--explain`) and fail only on a visible card it doesn't
approve, or on elements on one side only.
A card is approved when its id is and every change it makes is one
approved, so the same cause on more elements stays approved
and new values don't.
`bisect` halves, and reports, only what isn't approved.
The terminal lists the cards it would fail on with the `crassus approve`
line to run, and the HTML report has a checkbox per card that builds it.
Commit the file with the change it approves.
With cards, `--format json` stays one document
and adds `cards: { summary, failing }`, the ids it fails on.

## Related

- [Computed-style comparison](compare.md): the runs that build cards
- [Design tokens](tokens.md): the `token-detached` verdict
- [CLI](cli.md): `--report` and the card commands' options
