import { test, expect, afterEach } from "bun:test";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  existsSync,
  rmSync,
  readFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { getSupportedAgents, detectAgents } from "skills";
import {
  discover,
  describeAgents,
  initialAgents,
  targets,
} from "../src/agents";
import { latestBatch, multiPlan } from "../src/batch";
import { inventory, backups } from "../src/install";
import type { Source } from "../src/catalog";
const clean: string[] = [];
function temp() {
  const dir = mkdtempSync(join(tmpdir(), "jera-multi-"));
  clean.push(dir);
  return dir;
}
afterEach(() => {
  for (const d of clean.splice(0)) rmSync(d, { recursive: true, force: true });
});
function setup() {
  const dir = temp();
  const dirs = ["one", "two"].map((label) => ({
    label,
    root: join(dir, label, "skills"),
  }));
  let loads = 0;
  const source: Source = {
    manifest: {
      version: "1.0.0",
      skills: [
        {
          name: "sample",
          sha256: "0".repeat(64),
          bytes: 14,
          profiles: ["base"],
          summary: "Teste",
        },
      ],
    },
    load: async () => {
      loads++;
      return [{ path: "SKILL.md", data: "YQ==", executable: false }];
    },
  };
  return { dirs, source, count: () => loads };
}
test("tem paridade com o catálogo e detecção do SDK skills", async () => {
  const all = await discover({});
  const supported = getSupportedAgents();
  const found = (await detectAgents()).agents;
  expect(all.length).toBe(supported.length);
  expect(
    all
      .filter((a) => a.detected)
      .map((a) => a.id)
      .sort(),
  ).toEqual(found.map((a) => a.id).sort());
  expect(
    all
      .filter((a) => a.detected && a.root)
      .every((a) => initialAgents(all).includes(a.id)),
  ).toBeTrue();
});
test("projeto agrupa diretórios compartilhados, preserva os diferentes e aceita agente manual", () => {
  const project = describeAgents(
    getSupportedAgents(),
    getSupportedAgents().filter((a) => ["codex", "cursor"].includes(a.id)),
    { project: true, demo: temp() },
  );
  expect(initialAgents(project).sort()).toEqual(["codex", "cursor"]);
  const dirs = targets(project, ["codex", "cursor", "claude-code", "codex"]);
  expect(dirs).toHaveLength(2);
  expect(dirs[0]?.label).toBe("Codex, Cursor");
  expect(dirs[1]?.root.endsWith(join(".claude", "skills"))).toBeTrue();
});
test("sem agentes usa Universal e não aceita seleção vazia, desconhecida ou exclusiva de projeto", () => {
  const global = describeAgents(getSupportedAgents(), [], { demo: temp() });
  expect(initialAgents(global)).toEqual(["universal"]);
  for (const ids of [[], ["eve"], ["unknown"]])
    expect(() => targets(global, ids)).toThrow();
});
test("lote usa uma leitura, backups em grupo e restauração nos dois destinos", async () => {
  const { dirs, source, count } = setup();
  const batch = await multiPlan(dirs, source, ["base"], "profiles");
  expect(count()).toBe(1);
  const key = batch.apply();
  for (const { root } of dirs) {
    expect(inventory(root)[0]?.status).toBe("íntegra");
    expect(backups(root)[0]).toBe(key);
  }
  const latest = latestBatch(dirs);
  expect(latest.changed).toHaveLength(2);
  latest.apply();
  for (const { root } of dirs) expect(inventory(root)).toHaveLength(0);
});
test("conflito em uma pasta cancela todas antes de iniciar", async () => {
  const { dirs, source } = setup();
  const path = join(dirs[1]!.root, "sample");
  mkdirSync(path, { recursive: true });
  writeFileSync(join(path, "SKILL.md"), "local");
  const batch = await multiPlan(dirs, source, ["base"], "profiles");
  expect(() => batch.apply()).toThrow();
  expect(existsSync(dirs[0]!.root)).toBeFalse();
  expect(readFileSync(join(path, "SKILL.md"), "utf8")).toBe("local");
});
test("mudança depois da revisão desfaz as escritas nos destinos anteriores", async () => {
  const { dirs, source } = setup();
  const batch = await multiPlan(dirs, source, ["base"], "profiles");
  const path = join(dirs[1]!.root, "sample");
  mkdirSync(path, { recursive: true });
  writeFileSync(join(path, "SKILL.md"), "local");
  expect(() => batch.apply()).toThrow();
  expect(inventory(dirs[0]!.root)).toHaveLength(0);
  expect(readFileSync(join(path, "SKILL.md"), "utf8")).toBe("local");
});
