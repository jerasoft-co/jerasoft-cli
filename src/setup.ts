import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { Menu } from "./ui";

// Inspect only manifests in the current project and common workspace layouts.
// Never run scripts or follow symlinks during detection.
export function detectProject(root: string) {
  const deps = new Set<string>();
  const labels: string[] = [];
  let html = false,
    delphi = false;
  function inspect(dir: string) {
    try {
      if (!lstatSync(dir).isDirectory()) return;
      const files = readdirSync(dir);
      html ||= files.includes("index.html");
      delphi ||= files.some((f) => /\.(dproj|dpr)$/i.test(f));
      const file = join(dir, "package.json");
      const st = lstatSync(file, { throwIfNoEntry: false });
      if (!st?.isFile() || st.size > 1024 * 1024) return;
      const pkg = JSON.parse(readFileSync(file, "utf8"));
      for (const group of [
        pkg.dependencies,
        pkg.devDependencies,
        pkg.peerDependencies,
        pkg.optionalDependencies,
      ]) {
        if (group && typeof group === "object")
          for (const key of Object.keys(group)) deps.add(key);
      }
    } catch {
      /* Optional or malformed manifest. Manual selection remains available. */
    }
  }
  inspect(root);
  for (const name of ["frontend", "client", "web"]) inspect(join(root, name));
  for (const name of ["apps", "packages"]) {
    const dir = join(root, name);
    try {
      if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) continue;
      for (const child of readdirSync(dir, { withFileTypes: true })
        .filter(
          (d) =>
            d.isDirectory() &&
            !d.name.startsWith(".") &&
            d.name !== "node_modules",
        )
        .slice(0, 64))
        inspect(join(dir, child.name));
    } catch {
      continue;
    }
  }
  const react = ["react", "next", "react-native", "@gsap/react"].some((x) =>
    deps.has(x),
  );
  if (react) labels.push("React");
  for (const [dep, label] of Object.entries({
    next: "Next.js",
    "react-native": "React Native",
    vue: "Vue",
    svelte: "Svelte",
    astro: "Astro",
    "@angular/core": "Angular",
  }))
    if (deps.has(dep)) labels.push(label);
  const frontend =
    html ||
    [
      "react-dom",
      "next",
      "vue",
      "svelte",
      "astro",
      "@angular/core",
      "@gsap/react",
    ].some((x) => deps.has(x)) ||
    (react && !deps.has("react-native"));
  if (deps.has("gsap") || deps.has("@gsap/react")) labels.push("GSAP");
  if (html && !labels.some((label) => label !== "GSAP")) labels.push("HTML");
  if (delphi) labels.push("Delphi");
  const profiles = [
    "essencial",
    ...(frontend ? ["frontend"] : []),
    ...(react ? ["react"] : []),
    "animacao",
  ];
  return { labels, profiles };
}
const options = [
  {
    id: "essencial",
    label: "Essencial",
    detail: "Revisão, modelagem e decisões de projeto.",
  },
  {
    id: "frontend",
    label: "Frontend",
    detail: "Criação de interfaces e revisão de usabilidade.",
  },
  {
    id: "react",
    label: "React",
    detail: "Boas práticas e diagnóstico local do projeto.",
  },
  {
    id: "animacao",
    label: "Animação",
    hint: "GSAP",
    detail: "Pacote com as sete skills GSAP.",
  },
  {
    id: "planejamento",
    label: "Planejamento",
    detail: "Análise de melhorias e planos de implementação.",
  },
  { id: "design", label: "Design", detail: "Direção de arte sob demanda." },
];
export function setupMenu(
  project: ReturnType<typeof detectProject>,
  demo: boolean,
): Menu {
  const items = options.map((x) => ({
    ...x,
    hint: x.hint ?? (project.profiles.includes(x.id) ? "Sugerido" : ""),
  }));
  if (!demo)
    items.push(
      {
        id: "brand",
        label: "Brand JeraSoft",
        hint: "Projeto atual",
        detail: "Atualiza o contrato e os arquivos de marca no projeto atual.",
      },
      {
        id: "mcp",
        label: "Jera Control MCP",
        hint: "Codex · usuário",
        detail: "Conector Bun, chave pessoal no cofre e quatro skills.",
      },
    );
  return {
    title: "Configurar ambiente" + (demo ? " · Demo" : ""),
    description: project.labels.length
      ? "Tecnologias detectadas · " + project.labels.join(" · ")
      : "Sem tecnologias reconhecidas · ajuste a seleção",
    multi: true,
    checked: [...project.profiles, ...(demo ? [] : ["brand"])],
    submit: "Enter para continuar",
    items,
  };
}
