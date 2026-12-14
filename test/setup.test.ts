import { expect, test, afterEach } from "bun:test";
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { detectProject, setupMenu } from "../src/setup";
const dirs: string[] = [];
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "jera-profiles-"));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});
test("sugere animação sem depender de GSAP e separa integrações da demo", () => {
  const p = detectProject(fixture());
  expect(p.profiles).toEqual(["essencial", "animacao"]);
  expect(setupMenu(p, false).checked).toEqual([
    "essencial",
    "animacao",
    "brand",
  ]);
  expect(setupMenu(p, true).items.map((i) => i.id)).toEqual([
    "essencial",
    "frontend",
    "react",
    "animacao",
    "planejamento",
    "design",
  ]);
});
test("reconhece Next e GSAP em workspaces sem executar o projeto", () => {
  const root = fixture(),
    app = join(root, "apps", "site");
  mkdirSync(app, { recursive: true });
  writeFileSync(
    join(app, "package.json"),
    JSON.stringify({
      dependencies: { next: "*" },
      devDependencies: { gsap: "*" },
    }),
  );
  const p = detectProject(root);
  expect(p.labels).toEqual(["React", "Next.js", "GSAP"]);
  expect(p.profiles).toEqual(["essencial", "frontend", "react", "animacao"]);
  expect(setupMenu(p, false).checked).not.toContain("mcp");
});
test("separa React Native, Vue e projeto Delphi", () => {
  const dir = fixture(),
    file = join(dir, "package.json");
  writeFileSync(
    file,
    JSON.stringify({ dependencies: { "react-native": "*", react: "*" } }),
  );
  expect(detectProject(dir).profiles).toEqual([
    "essencial",
    "react",
    "animacao",
  ]);
  writeFileSync(file, JSON.stringify({ dependencies: { vue: "*" } }));
  expect(detectProject(dir).profiles).toEqual([
    "essencial",
    "frontend",
    "animacao",
  ]);
  writeFileSync(file, "{");
  writeFileSync(join(dir, "Teste.dproj"), "");
  expect(detectProject(dir).labels).toEqual(["Delphi"]);
});
test("ignora links para pacotes de fora", () => {
  const dir = fixture(),
    external = fixture();
  writeFileSync(
    join(external, "package.json"),
    JSON.stringify({ dependencies: { react: "*" } }),
  );
  symlinkSync(external, join(dir, "client"), "junction");
  expect(detectProject(dir).labels).toEqual([]);
});
