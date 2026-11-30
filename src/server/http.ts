// HTTP/SSE server: Hono app over the projector, bound to 127.0.0.1 only.
import { readFile, stat } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { extname, join, normalize, resolve, sep } from "node:path";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { isReservedNote } from "../shared/conventions.js";
import type {
  ActionResult,
  ActionTarget,
  DecisionSubmission,
  InlineComment,
} from "../shared/types.js";
import type { PromoteSpec } from "./actions.js";
import { type BeautifyRunner, beautifyTask } from "./beautify.js";
import { createFiles, type Files } from "./files.js";
import { type ForkRouteOptions, registerForkRoutes } from "./fork.js";
import {
  attestSourceProblem,
  checkoutRoot,
  defaultGit,
  type Git,
  goalLanding,
  isRef,
  isSha,
  namedBranch,
  resolveTip,
  revParse,
  unitBase,
  verifyAttest,
} from "./landing.js";
import { createModels, type Models } from "./models.js";
import type { Outcome, Projector } from "./projector.js";
import { isOriginRef, promoteNote, registerReviewRoutes } from "./review-actions.js";
import { createSessionStreams, type SessionStreams } from "./session-stream.js";
import type { SplitLauncher } from "./split.js";
import { readWorktreeDiff } from "./worktree-diff.js";

export const HOST = "127.0.0.1";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
};

export interface AppOptions {
  projector: Projector;
  /** Directory of the compiled SPA (`dist/client`). */
  staticDir?: string;
  /** Port the server is (or will be) on; used for Host/Origin checks. 0 = accept any port. */
  port?: () => number;
  heartbeatMs?: number;
  /** Test seam; defaults to a hub over `projector`. */
  sessionStreams?: SessionStreams;
  /** Test seam for read-only git. */
  git?: Git;
  /** Test seam for file roots. */
  files?: Files;
  /** Test seam for `pi --list-models`. */
  models?: Models;
  /** Test seam for the `pi --print` beautifier. */
  beautifyRunner?: BeautifyRunner;
  /** The Goal's `s` gesture: Split -> wave / subtasks and their bounded runners. */
  split?: SplitLauncher;
  /** Test seams for the `f` fork route (spawner, git, env). */
  fork?: Omit<ForkRouteOptions, "projector">;
}

const isString = (v: unknown): v is string => typeof v === "string";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function validAnchor(a: unknown): boolean {
  if (!isObj(a)) return false;
  const lines = (v: unknown) => isObj(v) && isNum(v.start) && isNum(v.end);
  const hunk = (v: unknown) => v === undefined || (isObj(v) && isString(v.header));
  const range = (v: unknown) =>
    v === undefined || (isObj(v) && isNum(v.startLine) && isNum(v.endLine));
  switch (a.type) {
    case "prose":
      return isString(a.turnId) && isNum(a.blockIndex) && range(a.range);
    case "code":
      return (
        isString(a.turnId) &&
        isNum(a.blockIndex) &&
        range(a.range) &&
        (a.lang === undefined || isString(a.lang))
      );
    case "diff":
      return (
        isString(a.turnId) &&
        isString(a.path) &&
        (a.side === "old" || a.side === "new") &&
        lines(a.lines) &&
        hunk(a.hunk) &&
        (a.toolCallIndex === undefined || isNum(a.toolCallIndex))
      );
    case "artifact":
      return (
        isString(a.turnId) &&
        isString(a.kind) &&
        isNum(a.index) &&
        (a.title === undefined || isString(a.title))
      );
    case "turn":
      return isString(a.turnId);
    case "worktree":
      return (
        isString(a.path) &&
        (a.side === "old" || a.side === "new") &&
        lines(a.lines) &&
        hunk(a.hunk) &&
        isString(a.base)
      );
    default:
      return false;
  }
}

function validComment(c: unknown): c is InlineComment {
  return (
    isObj(c) &&
    isString(c.id) &&
    isString(c.sessionKey) &&
    isString(c.quote) &&
    isString(c.body) &&
    isString(c.createdAt) &&
    (c.kind === null || ["issue", "suggestion", "question", "nit"].includes(c.kind as string)) &&
    validAnchor(c.anchor)
  );
}

