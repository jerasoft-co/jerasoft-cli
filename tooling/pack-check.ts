import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const tmp = mkdtempSync(join(tmpdir(), "jera-pack-"));
try {
  const file = join(tmp, "cli.tgz");
  const pack = Bun.spawnSync([
    process.execPath,
    "pm",
    "pack",
    "--ignore-scripts",
    "--filename",
    file,
  ]);
  if (pack.exitCode !== 0) throw Error(pack.stderr.toString());
  const list = Bun.spawnSync(["tar", "-tzf", file]);
  const names = list.stdout.toString().trim().split(/\r?\n/).sort();
  if (
    list.exitCode !== 0 ||
    names.join(",") !==
      "package/README.md,package/dist/cli.js,package/package.json"
  )
    throw Error("Conteúdo inesperado: " + names.join(","));
  const bundle = await Bun.file("dist/cli.js").text();
  if (
    !bundle.startsWith("#!/usr/bin/env node") ||
    /\/Users\/|github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9]{25,}|BEGIN PRIVATE KEY|jerasoft-skills\/release\//.test(
      bundle,
    )
  )
    throw Error("Revise o executável público.");
  console.log("Tarball verificado · " + names.join(" · "));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
