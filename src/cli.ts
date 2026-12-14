#!/usr/bin/env node
import { parseArgs } from "node:util";
import { resolve, basename } from "node:path";
import { existsSync } from "node:fs";
import { version } from "../package.json";
import { GitHubAuthenticator } from "./brand/auth";
import { defaultIo } from "./brand/io";
import { runCli } from "./brand/cli";
import { CliError, safeErrorMessage } from "./brand/errors";
import { fail, id, remote, local, type Source } from "./catalog";
import { inventory, backups } from "./install";
import { discover, initialAgents, targets, type Target } from "./agents";
import { multiPlan, latestBatch } from "./batch";
import { countLabel, interactive, select, type Choice } from "./ui";
import { controlUrl, endpoint, planControl } from "./control";
const help =
  "JeraSoft Developer CLI " +
  version +
  "\n" +
  [
    "jera                                      Abrir menu",
    "jera setup                                Escolher skills, Brand e Jera Control",
    "jera agents                               Listar agentes, detecção e pastas",
    "jera setup --profile essencial,frontend    Instalar perfis",
    "jera skills catalog                        Ver catálogo e perfis",
    "jera skills install NOME ...               Instalar por nome",
    "jera skills update                         Atualizar as gerenciadas",
    "jera skills list | audit                   Verificar instalações locais",
    "jera skills backups | restore              Listar ou desfazer o último lote",
    "jera auth login | status | logout          Sessão compartilhada com Brand",
    "jera brand [--help]                        Assistente oficial de marca",
    "jera doctor                                Diagnóstico local",
    "",
    "Opções de skills e setup",
    "  --brand          Inicializar Brand no projeto atual",
    "  --mcp            Conectar Jera Control ao Codex do usuário (Bun)",
    "  --mcp-url URL    Endereço de Integrações → MCP, sem chave",
    "  --catalog DIR    Catálogo local confiável em vez do GitHub",
    "  -a, --agent ID   Repetível ou separado por vírgula (padrão: detectados)",
    "  --root DIR       Usar apenas esta pasta, sem seleção de agentes",
    "  --dry-run        Simular instalação sem alterar o destino",
    "  --yes            Aplicar sem confirmação interativa",
    "  --project        Usar diretórios de projeto de cada agente",
    "  --demo-dir DIR   Simular os destinos reais sob DIR",
  ].join("\n");
const auth = new GitHubAuthenticator(defaultIo);
const say = console.log;
const pick = async (
  title: string,
  description: string,
  items: Choice[],
  multi = false,
) =>
  select({
    title,
    description,
    items,
    multi,
    submit: multi ? "Enter para revisar" : "",
  });
async function confirm(title: string, description: string) {
  return (
    (
      await pick(title, description, [
        { id: "no", label: "Voltar sem alterar" },
        { id: "yes", label: "Confirmar alterações" },
      ])
    )[0] === "yes"
  );
}
const profiles = (src: Source) =>
  [...new Set(src.manifest.skills.flatMap((e) => e.profiles))].sort();
