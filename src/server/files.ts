// Read-only file preview + artifact serving. Every path is realpath'd and must sit inside an
// allowed root (session cwd, agent worktree, non-secret ~/.pi/agent subdirs, mu delegate-sessions
// and worktrees); roots are exposed only as per-process random ids, never raw paths. Roots that
// are "/", $HOME or an ancestor of $HOME are dropped, and a deny-list hides secret-looking files.
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync, realpathSync, type Stats, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { FileInfo } from "../shared/types.js";

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_TEXT_BYTES = 1024 * 1024;

export type FileResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: 403 | 404; message: string };

const LANG: Record<string, string> = {
  ".ts": "typescript",
  ".tsx": "tsx",
  ".js": "javascript",
  ".jsx": "jsx",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".json": "json",
  ".css": "css",
  ".scss": "scss",
  ".py": "python",
  ".rs": "rust",
  ".go": "go",
  ".java": "java",
  ".c": "c",
  ".h": "c",
  ".cpp": "cpp",
  ".hpp": "cpp",
  ".rb": "ruby",
  ".sh": "bash",
  ".bash": "bash",
  ".zsh": "bash",
  ".yml": "yaml",
  ".yaml": "yaml",
  ".toml": "toml",
  ".sql": "sql",
  ".xml": "xml",
  ".diff": "diff",
  ".patch": "diff",
  ".txt": "text",
  ".log": "text",
  ".csv": "text",
  ".ini": "ini",
};

const IMAGE: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".bmp": "image/bmp",
  ".ico": "image/x-icon",
  ".avif": "image/avif",
};

const OTHER_MIME: Record<string, string> = {
  ".md": "text/markdown; charset=utf-8",
  ".markdown": "text/markdown; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
  ".pdf": "application/pdf",
};

export function classify(file: string): { kind: FileInfo["kind"]; lang?: string; mime: string } {
  const ext = extname(file).toLowerCase();
  if (ext === ".md" || ext === ".markdown")
    return { kind: "markdown", lang: "markdown", mime: OTHER_MIME[ext] as string };
  if (ext === ".html" || ext === ".htm")
    return { kind: "html", lang: "html", mime: OTHER_MIME[ext] as string };
  if (IMAGE[ext]) return { kind: "image", mime: IMAGE[ext] };
  const lang = LANG[ext];
  if (lang) return { kind: "code", lang, mime: OTHER_MIME[ext] ?? "text/plain; charset=utf-8" };
  return { kind: "binary", mime: OTHER_MIME[ext] ?? "application/octet-stream" };
}

const inside = (root: string, real: string) =>
  real === root || real.startsWith(root.endsWith(sep) ? root : root + sep);

const real = (p: string): string | null => {
  try {
    return realpathSync(p);
  } catch {
    return null;
  }
};

const DENY_NAME = [
  /^\.env/,
  /\.pem$/,
  /\.key$/,
  /^id_/,
  /^auth\.json$/,
  /^mcp\.json$/,
  /\.db$/,
  /\.db-wal$/,
  /\.db-shm$/,
];
const DENY_SEGMENT = new Set([".git", ".ssh"]);

/** True when a resolved path hits the secret deny-list (by basename or any segment). */
export function denied(p: string): boolean {
  const parts = p
    .split(/[\\/]/)
    .filter(Boolean)
    .map((s) => s.toLowerCase());
  if (parts.some((s) => DENY_SEGMENT.has(s))) return true;
  const base = parts[parts.length - 1] ?? "";
  return DENY_NAME.some((re) => re.test(base));
}

/** Never expose "/", $HOME, or anything containing $HOME as a root. */
export function isTooBroadRoot(r: string, home: string = homedir()): boolean {
  return r === sep || inside(r, real(home) ?? home);
}

export interface FilesOptions {
  /** Defaults to `~/.pi/agent`. */
  piAgentDir?: string;
  /** Defaults to mu's state dir (`MU_DB_PATH` dir, `MU_STATE_DIR`, else `$XDG_STATE_HOME/mu5`). */
  stateDir?: string;
  env?: NodeJS.ProcessEnv;
  /** Defaults to `os.homedir()`. */
  home?: string;
}

export interface Files {
  /** `path` may be absolute, `~/`, or relative to `cwd`. `cwd` also covers the agent worktree. */
  /** `base`: directory of the referring artifact; relative paths try it before `cwd`. */
  info(path: string, cwd: string | null, base?: string | null): FileResult<FileInfo>;
  /** Raw bytes for `/artifact/<rootId>/<relpath>`. */
  artifact(rootId: string, relpath: string): FileResult<{ mime: string; data: Buffer }>;
}

