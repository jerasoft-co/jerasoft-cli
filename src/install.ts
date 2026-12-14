import { randomBytes } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
  realpathSync,
} from "node:fs";
import { join, dirname, basename, resolve } from "node:path";
import { homedir } from "node:os";
import { z } from "zod";
import {
  readTree,
  fingerprint,
  id,
  fail,
  type Source,
  type FileData,
} from "./catalog";

export const defaultRoot = () => join(homedir(), ".agents", "skills");
const lockSchema = z.object({
  version: z.string(),
  entries: z.array(
    z.object({ name: id, sha: z.string().regex(/^[a-f0-9]{64}$/) }),
  ),
});
type Lock = z.infer<typeof lockSchema>;
type Change = { name: string; files: FileData[] | null; before: string | null };
const stat = (p: string) => lstatSync(p, { throwIfNoEntry: false });
export function paths(root: string) {
  root = resolve(root);
  if (root === dirname(root) || root === homedir())
    fail("Escolha uma pasta específica para skills.");
  const state = join(dirname(root), "." + basename(root) + "-jera");
  for (let p = state; ; p = dirname(p)) {
    const st = stat(p);
    if (st && !st.isDirectory()) {
      // /tmp e /var são aliases de sistema no macOS.
      if (!(
        process.platform === "darwin" &&
        ["/tmp", "/var"].includes(p) &&
        realpathSync(p) === "/private" + p
      ))
        fail("Caminho inseguro: " + p);
    }
    if (dirname(p) === p) break;
  }
  if (stat(root) && !stat(root)?.isDirectory())
    fail("Destino inválido ou simbólico. Use o caminho real.");
  return { root, state, lock: join(state, "lock.json") };
}
function readLock(path: string): Lock {
  if (!stat(path)) return { version: "", entries: [] };
  if (!stat(path)?.isFile()) fail("Lock inválido.");
  return lockSchema.parse(JSON.parse(readFileSync(path, "utf8")));
}
function digest(path: string) {
  return stat(path) ? fingerprint(readTree(path)) : null;
}
export function inventory(root: string) {
  const { lock } = paths(root);
  const managed = readLock(lock).entries;
  const names = new Set(managed.map((e) => e.name));
  if (existsSync(root))
    for (const n of readdirSync(root))
      if (
        id.safeParse(n).success &&
        stat(join(root, n))?.isDirectory() &&
        stat(join(root, n, "SKILL.md"))
      )
        names.add(n);
  return [...names].sort().map((name) => {
    const known = managed.find((e) => e.name === name);
    let status = "externa";
    if (known)
      try {
        const d = digest(join(root, name));
        status = !d ? "ausente" : known.sha === d ? "íntegra" : "alterada";
      } catch {
        status = "inválida";
      }
    return { name, status };
  });
}
function writeFiles(dir: string, files: FileData[]) {
  mkdirSync(dir, { mode: 0o700 });
  for (const f of files) {
    const p = join(dir, f.path);
    mkdirSync(dirname(p), { recursive: true, mode: 0o700 });
    writeFileSync(p, Buffer.from(f.data, "base64"), {
      flag: "wx",
      mode: f.executable ? 0o700 : 0o600,
    });
  }
}
// A ordem dos backups deve sobreviver a operações no mesmo milissegundo.
export function nextBackupId(roots: string[]) {
  const stamp = Math.max(
    Date.now(),
    ...roots.map((root) => Number(backups(root)[0]?.split("-")[1] ?? 0) + 1),
  );
  return "backup-" + stamp + "-" + randomBytes(6).toString("hex");
}

