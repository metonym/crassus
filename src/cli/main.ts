import { resolve } from "node:path";
import { parseArgs, type ParseArgsOptionsConfig } from "node:util";

import { version } from "../../package.json";
import { CrassusError, messageOf } from "../core/util";
import {
  COMPARE_FORMATS,
  DEFAULT_DIR,
  FORMATS,
  isOneOf,
  nearest,
  UsageError,
} from "./args";
import type { BrowserFlags } from "./browser";
import type { Summary } from "./report";
import type { Sheet } from "./sources";

// Only args.ts loads before the flags are read and checked: the help adds
// the terminal module, and each command imports its own modules once it's
// chosen, so --help, --version and a usage error stay fast.

// One line per entry: fitWidth wraps it to 80 columns, or a narrower
// terminal's width, with each description under its column.
const HELP = `crassus ${version}: CSS cascade regression testing

Usage: crassus <command> [options]

Commands:
  dead [file.css...]        declarations that can never win (proof)
  dead --fix                delete them (in the CSS, or in its sources)
  diff [--base <ref>]       cascade flips since a git ref (heuristic)
  diff <base.css> <head.css>
  capture <outDir>          computed styles of every fixture page
  capture --base <ref> <outDir>
  capture --css <file> <outDir>
  snapshot-diff <baseDir> <headDir>
                            compare two captures (ground truth)
  compare [--base <ref>]    today's fixtures with the library stylesheet at a ref and now, diffed page by page; no snapshots kept (ground truth)
  compare <base.css> <head.css>
  bisect <from>..<to>       the commits in a range that changed computed styles on today's fixtures (ground truth)
  usage                     declarations that match but never win on the fixtures (evidence)
  coverage                  mutation coverage: which declarations decide a value the fixtures render (evidence)
  doctor                    check Chrome, the machine and the config before a long browser run
  tokens --tokens cds-      which design tokens drive which properties on the fixtures; unused tokens; hard-coded colors (evidence)
  explain <id>              one change card from a report, as Markdown (or --format json)
  repro <id>                a standalone page that shows the card's element under each side's rules
  verify <id>               whether the card's elements match base again with the stylesheet now
  reduce <id>               the fewest declaration edits of the change that still give the card's element its head value (delta debugging)
  approve <id...>           record cards as intended changes in crassus.approved.json: compare and bisect then fail only on visible cards it lacks

Stylesheets come from the files given, or from crassus.config.ts: \`css\` (with an optional \`build\` command) or a \`compile(root)\` hook. Source maps attribute findings to their sources. Fixture pages for capture and usage come from its \`browser\` block.

Options:
  --base <ref>       git ref to diff against (default: HEAD); built in a temporary worktree and cached by commit, or, with the config's \`inputs\`, from just those paths and cached by their contents
  --entry <name>     only this stylesheet (repeatable)
  --format <format>  human (default), json, github, sarif; compare and bisect: human, json, markdown or sarif (change cards)
  --json             same as --format json; a usage error is JSON too
  --config <file>    config file (default: crassus.config.{ts,js,mjs})
  --fix              dead: delete dead declarations. CSS without a source map is edited in place; with one, a source declaration goes when everything it produces is dead. Checked by re-analyzing; undone if more than that changed.
  --dry-run          with --fix: print the edits as a patch, write nothing
  --no-cache         rebuild the base
  --verbose          show every rule in review sections
  --summary <file>   dead, diff, snapshot-diff, compare, bisect: also append the human report to this file ($GITHUB_STEP_SUMMARY), whatever --format

Browser options (capture, compare, bisect, usage), which override the config's \`browser\`:
  --only <text>      only fixtures whose name contains this
  --themes <a,b>     themes to load each page in
  --viewport <WxH>   viewport (repeatable)
  --no-states        skip forced :hover/:focus/:active states
  --engine <name>    chrome (default) or webkit
  --matcher <name>   usage: dom (default, any engine) or cdp (Chrome)
  --concurrency <n>  tabs in parallel (default: half the cores, at most 4)
  --css <file>       capture: serve this CSS in place of the stylesheet that contains \`browser.sheetMarker\`
  --explain          compare, bisect: the rule that won each changed property, on each side, for the example elements (Chrome)
  --visual           compare, bisect: screenshot each changed element on both sides and count those whose pixels differ (Chrome)
  --group-by <how>   bisect: segments of consecutive commits of one conventional type (type, default) or one per commit
  --no-split         bisect: report segments with visible changes as they are, instead of halving them down to the commits
  --confirm          diff: render each cascade flip in Chrome (a fixture page with an element both rules match, or one built for it) and fail only on those whose value changes; drop combinations no fixture renders
  --no-scope         compare, bisect: load every page and read every element, instead of only what the changed rules can reach
  --tokens <prefix>  compare, bisect: trace which properties follow design tokens (custom properties with this prefix: cds- for --cds-*), and fail where one stops following them; tokens: the prefix to report on (default: the config's browser.tokens)
  --property <name>  reduce: the property to reproduce (default: the card's most frequent change)
  --report <dir>     compare, bisect: write change cards (report.json, index.html, report.md, crops) to this directory, with --explain and --visual; explain, repro, verify: read it (default ${DEFAULT_DIR})
  --url <base>       use a running server instead of building and serving
  --out <dir>        usage: output directory (default .crassus/usage)
  -h, --help         show this help
  -v, --version      show the version

Exit codes: 0 clean, 1 findings (snapshot-diff: any difference; capture: a page never matched readySelector), 2 usage error. usage always exits 0.`;

