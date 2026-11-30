// A sidebar drawn like the herdr TUI: monospace, lowercase headers, status
// glyphs, two-line rows (name, then branch or program), worktrees nested with └─.
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, panes, agents, run, openOverlay, exec, theme, setAgentOrder, checking, props, hc, home, readTextFile, window } from "herdr";

const ROW = 19;
const SPIN = ["◐", "◓", "◑", "◒"];
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();
const stop = (_e, cx) => cx.stop_propagation();
// The agents section's groups, in order. Anything else (no status yet) counts as idle.
const GROUPS = [
  // Blocked: the agent is waiting for an answer from you. A finished one (done) is idle.
  { label: "needs attention", has: (s) => s === "blocked", tone: (t) => t.blocked },
  { label: "working", has: (s) => s === "working", tone: (t) => t.working },
  { label: "idle", has: (s) => s !== "blocked" && s !== "working", tone: (t) => t.dim },
];

// One shell run per refresh: every process's folder, every listening TCP port, and
// each process's CPU and memory. Usage is credited to the space whose folder holds
// the process's working folder, so a detached Gradle daemon or server still counts.
// Each refresh: your own processes (ps) and listening ports (lsof), both cheap. Working
// folders, the expensive part, are looked up only for processes that could count and
// haven't been seen before (see measure).
const USAGE = 'ps -U "$(id -u)" -o pid=,%cpu=,rss=,args=; echo ---; lsof -nP -iTCP -sTCP:LISTEN -Fpn 2>/dev/null';
// What every agent's folder has anyway: the agent, its shells, its MCP servers and small
// helpers. A space with only these is idle and shows nothing.
const RESTING = /^(claude|codex|zsh|-?zsh|bash|-?bash|sh|fish|caffeinate|sleep|login|tmux|less|tail|cat)$/;
function resting(args) {
  const words = args.split(/\s+/), exe = words[0].split("/").pop();
  if (RESTING.test(exe)) return true;
  // MCP servers, however they're launched (npx, npm exec, node, uvx, python).
  return /\bmcp\b|mcp-server|-mcp\b|server-mcp|\bnpm exec\b/i.test(args) && !/gradle|bootRun|vite|next|webpack/i.test(args);
}
// Warning thresholds, for what's running beyond the resting processes.
const WARN = { rss: 1024 * 1024, cpu: 50 }, HIGH = { rss: 2 * 1024 * 1024, cpu: 150 };
// macOS compresses memory under pressure, and ps's RSS leaves the compressed part out;
// footprint reports what Activity Monitor shows. Elsewhere, RSS stays.
async function footprints(pids) {
  if (!pids.length) return {};
  const r = await exec("footprint", pids.slice(0, 200).flatMap((p) => ["-p", p]), { timeout: 5000 }).catch(() => null);
  const out = {}, unit = { B: 1 / 1024, KB: 1, MB: 1024, GB: 1024 * 1024 };
  for (const m of (r?.stdout ?? "").matchAll(/\[(\d+)\]:.*?Footprint: ([\d.]+) (B|KB|MB|GB)/g)) out[m[1]] = Number(m[2]) * unit[m[3]];
  return out;
}
// Polling stops while the window isn't on screen (minimized, hidden, covered, another
// desktop, display asleep); render catches up as soon as it's back.
const onScreen = () => window()?.visible !== false;
const EVERY = { usage: 10000, sessions: 15000, git: 20000 };
const size = (kb) => kb >= 1024 * 1024 ? `${(kb / 1024 / 1024).toFixed(1)}G` : `${Math.round(kb / 1024)}M`;

function parseUsage(text) {
  const [stats = "", listens = ""] = text.split("\n---\n");
  const ports = {}, stat = {};
  for (const l of stats.split("\n")) {
    const m = /^\s*(\d+)\s+([\d.]+)\s+(\d+)\s+(.*)$/.exec(l);
    if (m) stat[m[1]] = { cpu: Number(m[2]) || 0, rss: Number(m[3]) || 0, args: m[4], resting: resting(m[4]) };
  }
  let pid = null;
  for (const l of listens.split("\n")) {
    if (l[0] === "p") pid = l.slice(1);
    else if (l[0] === "n" && pid) {
      const port = Number(l.slice(l.lastIndexOf(":") + 1));
      // 49152 and up is the system's temporary range: agents' own helper sockets, not servers.
      if (port && port < 49152) (ports[pid] ??= new Set()).add(port);
    }
  }
  return { ports, stat };
}

