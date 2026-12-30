import assert from "node:assert/strict";
import { test } from "node:test";
import { createTreeSitter } from "../scripts/tree-sitter.js";
import { snapshot } from "./support/cst.js";
import { createParser, createUtf8Parser } from "./support/parser.js";

const point = (text, index) => {
  const lines = text.slice(0, index).split("\n");
  return { row: lines.length - 1, column: lines.at(-1).length };
};

for (const { name, initial, edits } of [
  {
    name: "removing and restoring one UTF-16 code unit rechecks a symbol",
    initial: "a😀b",
    edits: [
      { startIndex: 2, remove: "\ude00", insert: "", hasError: true },
      { startIndex: 2, remove: "", insert: "\ude00" },
      { startIndex: 1, remove: "\ud83d", insert: "", hasError: true },
      { startIndex: 1, remove: "", insert: "\ud83d" },
    ],
  },
  {
    name: "extending a numeric atom into a symbol and restoring a comment body",
    initial: "1.2e-3 ;x",
    edits: [
      { startIndex: 6, remove: "", insert: "z" },
      { startIndex: 6, remove: "z", insert: "" },
      { startIndex: 8, remove: "x", insert: "" },
      { startIndex: 8, remove: "", insert: "x" },
    ],
  },
  {
    name: "editing a radix prefix rechecks digits and distinguishes a label with the same number",
    initial: "#16rff",
    edits: [
      { startIndex: 2, remove: "6", insert: "0", hasError: true },
      { startIndex: 2, remove: "0", insert: "6" },
      { startIndex: 3, remove: "r", insert: "=" },
      { startIndex: 3, remove: "=", insert: "R" },
      { startIndex: 1, remove: "16R", insert: "x" },
      { startIndex: 1, remove: "x", insert: "016r" },
      { startIndex: 6, remove: "f", insert: "g", hasError: true },
      { startIndex: 6, remove: "g", insert: "f" },
    ],
  },
  {
    name: "editing a list head and shortening the list preserves its structure after repair",
    initial: "(if p a b)",
    edits: [
      { startIndex: 1, remove: "if", insert: "progn" },
      { startIndex: 1, remove: "progn", insert: "if" },
      { startIndex: 5, remove: " a b", insert: "" },
      { startIndex: 5, remove: ")", insert: "", hasError: true },
      { startIndex: 5, remove: "", insert: " a b)" },
    ],
  },
  {
    name: "adding and removing an outer element preserves deeply nested lists",
    initial: "(if (defun f () (interactive (if (let ((a (if x a))))))))",
    edits: [
      { startIndex: 56, remove: "", insert: " y" },
      { startIndex: 56, remove: " y", insert: "" },
    ],
  },
  {
    name: "repairing a misplaced dot restores nested dotted tails",
    initial:
      '(defun f (x) (cond (cond (progn (progn (let ((a (defun f () "d" (progn (let ((a (let ((a (let ((cond (if x a))))))))) . t) . n)))) b . c) . n) . n))) . y)',
    edits: [
      { startIndex: 4, remove: "", insert: " . z", hasError: true },
      { startIndex: 4, remove: " . z", insert: "" },
    ],
  },
  {
    name: "quoting a list while replacing its first nested list preserves both delimiters",
    initial: "((if p x) y)",
    edits: [
      { startIndex: 2, remove: "if p", insert: "lambda (p)" },
      { startIndex: 0, remove: "", insert: "'" },
      { startIndex: 3, remove: "lambda (p)", insert: "if p" },
      { startIndex: 0, remove: "'", insert: "" },
    ],
  },
  {
    name: "editing repeated sublists and adding a dotted tail preserves earlier elements",
    initial: "(let ((cond (if)) (cond (if)) (cond (if))) x)",
    edits: [
      { startIndex: 40, remove: "", insert: " y" },
      { startIndex: 40, remove: " y", insert: "" },
      { startIndex: 44, remove: "", insert: " . z" },
      { startIndex: 44, remove: " . z", insert: "" },
    ],
  },
  {
    name: "wrapping an element and removing its outer list preserves the remaining sublists",
    initial: "(f (cond (a) b (c)))",
    edits: [
      { startIndex: 16, remove: "c", insert: "d" },
      { startIndex: 13, remove: "b", insert: "(b)" },
      { startIndex: 13, remove: "(b)", insert: "b" },
      { startIndex: 0, remove: "(f ", insert: "", hasError: true },
      { startIndex: 15, remove: ")", insert: "" },
      { startIndex: 10, remove: "b", insert: "(b)" },
    ],
  },
  {
    name: "repairing an incomplete function quote preserves an edit in a sibling list",
    initial: "(let ((f ())) ((i) []))",
    edits: [
      { startIndex: 11, remove: "", insert: "#'", hasError: true },
      { startIndex: 18, remove: "i", insert: "", hasError: true },
      { startIndex: 11, remove: "#'", insert: "" },
    ],
  },
  {
    name: "joining or splitting a comment line changes which elements belong to the list",
    initial: "(let ;c\nc\n((f)))\n(let ;c ((f))\nx)",
    edits: [
      { startIndex: 7, remove: "\n", insert: "" },
      { startIndex: 23, remove: "", insert: "\n" },
      { startIndex: 23, remove: "\n", insert: "" },
      { startIndex: 7, remove: "", insert: "\n" },
    ],
  },
  {
    name: "uncommenting, joining and emptying lines in a run of comments preserves the others",
    initial: "(a\n;b\n;c\n;d\n . e\n;f\n;g\n)",
    edits: [
      { startIndex: 6, remove: ";", insert: "" },
      { startIndex: 6, remove: "", insert: ";" },
      { startIndex: 5, remove: "\n", insert: "" },
      { startIndex: 5, remove: "", insert: "\n" },
      { startIndex: 7, remove: "c", insert: "" },
      { startIndex: 7, remove: "", insert: "c" },
      { startIndex: 1, remove: "", insert: "#", hasError: true },
      { startIndex: 1, remove: "#", insert: "" },
      { startIndex: 13, remove: ". ", insert: "" },
      { startIndex: 13, remove: "", insert: ". " },
      { startIndex: 20, remove: ";", insert: "#!", hasError: true },
      { startIndex: 20, remove: "#!", insert: ";" },
    ],
  },
  {
    name: "editing a symbol immediately after a comment switches it to nil and back",
    initial: "(let;c\nil)",
    edits: [
      { startIndex: 7, remove: "", insert: "n" },
      { startIndex: 7, remove: "n", insert: "" },
    ],
  },
  {
    name: "removing and restoring a skip terminator changes which list elements are visible",
    initial: "(let #@1 h\x1fi\x1f((f)))",
    edits: [
      { startIndex: 10, remove: "\x1f", insert: "" },
      { startIndex: 10, remove: "", insert: "\x1f" },
      { startIndex: 11, remove: "i\x1f", insert: "" },
      { startIndex: 11, remove: "", insert: "i\x1f" },
    ],
  },
  {
    name: "editing skipped data after consecutive comments preserves the following list",
    initial: "(cond ;a\n#!b\n #@0 h\x1fi\x1f((f)))",
    edits: [
      { startIndex: 19, remove: "\x1f", insert: "" },
      { startIndex: 14, remove: "#", insert: "" },
      { startIndex: 14, remove: "", insert: "#" },
      { startIndex: 19, remove: "", insert: "\x1f" },
    ],
  },
  {
    name: "joining and splitting a comment immediately after skipped data restores the next element",
    initial: "(let #@a\x1f;b\ni\n((f)))",
    edits: [
      { startIndex: 11, remove: "\n", insert: "" },
      { startIndex: 11, remove: "", insert: "\n" },
    ],
  },
  {
    name: "editing the second of two adjacent skip directives moves its terminator",
    initial: "(let #@a\x1f#@1 b\x1fi\x1f((f)))",
    edits: [
      { startIndex: 14, remove: "\x1f", insert: "" },
      { startIndex: 14, remove: "", insert: "\x1f" },
    ],
  },
  {
    name: "changing the last letter of a symbol touching a skip terminator restores nil",
    initial: "(let #@0\x1fnix)",
    edits: [
      { startIndex: 11, remove: "x", insert: "l" },
      { startIndex: 11, remove: "l", insert: "x" },
    ],
  },
  {
    name: "editing nested backquotes and comma prefixes preserves sibling lists",
    initial: "``(,(defun a ()) ,,(defun b ())) (defun c ())",
    edits: [
      { startIndex: 0, remove: "`", insert: "" },
      { startIndex: 0, remove: "", insert: "`" },
      { startIndex: 3, remove: ",", insert: ",@" },
      { startIndex: 3, remove: ",@", insert: "," },
      { startIndex: 0, remove: "", insert: "'" },
      { startIndex: 0, remove: "'", insert: "" },
    ],
  },
  {
    name: "adding and removing a dot after a backquote changes only the tail",
    initial: "(progn `(,(defun f ())) c)",
    edits: [
      { startIndex: 24, remove: "", insert: ". " },
      { startIndex: 24, remove: ". ", insert: "" },
    ],
  },
  {
    name: "replacing a nested list with nil and extending it into a symbol updates atom boundaries",
    initial: "(defun f (x) x)",
    edits: [
      { startIndex: 10, remove: "x", insert: "1" },
      { startIndex: 10, remove: "1", insert: "x" },
      { startIndex: 9, remove: "(x)", insert: "nil" },
      { startIndex: 12, remove: "", insert: "x" },
      { startIndex: 12, remove: "x", insert: "" },
    ],
  },
  {
    name: "adding and removing reader prefixes preserves the parts of an escaped symbol",
    initial: "(defun f (#_&opt\\ional x) x)",
    edits: [
      { startIndex: 11, remove: "_", insert: ":" },
      { startIndex: 10, remove: "#:", insert: "" },
      { startIndex: 19, remove: "l", insert: "s" },
      { startIndex: 19, remove: "s", insert: "l" },
      { startIndex: 10, remove: "", insert: "#_" },
    ],
  },
  {
    name: "quoting a label definition preserves the reference that follows it",
    initial: "(if c #1=(defvar v) #1#)",
    edits: [
      { startIndex: 6, remove: "", insert: "'" },
      { startIndex: 6, remove: "'", insert: "" },
      { startIndex: 1, remove: "if", insert: "fn" },
      { startIndex: 1, remove: "fn", insert: "if" },
    ],
  },
  {
    name: "editing the first or last character of a constant changes the entire atom",
    initial: "nil",
    edits: [
      { startIndex: 0, remove: "", insert: ":" },
      { startIndex: 0, remove: ":", insert: "" },
      { startIndex: 3, remove: "", insert: "s" },
      { startIndex: 3, remove: "s", insert: "" },
    ],
  },
  {
    name: "removing and separating reader prefixes changes list and vector boundaries",
    initial: '#("") #[nil (a) nil]',
    edits: [
      { startIndex: 0, remove: "#", insert: "" },
      { startIndex: 0, remove: "", insert: "#" },
      { startIndex: 1, remove: "", insert: " ", hasError: true },
      { startIndex: 1, remove: " ", insert: "" },
      { startIndex: 6, remove: "#", insert: "" },
      { startIndex: 6, remove: "", insert: "#" },
      { startIndex: 7, remove: "", insert: " ", hasError: true },
      { startIndex: 7, remove: " ", insert: "" },
    ],
  },
  {
    name: "a bit vector keeps its length when edited across the fixnum limit",
    initial: '#&2305843009213693951""',
    edits: [
      { startIndex: 20, remove: "1", insert: "2" },
      { startIndex: 20, remove: "2", insert: "1" },
    ],
  },
  {
    name: "editing a dotted property list rechecks pairs across the dot",
    initial: '#("a" 0 1 (face bold))',
    edits: [
      { startIndex: 15, remove: " bold", insert: "", hasError: true },
      { startIndex: 15, remove: "", insert: " . (bold)" },
      { startIndex: 23, remove: "", insert: " key", hasError: true },
      { startIndex: 27, remove: "", insert: " nil" },
      { startIndex: 15, remove: " . (bold key nil)", insert: " bold" },
    ],
  },
  {
    name: "a non-list property tail requires complete pairs regardless of the interval",
    initial: '#("abc" 1 1 (face bold . other))',
    edits: [
      { startIndex: 8, remove: "1", insert: "0" },
      { startIndex: 17, remove: " bold", insert: "", hasError: true },
      { startIndex: 17, remove: "", insert: " bold" },
      { startIndex: 8, remove: "0", insert: "1" },
    ],
  },
  {
    name: "changing the skip count moves the terminator or consumes the rest of the file",
    initial: "'#@0\x1fx\x1fy",
    edits: [
      { startIndex: 3, remove: "0", insert: "1" },
      { startIndex: 3, remove: "1", insert: "00" },
      { startIndex: 3, remove: "00", insert: "" },
      { startIndex: 3, remove: "", insert: "0" },
    ],
  },
  {
    name: "editing subtable depth and elements independently after skipped data",
    initial: `#^^[#@1 a\x1f1 0 ${"x ".repeat(16)}]`,
    edits: [
      { startIndex: 10, remove: "1", insert: "2" },
      { startIndex: 14, remove: "", insert: "x ".repeat(16) },
      { startIndex: 10, remove: "2", insert: "#1#" },
      { startIndex: 10, remove: "#1#", insert: "1" },
      { startIndex: 14, remove: "x ".repeat(16), insert: "" },
      { startIndex: 10, remove: "1", insert: "4" },
      { startIndex: 14, remove: "x ".repeat(16), insert: "" },
      { startIndex: 12, remove: "0", insert: "", hasError: true },
      { startIndex: 12, remove: "", insert: "0" },
    ],
  },
  {
    name: "renaming the call and shifting a string argument preserve its contents",
    initial: '(string-match "猫+" text)',
    edits: [
      { startIndex: 1, remove: "string-match", insert: "message" },
      { startIndex: 1, remove: "message", insert: "string-match" },
      { startIndex: 14, remove: "", insert: "nil " },
      { startIndex: 14, remove: "nil ", insert: "" },
    ],
  },
  {
    name: "deleting and restoring a list delimiter preserves the quoted form",
    initial: "'(猫)",
    edits: [
      { startIndex: 3, remove: ")", insert: "", hasError: true },
      { startIndex: 3, remove: "", insert: ")" },
    ],
  },
  {
    name: "inserting a multibyte character at a string boundary updates all ranges",
    initial: '("猫")',
    edits: [{ startIndex: 3, remove: "", insert: "犬" }],
  },
  ...[
    "12",
    "-1",
    "+1.",
    ".5e3",
    "a\\ b",
    "\\c",
    ":\\k",
    "\\:k",
    "n\\il",
    "\\nil",
  ].map((atom) => ({
    name: `undoing an unmatched reader prefix restores the parts of ${atom}`,
    initial: `((${atom}\n))`,
    edits: [
      { startIndex: 0, remove: "((", insert: "#r#(#@\x1f", hasError: true },
      { startIndex: 0, remove: "#r#(#@\x1f", insert: "((" },
    ],
  })),
  ...[
    { start: ";", end: "\n" },
    { start: "#@", end: "\x1f" },
  ].map(({ start, end }) => ({
    name: `replacing a lone surrogate with ${JSON.stringify(end)} restores the text after ${start}`,
    initial: `([]""${start}())(${end})`,
    edits: [
      {
        startIndex: 9 + start.length,
        remove: `${end})`,
        insert: "\ud83d",
        hasError: true,
      },
      {
        startIndex: 9 + start.length,
        remove: "\ud83d",
        insert: `${end})`,
      },
    ],
  })),
]) {
  test(name, () => {
    const parser = createParser();
    const fresh = createParser();
    let source = initial;
    let tree = parser.parse(source);
    assert.equal(tree.rootNode.hasError, false);
    for (const { startIndex, remove, insert, hasError = false } of edits) {
      const end = startIndex + remove.length;
      assert.equal(source.slice(startIndex, end), remove);
      const previous = source;
      source = source.slice(0, startIndex) + insert + source.slice(end);
      tree.edit({
        startIndex,
        oldEndIndex: end,
        newEndIndex: startIndex + insert.length,
        startPosition: point(previous, startIndex),
        oldEndPosition: point(previous, end),
        newEndPosition: point(source, startIndex + insert.length),
      });
      tree = parser.parse(source, tree);
      const root = tree.rootNode;
      assert.equal(root.hasError, hasError, source);
      const reference = fresh.parse(source).rootNode;
      assert.equal(reference.hasError, hasError, source);
      if (hasError) continue;
      assert.deepEqual(snapshot(root), snapshot(reference), source);
    }
  });
}

