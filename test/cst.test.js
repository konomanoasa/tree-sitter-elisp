import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { buildParser, createTreeSitter } from "../scripts/tree-sitter.js";
import { snapshot } from "./support/cst.js";
import { createParser } from "./support/parser.js";

test("fresh parses of an unclosed quoted list agree on recovery and ranges", () => {
  const source = "'(猫";
  const first = createParser().parse(source).rootNode;
  const second = createParser().parse(source).rootNode;
  assert.equal(first.hasError, true);
  assert.equal(second.hasError, true);
  assert.deepEqual(snapshot(first), snapshot(second));
});

test("consecutive comments stay extra and take no field from the child before them", () => {
  for (const { source, ownerType, comments } of [
    {
      source: "(x . y ;a\n;b\n;c\n)",
      ownerType: "list",
      comments: [";a", ";b", ";c"],
    },
    {
      source: "#s(x\n;a\n;b\n)",
      ownerType: "record",
      comments: [";a", ";b"],
    },
    {
      source: "#^^[1\n;a\n;b\n0\n;c\n;d\n]",
      ownerType: "sub_char_table",
      comments: [";a", ";b", ";c", ";d"],
    },
    {
      source: '#("x"\n;a\n;b\n#!c\n)',
      ownerType: "propertized_string",
      comments: [";a", ";b", "#!c"],
    },
  ]) {
    const root = createParser().parse(source).rootNode;
    assert.equal(root.hasError, false, source);
    const [owner] = root.descendantsOfType(ownerType);
    assert.deepEqual(
      owner.children.flatMap((child, index) =>
        child.type === "comment"
          ? [
              [
                child.text,
                child.isExtra,
                owner.fieldNameForChild(index) ?? null,
              ],
            ]
          : [],
      ),
      comments.map((text) => [text, true, null]),
      source,
    );
  }
});

test("a cursor in the blanks of a run of comments moves to the next comment", () => {
  const source = "(x\n;a\n\n;b\n  ;c\n;d\n y)";
  const root = createParser().parse(source).rootNode;
  assert.equal(root.hasError, false);
  const [list] = root.namedChildren;
  for (const [text, indices] of Object.entries({
    ";a": [2, 3],
    ";b": [5, 6, 7],
    ";c": [9, 10, 11, 12],
    ";d": [14, 15],
    y: [17],
  })) {
    for (const index of indices) {
      const cursor = list.walk();
      cursor.gotoFirstChildForIndex(index);
      assert.equal(cursor.currentNode.text, text, String(index));
    }
  }
});

test("a query on a range returns the matches that start in the run of comments before it", () => {
  using runner = createTreeSitter();
  const library = buildParser(runner);
  const query = join(runner.directory, "query.scm");
  const input = join(runner.directory, "sample.el");
  writeFileSync(query, "((comment) @comment . (symbol) @symbol)");
  for (const { source, range, symbol } of [
    { source: "( ;a\n;b\nc)", range: "8:9", symbol: "c" },
    { source: "( ;a\n;b\n\\c)", range: "8:10", symbol: "\\c" },
    { source: "( ;a\n;b\n##)", range: "8:10", symbol: "##" },
    { source: "[ ;a\n;b\n\\c]", range: "8:10", symbol: "\\c" },
  ]) {
    writeFileSync(input, source);
    const result = runner.run([
      "query",
      "--lib-path",
      library,
      "--lang-name",
      "elisp",
      "--byte-range",
      range,
      query,
      input,
    ]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(
      [...result.stdout.matchAll(/text: `(.*)`/g)].map(([, text]) => text),
      [";b", symbol],
      source,
    );
  }
});

test("a field lookup ignores the fields of a child", () => {
  for (const [source, ownerType, childType, field, text] of [
    ["#16r1f", "radix_integer", "radix_prefix", "base", "16"],
    ["#:a\\ b", "uninterned_symbol", "symbol_name", "part", "a"],
    ["#_a\\ b", "literal_symbol", "symbol_name", "part", "a"],
    ["[(if x . y)]", "vector", "list", "tail", "y"],
    ["?\\C-a", "character", "escape_sequence", "value", "a"],
  ]) {
    const root = createParser().parse(source).rootNode;
    assert.equal(root.hasError, false, source);
    const [owner] = root.descendantsOfType(ownerType);
    const [child] = owner.descendantsOfType(childType);
    assert.equal(child.childForFieldName(field)?.text, text, source);
    assert.equal(owner.childForFieldName(field), null, source);
  }
});
