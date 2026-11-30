# Baarack

A Herdr app layout that looks like the herdr terminal UI: one monospace font, flat rows, and the TUI's status symbols (○ ◐ ✓ ×) on every space, agent and tab.
Spaces and agents share a left sidebar, tabs sit in a thin strip on top, panes are split by 1px lines with no cards or headers, and Files and Changes open in a panel on the right.
Each space shows what it runs beyond its agents (memory, CPU, server ports), colored when it runs high.

![Baarack](preview.png)

## What you see

The window has no system title bar; macOS keeps its window buttons at 12, 12 over the sidebar.
Everything uses JetBrains Mono at 13px, on the theme's `background`.

**Left sidebar** (280px, resizable from 160 to 480, `border` line on its right edge) is two blocks stacked in one column, split by a 1px `border` divider that turns `accent` on hover and can be dragged to resize them (each keeps at least 80px).

- The top block, **spaces**, starts 30px down to clear the window buttons.
  A dim lowercase `spaces` header, then one row per space: its status symbol and name on a 19px line, and its Git branch on a second 19px line (dim, or `accent` when the space is selected).
  A worktree space is nested right under the space of the repository it belongs to, on one line: an indent, a dim `└─`, its symbol, and its branch.
  At the right of a space's branch line (or its only line: a worktree, or a space with no branch, so a row never changes height), what the space runs beyond its agents: memory (`180M`, `1.4G`), CPU when it's 5% or more (`63%`), and up to three listening ports in `ansi2` (`:8080`), with `+N` for more.
  Memory is `dim`, `working` from 1 GB and `blocked` from 2 GB; CPU is `dim`, `working` from 50% and `blocked` from 150%.
  The selected space has a `raised` background; others show `hover` under the pointer.
  At the bottom, `new` on the left and `● menu` (the dot in `accent`) on the right.
- The bottom block, **agents**, has a dim `agents` header with the total count on the right, then three groups, each with an 11px label in its own color and a count: **needs attention** (`blocked`), **working** (`working`), **idle** (`dim`).
  Empty groups are hidden.
  Each agent is two 19px lines: its symbol, its space's name (at most 150px) and ` · ` plus its live title in dim; then its pane name or program (`claude`) and, for a Claude Code agent on this computer, ` · ` plus the first 8 characters of its session ID.
  The focused agent has a `raised` background.
  At the bottom right, `«` folds the sidebar.

**Tab strip** (22px, `border` line under it): flat cells at least 64px wide, 12px padding, names truncated at 220px.
The shown tab is filled with `accent` and `accent_foreground` text; the others are `muted` on `background`, with `hover` under the pointer.
A tab with a busy agent shows its symbol after the name: ◐ spinning for working, × for blocked, ✓ in green (`ansi2`) for done.
A zoomed tab adds ` Z`.
Then a dim `+`, empty space, the space's name in dim, and two panel toggles, ` files ` and ` changes `, which show as `[files]` / `[changes]` on `raised` while that panel is open.
When the sidebar is hidden on macOS, the strip starts 76px in to leave room for the window buttons.

**Panes**: the tab's panes are separated by 1px lines (the layout's `border` color shows through a 1px gap), square, with no header.
Panes other than the selected one are veiled by 0.25.
Terminal padding is 4px by 8px.

**Right panel** (hidden at first, 420px, resizable from 280 to 900, `border` line on its left): a stack with Better Files and Better Changes.

**Status bar** (24px) at the bottom of the work column: Herdr's shipped `workspace-status`.

## How it behaves

Status symbols, the same everywhere:

