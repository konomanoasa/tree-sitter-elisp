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

test("reader prefixes leave the symbol name intact and a keyword keeps its colon", () => {
  const source = "#:foo #_bar :keyword #::a #_a\\ b #: #_ tail";
  const root = createParser().parse(source).rootNode;
  assert.equal(root.hasError, false);
  assert.deepEqual(
    root.namedChildren.map((node) =>
      node.childCount ? node.children.map((child) => child.text) : [node.text],
    ),
    [
      ["#:", "foo"],
      ["#_", "bar"],
      [":keyword"],
      ["#:", ":a"],
      ["#_", "a\\ b"],
      ["#:"],
      ["#_"],
      ["tail"],
    ],
  );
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

test("NUL preserves the full spelling and the following form", () => {
  for (const [source, type, spelling] of [
    ["a\\\0b z", "symbol", "a\\\0b"],
    [":a\\\0b z", "keyword", ":a\\\0b"],
    ["#:\\\0 z", "uninterned_symbol", "#:\\\0"],
    ["#_x\\\0 z", "literal_symbol", "#_x\\\0"],
    ['"a\0b" z', "string_content", "a\0b"],
    ['"a\\\x001" z', "escape_sequence", "\\\0"],
    ["?\\\0 z", "character", "?\\\0"],
    ['"\\M-\\\0" z', "escape_sequence", "\\M-\\\0"],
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
    const root = createParser().parse(source).rootNode;
    assert.equal(root.hasError, true, source);
    assert.deepEqual(
      root.descendantsOfType("symbol_name").map((n) => n.text),
      source.startsWith("#_") ? ["x"] : [],
      source,
    );
  }
});

test("number and character leaves span only the pieces consumed by the reader", () => {
  const source = String.raw`123.45e-67 #016r+ff -12. 1e+INF ?a ?\M-\x41 ?\s-\A-; 1e 12abc ; note
#!script
;`;
  const root = createParser().parse(source).rootNode;
  assert.equal(root.hasError, false);
  assert.deepEqual(root.namedChildren.map(leaves), [
    ["123", ".", "45", "e", "-", "67"],
    ["#", "016", "r", "+", "ff"],
    ["-", "12", "."],
    ["1", "e", "+", "INF"],
    ["?", "a"],
    ["?", "\\M-", "\\x", "41"],
    ["?", "\\s-", "\\A-", ";"],
    ["1e"],
    ["12abc"],
    [";", " note"],
    ["#!", "script"],
    [";"],
  ]);
});

test("skip directives separate the count and actual terminator from opaque text", () => {
  const parser = createParser();
  for (const [source, expected] of Object.entries({
    "#@": [["#@"]],
    "#@1": [["#@", "1"]],
    "#@00": [["#@00"]],
    "#@0\x1fx": [["#@", "0", "\x1f"], ["x"]],
    "#@01\x1fx\x1fy": [["#@", "01", "\x1fx", "\x1f"], ["y"]],
    "#@09223372036854775808\x1fx\x1fy": [
      ["#@", "09223372036854775808", "\x1fx", "\x1f"],
      ["y"],
    ],
    "#@3 abc\x1fz": [["#@", "3", " abc", "\x1f"], ["z"]],
    "#@;#@00\0\n": [["#@", ";#@00\0\n"]],
    "#@0001\x1f\0(x)": [["#@00", "01\x1f\0(x)"]],
  })) {
    const root = parser.parse(source).rootNode;
    assert.equal(root.hasError, false, source);
    assert.deepEqual(root.namedChildren.map(leaves), expected, source);
  }
});

test("UTF-16 split pairs retain leaf boundaries and isolated surrogates trigger recovery", () => {
  const parser = createParser();
  for (const [source, expected] of [
    ["😀", "😀"],
    ["a😀b", "a😀b"],
    [":a😀b", ":a😀b"],
    ["123😀b", "123😀b"],
    ["a\\;😀b", "😀b"],
    ["#:a😀b", "a😀b"],
    [";a😀b", "a😀b"],
    ['"a😀b"', "a😀b"],
    ["?\\😀", "\\😀"],
    ["a\\😀b", "\\😀"],
    ["#:a\\😀b", "\\😀"],
    [":a\\😀b", "\\😀"],
    ["(a ?😀)", "😀"],
    ["(a ?\\C-😀)", "😀"],
    ["(a ?\\M-\\😀)", "\\😀"],
    ['(a "\\😀")', "\\😀"],
    ["#@1😀\x1fx", "😀"],
    ["#@00😀", "😀"],
  ]) {
    for (const c of ["\ud800", "\udfff", "\ufffd"]) {
      const input = source.replace("😀", c);
      assert.equal(
        parser.parse(input).rootNode.hasError,
        c !== "\ufffd",
        input,
      );
    }
    const index = source.indexOf("😀");
    for (let bufferSize = 2; bufferSize <= index + 2; bufferSize++) {
      const root = parser.parse(source, null, { bufferSize }).rootNode;
      assert.equal(root.hasError, false, source);
      assert.equal(root.descendantForIndex(index).text, expected, source);
    }
  }
});

function leaves(node) {
  return node.childCount ? node.children.flatMap(leaves) : [node.text];
}

test("symbol escapes and record delimiters stay distinct from names and reader prefixes", () => {
  const root = createParser().parse(
    "a\\ b #:a\\+b #_a\\+b :a\\+b #s(x 1)",
  ).rootNode;
  assert.equal(root.hasError, false);
  assert.deepEqual(root.namedChildren.map(leaves), [
    ["a", "\\ ", "b"],
    ["#:", "a", "\\+", "b"],
    ["#_", "a", "\\+", "b"],
    [":a", "\\+", "b"],
    ["#s", "(", "x", "1", ")"],
  ]);
  const table = createParser().parse(`#^[${"nil ".repeat(68)}]`).rootNode;
  assert.equal(table.hasError, false);
  assert.deepEqual(leaves(table).slice(0, 2), ["#^", "["]);
});
