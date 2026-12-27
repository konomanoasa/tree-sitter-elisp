import assert from "node:assert/strict";
import { test } from "node:test";
import { buildParser, createTreeSitter } from "../scripts/tree-sitter.js";

const before = "(before)";
const after = "(after)";
const later = "(later)";
const following = [after, later];
const surrounding = [before, after, later];
const parseTimeoutMs = 10_000;

function parse(runner, args, source, status, edits = []) {
  const result = runner.run(
    [...args, ...edits.flatMap((edit) => ["--edits", edit])],
    { input: source, timeout: parseTimeoutMs },
  );
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  assert.equal(result.status, status, result.stderr + result.stdout);
  const [tree, report] = result.stdout.trim().split(/\r?\nstdin\b/);
  if (status === 1) {
    assert.match(report ?? "", /\((?:ERROR|MISSING)\b/);
    assert.match(tree, /^\((?:source_file|ERROR) /);
  } else assert.match(tree, /^0:0 +- +\d+:0 +source_file\b/);
  return tree;
}

function listOwners(tree) {
  const owners = new Map();
  const path = [];
  const nodes = /^( *)(?:\w+: )?\((\w+) (\[\d+, \d+\] - \[\d+, \d+\])/gm;
  for (const [, indent, type, range] of tree.matchAll(nodes)) {
    path.length = indent.length / 2;
    if (type === "list") owners.set(range, path.join("/"));
    path.push(type);
  }
  return owners;
}

const recordDepth = 5;
const deepListDepth = 16;
const requiredSlots = 68;
const retainedSlots = 16;
const exposedForms = 8;
const cases = [
  {
    name: "Removing the quotes around property text preserves later lists",
    source: '#("abc")',
    remove: '"abc"',
    insert: "abc",
    kept: surrounding,
  },
  {
    name: "A vector in the text position does not consume later lists as slots",
    source: '#("abc")',
    remove: '"abc"',
    insert: "[abc]",
    kept: surrounding,
  },
  {
    name: "A missing vector closer recovers at the enclosing list closer",
    source: "(a [x])",
    remove: "]",
    kept: surrounding,
  },
  {
    name: "A missing dotted tail after a multibyte symbol preserves later lists",
    source: "(猫 . x)",
    remove: "x",
    kept: surrounding,
  },
  {
    name: "An unfinished function body preserves the preceding list",
    source: "(defun f (x) (let ((result (if x (foo (bar x)))))))",
    remove: ")))))))",
    kept: [before],
    recognized: following,
  },
  {
    name: "Unclosed records preserve the preceding list",
    source: `${"#s(tag ".repeat(recordDepth)}x${")".repeat(recordDepth)}`,
    remove: ")".repeat(recordDepth),
    kept: [before],
    recognized: following,
  },
  {
    name: "A short character table preserves the preceding list",
    source: `#^[${"nil ".repeat(requiredSlots)}]`,
    remove: `${"nil ".repeat(requiredSlots - retainedSlots)}]`,
    insert: "]",
    kept: [before],
    recognized: following,
  },
  ...["(x #')", "(x y ,)", "(x #' ;a\n)", "(#[])", "(#^[])", "(#1=)"].map(
    (form) => ({
      name: `Exposing repeated ${JSON.stringify(form)} preserves the surrounding lists`,
      source: `#@1 ${`${form}\n`.repeat(exposedForms)}\x1f`,
      remove: "#@1",
      kept: surrounding,
    }),
  ),
  {
    name: "A stray closer after a quote leaves both following lists intact",
    source: "' x",
    remove: "'",
    insert: "')",
    kept: following,
  },
  {
    name: "An unclosed list preserves the preceding list",
    source: "(foo x)",
    remove: ")",
    kept: [before],
    recognized: following,
  },
  {
    name: "An unfinished nested property string preserves the preceding list",
    source: '(f #("x"))',
    remove: '"x"))',
    kept: [before],
    recognized: following,
  },
  {
    name: "A missing record type after a quote permits an exact repair",
    source: "#s('tag)",
    remove: "tag",
    kept: [before],
    recognized: following,
  },
  {
    name: "A function object missing two slots preserves the preceding list",
    source: "#[x y z]",
    remove: " y z",
    kept: [before],
    recognized: following,
  },
  {
    name: "An unterminated string permits an exact repair across lines",
    source: '(foo "x")',
    remove: '")',
    kept: [before],
  },
  {
    name: "Removing a skipped data terminator permits an exact repair",
    source: "(foo #@1 x\x1f)",
    remove: "\x1f",
    kept: [before],
  },
  {
    name: "Restoring deeply nested closers recovers all original ranges",
    source: `${"(a ".repeat(deepListDepth)}x${")".repeat(deepListDepth)}`,
    remove: ")".repeat(deepListDepth),
    kept: [],
    recognized: surrounding,
  },
];

test("Elisp recovery limits damage and restores the original CST", async (t) => {
  using runner = createTreeSitter();
  const args = [
    "parse",
    "--lib-path",
    buildParser(runner),
    "--lang-name",
    "elisp",
    "--encoding",
    "utf8",
  ];
  const cst = [...args, "--cst"];
  for (const entry of cases) {
    await t.test(entry.name, (t) => {
      const { source, remove, insert = "", kept, recognized = [] } = entry;
      const index = source.indexOf(remove);
      assert.ok(index >= 0 && index === source.lastIndexOf(remove), source);
      const prefix = `${before}\n${source.slice(0, index)}`;
      const suffix = `${source.slice(index + remove.length)}\n${after}\n${later}\n`;
      const initial = prefix + remove + suffix;
      const damaged = prefix + insert + suffix;
      const byte = Buffer.byteLength(prefix);
      const edit = `${byte} ${Buffer.byteLength(remove)} ${insert}`;
      const repair = `${byte} ${Buffer.byteLength(insert)} ${remove}`;
      const original = parse(runner, cst, initial, 0);
      const fresh = parse(runner, args, damaged, 1);
      assert.equal(parse(runner, args, damaged, 1), fresh);
      const incremental = parse(runner, args, initial, 1, [edit]);
      const lines = damaged.split("\n");
      for (const [stage, tree] of [
        ["fresh", fresh],
        ["incremental", incremental],
      ]) {
        const owners = listOwners(tree);
        for (const list of surrounding) {
          const row = lines.indexOf(list);
          const range = `[${row}, 0] - [${row}, ${Buffer.byteLength(list)}]`;
          const owner = owners.get(range);
          if (kept.includes(list)) {
            assert.equal(owner, "source_file", `${stage} ${list}\n${tree}`);
          } else {
            if (recognized.includes(list))
              assert.ok(owner, `${stage} ${list}\n${tree}`);
            t.diagnostic(`${stage} ${list} — ${owner ?? "absent"}`);
          }
        }
      }
      assert.equal(parse(runner, cst, initial, 0, [edit, repair]), original);
    });
  }
});
