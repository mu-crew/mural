// Spike 1 probe: read-only. Imports built mu + murmur SDKs in ONE process.
// murmur's openStore() is read-WRITE (migrates/locks), so it is pointed at a
// temp COPY of the murmur state dir (MURMUR_STATE_DIR) to guarantee no mutation.
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";
const CREW = process.env.CREW ?? "/Users/mtrojer/hacking/crew";
const src = join(process.env.XDG_STATE_HOME ?? join(homedir(), ".local/state"), "murmur2");
const tmp = mkdtempSync(join(tmpdir(), "spike1-murmur-"));
cpSync(src, tmp, { recursive: true, filter: (p) => !p.includes("compile-cache") });
process.env.MURMUR_STATE_DIR = tmp;

const mu = await import(`${CREW}/mu/dist/index.js`);
const mm = await import(`${CREW}/murmur/dist/index.js`);
console.log("node", process.version, "abi", process.versions.modules);
console.log("mu exports:", Object.keys(mu).length, "murmur exports:", Object.keys(mm).length);
const need = {
  mu: ["loadDashboard", "openDb", "listWorkstreams", "listTasks", "listRecentClosed", "getTaskEdges", "getTaskEdgesWithStatus", "listNotes", "selectTaskNotes", "latestSeq", "openHumanNeeds", "listDelegates", "getPrerequisites", "loadOpenTaskFrontier"],
  murmur: ["openStore", "status", "glance", "collect", "paneViews", "loadIdentity", "jumpToAgent", "StoreTooNewError"],
};
for (const [k, mod] of [["mu", mu], ["murmur", mm]])
  for (const n of need[k]) console.log(`export ${k}.${n}:`, typeof mod[n]);
for (const n of ["listEdges", "listBlocks", "listAllEdges", "getEdges", "listClosedTasks", "listTaskNotes"])
  console.log(`export mu.${n}:`, typeof mu[n]);

const errs = [];
const db = mu.openDb({ readonly: true });
const store = mm.openStore();
const identity = mm.loadIdentity();
console.log("murmur identity:", identity ? identity.display_name : null);

async function tick() {
  const t0 = performance.now();
  const snap = await mu.loadDashboard(db, { caller: null, activity: false });
  const t1 = performance.now();
  const st = identity ? mm.status(store, identity) : null;
  const t2 = performance.now();
  return { snap, st, muMs: t1 - t0, murmurMs: t2 - t1, totalMs: t2 - t0 };
}
let first;
const lat = [];
for (let i = 0; i < 5; i++) {
  try { const r = await tick(); first ??= r; lat.push(r); } catch (e) { errs.push(String(e)); }
}
const { snap, st } = first;
console.log("dashboard keys:", Object.keys(snap).join(","));
console.log("workstreams:", snap.workstreams.length, "tasks:", snap.tasks.length, "edges(frontier):", snap.edges.length,
  "agents:", snap.agents.length, "attention:", snap.attention?.length, "human_needs:", snap.human_needs?.length ?? snap.humanNeeds?.length);
console.log("murmur status counts:", JSON.stringify(st?.counts), "panes:", st?.panes.length, "peers:", st?.peers.length);

// Lower-level readers on the biggest workstream
const wss = await mu.listWorkstreams(db);
console.log("listWorkstreams:", wss.map((w) => w.name).join(","));
const wsName = snap.workstreams.map((w) => w.name).find((n) => n === "mural-mvp") ?? wss[0]?.name;
const open = mu.listTasks(db, wsName);
const closed = mu.listTasks(db, wsName, { status: "CLOSED" });
console.log(`ws=${wsName} listTasks(all)=${open.length} closed=${closed.length} recentClosed(5)=${mu.listRecentClosed(db, wsName, 5).length}`);
let tE = performance.now(), edgeSet = new Set(), notes = 0;
for (const t of open) {
  const id = t.localId ?? t.id ?? t.name;
  const e = mu.getTaskEdges(db, id, wsName);
  for (const b of e.blockers) edgeSet.add(`${b}->${id}`);
  for (const d of e.dependents) edgeSet.add(`${id}->${d}`);
}
const edgeMs = performance.now() - tE; tE = performance.now();
for (const t of open) notes += mu.listNotes(db, t.localId ?? t.id ?? t.name, wsName).length;
console.log(`raw blocks edges via getTaskEdges: ${edgeSet.size} in ${edgeMs.toFixed(1)}ms; notes via listNotes: ${notes} in ${(performance.now() - tE).toFixed(1)}ms`);
console.log("sample TaskRow keys:", Object.keys(open[0] ?? {}).join(","));

// glance one live local pane
const live = st?.panes.find((p) => p.local);
if (live) {
  const t = performance.now();
  const g = mm.glance(store, live, 5);
  console.log(`glance pane=${live.pane} state=${live.state ?? live.render} ->`, g === null ? null : JSON.stringify(g.slice(0, 120)), `${(performance.now() - t).toFixed(1)}ms`);
} else console.log("glance: no live local pane");

console.log("tick latencies (ms) [mu loadDashboard | murmur status | total]:");
lat.forEach((r, i) => console.log(` #${i + 1}: ${r.muMs.toFixed(1)} | ${r.murmurMs.toFixed(1)} | ${r.totalMs.toFixed(1)}`));
const scoped = [];
for (let i = 0; i < 5; i++) { const t = performance.now(); await mu.loadDashboard(db, { caller: null, activity: false, scopeWorkstream: "mural-mvp", agentStates: undefined }); scoped.push((performance.now() - t).toFixed(1)); }
console.log("loadDashboard scopeWorkstream=mural-mvp (ms):", scoped.join(", "));
const withClosed = await mu.loadDashboard(db, { caller: null, activity: false, scopeWorkstream: "mural-mvp", status: ["OPEN","IN_PROGRESS","CLOSED"] });
console.log("status incl CLOSED -> tasks:", withClosed.tasks.length, "edges:", withClosed.edges.length);
console.log("errors:", errs.length ? errs : "none (no SQLITE_BUSY/locked/ABI errors)");
db.close(); store.close?.();
rmSync(tmp, { recursive: true, force: true });
