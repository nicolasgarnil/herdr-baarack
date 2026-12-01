// What each local space runs beyond its agents: CPU, memory and listening ports.
import { exec } from "herdr";

// Each refresh, one cheap shell run: your own processes (ps) and listening ports (lsof).
// Usage is credited to the space whose folder holds the process's working folder, so a
// detached server still counts. Working folders, the expensive part, are looked up only
// for processes not seen before (see measure).
const USAGE = 'ps -U "$(id -u)" -o pid=,%cpu=,rss=,args=; echo ---; lsof -nP -iTCP -sTCP:LISTEN -Fpn 2>/dev/null';
// What every agent's folder has anyway: the agent, its shells, its MCP servers and small
// helpers. A space with only these is idle and shows nothing.
const RESTING = /^(claude|codex|-?zsh|-?bash|sh|fish|caffeinate|sleep|login|tmux|less|tail|cat)$/;
// Warning thresholds (KB, %), for what's running beyond the resting processes.
export const WARN = { rss: 1024 * 1024, cpu: 50 }, HIGH = { rss: 2 * 1024 * 1024, cpu: 150 };
export const size = (kb) => kb >= 1024 * 1024 ? `${(kb / 1024 / 1024).toFixed(1)}G` : `${Math.round(kb / 1024)}M`;

function resting(args) {
  if (RESTING.test(args.split(/\s+/)[0].split("/").pop())) return true;
  // MCP servers, however they're launched (npx, npm exec, node, uvx, python).
  return /\bmcp\b|mcp-server|-mcp\b|server-mcp|\bnpm exec\b/i.test(args) && !/gradle|bootRun|vite|next|webpack/i.test(args);
}

// lsof -F output: a "p<pid>" line, then that process's "n<name>" lines.
function byPid(text, each) {
  let pid = null;
  for (const l of text.split("\n")) {
    if (l[0] === "p") pid = l.slice(1);
    else if (l[0] === "n" && pid) each(pid, l.slice(1));
  }
}

function parse(text) {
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

// roots: [{ id, dir }], longest dir first, so a folder nested inside another space's
// goes to the nested one. cache: a Map kept between calls (pid and command line ->
// working folder). Returns space id -> { cpu, rss, ports: number[] }, or null on failure.
export async function measure(roots, cache) {
  let r;
  try { r = await exec("sh", ["-c", USAGE], { timeout: 8000 }); } catch { return null; }
  const { stat, ports } = parse(r.stdout);
  // A process could count if it isn't an agent's own helper, or if it serves a port.
  // After the first refresh only new processes are looked up; ended ones are forgotten.
  const key = (pid) => `${pid} ${stat[pid].args}`;
  const candidates = Object.keys(stat).filter((pid) => !stat[pid].resting || ports[pid]);
  const unknown = candidates.filter((pid) => !cache.has(key(pid))).slice(0, 500);
  const found = await folders(unknown);
  for (const pid of unknown) cache.set(key(pid), found[pid] ?? null);
  const live = new Set(Object.keys(stat).map(key));
  for (const k of cache.keys()) if (!live.has(k)) cache.delete(k);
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
  return usage;
}
