# Dead declarations and cascade flips

`dead` and `diff` are the two rungs that need no browser:
a dead declaration is one a later rule always overrides,
and a cascade flip is a pair of rules whose winner changed between
two builds.

```sh
crassus dead dist/styles.css      # declarations that can never win (proof)
crassus diff --base main          # cascade flips since main (heuristic)
```

## Fixing

`crassus dead --fix` deletes declarations that can never win,
where it can prove the edit removes nothing else:

- **CSS without a source map** is edited in place.
  A rule left empty goes too, and so does a comment that ends the
  declaration's line.
  Stylesheets the config's `build` writes are output,
  so they're left alone.
- **With a source map**, the declaration is deleted in its source
  (`.scss`, `.less`, `.css`) when every declaration that source line
  produces, in every stylesheet analyzed, is dead.
  A mixin or loop line that also produces a live declaration stays,
  and so do sources outside the project or under `node_modules`.
  Run it without `--entry`, and configure every entry that shares the
  sources: the proof only covers the stylesheets crassus compiles.
  If your `compile` hook builds only some entries by default,
  list the rest in `fixEntries`: `--fix` asks the hook for them
  with `compile(root, { entries })`.
  When it deletes from a partial (`_*.scss`) without `fixEntries`,
  it says which entries the proof covered.
- **Every fix is checked.**
  crassus rebuilds the stylesheets, and they must have lost exactly the
  fixed declarations; otherwise it restores the files and exits 2.
  CSS files given on the command line with a source map can't be
  rebuilt: crassus says so, and you rebuild and run it again.

Each fixed line names the value that wins instead.
A dead declaration never wins, but the winner isn't always the value you
meant, so review the diff (`--dry-run` shows it first).
The exit code is 0 when everything was fixed and 1
when something was left.

## What diff prints

`diff` prints what changed between the two builds:
the specificity profile, the files carrying the most selectors at three
or more classes, the minified size as Bun minifies it
(a trend, not a budget), dropped, new, rewritten and moved rules,
and two sections of flips: **cascade flips**,
where the winner between two rules that may match one element changed
(these fail), and **order-tie flips** from rules that only
moved (review).
Both are rung 1 heuristics: confirm them with a computed-style snapshot
(rung 3).

## Confirming flips in Chrome

`diff --confirm` checks each flip in Chrome.
Most pair rules no element ever carries together,
so a flip is first looked up in the fixtures' page index
(the element trees `compare` records):
if some element matches both rules
(their states and pseudo-elements relaxed),
the flip is rendered on that page's tree;
if the fixtures use every class and attribute the pair needs
and no element matches both, it's dropped as never seen.
Otherwise an element both match is built
(subjects and ancestors merged, siblings kept beside their element, or
one chain nested in the other), as long as it nests components the way
some fixture does, and rendered.
Each render puts base's stylesheet, then head's, on the tree,
with the rules' states set as attributes,
and reads the property on the element:
a flip whose value doesn't change is dropped too.
Only confirmed flips fail the run; ones no element could be built for
are listed for review.
On 25 runs of CSS refactor commits
(carbon-components-svelte's `2d710c03e..97164eeec`, on its 124 fixture
pages, white, 1280 × 900), 3,410 of 3,667 flips (order ties included)
were never seen on the fixtures and 201 changed nothing;
the 42 flips of the two runs known to hold only noise
(15 across components, 27 within one) were all dropped, and a real one,
the icon-only tab's `padding` against `.bx--tabs--container`,
was confirmed on `tabs-variants` and is a change there in `compare` too.
The largest run's 1,000 flips took 10 s.
Confirming sets a state on every element a rule names, reachable or not,
so it can confirm what no user sees:
4 of the 10 confirmed on a fixture don't change in `compare`.

## The size line

The size line is Bun's minifier (the version is printed) with no browser
targets, so it tracks the direction of a change, not what you ship.
If you minify with something else or for specific targets,
keep your size budget on your own build output.

## Related

- [CLI](cli.md): every command and option
- [Config](config.md): `css`, `build`, `compile` and `fixEntries`
- [Computed-style comparison](compare.md): the ground truth a flip
  points at
- [How it works](how-it-works.md#not-supported): what `dead` assumes
