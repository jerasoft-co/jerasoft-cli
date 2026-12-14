import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { isIPv4 } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fail } from "./catalog";
import { interactive } from "./ui";

// Digest reviewed against the official Bun connector. Never trust a hash from the download itself.
const digest =
  "6a0abd6ef9642ba097c82c90586e1ed42e1ae35b7a0603a6d976c6f8027347c3";
export function verifyConnector(bytes: Uint8Array) {
  if (createHash("sha256").update(bytes).digest("hex") !== digest)
    fail(
      "Conector MCP diferente da versão verificada. Confira Integrações → MCP e a versão do CLI.",
    );
}
export function endpoint(raw: string) {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return fail("Endereço do Jera Control inválido.");
  }
  const host = url.hostname;
  const [a, b] = host.split(".").map(Number);
  const local =
    host === "localhost" ||
    host === "[::1]" ||
    (isIPv4(host) && (a === 127 || (a === 100 && b! >= 64 && b! <= 127)));
  if (
    url.href !== url.origin + "/api/v2/mcp" ||
    !(url.protocol === "https:" || (local && url.protocol === "http:"))
  )
    fail("Use a URL de Integrações → MCP com HTTPS ou HTTP na Tailnet.");
  return url.href;
}
function safePath(file: string, dir = false) {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (stat && !(dir ? stat.isDirectory() : stat.isFile()))
    fail("Caminho do MCP incompatível ou simbólico. Configuração preservada.");
}
export async function controlUrl(input?: string) {
  const root = join(homedir(), ".jera-control"),
    path = join(root, "codex.url");
  safePath(root, true);
  safePath(path);
  const saved = existsSync(path)
    ? endpoint(readFileSync(path, "utf8"))
    : undefined;
  if (input && saved && endpoint(input) !== saved)
    fail("Já existe outro endereço MCP para Codex. Configuração preservada.");
  if (input || saved) return endpoint(input || saved!);
  if (!interactive())
    fail("Informe --mcp-url com o endereço de Integrações → MCP.");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return endpoint(
      await rl.question("URL de Integrações → MCP (sem chave): "),
    );
  } finally {
    rl.close();
  }
}