const titles: Record<string, string> = {
  essencial: "Essencial",
  frontend: "Frontend e React",
  design: "Design de interfaces",
  animacao: "Animação com GSAP",
  terminal: "Desenvolvimento de TUI",
  completo: "Todos os perfis",
};
async function main() {
  const args = process.argv.slice(2);
  if (args[0] === "brand") return runCli(args.slice(1));
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: {
        brand: { type: "boolean" },
        mcp: { type: "boolean" },
        "mcp-url": { type: "string" },
        catalog: { type: "string" },
        root: { type: "string" },
        agent: { type: "string", short: "a", multiple: true },
        "demo-dir": { type: "string" },
        project: { type: "boolean" },
        profile: { type: "string" },
        "dry-run": { type: "boolean" },
        yes: { type: "boolean", short: "y" },
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "v" },
      },
    });
  } catch {
    fail("Opção inválida. Consulte jera --help.");
  }
  const { values: v, positionals: parts } = parsed;
  if (v.version) {
    say(version);
    return 0;
  }
  if (v.help || (!parts.length && !interactive())) {
    say(help);
    return 0;
  }

  if ((v.brand || v.mcp || v["mcp-url"] !== undefined) && parts[0] !== "setup")
    fail("Use --brand e --mcp com setup.");
  if (v["mcp-url"] !== undefined && (!v.mcp || !v["mcp-url"].trim()))
    fail("--mcp-url exige --mcp e uma URL.");
  if (v["demo-dir"] !== undefined && !v["demo-dir"].trim())
    fail("Indique o diretório da demonstração.");
  if (v.root && (v.project || v.agent || v["demo-dir"]))
    fail("--root não pode ser combinado com agentes, projeto ou demonstração.");
  const agents = await discover({ project: v.project, demo: v["demo-dir"] });
  const available = agents.filter((a) => a.root);
  const detected = available.filter((a) => a.detected);
  const scope =
    (v["demo-dir"] ? "Demo · " : "") + (v.project ? "Projeto" : "Global");
  const explicit = v.agent?.flatMap((x) => x.split(",").map((y) => y.trim()));
  let ids = explicit ? [...new Set(explicit)] : initialAgents(agents);
  if (explicit) targets(agents, ids);
  const destinations = (): Target[] =>
    v.root
      ? [{ root: resolve(v.root), label: "Pasta personalizada" }]
      : targets(agents, ids);
  const summary = () =>
    v.root ? resolve(v.root) : scope + " · " + countLabel(ids.length, "agente");
  async function choose() {
    const chosen = await select({
      title: "Agentes e harnesses",
      description:
        scope +
        "  /  " +
        countLabel(detected.length, "detectado") +
        " · " +
        countLabel(available.length, "disponível", "disponíveis"),
      multi: true,
      checked: ids,
      submit: "Enter para continuar",
      items: available.map((a) => ({
        id: a.id,
        label: a.name,
        hint: a.detected ? "Detectado" : a.id,
        detail: a.id + "  →  " + a.root,
      })),
    });
    if (!chosen.length) return false;
    targets(agents, chosen);
    ids = chosen;
    return true;
  }

  const origin = v.catalog ? "Catálogo local" : "GitHub · privado";
  const home = !parts.length;
  if (home && (v.yes || v.profile || v["dry-run"]))
    fail("Indique o comando setup.");
  let cached: Source | undefined;
  async function catalog() {
    if (cached) return cached;
    if (v.catalog) return (cached = local(resolve(v.catalog)));
    const session = interactive()
      ? await auth.resolveToken()
      : await auth.resolveTokenSilently();
    if (!session) fail("Execute jera auth login ou forneça GH_TOKEN no CI.");
    return (cached = await remote(session.token));
  }
  async function command(cmd: string, names: string[] = []): Promise<number> {
    if (cmd === "brand") return runCli([]);
    if (cmd === "auth login") {
      if (!interactive() && !process.env.GH_TOKEN)
        fail("Abra um terminal interativo para autenticar.");
      const session = await auth.resolveToken();
      say("Credencial disponível · " + session.source);
      return 0;
    }
    if (cmd === "auth logout") {
      await auth.logout();
      cached = undefined;
      say("Sessão local removida. GH_TOKEN externo permanece inalterado.");
      return 0;
    }
    if (cmd === "auth status") {
      const token = await auth.resolveTokenSilently();
      say(
        token ? "Credencial disponível · " + token.source : "Sem sessão local.",
      );
      return token ? 0 : 1;
    }

    if (cmd === "agents") {
      say(
        scope +
          " · " +
          countLabel(detected.length, "detectado") +
          " · " +
          countLabel(available.length, "disponível", "disponíveis"),
      );
      for (const a of agents)
        say(
          [
            ids.includes(a.id) ? "✓" : "○",
            a.name,
            "(" + a.id + ")",
            a.detected ? "detectado" : "",
            a.root ?? "apenas projeto",
          ].join(" "),
        );
      return 0;
    }
    if (cmd === "doctor") {
      say(
        [
          "Jera CLI " + version,
          process.platform + " / " + process.arch,
          process.versions.bun
            ? "Bun " + process.versions.bun
            : "Node " + process.version,
          origin,
          summary(),
          existsSync(".jerasoft/brand.lock.json")
            ? "Lock da marca presente"
            : "Projeto sem lock de marca",
        ].join("\n"),
      );
      for (const d of destinations())
        say(
          d.label +
            " → " +
            d.root +
            " · " +
            inventory(d.root).length +
            " skills · " +
            backups(d.root).length +
            " backups",
        );
      return 0;
    }
    if (cmd === "skills list" || cmd === "skills audit") {
      const all = destinations().flatMap((d) =>
        inventory(d.root).map((r) => ({ ...r, ...d })),
      );
      if (home && all.length)
        await pick(
          "Skills locais",
          summary(),
          all.map((r, i) => ({
            id: String(i),
            label: r.name + " · " + r.label,
            hint: r.status,
            detail: r.root,
          })),
        );
      else {
        for (const r of all)
          say(r.status.padEnd(13) + r.name + " · " + r.label + " → " + r.root);
        say(countLabel(all.length, "instalação", "instalações"));
      }
      return cmd === "skills audit" &&
        all.some((r) => !["íntegra", "externa"].includes(r.status))
        ? 1
        : 0;
    }
    if (cmd === "skills backups") {
      for (const d of destinations())
        say(
          d.label +
            " → " +
            d.root +
            "\n" +
            (backups(d.root).join("\n") || "Nenhum backup."),
        );
      return 0;
    }
    if (cmd === "skills restore") {
      const batch = latestBatch(destinations());
      say("Desfazer " + batch.latest);
      for (const d of batch.changed) say(d.label + " → " + d.root);
      if (
        !v["dry-run"] &&
        (v.yes ||
          (await confirm(
            "Desfazer último lote?",
            batch.changed.map((d) => d.label).join(" · "),
          )))
      )
        say("Lote desfeito. Backup: " + batch.apply());
      return 0;
    }

    if (
      !["setup", "skills install", "skills update", "skills catalog"].includes(
        cmd,
      )
    )
      fail("Comando inválido. Consulte jera --help.");
    let brand = !!v.brand,
      mcp = !!v.mcp;
    let skills = cmd !== "setup" || !!v.profile;
    if (cmd === "setup" && !skills && !brand && !mcp) {
      if (!interactive()) fail("Selecione --profile, --brand ou --mcp.");
      const components = await select({
        title: "O que configurar?",
        description: "Espaço alterna as opções · Enter continua",
        multi: true,
        checked: ["skills"],
        submit: "Enter para continuar",
        items: [
          {
            id: "skills",
            label: "Skills de desenvolvimento",
            hint: "Perfis",
            detail: "Escolha os perfis e os agentes de destino.",
          },
          {
            id: "brand",
            label: "Brand JeraSoft",
            hint: "Projeto atual",
            detail: "Contrato, tokens e instruções no diretório atual.",
          },
          {
            id: "mcp",
            label: "Jera Control MCP",
            hint: "Codex · usuário",
            detail: "Conector Bun, chave pessoal no cofre e quatro skills.",
          },
        ],
      });
      if (!components.length) return home ? -1 : 0;
      skills = components.includes("skills");
      brand = components.includes("brand");
      mcp = components.includes("mcp");
    }
    if (v["demo-dir"] && (brand || mcp) && !v["dry-run"])
      fail("Brand e MCP são reais. Saia da demonstração ou use --dry-run.");
    let batch: Awaited<ReturnType<typeof multiPlan>> | undefined;
    let location = "";
    if (skills) {
      const src = await catalog();
      const list = src.manifest.skills;
      if (cmd === "skills catalog") {
        say(
          "Catálogo " + src.manifest.version + " · " + profiles(src).join(", "),
        );
        for (const e of list)
          say(e.name + "  " + e.profiles.join(", ") + "  " + e.summary);
        return 0;
      }
      let selection = names;
      if (cmd === "setup") {
        selection = v.profile
          ? v.profile.split(",")
          : await pick(
              "Configurar ambiente",
              origin + "  /  " + summary(),
              profiles(src).map((p) => {
                const group = list.filter((e) => e.profiles.includes(p));
                return {
                  id: p,
                  label: titles[p] ?? p,
                  hint: countLabel(group.length, "skill"),
                  detail: group.map((e) => e.name).join("  ·  "),
                };
              }),
              true,
            );
      } else if (cmd === "skills install" && !names.length) {
        selection = await pick(
          "Selecionar skills",
          origin + "  /  " + summary(),
          list.map((e) => ({
            id: e.name,
            label: e.name,
            hint: e.profiles.filter((p) => p !== "completo").join(", "),
            detail: e.summary,
          })),
          true,
        );
      }
      if (!selection.length && cmd !== "skills update") return home ? -1 : 0;
      selection.forEach((s) => id.parse(s));

      if (
        !v.root &&
        !explicit &&
        interactive() &&
        !v.yes &&
        !v["dry-run"] &&
        !(await choose())
      )
        return home ? -1 : 0;
      const dirs = destinations();
      say(
        "Catálogo " +
          src.manifest.version +
          " · " +
          summary() +
          " · " +
          countLabel(dirs.length, "pasta"),
      );
      location = summary() + " · " + countLabel(dirs.length, "pasta");
      batch = await multiPlan(
        dirs,
        src,
        selection,
        cmd === "setup"
          ? "profiles"
          : cmd === "skills update"
            ? "update"
            : "names",
      );
      for (const d of dirs) {
        say(d.label + " → " + d.root);
        for (const r of batch.rows.filter((r) => r.root === d.root))
          say("  " + r.action.padEnd(12) + r.name);
      }
    }
    const rows = batch?.rows ?? [];
    if (rows.some((r) => r.action === "conflito"))
      fail("Conflito local. Nenhuma alteração aplicada.");
    const pending = rows.filter((r) => r.action !== "atual");
    if (!pending.length && !brand && !mcp) {
      say(
        rows.length
          ? "Tudo atualizado."
          : "Nenhuma skill gerenciada nesses destinos.",
      );
      return 0;
    }
    const extras: Choice[] = [];
    if (brand) {
      say("Brand · projeto atual → " + process.cwd());
      const code = await runCli(["init", "--dry-run"]);
      if (code) return code;
      extras.push({
        id: "brand",
        label: "Brand JeraSoft",
        hint: "Projeto atual",
        detail: process.cwd(),
      });
    }
    let address = "";
    if (mcp) {
      address = v["dry-run"]
        ? v["mcp-url"]
          ? endpoint(v["mcp-url"])
          : ""
        : await controlUrl(v["mcp-url"]);
      say(
        "Jera Control MCP · Codex do usuário · conector Bun e quatro skills " +
          address,
      );
      extras.push({
        id: "mcp",
        label: "Jera Control MCP",
        hint: "Codex · usuário",
        detail: address,
      });
    }
    if (extras.length)
      say("Etapas independentes. O backup de skills cobre apenas os perfis.");
    if (v["dry-run"]) {
      say("Simulação. Nenhuma alteração aplicada.");
      return 0;
    }
    if (!v.yes) {
      if (!interactive())
        fail("Use --dry-run para simular ou --yes para aplicar.");
      const choice = await pick(
        "Revisar " +
          countLabel(pending.length + extras.length, "alteração", "alterações"),
        location || "Integrações",
        [
          { id: "no", label: "Cancelar" },
          {
            id: "yes",
            label: extras.length
              ? "Aplicar seleção"
              : "Aplicar lote e criar backup",
            hint: "Confirmar",
          },
          ...extras,
          ...pending.map((r) => ({
            id: "row",
            label: r.name + " · " + r.label,
            hint: r.action,
            detail: r.root,
          })),
        ],
      );
      if (choice[0] !== "yes") return home ? -1 : 0;
    }
    const connect = mcp ? planControl(address) : undefined;
    if (brand) {
      const code = await runCli(["init"]);
      if (code) return code;
      say("Brand configurada no projeto.");
    }
    if (connect) await connect();
    if (batch && pending.length) say("Concluído · " + batch.apply());
    return 0;
  }
  if (!home) {
    const cmd = parts
      .slice(0, parts[0] === "skills" || parts[0] === "auth" ? 2 : 1)
      .join(" ");
    if (cmd !== "skills install" && parts.length > cmd.split(" ").length)
      fail("Argumentos inesperados.");
    if (v.profile && cmd !== "setup") fail("--profile exige setup.");
    if (
      v["dry-run"] &&
      !["setup", "skills restore", "skills install", "skills update"].includes(
        cmd,
      )
    )
      fail("Simulação indisponível para esta operação.");
    return command(cmd, parts.slice(2));
  }
  while (!process.exitCode) {
    const [cmd] = await pick(
      "Ambiente de desenvolvimento",
      origin + "  ·  " + summary() + "  ·  " + basename(process.cwd()),
      [
        {
          id: "setup",
          label: "Configurar ambiente",
          hint: "Assistente",
          detail:
            "Escolha skills, Brand e Jera Control. Revise antes de aplicar.",
        },
        ...(!v.root
          ? [
              {
                id: "choose",
                label: "Agentes e harnesses",
                hint: countLabel(ids.length, "marcado"),
                detail:
                  "Espaço para marcar ou desmarcar. Pastas compartilhadas são agrupadas.",
              },
            ]
          : []),
        {
          id: "skills install",
          label: "Escolher skills",
          hint: "Catálogo",
          detail: "Pesquise e combine skills individuais.",
        },
        {
          id: "skills audit",
          label: "Verificar skills locais",
          hint: "Integridade",
          detail: "Veja arquivos externos, alterações e instalações íntegras.",
        },
        {
          id: "skills update",
          label: "Atualizar gerenciadas",
          hint: "Sincronizar",
          detail: "Preserva arquivos modificados e cria um backup automático.",
        },
        {
          id: "skills restore",
          label: "Desfazer último lote",
          hint: "Backups",
          detail:
            "Restaure as versões anteriores se os arquivos continuam íntegros.",
        },
        {
          id: "brand",
          label: "Contrato de marca",
          hint: existsSync(".jerasoft/brand.lock.json")
            ? "Integrado"
            : "Abrir Brand",
          detail:
            "Inicialização, sincronização, auditoria, tokens e ativos do projeto.",
        },
        {
          id: "auth login",
          label: "Entrar com GitHub",
          hint: "Conta",
          detail: "Reutilize a sessão do Brand ou autorize pelo navegador.",
        },
        {
          id: "auth logout",
          label: "Encerrar sessão",
          hint: "Conta",
          detail:
            "Remove a credencial compartilhada com o Brand neste computador.",
        },
        {
          id: "doctor",
          label: "Diagnóstico",
          hint: "Sistema",
          detail: "Runtime, diretório e integração de marca.",
        },
        { id: "exit", label: "Sair", hint: "Q" },
      ],
    );
    if (!cmd || cmd === "exit" || process.exitCode) break;
    if (
      cmd === "auth logout" &&
      !(await confirm("Sair do GitHub?", "O Brand também usa esta sessão."))
    )
      continue;
    try {
      if (cmd === "choose") {
        await choose();
        continue;
      }
      if (cmd === "brand" && v["dry-run"])
        fail("Use jera brand init --dry-run para simular.");
      if ((await command(cmd)) === -1) continue;
      if (
        cmd === "skills audit" &&
        destinations().some((d) => inventory(d.root).length)
      )
        continue;
    } catch (e) {
      console.error(safeErrorMessage(e));
    }
    if (process.exitCode) break;
    say("\nPressione Enter para voltar ao menu.");
    await new Promise<void>((done) => {
      process.stdin.resume();
      process.stdin.once("data", () => {
        process.stdin.pause();
        done();
      });
    });
  }
  return Number(process.exitCode ?? 0);
}
try {
  process.exitCode = await main();
} catch (e) {
  console.error(safeErrorMessage(e));
  process.exitCode = e instanceof CliError ? e.exitCode : 1;
}