function commit(
  root: string,
  previous: Lock,
  next: Lock,
  changes: Change[],
  batch?: string,
) {
  const { state, lock } = paths(root);
  mkdirSync(state, { recursive: true, mode: 0o700 });
  const guard = join(state, "active");
  if (stat(guard))
    fail("Outra operação em andamento ou interrompida. Confira " + guard);
  mkdirSync(guard, { mode: 0o700 });
  try {
    if (JSON.stringify(previous) !== JSON.stringify(readLock(lock)))
      fail("O lock mudou. Refaça o plano.");
    mkdirSync(root, { recursive: true, mode: 0o700 });
    if (batch && !/^backup-\d+-[a-z0-9]+$/.test(batch)) fail("Lote inválido.");
    const backup = join(state, batch ?? nextBackupId([root]));
    mkdirSync(backup, { mode: 0o700 });
    const tmp = join(guard, "lock.json");
    const done: Change[] = [];
    try {
      for (const c of changes) {
        if (c.files) writeFiles(join(guard, c.name), c.files);
        if (digest(join(root, c.name)) !== c.before)
          fail("Destino mudou durante a instalação: " + c.name);
      }
      writeFileSync(join(backup, "previous.json"), JSON.stringify(previous), {
        mode: 0o600,
      });
      writeFileSync(tmp, JSON.stringify(next), { mode: 0o600 });
      for (const c of changes) {
        const dest = join(root, c.name);
        if (c.before) renameSync(dest, join(backup, c.name));
        done.push(c);
        if (c.files) renameSync(join(guard, c.name), dest);
      }
      writeFileSync(
        join(backup, "changes.json"),
        JSON.stringify(
          changes.map((c) => ({
            name: c.name,
            before: c.before,
            after: c.files ? fingerprint(c.files) : null,
          })),
        ),
        { mode: 0o600 },
      );
      renameSync(tmp, lock);
    } catch (error) {
      for (const c of done.reverse()) {
        const dest = join(root, c.name);
        if (stat(dest)) renameSync(dest, join(guard, c.name));
        if (c.before) renameSync(join(backup, c.name), dest);
      }
      rmSync(backup, { recursive: true, force: true });
      throw error;
    }
    return basename(backup);
  } finally {
    rmSync(guard, { recursive: true, force: true });
  }
}
export function backups(root: string) {
  const { state } = paths(root);
  return existsSync(state)
    ? readdirSync(state)
        .filter(
          (n) =>
            /^backup-\d+-[a-zA-Z0-9]+$/.test(n) &&
            stat(join(state, n))?.isDirectory() &&
            stat(join(state, n, "changes.json"))?.isFile(),
        )
        .sort()
        .reverse()
    : [];
}
export function restore(root: string, expected?: string, batch?: string) {
  const { state, lock } = paths(root);
  const latest = backups(root)[0];
  if (!latest) fail("Nenhum backup disponível.");
  if (expected && expected !== latest) fail("O último backup mudou.");
  const dir = join(state, latest);
  const before = readLock(join(dir, "previous.json"));
  const records = z
    .array(
      z.object({
        name: id,
        before: z.string().nullable(),
        after: z.string().nullable(),
      }),
    )
    .parse(JSON.parse(readFileSync(join(dir, "changes.json"), "utf8")));
  const changes = records.map((r) => {
    const files = r.before ? readTree(join(dir, r.name)) : null;
    if (files && fingerprint(files) !== r.before) fail("Backup alterado.");
    return { name: r.name, files, before: r.after };
  });
  return commit(root, readLock(lock), before, changes, batch);
}
export async function plan(
  root: string,
  source: Source,
  selection: string[],
  mode: "profiles" | "names" | "update",
) {
  const previous = readLock(paths(root).lock);
  const entries = new Map(previous.entries.map((e) => [e.name, e]));
  const chosen = mode === "update" ? [...entries.keys()] : selection;
  if (mode !== "update" && !chosen.length)
    fail("Nenhuma skill selecionada ou gerenciada.");
  const matches = (e: Source["manifest"]["skills"][number], s: string) =>
    mode === "profiles" ? e.profiles.includes(s) : e.name === s;
  const changes: Change[] = [];
  const rows: { name: string; action: string }[] = [];
  for (const s of chosen) {
    if (source.manifest.skills.some((e) => matches(e, s))) continue;
    if (mode !== "update") fail("Seleção ausente no catálogo: " + s);
    rows.push({ name: s, action: "preservar" });
  }
  for (const e of source.manifest.skills.filter((e) =>
    chosen.some((s) => matches(e, s)),
  )) {
    const old = entries.get(e.name),
      before = digest(join(root, e.name));
    const files = await source.load(e);
    const sha = fingerprint(files);
    const conflict = before !== null && before !== sha && before !== old?.sha;
    const same = before === sha;
    const action = conflict
      ? "conflito"
      : same
        ? old?.sha === sha
          ? "atual"
          : "adotar"
        : before
          ? "atualizar"
          : "instalar";
    rows.push({ name: e.name, action });
    if (!conflict && action !== "atual") {
      entries.set(e.name, { name: e.name, sha });
      changes.push({ name: e.name, files, before });
    }
  }
  return {
    rows,
    apply(batch?: string) {
      if (rows.some((r) => r.action === "conflito"))
        fail("Existem arquivos externos ou modificados. Operação cancelada.");
      if (!changes.length) return null;
      return commit(
        root,
        previous,
        { version: source.manifest.version, entries: [...entries.values()] },
        changes,
        batch,
      );
    },
  };
}