const SYSTEM_ERROR_RE = /^E[A-Z]+$/;

/** A Sass/Less partial: imported by entries, never compiled alone. */
const PARTIAL_RE = /(?:^|\/)_[^/]+\.(?:scss|sass|less)$/;

export interface Io {
  cwd: string;
  out: (text: string) => void;
  err: (text: string) => void;
  /**
   * The terminal's width, when stdout is one (0 when it doesn't say):
   * help and human reports wrap to it, at most 80 columns.
   */
  columns?: number;
  /** The terminal's width, when stderr is one: its notes wrap to it. */
  errColumns?: number;
}

const defaultIo: Io = {
  cwd: process.cwd(),
  out: (t) => process.stdout.write(`${t}\n`),
  err: (t) => process.stderr.write(`${t}\n`),
  ...(process.stdout.isTTY === true && {
    columns: process.stdout.columns || 0,
  }),
  ...(process.stderr.isTTY === true && {
    errColumns: process.stderr.columns || 0,
  }),
};

// Read from the raw arguments, since an error can come before they parse.
function wantsJson(argv: readonly string[]): boolean {
  for (const [i, arg] of argv.entries()) {
    if (arg === "--") return false;
    if (arg === "--json" || arg === "--format=json") return true;
    if (arg === "--format" && argv[i + 1] === "json") return true;
  }
  return false;
}

