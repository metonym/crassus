// Human output on a terminal: fit to its width, at most 80 columns.
import { fitWidth, MEASURE } from "../terminal";
import type { Io } from "./main";

const FENCE_RE = /^\s*(?:```|~~~)/;

// Lines wrap between words, each continuing under its line's second
// column or its indent, so a selector, a path or a value is never cut
// mid-way: one wider than the line keeps a line of its own. Lines in a
// fenced code block stay whole, as code a person copies.
export function fitReport(text: string, width: number): string {
  let fenced = false;
  return text
    .split("\n")
    .map((line) => {
      if (FENCE_RE.test(line)) {
        fenced = !fenced;
        return line;
      }
      return fenced ? line : fitWidth(line, width);
    })
    .join("\n");
}

const widthOf = (columns: number) => Math.min(MEASURE, columns || MEASURE);

// The io a command writes through: stdout fits the terminal when the
// report is human, and stderr's notes when it's a terminal. Piped, and
// in every other format, lines stay whole, since a program reads them.
export function fittedIo(io: Io, human: boolean): Io {
  const { columns, errColumns } = io;
  return {
    ...io,
    out:
      human && columns !== undefined
        ? (text) => io.out(fitReport(text, widthOf(columns)))
        : io.out,
    err:
      errColumns === undefined
        ? io.err
        : (text) => io.err(fitReport(text, widthOf(errColumns))),
  };
}