// Parse TOML with Bun even when jera runs on Node. Only return a status, never other settings.
export function configPlan(bun: string, old: string, script: string) {
  const args = ["--no-env-file", script, "--serve"];
  const block = [
    "",
    "[mcp_servers.jera_control]",
    "command = " + JSON.stringify(bun),
    "args = " + JSON.stringify(args),
    "tool_timeout_sec = 120",
    ...(process.platform === "linux"
      ? ['env_vars = ["DBUS_SESSION_BUS_ADDRESS", "XDG_RUNTIME_DIR"]']
      : []),
    "",
  ].join("\n");
  const check = spawnSync(
    bun,
    [
      "--no-env-file",
      "-e",
      `
 const {old,block,script}=JSON.parse(await Bun.stdin.text());
 const prior=Bun.TOML.parse(old).mcp_servers?.jera_control;
 if(prior!==undefined) {
 if(prior.enabled===false || prior.url || !/(^|[\\\\/])bun(\\.exe)?$/.test(prior.command??"") ||
 JSON.stringify(prior.args)!==JSON.stringify(["--no-env-file",script,"--serve"])) process.exit(2);
 process.exit(3);
 }
 if(Bun.TOML.parse(old+block).mcp_servers?.jera_control?.args?.[1]!==script)process.exit(2);
 `,
    ],
    {
      input: JSON.stringify({ old, block, script }),
      cwd: homedir(),
      stdio: ["pipe", "ignore", "ignore"],
    },
  );
  if (check.status === 3) return null;
  if (check.status !== 0)
    fail(
      "Revise config.toml ou o servidor jera_control já configurado. Arquivo preservado.",
    );
  return old + block;
}
export function registerPlan(bun: string, folder: string, script: string) {
  safePath(folder, true);
  const file = join(folder, "config.toml");
  safePath(file);
  const read = () => (existsSync(file) ? readFileSync(file, "utf8") : "");
  const old = read(),
    next = configPlan(bun, old, script);
  return () => {
    if (next === null) return;
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    safePath(folder, true);
    safePath(file);
    if (read() !== old) fail("config.toml mudou. Refaça o setup.");
    const tmp = file + "." + randomUUID();
    try {
      writeFileSync(tmp, next, { flag: "wx", mode: 0o600 });
      renameSync(tmp, file);
    } finally {
      rmSync(tmp, { force: true });
    }
  };
}
export function planControl(address: string) {
  const url = endpoint(address);
  const home = homedir(),
    root = join(home, ".jera-control"),
    script = join(root, "codex.mjs");
  const runtime = spawnSync(
    "bun",
    ["--no-env-file", "-e", "process.stdout.write(process.execPath)"],
    { encoding: "utf8", cwd: home },
  );
  if (runtime.status !== 0 || !runtime.stdout)
    fail("Instale o Bun para conectar o Jera Control.");
  const bun = runtime.stdout;
  const register = registerPlan(
    bun,
    resolve(process.env.CODEX_HOME || join(home, ".codex")),
    script,
  );
  safePath(root, true);
  safePath(script);
  safePath(join(root, "codex.url"));
  if (existsSync(script)) verifyConnector(readFileSync(script));
  return async () => {
    await controlUrl(url);
    safePath(script);
    const dir = mkdtempSync(join(tmpdir(), "jera-control-"));
    try {
      const installer = join(dir, "installer.mjs");
      let bytes: Uint8Array;
      if (existsSync(script)) bytes = readFileSync(script);
      else {
        try {
          const res = await fetch(url + "/installer.mjs", {
            redirect: "error",
            signal: AbortSignal.timeout(15000),
          });
          if (!res.ok) throw Error();
          bytes = new Uint8Array(await res.arrayBuffer());
        } catch {
          return fail(
            "Falha ao obter o conector. Confira a Tailnet e a URL do MCP.",
          );
        }
      }
      verifyConnector(bytes);
      writeFileSync(installer, bytes, { flag: "wx", mode: 0o600 });
      const run = (args: string[]) =>
        spawnSync(bun, ["--no-env-file", ...args], {
          cwd: home,
          encoding: "utf8",
          timeout: 60000,
        });
      const prepared =
        existsSync(script) && existsSync(join(root, "codex.url"))
          ? run([script, "--update"])
          : run([installer, "--prepare", "codex", url]);
      if (prepared.status !== 0) {
        if (prepared.stderr?.includes("JERA_HTTP_401"))
          fail(
            "Chave recusada. Confira validade e revogação no painel. Renove pelo prompt oculto do conector.",
          );
        if (prepared.stderr?.includes("JERA_HTTP_403"))
          fail("Confira seu papel e se a conta do Jera Control está ativa.");
        if (!prepared.stderr?.includes("Chave ausente"))
          fail(
            "Falha ao conectar o MCP. Confira a rede, o cofre, a validade da chave e personalizações locais.",
          );
        if (!interactive())
          fail(
            "Chave pessoal ausente. Repita jera setup --mcp em um terminal interativo.",
          );
        verifyConnector(readFileSync(script));
        if (
          spawnSync(bun, ["--no-env-file", script], {
            cwd: home,
            stdio: "inherit",
          }).status !== 0
        )
          fail("Cadastro da chave cancelado ou recusado.");
      }
      verifyConnector(readFileSync(script));
      if (run([script, "--test"]).status !== 0)
        fail(
          "O conector não confirmou as quatro skills. Revise Integrações → MCP.",
        );
      register();
      console.log(
        "Jera Control · conexão e quatro skills verificadas. Reinicie o Codex se necessário.",
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
}
