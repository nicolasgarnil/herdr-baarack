# Baarack

A Herdr app layout that looks like the herdr terminal UI: one monospace font, flat rows, and the TUI's status symbols (○ ◐ ✓ ×) on every space, agent and tab.
It's Herdr's own `main` layout with its spaces, agents and tabs mods cloned and redrawn, so everything those mods do keeps working: machine groups, drag to reorder, menus, sub-agent trees, pins, sorting.
Each space also shows what it runs beyond its agents (memory, CPU, server ports), colored when it runs high.

![Baarack](preview.png)

## What you see

Everything uses JetBrains Mono at 13px.
The window has no system title bar; macOS keeps its window buttons at 12, 16 over the sidebar's top.

**Left sidebar** (268px, `chrome`), top to bottom:
- Herdr's own header (`workspace-chrome`, 46px): the Herdr mark, search and the sidebar toggle.
- **spaces**: a lowercase dim `spaces` header with a `+`, then one row per space, flat (no rounding), each line 19px.
  A space is two lines: its status symbol and name (muted, `foreground` when selected), then its branch (dim, `accent` when selected) with ahead/behind (`↑2` in `ansi2`, `↓3` in `ansi1`).
  A worktree space sits under its repository's space, on one line: an indent, a dim `└─`, its status symbol, its branch, and ` · ` plus its agents' terminal addresses (`t14`) in dim.
  At the right of the branch line (or of the only line), what the space runs beyond its agents: memory (`180M`, `1.4G`), CPU when it's 5% or more (`63%`), and up to three listening ports in `ansi2` (`:8080`), `+N` for more.
  Memory is `dim`, `working` from 1 GB and `blocked` from 2 GB; CPU is `dim`, `working` from 50% and `blocked` from 150%.
  The selected space has a `raised` background.
  With other machines added, spaces are grouped under a header per machine, exactly as Herdr does.
- **agents**: a lowercase dim `agents` header with the count and Herdr's sort switch (clock icon), then the agents.
  In the priority sort: sections `needs attention` (`blocked` color), `working` (`working`) and `idle` (dim), each an 11px label with its count on a 19px line, half a line apart.
  Each agent is two 19px lines: its status symbol, its space's name and ` · ` plus its title in dim; then its program (`claude`) and ` · ` plus its terminal address (`t14`, `vps/t7`).
  The focused agent has a `raised` background.
- Herdr's own footer (69px): Settings and Add machine.

**Tab strip** (22px, `border` line under it): flat full-height cells at least 64px wide, 12px padding, names truncated at 220px.
The shown tab is filled with `accent`, its text `accent_foreground`; the others are `muted` on `background`.
After a tab's name, its status mark: ◐ spinning, ✓ in `ansi2`, × in `blocked`.
A plain `+` right after the last tab; at the right, the space's name (dim) and the `files` and `changes` toggles, `[files]` on `raised` when open.

