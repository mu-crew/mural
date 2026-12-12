import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const words = (s) => s.split(/\s+/).filter(Boolean).length;
const ls = (d) => readdirSync(join(root, d)).filter((f) => f.endsWith(".md")).sort();
const frontmatter = (s) => {
  const m = s.match(/^---\n([\s\S]*?)\n---\n/);
  assert.ok(m, "missing frontmatter");
  return m[1];
};
// Strict-enough parser: top-level `key: value` (value may be quoted, or `>-`/`|` block).
const parseFm = (fm) => {
  const out = {};
  const lines = fm.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const m = l.match(/^([\w-]+):\s*(.*)$/);
    assert.ok(m, `malformed frontmatter line: ${l}`);
    let v = m[2].trim();
    if (/^[>|][+-]?$/.test(v)) {
      const body = [];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) body.push(lines[++i].trim());
      v = body.join(" ");
    }
    if (/^["']/.test(v)) {
      const q = v[0];
      assert.ok(v.length > 1 && v.endsWith(q), `unclosed quote: ${l}`);
      v = v.slice(1, -1);
    } else if (/^\[/.test(v)) {
      assert.ok(v.endsWith("]"), `unclosed bracket: ${l}`);
    } else if (/^\{/.test(v)) {
      assert.ok(v.endsWith("}"), `unclosed brace: ${l}`);
    } else if (!/^[>|][+-]?$/.test(m[2].trim())) {
      assert.ok(!/:\s/.test(v), `unquoted colon in YAML value: ${l}`);
    }
    assert.ok(v.length > 0, `empty value: ${m[1]}`);
    out[m[1]] = v;
  }
  return out;
};
const mdLinks = (s) => [...s.matchAll(/\[([^\]]+)\]\(([^)\s]+)\)/g)].map((m) => m[2]);

const skill = read("skills/mural/SKILL.md");
const recipes = ls("skills/mural/recipes");
const prompts = ls("prompts");

test("word budgets", () => {
  assert.ok(words(skill) <= 500, `SKILL.md ${words(skill)} > 500`);
  assert.ok(recipes.length > 0 && prompts.length > 0);
  for (const r of recipes) {
    const n = words(read(`skills/mural/recipes/${r}`));
    assert.ok(n <= 400, `${r} ${n} > 400`);
  }
  for (const p of prompts) {
    const n = words(read(`prompts/${p}`));
    assert.ok(n <= 80, `${p} ${n} > 80`);
  }
});

test("frontmatter", () => {
  const fm = parseFm(frontmatter(skill));
  assert.ok(fm.name && fm.description);
  for (const p of prompts) {
    const f = parseFm(frontmatter(read(`prompts/${p}`)));
    assert.ok(f.description, `${p} description`);
    assert.ok(f["argument-hint"], `${p} argument-hint`);
  }
});

test("recipe links are bidirectional", () => {
  const links = mdLinks(skill);
  for (const r of recipes) {
    assert.ok(links.includes(`recipes/${r}`), `SKILL.md has no markdown link to recipes/${r}`);
  }
  for (const l of links.filter((l) => !/^https?:\/\//.test(l) && !l.startsWith("#"))) {
    assert.ok(existsSync(join(root, "skills/mural", l)), `SKILL.md -> broken ${l}`);
  }
  assert.deepEqual(
    prompts.map((p) => p.replace(/^mural-/, "")),
    recipes,
    "prompts and recipes must match 1:1 (mural-<name>.md <-> recipes/<name>.md)",
  );
  for (const p of prompts) {
    assert.match(p, /^mural-[\w-]+\.md$/, `${p} naming`);
    const name = p.replace(/^mural-/, "");
    const refs = [...read(`prompts/${p}`).matchAll(/recipes\/([^\s`'"()]+)/g)].map((m) => m[1]);
    assert.deepEqual([...new Set(refs)], [name], `${p} must reference only recipes/${name}`);
  }
  for (const r of recipes) {
    for (const l of mdLinks(read(`skills/mural/recipes/${r}`)).filter((l) => l.endsWith(".md"))) {
      assert.ok(existsSync(join(root, "skills/mural/recipes", l)), `${r} -> broken ${l}`);
    }
  }
});

test("package.json paths and no dependencies", () => {
  const pkg = JSON.parse(read("package.json"));
  for (const k of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
    assert.equal(Object.keys(pkg[k] ?? {}).length, 0, k);
  }
  for (const p of pkg.pi.skills) assert.ok(existsSync(join(root, p, "mural/SKILL.md")), p);
  const matched = new Set();
  for (const p of pkg.pi.prompts) {
    const m = p.match(/^\.\/([\w-]+)\/\*(\.[\w]+)$/);
    assert.ok(m, `unsupported prompts glob ${p}`);
    for (const f of readdirSync(join(root, m[1]))) if (f.endsWith(m[2])) matched.add(f);
  }
  assert.deepEqual([...matched].sort(), prompts, "pi.prompts glob must match exactly the prompt files");
});
