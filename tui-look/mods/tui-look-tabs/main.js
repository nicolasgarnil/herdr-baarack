// A tab strip drawn like the herdr TUI: flat cells named after their agent, the shown one filled
// with the accent, a "+" for a new tab. Space name on the right.
import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, panes, run, openOverlay, theme, layout, window, settings } from "herdr";

const stop = (_e, cx) => cx.stop_propagation();

// Same naming as the shipped tabs mod: a name you gave stays; otherwise the
// tab follows its agent's live title, else its program's name.
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();
function label(tab, lead) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = clean(lead.title);
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}

export default class TuiLookTabs extends View {
  init() {
    try { this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}"); } catch { this.panels = {}; }
    if (!this.panels || typeof this.panels !== "object" || Array.isArray(this.panels)) this.panels = {};
  }

  // The side panel is remembered per space, as in the shipped tabs mod:
  // switching shows that space's choice (closed if it never had one), and
  // opening or closing it records it.
  syncPanel(space, panel, body) {
    if (!space || !panel) return;
    const now = panel.hidden ? null : body?.active ?? null;
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id; this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const want = this.panels[space.id] ?? null;
        if (want !== now) {
          this.pending = { want, until: Date.now() + 1000 };
          if (want) { run("layout.select", { stack: "panel-body", child: want }); run("layout.show", { id: "panel" }); }
          else run("layout.hide", { id: "panel" });
          return;
        }
      }
    }
    // Until the restore lands (or something else won), the old state isn't a choice.
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  // A panel toggle, as the TUI would draw it: bracketed when open.
  panelButton(t, panel, body, id) {
    const on = panel && !panel.hidden && body?.active === id;
    return div().id(`panel-${id}`).h_full().px(10).flex().items_center()
      .bg(on ? t.raised : t.background).text_color(on ? t.foreground : t.dim).hover((s) => s.text_color(t.foreground))
      .on_mouse_down("left", stop)
      .on_click(() => {
        if (on) run("layout.hide", { id: "panel" });
        else { run("layout.select", { stack: "panel-body", child: id }); run("layout.show", { id: "panel" }); }
      })
      .child(on ? `[${id}]` : ` ${id} `);
  }

  render() {
    const t = theme();
    const space = spaces().find((s) => s.active);
    const tabs = (space?.tabs ?? []).filter((c) => !c.settled || c.active);
    const sidebar = (function find(n) { if (n?.id === "sidebar") return n; for (const c of n?.children ?? []) { const f = find(c); if (f) return f; } return null; })(layout());
    const w = window();
    const find = (n, id) => { if (n?.id === id) return n; for (const c of n?.children ?? []) { const f = find(c, id); if (f) return f; } return null; };
    const panel = find(layout(), "panel"), body = find(layout(), "panel-body");
    this.syncPanel(space, panel, body);
    // Leave room for the macOS window buttons when the sidebar is hidden.
    const left = w?.platform === "macos" && sidebar?.hidden && !w.fullscreen ? 76 : 0;
    const ps = panes();
    const cell = (c) => {
      const lead = ps.find((p) => p.tab === c.id && p.program?.agent) ?? ps.find((p) => p.tab === c.id);
      const name = label(c, lead);
      const mark = { working: "◐", blocked: "×", done: "✓" }[c.status] ?? "";
      return h_flex().id(`tab-${c.id}`).h_full().px(12).min_w(64).justify_center().items_center().gap(6).flex_none()
        .bg(c.active ? t.accent : t.background).text_color(c.active ? t.accent_foreground : t.muted)
        .when(!c.active, (el) => el.hover((s) => s.bg(t.hover)))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); if (e.click_count === 2) run("tab.rename", { id: c.id }); })
        .on_click(() => run("tab.select", { id: c.id }))
        .on_mouse_down("middle", (_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        .child(div().max_w(220).truncate().child(`${name}${c.zoomed ? " Z" : ""}`))
        .when(Boolean(mark), (el) => el.child(div().when(c.status === "working", (d) => d.frames(["◐", "◓", "◑", "◒"], 120)).text_color(c.active ? t.accent_foreground : (c.status === "done" ? t.ansi2 : t[c.status])).child(mark)));
    };
    return h_flex().size_full().min_w(0).pl(left).bg(t.background).text_size(13).items_center().border_b(1).border_color(t.border)
      .child(h_flex().id("tui-tab-strip").h_full().min_w(0).overflow_x_scroll().children(tabs.map(cell)))
      .child(div().id("tui-tab-new").h_full().px(12).flex().items_center().text_color(t.dim).hover((s) => s.text_color(t.foreground))
        .on_mouse_down("left", stop).on_click(() => run("tab.new")).child("+"))
      .child(div().flex_1())
      .child(div().px(12).text_color(t.dim).truncate().child(space ? space.name : ""))
      .child(this.panelButton(t, panel, body, "files"))
      .child(this.panelButton(t, panel, body, "changes"));
  }
}
