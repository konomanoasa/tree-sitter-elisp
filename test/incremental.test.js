import assert from "node:assert/strict";
import { test } from "node:test";
import { snapshot } from "./support/cst.js";
import { createParser } from "./support/parser.js";

for (const { name, initial, edits } of [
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
    name: "changing a condition into a sequence updates field roles after incomplete edits",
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
    name: "adding a binding value and changing let to let* preserve adjacent roles",
    initial: "(let (x (y 1)) y)",
    edits: [
      { startIndex: 6, remove: "x", insert: "(x)" },
      { startIndex: 8, remove: "", insert: " nil" },
      { startIndex: 4, remove: "", insert: "*" },
      { startIndex: 4, remove: "*", insert: "" },
      { startIndex: 8, remove: " nil", insert: "" },
      { startIndex: 6, remove: "(x)", insert: "x" },
    ],
  },
  {
    name: "a trailing expression changes the first string from body to documentation",
    initial: '(defun f (x) "doc")',
    edits: [
      { startIndex: 18, remove: "", insert: " x" },
      { startIndex: 18, remove: " x", insert: "" },
      { startIndex: 10, remove: "", insert: "&rest " },
      { startIndex: 10, remove: "&rest ", insert: "" },
    ],
  },
  {
    name: "editing a nested backquote restores comma depth before its siblings",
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
    name: "a dotted tail after a template changes a sequence into data and back",
    initial: "(progn `(,(defun f ())) c)",
    edits: [
      { startIndex: 24, remove: "", insert: ". " },
      { startIndex: 24, remove: ". ", insert: "" },
    ],
  },
  {
    name: "a number or a longer symbol in a signature changes a definition into data and back",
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
    name: "quoted and unresolved label values return to expression context after edits",
    initial: "(if c #1=(defvar v) #1#)",
    edits: [
      { startIndex: 6, remove: "", insert: "'" },
      { startIndex: 6, remove: "'", insert: "" },
      { startIndex: 1, remove: "if", insert: "fn" },
      { startIndex: 1, remove: "fn", insert: "if" },
    ],
  },
  {
    name: "quoting, renaming and repairing a definition recomputes its child fields",
    initial: "(defun f (x) x)",
    edits: [
      { startIndex: 0, remove: "", insert: "'" },
      { startIndex: 0, remove: "'", insert: "" },
      { startIndex: 1, remove: "defun", insert: "other" },
      { startIndex: 1, remove: "other", insert: "defun" },
      { startIndex: 14, remove: ")", insert: "", hasError: true },
      { startIndex: 14, remove: "", insert: ")" },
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
    name: "changing a subtable depth rechecks the slot count after skipped data",
    initial: `#^^[#@1 a\x1f1 0 ${"x ".repeat(16)}]`,
    edits: [
      { startIndex: 10, remove: "1", insert: "2", hasError: true },
      { startIndex: 14, remove: "", insert: "x ".repeat(16) },
      { startIndex: 10, remove: "2", insert: "#1#" },
      { startIndex: 10, remove: "#1#", insert: "1", hasError: true },
      { startIndex: 14, remove: "x ".repeat(16), insert: "" },
    ],
  },
  {
    name: "renaming and restoring the call head reclassifies the same literal",
    initial: '(string-match "猫+" text)',
    edits: [
      {
        startIndex: 1,
        remove: "string-match",
        insert: "message",
        patterns: [],
      },
      {
        startIndex: 1,
        remove: "message",
        insert: "string-match",
        patterns: ["猫+"],
      },
    ],
  },
  {
    name: "inserting and removing a split argument moves the regexp positions",
    initial: '(split-string text "[a-z]" t ".")',
    edits: [
      { startIndex: 14, remove: "", insert: "nil ", patterns: [] },
      { startIndex: 14, remove: "nil ", insert: "", patterns: ["[a-z]", "."] },
    ],
  },
  {
    name: "repairing a bracket changes a plain string back to a regexp",
    initial: '(looking-at "[a]")',
    edits: [
      { startIndex: 15, remove: "]", insert: "", patterns: [] },
      { startIndex: 15, remove: "", insert: "]", patterns: ["[a]"] },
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
  {
    name: "editing a named class changes only its own trim argument",
    initial: '(string-trim x "[[:digit:]]" "[[:alpha:]]")',
    edits: [
      { startIndex: 24, remove: ":", insert: "", classes: 1 },
      {
        startIndex: 24,
        remove: "",
        insert: ":",
        patterns: ["[[:digit:]]", "[[:alpha:]]"],
        classes: 2,
      },
      {
        startIndex: 20,
        remove: "",
        insert: ":",
        patterns: ["[[:alpha:]]"],
        classes: 1,
      },
    ],
  },
]) {
  test(name, () => {
    const parser = createParser();
    const fresh = createParser();
    let source = initial;
    let tree = parser.parse(source);
    assert.equal(tree.rootNode.hasError, false);
    for (const {
      startIndex,
      remove,
      insert,
      hasError = false,
      patterns,
      classes,
    } of edits) {
      const end = startIndex + remove.length;
      assert.equal(source.slice(startIndex, end), remove);
      source = source.slice(0, startIndex) + insert + source.slice(end);
      tree.edit({
        startIndex,
        oldEndIndex: end,
        newEndIndex: startIndex + insert.length,
        startPosition: { row: 0, column: startIndex },
        oldEndPosition: { row: 0, column: end },
        newEndPosition: { row: 0, column: startIndex + insert.length },
      });
      tree = parser.parse(source, tree);
      const root = tree.rootNode;
      assert.equal(root.hasError, hasError, source);
      const reference = fresh.parse(source).rootNode;
      assert.equal(reference.hasError, hasError, source);
      if (hasError) continue;
      assert.deepEqual(snapshot(root), snapshot(reference), source);
      if (patterns)
        assert.deepEqual(
          root.descendantsOfType("regexp").map((node) => node.text),
          patterns,
          source,
        );
      if (classes !== undefined)
        assert.equal(
          root.descendantsOfType("regexp_named_class").length,
          classes,
          source,
        );
    }
  });
}

test("editing one definition reuses unchanged definitions on both sides", () => {
  const definition = "(defun f (x) (if x 1 0)) ";
  const source = definition.repeat(32);
  const startIndex = 16 * definition.length + definition.indexOf("1");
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
