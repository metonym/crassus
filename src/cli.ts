#!/usr/bin/env bun
import { main } from "./cli/main";
import { seconds, stderrRedraws } from "./cli/report";
import { handleInterrupt } from "./live";

// Ctrl-C stops a browser run mid-page, so the line says it didn't finish,
// then it exits 130 (SIGTERM, 143); a second Ctrl-C exits at once.
const started = performance.now();
const interrupt = handleInterrupt({
  process,
  write: (text) => process.stderr.write(text),
  terminal: stderrRedraws,
  onStop: (signal) => {
    process.stderr.write(
      `crassus: stopped by ${signal === "SIGINT" ? "Ctrl-C" : signal} after ${seconds(performance.now() - started)}, before the run finished\n`,
    );
  },
});
process.exitCode = await main(process.argv.slice(2));
// The same Ctrl-C stops a child, a build or Chrome, whose failure can end
// the run before the signal's handler runs; one turn of the event loop
// lets it, so the run still exits 130.
await new Promise((resolve) => setImmediate(resolve));
interrupt.dispose();
