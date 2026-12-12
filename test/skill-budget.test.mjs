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
const hasKey = (fm, k) => new RegExp(`^${k}:\\s*\\S`, "m").test(fm);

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
  const fm = frontmatter(skill);
  assert.ok(hasKey(fm, "name") && hasKey(fm, "description"));
  for (const p of prompts) {
    const f = frontmatter(read(`prompts/${p}`));
    assert.ok(hasKey(f, "description"), `${p} description`);
    assert.ok(hasKey(f, "argument-hint"), `${p} argument-hint`);
  }
});

test("recipe links are bidirectional", () => {
  for (const r of recipes) {
    assert.ok(skill.includes(`recipes/${r}`), `SKILL.md does not link ${r}`);
  }
  const sources = [["SKILL.md", skill], ...prompts.map((p) => [p, read(`prompts/${p}`)])];
  for (const [name, text] of sources) {
    for (const m of text.matchAll(/recipes\/([\w.-]+\.md)/g)) {
      assert.ok(existsSync(join(root, "skills/mural/recipes", m[1])), `${name} -> missing ${m[1]}`);
    }
  }
});

test("package.json paths and no dependencies", () => {
  const pkg = JSON.parse(read("package.json"));
  for (const k of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
    assert.equal(Object.keys(pkg[k] ?? {}).length, 0, k);
  }
  for (const p of pkg.pi.skills) assert.ok(existsSync(join(root, p)), p);
  for (const p of pkg.pi.prompts) {
    const dir = p.replace(/\/?\*.*$/, "");
    assert.ok(existsSync(join(root, dir)), p);
  }
});
