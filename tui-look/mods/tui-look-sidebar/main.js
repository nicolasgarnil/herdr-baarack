// A sidebar drawn like the herdr TUI: monospace, lowercase headers, status
// glyphs, two-line rows (name, then branch or program), worktrees nested with └─.
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, panes, agents, run, openOverlay, exec, theme, setAgentOrder, checking, props, hc, home, readTextFile } from "herdr";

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

function place(s, ps) {
  const tabs = new Set(s.tabs.map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}

export default class TuiLookSidebar extends View {
  // Two copies, one per layout block, so the column's divider resizes them:
  // props.section is "spaces" or "agents".
  init(p, cx) {
    this.section = (p ?? props())?.section === "agents" ? "agents" : "spaces";
    this.git = {}; // "machine|folder" -> { common, top } or null
    this.sessions = {}; // agent address -> Claude Code session id
    if (checking()) return;
    if (this.section === "agents") {
      this.findSessions(cx);
      cx.timer.every(15000, (cx) => this.findSessions(cx));
      return;
    }
    this.refresh(cx);
    cx.timer.every(20000, (cx) => this.refresh(cx));
  }

  refresh(cx) {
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
        .child(this.glyph(t, s.status)).child(div().flex_1().min_w(0).truncate().text_color(sel ? t.foreground : t.muted).child(s.branch || s.name));
    }
    return base.child(v_flex().flex_1().min_w(0)
      .child(h_flex().h(ROW).items_center().child(this.glyph(t, s.status))
        .child(div().pl(1).flex_1().min_w(0).truncate().text_color(sel ? t.foreground : t.muted).child(s.name)))
      .when(Boolean(s.branch), (el) => el.child(h_flex().h(ROW).child(div().w(14).flex_none())
        .child(div().pl(1).flex_1().min_w(0).truncate().text_color(sel ? t.accent : t.dim).child(s.branch)))));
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

  render() {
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
