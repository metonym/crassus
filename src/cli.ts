#!/usr/bin/env bun
import { main } from "./cli/main";
import type { Interrupt } from "./live";

// Ctrl-C stops a browser run mid-page, so the line says it didn't finish,
// then it exits 130 (SIGTERM, 143); a second Ctrl-C exits at once. The
// handler loads when a command starts, so --help, --version and a usage
// error don't load it.
const started = performance.now();
const interrupts: Interrupt[] = [];
process.exitCode = await main(process.argv.slice(2), undefined, async () => {
  const [{ handleInterrupt }, { seconds, stderrRedraws }] = await Promise.all([
    import("./live"),
    import("./cli/report"),
  ]);
  interrupts.push(
    handleInterrupt({
      process,
      write: (text) => process.stderr.write(text),
      terminal: stderrRedraws,
      onStop: (signal) => {
        process.stderr.write(
          `crassus: stopped by ${signal === "SIGINT" ? "Ctrl-C" : signal} after ${seconds(performance.now() - started)}, before the run finished\n`,
        );
      },
    }),
  );
});
// The same Ctrl-C stops a child, a build or Chrome, whose failure can end
// the run before the signal's handler runs; settle lets it, so the run
// still exits 130.
for (const interrupt of interrupts) await interrupt.settle();
