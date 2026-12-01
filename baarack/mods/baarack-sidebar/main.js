// A sidebar drawn like the herdr TUI: monospace, lowercase headers, status
// glyphs, two-line rows (name, then branch or program), worktrees nested with └─.
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, panes, agents, run, openOverlay, exec, theme, setAgentOrder, checking, props, home, window } from "herdr";

const ROW = 19;
// The TUI's "symbols" glyphs; working spins.
const SPIN = ["◐", "◓", "◑", "◒"];
const GLYPH = { blocked: "×", done: "✓", idle: "○" };
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();
const stop = (_e, cx) => cx.stop_propagation();
// A space's agents by terminal address (t14), as in the agents list.
const addresses = (id) => { const l = agents().filter((a) => a.space === id).map((a) => a.address); return l.length ? ` · ${l.join(" ")}` : ""; };
// The agents section's groups, in order. Anything else (no status yet) counts as idle.
const GROUPS = [
  // Blocked: the agent is waiting for an answer from you. A finished one (done) is idle.
  { label: "needs attention", has: (s) => s === "blocked", tone: (t) => t.blocked },
  { label: "working", has: (s) => s === "working", tone: (t) => t.working },
  { label: "idle", has: (s) => s !== "blocked" && s !== "working", tone: (t) => t.dim },
];

// Each refresh, one cheap shell run: your own processes (ps) and listening ports (lsof).
// Usage is credited to the space whose folder holds the process's working folder, so a
// detached server still counts. Working folders, the expensive part, are looked up only
// for processes not seen before (see measure).
const USAGE = 'ps -U "$(id -u)" -o pid=,%cpu=,rss=,args=; echo ---; lsof -nP -iTCP -sTCP:LISTEN -Fpn 2>/dev/null';
// What every agent's folder has anyway: the agent, its shells, its MCP servers and small
// helpers. A space with only these is idle and shows nothing.
const RESTING = /^(claude|codex|-?zsh|-?bash|sh|fish|caffeinate|sleep|login|tmux|less|tail|cat)$/;
function resting(args) {
  if (RESTING.test(args.split(/\s+/)[0].split("/").pop())) return true;
  // MCP servers, however they're launched (npx, npm exec, node, uvx, python).
  return /\bmcp\b|mcp-server|-mcp\b|server-mcp|\bnpm exec\b/i.test(args) && !/gradle|bootRun|vite|next|webpack/i.test(args);
}
// Warning thresholds, for what's running beyond the resting processes.
const WARN = { rss: 1024 * 1024, cpu: 50 }, HIGH = { rss: 2 * 1024 * 1024, cpu: 150 };
// Polling stops while the window isn't on screen (minimized, hidden, covered, another
// desktop, display asleep); render catches up as soon as it's back.
const onScreen = () => window()?.visible !== false;
const EVERY = { usage: 10000, git: 20000 };
const size = (kb) => kb >= 1024 * 1024 ? `${(kb / 1024 / 1024).toFixed(1)}G` : `${Math.round(kb / 1024)}M`;

// lsof -F output: a "p<pid>" line, then that process's "n<name>" lines.
function byPid(text, each) {
  let pid = null;
  for (const l of text.split("\n")) {
    if (l[0] === "p") pid = l.slice(1);
    else if (l[0] === "n" && pid) each(pid, l.slice(1));
  }
}

function parseUsage(text) {
  const [stats = "", listens = ""] = text.split("\n---\n");
  const stat = {}, ports = {};
  for (const l of stats.split("\n")) {
    const m = /^\s*(\d+)\s+([\d.]+)\s+(\d+)\s+(.*)$/.exec(l);
    if (m) stat[m[1]] = { cpu: Number(m[2]) || 0, rss: Number(m[3]) || 0, args: m[4], resting: resting(m[4]) };
  }
  byPid(listens, (pid, name) => {
    const port = Number(name.slice(name.lastIndexOf(":") + 1));
    // 49152 and up is the system's temporary range: agents' own helper sockets, not servers.
    if (port && port < 49152) (ports[pid] ??= new Set()).add(port);
  });
  return { stat, ports };
}

// Working folders of these processes, one lsof for all of them.
async function folders(pids) {
  if (!pids.length) return {};
  const r = await exec("lsof", ["-nP", "-a", "-d", "cwd", "-p", pids.join(","), "-Fpn"], { timeout: 8000 }).catch(() => null);
  const out = {};
  byPid(r?.stdout ?? "", (pid, dir) => { out[pid] = dir; });
  return out;
}

