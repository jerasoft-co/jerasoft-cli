import { fail, type Source } from "./catalog";
import { backups, nextBackupId, plan, restore } from "./install";
import type { Target } from "./agents";

export function runBatch(
  steps: { root: string; apply: (batch: string) => string | null }[],
) {
  const batch = nextBackupId(steps.map((step) => step.root));
  const done: string[] = [];
  try {
    for (const step of steps) if (step.apply(batch)) done.push(step.root);
  } catch (error) {
    const failed: string[] = [];
    for (const root of done.reverse()) {
      try {
        restore(root, batch);
      } catch {
        failed.push(root);
      }
    }
    if (failed.length)
      fail(
        "Falha ao desfazer o lote " +
          batch +
          ". Verifique " +
          failed.join(", "),
      );
    throw error;
  }
  return batch;
}

export async function multiPlan(
  destinations: Target[],
  source: Source,
  selection: string[],
  mode: "profiles" | "names" | "update",
) {
  // Download and validate each payload once, even when several directories need it.
  const loaded = new Map<string, Awaited<ReturnType<Source["load"]>>>();
  const shared: Source = {
    manifest: source.manifest,
    async load(e) {
      const files = loaded.get(e.name) ?? (await source.load(e));
      loaded.set(e.name, files);
      return files;
    },
  };
  const steps: (Target & Awaited<ReturnType<typeof plan>>)[] = [];
  for (const target of destinations) {
    const batch = await plan(target.root, shared, selection, mode);
    steps.push({ ...target, ...batch });
  }
  const rows = steps.flatMap((s) =>
    s.rows.map((r) => ({ ...r, root: s.root, label: s.label })),
  );
  return {
    rows,
    apply() {
      if (rows.some((r) => r.action === "conflito"))
        fail("Há conflitos. Nenhum destino alterado.");
      return runBatch(steps);
    },
  };
}

export function latestBatch(destinations: Target[]) {
  const history = destinations.map((d) => ({
    ...d,
    latest: backups(d.root)[0],
  }));
  const latest = history
    .map((d) => d.latest)
    .filter((n): n is string => !!n)
    .sort()
    .at(-1);
  if (!latest) fail("Nenhum backup disponível.");
  const changed = history.filter((d) => d.latest === latest);
  return {
    latest,
    changed,
    apply: () =>
      runBatch(
        changed.map((d) => ({
          root: d.root,
          apply: (batch: string) => restore(d.root, latest, batch),
        })),
      ),
  };
}
