import assert from "node:assert/strict";
import { test } from "node:test";
import { createParser } from "./support/parser.js";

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

test("ignored host escapes and named or numerical delimiters retain their source spelling", () => {
  const source = String.raw`(looking-at "\N{REVERSE SOLIDUS}\ (a\134)\x2b")`;
  const root = createParser().parse(source).rootNode;
  assert.equal(root.hasError, false);
  const [repetition] = root.descendantsOfType("regexp_repetition");
  assert.equal(repetition.childForFieldName("operand")?.type, "regexp_group");
  assert.equal(
    repetition.childForFieldName("quantifier")?.type,
    "regexp_quantifier",
  );
  assert.deepEqual(
    repetition.descendantsOfType("escape_sequence").map((node) => node.text),
    [
      String.raw`\N{REVERSE SOLIDUS}`,
      "\\ ",
      String.raw`\134`,
      String.raw`\x2b`,
    ],
  );
});

test("char tables and subtables require their structural slot counts", () => {
  const parser = createParser();
  for (const [prefix, count, hasError] of [
    ["#^[", 67, true],
    ["#^[", 69, false],
    ["#^^[1 0 ", 15, true],
    ["#^^[1 0 ", 16, false],
    ["#^^[1 0 ", 17, true],
    ["#^^[2 0 ", 32, false],
    ["#^^[1 0 ", 32, true],
    ["#^^[1 0 ", 128, true],
    ["#^^[2 0 ", 16, true],
    ["#^^[2 0 ", 128, true],
    ["#^^[3 0 ", 16, true],
    ["#^^[3 0 ", 32, true],
    ["#^^[3 0 ", 129, true],
    ["#^^[0 0 ", 16, true],
    ["#^^[-1 0 ", 16, true],
    ["#^^[#x4 0 ", 128, true],
    ["#^^[+0001. 0 ", 32, true],
    ["#^^[#B10 0 ", 32, false],
    ["#^^[#36r+3 0 ", 16, true],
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
  assert.equal(parser.parse(table(16)).rootNode.hasError, true);
  const root = parser.parse(table(32)).rootNode;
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

test("a label reference in subtable depth accepts each structural slot count", () => {
  const parser = createParser();
  for (const count of [16, 32, 128, 17]) {
    const source = `(#1=1 #^^[#1# 0 ${"nil ".repeat(count)}])`;
    const root = parser.parse(source).rootNode;
    assert.equal(root.hasError, count === 17, source);
    if (!root.hasError) {
      const [node] = root.descendantsOfType("sub_char_table");
      assert.equal(node.childForFieldName("depth")?.type, "object_reference");
    }
  }
});

test("text properties retain ordinary form structure and regexp arguments", () => {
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

test("regexp groups preserve repeated and oversized capture numbers", () => {
  const parser = createParser();
  for (const { pattern, numbers } of [
    { pattern: String.raw`\(a\(?1:b\)\)`, numbers: [null, "1"] },
    { pattern: String.raw`\(?1:a\(?1:b\)\)`, numbers: ["1", "1"] },
    { pattern: String.raw`\(?1:a\)\(?1:b\)`, numbers: ["1", "1"] },
    { pattern: String.raw`\(?4294967296:a\)`, numbers: ["4294967296"] },
  ]) {
    const source = `(looking-at ${JSON.stringify(pattern)})`;
    const root = parser.parse(source).rootNode;
    assert.equal(root.hasError, false, source);
    const [literal] = root.descendantsOfType("string");
    const regexp = literal.childForFieldName("pattern");
    assert.ok(regexp && regexp.type === "regexp", source);
    assert.deepEqual(
      regexp
        .descendantsOfType("regexp_group")
        .map((group) => group.childForFieldName("number")?.text ?? null),
      numbers,
      source,
    );
  }
});

test("regexp intervals preserve counts beyond the implementation limits", () => {
  const root = createParser().parse(
    String.raw`(looking-at "x\\{65536\\}y\\{0002,18446744073709551616\\}")`,
  ).rootNode;
  assert.equal(root.hasError, false);
  assert.deepEqual(
    root.descendantsOfType("regexp_count").map((node) => node.text),
    ["65536", "0002", "18446744073709551616"],
  );
});

test("regexp range endpoints and class codes exclude ignored host escapes", () => {
  const source = String.raw`(looking-at "[a\ -\u007a\ ]\\sw\ x")`;
  const root = createParser().parse(source).rootNode;
  assert.equal(root.hasError, false);
  const fields = root
    .descendantsOfType(["regexp_range", "regexp_character_class"])
    .flatMap((node) =>
      node.children.map((child, i) => [node.fieldNameForChild(i), child.text]),
    )
    .filter(([name]) => name);
  assert.deepEqual(fields, [
    ["start", "a"],
    ["operator", "-"],
    ["end", String.raw`\u007a`],
    ["code", "w"],
  ]);
});

test("consecutive quantifiers share one operand and keep the lazy modifier on the first plus", () => {
  const root = createParser().parse('(looking-at "a+?+")').rootNode;
  assert.equal(root.hasError, false);
  const repetitions = root.descendantsOfType("regexp_repetition");
  assert.equal(repetitions.length, 1);
  const [repetition] = repetitions;
  assert.equal(repetition.childForFieldName("operand")?.text, "a");
  assert.deepEqual(
    repetition
      .childrenForFieldName("quantifier")
      .map((node) => [
        node.type,
        node.text,
        node.childForFieldName("operator")?.text,
        node.childForFieldName("modifier")?.text,
      ]),
    [
      ["regexp_quantifier", "+?", "+", "?"],
      ["regexp_quantifier", "+", "+", undefined],
    ],
  );
});

test("a question mark after an interval starts a quantifier and repeated lazy markers stay with it", () => {
  const root = createParser().parse(
    String.raw`(looking-at "a+??b\\{2\\}???")`,
  ).rootNode;
  assert.equal(root.hasError, false);
  assert.deepEqual(
    root.descendantsOfType("regexp_quantifier").map((node) => node.text),
    ["+??", String.raw`\\{2\\}`, "???"],
  );
});

test("ordinary runs stop at reader escapes in class names and repetition counts", () => {
  const root = createParser().parse(
    String.raw`(string-match "[[:al\160ha:]]\\{12,3\0645\\}" s)`,
  ).rootNode;
  assert.equal(root.hasError, false);
  assert.deepEqual(
    root
      .descendantsOfType(["regexp_class_name", "regexp_count"])
      .map((n) => n.children.map((c) => c.text)),
    [["al", "\\160", "ha"], ["12"], ["3", "\\064", "5"]],
  );
});