// `start` runs once the flags are checked, before a command does any
// work, so the CLI sets up Ctrl-C there, and a usage error never loads it.
export async function main(
  argv: string[],
  io: Io = defaultIo,
  start?: () => Promise<void>,
): Promise<number> {
  try {
    return await run(argv, io, start);
  } catch (e) {
    const field = (name: string): string | undefined => {
      const value: unknown =
        e instanceof Error ? Reflect.get(e, name) : undefined;
      return typeof value === "string" ? value : undefined;
    };
    const code = field("code");
    const path = field("path");
    const message = messageOf(e);
    const named = e instanceof CrassusError ? e : undefined;
    const expected =
      (named !== undefined && named.kind !== "internal") ||
      code?.startsWith("ERR_PARSE_ARGS");
    // A system error (ENOSPC, EACCES) is about the machine, not crassus.
    const system = code !== undefined && SYSTEM_ERROR_RE.test(code);
    const where = system && path && !message.includes(path) ? ` (${path})` : "";
    const stack = (e instanceof Error ? e.stack : undefined) ?? message;
    if (wantsJson(argv)) {
      const kind =
        named?.kind === "fix-check"
          ? "fix-check"
          : expected
            ? "usage"
            : system
              ? "system"
              : "internal";
      // A system error's own code (ENOSPC) says it, so it carries no
      // crassus code.
      const namedCode =
        system && !named ? undefined : (named?.code ?? "CR_INTERNAL");
      io.out(
        JSON.stringify(
          {
            schema: 1,
            schemaVersion: 1,
            ok: false,
            error: {
              kind,
              ...(namedCode && { code: namedCode }),
              message: message + where,
            },
          },
          null,
          2,
        ),
      );
      // A crash still shows its trace to whoever reads stderr.
      if (kind === "internal") io.err(`crassus: ${stack}`);
      return 2;
    }
    const { fittedIo } =
      io.errColumns === undefined ? { fittedIo: null } : await import("./fit");
    (fittedIo ? fittedIo(io, false) : io).err(
      `crassus: ${expected || system ? message + where : stack}`,
    );
    return 2;
  }
}

const OPTIONS = {
  base: { type: "string" },
  entry: { type: "string", multiple: true },
  format: { type: "string" },
  json: { type: "boolean" },
  config: { type: "string" },
  "no-cache": { type: "boolean" },
  fix: { type: "boolean" },
  "dry-run": { type: "boolean" },
  verbose: { type: "boolean" },
  only: { type: "string" },
  themes: { type: "string" },
  viewport: { type: "string", multiple: true },
  "no-states": { type: "boolean" },
  engine: { type: "string" },
  matcher: { type: "string" },
  concurrency: { type: "string" },
  url: { type: "string" },
  css: { type: "string" },
  explain: { type: "boolean" },
  "group-by": { type: "string" },
  "no-split": { type: "boolean" },
  "no-scope": { type: "boolean" },
  confirm: { type: "boolean" },
  report: { type: "string" },
  tokens: { type: "string" },
  property: { type: "string" },
  visual: { type: "boolean" },
  out: { type: "string" },
  summary: { type: "string" },
  help: { type: "boolean", short: "h" },
  version: { type: "boolean", short: "v" },
} satisfies ParseArgsOptionsConfig;

const COMMANDS = [
  "dead",
  "diff",
  "capture",
  "snapshot-diff",
  "compare",
  "bisect",
  "usage",
  "coverage",
  "doctor",
  "tokens",
  "explain",
  "repro",
  "verify",
  "reduce",
  "approve",
];

const UNKNOWN_OPTION_RE = /^Unknown option '([^']*)'/;

// Only a close guess is offered: a wrong name would mislead more
// than none.
function hint(typed: string, names: Iterable<string>, prefix = ""): string {
  const near = nearest(typed, names);
  return near === undefined
    ? "(run crassus --help)"
    : `(did you mean ${prefix}${near}?)`;
}

function parse(argv: string[]) {
  try {
    return parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: OPTIONS,
    });
  } catch (e) {
    const code: unknown =
      e instanceof Error ? Reflect.get(e, "code") : undefined;
    const raw =
      code === "ERR_PARSE_ARGS_UNKNOWN_OPTION"
        ? UNKNOWN_OPTION_RE.exec(messageOf(e))?.[1]
        : undefined;
    if (raw === undefined) {
      if (typeof code !== "string" || !code.startsWith("ERR_PARSE_ARGS"))
        throw e;
      throw new UsageError(
        code === "ERR_PARSE_ARGS_UNKNOWN_OPTION"
          ? "CR_UNKNOWN_OPTION"
          : "CR_BAD_OPTION_VALUE",
        messageOf(e),
        { cause: e },
      );
    }
    // parseArgs names a short option in a group (-hx) without its dash.
    const flag = raw.startsWith("-") ? raw : `-${raw}`;
    // Only long names are worth a guess: any one letter is near another.
    const said = flag.startsWith("--")
      ? hint(flag.slice(2), Object.keys(OPTIONS), "--")
      : "(run crassus --help)";
    throw new UsageError("CR_UNKNOWN_OPTION", `unknown option ${flag} ${said}`);
  }
}

