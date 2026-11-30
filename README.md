# Herdr Shorn

A [Herdr](https://herdr.dev) app layout that looks like the herdr terminal UI: one monospace font, flat rows, and the TUI's status symbols (○ ◐ ✓ ×) on every space, agent and tab.
Shorn: Herdr with the wool cut off. No cards, no headers, no chrome, just text and symbols.
Each space also shows what it's running beyond its agents: memory, CPU and server ports, in yellow or red when they run high.

![Herdr Shorn](herdr-shorn/preview.png)

- Spaces with their branches, and worktrees nested under their repository with `└─`.
- What each space is running beyond its agents: memory and CPU, yellow or red when they get high, and the ports of any server (click to open it). Idle spaces show nothing.
- Agents grouped into needs attention, working and idle, most recently active first, with each Claude Code agent's session ID (click to copy).
- A thin tab strip named after each tab's agent, with its status symbol; working spins.
- Panes split by 1px lines, no cards or headers.
- Files and Changes in a right panel, remembered per space.

## Install

In the Herdr app, ask your agent:

> Add the layout at github.com/nicolasgarnil/herdr-shorn/tree/main/herdr-shorn

It follows the steps in the app's `AGENTS.md`: it copies `layouts/herdr-shorn.json` and `mods/` into `~/.config/herdr-app/`, then switches to the layout.

Herdr Shorn's Files and Changes panels use two mods by munza: [Better Files](https://github.com/munza/herdr-mods/tree/main/better-files) and [Better Changes](https://github.com/munza/herdr-mods/tree/main/better-changes).
Install them too, or point the layout's `files` and `changes` blocks at Herdr's own `files` and `changes` mods.

To go back to your previous layout, press `ctrl-shift-l` or pick it under Settings → Layout.

## What's in it

| Part | What it does |
|---|---|
| `herdr-shorn/layouts/herdr-shorn.json` | The layout |
| `herdr-shorn/mods/shorn-sidebar` | Spaces and agents, one copy per sidebar block (`props.section`) |
| `herdr-shorn/mods/shorn-tabs` | The tab strip and the Files / Changes toggles |
| `herdr-shorn/RECIPE.md` | The brief to rebuild it from scratch |

The sidebar runs `git rev-parse` in each space's folder to nest worktrees, `hc get` plus a read of `~/.claude/sessions/` to show Claude Code session IDs, and `lsof`, `ps` and `footprint` every 10 seconds for the resources and ports.
Nothing reaches the network.
