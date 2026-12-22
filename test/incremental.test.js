import assert from "node:assert/strict";
import { test } from "node:test";
import { snapshot } from "./support/cst.js";
import { createParser } from "./support/parser.js";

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
    name: "completing and shortening an if reclassifies a definition and its interactive descriptor",
    initial: "(if (defun f () (interactive (if (let ((a (if x a))))))))",
    edits: [
      { startIndex: 56, remove: "", insert: " y" },
      { startIndex: 56, remove: " y", insert: "" },
    ],
  },
  {
    name: "repairing a defun head restores the dotted list around nested progn candidates",
    initial:
      '(defun f (x) (cond (cond (progn (progn (let ((a (defun f () "d" (progn (let ((a (let ((a (let ((cond (if x a))))))))) . t) . n)))) b . c) . n) . n))) . y)',
    edits: [
      { startIndex: 4, remove: "", insert: " . z", hasError: true },
      { startIndex: 4, remove: " . z", insert: "" },
    ],
  },
  {
    name: "moving a candidate between a call head, a direct lambda and quoted data",
    initial: "((if p x) y)",
    edits: [
      { startIndex: 2, remove: "if p", insert: "lambda (p)" },
      { startIndex: 0, remove: "", insert: "'" },
      { startIndex: 3, remove: "lambda (p)", insert: "if p" },
      { startIndex: 0, remove: "'", insert: "" },
    ],
  },
  {
    name: "removing and restoring an initializer switches a definition between documentation and value",
    initial: "(defvar x nil (defun f () x))",
    edits: [
      { startIndex: 10, remove: "nil ", insert: "" },
      { startIndex: 10, remove: "", insert: "nil " },
    ],
  },
  {
    name: "moving the interactive descriptor into the mode list or out of the header removes expression roles",
    initial: "(defun f () (interactive (if p a) mode))",
    edits: [
      { startIndex: 25, remove: "", insert: "nil " },
      { startIndex: 25, remove: "nil ", insert: "" },
      { startIndex: 12, remove: "", insert: "x " },
      { startIndex: 12, remove: "x ", insert: "" },
    ],
  },
  {
    name: "an empty final clause changes how an earlier clause headed by cond is read",
    initial: "(cond (cond (if) (if) (if)))",
    edits: [
      { startIndex: 27, remove: "", insert: " ()" },
      { startIndex: 27, remove: " ()", insert: "" },
    ],
  },
  {
    name: "editing the last binding or adding a dotted tail rechecks the whole let",
    initial: "(let ((cond (if)) (cond (if)) (cond (if))) x)",
    edits: [
      { startIndex: 40, remove: "", insert: " y" },
      { startIndex: 40, remove: " y", insert: "" },
      { startIndex: 44, remove: "", insert: " . z" },
      { startIndex: 44, remove: " . z", insert: "" },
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
    name: "joining or splitting a comment line rechecks the form head before it",
    initial: "(let ;c\nc\n((f)))\n(let ;c ((f))\nx)",
    edits: [
      { startIndex: 7, remove: "\n", insert: "" },
      { startIndex: 23, remove: "", insert: "\n" },
      { startIndex: 23, remove: "\n", insert: "" },
      { startIndex: 7, remove: "", insert: "\n" },
    ],
  },
  {
    name: "inserting the first letter of nil after a line comment rechecks let",
    initial: "(let;c\nil)",
    edits: [
      { startIndex: 7, remove: "", insert: "n" },
      { startIndex: 7, remove: "n", insert: "" },
    ],
  },
  {
    name: "removing and restoring a skip terminator rechecks the binding list after let",
    initial: "(let #@1 h\x1fi\x1f((f)))",
    edits: [
      { startIndex: 10, remove: "\x1f", insert: "" },
      { startIndex: 10, remove: "", insert: "\x1f" },
      { startIndex: 11, remove: "i\x1f", insert: "" },
      { startIndex: 11, remove: "", insert: "i\x1f" },
    ],
  },
  {
    name: "editing skipped data after consecutive line comments rechecks cond clauses",
    initial: "(cond ;a\n#!b\n #@0 h\x1fi\x1f((f)))",
    edits: [
      { startIndex: 19, remove: "\x1f", insert: "" },
      { startIndex: 14, remove: "#", insert: "" },
      { startIndex: 14, remove: "", insert: "#" },
      { startIndex: 19, remove: "", insert: "\x1f" },
    ],
  },
  {
    name: "editing a comment immediately after skipped data rechecks the form head",
    initial: "(let #@a\x1f;b\ni\n((f)))",
    edits: [
      { startIndex: 11, remove: "\n", insert: "" },
      { startIndex: 11, remove: "", insert: "\n" },
    ],
  },
  {
    name: "editing the second of two adjacent skip directives rechecks the form head",
    initial: "(let #@a\x1f#@1 b\x1fi\x1f((f)))",
    edits: [
      { startIndex: 14, remove: "\x1f", insert: "" },
      { startIndex: 14, remove: "", insert: "\x1f" },
    ],
  },
  {
    name: "changing the end of a symbol touching a skip terminator restores nil bindings",
    initial: "(let #@0\x1fnix)",
    edits: [
      { startIndex: 11, remove: "x", insert: "l" },
      { startIndex: 11, remove: "l", insert: "x" },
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
    name: "changing the list head reclassifies unquotes as expressions, data or candidates",
    initial: "(m `(,(defvar x) ,@(defvar y)))",
    edits: [
      { startIndex: 1, remove: "m", insert: "progn" },
      { startIndex: 1, remove: "progn", insert: "quote" },
      { startIndex: 1, remove: "quote", insert: "m" },
    ],
  },
  {
    name: "a dotted tail after a template changes an unquoted definition into a candidate and back",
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
    name: "changing a marker prefix or its last letter reclassifies later parameters",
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
      { startIndex: 19, remove: "digit", insert: "other", classes: 2 },
      { startIndex: 19, remove: "other", insert: "digit", classes: 2 },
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