// dead, diff and snapshot-diff ignore --group-by, --no-split and
// --no-scope, rather than refuse them, since they're dispatched before
// those flags are checked.
const IGNORE_LATER_FLAGS = new Set(["dead", "diff", "snapshot-diff"]);

async function run(
  argv: string[],
  terminal: Io,
  start?: () => Promise<void>,
): Promise<number> {
  let io = terminal;
  const { values, positionals } = parse(argv);
  const flags: BrowserFlags = {
    only: values.only,
    themes: values.themes,
    viewport: values.viewport,
    noStates: values["no-states"],
    engine: values.engine,
    matcher: values.matcher,
    concurrency: values.concurrency,
    url: values.url,
    tokens: values.tokens,
  };
  if (values.version) {
    io.out(version);
    return 0;
  }
  const [command, ...files] = positionals;
  if (!command && !values.help && wantsJson(argv))
    throw new UsageError(
      "CR_MISSING_COMMAND",
      "no command, as crassus dead (run crassus --help)",
    );
  if (values.help || !command) {
    const { fitWidth, MEASURE } = await import("../terminal");
    io.out(fitWidth(HELP, Math.min(MEASURE, io.columns || MEASURE)));
    return values.help ? 0 : 2;
  }
  const format = values.json ? "json" : (values.format ?? "human");
  const cardCommand = command === "compare" || command === "bisect";
  if (
    cardCommand ? !isOneOf(COMPARE_FORMATS, format) : !isOneOf(FORMATS, format)
  )
    throw new UsageError(
      "CR_BAD_OPTION_VALUE",
      `unknown format ${format} (one of ${(cardCommand ? COMPARE_FORMATS : FORMATS).join(", ")})`,
    );
  // invariant: the format was checked above, so dead and diff take it.
  const coreFormat = isOneOf(FORMATS, format) ? format : "human";
  if (
    values.report !== undefined &&
    !cardCommand &&
    !["explain", "repro", "verify", "approve", "reduce"].includes(command)
  )
    throw new UsageError(
      "CR_OPTION_CONFLICT",
      "--report goes with compare, bisect, explain, repro, verify, approve and reduce",
    );
  const only = values.entry ?? [];
  const verbose = values.verbose ?? false;
  const { cwd } = io;

  if (values["dry-run"] && !values.fix)
    throw new UsageError("CR_OPTION_CONFLICT", "--dry-run goes with --fix");
  const summaryFile = values.summary;
  const summary: Summary | undefined = summaryFile
    ? async (title, report) => {
        const { appendSummary, uncolored } = await import("./report");
        await appendSummary(
          resolve(cwd, summaryFile),
          title,
          uncolored(report),
        );
      }
    : undefined;
  if (
    summary &&
    (values.fix ||
      !["dead", "diff", "snapshot-diff", "compare", "bisect"].includes(command))
  )
    throw new UsageError(
      "CR_OPTION_CONFLICT",
      "--summary goes with dead, diff, snapshot-diff, compare and bisect",
    );
  if (
    format !== "human" &&
    ["approve", "doctor", "repro", "verify"].includes(command)
  )
    throw new UsageError(
      "CR_OPTION_CONFLICT",
      `${command} prints text; drop --${values.json ? "json" : "format"}`,
    );
  if (values.confirm && command !== "diff")
    throw new UsageError("CR_OPTION_CONFLICT", "--confirm goes with diff");
  if (values.css && command !== "capture")
    throw new UsageError("CR_OPTION_CONFLICT", "--css goes with capture");
  if (
    (values.explain || values.visual) &&
    command !== "compare" &&
    command !== "bisect"
  )
    throw new UsageError(
      "CR_OPTION_CONFLICT",
      command === "snapshot-diff"
        ? "--explain and --visual reopen both sides of a page, which a capture directory can't: use crassus compare"
        : "--explain and --visual go with compare and bisect",
    );
  // The rest of the checks that need no command's module, in the order
  // the commands would make them, so a command called wrong loads none.
  if (values.fix && command !== "dead")
    throw new UsageError("CR_OPTION_CONFLICT", "--fix goes with dead");
  if (!IGNORE_LATER_FLAGS.has(command)) {
    if ((values["group-by"] || values["no-split"]) && command !== "bisect")
      throw new UsageError(
        "CR_OPTION_CONFLICT",
        "--group-by and --no-split go with bisect",
      );
    if (values["no-scope"] && command !== "compare" && command !== "bisect")
      throw new UsageError(
        "CR_OPTION_CONFLICT",
        "--no-scope goes with compare and bisect",
      );
    if (!COMMANDS.includes(command)) throw unknownCommand(command);
  }
  await start?.();
  // Only the human format fits the terminal: JSON, SARIF, Markdown and
  // annotations are for programs. explain's human format is Markdown,
  // whose code blocks stay whole.
  if (io.columns !== undefined || io.errColumns !== undefined) {
    const { fittedIo } = await import("./fit");
    io = fittedIo(terminal, format === "human");
  }
  const { filesAsSheets, fixStylesheets, loadConfig, stylesheets } =
    await import("./project");

  if (command === "dead") {
    const [{ config }, { runDead }, { formatDead, formatFix }] =
      await Promise.all([
        loadConfig(cwd, values.config),
        import("./commands"),
        import("./report"),
      ]);
    const load = () =>
      files.length > 0
        ? filesAsSheets(cwd, files)
        : values.fix
          ? fixStylesheets(cwd, config)
          : stylesheets(cwd, config, only);
    const sheets = await load();
    const results = runDead(sheets);
    if (!values.fix) {
      await summary?.("crassus dead", () => formatDead(results, "human"));
      io.out(formatDead(results, coreFormat));
      return results.some((r) => r.dead.length > 0) ? 1 : 0;
    }
    if (format !== "human" && format !== "json")
      throw new UsageError(
        "CR_BAD_OPTION_VALUE",
        "--fix reports as human or json",
      );
    if (only.length > 0 && files.length === 0)
      throw new UsageError(
        "CR_OPTION_CONFLICT",
        "--fix needs every stylesheet that may share sources: drop --entry",
      );
    const { fix } = await import("./fix");
    const report = await fix({
      sheets,
      results,
      root: cwd,
      generated: files.length === 0 && Boolean(config.build) && !config.compile,
      dryRun: values["dry-run"] ?? false,
      // CSS files given on the command line can't be rebuilt from sources.
      reload: files.length > 0 ? null : load,
    });
    // A patch stays as written, whatever the terminal's width, so it
    // still applies once copied.
    const { patch, ...rest } = report;
    if (format === "human" && patch) {
      terminal.out(`${patch.trimEnd()}\n`);
      io.out(formatFix(rest, results, format));
    } else io.out(formatFix(report, results, format));
    const partials = [
      ...new Set(
        report.fixed.map((f) => f.file).filter((f) => PARTIAL_RE.test(f)),
      ),
    ];
    if (partials.length > 0 && !config.fixEntries && files.length === 0)
      io.err(
        `crassus: ${partials.join(", ")} ${partials.length === 1 ? "is a partial" : "are partials"}: the fix is proved for ${sheets.map((s) => s.name).join(", ")} only. If other entries import it, list them in \`fixEntries\`.`,
      );
    return report.skipped.length > 0 ? 1 : 0;
  }

  if (command === "diff") {
    const [{ config, file }, { runDiff }, report] = await Promise.all([
      loadConfig(cwd, values.config),
      import("./commands"),
      import("./report"),
    ]);
    let base: { ref: string; sha: string };
    let baseSheets: Sheet[];
    let headSheets: Sheet[];
    if (files.length > 0) {
      if (files.length !== 2 || values.base)
        throw new UsageError(
          "CR_BAD_ARGUMENTS",
          "diff takes two files (base, head), or --base <ref> with the config",
        );
      const [baseFile = "", headFile = ""] = files;
      [baseSheets, headSheets] = await Promise.all([
        filesAsSheets(cwd, [baseFile]),
        filesAsSheets(cwd, [headFile]),
      ]);
      // Both files take one name, so they compare as one entry.
      const [headSheet] = headSheets;
      const [baseSheet] = baseSheets;
      if (headSheet && baseSheet) headSheet.name = baseSheet.name;
      base = { ref: baseFile, sha: "" };
    } else {
      const ref = values.base ?? "HEAD";
      const started = performance.now();
      const side = {
        cwd,
        config,
        configText: file ? await Bun.file(file).text() : "",
        only,
        cache: !values["no-cache"],
      };
      const { baseStylesheets, headStylesheets } = await import("./baseline");
      const [b, head] = await Promise.all([
        baseStylesheets({ ...side, ref }),
        headStylesheets(side),
      ]);
      if (format === "human")
        io.err(
          `crassus: base ${report.refLabel(ref, b.sha)} ${b.cached ? "from cache" : `built in ${report.seconds(performance.now() - started)}`}`,
        );
      base = { ref, sha: b.sha };
      baseSheets = b.sheets;
      headSheets = head.sheets;
    }
    const { results, onlyBase, onlyHead } = await runDiff(
      baseSheets,
      headSheets,
      config,
    );
    for (const name of onlyBase)
      io.err(`crassus: ${name} is only in the base; skipped`);
    for (const name of onlyHead)
      io.err(`crassus: ${name} is only in the head; skipped`);
    if (values.confirm) {
      const { confirmDiff } = await import("./browser");
      await confirmDiff({
        results,
        base: baseSheets,
        head: headSheets,
        config,
        flags,
        cwd,
        io,
      });
    }
    await summary?.(`crassus diff against ${base.ref}`, () =>
      report.formatDiff(results, base, "human", verbose),
    );
    io.out(report.formatDiff(results, base, coreFormat, verbose));
    // Confirmed, only what Chrome shows changing fails.
    return results.some((r) =>
      r.flips.some(
        (f) => !values.confirm || f.confirmed?.verdict === "confirmed",
      ),
    )
      ? 1
      : 0;
  }

  if (command === "snapshot-diff") {
    if (format !== "human" && format !== "json")
      throw new UsageError(
        "CR_BAD_OPTION_VALUE",
        "snapshot-diff reports as human or json",
      );
    const { snapshotDiffCommand } = await import("./browser");
    return snapshotDiffCommand({ dirs: files, format, io, summary });
  }
  if (command === "approve") {
    const { approveCommand } = await import("./card-commands");
    return approveCommand({ ids: files, report: values.report, io });
  }
  if (command === "explain") {
    if (format !== "human" && format !== "json")
      throw new UsageError(
        "CR_BAD_OPTION_VALUE",
        "explain prints human (Markdown) or json",
      );
    const { explainCommand } = await import("./card-commands");
    return explainCommand({ ids: files, report: values.report, format, io });
  }
  if (command === "reduce") {
    if (format !== "human" && format !== "json")
      throw new UsageError(
        "CR_BAD_OPTION_VALUE",
        "reduce reports as human or json",
      );
    const [{ config }, { reduceCommand }] = await Promise.all([
      loadConfig(cwd, values.config),
      import("./card-commands"),
    ]);
    return reduceCommand({
      ids: files,
      report: values.report,
      property: values.property,
      config,
      format,
      io,
    });
  }
  if (command === "repro" || command === "verify") {
    const [{ config }, { reproCommand, verifyCommand }] = await Promise.all([
      loadConfig(cwd, values.config),
      import("./card-commands"),
    ]);
    return command === "repro"
      ? reproCommand({ ids: files, report: values.report, config, io })
      : verifyCommand({
          ids: files,
          report: values.report,
          config,
          entry: only,
          io,
        });
  }
  if (command === "bisect") {
    if (!isOneOf(COMPARE_FORMATS, format))
      throw new UsageError(
        "CR_BAD_OPTION_VALUE",
        "bisect reports as human, json, markdown or sarif",
      );
    const [{ config, file }, { bisectCommand }] = await Promise.all([
      loadConfig(cwd, values.config),
      import("./bisect"),
    ]);
    return bisectCommand({
      config,
      configFile: file,
      flags,
      range: files,
      groupBy: values["group-by"] ?? "type",
      split: !values["no-split"],
      entry: only,
      cache: !values["no-cache"],
      explain: values.explain,
      visual: values.visual,
      scope: !values["no-scope"],
      format,
      report: values.report,
      io,
      summary,
    });
  }
  if (command === "compare") {
    if (!isOneOf(COMPARE_FORMATS, format))
      throw new UsageError(
        "CR_BAD_OPTION_VALUE",
        "compare reports as human, json, markdown or sarif",
      );
    const [{ config, file }, { compareCommand }] = await Promise.all([
      loadConfig(cwd, values.config),
      import("./browser"),
    ]);
    return compareCommand({
      config,
      configFile: file,
      flags,
      files,
      base: values.base,
      entry: only,
      cache: !values["no-cache"],
      explain: values.explain,
      visual: values.visual,
      scope: !values["no-scope"],
      format,
      report: values.report,
      io,
      summary,
    });
  }
  if (command === "coverage") {
    if (format !== "human" && format !== "json")
      throw new UsageError(
        "CR_BAD_OPTION_VALUE",
        "coverage reports as human or json",
      );
    const { config } = await loadConfig(cwd, values.config);
    const { coverageCommand } = await import("./coverage");
    return coverageCommand({ config, flags, entry: only, format, io });
  }
  if (command === "doctor") {
    const { config, file } = await loadConfig(cwd, values.config);
    const { doctorCommand } = await import("./doctor");
    return doctorCommand({ config, configFile: file, io });
  }
  if (command === "tokens") {
    if (format !== "human" && format !== "json")
      throw new UsageError(
        "CR_BAD_OPTION_VALUE",
        "tokens reports as human or json",
      );
    const [{ config }, { tokensCommand }] = await Promise.all([
      loadConfig(cwd, values.config),
      import("./browser"),
    ]);
    return tokensCommand({ config, flags, format, io });
  }
  if (command === "capture" || command === "usage") {
    if (format !== "human")
      throw new UsageError(
        "CR_OPTION_CONFLICT",
        `${command} writes files; drop --format`,
      );
    const [{ config }, { captureCommand, usageCommand }] = await Promise.all([
      loadConfig(cwd, values.config),
      import("./browser"),
    ]);
    if (command === "usage") {
      if (files.length > 0)
        throw new UsageError(
          "CR_BAD_ARGUMENTS",
          "usage takes no files (fixtures come from the config)",
        );
      return usageCommand({ config, flags, outDir: values.out, io });
    }
    const outDir = files[0] ?? values.out;
    if (!outDir || files.length > 1 || (files[0] && values.out))
      throw new UsageError(
        "CR_BAD_ARGUMENTS",
        "capture takes one output directory",
      );
    return captureCommand({
      config,
      flags,
      outDir,
      base: values.base,
      css: values.css,
      io,
    });
  }

  throw unknownCommand(command);
}

function unknownCommand(command: string): UsageError {
  return new UsageError(
    "CR_UNKNOWN_COMMAND",
    `unknown command ${command} ${hint(command, COMMANDS)}`,
  );
}
