import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CrassusError } from "../core/util";

export interface Size {
  min: number;
  gzip: number;
  zstd: number;
}

/** As Bun minifies it: without browser targets, a trend, not a budget. */
export async function sizeOf(css: string): Promise<Size> {
  const dir = await mkdtemp(join(tmpdir(), "crassus-size-"));
  try {
    const file = join(dir, "in.css");
    await Bun.write(file, css);
    // External, since the files a `url()` or `@import` names aren't here
    // to resolve.
    const out = await Bun.build({
      entrypoints: [file],
      minify: true,
      external: ["*"],
    });
    if (!out.success)
      throw new CrassusError("CR_INTERNAL", out.logs.join("\n"));
    const [output] = out.outputs;
    if (!output)
      throw new CrassusError("CR_INTERNAL", `${file} built to nothing`);
    const min = new Uint8Array(await output.arrayBuffer());
    return {
      min: min.byteLength,
      gzip: Bun.gzipSync(min).byteLength,
      zstd: Bun.zstdCompressSync(min).byteLength,
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
