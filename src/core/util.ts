export const messageOf = (e: unknown): string =>
  e instanceof Error ? e.message : String(e);

export function pushTo<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

export function intersects<T>(
  a: Iterable<T>,
  b: { has(value: T): boolean },
): boolean {
  for (const x of a) if (b.has(x)) return true;
  return false;
}

/**
 * A short, stable id for `text` (FNV-1a, 64 bits as two 32-bit halves,
 * base 36).
 */
export function shortHash(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x050c5d1f;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x01000193) ^ (a >>> 7);
  }
  return ((a >>> 0).toString(36) + (b >>> 0).toString(36)).slice(0, 10);
}

// The error class lives here, beside messageOf, since every entry and
// the CLI's parser load this module already: a module of its own would
// add one to each start.

/**
 * What a caller does about an error: `usage`, crassus was called or
 * configured wrong; `fix-check`, `--fix` was undone, since it changed
 * more than dead declarations; `internal`, a failure crassus didn't name.
 */
export type CrassusErrorKind = "usage" | "fix-check" | "internal";

/**
 * Which failure it is, stable across releases: a code is never reused for
 * another meaning, and `--json` prints it as `error.code`.
 */
export type CrassusErrorCode =
  /** A command crassus doesn't have. */
  | "CR_UNKNOWN_COMMAND"
  /** Options or files, but no command. */
  | "CR_MISSING_COMMAND"
  /** An option crassus doesn't take. */
  | "CR_UNKNOWN_OPTION"
  /** An option's value is missing, or not one it takes. */
  | "CR_BAD_OPTION_VALUE"
  /** An option the command doesn't take, or two that don't go together. */
  | "CR_OPTION_CONFLICT"
  /** More or fewer files, directories or ids than the command takes. */
  | "CR_BAD_ARGUMENTS"
  /** `--config` names a file that isn't there. */
  | "CR_CONFIG_NOT_FOUND"
  /** The config has no default export, or a value crassus can't use. */
  | "CR_CONFIG_INVALID"
  /** The command needs a setting neither the config nor an option gives. */
  | "CR_CONFIG_MISSING"
  /** A file or directory named or built isn't there, or has no fixtures. */
  | "CR_NOT_FOUND"
  /** `--entry` names no stylesheet. */
  | "CR_UNKNOWN_ENTRY"
  /** The config's build command or `compile` failed. */
  | "CR_BUILD_FAILED"
  /** The directory isn't inside a git repository. */
  | "CR_GIT_NOT_REPO"
  /** A ref git doesn't know. */
  | "CR_GIT_UNKNOWN_REF"
  /** A bisect range with no commits in it. */
  | "CR_GIT_NO_COMMITS"
  /** A git command failed; the message carries git's own words. */
  | "CR_GIT_FAILED"
  /** No saved report where a card command looks. */
  | "CR_NO_REPORT"
  /** A card id that matches no card, or more than one. */
  | "CR_UNKNOWN_CARD"
  /** A card lacks what the command needs: markup, elements or changes. */
  | "CR_CARD_UNUSABLE"
  /** No stylesheet the fixtures load contains `browser.sheetMarker`. */
  | "CR_MARKER_NOT_FOUND"
  /** A directory without the manifest a finished capture writes. */
  | "CR_INCOMPLETE_CAPTURE"
  /** `--fix` changed more than dead declarations, so it was undone. */
  | "CR_FIX_CHECK_FAILED"
  /** A failure crassus didn't anticipate: a bug, or the environment. */
  | "CR_INTERNAL";

const KINDS: Record<CrassusErrorCode, CrassusErrorKind> = {
  CR_UNKNOWN_COMMAND: "usage",
  CR_MISSING_COMMAND: "usage",
  CR_UNKNOWN_OPTION: "usage",
  CR_BAD_OPTION_VALUE: "usage",
  CR_OPTION_CONFLICT: "usage",
  CR_BAD_ARGUMENTS: "usage",
  CR_CONFIG_NOT_FOUND: "usage",
  CR_CONFIG_INVALID: "usage",
  CR_CONFIG_MISSING: "usage",
  CR_NOT_FOUND: "usage",
  CR_UNKNOWN_ENTRY: "usage",
  CR_BUILD_FAILED: "usage",
  CR_GIT_NOT_REPO: "usage",
  CR_GIT_UNKNOWN_REF: "usage",
  CR_GIT_NO_COMMITS: "usage",
  CR_GIT_FAILED: "usage",
  CR_NO_REPORT: "usage",
  CR_UNKNOWN_CARD: "usage",
  CR_CARD_UNUSABLE: "usage",
  CR_MARKER_NOT_FOUND: "usage",
  CR_INCOMPLETE_CAPTURE: "usage",
  CR_FIX_CHECK_FAILED: "fix-check",
  CR_INTERNAL: "internal",
};

/**
 * An error crassus names: its `code` says which failure, its `kind` what
 * to do.
 */
export class CrassusError extends Error {
  readonly code: CrassusErrorCode;
  readonly kind: CrassusErrorKind;
  constructor(code: CrassusErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
    this.kind = KINDS[code];
  }
}
