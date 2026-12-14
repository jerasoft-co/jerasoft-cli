import { test, expect, afterEach, spyOn } from "bun:test";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  symlinkSync,
  mkdirSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { gzipSync } from "node:zlib";
import { hash, local, remote, validate, schema } from "../src/catalog";
import { backups, plan, inventory, restore } from "../src/install";
import { GitHubClient } from "../src/brand/github";
import { frame } from "../src/ui";
const dirs: string[] = [];
function temp() {
  const dir = mkdtempSync(join(tmpdir(), "jera-test-"));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const p of dirs.splice(0)) rmSync(p, { recursive: true, force: true });
});
function fixture(value = "um") {
  const dir = temp();
  const bytes = gzipSync(
    JSON.stringify([
      {
        path: "SKILL.md",
        data: Buffer.from(value).toString("base64"),
        executable: false,
      },
    ]),
  );
  const manifest = {
    version: "1.0.0",
    skills: ["alpha", "beta"].map((name) => ({
      name,
      sha256: hash(bytes),
      bytes: bytes.length,
      profiles: ["base"],
      summary: "Teste",
    })),
  };
  const json = Buffer.from(JSON.stringify(manifest));
  writeFileSync(join(dir, "manifest.json"), json);
  for (const e of manifest.skills)
    writeFileSync(join(dir, e.name + ".json.gz"), bytes);
  return { dir, bytes, json, source: local(dir) };
}
test("simulação, instalação múltipla, idempotência, atualização e restauração", async () => {
  const root = join(temp(), "skills");
  const { source } = fixture();
  const first = await plan(root, source, ["base"], "profiles");
  expect(existsSync(root)).toBeFalse();
  first.apply();
  expect(inventory(root).map((e) => e.status)).toEqual(["íntegra", "íntegra"]);
  expect((await plan(root, source, [], "update")).apply()).toBeNull();
  const path = join(root, "alpha/SKILL.md");
  const content = () => readFileSync(path, "utf8");
  (await plan(root, fixture("dois").source, [], "update")).apply();
  expect(content()).toBe("dois");
  restore(root);
  expect(content()).toBe("um");
  expect(backups(root)).toHaveLength(3);
  restore(root);
  expect(content()).toBe("dois");
});
test("ordena backups individuais mesmo com o relógio parado", async () => {
  const clock = spyOn(Date, "now").mockReturnValue(1800000000000);
  try {
    const root = join(temp(), "skills");
    const first = (
      await plan(root, fixture().source, ["alpha"], "names")
    ).apply();
    if (!first) throw Error("Backup inicial ausente.");
    const second = restore(root);
    expect(backups(root)).toEqual([second, first]);
    expect(second.startsWith("backup-1800000000001-")).toBeTrue();
    restore(root);
    expect(inventory(root)[0]?.status).toBe("íntegra");
  } finally {
    clock.mockRestore();
  }
});
test("preserva arquivos locais durante instalação e restauração", async () => {
  const root = join(temp(), "skills");
  const f = fixture();
  const p = await plan(root, f.source, ["alpha"], "names");
  p.apply();
  const path = join(root, "alpha/SKILL.md");
  writeFileSync(path, "mudança manual");
  expect(inventory(root)[0]?.status).toBe("alterada");
  const batch = await plan(root, f.source, ["base"], "profiles");
  expect(() => batch.apply()).toThrow();
  expect(existsSync(join(root, "beta"))).toBeFalse();
  expect(() => restore(root)).toThrow();
  expect(readFileSync(path, "utf8")).toBe("mudança manual");
});
test("conflito surgido após revisão não aplica o lote", async () => {
  const root = join(temp(), "skills"),
    f = fixture();
  const p = await plan(root, f.source, ["base"], "profiles");
  mkdirSync(join(root, "beta"), { recursive: true });
  writeFileSync(join(root, "beta/SKILL.md"), "alterado");
  expect(() => p.apply()).toThrow();
  expect(existsSync(join(root, "alpha"))).toBeFalse();
});
test("não segue links de pasta", async () => {
  const root = join(temp(), "skills");
  symlinkSync(temp(), root, "junction");
  await expect(
    plan(root, fixture().source, ["alpha"], "names"),
  ).rejects.toThrow();
});
test("rejeita caminhos inválidos e IDs duplicados", () => {
  for (const path of [
    "../SKILL.md",
    "/x",
    "a\\b",
    "aux.txt",
    "a/.git/config",
    "c:/a",
    "foo./bar",
    "x//y",
    "x/./z",
    "skill.md",
  ]) {
    expect(() =>
      validate(
        ["SKILL.md", path].map((path) => ({
          path,
          data: "YQ==",
          executable: false,
        })),
      ),
    ).toThrow();
  }
  const { manifest } = fixture().source;
  expect(() =>
    schema.parse({
      ...manifest,
      skills: [...manifest.skills, ...manifest.skills],
    }),
  ).toThrow();
});
test("não instala pacote adulterado", async () => {
  const root = join(temp(), "skills"),
    f = fixture();
  writeFileSync(join(f.dir, "beta.json.gz"), "erro");
  await expect(plan(root, f.source, ["base"], "profiles")).rejects.toThrow();
  expect(existsSync(root)).toBeFalse();
});
test("lê release privada imutável e valida o conteúdo antes de instalar", async () => {
  const { json, bytes } = fixture();
  const assets = [json, bytes, bytes].map((b, i) => ({
    id: i + 1,
    name: ["manifest.json", "alpha.json.gz", "beta.json.gz"][i],
    digest: "sha256:" + hash(b),
    size: b.length,
    state: "uploaded",
  }));
  let immutable = true;
  const client = new GitHubClient(async (url, init) => {
    expect(String(url)).toStartWith(
      "https://api.github.com/repos/jerasoft-co/jerasoft-skills/releases/",
    );
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer fake");
    if (String(url).endsWith("/latest"))
      return Response.json({
        id: 1,
        target_commitish: "main",
        tag_name: "skills-v1.0.0",
        draft: false,
        prerelease: false,
        immutable,
        assets,
      });
    return new Response(String(url).endsWith("/1") ? json : bytes);
  }, "jerasoft-co/jerasoft-skills");
  const root = join(temp(), "skills");
  (
    await plan(root, await remote("fake", client), ["base"], "profiles")
  ).apply();
  expect(inventory(root)).toHaveLength(2);
  immutable = false;
  await expect(remote("fake", client)).rejects.toThrow();
});
test("menu rola e remove caracteres de controle", () => {
  const items = Array.from({ length: 30 }, (_, i) => ({
    id: String(i),
    label: "Skill " + i + "\x1b[5m",
  }));
  const screen = frame(
    { items, title: "Teste", description: "Local", multi: true },
    items,
    29,
    new Set(["29"]),
    "",
    80,
    24,
  );
  expect(screen).toContain("Skill 29");
  expect(screen).not.toContain("\x1b[5m");
  expect(screen.split("\n").length).toBeLessThanOrEqual(24);
});

test("atualiza skills restantes e preserva a retirada sem perder o backup", async () => {
  const root = join(temp(), "skills");
  (await plan(root, fixture().source, ["base"], "profiles")).apply();
  const next = fixture("dois").source;
  next.manifest.skills = next.manifest.skills.filter((s) => s.name === "beta");
  const update = await plan(root, next, [], "update");
  expect(update.rows).toContainEqual({ name: "alpha", action: "preservar" });
  update.apply();
  expect(readFileSync(join(root, "alpha/SKILL.md"), "utf8")).toBe("um");
  expect(readFileSync(join(root, "beta/SKILL.md"), "utf8")).toBe("dois");
  expect(inventory(root).map((i) => i.status)).toEqual(["íntegra", "íntegra"]);
  restore(root);
  expect(readFileSync(join(root, "beta/SKILL.md"), "utf8")).toBe("um");
  await expect(plan(root, next, ["alpha"], "names")).rejects.toThrow(
    "Seleção ausente",
  );
});