function parseTarget(v: unknown): ActionTarget | null {
  const t = v as Record<string, unknown> | null;
  if (!t || typeof t !== "object") return null;
  if (t.kind === "mu" && isString(t.workstream) && isString(t.agent) && isString(t.harness))
    return { kind: "mu", workstream: t.workstream, agent: t.agent, harness: t.harness };
  if (t.kind === "murmur" && isString(t.jumpTarget))
    return { kind: "murmur", jumpTarget: t.jumpTarget };
  return null;
}

export function createApp(opts: AppOptions): Hono {
  const { projector } = opts;
  const app = new Hono();

  // DNS-rebinding + CSRF guard: only loopback Hosts; writes only from same-origin/no-Origin.
  app.use("*", async (c, next) => {
    const host = c.req.header("host") ?? "";
    const m = /^(127\.0\.0\.1|localhost|\[::1\])(?::(\d+))?$/.exec(host);
    const port = opts.port?.() ?? 0;
    if (!m || (port && m[2] !== String(port))) return c.json({ error: "bad host" }, 403);
    if (c.req.method !== "GET" && c.req.method !== "HEAD") {
      const origin = c.req.header("origin");
      if (origin !== undefined) {
        let ok = false;
        try {
          const u = new URL(origin);
          ok = u.protocol === "http:" && u.host === host;
        } catch {
          // "null" (sandboxed iframes) or malformed
        }
        if (!ok) return c.json({ error: "bad origin" }, 403);
      }
      const mediaType = (c.req.header("content-type") ?? "").split(";")[0]?.trim().toLowerCase();
      if (mediaType !== "application/json")
        return c.json({ error: "content-type must be application/json" }, 415);
    }
    await next();
  });

  const streams = opts.sessionStreams ?? createSessionStreams({ projector });

  const out = <T>(c: { json: (b: unknown, s?: 404 | 503) => Response }, r: Outcome<T>) =>
    r.ok ? c.json(r.data) : c.json({ error: r.message }, r.status);

  app.get("/api/health", async (c) => c.json(await projector.health()));

  app.get("/api/events", (c) =>
    streamSSE(c, async (stream) => {
      let last = "";
      const send = async (s: { generatedAt: string }) => {
        const { generatedAt: _t, ...rest } = s;
        const sig = JSON.stringify(rest);
        if (sig === last) return;
        last = sig;
        await stream.writeSSE({ event: "snapshot", data: JSON.stringify(s) });
      };
      let closed = false;
      const done = new Promise<void>((resolve) => {
        stream.onAbort(() => {
          closed = true;
          resolve();
        });
      });
      // Serialise writes; drop on error.
      let chain: Promise<unknown> = Promise.resolve();
      const unsub = projector.subscribe((s) => {
        chain = chain.then(() => (closed ? undefined : send(s))).catch(() => {});
      });
      // First frame immediately, even when nothing has changed since the last tick.
      projector
        .snapshot()
        .then((s) => {
          chain = chain.then(() => (closed ? undefined : send(s))).catch(() => {});
        })
        .catch(() => {});
      const hb = setInterval(() => {
        chain = chain.then(() => (closed ? undefined : stream.write(": hb\n\n"))).catch(() => {});
      }, opts.heartbeatMs ?? 15_000);
      await done;
      clearInterval(hb);
      unsub();
    }),
  );

  app.get("/api/graphs/:ws", async (c) => {
    const closed = ["1", "true"].includes(c.req.query("closed") ?? "");
    return out(c, await projector.graph(c.req.param("ws"), { closed }));
  });
  app.get("/api/goals", async (c) => {
    const limit = Number(c.req.query("limit"));
    return out(c, await projector.goals(Number.isInteger(limit) && limit > 0 ? { limit } : {}));
  });
  app.get("/api/goals/:ws/:id", async (c) =>
    out(c, await projector.goal(c.req.param("ws"), c.req.param("id"))),
  );
  const git = opts.git ?? defaultGit;
  const NAME = /^[a-z0-9_][a-z0-9_-]*$/;
  const absPath = (v: string | undefined) => (v?.startsWith("/") ? v : undefined);
  app.get("/api/goals/:ws/:id/landing", async (c) => {
    const g = await projector.goal(c.req.param("ws"), c.req.param("id"));
    if (!g.ok) return c.json({ error: g.message }, g.status);
    const repo = c.req.query("repo");
    const target = c.req.query("target");
    if ((repo && !absPath(repo)) || (target && !isRef(target)))
      return c.json({ error: "repo must be an absolute path and target a plain ref" }, 400);
    // The same guard inputs as Close: a split this server is still launching counts.
    const launching = opts.split?.inFlight(`${c.req.param("ws")}/${c.req.param("id")}`);
    return c.json(await goalLanding(git, projector, g.data, { repo, target, launching }));
  });
  app.post("/api/actions/attest-landed", async (c) => {
    const b = await body(c);
    if (
      !b ||
      !isString(b.workstream) ||
      !isString(b.task) ||
      !NAME.test(b.workstream) ||
      !NAME.test(b.task) ||
      !isString(b.repo) ||
      !isString(b.target) ||
      !isString(b.landed_sha) ||
      !isString(b.source_sha)
    )
      return bad(c, "need { workstream, task, repo, target, landed_sha, source_sha }");
    const refuse = (message: string) => c.json({ ok: false, code: "refused", message });
    if (!isSha(b.source_sha)) return bad(c, "source_sha must be a hex sha");
    // Attribute nothing to a path before git says which checkout it is.
    const repo = b.repo.startsWith("/") ? await checkoutRoot(git, b.repo) : null;
    if (!repo) return refuse(`${b.repo} is not a readable git checkout`);
    const v = await verifyAttest(git, { repo, ref: b.target, landed: b.landed_sha });
    if (!v.ok) return refuse(v.message);
    // Typed receipt, legacy note, or nothing: the CLI and the SDK must agree (slice 4 §5).
    const mode = await projector.landingWriteMode();
    if (mode.mode === "refused") return refuse(`landing not recorded: ${mode.reason}`);
    const unit = `${b.workstream}/${b.task}` as const;
    // Typed: the unit's folded completion is pinned FIRST. The source evidence below is resolved
    // for it, and mu's completion CAS refuses the receipt if a reopen/reclose moved it meanwhile
    // (never old evidence bound to a newer completion).
    const completion = mode.mode === "typed" ? await projector.landingCompletion(unit) : null;
    // Only a CLOSED/done unit claims landing. Bind the receipt to its source tip, resolved
    // server-side (live worktree, else the head mu recorded at agent close).
    const t = await projector.task(b.workstream, b.task);
    if (!t.ok) return refuse(`cannot read ${b.workstream}/${b.task}`);
    if (t.data.status !== "CLOSED" || t.data.substate !== "done")
      return refuse(`${b.workstream}/${b.task} is not closed done (${t.data.status})`);
    // The live owner by exact incarnation (its own workstream), never a namesake here.
    const ownerWs = t.data.ownerWorkstream;
    if (t.data.owner && !ownerWs)
      return refuse(`the owner ${t.data.owner} of ${b.workstream}/${b.task} has no exact identity`);
    const wt =
      t.data.owner && ownerWs
        ? await projector.agentWorktree(ownerWs, t.data.owner, t.data.ownerIncarnation)
        : null;
    const close = t.data.owner ? null : await projector.closeRecord(b.workstream, b.task);
    const tip = await resolveTip(git, { worktree: wt, close });
    const named = b.source_sha.toLowerCase();
    // The source is the resolved tip, else the one the user names. Either way it must be a
    // commit here, not the landed commit, and not at/behind the unit's known base (§6 rung 2).
    const source = tip?.sha ?? (await revParse(git, repo, named));
    if (!source) return refuse(`${b.source_sha} is not a commit in ${repo}`);
    const base = unitBase(tip, { worktree: wt, close });
    const problem = await attestSourceProblem(git, repo, {
      source,
      landed: b.landed_sha,
      base,
    });
    if (problem) return refuse(problem);
    if (!source.startsWith(named))
      return refuse(
        `source_sha ${b.source_sha} is not the unit's current tip ${source.slice(0, 12)}`,
      );
    if (mode.mode === "legacy")
      return c.json(
        await projector.landed(b.workstream, b.task, {
          unit: `${b.workstream}/${b.task}`,
          sourceSha: source,
          repo,
          ref: b.target,
          landed: b.landed_sha,
          verified: "attested",
        }),
      );
    // Typed: bind the receipt to the completion pinned above and pin the branch tip it was
    // checked against (mu re-verifies both inside its write, on the DB the probe verified).
    if (completion?.health.status !== "ok")
      return refuse(
        `cannot read ${unit}'s completion: ${completion?.health.message ?? completion?.health.status}`,
      );
    if (!completion.data) return refuse(`mu reports no current completion for ${unit}`);
    const fullRef = await namedBranch(git, repo, b.target);
    const targetSha = fullRef ? await revParse(git, repo, fullRef) : null;
    const landedSha = await revParse(git, repo, b.landed_sha);
    if (!fullRef || !targetSha || !landedSha)
      return refuse(`cannot pin ${b.target} and ${b.landed_sha} in ${repo}`);
    const baseSha = base ? await revParse(git, repo, base) : null;
    if (base && !baseSha) return refuse(`the unit's base ${base.slice(0, 12)} is not in ${repo}`);
    return c.json(
      await projector.recordLanding({
        workstream: b.workstream,
        unit: b.task,
        repo,
        target: fullRef,
        targetSha,
        completion: completion.data,
        sourceSha: source,
        landedSha,
        mode: "attested",
        ...(baseSha ? { baseSha } : {}),
        dbPath: mode.dbPath,
      }),
    );
  });
  app.post("/api/actions/join", async (c) => {
    const b = await body(c);
    if (
      !b ||
      !isString(b.workstream) ||
      !isString(b.task) ||
      !NAME.test(b.workstream) ||
      !NAME.test(b.task)
    )
      return bad(c, "need { workstream, task, setId, parents, dispositions, evidence, rationale }");
    // A structured decision (slice 4), or JOIN [v1] text (a legacy installation only: the
    // projector refuses text where mu records typed decisions).
    const structured =
      isString(b.setId) &&
      Array.isArray(b.parents) &&
      Array.isArray(b.dispositions) &&
      Array.isArray(b.evidence) &&
      isString(b.rationale);
    if (!structured && !isString(b.text))
      return bad(c, "need { workstream, task, setId, parents, dispositions, evidence, rationale }");
    const req: string | DecisionSubmission = structured
      ? {
          setId: b.setId as string,
          parents: b.parents as string[],
          dispositions: b.dispositions as DecisionSubmission["dispositions"],
          evidence: b.evidence as DecisionSubmission["evidence"],
          rationale: b.rationale as string,
        }
      : (b.text as string);
    // Completeness, parents / supersedes, the candidates' worktrees (resolved server-side from
    // mu; a client-named repo proves nothing), the write mode and the retry check all run
    // inside the Goal's serialisation in the projector.
    return c.json(
      await projector.join(b.workstream, b.task, req, async (path) => {
        // Explicit modes: a repo's status.showUntrackedFiles=no or a submodule ignore
        // setting must not hide a new file from the dirty check.
        const st = await git(path, [
          "-c",
          "status.showUntrackedFiles=all",
          "status",
          "--porcelain",
          "--untracked-files=all",
          "--ignore-submodules=none",
        ]).catch(() => null);
        if (st?.code !== 0) return "unknown";
        return st.stdout.trim() === "" ? "clean" : "dirty";
      }),
    );
  });
  app.post("/api/actions/close", async (c) => {
    const b = await body(c);
    if (!b || !isString(b.workstream) || !isString(b.task) || !NAME.test(b.workstream))
      return bad(c, "need { workstream, task, evidence?, as?, why?, repo?, target? }");
    const strOpt = (v: unknown) => (isString(v) && v.trim() !== "" ? v : undefined);
    const repoIn = strOpt(b.repo);
    if (repoIn && !absPath(repoIn)) return bad(c, "repo must be an absolute path");
    const ws = b.workstream;
    const task = b.task;
    const guardAndClose = async (): Promise<ActionResult> => {
      const g = await projector.goal(ws, task);
      // An unreadable goal proves nothing: refuse rather than close unguarded.
      const reasons = g.ok
        ? await goalLanding(git, projector, g.data, {
            repo: repoIn,
            target: strOpt(b.target),
            launching: opts.split?.inFlight(`${ws}/${task}`),
          }).then((gl) => (gl.guard.ok ? [] : gl.guard.reasons))
        : [`goal unreadable: ${g.message}`];
      if (reasons.length)
        return {
          ok: false,
          code: "refused",
          message: `mural guard: ${reasons.join("; ")}`,
          data: { reasons },
        };
      return projector.closeTask({
        workstream: ws,
        task,
        ...(isString(b.as) ? { as: b.as } : {}),
        ...(isString(b.evidence) ? { evidence: b.evidence } : {}),
        ...(isString(b.why) ? { why: b.why } : {}),
      });
    };
    // A split launch on this Goal in this server (LAUNCH written, calls not registered yet) is
    // invisible to mu's --if-ready: the launcher fences the Close against it (S3).
    return c.json(
      await (opts.split ? opts.split.fenceClose(`${ws}/${task}`, guardAndClose) : guardAndClose()),
    );
  });
  app.get("/api/tasks/:ws/:id", async (c) =>
    out(c, await projector.task(c.req.param("ws"), c.req.param("id"))),
  );
  const models = opts.models ?? createModels();
  app.get("/api/models", async (c) => {
    try {
      return c.json(await models.list());
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 503);
    }
  });
  app.post("/api/tasks/:ws/:id/beautify", async (c) => {
    const t = await projector.task(c.req.param("ws"), c.req.param("id"));
    if (!t.ok) return c.json({ error: t.message }, t.status);
    const r = await beautifyTask(t.data, opts.beautifyRunner);
    return r.ok ? c.json(r) : c.json({ error: r.message }, 502);
  });
  app.get("/api/sessions/:key/events", async (c) => {
    const key = c.req.param("key");
    const known = await projector.session(key);
    if (!known.ok) return c.json({ error: known.message }, known.status);
    return streamSSE(c, async (stream) => {
      let closed = false;
      let unsub: (() => void) | null = null;
      const done = new Promise<void>((resolve) => {
        stream.onAbort(() => {
          closed = true;
          unsub?.();
          resolve();
        });
      });
      let chain: Promise<unknown> = Promise.resolve();
      const u = await streams.subscribe(key, (ev) => {
        chain = chain
          .then(() =>
            closed ? undefined : stream.writeSSE({ event: "session", data: JSON.stringify(ev) }),
          )
          .catch(() => {});
      });
      if (!u) return;
      unsub = u;
      if (closed) u();
      const hb = setInterval(() => {
        chain = chain.then(() => (closed ? undefined : stream.write(": hb\n\n"))).catch(() => {});
      }, opts.heartbeatMs ?? 15_000);
      await done;
      clearInterval(hb);
      u();
    });
  });
  app.get("/api/worktrees/:ws/:agent/diff", async (c) => {
    const cwd = await projector.agentCwd(c.req.param("ws"), c.req.param("agent"));
    if (!cwd) return c.json({ error: "unknown agent" }, 404);
    const r = await readWorktreeDiff(cwd, {
      summary: ["1", "true"].includes(c.req.query("summary") ?? ""),
    });
    return r.ok ? c.json(r.data) : c.json({ error: r.message }, r.status);
  });
  app.get("/api/sessions/:key", async (c) => out(c, await projector.session(c.req.param("key"))));

  const bytes = (
    c: { body: (b: Uint8Array, s: 200, h: Record<string, string>) => Response },
    r: Outcome<{ mime: string; data: Buffer }>,
  ) =>
    r.ok
      ? c.body(new Uint8Array(r.data.data), 200, {
          "content-type": r.data.mime,
          "x-content-type-options": "nosniff",
          "content-security-policy": "sandbox",
          "cache-control": "private, max-age=60",
          "cross-origin-resource-policy": "same-origin",
        })
      : (c as unknown as { json: (b: unknown, s: number) => Response }).json(
          { error: r.message },
          r.status,
        );

  app.get("/api/sessions/:key/blob/:nodeId/:n", async (c) =>
    bytes(
      c as never,
      await projector.blob(c.req.param("key"), c.req.param("nodeId"), Number(c.req.param("n"))),
    ),
  );
  app.get("/api/assets", async (c) => {
    const path = c.req.query("path");
    if (!path) return c.json({ error: "path required" }, 400);
    return bytes(c as never, await projector.asset(path));
  });
  const files = opts.files ?? createFiles();
  app.get("/api/files", async (c) => {
    const path = c.req.query("path");
    if (!path) return c.json({ error: "path required" }, 400);
    const key = c.req.query("session");
    const cwd = key ? await projector.sessionCwd(key) : null;
    const r = files.info(path, cwd, c.req.query("base") ?? null);
    return r.ok ? c.json(r.data) : c.json({ error: r.message }, r.status);
  });
  app.get("/artifact/:rootId/*", (c) => {
    const prefix = `/artifact/${c.req.param("rootId")}/`;
    let rel: string;
    try {
      rel = decodeURIComponent(c.req.path.slice(prefix.length));
    } catch {
      return c.json({ error: "bad path" }, 403);
    }
    const hardening = {
      "content-security-policy": "sandbox allow-scripts",
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
    };
    const r = files.artifact(c.req.param("rootId"), rel);
    if (!r.ok) return c.json({ error: r.message }, r.status, hardening);
    return c.body(new Uint8Array(r.data.data), 200, { "content-type": r.data.mime, ...hardening });
  });
  app.get("/api/search", async (c) =>
    c.json(
      await projector.search(c.req.query("q") ?? "", c.req.query("scope"), c.req.query("target")),
    ),
  );

  const body = async (c: { req: { json: () => Promise<unknown> } }) => {
    try {
      const b = await c.req.json();
      return b && typeof b === "object" ? (b as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  };
  const bad = (c: { json: (b: unknown, s: 400) => Response }, msg: string) =>
    c.json({ ok: false, code: "usage", message: msg }, 400);

  app.post("/api/actions/send", async (c) => {
    const b = await body(c);
    const t = parseTarget(b?.target);
    if (!b || !t || !isString(b.text)) return bad(c, "need { target, text }");
    return c.json(await projector.send(t, b.text));
  });
  app.post("/api/actions/answer", async (c) => {
    const b = await body(c);
    const t = parseTarget(b?.target);
    if (!b || !t || !Array.isArray(b.keys) || !b.keys.every(isString))
      return bad(c, "need { target, keys: string[] }");
    return c.json(await projector.answer(t, b.keys as string[]));
  });
  app.post("/api/actions/abort", async (c) => {
    const b = await body(c);
    const t = parseTarget(b?.target);
    if (!t) return bad(c, "need { target }");
    return c.json(await projector.abort(t));
  });
  app.post("/api/actions/jump", async (c) => {
    const b = await body(c);
    if (!b || !isString(b.jumpTarget) || (b.client !== undefined && !isString(b.client)))
      return bad(c, "need { jumpTarget, client? }");
    return c.json(await projector.jump(b.jumpTarget, b.client as string | undefined));
  });
  app.post("/api/actions/feedback", async (c) => {
    const b = await body(c);
    const t = parseTarget(b?.target);
    if (
      !b ||
      !t ||
      !Array.isArray(b.comments) ||
      !b.comments.every(validComment) ||
      (b.note !== undefined && !isString(b.note))
    )
      return bad(c, "need { target, comments, note? }");
    return c.json(
      await projector.feedback(t, b.comments as InlineComment[], b.note as string | undefined),
    );
  });

  const str = (v: unknown): v is string => isString(v) && v.trim() !== "";
  // LAUNCH / JOIN / LANDED [v1] are written only through their dedicated, validating routes.
  const reserved = (c: { json: (b: unknown) => Response }) =>
    c.json({
      ok: false,
      code: "refused",
      message: "line 1 is a reserved mural convention (LAUNCH/JOIN/LANDED [v1]); use its route",
    });
  const opt = (v: unknown) => v === undefined || isString(v);

  app.post("/api/actions/task-note", async (c) => {
    const b = await body(c);
    if (
      !b ||
      !str(b.workstream) ||
      !str(b.task) ||
      !str(b.text) ||
      !(b.review === undefined || typeof b.review === "boolean")
    )
      return bad(c, "need { workstream, task, text, review? }");
    if (isReservedNote(b.text)) return reserved(c);
    return c.json(await projector.taskNote(b.workstream, b.task, b.text, b.review === true));
  });
  app.post("/api/actions/model", async (c) => {
    const b = await body(c);
    const t = parseTarget(b?.target);
    if (!b || !t || !str(b.model) || !opt(b.effort))
      return bad(c, "need { target, model, effort? }");
    return c.json(await projector.model(t, b.model, b.effort as string | undefined));
  });
  // Slice 3 "Continue here & send": move a live idle pi agent to a historical /tree entry (pi's
  // navigateTree over mu's ctl socket), then send `text` on that branch.
  app.post("/api/actions/navigate", async (c) => {
    const b = await body(c);
    const t = parseTarget(b?.target);
    // Always with text: pi writes nothing to the session file for a bare move, so mural (which
    // reads the file) would keep showing the old branch as active while pi sits on another.
    if (!b || !t || !str(b.entryId) || !str(b.text))
      return bad(c, "need { target, entryId, text } (Continue here always sends a message)");
    return c.json(await projector.navigate(t, b.entryId, b.text));
  });
  app.post("/api/actions/promote", async (c) => {
    const b = await body(c);
    if (!b || !str(b.workstream) || !str(b.goal) || !str(b.id) || !str(b.title) || !opt(b.note))
      return bad(c, "need { workstream, goal, id, title, note?, spawn?, origin? }");
    if (isString(b.note) && isReservedNote(b.note)) return reserved(c);
    // `p` Promote an arm (spec §2.2): the origin goes in the note; an arm is never dispatched.
    if (b.origin !== undefined && !isOriginRef(b.origin)) return bad(c, "origin must be a ref");
    if (b.origin !== undefined && b.spawn !== undefined)
      return c.json({ ok: false, code: "refused", message: "a promoted arm is never dispatched" });
    const note = isOriginRef(b.origin)
      ? await promoteNote(projector, b.workstream, b.goal, b.origin, b.note as string | undefined)
      : b.note;
    let spawn: PromoteSpec["spawn"];
    if (b.spawn !== undefined) {
      const s = b.spawn;
      const p = isObj(s) ? s.placement : null;
      const okPlacement =
        isObj(p) &&
        (p.kind === "local" || ((p.kind === "mule" || p.kind === "host") && str(p.host)));
      if (!isObj(s) || !str(s.agent) || !okPlacement || !opt(s.model) || !opt(s.effort))
        return bad(c, "spawn needs { agent, placement: {kind, host?}, model?, effort? }");
      const place = p as { kind: "local" | "mule" | "host"; host?: string };
      spawn = {
        agent: s.agent,
        placement:
          place.kind === "local"
            ? { kind: "local" }
            : { kind: place.kind, host: place.host as string },
        ...(isString(s.model) ? { model: s.model } : {}),
        ...(isString(s.effort) ? { effort: s.effort } : {}),
      };
    }
    return c.json(
      await projector.promote({
        workstream: b.workstream,
        goal: b.goal,
        id: b.id,
        title: b.title,
        ...(isString(note) ? { note } : {}),
        ...(spawn ? { spawn } : {}),
      }),
    );
  });
  // `?goal=<ws>/<id>`: the runner state (errors included) of that Goal only, same shape.
  app.get("/api/split/status", (c) =>
    opts.split
      ? c.json(opts.split.status(c.req.query("goal") || undefined))
      : c.json({ error: "split runner not configured" }, 503),
  );
  app.post("/api/actions/split", async (c) => {
    const b = await body(c);
    if (b?.mode === "wave" || b?.mode === "subtasks")
      return c.json(
        opts.split
          ? await opts.split.launch(b)
          : { ok: false, code: "unsupported", message: "split runner not configured" },
      );
    const ok =
      b &&
      str(b.workstream) &&
      str(b.parent) &&
      opt(b.note) &&
      Array.isArray(b.tasks) &&
      b.tasks.every((t) => isObj(t) && str(t.id) && str(t.title));
    if (!ok) return bad(c, "need { workstream, parent, tasks: {id, title}[], note? }");
    if (isString(b.note) && isReservedNote(b.note)) return reserved(c);
    return c.json(
      await projector.split({
        workstream: b.workstream as string,
        parent: b.parent as string,
        tasks: (b.tasks as { id: string; title: string }[]).map((t) => ({
          id: t.id,
          title: t.title,
        })),
        ...(isString(b.note) ? { note: b.note } : {}),
      }),
    );
  });
  app.post("/api/actions/accept", async (c) => {
    const b = await body(c);
    if (!b || !str(b.workstream) || !str(b.goal) || !str(b.source) || !str(b.decision))
      return bad(c, "need { workstream, goal, source, decision }");
    return c.json(
      await projector.accept({
        workstream: b.workstream,
        goal: b.goal,
        source: b.source,
        decision: b.decision,
      }),
    );
  });

  registerReviewRoutes(app, projector);
  const split = opts.split;
  registerForkRoutes(app, {
    git,
    // mu's action journal for every fork, pinned or not (a pinned fork's fence lends its own).
    ...(projector.readActionReceipt ? { readActionReceipt: projector.readActionReceipt } : {}),
    ...opts.fork,
    projector,
    ...(split
      ? {
          fence: (goal, label, fn) => split.fenceLaunch(goal, label, fn),
          signal: () => split.signal,
        }
      : {}),
  });

  app.all("/api/*", (c) => c.json({ error: "not found" }, 404));

  // Static SPA with index.html fallback for client routes.
  if (opts.staticDir) {
    const root = resolve(opts.staticDir);
    app.get("*", async (c) => {
      let decoded: string;
      try {
        decoded = decodeURIComponent(c.req.path);
      } catch {
        return c.text("bad request", 400);
      }
      const rel = normalize(decoded).replace(/^[/\\]+/, "");
      let file = join(root, rel);
      if (file !== root && !file.startsWith(root + sep)) return c.text("forbidden", 403);
      try {
        if (!(await stat(file)).isFile()) throw new Error("dir");
      } catch {
        if (extname(rel)) return c.text("not found", 404);
        file = join(root, "index.html");
      }
      try {
        const data = await readFile(file);
        return c.body(new Uint8Array(data), 200, {
          "content-type": MIME[extname(file)] ?? "application/octet-stream",
          "x-content-type-options": "nosniff",
        });
      } catch {
        return c.text("SPA not built; run `npm run build`", 404);
      }
    });
  }
  return app;
}

export interface RunningServer {
  port: number;
  url: string;
  close(): Promise<void>;
}

/** Binds strictly to 127.0.0.1. `port: 0` picks a free port. */
export function startServer(
  opts: Omit<AppOptions, "port"> & { port: number },
): Promise<RunningServer> {
  return new Promise((resolve, reject) => {
    let actual = opts.port;
    const streams = opts.sessionStreams ?? createSessionStreams({ projector: opts.projector });
    const app = createApp({ ...opts, sessionStreams: streams, port: () => actual });
    const server = serve(
      { fetch: app.fetch, port: opts.port, hostname: HOST },
      (info: AddressInfo) => {
        actual = info.port;
        resolve({
          port: info.port,
          url: `http://${HOST}:${info.port}`,
          close: () =>
            new Promise<void>((res) => {
              streams.close();
              server.close(() => res());
              // @ts-expect-error node >=18.2
              server.closeAllConnections?.();
            }),
        });
      },
    );
    server.on("error", reject);
  });
}
