import { afterEach, expect, test } from "bun:test";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  existsSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import {
  configPlan,
  registerPlan,
  verifyConnector,
  endpoint,
} from "../src/control";
const dirs: string[] = [];
function temp() {
  const dir = mkdtempSync(join(tmpdir(), "jera-control-test-"));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { force: true, recursive: true });
});
test("rejeita redirecionamento de credenciais pela URL e HTTP público", () => {
  for (const address of [
    "http://example.org/api/v2/mcp",
    "https://example.org/api/v2/mcp?token=x",
    "https://name@example.org/api/v2/mcp",
    "https://example.org/other",
    "http://100.128.0.1/api/v2/mcp",
  ])
    expect(() => endpoint(address)).toThrow();
  for (const address of [
    "https://example.org/api/v2/mcp",
    "http://100.64.0.1/api/v2/mcp",
  ])
    expect(endpoint(address)).toBe(address);
});
test("rejeita conector sem o digest aprovado", () => {
  expect(() => verifyConnector(Buffer.from("alterado"))).toThrow("verificada");
});
test("configuração preserva comentários, outros servidores e é idempotente", () => {
  const home = temp(),
    file = join(home, "config.toml"),
    script = join(home, "pasta com espaço", "codex.mjs");
  const old = '# anotação\n[mcp_servers.exemplo]\ncommand = "outro"';
  writeFileSync(file, old);
  const register = registerPlan(process.execPath, home, script);
  expect(readFileSync(file, "utf8")).toBe(old);
  register();
  const result = readFileSync(file, "utf8");
  expect(result.startsWith(old)).toBeTrue();
  expect(result).toContain("[mcp_servers.jera_control]");
  expect(configPlan(process.execPath, result, script)).toBeNull();
});
test("recusa configuração divergente, TOML inválido e edição concorrente", () => {
  for (const s of [
    '[mcp_servers.jera_control]\ncommand="outro"',
    "[incompleto",
  ])
    expect(() => configPlan(process.execPath, s, "x")).toThrow();
  const home = temp(),
    file = join(home, "config.toml");
  const apply = registerPlan(process.execPath, home, "script");
  writeFileSync(file, "# novo");
  expect(apply).toThrow("mudou");
  expect(readFileSync(file, "utf8")).toBe("# novo");
});
function invoke(...args: string[]) {
  const cwd = temp();
  const proc = Bun.spawnSync(
    [process.execPath, "--no-env-file", resolve("src/cli.ts"), ...args],
    {
      cwd,
      env: {
        HOME: cwd,
        PATH: process.env.PATH!,
        CODEX_HOME: join(cwd, ".codex"),
        CI: "true",
      },
    },
  );
  for (const path of [
    ".jerasoft",
    ".codex",
    ".jera-control",
    "AGENTS.md",
    ".agents",
  ])
    expect(existsSync(join(cwd, path))).toBeFalse();
  return {
    code: proc.exitCode,
    out: proc.stdout.toString(),
    err: proc.stderr.toString(),
  };
}
test("integrações independentes dispensam o catálogo e simulam sem escrita", () => {
  for (const args of [["--brand"], ["--mcp"], ["--brand", "--mcp"]]) {
    const r = invoke("setup", "--dry-run", "--catalog", "inexistente", ...args);
    expect(r.code).toBe(0);
    expect(r.out.includes("brand.lock.json")).toBe(args.includes("--brand"));
    expect(r.out.includes("Jera Control MCP")).toBe(args.includes("--mcp"));
  }
});
test("demo e comandos incompatíveis não acionam configurações reais", () => {
  for (const args of [
    ["setup", "--demo-dir", "demo", "--brand", "--yes"],
    ["setup", "--demo-dir", "demo", "--mcp", "--yes"],
    ["agents", "--brand"],
    ["setup", "--mcp-url", "x"],
    ["setup", "--mcp", "--yes"],
  ])
    expect(invoke(...args).code).not.toBe(0);
});
