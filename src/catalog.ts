import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { z } from "zod";
import { GitHubClient } from "./brand/github";
import { CliError } from "./brand/errors";

export function fail(msg: string): never {
  throw new CliError(msg, 5);
}
export const hash = (b: Uint8Array | string) =>
  createHash("sha256").update(b).digest("hex");
const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;
export const id = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,79}$/)
  .refine((s) => !reserved.test(s));
const sha = z.string().regex(/^[a-f0-9]{64}$/);
const entry = z
  .object({
    name: id,
    sha256: sha,
    bytes: z
      .number()
      .int()
      .positive()
      .max(80 * 1024 * 1024),
    profiles: z.array(id).min(1),
    summary: z
      .string()
      .min(1)
      .max(120)
      .regex(/^[^\p{C}]+$/u),
  })
  .strict();
export const schema = z
  .object({
    version: z.string().regex(/^\d+\.\d+\.\d+$/),
    skills: z.array(entry).min(1).max(300),
  })
  .strict()
  .refine((c) => new Set(c.skills.map((s) => s.name)).size === c.skills.length);
export type Entry = z.infer<typeof entry>;
export type Manifest = z.infer<typeof schema>;
export type Source = {
  manifest: Manifest;
  load: (e: Entry) => Promise<FileData[]>;
};
const safePart = (s: string) =>
  /^[a-zA-Z0-9_@+.-]{1,150}$/.test(s) &&
  !s.endsWith(".") &&
  !reserved.test(s) &&
  ![".git", ".env", "node_modules"].includes(s.toLowerCase()) &&
  !s.toLowerCase().startsWith(".env.");
const records = z
  .array(
    z
      .object({
        path: z
          .string()
          .max(500)
          .refine((s) => s.split("/").every(safePart)),
        data: z.string().base64(),
        executable: z.boolean(),
      })
      .strict(),
  )
  .min(1)
  .max(5000);
export type FileData = z.infer<typeof records>[number];
export function validate(raw: unknown) {
  const files = records.parse(raw);
  const names = new Set(files.map((f) => f.path.toLowerCase()));
  if (
    names.size !== files.length ||
    !files.some((f) => f.path === "SKILL.md" && f.data)
  )
    fail("Pacote sem SKILL.md válido ou com caminhos duplicados.");
  return files;
}
export function readTree(dir: string) {
  const files: FileData[] = [];
  let bytes = 0;
  function walk(base: string, prefix: string) {
    if (!lstatSync(base).isDirectory())
      fail("Diretório inválido ou link simbólico.");
    for (const name of readdirSync(base).sort()) {
      const path = join(base, name),
        stat = lstatSync(path);
      if (stat.isDirectory()) walk(path, prefix + name + "/");
      else if (stat.isFile()) {
        bytes += stat.size;
        if (bytes > 70 * 1024 * 1024) fail("Skill excede o limite de tamanho.");
        files.push({
          path: prefix + name,
          data: readFileSync(path, "base64"),
          executable: !!(stat.mode & 0o111),
        });
      } else fail("Link ou arquivo especial na skill.");
    }
  }
  walk(dir, "");
  return validate(files);
}
export function fingerprint(files: FileData[]) {
  return hash(
    JSON.stringify(
      files
        .map((f) => [f.path, hash(Buffer.from(f.data, "base64"))])
        .sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1)),
    ),
  );
}
function decode(bytes: Uint8Array, e: Entry) {
  if (bytes.length !== e.bytes || hash(bytes) !== e.sha256)
    fail("Pacote divergente para " + e.name);
  return validate(
    JSON.parse(
      gunzipSync(bytes, { maxOutputLength: 100 * 1024 * 1024 }).toString(
        "utf8",
      ),
    ),
  );
}
export function local(dir: string): Source {
  const read = (n: string) => {
    const p = join(dir, n),
      st = lstatSync(p);
    if (!st.isFile() || st.size > 80 * 1024 * 1024)
      fail("Arquivo local inválido.");
    return readFileSync(p);
  };
  return {
    manifest: schema.parse(JSON.parse(read("manifest.json").toString())),
    load: async (e) => decode(read(e.name + ".json.gz"), e),
  };
}
export async function remote(
  token: string,
  client = new GitHubClient(fetch, "jerasoft-co/jerasoft-skills"),
): Promise<Source> {
  const result = await client.latestRelease(
    token,
    null,
    AbortSignal.timeout(20000),
  );
  if (result.kind !== "release") fail("Nenhuma release estável encontrada.");
  const release = result.release;
  async function download(name: string, max: number) {
    const assets = release.assets.filter((a) => a.name === name);
    const a = assets[0];
    if (!a || assets.length !== 1 || a.size > max)
      fail("Arquivo inválido na release: " + name);
    const data = await client.downloadAsset(
      token,
      a.id,
      AbortSignal.timeout(90000),
    );
    if (data.length !== a.size || "sha256:" + hash(data) !== a.digest)
      fail("Falha de integridade no GitHub.");
    return data;
  }
  const manifest = schema.parse(
    JSON.parse(
      Buffer.from(await download("manifest.json", 1024 * 1024)).toString(),
    ),
  );
  if (release.tagName !== "skills-v" + manifest.version)
    fail("Versão incompatível com a tag.");
  return {
    manifest,
    load: async (e) => decode(await download(e.name + ".json.gz", e.bytes), e),
  };
}