// Working folders of these processes, one lsof for all of them.
async function folders(pids) {
  if (!pids.length) return {};
  const r = await exec("lsof", ["-nP", "-a", "-d", "cwd", "-p", pids.join(","), "-Fpn"], { timeout: 8000 }).catch(() => null);
  const out = {};
  let pid = null;
  for (const l of (r?.stdout ?? "").split("\n")) {
    if (l[0] === "p") pid = l.slice(1);
    else if (l[0] === "n" && pid) out[pid] = l.slice(1);
  }
  return out;
}

function place(s, ps) {
  const tabs = new Set(s.tabs.map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}

export default class BaarackSidebar extends View {
  // Two copies, one per layout block, so the column's divider resizes them:
  // props.section is "spaces" or "agents".
  init(p, cx) {
    this.section = (p ?? props())?.section === "agents" ? "agents" : "spaces";
    this.git = {}; // "machine|folder" -> { common, top } or null
    this.sessions = {}; // agent address -> Claude Code session id
    if (checking()) return;
    this.usage = {}; // space id -> { cpu, rss, ports: number[] }
    if (this.section === "agents") {
      this.findSessions(cx);
      cx.timer.every(EVERY.sessions, (cx) => { if (onScreen()) this.findSessions(cx); });
      return;
    }
    this.refresh(cx);
    cx.timer.every(EVERY.git, (cx) => { if (onScreen()) this.refresh(cx); });
    this.measure(cx);
    cx.timer.every(EVERY.usage, (cx) => { if (onScreen()) this.measure(cx); });
  }

  // Back on screen after a pause: refresh whatever went stale meanwhile, once.
  catchUp(cx) {
    if (checking() || !onScreen()) return;
    const now = Date.now(), stale = (k, at) => now - (at ?? 0) > EVERY[k] + 1000;
    if (this.section === "agents") { if (stale("sessions", this.sessionsAt)) this.findSessions(cx); return; }
    if (stale("git", this.gitAt)) this.refresh(cx);
    if (stale("usage", this.usageAt)) this.measure(cx);
  }

  // Each local space's folder: its Git top level when known, else its first terminal's folder.
  measure(cx) {
    this.usageAt = Date.now();
    cx.spawn(async (cx) => {
      let r;
      try { r = await exec("sh", ["-c", USAGE], { timeout: 8000 }); } catch { return; }
      const { ports, stat } = parseUsage(r.stdout);
      // A process could count if it isn't an agent's own helper, or if it serves a port.
      // Its folder is remembered by pid and command line, so after the first refresh
      // only new processes are looked up; processes that ended are forgotten.
      const cache = (this.folderOf ??= new Map()), key = (pid) => `${pid} ${stat[pid].args}`;
      const candidates = Object.keys(stat).filter((pid) => !stat[pid].resting || ports[pid]);
      const unknown = candidates.filter((pid) => !cache.has(key(pid)));
      if (unknown.length) {
        const found = await folders(unknown.slice(0, 500));
        for (const pid of unknown.slice(0, 500)) cache.set(key(pid), found[pid] ?? null);
      }
      const live = new Set(Object.keys(stat).map(key));
      for (const k of cache.keys()) if (!live.has(k)) cache.delete(k);
      const cwd = {};
      for (const pid of candidates) { const dir = cache.get(key(pid)); if (dir) cwd[pid] = dir; }
      const ps = panes();
      const roots = spaces().filter((s) => !s.machine).map((s) => {
        const dir = place(s, ps);
        return { id: s.id, dir: this.git[`|${dir}`]?.top ?? dir };
      }).filter((x) => x.dir && x.dir !== home() && x.dir !== "/").sort((a, b) => b.dir.length - a.dir.length);
      const counted = [];
      for (const [pid, dir] of Object.entries(cwd)) {
        const root = roots.find((x) => dir === x.dir || dir.startsWith(x.dir + "/"));
        // A process with a port counts even when it looks like a helper: it's serving something.
        if (root) counted.push([pid, root]);
      }
      const real = await footprints(counted.map(([pid]) => pid));
      for (const [pid] of counted) if (real[pid] !== undefined) stat[pid].rss = real[pid];
      const usage = {};
      for (const [pid, root] of counted) {
        const u = (usage[root.id] ??= { cpu: 0, rss: 0, ports: new Set() });
        u.cpu += stat[pid].cpu; u.rss += stat[pid].rss;
        for (const port of ports[pid] ?? []) u.ports.add(port);
      }
      for (const u of Object.values(usage)) u.ports = [...u.ports].sort((a, b) => a - b);
      this.usage = usage;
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

  refresh(cx) {
    this.gitAt = Date.now();
    cx.spawn(async (cx) => {
      const ps = panes();
      for (const s of spaces()) {
        const dir = place(s, ps);
        if (!dir) continue;
        const key = `${s.machine ?? ""}|${dir}`;
        try {
          const r = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir", "--show-toplevel"], { cwd: dir, on: s.machine, timeout: 5000 });
          const [common, top] = r.stdout.trim().split("\n");
          this.git[key] = r.code === 0 && common ? { common, top } : null;
        } catch { this.git[key] = null; }
      }
      cx.notify();
    });
  }

  // Claude Code records each running session in ~/.claude/sessions/<pid>.json;
  // the core knows the pid of the program in front of each terminal.
  findSessions(cx) {
    this.sessionsAt = Date.now();
    cx.spawn(async (cx) => {
      const next = {};
      for (const a of agents()) {
        if (a.address.includes("/") || a.program?.key !== "claude") continue;
        try {
          const r = await hc(["get", a.address, "--json"]);
          const pid = r.code === 0 ? JSON.parse(r.stdout).foreground?.pid : null;
          if (!pid) continue;
          const text = await readTextFile(`${home()}/.claude/sessions/${pid}.json`);
          const id = text && JSON.parse(text).sessionId;
          if (id) next[a.address] = id;
        } catch {}
      }
      this.sessions = next;
      cx.notify();
    });
  }

  glyph(t, status) {
    // As in the TUI: a finished agent is green.
    const tone = status === "done" ? t.ansi2 : t[status] ?? t.dim;
    // The TUI's "symbols" glyphs; working spins natively (no timer).
    if (status === "working") return div().w(14).flex_none().text_color(tone).frames(SPIN, 120);
    const ch = { working: "◐", blocked: "×", done: "✓", idle: "○" }[status] ?? "·";
    return div().w(14).flex_none().text_color(status ? tone : t.dim).child(ch);
  }

  // Spaces in order, worktrees placed right after the checkout they belong to.
  ordered() {
    const ps = panes();
    const list = spaces().map((s) => ({ s, g: this.git[`${s.machine ?? ""}|${place(s, ps)}`] }));
    const mainOf = (x) => x.g && list.find((y) => y !== x && y.g && y.g.common === x.g.common && y.g.top + "/.git" === y.g.common);
    const out = [];
    for (const x of list) {
      if (x.g && x.g.top + "/.git" !== x.g.common && mainOf(x)) continue;
      out.push({ ...x, child: false });
      if (x.g) for (const y of list) if (y !== x && y.g && y.g.common === x.g.common && y.g.top + "/.git" !== y.g.common && mainOf(y) === x) out.push({ ...y, child: true });
    }
    return out;
  }

  spaceRow(t, { s, child }) {
    const sel = s.active;
    const base = h_flex().id(`sp-${s.id}`).px(6).items_center().on_mouse_down("left", stop)
      .on_click(() => run("space.select", { id: s.id }))
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu", kind: "popup", width: 200, height: 260, props: { tab: "space", target: { id: s.id } } }); })
      .when(sel, (el) => el.bg(t.raised)).hover((st) => st.bg(sel ? t.raised : t.hover));
    if (child) {
      return base.h(ROW).child(div().w(14).flex_none()).child(div().w(28).flex_none().text_color(t.dim).child("└─"))
        .child(this.glyph(t, s.status)).child(div().flex_1().min_w(0).truncate().text_color(sel ? t.foreground : t.muted).child(s.branch || s.name))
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
        .child(h_flex().h(ROW).min_w(0).child(div().w(14).flex_none())
          .child(div().pl(1).flex_shrink_0().truncate().text_color(t.dim).child(a.pane_name ?? a.program.key))
          .when(Boolean(this.sessions[a.address]), (el) => el.child(div().id(`sid-${a.address}`).pl(1).truncate().text_color(t.dim)
            .hover((s) => s.text_color(t.foreground))
            .on_mouse_down("left", stop)
            .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(this.sessions[a.address]); })
            .child(` · ${this.sessions[a.address].slice(0, 8)}`)))));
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
