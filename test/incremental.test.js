import assert from "node:assert/strict";
import { test } from "node:test";
import { snapshot } from "./support/cst.js";
import { createParser } from "./support/parser.js";

for (const { name, initial, edits } of [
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
