import assert from "node:assert/strict";
import { test } from "node:test";
import { createParser } from "./support/parser.js";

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

test("printed char tables retain nested subtable slots", () => {
  const ordinarySlots = 68;
  const subtableSlots = 128;
  const table = Array(ordinarySlots).fill("nil");
  table[3] = `#^^[3 0 ${Array(subtableSlots).fill("nil").join(" ")}]`;
  const root = createParser().parse(`#^[${table.join(" ")}]`).rootNode;
  assert.equal(root.hasError, false);
  const [charTable] = root.namedChildren;
  assert.equal(charTable.type, "char_table");
  assert.equal(charTable.namedChildCount, ordinarySlots);
  const subtable = charTable.namedChildren[3];
  assert.equal(subtable.type, "sub_char_table");
  assert.equal(subtable.childForFieldName("depth")?.text, "3");
  assert.equal(subtable.childForFieldName("minimum")?.text, "0");
  assert.equal(subtable.namedChildCount, subtableSlots + 2);
});

test("char tables require at least 68 slots and subtables require depth and minimum", () => {
  const parser = createParser();
  for (const [prefix, count, hasError] of [
    ["#^[", 67, true],
    ["#^[", 69, false],
    ["#^^[", 0, true],
    ["#^^[1", 0, true],
    ["#^^[1 0", 0, false],
    ["#^^[4 0 ", 1, false],
    ["#^^[1 0 ", 15, false],
    ["#^^[1 0 ", 16, false],
    ["#^^[1 0 ", 17, false],
    ["#^^[2 0 ", 32, false],
    ["#^^[1 0 ", 32, false],
    ["#^^[1 0 ", 128, false],
    ["#^^[2 0 ", 16, false],
    ["#^^[2 0 ", 128, false],
    ["#^^[3 0 ", 16, false],
    ["#^^[3 0 ", 32, false],
    ["#^^[3 0 ", 129, false],
    ["#^^[0 0 ", 16, false],
    ["#^^[-1 0 ", 16, false],
    ["#^^[#x4 0 ", 128, false],
    ["#^^[+0001. 0 ", 32, false],
    ["#^^[#B10 0 ", 32, false],
    ["#^^[#36r+3 0 ", 16, false],
    ["#^^[1st 0 ", 32, false],
    ["#^^[1.5 0 ", 32, false],
  ]) {
    const source = `${prefix}${Array(count).fill("nil").join(" ")}]`;
    assert.equal(parser.parse(source).rootNode.hasError, hasError, source);
  }
});

test("subtable depth after comments and skipped data retains its own field", () => {
  const prefix = "#^^[;ignored\n#!ignored\n#@1 x\x1f\u00a0";
  const parser = createParser();
  const table = (count) => `${prefix}#10R+02 0 ${"x ".repeat(count)}]`;
  assert.equal(parser.parse(table(32)).rootNode.hasError, false);
  const root = parser.parse(table(16)).rootNode;
  assert.equal(root.hasError, false);
  const [node] = root.namedChildren;
  assert.deepEqual(
    node.children.slice(0, 2).map((child) => child.text),
    ["#^^", "["],
  );
  assert.deepEqual(
    node.namedChildren.slice(0, 3).map((child) => child.type),
    ["comment", "comment", "skipped_data"],
  );
  const depth = node.childForFieldName("depth");
  assert.equal(depth?.type, "radix_integer");
  assert.equal(depth?.text, "#10R+02");
  assert.equal(node.childForFieldName("minimum")?.text, "0");
});

test("a label reference in subtable depth leaves the element count unconstrained", () => {
  const parser = createParser();
  for (const count of [0, 16, 17, 32, 128]) {
    const source = `(#1=1 #^^[#1# 0 ${"nil ".repeat(count)}])`;
    const root = parser.parse(source).rootNode;
    assert.equal(root.hasError, false, source);
    const [node] = root.descendantsOfType("sub_char_table");
    assert.equal(node.childForFieldName("depth")?.type, "object_reference");
    assert.equal(node.namedChildCount, count + 2);
  }
});

test("text properties retain ordinary forms with dotted tails and string values", () => {
  for (const form of [
    "face",
    "[face]",
    "(face .)",
    "(face bold . #_n\\il)",
    "(face bold . 'value)",
    "(face . (bold . #1=[other]))",
    "(face #@1 data\x1fbold)",
    '#1=(looking-at ".")',
    '(face . (string-trim x "."))',
    '(string-trim x "." "[")',
  ]) {
    const parser = createParser();
    const ordinary = parser.parse(form).rootNode;
    const root = parser.parse(`#("x" 0 1 ${form})`).rootNode;
    assert.equal(ordinary.hasError, false, form);
    assert.equal(root.hasError, false, form);
    const [interval] = root.descendantsOfType("text_property");
    const properties = interval.childForFieldName("properties");
    assert.equal(properties?.text, form, form);
    assert.equal(
      properties?.toString(),
      ordinary.firstNamedChild?.toString(),
      form,
    );
  }
});

test("layout is allowed only after the opening bracket of a reader construct", () => {
  const parser = createParser();
  for (const [prefix, open, rest] of [
    ["#", "(", '"")'],
    ["#", "[", "nil (a) nil]"],
    ["#s", "(", "tag)"],
    ["#^", "[", `${"nil ".repeat(68)}]`],
    ["#^^", "[", `1 0 ${"nil ".repeat(16)}]`],
  ]) {
    for (const gap of [" ", "\0", ";comment\n"]) {
      const before = prefix + gap + open + rest;
      const after = prefix + open + gap + rest;
      assert.equal(parser.parse(before).rootNode.hasError, true, before);
      assert.equal(parser.parse(after).rootNode.hasError, false, after);
    }
  }
});

test("hash comments and skipped data may precede every closer except after a tail", () => {
  const parser = createParser();
  for (const { layout, afterTail } of [
    { layout: " \u00a0\n", afterTail: false },
    { layout: ";comment\n", afterTail: false },
    { layout: "#!comment\n", afterTail: true },
    { layout: "#@0\x1f", afterTail: true },
  ]) {
    for (const { source, hasError } of [
      { source: `(a . b${layout})`, hasError: afterTail },
      { source: `(a . ${layout}b)`, hasError: false },
      { source: `#("a" 0 1 (a . ${layout}(b)))`, hasError: false },
      { source: `#("a" 0 1 (a b . nil${layout}))`, hasError: afterTail },
      { source: `(a${layout})`, hasError: false },
      { source: `#[0 1 2 3 4 5${layout}]`, hasError: false },
      { source: `#^^[1 0${" nil".repeat(16)}${layout}]`, hasError: false },
    ])
      assert.equal(parser.parse(source).rootNode.hasError, hasError, source);
  }
});