test("breaking and repairing a UTF-8 space restores both symbol ranges", () => {
  using runner = createTreeSitter();
  const parseUtf8 = createUtf8Parser(runner);
  const source = Buffer.from("a\u00a0b");
  const fresh = parseUtf8(source, 0);
  assert.deepEqual(
    Array.from(
      fresh.matchAll(/^0:(\d+) +- +0:(\d+) +symbol\b/gm),
      ([, start, end]) => [Number(start), Number(end)],
    ),
    [
      [0, 1],
      [3, 4],
    ],
  );
  const damage = "2 1 ";
  const repair = "1 1 \u00a0";
  parseUtf8(source, 1, damage);
  assert.equal(parseUtf8(source, 0, damage, repair), fresh);
});

test("resuming a parse preserves nested lists and the dotted tail", () => {
  const count = 32;
  const source = `(m${" (defun f (x) x)".repeat(count)} . t)`;
  const item = " (list (symbol) (symbol) (list (symbol)) (symbol))";
  const fresh = createParser().parse(source).rootNode;
  assert.equal(
    fresh.toString(),
    `(source_file (list (symbol)${item.repeat(count)} tail: (t)))`,
  );
  const parser = createParser();
  const paused = parser.parse(source, null, { progressCallback: () => true });
  assert.equal(paused, null);
  assert.deepEqual(snapshot(parser.parse(source).rootNode), snapshot(fresh));
});

test("editing one top-level list reuses unchanged lists on both sides", () => {
  const list = "(defun f (x) (if x 1 0)) ";
  const source = list.repeat(32);
  const startIndex = 16 * list.length + list.indexOf("1");
  const parser = createParser();
  const tree = parser.parse(source);
  const ids = tree.rootNode.namedChildren.map((node) => node.id);
  const start = { row: 0, column: startIndex };
  const end = { row: 0, column: startIndex + 1 };
  tree.edit({
    startIndex,
    oldEndIndex: startIndex + 1,
    newEndIndex: startIndex + 1,
    startPosition: start,
    oldEndPosition: end,
    newEndPosition: end,
  });
  const edited = `${source.slice(0, startIndex)}2${source.slice(startIndex + 1)}`;
  const root = parser.parse(edited, tree).rootNode;
  assert.deepEqual(
    snapshot(root),
    snapshot(createParser().parse(edited).rootNode),
  );
  assert.equal(root.namedChild(4)?.id, ids[4]);
  assert.equal(root.namedChild(28)?.id, ids[28]);
});