**Panes**: no cards or headers; 1px `border` lines between them (the block's `border` background through a 1px gap), square, veil 0.25 on the unselected ones.
Terminal padding is 4px by 8px.

**Right panel** (hidden at first, 368px, 280 to 900): Herdr's Files and Changes.

**Status bar** (28px): Herdr's `workspace-status`.

## How it behaves

Status symbols, everywhere the same: working ◐ spins (◐◓◑◒, 120 ms a frame), done ✓ in `ansi2` until someone looks at the agent, blocked × in `blocked`, idle ○ dim, no agent · dim.
On a space row the symbol replaces Herdr's avatar (checkouts) or branch icon (worktrees).
In the agents list, done counts as idle: it's sorted and listed under `idle`, with its ✓.

Everything else is Herdr's behavior, unchanged:
- Spaces: click selects, drag reorders within a machine, right-click opens the space menu, `+` makes a space; machine headers fold and show connection, login and rebuilt-machine actions.
- Agents: click focuses, hover shows a pin, sub-agents nest under their parent and fold, the clock switches between priority and grouped by space; `agent.next`/`agent.prev` follow the order shown.
- Tabs: click selects, drag reorders, double-click renames, middle-click closes, right-click opens the tab menu, the wheel switches tabs, `+` opens Herdr's new-tab menu (a terminal or any installed agent).
- The open panel (files, changes or none) is remembered per space.

Clicking a port opens `http://localhost:<port>`.
Usage refreshes every 10 seconds and pauses while the window isn't on screen (`window().visible` false); the spinners are native animations, not timers.

## Built from

Herdr App 0.1.18.

`layouts/baarack.json`: `layout.clone` of Herdr's `main`, with:
- Root: `ui_font: "JetBrains Mono"`, `background: "background"`, `terminal_padding: [4, 8]`.
- `spaces` → `baarack-spaces`, `agents` → `baarack-agents`, `tabs` → `baarack-tabs` at 22px.
- `work-body`: padding 0, gap 0, `divider {width 1, color border}`.
- `main`: background `border`, `pane: {gap 1, radius 0, background "background", veil 0.25, lone false}` (no header).
- Shipped mods kept: `workspace-chrome` (header and footer), `files`, `changes`, `workspace-status`, and `menu`, `new-menu` (opened by the clones).

`mods/baarack-spaces`, `mods/baarack-agents`, `mods/baarack-tabs`: `mod.clone` of `spaces`, `agents`, `tabs`.
Each `.upstream/main.js` is the untouched original; every change in `main.js` is marked `Baarack:` and summed up in a header comment.
- Spaces: `row()` draws through a new `lines()` (19px lines, `└─`, addresses from `agents()`), `status()` draws the glyphs, `usageTags()` the usage; the header is lowercase 13px and the list has no side padding.
  `measure()` (every 10 s) passes each local space's Git top (Herdr's git info, which now keeps `top`) to `usage.js`.
- `usage.js`: one `sh -c` with `ps -U "$(id -u)" -o pid=,%cpu=,rss=,args=` and `lsof -nP -iTCP -sTCP:LISTEN -Fpn`; working folders by `lsof -d cwd` only for processes not seen before (cached by pid and command line); `footprint -p` for memory as Activity Monitor shows it; agents' own helpers (`RESTING`: claude, codex, shells, MCP servers, caffeinate…) don't count; ports of 49152 and up are ignored.
- Agents: `status()` draws the glyphs; the row is two lines with the address; sections relabeled and done ranked with idle (`rankOf`); headers 19px.
- Tabs: flat accent cell, status mark, middle-click close, `+` inside the scroll area after the last tab, text toggles.

## Watch out

- The clones are frozen at 0.1.18: a newer Herdr changes the shipped mods, not these. Merge with a three-way diff: `.upstream/main.js` (base), the new shipped `main.js`, and the clone; then replace `.upstream/main.js` and `cloned_from.version`.
- `mod.json` must exist before `main.js` when making a mod by hand, or Herdr docks the new mod into the shown layout.
- Keep a clone's `main.js` one file: splitting it makes Herdr's updates harder to merge. New Baarack-only code goes in its own file (`usage.js`).
- Usage needs `ps` and `lsof` (and `footprint` on macOS for compressed memory), so it's local only; a process counts by its working folder, so one started elsewhere and pointed at the worktree doesn't.
- A process's folder is remembered from when it was first seen.
- Herdr's `done` turns into `idle` as soon as someone looks at the agent on any Herdr client, so the ✓ goes away by itself.
- An agent that reports no status shows `·`.

## Done when

- `herdr-app check` passes for the three mods.
- The sidebar lists every space with its symbol and branch, worktrees under their repository with `└─` and their agents' addresses.
- A working agent's space and tab spin ◐; a finished one shows ✓ until you look at it; one waiting for you shows ×.
- A server started in a worktree shows its memory and port on that row within 10 seconds, and clicking the port opens it; a space with only its agent shows nothing.
- Memory past 1 GB is yellow and past 2 GB red.
- Agents show two lines with `claude · t14`, grouped needs attention, working, idle.
- Dragging a space or a tab reorders it; right-click opens Herdr's menus; adding a machine groups the spaces by machine.
- With the window minimized, no `ps`, `lsof` or `footprint` runs.
