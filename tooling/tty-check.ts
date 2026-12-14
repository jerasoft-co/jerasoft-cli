import { join, resolve } from "node:path";
import {
  mkdtempSync,
  rmSync,
  existsSync,
  mkdirSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
if (process.platform === "win32") throw Error("Teste de PTY requer Unix.");
const manifest = (await Bun.file(
  "../jerasoft-skills/release/manifest.json",
).json()) as { skills: { name: string; profiles: string[] }[] };
const expected = manifest.skills.filter((s) =>
  s.profiles.some((p) =>
    ["essencial", "frontend", "react", "animacao"].includes(p),
  ),
);
if (!expected.length) throw Error("Catálogo de teste vazio.");
const dir = mkdtempSync(join(tmpdir(), "jera-tty-"));
try {
  for (const runtime of ["bun", "node"]) {
    const home = join(dir, runtime);
    const root = join(home, ".agents", "skills");
    for (const name of [".claude", ".codex"])
      mkdirSync(join(home, name), { recursive: true });
    writeFileSync(
      join(home, "package.json"),
      JSON.stringify({ dependencies: { react: "*", next: "*", gsap: "*" } }),
    );
    let seen = "";
    const p = Bun.spawn(
      [
        runtime,
        resolve("dist/cli.js"),
        "--catalog",
        resolve("../jerasoft-skills/release"),
      ],
      {
        cwd: home,
        env: {
          PATH: process.env.PATH!,
          HOME: home,
          CLAUDE_CONFIG_DIR: join(home, ".claude"),
          CODEX_HOME: join(home, ".codex"),
          TERM: "xterm-256color",
        },
        terminal: {
          cols: 90,
          rows: 26,
          data(_, data) {
            seen += Buffer.from(data).toString();
          },
        },
      },
    );
    const terminal = p.terminal!;
    async function wait(str: string, key: string) {
      for (let i = 0; i < 100 && !seen.includes(str); i++) await Bun.sleep(40);
      if (!seen.includes(str))
        throw Error(runtime + " não exibiu " + str + " " + seen.slice(-300));
      seen = "";
      terminal.write(key);
    }
    try {
      await wait("Ambiente de desenvolvimento", "\r");
      await wait("React · Next.js · GSAP", "a");
      await wait("✓  Jera Control MCP", "a");
      await wait("0 selecionados", "/brand");
      await wait("Buscar › brand", " \x1b");
      await wait("1 selecionado   ·   1/8", "/mcp");
      await wait("Buscar › mcp", " \r");
      await wait("URL de Integrações", "https://example.invalid/api/v2/mcp\r");
      await wait("Revisar 2 alterações", "\r");
      await wait("Ambiente de desenvolvimento", "\r");
      if (
        [".jerasoft", ".jera-control", "AGENTS.md", ".codex/config.toml"].some(
          (file) => existsSync(join(home, file)),
        )
      )
        throw Error("Cancelamento gravou dados.");
      await wait("✓  Animação", "/brand");
      await wait("Buscar › brand", " \r");
      await wait("✓  Codex", "/claude-code");
      await wait("✓  Claude Code", " ");
      await wait("○  Claude Code", "\r");
      await wait("Revisar " + expected.length + " alterações", "\x1b[B");
      await wait("Aplicar lote", "\r");
      await wait("Pressione Enter", "\r");
      await wait("Ambiente de desenvolvimento", "q");
      const result = await Promise.race([
        p.exited,
        Bun.sleep(2000).then(() => -1),
      ]);
      if (
        result !== 0 ||
        expected.some((s) => !existsSync(join(root, s.name, "SKILL.md"))) ||
        existsSync(join(home, ".claude", "skills"))
      )
        throw Error("Falha no ciclo da TUI em " + runtime + " " + result);
      console.log(
        runtime +
          " · menu, busca, pré-seleção, exclusão de Claude, instalação em Codex, saída OK",
      );
    } finally {
      p.kill();
      terminal.close();
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
