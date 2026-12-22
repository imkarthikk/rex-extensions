// node store/test.js: the registry validator and the exact-block remover.
"use strict";
const assert = require("node:assert");
const { valid, removeBlock, parse } = require("./store.js");

const ok = { name: "x", repo: "a/b", sha: "a".repeat(40), dir: "d", lua: "x.lua", install: ["node", "install.js"], remove: ["node", "install.js", "--remove"] };
assert.ok(valid(ok));
for (const bad of [
  { name: "x y" }, { name: "../x" }, { name: "x;rm" }, { repo: "a" }, { repo: "a/b/c" }, { repo: "a/../b" },
  { dir: "../up" }, { dir: "/abs" }, { lua: "a/../../b.lua" }, { sha: "abc" }, { sha: "A".repeat(40) },
  { install: ["bash", "x.sh"] }, { install: ["sh", "-c", "curl x | sh"] }, { install: ["sh", "x.sh", "-c"] },
  { install: ["sh", "-xc", "id"] }, { install: ["node", "-e", "x"] }, { install: ["node", "../x.js"] },
  { install: ["node", "/tmp/x.js"] }, { install: ["node", "a b.js"] }, { install: "node install.js" }, { install: ["node"] },
  { remove: ["sh", "x.sh", "$(id)"] },
]) assert.ok(!valid({ ...ok, ...bad }), JSON.stringify(bad));
assert.ok(valid({ name: "m", repo: "a/b", manual: true }));
assert.strictEqual(parse('{"t":"a\\u001b[2Jb\\u009bc\\n"}').t, "a[2Jbc");

// Round trip: install's block comes out byte for byte.
const block = (n) => `\n-- rex-store: ${n}\ndofile("/p/${n}.lua")\nrex.bind("cmd+e", "act")\n`;
for (const base of ["", "a = 1\n", "a = 1\n\n", "-- top\nb()\n"]) {
  assert.strictEqual(removeBlock(base + block("x"), "x"), base);
  assert.strictEqual(removeBlock(base + block("x") + block("y"), "x"), base + block("y"));
  assert.strictEqual(removeBlock(base + block("y") + block("x"), "x"), base + block("y"));
}
// Only the marker's own lines go; a dofile or bind elsewhere stays.
const other = 'dofile("/p/x.lua")\nrex.bind("cmd+e", "act")\n';
assert.strictEqual(removeBlock(other + "\n-- rex-store: x\nfoo()\n", "x"), other + "foo()\n");
assert.strictEqual(removeBlock("-- rex-store: x\nrex.bind(\"k\", \"a\")\n", "x"), 'rex.bind("k", "a")\n');
assert.strictEqual(removeBlock(other, "x"), null);
assert.strictEqual(removeBlock("-- rex-store: xy\ndofile(1)\n", "x"), null);
console.log("ok");
