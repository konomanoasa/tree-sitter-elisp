import assert from "node:assert/strict";
import { test } from "node:test";
import { createTreeSitter } from "../scripts/tree-sitter.js";
import { createParser, createUtf8Parser } from "./support/parser.js";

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

test("UTF-8 decoding errors stay distinct from NUL and the replacement character", () => {
  using runner = createTreeSitter();
  const parseUtf8 = createUtf8Parser(runner);
  for (const source of ["a\0b", "a\ufffdb", "?\0", '"a\0b"']) {
    parseUtf8(Buffer.from(source), 0);
  }
  for (const source of [
    "a\xffb",
    " \x80 ",
    "\xc0\x80",
    "\xed\xa0\x80",
    "\xf0\x9f\x98",
    "a\\\xffb",
    "#_a\\\xffb",
    "?\xff",
    "?\\\xff",
    '"a\xffb"',
    '"a\\\xffb"',
    ";a\xffb\nx",
    "#@1\xff\x1fx",
    "#@1 \xffb\x1fx",
    "#@00a\xffb",
  ]) {
    parseUtf8(Buffer.from(source, "latin1"), 1);
  }

  for (const { source, offset } of [
    { source: '"a\\e\\\xff"', offset: 5 },
    { source: '?"\xc0\\\xc0:', offset: 4 },
  ]) {
    const cst = parseUtf8(Buffer.from(source, "latin1"), 1);
    const errors = cst.matchAll(/^0:(\d+) +- +0:(\d+) +•?(?:\w+: )?ERROR\b/gm);
    assert.ok(
      Array.from(errors).some(
        ([, start, end]) => Number(start) <= offset && offset < Number(end),
      ),
      cst,
    );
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