export function createFiles(opts: FilesOptions = {}): Files {
  const env = opts.env ?? process.env;
  const home = opts.home ?? homedir();
  const stateDir =
    opts.stateDir ??
    (env.MU_DB_PATH
      ? dirname(env.MU_DB_PATH)
      : (env.MU_STATE_DIR ?? join(env.XDG_STATE_HOME || join(home, ".local", "state"), "mu5")));
  const piDir = opts.piAgentDir ?? join(home, ".pi", "agent");
  const fixed = [
    ...["sessions", "skills", "prompts"].map((d) => join(piDir, d)),
    ...["delegate-sessions", "worktrees"].map((d) => join(stateDir, d)),
  ];
  const realHome = real(home) ?? home;
  // Never expose "/", $HOME, or anything containing $HOME.
  const tooBroad = (r: string) => isTooBroadRoot(r, realHome);
  // rootId -> realpath root, and back; random per process, only ever issued by us.
  const issued = new Map<string, string>();
  const ids = new Map<string, string>();
  const idOf = (root: string) => {
    let id = ids.get(root);
    if (!id) {
      id = randomBytes(12).toString("hex");
      ids.set(root, id);
      issued.set(id, root);
    }
    return id;
  };
  const rootsFor = (cwd: string | null) =>
    [...(cwd ? [cwd] : []), ...fixed].flatMap((r) => {
      const rr = real(r);
      return rr && !tooBroad(rr) ? [rr] : [];
    });

  /** Realpath + root containment + regular file + size. */
  function check(
    file: string,
    roots: string[],
  ): FileResult<{ real: string; root: string; size: number }> {
    const rp = real(file);
    if (!rp) return { ok: false, status: 404, message: "not found" };
    const root = roots.find((r) => inside(r, rp));
    if (!root) return { ok: false, status: 403, message: "outside allowed roots" };
    if (denied(rp)) return { ok: false, status: 403, message: "denied" };
    let st: Stats;
    try {
      st = statSync(rp);
    } catch {
      return { ok: false, status: 404, message: "not found" };
    }
    if (!st.isFile()) return { ok: false, status: 404, message: "not a regular file" };
    if (st.size > MAX_FILE_BYTES) return { ok: false, status: 403, message: "file too large" };
    return { ok: true, data: { real: rp, root, size: st.size } };
  }

  return {
    info(path, cwd, docDir) {
      let p = path.trim();
      if (!p || p.includes("\0")) return { ok: false, status: 404, message: "not found" };
      if (p === "~") p = home;
      else if (p.startsWith("~/")) p = join(home, p.slice(2));
      // Doc-relative first (a link inside an artifact), but only a candidate that passes the
      // full root / deny-list / file check is taken. Anything else falls through to the cwd
      // lookup exactly like a missing file, so `base` reveals nothing outside allowed roots.
      const fromBase = !isAbsolute(p) && docDir && isAbsolute(docDir) ? resolve(docDir, p) : null;
      if (fromBase && check(fromBase, rootsFor(cwd)).ok) p = fromBase;
      if (!isAbsolute(p)) {
        if (!cwd) return { ok: false, status: 404, message: "no session cwd for relative path" };
        const direct = resolve(cwd, p);
        if (real(direct)) {
          p = direct;
        } else {
          // Multi-repo workspace fallback: check 1-level child dirs under cwd (still strictly inside cwd root).
          let found: string | null = null;
          try {
            const entries = readdirSync(cwd, { withFileTypes: true }).slice(0, 60);
            for (const ent of entries) {
              if (!ent.isDirectory() || ent.name.startsWith(".") || ent.name === "node_modules")
                continue;
              const cand = resolve(cwd, ent.name, p);
              if (real(cand)) {
                found = cand;
                break;
              }
            }
          } catch {
            // unreadable cwd
          }
          p = found ?? direct;
        }
      }
      const r = check(p, rootsFor(cwd));
      if (!r.ok) return r;
      const { real: rp, root, size } = r.data;
      const c = classify(rp);
      const base: FileInfo = {
        path: rp,
        kind: c.kind,
        ...(c.lang ? { lang: c.lang } : {}),
        size,
        mime: c.mime,
        truncated: false,
        rawUrl: `/artifact/${idOf(root)}/${relative(root, rp).split(sep).map(encodeURIComponent).join("/")}`,
      };
      if (c.kind === "markdown" || c.kind === "html" || c.kind === "code") {
        try {
          const buf = readFileSync(rp);
          base.truncated = buf.length > MAX_TEXT_BYTES;
          base.text = buf.subarray(0, MAX_TEXT_BYTES).toString("utf8");
        } catch {
          return { ok: false, status: 404, message: "unreadable" };
        }
      }
      return { ok: true, data: base };
    },

    artifact(rootId, relpath) {
      const root = issued.get(rootId);
      if (!root) return { ok: false, status: 404, message: "unknown root" };
      const parts = relpath.split(/[\\/]/);
      if (!relpath || relpath.includes("\0") || parts.includes(".."))
        return { ok: false, status: 403, message: "bad path" };
      const r = check(join(root, relpath), [root]);
      if (!r.ok) return r;
      try {
        return {
          ok: true,
          data: { mime: classify(r.data.real).mime, data: readFileSync(r.data.real) },
        };
      } catch {
        return { ok: false, status: 404, message: "unreadable" };
      }
    },
  };
}
