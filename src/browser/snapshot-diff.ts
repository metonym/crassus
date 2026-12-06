import path from "node:path";

import {
  type ChangeGroup,
  diffSnapshot,
  groupChanges,
  type Inspected,
  type PageDiff,
  selectorOf,
  type Uncompared,
  type Where,
} from "../core/snapshot-diff";
import { CrassusError, type CrassusErrorCode } from "../core/util";
import {
  type CaptureManifest,
  MANIFEST,
  parseSnapshotFile,
  readCapture,
} from "./snapshot";

export interface SnapshotPageDiff extends PageDiff, Inspected {
  /** `<name>.<theme>[.<W>x<H>].json.gz` */
  file: string;
  fixture: string;
  theme: string;
  /** `WxH`, when the capture had several viewports. */
  viewport?: string;
}

export interface SnapshotDiff {
  /** Files on both sides, compared. */
  files: number;
  /** Element entries in base's compared files. */
  entries: number;
  onlyBase: string[];
  onlyHead: string[];
  /** Pages with any change, by file name. */
  pages: SnapshotPageDiff[];
  /**
   * Style changes grouped by `(property, before -> after)`, most
   * frequent first.
   */
  groups: ChangeGroup[];
  /**
   * Over all compared pages: properties one side never recorded, so
   * not compared.
   */
  uncompared: Uncompared;
}

export interface SnapshotDiffOptions {
  /** Example paths per group. Default 3. */
  examples?: number;
}

/** Thrown for a directory without `capture`'s manifest. */
export class IncompleteCaptureError extends CrassusError {
  readonly dir: string;
  constructor(dir: string) {
    const code: CrassusErrorCode = "CR_INCOMPLETE_CAPTURE";
    super(
      code,
      `${dir} isn't a complete capture (no ${MANIFEST}): the capture failed or is still running, or crassus 0.1 made it. Capture it again.`,
    );
    this.dir = dir;
  }
}

async function readManifest(dir: string): Promise<CaptureManifest> {
  const manifest = Bun.file(path.join(dir, MANIFEST));
  if (!(await manifest.exists())) throw new IncompleteCaptureError(dir);
  return manifest.json();
}

/** Builds a `SnapshotDiff` from page diffs, added in file order. */
export function summarizePages(
  pages: { file: string; diff: PageDiff & Inspected; entries: number }[],
  onlyBase: string[],
  onlyHead: string[],
  examples?: number,
): SnapshotDiff {
  const out: SnapshotDiff = {
    files: pages.length,
    entries: 0,
    onlyBase,
    onlyHead,
    pages: [],
    groups: [],
    uncompared: { onlyBase: [], onlyHead: [] },
  };
  const props = { onlyBase: new Set<string>(), onlyHead: new Set<string>() };
  for (const { file, diff, entries } of pages) {
    out.entries += entries;
    for (const p of diff.uncompared.onlyBase) props.onlyBase.add(p);
    for (const p of diff.uncompared.onlyHead) props.onlyHead.add(p);
    if (
      Object.keys(diff.changed).length ||
      diff.removed.length ||
      diff.added.length ||
      diff.uncompared.onlyBase.length ||
      diff.uncompared.onlyHead.length ||
      Object.keys(diff.tokens ?? {}).length
    )
      out.pages.push({ file, ...parseSnapshotFile(file), ...diff });
  }
  out.uncompared = {
    onlyBase: [...props.onlyBase].sort(),
    onlyHead: [...props.onlyHead].sort(),
  };
  out.groups = groupChanges(
    out.pages.map((p) => ({ ...p, page: p.file })),
    examples,
  );
  return out;
}

/**
 * Diffs two `capture` output directories; a file on one side only is
 * listed, not diffed. Throws `IncompleteCaptureError` for a directory
 * `capture` didn't finish.
 */
export async function diffSnapshots(
  baseDir: string,
  headDir: string,
  options: SnapshotDiffOptions = {},
): Promise<
  SnapshotDiff & {
    /** Pages each capture read without `readySelector` matching, if any. */
    notReady?: { base: string[]; head: string[] };
  }
> {
  const [baseManifest, headManifest] = await Promise.all([
    readManifest(baseDir),
    readManifest(headDir),
  ]);
  const [base, head] = [baseManifest.files, headManifest.files];
  const inHead = new Set(head);
  const inBase = new Set(base);
  const pages: { file: string; diff: PageDiff & Inspected; entries: number }[] =
    [];
  for (const file of base) {
    if (!inHead.has(file)) continue;
    // One pair in memory at a time: a page's snapshot can be megabytes.
    const [a, b] = await Promise.all([
      readCapture(path.join(baseDir, file)),
      readCapture(path.join(headDir, file)),
    ]);
    const diff: PageDiff & Inspected = diffSnapshot(a.snapshot, b.snapshot);
    const where: Record<string, Where> = {};
    for (const path of [...Object.keys(diff.changed), ...diff.added]) {
      const selector = selectorOf(b.nth, path);
      if (selector) where[path] = { selector };
    }
    for (const path of diff.removed) {
      const selector = selectorOf(a.nth, path);
      if (selector) where[path] = { selector };
    }
    if (Object.keys(where).length) diff.where = where;
    pages.push({ file, diff, entries: Object.keys(a.snapshot).length });
  }
  const diff = summarizePages(
    pages,
    base.filter((f) => !inHead.has(f)),
    head.filter((f) => !inBase.has(f)),
    options.examples,
  );
  return baseManifest.notReady.length || headManifest.notReady.length
    ? {
        ...diff,
        notReady: { base: baseManifest.notReady, head: headManifest.notReady },
      }
    : diff;
}