| Status | Symbol | Color |
|---|---|---|
| working | ◐ ◓ ◑ ◒, one step every 120ms | `working` |
| blocked (waiting for your answer) | × | `blocked` |
| done (finished while you weren't looking) | ✓ | `ansi2` (green) |
| idle | ○ | `idle` |
| no status yet | · | `dim` |

A space shows its most urgent agent's status, as Herdr reports it.

Resources and ports are credited to a space by working folder: every process whose working folder is inside the space's Git top level (else its first terminal's folder) counts, so a Gradle daemon or a server an agent started and left behind shows under its worktree even after the agent finished.
Agents and what always runs with them don't count: Claude Code, Codex, shells, MCP servers, `caffeinate`, `sleep` and pagers. A space with nothing else shows nothing, and so does one using under 100 MB and 5% CPU with no port.
A process listening on a port always counts. Ports from 49152 up, the system's temporary range, are left out: agents keep helper sockets there.
Clicking a port opens `http://localhost:<port>`. Spaces on other machines show no resources.

Agents are grouped by what they need from you: blocked agents in **needs attention**, working agents in **working**, and everything else, done included, in **idle**.
A done agent keeps its green ✓ in idle until you look at it.
In each group, pinned agents come first, then the most recently changed (`seq`, highest first).
`agent.next`, `agent.prev` and `agent.select` follow the order on screen.

Clicks:
- A space row selects the space; right-click opens Herdr's space menu.
- An agent row focuses that agent; clicking its session ID copies the full ID instead.
- `new` makes a space, `● menu` opens the command palette, `«` folds the sidebar.
- A tab selects it; double-click renames it; middle-click closes it; right-click opens Herdr's tab menu.
- `+` makes a tab.
- ` files ` and ` changes ` open that panel, or close it when it's already showing.

Tab names follow Herdr's own tab bar: a name you gave stays; otherwise a tab follows its agent's live title, else its program's name.
Tabs have no numbers.

The open panel (files, changes or none) is remembered per space: switching spaces shows that space's choice, and a space you never opened one in shows none.

The spaces block reads each space's Git folder every 20 seconds to nest worktrees, and processes every 10 seconds; the agents block reads session IDs every 15 seconds.
All three pause while the window isn't on screen (minimized, hidden, fully covered, on another desktop, display asleep: `window().visible` is false), and whatever went stale refreshes as soon as it's back.
Nothing else polls: the spinner is a native animation, not a timer.

## Built from

Herdr App 0.1.18, herdr-core 0.1.22.

`layouts/baarack.json`, a row:
- `sidebar`: a column with `divider {width 1, color border, hover accent}`, holding two blocks of the same mod with different props: `baarack-spaces` (`baarack-sidebar`, `{section: "spaces"}`, `window_drag`) and `baarack-agents` (`baarack-sidebar`, `{section: "agents"}`), each `weight 1`, `min 80`.
- `work`: a column (`resizable: false`) with `tabs` (22px block, `baarack-tabs`, `window_drag`), `work-body` (a row with a 1px `border` divider), and `status` (24px block, `workspace-status`).
- `work-body` holds `main` (`{tab: "active"}`, background `border`, `pane: {gap 1, radius 0, background "background", veil 0.25, lone false}`) and `panel` (a hidden column holding the `panel-body` stack with children `files` → `better-files` and `changes` → `better-changes`).
- Root: `titlebar: "none"`, `traffic_lights: [12, 12]`, `background: "background"`, `ui_font: "JetBrains Mono"`, `terminal_padding: [4, 8]`, root divider width 0.
- No theme: it follows the person's own.

