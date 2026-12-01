# Baarack

A [Herdr](https://herdr.dev) app layout that looks like the herdr terminal UI: one monospace font, flat rows, and the TUI's status symbols (○ ◐ ✓ ×) on every space, agent and tab.
Baarack: Herdr with the wool cut off. No cards, no pane headers, just text and symbols.
Each space also shows what it's running beyond its agents: memory, CPU and server ports, in yellow or red when they run high.

It's built on Herdr's own spaces, agents and tabs mods (cloned and restyled), so it keeps what they do: machine groups, drag to reorder, menus, sub-agent trees, pins and sorting.

![Baarack](baarack/preview.png)

- Spaces with their branches, worktrees nested under their repository with `└─`, and each space's agent status in place of its icon; working spins.
- What each space is running beyond its agents: memory and CPU, yellow or red when they get high, and the ports of any server (click to open it). Idle spaces show nothing.
- Agents grouped into needs attention, working and idle, each with its terminal address (`t14`, as `hc` names it), also shown on its worktree's row.
- A thin tab strip named after each tab's agent, with its status symbol.
- Panes split by 1px lines, no cards or headers.
- Herdr's Files and Changes in a right panel, remembered per space.

## Install

In the Herdr app, ask your agent:

> Add the layout at github.com/nicolasgarnil/herdr-baarack/tree/main/baarack

It follows the steps in the app's `AGENTS.md`: it copies `layouts/baarack.json` and `mods/` into `~/.config/herdr-app/`, then switches to the layout.

To use munza's [Better Files](https://github.com/munza/herdr-mods/tree/main/better-files) and [Better Changes](https://github.com/munza/herdr-mods/tree/main/better-changes) instead of Herdr's panels, install them and point the layout's `files` and `changes` blocks at `better-files` and `better-changes`.

To go back to your previous layout, press `ctrl-shift-l` or pick it under Settings → Layout.

## What's in it

| Part | What it does |
|---|---|
| `baarack/layouts/baarack.json` | The layout: Herdr's `main` with Baarack's look |
| `baarack/mods/baarack-spaces` | Herdr's spaces list, restyled, with status glyphs and usage (`usage.js`) |
| `baarack/mods/baarack-agents` | Herdr's agents list, restyled, with terminal addresses |
| `baarack/mods/baarack-tabs` | Herdr's tab strip, restyled, with plain-text Files / Changes toggles |
| `baarack/RECIPE.md` | The brief to rebuild it from scratch |

The three mods are clones of Herdr's own, frozen at Herdr 0.1.18.
Each keeps Herdr's untouched original in `.upstream/main.js`, and every change is marked `Baarack:`, so a newer Herdr can be merged in.

The spaces list runs `git` in each space's folder (as Herdr's does), and `ps`, `lsof` and `footprint` every 10 seconds for the resources and ports, paused while the window is hidden.
Nothing reaches the network.

## License

Licensed under the [Apache License 2.0](LICENSE), the license of the Herdr app.
The three mods are modified from mods that ship with the Herdr app; see [NOTICE](NOTICE).
