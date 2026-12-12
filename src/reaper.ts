// Bun.WebView's Chrome backend starts one Chrome a process, on a profile
// it makes in $TMPDIR and never removes, whether the process exits or is
// killed: a machine kept 1,218 of them, 11 GB. A reaper removes a Chrome
// profile once the process that made it ends, however it ends. A package
// that opens a Chrome carries an identical copy.

// bun test exits without an "exit" event, and a SIGKILL or a crash runs
// nothing, so a Chrome a process started would outlive it, its profile
// too. This shell outlives the process instead: it reads its stdin until
// the process ends or lets it go, however it ends, then kills every
// Chrome process on the profile and removes the profile once they are
// gone, since a helper still writes to it after the main process dies.
// The profile's name, random, picks the processes, each of which names
// it in a flag (`--user-data-dir=…`). The shell takes the profile as an
// argument, so `ps` shows which profile it guards and a check for
// leftover processes can tell it from a leak; it names the profile after
// a space, not an `=`, so it never matches itself.
//
// Chrome also makes a folder in its temporary folder for its singleton
// socket (`com.google.Chrome.*` on macOS), which the profile links to
// and only a clean exit removes: a Mac kept 25,492 of them. The shell
// removes the socket and cookie the link names, then their folder only
// if that leaves it empty.
const REAP = `trap '' INT TERM HUP
read _
name="=[^ ]*$(basename "$1")"
pkill -9 -f -- "$name"
i=0
while pgrep -f -- "$name" >/dev/null && [ $i -lt 50 ]; do sleep 0.1; i=$((i+1)); done
socket=$(readlink "$1/SingletonSocket")
rm -rf "$1"
case "$socket" in /*/SingletonSocket)
  rm -f "$socket" "\${socket%/*}/SingletonCookie"
  rmdir "\${socket%/*}";;
esac`;

// A process of its own, since a SIGKILL runs none of this one's code;
// `end()` has it reap at once, for a caller done with its Chrome
export function reaper(profile: string): { end(): void } {
  let sh: Bun.Subprocess<"pipe", "ignore", "ignore">;
  try {
    sh = Bun.spawn(["/bin/sh", "-c", REAP, "reap", profile], {
      stdin: "pipe",
      stdout: "ignore",
      stderr: "ignore",
      env: { PATH: "/usr/bin:/bin" },
    });
  } catch {
    // No /bin/sh, as on Windows: the profile stays, as it did before
    return { end: () => {} };
  }
  sh.unref();
  return { end: () => void sh.stdin.end() };
}

// Bun.WebView never says which profile it made, so it's read off the
// command line of the Chrome it started, this process's child
const VIEW_PROFILE = /--user-data-dir=(.+?\.bun-chrome)(?= --|$)/;
const reaped = new Set<string>();

// Hands the profile of each Chrome Bun.WebView started for this process
// to a reaper. Bun starts its Chrome at a view's first navigation, so a
// caller calls this once a view has navigated; one `ps`, 17 ms.
export function reapViewProfiles(): void {
  let list = "";
  try {
    list = Bun.spawnSync(["ps", "-Ao", "ppid=,args="]).stdout.toString();
  } catch {
    // No ps, as in a slim container: the profile stays, as it did before
  }
  for (const line of list.split("\n")) {
    const ppid = Number(/^\s*(\d+)/.exec(line)?.[1]);
    const profile = VIEW_PROFILE.exec(line)?.[1];
    if (ppid !== process.pid || !profile || reaped.has(profile)) continue;
    reaped.add(profile);
    reaper(profile);
  }
}