`mods/baarack-sidebar/main.js`: one class, two roles by `props().section`.
It uses `spaces`, `panes`, `agents`, `theme`, `run` (`space.select`, `space.new`, `app.palette`, `agent.focus`, `layout.toggle`), `openOverlay` (the shipped `menu`), `setAgentOrder`, `exec`, `hc`, `home`, `readTextFile`, and `.frames()` for the spinner.
Worktrees: `git rev-parse --path-format=absolute --git-common-dir --show-toplevel` in each space's first terminal folder (on the space's machine); a space whose top level plus `/.git` isn't its common Git folder is a worktree, and it nests under the space whose top level plus `/.git` is.
Session IDs: `hc get <address> --json` gives the terminal's `foreground.pid`; Claude Code writes `~/.claude/sessions/<pid>.json` with its `sessionId`.
Resources: each refresh runs `ps -U "$(id -u)" -o pid=,%cpu=,rss=,args=` (your own processes) and `lsof -nP -iTCP -sTCP:LISTEN -Fpn` (listening ports) in one `sh -c`, about 0.09 seconds.
Working folders are the expensive part (`lsof -d cwd` takes about 0.2 seconds for every process), so they're looked up only for processes that could count (not an agent's own helper, or serving a port) and haven't been seen before: `lsof -nP -a -d cwd -p <pids> -Fpn`, then remembered by process ID and command line until the process ends. Most refreshes look up none.
Then `footprint -p <pid> …` for the processes that count (at most 200, about 50 ms): macOS compresses memory under pressure and RSS leaves the compressed part out, so a process holding 1.3 GB can show as 8 MB in `ps`; `footprint` gives the same number as Activity Monitor. Where `footprint` doesn't exist, RSS stays. `RESTING` and `resting()` decide what counts as an agent's own; `WARN` and `HIGH` hold the thresholds.

`mods/baarack-tabs/main.js`: uses `spaces`, `panes`, `layout`, `window`, `theme`, `run` (`tab.select`, `tab.rename`, `tab.close`, `tab.new`, `layout.select`, `layout.show`, `layout.hide`) and `openOverlay` (the shipped `menu`).
The per-space panel memory is in its `localStorage` under `panels`.

Mods from elsewhere, installed separately: Better Files and Better Changes, from github.com/munza/herdr-mods.
Shipped mods used: `workspace-status`, `menu`.

## Watch out

- The panel's `files` and `changes` children need `better-files` and `better-changes` installed; without them those blocks are empty.
  To use Herdr's own panels instead, point them at the shipped `files` and `changes`.
- A process's folder is remembered from when it was first seen; one that changes folders afterwards stays credited to the old one until it restarts.
- Resources need `lsof` and `ps`, so they're local only, and attribution is by working folder: a process started elsewhere and pointed at the worktree (an IDE run) only counts if its working folder is inside it. A shared Gradle daemon sits in `~/.gradle` and counts nowhere.
- Session IDs need Claude Code's `~/.claude/sessions/<pid>.json` files, which only exist on this computer: agents on other machines, and agents other than Claude Code, show none.
- Handlers or `.id()` on rows inside a `v_virtual_list` stop the rows from drawing, and `herdr-app check` doesn't catch it, because it doesn't draw deferred rows.
  Neither mod here uses a virtual list, but keep it in mind before adding one.
- A spinner must be `.frames()`, never a timer that calls `cx.notify()`: every redraw of a mod redraws the whole window.
- `agents()` has no "since" timestamp; `seq` is only an order.
- Status comes from the agent (OSC 7501). An agent that doesn't report one shows `·` and sits in idle.
- Herdr's `done` turns into `idle` as soon as someone looks at the agent on any Herdr client, so the ✓ goes away by itself.

## Done when

- `herdr-app check` passes for both mods.
- The sidebar lists every space with its symbol and branch, and a worktree space appears under its repository with `└─`.
- Dragging the line between spaces and agents resizes them, and the sizes survive a restart.
- An agent waiting for your answer shows × under needs attention; a working one spins ◐ under working; a finished one shows a green ✓ under idle until you look at it.
- A Claude Code agent's second line shows 8 characters of its session ID, and clicking them puts the full ID on the clipboard.
- With the window minimized, no `lsof`, `ps`, `footprint`, `hc` or `git` runs; on return the numbers refresh at once.
- A process holding 1.3 GB shows `1.3G` in yellow even when macOS has compressed it.
- A server started in a worktree shows its memory and port on that worktree's row within 10 seconds, and clicking the port opens it; a worktree with only its agent shows nothing.
- Memory past 1 GB is yellow and past 2 GB red.
- Tab names follow the agent's live title, with no numbers, and the shown tab is filled with the accent color.
- `files` and `changes` open and close the right panel, and each space reopens the panel it last had.
- With the sidebar folded on macOS, the tab strip clears the window buttons.
