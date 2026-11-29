# Config

`crassus.config.ts`, at the project root,
names the stylesheets crassus reads, how they're built,
and the fixture pages its browser runs load
(Bun loads TypeScript natively):

```ts
import { defineConfig } from "crassus";

export default defineConfig({
  // Built CSS: one file, several, or by name. Source maps are read next to them.
  css: { app: "dist/app.css" },
  // Writes `css`. Also runs in the temporary checkout of the base for `diff`.
  build: "bun run build:css",
});
```

To compile in-process instead, return the CSS and its source map from
`compile(root)`, where `root` is the project or the base checkout.
carbon-components-svelte compiles its Sass this way,
so findings land on the `.scss` line:

```ts
import path from "node:path";
import { initAsyncCompiler } from "sass-embedded";
import { defineConfig, type Stylesheets } from "crassus";

export default defineConfig({
  async compile(root) {
    const compiler = await initAsyncCompiler();
    try {
      const compile = async (name: string) => {
        const { css, sourceMap } = await compiler.compileAsync(
          path.join(root, "css", `${name}.scss`),
          {
            style: "expanded",
            sourceMap: true,
            loadPaths: [path.join(root, "css/vendor")],
            quietDeps: true,
          },
        );
        return [name, { css, map: sourceMap }] as const;
      };
      return Object.fromEntries(
        await Promise.all(["all", "white"].map(compile)),
      ) as Stylesheets;
    } finally {
      await compiler.dispose();
    }
  },
  // `bx--slider__thumb--lower` -> `slider`: order-tie flips only pair rules
  // of the same component. This is the default.
  componentOf: (cls) => cls.replace(/^[a-z]+--/, "").split(/__|--/)[0],
});
```

| Option                        | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| :---------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `css`                         | Built CSS files, relative to the project root: a path, an array, or `{ name: path }`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `build`                       | Shell command that writes `css`. Runs before reading, in the project and in the base checkout.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `compile(root, { entries? })` | Instead of `css` and `build`: returns `{ name: { css, map? } }`. With `entries`, compiles those.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `inputs`                      | The paths the stylesheets are built from, and everything else the build reads from the repository (`"css"`, or an array): tracked files. `diff --base`, `compare` and `bisect` then extract just these paths at the ref (`git ls-files` into a temporary directory, not a whole `git worktree`) and cache the build by the git objects at those paths, the config file and the lockfile (`bun.lock`, `package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`), so every commit that left them alone shares one build. `diff` and `compare` cache the head too while the paths match `HEAD`. A path the ref lacks builds in a full worktree, cached by commit, as without `inputs`. Anything the build reads that isn't listed (a helper `compile` imports) is missing from the base and isn't in its key: list it. |
| `fixEntries`                  | `dead --fix`: more entries to prove fixes against (a theme that imports the same partials), compiled with `compile(root, { entries })`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `componentOf(class)`          | The component a class belongs to, to scope order-tie flips.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

## Fixture pages

`capture` and `usage` load every `.html` file in a fixture directory,
once per theme and viewport, in Chrome
or WebKit through [`Bun.WebView`](https://bun.sh/docs/runtime/webview):

```ts
export default defineConfig({
  browser: {
    // A directory of .html pages, and optionally the command that writes it
    // (it runs in the base worktree too, for `capture --base`).
    fixtures: { build: "bun run build:fixtures", dir: ".crassus/fixtures" },
    themes: ["white", "g100"], // set on <html theme="…"> before first paint
    sheetMarker: ".bx--", // usage: text only the library stylesheet contains
    viewports: [
      { width: 320, height: 640 },
      { width: 1280, height: 900 },
    ],
    readySelector: "#app > *", // wait for the page to mount
  },
});
```

| Option                                | Description                                                                                                                                                                                                                               |
| :------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fixtures`                            | The fixture directory, or `{ dir, build? }`. For `capture --base`, `build` runs in a fresh worktree with only tracked files, so it must also build anything the fixtures load that's gitignored (compiled CSS).                           |
| `themes`                              | Themes to load each page in (default: one run, no attribute).                                                                                                                                                                             |
| `themeAttribute`                      | The `<html>` attribute a theme is set as (default `theme`).                                                                                                                                                                               |
| `sheetMarker`                         | Text only the library stylesheet contains; `usage` needs it to tell that sheet from the page's others.                                                                                                                                    |
| `viewports`                           | `{ width, height }[]` (default 1280 × 900). Cover your breakpoints: at one width, rules for the others read as never matched.                                                                                                             |
| `tokens`                              | The design tokens' custom-property prefix (`--cds-`): `compare` and `bisect` trace them, and `tokens` reports on them.                                                                                                                    |
| `readySelector`, `readyTimeoutMs`     | Wait after load until the selector matches (up to 5 s by default). Pages that never match are still read and named on stderr by every command that loads pages, and by `snapshot-diff` for the captures it compares (`notReady` in JSON). |
| `allowNotReady`                       | Fixtures known never to match `readySelector` (one that renders into an iframe): still read, with no warning and no failed run.                                                                                                           |
| `settleMs`                            | `capture`: wait after load (default 500).                                                                                                                                                                                                 |
| `engine`, `concurrency`, `chromePath` | Defaults for `--engine` and `--concurrency`, and the Chrome binary.                                                                                                                                                                       |

## Related

- [CLI](cli.md): the flags that override the config
- [Dead declarations and cascade flips](dead-and-diff.md#fixing):
  `fixEntries` and fixing through source maps
- [Computed-style comparison](compare.md): what the fixture pages
  are for
- [API](api.md): `defineConfig` and the browser runs' options
