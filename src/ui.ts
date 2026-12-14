import { emitKeypressEvents, type Key } from "node:readline";
import { fail } from "./catalog";
export function countLabel(
  n: number,
  singular: string,
  plural = singular + "s",
) {
  return n + " " + (n === 1 ? singular : plural);
}
export type Choice = {
  id: string;
  label: string;
  hint?: string;
  detail?: string;
};
export type Menu = {
  title: string;
  description: string;
  items: Choice[];
  multi?: boolean;
  checked?: string[];
  submit?: string;
};
const clean = (s: string) => s.replace(/\p{C}/gu, " ");
const fit = (s: string, n: number) => {
  s = clean(s);
  return s.length > n ? s.slice(0, n - 1) + "…" : s.padEnd(n);
};
const color = (code: string, s: string) =>
  process.env.NO_COLOR !== undefined ? s : "\x1b[" + code + "m" + s + "\x1b[0m";
const accent = (s: string) => color("1;38;5;80", s);
const soft = (s: string) => color("38;5;246", s);
export const interactive = () =>
  !!(process.stdin.isTTY && process.stdout.isTTY);
export function frame(
  menu: Menu,
  items: Choice[],
  cursor: number,
  picked: Set<string>,
  query: string,
  width: number,
  height: number,
) {
  const w = Math.max(30, Math.min(width - 3, 100)),
    h = Math.max(1, height - 11);
  const hintW = w >= 65 ? Math.min(28, Math.floor(w / 3)) : 0;
  const lines = [
    accent(" JERA ") +
      soft(" / ") +
      color("1", " Developer CLI") +
      soft(fit("  ·  " + process.platform + " " + process.arch, w - 23)),
    soft("─".repeat(w)),
    " " + color("1", fit(menu.title, w - 1)),
    " " + soft(fit(menu.description, w - 1)),
    "",
  ];
  const start = Math.max(
    0,
    Math.min(cursor - Math.floor(h / 2), items.length - h),
  );
  for (const [i, item] of items.slice(start, start + h).entries()) {
    const active = i + start === cursor;
    const marker =
      (active ? " › " : "   ") +
      (menu.multi ? (picked.has(item.id) ? "✓  " : "○  ") : "");
    const line =
      marker +
      fit(item.label, w - marker.length - hintW) +
      fit(item.hint ?? "", hintW || 1).slice(0, hintW);
    lines.push(active ? color("1;38;5;16;48;5;80", line) : line);
  }
  if (!items.length) lines.push(" Nenhum resultado");
  const detail = items[cursor]?.detail ?? "";
  lines.push(
    "",
    " " + accent(fit(detail, w - 1)),
    soft("─".repeat(w)),
    " " +
      fit(
        query
          ? "Buscar › " + query
          : (menu.multi
              ? countLabel(picked.size, "selecionado") + "   ·   "
              : "") +
              (items.length ? cursor + 1 : 0) +
              "/" +
              items.length +
              "   " +
              (menu.submit ?? ""),
        w - 1,
      ),
    soft(
      " " +
        fit(
          "↑↓ mover  " +
            (menu.multi ? "Espaço marcar  " : "") +
            (menu.checked
              ? "a todos  ↵ seguir  / buscar  Esc voltar"
              : "↵ abrir  / buscar  Esc voltar"),
          w - 1,
        ),
    ),
  );
  return lines.map((s) => " " + s).join("\n");
}
export async function select(menu: Menu): Promise<string[]> {
  if (!interactive())
    fail("Use um terminal interativo ou informe um comando e --yes.");
  const input = process.stdin,
    out = process.stdout;
  const picked = new Set<string>(menu.checked);
  let cursor = 0,
    query = "",
    search = false;
  let items = menu.items;
  const draw = () => {
    out.write(
      "\x1b[H\x1b[2J" +
        frame(
          menu,
          items,
          cursor,
          picked,
          search ? query || " " : "",
          out.columns || 80,
          out.rows || 24,
        ),
    );
  };
  emitKeypressEvents(input);
  input.setRawMode(true);
  input.resume();
  out.write("\x1b[?1049h\x1b[?25l");
  try {
    return await new Promise<string[]>((resolve) => {
      function close(ids: string[]) {
        input.off("keypress", key);
        out.off("resize", draw);
        resolve(ids);
      }
      function key(s: string, k: Key) {
        const n = k.name;
        if (k.ctrl && n === "c") {
          process.exitCode = 130;
          return close([]);
        }
        if (n === "escape" && search) {
          search = false;
          query = "";
          items = menu.items;
          cursor = 0;
        } else if (n === "escape" || (!search && s === "q")) return close([]);
        else if (n === "up" || (!search && s === "k"))
          cursor = (cursor + items.length - 1) % Math.max(1, items.length);
        else if (n === "down" || (!search && s === "j"))
          cursor = (cursor + 1) % Math.max(1, items.length);
        else if (n === "return" || n === "enter") {
          const selected = items[cursor];
          if (menu.multi && picked.size) return close([...picked]);
          if (menu.checked) return;
          if (selected) return close([selected.id]);
        } else if (!search && s === "/") search = true;
        else if (search && !(menu.checked && n === "space")) {
          if (n === "backspace") query = query.slice(0, -1);
          else if (s && s.length === 1 && !k.ctrl) query += s;
          items = menu.items.filter((i) =>
            (i.label + " " + i.id + " " + (i.hint ?? ""))
              .toLowerCase()
              .includes(query.toLowerCase()),
          );
          cursor = 0;
        } else if (menu.checked && s === "a") {
          if (picked.size === menu.items.length) picked.clear();
          else menu.items.forEach((i) => picked.add(i.id));
        } else if (n === "space" && menu.multi) {
          const item = items[cursor];
          if (item) {
            if (picked.has(item.id)) picked.delete(item.id);
            else picked.add(item.id);
          }
        }
        draw();
      }
      input.on("keypress", key);
      out.on("resize", draw);
      draw();
    });
  } finally {
    out.write("\x1b[?25h\x1b[?1049l");
    input.setRawMode(false);
    input.pause();
  }
}
