import assert from "node:assert/strict";
import { test } from "node:test";
import { snapshot } from "./support/cst.js";
import { createParser } from "./support/parser.js";

test("only a BOM at byte zero is omitted from a symbol", () => {
  for (const { source, text, start, end } of [
    { source: "\ufeff猫", text: "猫", start: 3, end: 6 },
    { source: "a\ufeff猫", text: "a\ufeff猫", start: 0, end: 7 },
  ]) {
    const root = createParser().parse(source).rootNode;
    assert.equal(root.hasError, false);
    assert.equal(root.namedChildCount, 1);
    const [symbol] = root.namedChildren;
    assert.equal(symbol.type, "symbol");
    assert.equal(symbol.text, text);
    assert.equal(Buffer.byteLength(source.slice(0, symbol.startIndex)), start);
    assert.equal(Buffer.byteLength(source.slice(0, symbol.endIndex)), end);
  }
});

test("embedded NUL separates ordinary symbols and belongs to a character literal", () => {
  const root = createParser().parse("a\0b ?\0").rootNode;
  assert.equal(root.hasError, false);
  assert.deepEqual(
    root.namedChildren.map((node) => [
      node.type,
      node.text,
      node.startIndex,
      node.endIndex,
    ]),
    [
      ["symbol", "a", 0, 1],
      ["symbol", "b", 2, 3],
      ["character", "?\0", 4, 6],
    ],
  );
});

test("fresh parses of an unclosed quoted list agree on recovery and ranges", () => {
  const source = "'(猫";
  const first = createParser().parse(source).rootNode;
  const second = createParser().parse(source).rootNode;
  assert.equal(first.hasError, true);
  assert.equal(second.hasError, true);
  assert.deepEqual(snapshot(first), snapshot(second));
});

test("NUL inside a leaf preserves its full spelling and the following form", () => {
  for (const [source, type, spelling] of [
    ["a\\\0b z", "symbol", "a\\\0b"],
    [":a\\\0b z", "keyword", ":a\\\0b"],
    ["#:\\\0 z", "uninterned_symbol", "#:\\\0"],
    ["#_x\\\0 z", "literal_symbol", "#_x\\\0"],
    ['"a\0b" z', "string_content", "a\0b"],
    [";a\0b\nz", "comment", ";a\0b"],
    ["#!a\0b\nz", "comment", "#!a\0b"],
    ["#@1 \0b\x1fz", "skipped_data", "#@1 \0b\x1f"],
    ["#@00a\0b", "skip_to_end", "#@00a\0b"],
  ]) {
    const root = createParser().parse(source).rootNode;
    assert.equal(root.hasError, false, source);
    assert.equal(root.descendantsOfType(type)[0]?.text, spelling, source);
    assert.deepEqual(
      root.namedChildren.slice(1).map((node) => node.text),
      type === "skip_to_end" ? [] : ["z"],
    );
  }
  for (const source of ["a\\", "#:\\", "#_x\\"]) {
    assert.equal(createParser().parse(source).rootNode.hasError, true, source);
  }
});
