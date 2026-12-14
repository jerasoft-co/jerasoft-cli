import { detectAgents, getSupportedAgents, type AgentInfo } from "skills";
import { lstatSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { resolve, relative, isAbsolute, sep, join } from "node:path";
import { fail } from "./catalog";
import { defaultRoot, paths } from "./install";
export interface Agent {
  id: string;
  name: string;
  detected: boolean;
  root: string | null;
}
export interface Target {
  root: string;
  label: string;
}
export interface Scope {
  project?: boolean | undefined;
  demo?: string | undefined;
}

function directory(info: AgentInfo, scope: Scope) {
  const base = scope.project ? process.cwd() : homedir();
  const dir = scope.project ? info.projectSkillsDir : info.globalSkillsDir;
  if (!dir) return null;
  const path = resolve(base, dir);
  const rel = relative(base, path);
  const outside =
    !rel || isAbsolute(rel) || rel === ".." || rel.startsWith(".." + sep);
  if (scope.project && outside) fail("Destino de projeto inválido.");
  // Only accept an existing directory alias if it resolves to the shared skill root.
  const shared = scope.project ? resolve(".agents/skills") : defaultRoot();
  const alias = lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink();
  let physical = path;
  if (alias && path !== shared) {
    try {
      if (realpathSync(path) === realpathSync(shared)) physical = shared;
    } catch {
      /* paths() rejects untrusted or broken links before writing. */
    }
  }
  if (scope.demo) {
    const part = outside
      ? join("external", info.id, "skills")
      : relative(base, physical);
    return resolve(scope.demo, scope.project ? "project" : "home", part);
  }
  return physical;
}
export function describeAgents(
  supported: readonly AgentInfo[],
  found: readonly AgentInfo[],
  scope: Scope,
): Agent[] {
  const ids = new Set(found.map((a) => a.id));
  return supported
    .map((a) => ({
      id: a.id,
      name: a.name,
      detected: ids.has(a.id),
      root: directory(a, scope),
    }))
    .sort(
      (a, b) =>
        Number(b.detected) - Number(a.detected) || a.name.localeCompare(b.name),
    );
}
export async function discover(scope: Scope) {
  const found = await detectAgents();
  return describeAgents(getSupportedAgents(), found.agents, scope);
}
export function initialAgents(agents: Agent[]) {
  const ids = agents.filter((a) => a.root && a.detected).map((a) => a.id);
  if (!ids.length && agents.some((a) => a.id === "universal" && a.root))
    ids.push("universal");
  return ids;
}
export function targets(agents: Agent[], ids: string[]): Target[] {
  const groups = new Map<string, Target>();
  const selected = [...new Set(ids)];
  if (!selected.length) fail("Selecione pelo menos um agente.");
  for (const key of selected) {
    const agent = agents.find((a) => a.id === key);
    if (!agent) fail("Agente desconhecido. Consulte jera agents.");
    if (!agent.root) fail(agent.name + " só aceita instalação com --project.");
    const root = paths(agent.root).root;
    const directoryKey =
      process.platform === "win32" ? root.toLowerCase() : root;
    const prior = groups.get(directoryKey);
    if (prior) prior.label += ", " + agent.name;
    else groups.set(directoryKey, { root, label: agent.name });
  }
  return [...groups.values()];
}