// macOS compresses memory under pressure, and ps's RSS leaves the compressed part out;
// footprint reports what Activity Monitor shows. Elsewhere, RSS stays.
async function footprints(pids) {
  if (!pids.length) return {};
  const r = await exec("footprint", pids.slice(0, 200).flatMap((p) => ["-p", p]), { timeout: 5000 }).catch(() => null);
  const out = {}, unit = { B: 1 / 1024, KB: 1, MB: 1024, GB: 1024 * 1024 };
  for (const m of (r?.stdout ?? "").matchAll(/\[(\d+)\]:.*?Footprint: ([\d.]+) (B|KB|MB|GB)/g)) out[m[1]] = Number(m[2]) * unit[m[3]];
  return out;
}

// A space's folder: its first terminal's live folder, else where it was made.
function place(s, ps) {
  const tabs = new Set(s.tabs.map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}
const gitKey = (s, ps) => `${s.machine ?? ""}|${place(s, ps)}`;
// A checkout's .git folder is its common Git folder; a worktree's isn't.
const isMain = (g) => Boolean(g) && g.top + "/.git" === g.common;

export default class BaarackSidebar extends View {
  // Two copies, one per layout block, so the column's divider resizes them:
  // props.section is "spaces" or "agents". Only spaces polls.
  init(p, cx) {
    this.section = (p ?? props())?.section === "agents" ? "agents" : "spaces";
    this.git = {}; // "machine|folder" -> { common, top } or null
    this.usage = {}; // space id -> { cpu, rss, ports: number[] }
    if (checking() || this.section === "agents") return;
    this.refresh(cx);
    cx.timer.every(EVERY.git, (cx) => { if (onScreen()) this.refresh(cx); });
    this.measure(cx);
    cx.timer.every(EVERY.usage, (cx) => { if (onScreen()) this.measure(cx); });
  }

  // Back on screen after a pause: refresh whatever went stale meanwhile, once.
  catchUp(cx) {
    if (checking() || this.section === "agents" || !onScreen()) return;
    const now = Date.now(), stale = (k, at) => now - (at ?? 0) > EVERY[k] + 1000;
    if (stale("git", this.gitAt)) this.refresh(cx);
    if (stale("usage", this.usageAt)) this.measure(cx);
  }

  measure(cx) {
    this.usageAt = Date.now();
    cx.spawn(async (cx) => {
      let r;
      try { r = await exec("sh", ["-c", USAGE], { timeout: 8000 }); } catch { return; }
      const { stat, ports } = parseUsage(r.stdout);
      // A process could count if it isn't an agent's own helper, or if it serves a port.
      // Its folder is remembered by pid and command line, so after the first refresh
      // only new processes are looked up; processes that ended are forgotten.
      const cache = (this.folderOf ??= new Map()), key = (pid) => `${pid} ${stat[pid].args}`;
      const candidates = Object.keys(stat).filter((pid) => !stat[pid].resting || ports[pid]);
      const unknown = candidates.filter((pid) => !cache.has(key(pid))).slice(0, 500);
      const found = await folders(unknown);
      for (const pid of unknown) cache.set(key(pid), found[pid] ?? null);
      const live = new Set(Object.keys(stat).map(key));
      for (const k of cache.keys()) if (!live.has(k)) cache.delete(k);
      // Each local space's Git top level (else its folder), longest first so a folder
      // nested inside another space's goes to the nested one.
      const ps = panes();
      const roots = spaces().filter((s) => !s.machine)
        .map((s) => ({ id: s.id, dir: this.git[gitKey(s, ps)]?.top ?? place(s, ps) }))
        .filter((x) => x.dir && x.dir !== home() && x.dir !== "/")
        .sort((a, b) => b.dir.length - a.dir.length);
      const counted = candidates.flatMap((pid) => {
        const dir = cache.get(key(pid));
        const root = dir && roots.find((x) => dir === x.dir || dir.startsWith(x.dir + "/"));
        return root ? [[pid, root.id]] : [];
      });
      const real = await footprints(counted.map(([pid]) => pid));
      const usage = {};
      for (const [pid, id] of counted) {
        const u = (usage[id] ??= { cpu: 0, rss: 0, ports: new Set() });
        u.cpu += stat[pid].cpu;
        u.rss += real[pid] ?? stat[pid].rss;
        for (const port of ports[pid] ?? []) u.ports.add(port);
      }
      for (const u of Object.values(usage)) u.ports = [...u.ports].sort((a, b) => a - b);
      this.usage = usage;
      cx.notify();
    });
  }

  refresh(cx) {
    this.gitAt = Date.now();
    cx.spawn(async (cx) => {
      const ps = panes();
      for (const s of spaces()) {
        const dir = place(s, ps);
        if (!dir) continue;
        const key = gitKey(s, ps);
        try {
          const r = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir", "--show-toplevel"], { cwd: dir, on: s.machine, timeout: 5000 });
          const [common, top] = r.stdout.trim().split("\n");
          this.git[key] = r.code === 0 && common ? { common, top } : null;
        } catch { this.git[key] = null; }
      }
      cx.notify();
    });
  }

  // What's running beyond the agent itself: memory and CPU (yellow past WARN, red past
  // HIGH), and listening ports (click one to open it in the browser). Idle: nothing.
  usageTags(t, id) {
    const u = this.usage[id];
    // Too small to matter: under 100 MB, nearly no CPU, and no server.
    if (!u || (!u.ports.length && u.rss < 100 * 1024 && u.cpu < 5)) return [];
    const level = (v, k) => v >= HIGH[k] ? t.blocked : v >= WARN[k] ? t.working : t.dim;
    const tags = [div().flex_none().pl(6).text_color(level(u.rss, "rss")).child(size(u.rss))];
    if (u.cpu >= 5) tags.push(div().flex_none().pl(4).text_color(level(u.cpu, "cpu")).child(`${Math.round(u.cpu)}%`));
    for (const port of u.ports.slice(0, 3)) tags.push(div().id(`port-${id}-${port}`).flex_none().pl(6).text_color(t.ansi2)
      .hover((s) => s.text_color(t.foreground)).on_mouse_down("left", stop)
      .on_click((_e, cx) => { cx.stop_propagation(); cx.open_url(`http://localhost:${port}`); })
      .child(`:${port}`));
    if (u.ports.length > 3) tags.push(div().flex_none().pl(4).text_color(t.dim).child(`+${u.ports.length - 3}`));
    return tags;
  }

  glyph(t, status) {
    const box = div().w(14).flex_none();
    // Working spins natively (no timer).
    if (status === "working") return box.text_color(t.working).frames(SPIN, 120);
    // As in the TUI: a finished agent is green.
    return box.text_color(status === "done" ? t.ansi2 : t[status] ?? t.dim).child(GLYPH[status] ?? "·");
  }

  // Spaces in order, worktrees placed right after the checkout they belong to (the first
  // space of that checkout). A worktree whose checkout has no space stays in place.
  ordered() {
    const ps = panes();
    const list = spaces().map((s) => ({ s, g: this.git[gitKey(s, ps)] }));
    const mains = new Map();
    for (const x of list) if (isMain(x.g) && !mains.has(x.g.common)) mains.set(x.g.common, x);
    const parent = (x) => x.g && !isMain(x.g) ? mains.get(x.g.common) : undefined;
    return list.flatMap((x) => parent(x) ? [] : [
      { ...x, child: false },
      ...list.filter((y) => parent(y) === x).map((y) => ({ ...y, child: true })),
    ]);
  }

  spaceRow(t, { s, child }) {
    const sel = s.active;
    const base = h_flex().id(`sp-${s.id}`).px(6).items_center().on_mouse_down("left", stop)
      .on_click(() => run("space.select", { id: s.id }))
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu", kind: "popup", width: 200, height: 260, props: { tab: "space", target: { id: s.id } } }); })
      .when(sel, (el) => el.bg(t.raised)).hover((st) => st.bg(sel ? t.raised : t.hover));
    if (child) {
      return base.h(ROW).child(div().w(14).flex_none()).child(div().w(28).flex_none().text_color(t.dim).child("└─"))
        .child(this.glyph(t, s.status)).child(div().flex_shrink(1).min_w(0).truncate().text_color(sel ? t.foreground : t.muted).child(s.branch || s.name))
        .child(div().pl(1).flex_none().text_color(t.dim).child(addresses(s.id))).child(div().flex_1())
        .children(this.usageTags(t, s.id));
    }
    // The numbers go on the branch line; a space with no branch has one line, so they
    // go beside its name and the row never changes height.
    return base.child(v_flex().flex_1().min_w(0)
      .child(h_flex().h(ROW).items_center().min_w(0).child(this.glyph(t, s.status))
        .child(div().pl(1).flex_1().min_w(0).truncate().text_color(sel ? t.foreground : t.muted).child(s.name))
        .when(!s.branch, (el) => el.children(this.usageTags(t, s.id))))
      .when(Boolean(s.branch), (el) => el.child(h_flex().h(ROW).min_w(0).child(div().w(14).flex_none())
        .child(div().pl(1).flex_1().min_w(0).truncate().text_color(sel ? t.accent : t.dim).child(s.branch))
        .children(this.usageTags(t, s.id)))));
  }

  agentRow(t, a) {
    const title = clean(a.title);
    const show = title && title !== a.program.name && title.toLowerCase() !== a.program.key;
    return h_flex().id(`ag-${a.address}`).px(6).on_mouse_down("left", stop)
      .on_click(() => run("agent.focus", { terminal: a.address }))
      .when(a.focused, (el) => el.bg(t.raised)).hover((st) => st.bg(a.focused ? t.raised : t.hover))
      .child(v_flex().flex_1().min_w(0)
        .child(h_flex().h(ROW).items_center().min_w(0).child(this.glyph(t, a.status))
          .child(div().pl(1).flex_shrink_0().max_w(150).truncate().text_color(a.focused ? t.foreground : t.muted).child(a.space_name))
          .when(show, (el) => el.child(div().pl(1).flex_1().min_w(0).truncate().text_color(t.dim).child(` · ${title}`))))
        // Its program, then its terminal address (t14), as hc and the commands name it.
        .child(h_flex().h(ROW).min_w(0).child(div().w(14).flex_none())
          .child(div().pl(1).flex_shrink_0().truncate().text_color(t.dim).child(a.pane_name ?? a.program.key))
          .child(div().pl(1).flex_none().text_color(t.dim).child(` · ${a.address}`))));
  }

  render(cx) {
    this.catchUp(cx);
    const t = theme();
    const header = (left, right) => h_flex().h(ROW).px(10).justify_between().text_color(t.dim).child(left).when(Boolean(right), (el) => el.child(right));
    const link = (id, label, action) => div().id(id).on_mouse_down("left", stop).on_click(action).hover((s) => s.text_color(t.foreground)).child(label);
    const frame = v_flex().size_full().min_w(0).bg(t.background).text_size(13).pb(4).border_r(1).border_color(t.border);
    if (this.section === "agents") {
      // Grouped by what they need from you; in each, pinned first, then the most
      // recently active (seq: higher = changed more recently).
      const all = [...agents()].sort((x, y) => (y.pinned - x.pinned) || (y.seq - x.seq));
      const groups = GROUPS.map((g) => ({ ...g, list: all.filter((a) => g.has(a.status)) })).filter((g) => g.list.length);
      const list = groups.flatMap((g) => g.list);
      setAgentOrder(list.map((a) => a.address));
      return frame.pt(8)
        .child(header("agents", `${list.length}`))
        .child(div().h(ROW / 2))
        .child(v_flex().id("tui-agents").flex_1().min_h(0).overflow_y_scroll().children(groups.flatMap((g, i) => [
          h_flex().h(ROW).px(10).when(i > 0, (el) => el.mt(ROW / 2)).gap(6).text_size(11).text_color(t.dim)
            .child(div().text_color(g.tone(t)).child(g.label)).child(`${g.list.length}`),
          ...g.list.map((a) => this.agentRow(t, a)),
        ])))
        .child(h_flex().h(ROW).px(10).justify_end().text_color(t.dim)
          .child(link("tui-fold", "«", () => run("layout.toggle", { id: "sidebar" }))));
    }
    return frame.pt(30)
      .child(header("spaces"))
      .child(div().h(ROW / 2))
      .child(v_flex().id("tui-spaces").flex_1().min_h(0).overflow_y_scroll().children(this.ordered().map((x) => this.spaceRow(t, x))))
      .child(h_flex().h(ROW).px(10).justify_between().text_color(t.dim)
        .child(link("tui-new", "new", () => run("space.new")))
        .child(link("tui-menu", h_flex().gap(6).child(div().text_color(t.accent).child("●")).child("menu"), () => run("app.palette"))));
  }
}
